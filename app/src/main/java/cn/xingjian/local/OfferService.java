package cn.xingjian.local;

import android.app.Activity;
import org.json.JSONArray;
import org.json.JSONObject;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.function.Consumer;

/** Supplier sessions are kept in process only. No background polling or retry after a rate limit. */
final class OfferService {
    private final Map<String,McpWire> sessions=new HashMap<>();
    private final ArrayDeque<Long> recent=new ArrayDeque<>();
    private volatile int epoch;
    private long last;
    private final Map<String,String> pages=new HashMap<>();
    private final Map<String,Long> pageTimes=new HashMap<>();
    private final Map<String,java.util.Set<String>> seen=new HashMap<>();
    private final RoomPicks roomPicks=new RoomPicks();
    final TuniuLogin login;

    private static String proof(OfferQuery query,JSONObject row){
        JSONObject args=query.args;
        // Bind every detail lookup to the supplier's latest result, not an
        // arbitrary ID, another date or a different pair of cities.
        return switch(query.kind){
            case "hotel","room" -> args.optString("checkIn")+"|"+args.optString("checkOut")+"|"+row.optString("hotelId","");
            case "flight","cabin" -> args.optString("departureDate")+"|"+args.optString("departureCityName")+"|"+
                    args.optString("arrivalCityName")+"|"+row.optString("flightNumber",row.optString("flightNo",""));
            case "rail","seat" -> args.optString("departureDate")+"|"+row.optString("trainNum")+"|"+
                    row.optString("departStationName",row.optString("departureStationName",""))+"|"+
                    row.optString("destStationName",row.optString("arrivalStationName",""));
            default -> "";
        };
    }
    private static String parentKind(String kind){
        return switch(kind){
            case "seat" -> "rail";
            case "cabin" -> "flight";
            case "room" -> "hotel";
            default -> "";
        };
    }

