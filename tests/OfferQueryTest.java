package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.Arrays;
import static cn.xingjian.local.McpWire.obj;

/** Offline contract checks; all test inputs stay in the JVM. No credentials, payment or vendor traffic. */
public final class OfferQueryTest {
    static final LocalDate FIRST=LocalDate.of(2028,2,28);
    static int n;
    interface Work{void run()throws Exception;}
    static void check(boolean b){n++;if(!b)throw new AssertionError("check #"+n);}
    static void reject(Work op)throws Exception {
        try{op.run();}catch(Exception expected){n++;return;}
        throw new AssertionError("expected rejection #"+(n+1));
    }
    static OfferQuery call(JSONObject q)throws Exception{return OfferQuery.build(q,FIRST);}
    static JSONObject base(String kind)throws Exception{
        return obj("kind",kind,"from","甲城","to","乙城","adults",2,"rooms",1,"ages",new JSONArray(),
            "start","2028-02-28","end","2028-03-01","route","rail","hotel",true,"rt",true,
            "keyword","东街","extraField","NOT_FOR_VENDOR");
    }
    static void requestChecks()throws Exception{
        for(String kind:new String[]{"rail","flight","hotel","ticket","room","seat","cabin","bundle"}){
            JSONObject q=base(kind).put("hotelId","1414").put("scenic","园区").put("visit",2)
                    .put("stationFrom","甲城北").put("stationTo","乙城南").put("code","G12");
            OfferQuery c=call(q);
            String name=switch(kind){
                case "rail" -> "searchLowestPriceTrain";
                case "flight" -> "searchLowestPriceFlight";
                case "hotel" -> "tuniuHotelSearch";
                case "ticket" -> "query_cheapest_tickets";
                case "room" -> "tuniuHotelDetail";
                case "seat" -> "queryTrainDetail";
                case "cabin" -> "multiCabinDetails";
                case "bundle" -> "package_booking_create";
                default -> throw new AssertionError();
            };
            check(c.name.equals(name));check(!c.args.toString().contains("NOT_FOR_VENDOR"));
            check(Arrays.asList("train","flight","ticket","hotel","package-booking").contains(c.service));
            reject(()->call(q.put("start","2028-01-01")));
            reject(()->call(q.put("start","2028-02-30")));
            reject(()->call(q.put("start","2030-03-01")));
            reject(()->call(q.put("start","2028-02-28").put("adults",0)));
        }
        for(String k:new String[]{"","TRAIN","train","flightSubmit","orders","http://x","confirm","delete","tools/call"})
            reject(()->call(base(k)));
        check(!call(base("rail")).args.has("ages"));
        check(call(base("rail")).args.getString("searchType").equals("5"));
        check(call(base("ticket").put("scenic","  甲园  ")).args.getString("scenic_name").equals("甲园"));
        check(call(base("ticket").put("to","").put("scenic","园")).args.length()==2);
        check(call(base("flight")).args.length()==3);
        check(call(base("hotel").put("ages",new JSONArray().put(3))).args.getInt("childNum")==1);
        check(call(base("room").put("hotelId","23456")).args.getInt("roomNum")==1);
        JSONObject a=call(base("bundle").put("fast",true).put("ages",new JSONArray().put(1))
                .put("breakfast",true).put("scenic","园区").put("visit",2)).args;
        check(a.getJSONObject("baseInfo").getInt("tripDays")==3);
        check(a.getJSONObject("baseInfo").getInt("childCount")==1);
        JSONArray spec=a.getJSONArray("resourceSpecs");
        check(spec.length()==4);
        check(spec.getJSONObject(0).getJSONObject("hotel").getInt("roomCount")==1);
        check(spec.getJSONObject(0).getJSONObject("hotel").getJSONObject("requirements").getInt("minBreakfastCount")==1);
        check(spec.getJSONObject(1).getJSONObject("train").getJSONArray("day").getInt(0)==1);
        check(spec.getJSONObject(1).getJSONObject("train").getJSONArray("trainTypes").length()==3);
        check(spec.getJSONObject(2).getJSONObject("train").getJSONArray("day").getInt(0)==3);
        check(spec.getJSONObject(2).getJSONObject("train").getString("startCityName").equals("乙城"));
        check(spec.getJSONObject(3).getJSONObject("ticket").getString("personTypeName").equals("UNLIMITED"));
        check(spec.getJSONObject(3).getJSONObject("ticket").getString("selectionStrategy").equals("EXACT_MATCH"));
        check(spec.getJSONObject(3).getJSONObject("ticket").getJSONArray("day").getInt(0)==2);
        check(!a.toString().contains("order")&&!a.toString().contains("confirmed"));
        JSONObject flight=call(base("bundle").put("route","flight").put("economy",true)).args.getJSONArray("resourceSpecs")
                .getJSONObject(1).getJSONObject("flight");
        check(flight.getString("journeyScope").equals("ROUND_TRIP"));
        check(flight.getString("internationalFlag").equals("DOMESTIC"));
        check(flight.getString("cabinType").equals("ECONOMY"));
        JSONObject stay=call(base("bundle").put("route","stay").put("from","").put("scenic","园").put("visit",1)).args;
        check(stay.getJSONObject("baseInfo").getString("startCityName").equals("乙城"));
        check(stay.getJSONArray("resourceSpecs").length()==2);
        check(call(base("bundle").put("rt",false).put("end","2028-02-28").put("visit",1).put("scenic","园")).args.getJSONArray("resourceSpecs").length()==2);
        for(String invalid:new String[]{""," A@地址 ","/abc","甲\n乙","<tag>"})reject(()->call(base("flight").put("from",invalid)));
        for(String id:new String[]{"0","1|","-10","012","1.0","12345678901234567890"})reject(()->call(base("room").put("hotelId",id)));
        reject(()->call(base("seat").put("code","???")));
        reject(()->call(base("cabin").put("code","MU123\n")));
        reject(()->call(base("bundle").put("from","乙城")));
        reject(()->call(base("bundle").put("rooms",3)));
        reject(()->call(base("bundle").put("adults",2.5)));
        reject(()->call(base("bundle").put("scenic","园").put("visit",4)));
        reject(()->call(base("bundle").put("hotel",false)));
        reject(()->call(base("bundle").put("route","stay")));
        reject(()->call(base("bundle").put("route","both")));
        reject(()->call(base("bundle").put("route","flight").put("ages",new JSONArray().put(0))));
        for(Object bad:new Object[]{1.1,-1,18,120,"5"})reject(()->call(base("bundle").put("ages",new JSONArray().put(bad))));
        reject(()->call(base("hotel").put("end","2028-02-28")));
        reject(()->call(base("ticket").put("scenic","")));
    }
    static void filters()throws Exception{
        OfferQuery c=call(base("rail"));
        JSONObject safe=c.filtered(obj("successCode",true,"queryId","hidden-field","displayHint","hidden-field",
            "data",new JSONArray().put(obj("trainNum","G11","resId","hidden-field","price",obj("ydzPrice","62.5","swzPrice",""),
            "seatAvailable",obj("ydzNum",0),"address","https://hidden-field.invalid","contact","hidden-field"))));
        check(!safe.toString().contains("hidden-field"));
        check(safe.getJSONArray("data").getJSONObject(0).getJSONObject("price").getString("ydzPrice").equals("62.5"));
        check(safe.getJSONArray("data").getJSONObject(0).getJSONObject("seatAvailable").getInt("ydzNum")==0);
        OfferQuery f=call(base("flight"));
        JSONObject a=f.filtered(obj("successCode",true,"cabinInfo",new JSONArray().put(obj("cabinPriceId","internal","totalTax","0","baggageInfo","随身"))));
        check(!a.toString().contains("internal")&&a.toString().contains("随身"));
        reject(()->c.filtered(obj("successCode",false)));
        reject(()->c.filtered(obj("error",obj("info","supplier error"))));
        JSONObject msg=obj("start","2028-02-28","end","2028-03-01","count",2,"preference","均衡","budget",300000,
            "memo","not-passed","choices",new JSONArray().put(obj("id","Q1","kind","rail","total",128000,"time","07:50",
                    "operator","not-passed","parts",new JSONArray().put(obj("kind","rail","amount",128000,"personal","not-passed")))));
        msg.getJSONArray("choices").getJSONObject(0).put("features",new JSONArray().put("商务座").put("不应发送备注"));
        String ai=OfferQuery.brief(msg.toString());
        check(ai.contains("商务座")&&!ai.contains("不应发送备注"));
        check(ai.startsWith("[JSON]")&&ai.contains("128000")&&!ai.contains("not-passed")&&ai.contains("07:50"));
        reject(()->OfferQuery.brief(msg.put("preference","文字").toString()));
        reject(()->OfferQuery.brief(msg.put("preference","均衡").put("count",10).toString()));
        msg.getJSONArray("choices").getJSONObject(0).put("kind","order");
        reject(()->OfferQuery.brief(msg.put("count",2).toString()));
        reject(()->McpWire.tuniu("order",false,""));
        reject(()->McpWire.tuniu("flight",false,null));
        JSONObject raw=obj("jsonrpc","2.0","id",3,"result",obj("structuredContent",safe));
        check(McpWire.content(McpWire.result(raw,3)).toString().equals(safe.toString()));
        reject(()->McpWire.result(raw,2));
        reject(()->McpWire.result(obj("jsonrpc","2.0","id",1,"error",obj("code",429)),1));
        reject(()->McpWire.content(obj("isError",true,"structuredContent",safe)));
        reject(()->McpWire.content(new JSONObject()));
        JSONObject rpc=obj("content",new JSONArray().put(obj("type","text","text","说明\n"+safe+"\n")));
        check(McpWire.content(rpc).toString().equals(safe.toString()));
        reject(()->McpWire.bounded(new ByteArrayInputStream(new byte[9]),8));
    }
    static String callback(String query,String headers)throws Exception{
        String packet="GET /oauth/callback?"+query+" HTTP/1.1\r\n"+headers+"\r\n\r\n";
        return PhoneReturn.accept(new ByteArrayInputStream(packet.getBytes(StandardCharsets.US_ASCII)),45454,"abc");
    }
    static void phone()throws Exception{
        for(String service:new String[]{"train","flight","hotel","ticket","package-booking"}){
            String callback="http://127.0.0.1:45454/oauth/callback";
            okhttp3.FormBody form=PhoneReturn.exchange(service,"input+a","client","verifier",callback);
            java.util.Map<String,String> fields=new java.util.HashMap<>();
            for(int i=0;i<form.size();i++)fields.put(form.name(i),form.value(i));
            check(fields.size()==6&&!fields.containsKey("client_secret"));
            check(callback.equals(fields.get("redirect_uri"))&&"input+a".equals(fields.get("code")));
            check(("https://openapi.tuniu.cn/hybrid/mcp/"+service).equals(fields.get("resource")));
        }
        reject(()->McpWire.tuniuResource(null));
        reject(()->McpWire.tuniuResource("orders"));
        reject(()->McpWire.tuniuResource("https://example.com"));
        String host="Host: 127.0.0.1:45454",ok="state=abc&code=demo%2Bx";
        check("demo+x".equals(callback(ok,host)));
        check("".equals(callback("state=abc&error=access_denied",host)));
        check("".equals(callback(ok+"&error=denied",host)));
        check("".equals(callback("state=abc",host)));
        for(String h:new String[]{host+"\r\n"+host,"Host: 127.0.0.1:1","Host: example.org","Host: localhost:45454",""})
            check(callback(ok,h)==null);
        for(String q:new String[]{"state=wrong&code=test",ok+"&code=again",ok+"&state=abc",ok+"&state=bad",
            ok+"&iss=https://other.invalid",ok+"#frag","code=value",ok+"%xx"})check(callback(q,host)==null);
        reject(()->PhoneReturn.accept(new ByteArrayInputStream(new byte[0]),45454,"a"));
        check(PlatformLinks.packageName("rail").equals("com.MobileTicket"));
        check(PlatformLinks.packageName("didi").equals("com.sdu.didi.psnger"));
        check(PlatformLinks.packageName("amap").equals("com.autonavi.minimap"));
        check(PlatformLinks.packageName("other")==null&&PlatformLinks.web("other")==null);
        String p="118.788,32.008,甲站 &门#口";
        PlatformLinks.Directions w=PlatformLinks.directions("",p,"walking");
        check(w.app.contains("OnFootNavi")&&w.app.contains("lat=32.008000&lon=118.788000&dev=0"));
        check(w.web.startsWith("https://uri.amap.com/navigation?")&&w.web.contains("mode=walk"));
        check(w.route.contains("&t=2")&&w.route.contains("%26")&&!w.route.contains("#"));
        check(PlatformLinks.directions("",p,"driving").app.startsWith("androidamap://navi?"));
        check(PlatformLinks.directions(p,p,"transit").app.contains("&t=1"));
        check(PlatformLinks.directions(p,p,"bicycling").route.contains("&t=3"));
        check(PlatformLinks.directions("",p,"custom")==null);
        for(String t:new String[]{"","181,0,站","0,91,站","0,0,未知","NaN,0,X","1,2,X\n","https://example.com"})
            check(PlatformLinks.directions("",t,"walking")==null);
        for(String kind:new String[]{"tnRail","tnFlight","tnTicket","tnHotel"})
            check(TravelAction.site(kind).startsWith("https://m.tuniu.com/"));
        check(TravelAction.site("https://example.com")==null);
    }
    static void selection()throws Exception{
        JSONObject a=base("bundle").put("outNo","G16").put("backNo","D42");
        JSONArray s=call(a).args.getJSONArray("resourceSpecs");
        check(s.getJSONObject(1).getJSONObject("train").getString("trainNo").equals("G16"));
        check(s.getJSONObject(2).getJSONObject("train").getString("trainNo").equals("D42"));
        check(s.getJSONObject(2).getJSONObject("train").getString("selectionStrategy").equals("EXACT_MATCH"));
        reject(()->call(a.put("rt",false)));
        reject(()->call(a.put("rt",true).put("outNo","K816").put("fast",true)));
        JSONObject f=base("bundle").put("route","flight").put("outNo","KN5978").put("backNo","KN5977");
        JSONObject leg=call(f).args.getJSONArray("resourceSpecs").getJSONObject(1).getJSONObject("flight");
        check(leg.getString("returnFlightNo").equals("KN5977")&&leg.getString("flightNo").equals("KN5978"));
        check(leg.getString("selectionStrategy").equals("EXACT_MATCH"));
        reject(()->call(f.put("outNo","")));
        reject(()->call(f.put("outNo","KN5978;")));
        RoomPicks picks=new RoomPicks();
        JSONObject q=base("room").put("hotelId","12345");
        JSONObject rate=obj("ratePlanName","方案","count",1,"vendorRatePlanId","vrp_001","rmbPrices","200","preBookParam","do_not_relay");
        JSONObject type=obj("roomTypeId","rt_001","roomTypeName","房间","maxOccupancy",2,"ratePlans",new JSONArray().put(rate));
        JSONObject body=obj("hotelId",12345,"roomTypes",new JSONArray().put(type));
        OfferQuery request=call(q);
        JSONObject response=request.filtered(body);
        picks.publish(q,body,response,1234567890L);
        check(!response.toString().contains("vrp_001")&&!response.toString().contains("rt_001")&&!response.toString().contains("do_not_relay"));
        String ref=response.getJSONArray("roomTypes").getJSONObject(0).getJSONArray("ratePlans").getJSONObject(0).getString("roomRef");
        check(ref.length()==36);
        RoomPicks.Nights dates=picks.nights(ref,1234567990L,FIRST);
        check(dates.count==2&&dates.args().getString("checkOut").equals("2028-02-29"));
        dates.accept(body);
        reject(()->dates.result(1234568000L));
        check(dates.args().getString("checkIn").equals("2028-02-29"));
        rate.put("rmbPrices","161.53");
        dates.accept(body);
        JSONObject price=dates.result(1234568000L);
        check(price.getInt("total")==36153&&price.getJSONArray("days").length()==2&&!price.toString().contains("vrp_"));
        reject(dates::args);reject(()->dates.accept(body));reject(()->dates.result(1235167990L));
        reject(()->picks.nights(ref,1235167990L,FIRST));
        for(String key:new String[]{"vendorRatePlanId","ratePlanName","count","rmbPrices","mealText","cancelDesc"}){
            JSONObject changed=new JSONObject(body.toString());
            changed.getJSONArray("roomTypes").getJSONObject(0).getJSONArray("ratePlans").getJSONObject(0).put(key,"changed");
            reject(()->picks.nights(ref,1234567990L,FIRST).accept(changed));
        }
        rate.put("rmbPrices","200");
        JSONObject next=base("bundle").put("keyword","").put("roomRef",ref);
        OfferQuery bundle=call(next);
        picks.bind(next,bundle,1234567990L);
        JSONObject pinned=bundle.args.getJSONArray("resourceSpecs").getJSONObject(0).getJSONObject("hotel");
        check("12345".equals(pinned.getString("hotelId"))&&"rt_001".equals(pinned.getString("roomId"))&&"vrp_001".equals(pinned.getString("ratePlanId")));
        check(!pinned.has("preferences")&&!pinned.has("requirements")&&!bundle.args.toString().contains("do_not_relay"));
        for(long t:new long[]{1234567889L,1235167890L})reject(()->picks.bind(next,call(next),t));
        for(String key:new String[]{"to","keyword","roomRef","start","end","adults","ages","rooms","hotel","breakfast"}){
            JSONObject wrong=new JSONObject(next.toString());
            wrong.put(key,switch(key){
                case "start"->"2028-02-29"; case "end"->"2028-03-02"; case "adults"->1;
                case "ages"->new JSONArray().put(5);case "rooms"->2;case "hotel"->false;case "breakfast"->true;
                default->"changed";
            });
            reject(()->picks.bind(wrong,call(wrong),1234567890L));
        }
        picks.clear();reject(()->picks.bind(next,call(next),1234567890L));
        rate.put("count",0);
        JSONObject empty=request.filtered(body);
        picks.publish(q,body,empty,1234567890L);
        check(!empty.toString().contains("roomRef"));
    }
    public static void main(String[] argv)throws Exception{
        requestChecks();filters();phone();selection();
        System.out.println("OfferQuery / MCP / OAuth callback / platform handoff: "+n+" checks passed");
    }
}
