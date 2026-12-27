package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import java.util.LinkedHashMap;
import java.util.UUID;

/**
 * Selection for a read-only package requote, not a booking. The provider's
 * plan IDs never enter the page, exported files or the model request.
 * No preBookParam or traveler information is ever retained.
 * Access is serialized with supplier sessions in OfferService.
 */
final class RoomPicks {
    private record Pick(String hotel,String room,String rate,String city,String in,String out,
                        int adults,String ages,long at,String name,String plan,String meal,String bed,String cancellation) {}
    private final LinkedHashMap<String,Pick> picks=new LinkedHashMap<>();
    private static String ageKey(JSONObject q){
        JSONArray a=q.optJSONArray("ages");
        return a==null?"[]":a.toString();
    }
    private static JSONObject envelope(JSONObject data){
        return data.has("roomTypes")?data:data.optJSONObject("data");
    }
    private static String reference(JSONObject o,String name){
        String s=o.isNull(name)?"":o.optString(name,"");
        return s.matches("[A-Za-z0-9_][A-Za-z0-9_:.~-]{0,119}")?s:"";
    }
    void clear(){picks.clear();}
    void publish(JSONObject q,JSONObject raw,JSONObject filtered,long now)throws Exception{
        if(q.optInt("rooms")!=1)return;
        JSONObject body=envelope(raw),page=envelope(filtered);
        String hotel=q.optString("hotelId","");
        if(body==null||page==null||!hotel.matches("[1-9]\\d{0,17}")||
                !hotel.equals(body.optString("hotelId","")))return;
        JSONArray types=body.optJSONArray("roomTypes"),rows=page.optJSONArray("roomTypes");
        if(types==null||rows==null||rows.length()!=types.length())return;
        picks.entrySet().removeIf(e->!WebFares.current(e.getValue().at,now));
        int added=0;
        for(int r=0;r<types.length()&&added<250;r++){
            JSONObject type=types.optJSONObject(r),result=rows.optJSONObject(r);
            if(type==null||result==null||type.optInt("maxOccupancy",0)<q.optInt("adults")+(q.optJSONArray("ages")==null?0:q.optJSONArray("ages").length()))continue;
            String room=reference(type,"roomTypeId");
            if(room.isEmpty()||!type.optString("roomTypeName").equals(result.optString("roomTypeName")))continue;
            JSONArray ratePlans=type.optJSONArray("ratePlans"),rates=result.optJSONArray("ratePlans");
            if(rates==null||ratePlans==null||rates.length()!=ratePlans.length())continue;
            for(int i=0;i<rates.length()&&added<250;i++){
                JSONObject plan=ratePlans.optJSONObject(i),destination=rates.optJSONObject(i);
                if(plan==null||destination==null||plan.optInt("count",0)<1)continue;
                String rate=reference(plan,"vendorRatePlanId");
                if(rate.isEmpty()||!plan.optString("rmbPrices").equals(destination.optString("rmbPrices"))||
                        !plan.optString("ratePlanName").equals(destination.optString("ratePlanName")))continue;
                String ref=UUID.randomUUID().toString();
                while(picks.size()>=750)picks.remove(picks.keySet().iterator().next());
                picks.put(ref,new Pick(hotel,room,rate,q.optString("to"),q.optString("start"),q.optString("end"),
                        q.optInt("adults"),ageKey(q),now,type.optString("roomTypeName"),plan.optString("ratePlanName"),
                        plan.optString("mealText"),type.optString("bedType"),plan.optString("cancelDesc")));
                destination.put("roomRef",ref);
                added++;
            }
        }
    }

