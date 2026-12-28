package cn.xingjian.local;

import java.io.*;
import java.nio.file.Files;
import java.nio.file.Path;

public final class VisitAtlasTest {
    private static int checks;
    static void verify(boolean yes){checks++;if(!yes)throw new AssertionError("atlas "+checks);}
    public static void main(String[] args)throws Exception{
        Path root=Path.of(System.getProperty("xingjian.assets","app/src/main/assets"));
        VisitAtlas a=new VisitAtlas(Files.newInputStream(root.resolve("visit.idx")),
                Files.newInputStream(root.resolve("transfer.idx")),Files.newInputStream(root.resolve("rail.csv")));
        Object[][] probes={
            {118.7778,32.0617,"南京"},{120.5954,31.3041,"苏州"},{120.5960,31.3073,"苏州"},
            {116.3972,39.9075,"北京"},{121.4581,31.2222,"上海"},{120.16,30.26,"杭州"},
            {118.358,31.716,"马鞍山"},{114.2667,30.5833,"武汉"},{106.5577,29.5603,"重庆"},
            {100.2123,25.5847,"大理"},{104.0667,30.6667,"成都"},{118.0819,24.4798,"厦门"},
            {114.1747,22.2783,"香港"},{139.694,35.6735,"东京"},{-74.006,40.7143,"纽约"},
            {2.3366,48.86,"巴黎"},{113.5461,22.2006,"澳门"},{139.7103,35.6764,"东京"},
            {139.710,35.6375,"东京"},{103.8063,1.3138,"新加坡"},{-73.9654,40.7812,"纽约"},
            {-73.9467,40.6782,"纽约"},{-0.175,51.508,"伦敦"}};
        for(Object[] p:probes){
            int city=a.match((double)p[0],(double)p[1],25);
            verify(city>=0&&a.name(city).equals(p[2]));
        }
        // Nanjing South, Beijing South & Capital, Hongqiao, Pudong, Tokyo Station, and Gare du Nord.
        for(double[] p:new double[][]{{118.793,31.9708},{116.3724,39.8635},{116.585,40.08},
                {121.3162,31.196},{121.803,31.143},{139.7671,35.6812},{2.3552,48.88}})
            verify(a.match(p[0],p[1],10)==VisitAtlas.HUB);
        for(double[] p:new double[][]{{0,0},{0.1,10.3},{Double.NaN,20},{100,Double.NaN},{118,99},{200,35}})
            verify(a.match(p[0],p[1],20)==VisitAtlas.UNCERTAIN);
        verify(a.match(118.7778,32.0617,350)==VisitAtlas.UNCERTAIN);
        verify(a.match(118.7778,32.0617,Double.NaN)==VisitAtlas.UNCERTAIN);
        verify(VisitAtlas.distance(-179.999,0,179.999,0)<230);
        // A walk near a station is not proof of a transfer OR a stay. These
        // public-landmark test points are rounded, not a personal GPS trace.
        for(double[] p:new double[][]{{118.7761,32.0129,33},{118.7768,32.0154,40},
                {118.7766,32.0140,8},{118.7828,32.0911,20}}){
            verify(a.match(p[0],p[1],p[2])==VisitAtlas.HUB);
            VisitAtlas.PhotoMatch spot=a.photo(p[0],p[1],p[2]);
            verify(spot.code()>=0&&a.name(spot.code()).equals("南京")&&spot.stationEdge());
        }
        double stationX=118.7721,stationY=32.00824;
        verify(a.photo(stationX,stationY+569/111195d,20).code()==VisitAtlas.HUB);
        verify(a.photo(stationX,stationY+571/111195d,20).stationEdge());
        verify(a.photo(stationX,stationY+919/111195d,20).stationEdge());
        verify(!a.photo(stationX,stationY+921/111195d,20).stationEdge());
        verify(a.photo(stationX,stationY+650/111195d,121).code()==VisitAtlas.UNCERTAIN);
        verify(a.photo(stationX,stationY+650/111195d,105).code()==VisitAtlas.HUB);
        verify(a.photo(120.1473,30.2613,20).code()>=0&&!a.photo(120.1473,30.2613,20).stationEdge());
        verify(a.photo(104.1412,30.7404,20).code()>=0&&!a.photo(104.1412,30.7404,20).stationEdge());
        // Validate the full independently licensed text table, not just handpicked examples.
        try(BufferedReader in=Files.newBufferedReader(root.resolve("rail.csv"))){
            verify("lng,lat".equals(in.readLine()));String line;
            while((line=in.readLine())!=null){
                String[] p=line.split(",");
                verify(a.match(Double.parseDouble(p[0]),Double.parseDouble(p[1]),10)==VisitAtlas.HUB);
                verify(a.photo(Double.parseDouble(p[0]),Double.parseDouble(p[1]),10).code()==VisitAtlas.HUB);
            }
        }
        // Check every included airport and terminal, including points outside
        // the coverage of the city lookup and across the equator.
        try(DataInputStream ports=new DataInputStream(new BufferedInputStream(
                Files.newInputStream(root.resolve("transfer.idx"))))){
            int count=ports.readInt();
            verify(count>10000);
            for(int i=0;i<count;i++){
                double x=ports.readInt()/100000d,y=ports.readInt()/100000d;
                int radius=ports.readUnsignedShort();
                verify(a.match(x,y,18)==VisitAtlas.HUB);
                // Just inside the advertised exclusion zone in the north/south direction.
                double edge=y+Math.copySign((radius-5)/111195d,-y);
                verify(a.match(x,edge,18)==VisitAtlas.HUB);
                verify(a.photo(x,edge,18).code()==VisitAtlas.HUB);
            }
            verify(ports.read()==-1);
        }
        try{new VisitAtlas(InputStream.nullInputStream(),InputStream.nullInputStream(),InputStream.nullInputStream());
            throw new AssertionError("accepted empty index");
        }catch(IOException expected){verify(true);}
        System.out.println("VisitAtlas: "+checks+" checks passed");
    }
}
