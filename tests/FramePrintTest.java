package cn.xingjian.local;

import java.util.*;

public final class FramePrintTest {
    private static int checks;
    private static void verify(boolean ok){if(!ok)throw new AssertionError("frame "+checks);checks++;}
    public static void main(String[] args){
        int[] a=new int[4096],b=new int[a.length],c=new int[a.length];
        for(int i=0;i<a.length;i++){
            int red=22+i%64*3,blue=25+i/64*2;
            a[i]=0xff002000|red<<16|blue;
            b[i]=a[i]+1;c[i]=a[i]+0x3400;
        }
        int[] strip=new int[320*320],adjusted=new int[strip.length];
        // Simulate the centre pixel of each cell moving by a small codec error.
        for(int i=0;i<strip.length;i++){
            int x=i%320,y=i/320;
            strip[i]=a[y/5*64+x/5];
            adjusted[i]=strip[i]+(x%5==2&&y%5==2?0x000c0c0c:0);
        }
        int[] pooled=FramePrint.pool(strip,320,320);
        verify(Arrays.equals(pooled,a));
        verify(FramePrint.samePixels(pooled,FramePrint.pool(adjusted,320,320)));
        verify(FramePrint.pool(new int[]{0xff010203},1,1)[4095]==0xff010203);
        try{FramePrint.pool(strip,421,1);throw new AssertionError();}
        catch(IllegalArgumentException ok){checks++;}
        FramePrint f=FramePrint.from(a,640,480),almost=FramePrint.from(b,640,480);
        FramePrint reversed=FramePrint.from(a,480,640);
        verify(f.near(almost)&&f.near(FramePrint.unpack(f.pack())));
        verify(!f.near(reversed)&&!f.near(FramePrint.from(c,640,480)));
        verify(f.clarity>=0&&f.clarity<=100);
        verify(FramePrint.samePixels(a,b)&&!FramePrint.samePixels(a,c));
        verify(!FramePrint.samePixels(a,new int[5]));
        b[0]=0xffeeeeee;
        verify(!FramePrint.samePixels(a,b));
        try{FramePrint.unpack(new byte[4096]);throw new AssertionError();}
        catch(IllegalArgumentException ok){checks++;}
        FramePrint.Index idx=new FramePrint.Index();
        String day="2024-04-07";
        idx.add("p",day,234,"raw","thumb",f);
        verify("p".equals(idx.exact("raw"))&&"p".equals(idx.exact("thumb"))&&idx.exact("x")==null);
        verify("p".equals(idx.reencoded(day,234,almost,v->v.equals("p"))));
        verify(idx.reencoded(day,234,almost,v->false)==null);
        verify(idx.reencoded(day,235,almost,v->true)==null);
        verify(idx.reencoded("2024-04-08",234,almost,v->true)==null);
        idx.add("archive",day,0,"","old",f);
        verify("archive".equals(idx.reencoded(day,678,almost,v->true)));
        verify(idx.exact("")==null);
        int[] calls={0};
        for(int i=0;i<6000;i++)idx.add("black"+i,day,0,"","key"+i,f);
        verify(idx.reencoded(day,68,almost,v->{calls[0]++;return false;})==null);
        verify(calls[0]==6);
        verify(idx.exact("key0").equals("black0"));
        System.out.println("FramePrint: "+checks+" checks passed");
    }
}
