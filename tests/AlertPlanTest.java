package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;

public final class AlertPlanTest {
    static int n;
    static void test(boolean ok){if(!ok)throw new AssertionError("failure at #"+(n+1));n++;}
    static final ZoneId china=ZoneId.of("Asia/Shanghai");
    static long at(String dt){return ZonedDateTime.parse(dt+"+08:00").toInstant().toEpochMilli();}
    static final long now=at("2028-02-28T22:45");
    static JSONObject order(String kind,String time)throws Exception{
        return new JSONObject().put("date","2028-02-29").put("kind",kind).put("time",time)
                .put("status","confirmed").put("id",kind).put("name","不要写入通知").put("note","私人信息");
    }
    static JSONObject wx(String day,String report,int temp,String wind)throws Exception{
        return new JSONObject().put("reportTime","2028-02-28 "+report).put("adcode","320100").put("days",new JSONArray().put(
                new JSONObject().put("date","2028-02-29").put("dayWeather",day).put("nightWeather","阴")
                        .put("dayTemp",temp).put("nightTemp","1").put("dayPower",wind)));
    }
    public static void main(String[] args)throws Exception {
        JSONObject settings=new JSONObject().put("depart",true).put("booking",true).put("weather",true)
                .put("leave",60).put("reserve",15);
        AlertPlan.Options opt=new AlertPlan.Options(settings);
        JSONObject stop=new JSONObject().put("fixed","09:30").put("name","旅行地").put("selected",true).put("id","first");
        JSONObject q=new JSONObject().put("start","08:30").put("stops",new JSONArray().put(stop));
        JSONObject day=new JSONObject().put("draft",q);
        JSONArray orders=new JSONArray().put(order("train","00:15")).put(order("flight","12:00"))
                .put(order("stay","15:00").put("endDate","2028-03-01").put("endTime","12:00"))
                .put(order("ticket","13:20")).put(order("ride","17:00").put("status","cancelled"))
                .put(order("other","15:00").put("status","used")).put(order("meal","").put("remind","2028-02-29"));
        JSONObject t=new JSONObject().put("uid","abc").put("city","南京").put("date","2028-02-29")
                .put("orders",orders).put("days",new JSONArray().put(day));
        JSONObject db=new JSONObject().put("trips",new JSONArray().put(t));
        AlertPlan first=new AlertPlan(db,opt,china,now);
        List<AlertPlan.Event> e=first.events;
        test(e.size()==8);
        test(e.get(0).at==at("2028-02-28T23:15"));
        test(e.get(0).date.equals("2028-02-29"));
        test(e.get(1).at==at("2028-02-29T07:30"));
        test(e.get(2).label.equals("核对订单"));test(e.get(3).at==at("2028-02-29T09:15"));
        test(e.get(4).at==at("2028-02-29T11:00"));test(e.get(5).at==at("2028-02-29T13:05"));
        test(e.get(6).at==at("2028-02-29T14:45"));test(e.get(7).at==at("2028-03-01T11:45"));
        test(e.stream().map(x->x.key).distinct().count()==e.size());
        for(AlertPlan.Event event:e)test(!event.json().toString().matches(".*(私人|不要写入).*"));
        test(first.cities.get("南京").get(0).date.equals("2028-02-29"));
        AlertPlan later=new AlertPlan(db,opt,china,at("2028-03-02T00:00"));test(later.cities.isEmpty()&&later.events.isEmpty());
        AlertPlan far=new AlertPlan(db,opt,china,at("2028-02-25T22:45"));test(far.cities.isEmpty()&&far.hasFuture);
        t.put("trash",true);AlertPlan removed=new AlertPlan(db,opt,china,now);test(removed.events.isEmpty()&&!removed.hasFuture);
        t.put("trash",false);
        test(new AlertPlan(db,new AlertPlan.Options(new JSONObject()),china,now).events.isEmpty());
        test(new AlertPlan(db,new AlertPlan.Options(new JSONObject().put("booking",true)),china,now).events.size()==5);
        test(new AlertPlan(db,new AlertPlan.Options(new JSONObject().put("depart",true)),china,now).events.size()==3);
        test(new AlertPlan.Options(new JSONObject().put("leave",123456)).leave==30);
        t.put("orders",new JSONArray().put(order("ticket","09:30").put("name","旅行地")));
        test(new AlertPlan(db,opt,china,now).events.size()==2);
        t.put("orders",new JSONArray().put(order("flight","19:30").put("status","pending")));
        test(new AlertPlan(db,opt,china,now).events.stream().anyMatch(x->x.label.contains("待确认")));
        t.put("orders",new JSONArray());stop.put("selected",false);test(new AlertPlan(db,opt,china,now).events.isEmpty());
        q.put("scheduled",true);test(new AlertPlan(db,opt,china,now).events.size()==1);
        stop.put("selected",true);day.put("dirty",false).put("history",new JSONArray().put(new JSONObject()
                .put("plan",new JSONObject().put("timeline",new JSONArray()))));
        test(new AlertPlan(db,opt,china,now).events.size()==1);
        day.put("dirty",true);test(new AlertPlan(db,opt,china,now).events.size()==2);
        test(new AlertPlan(db,opt,ZoneId.of("Asia/Tokyo"),now).events.get(0).at==at("2028-02-29T06:30"));
        JSONObject dry=wx("多云","14:00:00",15,"1-3"),rain=wx("小雨","18:00:00",14,"4");
        String date="2028-02-29";
        test(AlertPlan.change(null,dry,date,now).isEmpty());
        test(AlertPlan.change(null,rain,date,now).contains("行前"));
        test(AlertPlan.change(dry,rain,date,now).contains("小雨"));
        test(AlertPlan.change(rain,dry,date,now).isEmpty());
        test(AlertPlan.change(dry,rain,date,now+24*AlertPlan.HOUR).isEmpty());
        test(AlertPlan.change(dry,rain,"2028-03-01",now).isEmpty());
        test(AlertPlan.change(dry,wx("晴","18:20:00",12,"1").put("adcode","100000"),date,now).isEmpty());
        test(AlertPlan.change(dry,wx("多云","18:30:00",12,"2-4"),date,now).isEmpty());
        test(AlertPlan.change(dry,wx("多云","18:30:00",9,"2-4"),date,now).contains("9°"));
        test(AlertPlan.change(dry,wx("多云","18:30:00",16,"6-7"),date,now).contains("风力"));
        test(!AlertPlan.fresh(new JSONObject(),now));
        test(!AlertPlan.fresh(wx("雪","23:59:30",-5,"4"),now));
        System.out.println("AlertPlan offline checks passed: "+n);
    }
}
