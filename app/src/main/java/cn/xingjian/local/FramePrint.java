package cn.xingjian.local;

import java.nio.ByteBuffer;
import java.util.*;

/**
 * Bounded two-stage search. Content digests handle exact copies. Re-encoded copies
 * must additionally pass a 64-bit gradient test, a colour/luma test and a final
 * comparison with the actual thumbnail. Never affects the user's source file.
 */
final class FramePrint {
    static final int EDGE=64;
    private static final int N=16*16+2*8*8;
    final long gradient;
    final int aspect;
    final byte[] cells;
    final int clarity;

    private FramePrint(int aspect,long gradient,byte[] cells,int clarity){
        this.gradient=gradient;this.aspect=aspect;this.cells=cells;this.clarity=clarity;
    }
    byte[] pack(){
        return ByteBuffer.allocate(N+13).putInt(aspect).putLong(gradient).put((byte)clarity).put(cells).array();
    }
    static FramePrint unpack(byte[] raw){
        if(raw==null||raw.length!=N+13)throw new IllegalArgumentException();
        ByteBuffer b=ByteBuffer.wrap(raw);
        int a=b.getInt();long g=b.getLong();int q=b.get()&255;
        byte[] cells=new byte[N];b.get(cells);
        return new FramePrint(a,g,cells,q);
    }
    // A single bilinear downscale samples only four pixels per point. A ZIP
    // restore re-encodes the private copy, shifting those few pixels enough to
    // miss real duplicates. Pool the whole 420px thumbnail into disjoint cells.
    // Reuse the input buffer; no integral image or full-sized pixel array.
    static int[] pool(int[] pixels,int w,int h){
        if(w<1||w>420||h<1||h>420||pixels.length<w*h)throw new IllegalArgumentException();
        int[] result=new int[EDGE*EDGE];
        for(int y=0;y<EDGE;y++){
            int top=y*h/EDGE,bottom=Math.max(top+1,(y+1)*h/EDGE);
            for(int x=0;x<EDGE;x++){
                int left=x*w/EDGE,right=Math.max(left+1,(x+1)*w/EDGE);
                int n=(right-left)*(bottom-top);
                int r=n/2,g=n/2,b=n/2;
                for(int row=top;row<bottom;row++){
                    int end=row*w+right;
                    for(int i=row*w+left;i<end;i++){
                        int pixel=pixels[i];
                        r+=(pixel>>16)&255;g+=(pixel>>8)&255;b+=pixel&255;
                    }
                }
                result[y*EDGE+x]=0xff000000|((r/n)<<16)|((g/n)<<8)|(b/n);
            }
        }
        return result;
    }
    static FramePrint from(int[] rgb,int w,int h){
        if(rgb.length!=EDGE*EDGE||w<=0||h<=0)throw new IllegalArgumentException();
        int[] sum=new int[N],lum=new int[EDGE*EDGE];
        int clipped=0;
        for(int i=0;i<lum.length;i++){
            int x=i%EDGE,y=i/EDGE,v=rgb[i],r=v>>16&255,g=v>>8&255,b=v&255;
            int l=lum[i]=(77*r+150*g+29*b+128)>>8;
            if(l<9||l>246)clipped++;
            sum[(y/4)*16+x/4]+=l;
            int slot=256+(y/8)*8+x/8;
            sum[slot]+=128+(r-l)/2;sum[slot+64]+=128+(b-l)/2;
        }
        byte[] cells=new byte[N];
        for(int i=0;i<N;i++)cells[i]=(byte)((sum[i]+(i<256?8:32))/(i<256?16:64));
        long bits=0;
        for(int y=0;y<8;y++)for(int x=0;x<8;x++){
            int i=y*32+x*2;
            int d=(cells[i]&255)+(cells[i+16]&255)-(cells[i+1]&255)-(cells[i+17]&255);
            if(d>3)bits|=1L<<(y*8+x);
        }
        long focus=0;
        for(int y=1;y<EDGE-1;y++)for(int x=1;x<EDGE-1;x++){
            int i=y*EDGE+x;
            focus+=Math.min(80,Math.abs(4*lum[i]-lum[i-1]-lum[i+1]-lum[i-EDGE]-lum[i+EDGE]));
        }
        int sharpness=(int)Math.min(70,focus*3/(EDGE-2)/(EDGE-2));
        int score=sharpness+30-(int)Math.min(30,clipped*65L/lum.length);
        return new FramePrint(Math.round(w*1024f/h),bits,cells,score);
    }
    boolean near(FramePrint rhs){
        if(Math.abs(aspect-rhs.aspect)>4||Long.bitCount(gradient^rhs.gradient)>3)return false;
        int delta=0;
        for(int i=0;i<N;i++){
            int d=Math.abs((cells[i]&255)-(rhs.cells[i]&255));
            if(d>12||(delta+=d)>N*1.4)return false;
        }
        return true;
    }
    static boolean samePixels(int[] left,int[] right){
        if(left.length!=EDGE*EDGE||right.length!=left.length)return false;
        long delta=0;
        int outliers=0;
        for(int i=0;i<left.length;i++){
            int a=left[i],b=right[i];
            int d=Math.abs((a>>16&255)-(b>>16&255))+Math.abs((a>>8&255)-(b>>8&255))
                    +Math.abs((a&255)-(b&255));
            if(d>144||d>52&&++outliers>8)return false;
            delta+=d;
        }
        return delta<=left.length*6L;
    }
    interface Verify {boolean matches(String id);}
    private record Item(String id,String day,long second,FramePrint print){}
    static final class Index {
        private final Map<String,String> digests=new HashMap<>();
        private final Map<Integer,List<Item>> bins=new HashMap<>();
        private int bucket(long code,int band){return band*65536+(int)((code>>>(band*16))&65535);}
        void add(String id,String day,long second,String raw,String thumb,FramePrint sig){
            Item item=new Item(id,day,second,sig);
            if(!raw.isEmpty())digests.put(raw,id);
            digests.put(thumb,id);
            for(int i=0;i<4;i++)bins.computeIfAbsent(bucket(sig.gradient,i),k->new ArrayList<>()).add(item);
        }
        String exact(String sha){return digests.get(sha);}
        // Up to three changed bits always leave one of the four bands unchanged.
        // Bounded work in pathological buckets (e.g. a collection of dark skies).
        String reencoded(String day,long second,FramePrint sig,Verify verify){
            Set<String> tested=new HashSet<>();
            for(int band=0;band<4;band++){
                List<Item> block=bins.get(bucket(sig.gradient,band));
                if(block==null)continue;
                for(int k=block.size()-1;k>=Math.max(0,block.size()-96);k--){
                    Item i=block.get(k);
                    if(!day.equals(i.day)||i.second!=0&&i.second!=second||!sig.near(i.print)||!tested.add(i.id))continue;
                    if(verify.matches(i.id))return i.id;
                    if(tested.size()>=6)return null;
                }
            }
            return null;
        }
    }
}
