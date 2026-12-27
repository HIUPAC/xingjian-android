package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Deterministic projection of the current journal. No timers, network or account data. */
final class AlertPlan {
    static final String DEPART = "depart", BOOKING = "booking", WEATHER = "weather";
    static final int[] LEADS = {0,5,10,15,20,30,45,60,90,120,180};
    static final long MIN = 60_000L, HOUR = MIN*60;
    static final class Options {
        final boolean depart, booking, weather;
        final int leave, reserve;
        Options(JSONObject o) {
            depart = o.optBoolean(DEPART,false);
            booking = o.optBoolean(BOOKING,false);
            weather = o.optBoolean(WEATHER,false);
            leave = minutes(o.optInt("leave",-1),30);
            reserve = minutes(o.optInt("reserve",-1),15);
        }
        boolean active(){return depart||booking||weather;}
        JSONObject json() throws JSONException {
            return new JSONObject().put(DEPART,depart).put(BOOKING,booking).put(WEATHER,weather)
                    .put("leave",leave).put("reserve",reserve);
        }
        private int minutes(int n,int fallback) {
            for(int x:LEADS) if(n==x)return n;
            return fallback;
        }
    }

    static final class Event {
        final String key, type, trip, date, time, label, order;
        final long at, start;
        Event(String key,String type,String trip,String date,String time,String label,String order,long at,long start) {
            this.key=key;this.type=type;this.trip=trip;this.date=date;this.time=time;
            this.label=label;this.order=order;this.at=at;this.start=start;
        }
        JSONObject json() throws JSONException {
            return new JSONObject().put("key",key).put("type",type).put("trip",trip).put("date",date)
                    .put("time",time).put("label",label).put("order",order).put("at",at).put("start",start);
        }
    }
    static final class Target {
        final String trip, date;
        Target(String trip,String date){this.trip=trip;this.date=date;}
    }
    final List<Event> events = new ArrayList<>();
    final Map<String,List<Target>> cities = new LinkedHashMap<>();
    final Set<String> activeTrips = new HashSet<>();
    final Set<String> allWeatherCities = new HashSet<>();
    boolean hasFuture;
    private final Set<String> duplicates = new HashSet<>();
    private final ZoneId zone;
    private final long now;
    private final LocalDate today;

    AlertPlan(JSONObject db, Options opt, ZoneId zone, long now) {
        this.zone=zone; this.now=now; today=java.time.Instant.ofEpochMilli(now).atZone(zone).toLocalDate();
        JSONArray trips=db.optJSONArray("trips");
        if(trips==null)return;
        for(int i=0;i<trips.length();i++){
            JSONObject t=trips.optJSONObject(i);
            if(t==null||t.optBoolean("trash"))continue;
            try {project(t,opt);} catch (DateTimeException | IllegalArgumentException ignored) {}
        }
        events.sort(Comparator.comparingLong((Event e)->e.at).thenComparing(e->e.key));
    }
    private void project(JSONObject t, Options opt) {
        String uid=t.optString("uid"),city=t.optString("city").trim();
        if(!uid.matches("[a-zA-Z0-9_-]{1,80}"))return;
        LocalDate first=LocalDate.parse(t.optString("date"));
        JSONArray days=t.optJSONArray("days");
        if(days==null||days.length()==0)return;
        activeTrips.add(uid);
        if(!city.isEmpty()&&city.length()<=32&&!first.plusDays(days.length()-1).isBefore(today)){
            hasFuture=true;
            allWeatherCities.add(city);
        }
        for(int i=0;i<days.length();i++){
            LocalDate d=first.plusDays(i);
            if(d.isBefore(today.minusDays(1))) continue;
            String iso=d.toString();
            if(opt.weather && !d.isBefore(today) && d.isBefore(today.plusDays(4)) && allWeatherCities.contains(city))
                cities.computeIfAbsent(city,k->new ArrayList<>()).add(new Target(uid,iso));
            JSONObject day=days.optJSONObject(i), q=day==null?null:day.optJSONObject("draft");
            if(q==null)continue;
            JSONArray stops=q.optJSONArray("stops");
            int selected=0;
            Set<String> routed=null;
            JSONArray history=day.optJSONArray("history");
            if(!day.optBoolean("dirty",true)&&history!=null&&history.length()>0){
                JSONObject last=history.optJSONObject(history.length()-1);
                JSONObject plan=last==null?null:last.optJSONObject("plan");
                JSONArray timeline=plan==null?null:plan.optJSONArray("timeline");
                if(timeline!=null){
                    routed=new HashSet<>();
                    for(int k=0;k<timeline.length();k++){
                        JSONObject item=timeline.optJSONObject(k);
                        if(item!=null)routed.add(item.optString("id"));
                    }
                }
            }
            if(stops!=null)for(int j=0;j<stops.length();j++){
                JSONObject s=stops.optJSONObject(j);
                if(s==null||!s.optBoolean("selected")||(routed!=null&&!routed.contains(s.optString("id"))))continue;
                selected++;
                if(opt.booking&&!s.isNull("fixed"))
                    add(uid,iso,s.optString("fixed"),BOOKING,opt.reserve,"地点预约", "", "stop-"+s.optString("id"),s.optString("name"));
            }
            // Blank newly-added days have a default editor time, not a genuine departure.
            if(opt.depart&&(selected>0||q.optBoolean("scheduled")||!q.optString("origin").isEmpty()))
                add(uid,iso,q.optString("start"),DEPART,opt.leave,"行程出发","","day","");
        }
        JSONArray orders=t.optJSONArray("orders");
        if(orders==null)return;
        for(int j=0;j<orders.length();j++){
            JSONObject o=orders.optJSONObject(j);
            if(o==null)continue;
            String status=o.optString("status"),id=o.optString("id"),kind=o.optString("kind");
            if(!status.equals("pending")&&!status.equals("confirmed"))continue;
            String actual=o.optString("date"), time=o.optString("time"),remind=o.optString("remind");
            String label=switch(kind){
                case "train" -> "火车出发";
                case "flight" -> "航班起飞";
                case "ride" -> "交通出发";
                case "stay" -> "酒店入住";
                case "ticket" -> "景区预约";
                case "meal" -> "用餐预约";
                default -> "订单预约";
            };
            if(status.equals("pending"))label="待确认 · "+label;
            boolean transport=kind.equals("train")||kind.equals("flight")||kind.equals("ride");
            if((transport&&opt.depart)||(!transport&&opt.booking))
                add(uid,actual,time,transport?DEPART:BOOKING,transport?opt.leave:opt.reserve,label,id,"order-"+id,o.optString("name"));
            if(opt.booking&&kind.equals("stay")&&!o.optString("endDate").isEmpty())
                add(uid,o.optString("endDate"),o.optString("endTime"),BOOKING,opt.reserve,status.equals("confirmed")?"酒店退房":"待确认 · 酒店退房",id,"checkout-"+id,"");
            // Manual reminder dates are explicit. Avoid a second check-in after an early train.
            if(opt.booking&&!remind.isEmpty()&&remind.compareTo(actual)<=0&&(!remind.equals(actual)||time.isEmpty()))
                add(uid,remind,"09:00",BOOKING,0,"核对订单",id,"review-"+id,"");
        }
    }
    private void add(String trip,String date,String time,String type,int lead,String label,String order,String ref,String name){
        if(!time.matches("[0-2][0-9]:[0-5][0-9]"))return;
        try {
            LocalDateTime dt=LocalDateTime.of(LocalDate.parse(date),LocalTime.parse(time));
            if(zone.getRules().getValidOffsets(dt).size()!=1)return;
            long event=dt.atZone(zone).toInstant().toEpochMilli();
            long trigger=event-lead*MIN;
            if(event+10*MIN<now)return;
            String prefix=trip+"|"+type+"|"+date+"|"+time+"|";
            String key=prefix+ref;
            String normalized=name.replaceAll("[\\s·()（）]","");
            String unique=!normalized.isEmpty()&&(label.equals("景区预约")||label.equals("地点预约"))
                    ? prefix+normalized:key;
            if(duplicates.add(unique))events.add(new Event(key,type,trip,date,time,label,order,trigger,event));
        }catch(DateTimeException ignored){}
    }