    /** Recheck exactly the selected rate for each night. Never accept an
     * inventory result from a similarly named room or another board plan. */
    static final class Nights {
        private final Pick pick;
        private final java.time.LocalDate start;
        final int count;
        private final JSONArray list=new JSONArray();
        private int sum=0,stock=Integer.MAX_VALUE;
        private Nights(Pick pick,java.time.LocalDate today)throws Exception{
            this.pick=pick;start=java.time.LocalDate.parse(pick.in);
            count=(int)java.time.temporal.ChronoUnit.DAYS.between(start,java.time.LocalDate.parse(pick.out));
            OfferQuery.check(!start.isBefore(today)&&count>=2&&count<=5,"逐晚核价支持 2–5 晚。更长的入住请查整段报价。");
        }
        private String day(){return start.plusDays(list.length()).toString();}
        JSONObject args()throws Exception{
            OfferQuery.check(list.length()<count,"已经完成逐晚核价。");
            JSONArray children=new JSONArray(pick.ages);
            JSONObject a=McpWire.obj("checkIn",day(),"checkOut",start.plusDays(list.length()+1).toString(),
                    "adultNum",pick.adults,"childNum",children.length(),"roomNum",1,"hotelId",Long.parseLong(pick.hotel));
            if(children.length()>0)a.put("childAges",children);
            return a;
        }
        void accept(JSONObject raw)throws Exception{
            JSONObject body=envelope(raw);
            OfferQuery.check(list.length()<count&&body!=null&&!Boolean.FALSE.equals(raw.opt("success"))&&
                    !Boolean.FALSE.equals(body.opt("success"))&&pick.hotel.equals(body.optString("hotelId"))&&
                    day().equals(body.optString("checkIn",day()))&&
                    start.plusDays(list.length()+1).toString().equals(body.optString("checkOut",start.plusDays(list.length()+1).toString())),
                    "未核对到同一入住日及门店，不合计。");
            JSONArray types=body.optJSONArray("roomTypes");
            int price=0,rooms=0;
            if(types!=null)for(int i=0;i<types.length();i++){
                JSONObject room=types.optJSONObject(i);
                if(room==null||!pick.room.equals(reference(room,"roomTypeId"))||!pick.name.equals(room.optString("roomTypeName"))||
                        !pick.bed.equals(room.optString("bedType"))||room.optInt("maxOccupancy",0)<pick.adults+new JSONArray(pick.ages).length())continue;
                JSONArray rates=room.optJSONArray("ratePlans");
                if(rates==null)continue;
                for(int j=0;j<rates.length();j++){
                    JSONObject r=rates.optJSONObject(j);
                    if(r==null||!pick.rate.equals(reference(r,"vendorRatePlanId"))||!pick.plan.equals(r.optString("ratePlanName"))||
                            !pick.meal.equals(r.optString("mealText"))||!pick.cancellation.equals(r.optString("cancelDesc")))continue;
                    int p=OpenInventory.cents(r.opt("rmbPrices"));
                    OfferQuery.check(price==0&&p>0&&r.optInt("count",0)>0,day()+" 的余房或价格不明确，不合计。");
                    price=p;rooms=r.optInt("count");
                }
            }
            OfferQuery.check(price>0&&sum<=1000000000-price,day()+" 未找到相同的房型、餐食和退改条款，不合计。");
            list.put(McpWire.obj("day",day(),"amount",price));
            stock=Math.min(stock,rooms);sum+=price;
        }
        JSONObject result(long now)throws Exception{
            OfferQuery.check(list.length()==count&&WebFares.current(pick.at,now),"报价不全或已过期，请重新查房。");
            return McpWire.obj("days",list,"at",pick.at,"total",sum,"stock",stock,"rooms",1,"start",pick.in,"end",pick.out);
        }
    }
    Nights nights(String ref,long now,java.time.LocalDate today)throws Exception{
        Pick pick=picks.get(ref);
        OfferQuery.check(pick!=null&&WebFares.current(pick.at,now),"房型已过期，请重新查询。");
        return new Nights(pick,today);
    }

    /** This runs before any provider call. A stale selection must never
     * silently downgrade to a hotel-wide or city-wide recommendation. */
    void bind(JSONObject q,OfferQuery call,long now)throws Exception{
        String ref=q.optString("roomRef","");
        if(ref.isEmpty())return;
        Pick pick=picks.get(ref);
        OfferQuery.check(call.kind.equals("bundle")&&pick!=null&&WebFares.current(pick.at,now),
                "房型报价已过期，请重新查询酒店或解除房型限定。");
        OfferQuery.check(pick.in.equals(q.optString("start"))&&pick.out.equals(q.optString("end"))&&
                pick.city.equals(q.optString("to"))&&pick.adults==q.optInt("adults")&&pick.ages.equals(ageKey(q))&&
                q.optInt("rooms")==1&&q.optBoolean("hotel",false)&&q.optString("keyword","").isEmpty()&&
                !q.optBoolean("breakfast",false),"入住条件已变更，请重新选择房型。");
        JSONArray specs=call.args.getJSONArray("resourceSpecs");
        for(int i=0;i<specs.length();i++){
            JSONObject spec=specs.getJSONObject(i);
            if(!"HOTEL".equals(spec.optString("resourceType")))continue;
            spec.getJSONObject("hotel").put("hotelId",pick.hotel).put("roomId",pick.room).put("ratePlanId",pick.rate);
            return;
        }
        throw new McpWire.Problem("组合没有住宿，请解除房型限定。");
    }
}
