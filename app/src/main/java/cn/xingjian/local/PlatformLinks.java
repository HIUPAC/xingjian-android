
package cn.xingjian.local;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Fixed targets only. Never accept a package, an intent URI or a web URL from page content. */
final class PlatformLinks {
    static final String AMAP="com.autonavi.minimap";
    static final String DIDI="com.sdu.didi.psnger";
    static final String RAIL="com.MobileTicket";
    private PlatformLinks(){}

    static String packageName(String action) {
        if(action==null)return null;
        return switch(action){
            case "rail","railOrders" -> RAIL;
            case "didi" -> DIDI;
            case "amap" -> AMAP;
            default -> null;
        };
    }
    static String web(String action){
        if(action==null)return null;
        return switch(action){
            case "rail","railOrders" -> TravelAction.site(action);
            case "didi" -> "https://webapp.didi.cn/";
            case "amap" -> "https://www.amap.com/";
            default -> null;
        };
    }
    private static String enc(String s){
        try{return URLEncoder.encode(s,StandardCharsets.UTF_8.name()).replace("+","%20");}
        catch(java.io.UnsupportedEncodingException impossible){throw new IllegalStateException();}
    }
    private static final class Point {
        final String lat,lng,name;
        private Point(String raw){
            if(raw==null||raw.length()>180)throw new IllegalArgumentException();
            String[] p=raw.split(",",3);
            if(p.length!=3||!p[0].matches("-?[0-9]{1,3}(?:[.][0-9]{1,16})?")||
                    !p[1].matches("-?[0-9]{1,2}(?:[.][0-9]{1,16})?")||p[2].matches("(?s).*\\p{Cntrl}.*"))
                throw new IllegalArgumentException();
            double x=Double.parseDouble(p[0]),y=Double.parseDouble(p[1]);
            if(Math.abs(x)>180||Math.abs(y)>90||x==0&&y==0)throw new IllegalArgumentException();
            lng=String.format(Locale.ROOT,"%.6f",x);
            lat=String.format(Locale.ROOT,"%.6f",y);
            name=p[2].trim().replace(',', '，');
        }
        String params(String prefix){
            return "&"+prefix+"lat="+lat+"&"+prefix+"lon="+lng+"&"+prefix+"name="+enc(name);
        }
        String wire(){return enc(lng+","+lat+","+name);}
    }
    static final class Directions {
        final String app,route,web;
        Directions(String a,String r,String w){app=a;route=r;web=w;}
    }
    static Directions directions(String from,String to,String mode) {
        if(mode==null||from==null)return null;
        Point start,goal;
        try{start=from.isEmpty()?null:new Point(from);goal=new Point(to);}
        catch(IllegalArgumentException invalid){return null;}
        int type=switch(mode){
            case "driving" -> 0;
            case "transit" -> 1;
            case "walking" -> 2;
            case "bicycling" -> 3;
            default -> -1;
        };
        if(type<0)return null;
        // POIs and route legs are already in Amap's coordinate system.
        String src="sourceApplication="+enc("行笺");
        String route="amapuri://route/plan/?"+src+(start==null?"":start.params("s"))+goal.params("d")+
                "&dev=0&t="+type+"&m=0";
        String dest="&lat="+goal.lat+"&lon="+goal.lng+"&dev=0";
        String app=route;
        if(start==null&&type==2)app="amapuri://openFeature?featureName=OnFootNavi&"+src+dest;
        if(start==null&&type==0)app="androidamap://navi?"+src+"&poiname="+enc(goal.name)+dest+"&style=2";
        String web="https://uri.amap.com/navigation?"+(start==null?"":"from="+start.wire()+"&")+
                "to="+goal.wire()+"&mode="+new String[]{"car","bus","walk","ride"}[type]+
                "&coordinate=gaode&callnative=0&src=xingjian";
        return new Directions(app,route,web);
    }
}