    static long reportAt(JSONObject data){
        if(data==null)return 0;
        try{return LocalDateTime.parse(data.optString("reportTime").replace(' ','T')).toInstant(ZoneOffset.ofHours(8)).toEpochMilli();}
        catch(DateTimeException e){return 0;}
    }
    static boolean fresh(JSONObject data,long now){
        long ts=reportAt(data);
        return ts>0&&ts<=now+HOUR&&ts>=now-24*HOUR;
    }
    static JSONObject row(JSONObject data,String date){
        JSONArray days=data==null?null:data.optJSONArray("days");
        if(days!=null)for(int j=0;j<days.length();j++){
            JSONObject d=days.optJSONObject(j);
            if(d!=null&&date.equals(d.optString("date")))return d;
        }
        return null;
    }
    private static int wind(JSONObject r){
        int level=0;
        java.util.regex.Matcher m=java.util.regex.Pattern.compile("[0-9]{1,2}").matcher(r.optString("dayPower"));
        while(m.find())level=Math.max(level,Integer.parseInt(m.group()));
        return level;
    }
    private static boolean disruptive(String value){
        return value.matches(".*[雨雪雾霾雹雷沙尘冻暴].*");
    }
    // Compare only matching date/area forecasts with valid timestamps.
    static String change(JSONObject before,JSONObject after,String date,long now){
        if(!fresh(after,now))return "";
        JSONObject next=row(after,date);
        if(next==null)return "";
        String day=next.optString("dayWeather"),night=next.optString("nightWeather");
        if(day.isEmpty()||night.isEmpty())return "";
        if(before!=null&&(!after.optString("adcode").equals(before.optString("adcode"))||reportAt(after)<=reportAt(before)))return "";
        JSONObject old=row(before,date);
        if(old==null)return disruptive(day+night)||wind(next)>=6?"行前预报 · "+day+" / "+night:"";
        if(!day.equals(old.optString("dayWeather")))return "白天 "+old.optString("dayWeather")+" → "+day;
        if(!night.equals(old.optString("nightWeather")))return "夜间 "+old.optString("nightWeather")+" → "+night;
        for(String field:new String[]{"dayTemp","nightTemp"}){
            double a=old.optDouble(field,Double.NaN),b=next.optDouble(field,Double.NaN);
            if(Math.abs(a-b)>=5)return (field.equals("dayTemp")?"白天 ":"夜间 ")+old.optString(field)+"° → "+next.optString(field)+"°";
        }
        if(wind(old)<6&&wind(next)>=6)return "白天风力增至 "+next.optString("dayPower")+" 级";
        return "";
    }
}