    OfferService(Activity a,ExecutorService io,Consumer<String> event){
        login=new TuniuLogin(a,io,event,this::clear);
    }
    private synchronized void clear(){
        ++epoch;roomPicks.clear();sessions.clear();pages.clear();pageTimes.clear();seen.clear();
    }
    private void trim(long now){
        while(!recent.isEmpty()&&(now-recent.peekFirst()>=60000||now<recent.peekFirst()))recent.removeFirst();
    }
    private JSONObject nightly(JSONObject input,int observed)throws Exception{
        int identity=login.generation();
        RoomPicks.Nights nights;
        synchronized(this){
            long now=System.currentTimeMillis();trim(now);
            nights=roomPicks.nights(input.optString("roomRef",""),now,LocalDate.now(ZoneId.of("Asia/Shanghai")));
            OfferQuery.check(recent.size()+nights.count<=5,"本分钟剩余额度不足逐晚核价，请一分钟后再试。");
        }
        McpWire wire=login.channel("hotel");
        for(int i=0;i<nights.count;i++){
            synchronized(this){
                long now=System.currentTimeMillis();trim(now);
                OfferQuery.check(observed==epoch&&identity==login.generation(),"连接已变化，请重新查询。");
                OfferQuery.check(recent.size()<5,"剩余额度不足，未合计房价。");
                recent.addLast(now);
            }
            try{nights.accept(wire.call("tuniuHotelDetail",nights.args()));}
            catch(McpWire.Problem error){login.rejected(identity,"hotel",error.status);throw error;}
        }
        OfferQuery.check(observed==epoch&&identity==login.generation(),"请重新查询。");
        return nights.result(System.currentTimeMillis());
    }
    JSONObject query(JSONObject input)throws McpWire.Problem{
        int start=epoch;
        try{
            if("nightly".equals(input.optString("kind")))return nightly(input,start);
            OfferQuery call=OfferQuery.build(input,LocalDate.now(ZoneId.of("Asia/Shanghai")));
            int identity=login.generation();
            String state=login.state(call.service);
            if(!"on".equals(state)&&!"key".equals(state)&&!"renew".equals(state))
                throw new McpWire.Problem("请先在手机授权途牛的这类查询。",401);
            McpWire wire;JSONObject args=call.args;
            int page=input.optInt("page",1);
            String signature=call.kind+":"+args;
            long time=System.currentTimeMillis();
            synchronized(this){
                if(time-last>5*60000L||time<last){sessions.clear();pages.clear();pageTimes.clear();seen.clear();}
                last=time;
                roomPicks.bind(input,call,time);
                trim(time);
                if(recent.size()>=5)throw new McpWire.Problem("已查询 5 次，请在 "+Math.max(1,(60999-time+recent.peekFirst())/1000)+" 秒后重试。",429);
                if(page>1){
                    OfferQuery.check(page<=50&&call.kind.matches("hotel|flight|rail")&&pages.containsKey(signature)
                            &&time-pageTimes.get(signature)<5*60000L,"本次查询已过期，请重新查价。");
                    args=McpWire.obj("queryId",pages.get(signature),"pageNum",page);
                    if(call.kind.equals("flight"))args.put("departureCityName",call.args.get("departureCityName"))
                            .put("arrivalCityName",call.args.get("arrivalCityName")).put("departureDate",call.args.get("departureDate"));
                }
                String parent=parentKind(call.kind);
                if(!parent.isEmpty()){
                    OfferQuery.check(page==1&&seen.containsKey(parent)&&seen.get(parent).contains(proof(call,call.args)),
                            "查价上下文已变化，请从最新搜索结果重新选择。");
                }
                wire="renew".equals(state)?null:sessions.get(call.service);
            }
            // Reading Keystore may take time. Do not hold the session lock across a key read.
            if(wire==null)wire=login.channel(call.service);
            synchronized(this){
                OfferQuery.check(start==epoch,"途牛连接已切换，请重新查询。");
                if(recent.size()>=5)throw new McpWire.Problem("已到查询频率上限，请稍后重试。",429);
                sessions.put(call.service,wire);recent.addLast(time);
            }
            JSONObject raw;
            try{raw=wire.call(call.name,args);}
            catch(Exception failure){
                synchronized(this){sessions.remove(call.service);}
                if(failure instanceof McpWire.Problem problem)login.rejected(identity,call.service,problem.status);
                throw failure;
            }
            JSONObject filtered=call.filtered(raw);
            synchronized(this){
                OfferQuery.check(start==epoch,"途牛连接已切换，请重新查询。");
                if(call.kind.equals("room"))roomPicks.publish(input,raw,filtered,System.currentTimeMillis());
                if(call.kind.matches("hotel|flight|rail")){
                    java.util.Set<String> ids=seen.computeIfAbsent(call.kind,k->new java.util.HashSet<>());
                    if(page==1)ids.clear();
                    JSONObject envelope=filtered.optJSONObject("data");
                    if(envelope==null)envelope=filtered;
                    JSONArray rows=envelope.optJSONArray("hotel".equals(call.kind)?"hotels":"data");
                    if(rows!=null)for(int i=0;i<rows.length();i++){
                        if(rows.optJSONObject(i)!=null&&ids.size()<1000)ids.add(proof(call,rows.getJSONObject(i)));
                    }
                }
                if(page==1){pages.remove(signature);pageTimes.remove(signature);}
                String query=raw.optString("queryId","");
                if(call.kind.matches("hotel|flight|rail")&&!query.isEmpty()&&query.length()<4096){
                    if(pages.size()>32){pages.clear();pageTimes.clear();}
                    pages.put(signature,query);pageTimes.put(signature,time);
                }
                return McpWire.obj("body",filtered,"at",System.currentTimeMillis(),"page",page,
                        "more",pages.containsKey(signature)&&raw.optInt("totalPageNum",1)>page&&page<50);
            }
        }catch(McpWire.Problem e){throw e;}
        catch(java.time.DateTimeException e){throw new McpWire.Problem("请填写有效的出行日期。");}
        catch(java.io.IOException e){throw new McpWire.Problem("无法连接途牛，请检查网络后重试。");}
        catch(Exception e){throw new McpWire.Problem("没有读到完整报价，请检查条件后重新查询。");}
    }
}
