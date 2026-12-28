package cn.xingjian.local;

import java.io.*;
import java.nio.charset.StandardCharsets;

/** Offline, approximate city-level attribution. Not a navigation or boundary data source. */
final class VisitAtlas {
    static final int HUB=-2, UNCERTAIN=-1;
    private final String[] names;
    private final double[] lng,lat;
    private final int mainland;
    private final short[] pointX,pointY,label;
    private final Bands transit,rail;

    // Tables are sorted by latitude. A fix only looks at a small band around its latitude.
    private static final class Bands {
        final double[] x,y;
        final int[] radius;
        int n;
        Bands(int size) throws IOException {
            if(size<=0||size>30000)throw new IOException();
            x=new double[size];y=new double[size];radius=new int[size];
        }
        void add(double a,double b,int metres)throws IOException{
            if(n>=x.length||n>0&&y[n-1]>b||!valid(a,b)||metres<=0||metres>5000)throw new IOException();
            x[n]=a;y[n]=b;radius[n++]=metres;
        }
        boolean near(double a,double b,double margin){
            return near(a,b,margin,Integer.MAX_VALUE);
        }
        boolean near(double a,double b,double margin,int cap){
            int left=0,right=n;
            while(left<right){
                int mid=(left+right)>>>1;
                if(y[mid]<b-.05)left=mid+1;else right=mid;
            }
            for(int i=left;i<n&&y[i]<=b+.05;i++){
                if(distance(a,b,x[i],y[i])<=Math.min(radius[i],cap)+margin)return true;
            }
            return false;
        }
    }
    VisitAtlas(InputStream index,InputStream ports,InputStream stations)throws IOException{
        try(DataInputStream in=new DataInputStream(new BufferedInputStream(index,65536))){
            if(in.readInt()!=0x584A6202)throw new IOException();
            int size=in.readUnsignedShort();mainland=in.readUnsignedShort();
            int count=in.readInt();
            if(size<mainland||size>32767||mainland==0||count<1||count>1000000)throw new IOException();
            names=new String[size];lng=new double[size];lat=new double[size];
            for(int i=0;i<size;i++){
                lng[i]=in.readInt()/10000d;lat[i]=in.readInt()/10000d;
                names[i]=in.readUTF();
                if(!valid(lng[i],lat[i])||names[i].length()>32||names[i].isEmpty())throw new IOException();
            }
            pointX=new short[count];pointY=new short[count];label=new short[count];
            for(int i=0;i<count;i++){
                pointX[i]=in.readShort();pointY[i]=in.readShort();label[i]=in.readShort();
                if(label[i]<0||label[i]>=size||i>0&&pointY[i-1]>pointY[i])throw new IOException();
            }
            if(in.read()!=-1)throw new IOException();
        }
        try(DataInputStream in=new DataInputStream(new BufferedInputStream(ports))){
            int size=in.readInt(); transit=new Bands(size);
            for(int i=0;i<size;i++)transit.add(in.readInt()/100000d,in.readInt()/100000d,in.readUnsignedShort());
        }
        try(BufferedReader in=new BufferedReader(new InputStreamReader(stations, StandardCharsets.US_ASCII))){
            if(!"lng,lat".equals(in.readLine()))throw new IOException();
            rail=new Bands(10000);
            String line;
            while((line=in.readLine())!=null){
                String[] pair=line.split(",");
                rail.add(Double.parseDouble(pair[0]),Double.parseDouble(pair[1]),900);
            }
            if(rail.n==0)throw new IOException();
        }
    }
    String name(int code){return names[code];}
    static boolean valid(double x,double y){
        return Double.isFinite(x)&&Double.isFinite(y)&&Math.abs(x)<=180&&Math.abs(y)<85&&(x!=0||y!=0);
    }
    static double distance(double x1,double y1,double x2,double y2){
        double dx=Math.abs(x2-x1);
        return 111195d*Math.hypot(Math.min(dx,360-dx)*Math.cos(Math.toRadians((y1+y2)*.5)),y2-y1);
    }

    private static final class Closest {
        int id=UNCERTAIN;
        double first=Double.POSITIVE_INFINITY,other=Double.POSITIVE_INFINITY;
        void add(int city,double metres){
            if(metres<first){
                if(city!=id)other=first;
                id=city;first=metres;
            }else if(city!=id&&metres<other)other=metres;
        }
    }
    private static boolean reliable(double x,double y,double accuracy) {
        return valid(x,y)&&Double.isFinite(accuracy)&&accuracy>=0&&accuracy<=120;
    }
    int match(double x,double y,double accuracy) {
        if(!reliable(x,y,accuracy))return UNCERTAIN;
        if(rail.near(x,y,accuracy)||transit.near(x,y,accuracy))return HUB;
        return cityAt(x,y,accuracy);
    }

    // A station buffer often includes parks, museums or old city walls. Preserve
    // the full live-location exclusion. For past photos only, keep the outer ring
    // for explicit review. An overlapping terminal or station core always wins.
    record PhotoMatch(int code,boolean stationEdge){}
    PhotoMatch photo(double x,double y,double accuracy){
        if(!reliable(x,y,accuracy))return new PhotoMatch(UNCERTAIN,false);
        boolean edge=rail.near(x,y,accuracy);
        if(transit.near(x,y,accuracy)||(edge&&rail.near(x,y,accuracy,550)))
            return new PhotoMatch(HUB,false);
        int city=cityAt(x,y,accuracy);
        return new PhotoMatch(city,city>=0&&edge);
    }
    private int cityAt(double x,double y,double accuracy){
        Closest c=new Closest();
        int low=0,high=pointY.length;
        while(low<high){
            int mid=(low+high)>>>1;
            if(pointY[mid]<y*50-5)low=mid+1;else high=mid;
        }
        for(int i=low;i<pointY.length&&pointY[i]<=y*50+5;i++){
            if(Math.abs(pointX[i]-x*50)<9)
                c.add(label[i],distance(x,y,pointX[i]*.02,pointY[i]*.02));
        }
        // For places without locality coverage use only the immediate, unambiguous city core.
        for(int i=0;i<names.length;i++){
            if(Math.abs(lat[i]-y)>.1)continue;
            c.add(i,distance(x,y,lng[i],lat[i]));
        }
        if(c.id<0||c.first>(c.id<mainland?6500:3400)||c.other-c.first<1450+accuracy)return UNCERTAIN;
        return c.id;
    }
}
