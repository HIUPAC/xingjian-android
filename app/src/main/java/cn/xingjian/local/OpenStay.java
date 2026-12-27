package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import okhttp3.HttpUrl;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.Set;
import static cn.xingjian.local.McpWire.obj;
import static cn.xingjian.local.OfferQuery.check;

/** Anonymous, read-only Pilot connector. Directory and rate are different tools.
 * Keep the opaque hotel ID out of the web UI and out of shareable trip data. */
final class OpenStay {
    interface Register { String keep(OpenInventory.Pick value); }
    interface Resolve { OpenInventory.Pick recover(String key,String signature,long at)throws Exception; }
    private OpenStay(){}

    static boolean link(String href){
        if(href==null||href.length()>1400||!href.matches("https://(?:(?:www|app)\\.)?pilotplans\\.com/[^\\\\\\s#]+"))return false;
        if(href.contains("/.")||href.contains("%")||href.endsWith("/login"))return false;
        HttpUrl u=HttpUrl.parse(href);
        if(u==null||u.fragment()!=null||!u.encodedPath().matches("/(?:stay|stays|hotel|hotels)/[A-Za-z0-9_\\-]{3,180}/?"))return false;
        for(int i=0;i<u.querySize();i++){
            String val=u.queryParameterValue(i);
            if(!u.queryParameterName(i).matches("(?i)(?:check_?in|check_?out|in|out|rooms|guests|adults|children|currency|children_?ages|occupancy)")||
                    val==null||!val.matches("[0-9A-Z,\\[\\] -]{1,80}"))return false;
        }
        return u.querySize()==u.queryParameterNames().size();
    }
    private static String text(JSONObject o,String name,int size){
        return OpenInventory.word(o,name,size);
    }
    private static boolean same(JSONObject o,String field,String expected){
        return !o.has(field)||expected.equals(o.optString(field));
    }
    static JSONObject query(WebFares owner,OpenInventory.Reader api,JSONObject q,String to,LocalDate date,int adults,
                            long at,String signature,String ref,Register remember,Resolve pick)throws Exception{
        String start=date.toString(),end=q.optString("end","");
        long nights=ChronoUnit.DAYS.between(date,LocalDate.parse(end));
        check(nights>0&&nights<=30,"请核对离店日期，每次可查询 1 到 30 晚。");
        JSONArray ages=q.optJSONArray("ages");
        int rooms=OpenInventory.count(q,"rooms",8);
        check(rooms==1&&(ages==null||ages.length()==0),"此房价源只核对一间房的成人价。多间房或携儿童请查组合方案。");
        String keyword=q.optString("keyword","").trim();
        if(!keyword.isEmpty())keyword=OpenInventory.term(keyword,60);
        signature+="|"+end+"|"+rooms+"|"+keyword;
        if(!ref.isEmpty()){
            OpenInventory.Pick hotel=pick.recover(ref,signature,at);
            JSONObject data=api.read("pilot","get_room_rates_for_hotel",
                    obj("hotel_id",hotel.id,"check_in",start,"check_out",end,"guests",adults));
            return rates(owner,hotel,data,start,end,adults,nights,at);
        }
        String location=(keyword.isEmpty()?"":keyword+", ")+to+", 中国";
        JSONObject data=api.read("pilot","search_hotels",obj("location",location,"check_in",start,"check_out",end,
                "guests",adults,"rooms",rooms,"currency","CNY","guest_nationality","CN","limit",8));
        JSONArray rows=data.optJSONArray("hotels"),choices=new JSONArray();
        Set<String> ids=new HashSet<>();
        if(rows!=null)for(int i=0;i<Math.min(rows.length(),20);i++){
            JSONObject item=rows.optJSONObject(i);
            if(item==null)continue;
            String id=item.optString("id",""),title=text(item,"name",140),address=text(item,"address",170);
            String href=item.optString("url","");
            if(!ids.add(id)||!id.matches("[a-zA-Z0-9_./+=:\\-]{1,2048}")||title.isEmpty()||!link(href))continue;
            String handle=remember.keep(new OpenInventory.Pick(signature,id,title,href,address,at));
            choices.put(obj("title",title,"sub",address,"ref",handle));
        }
        check(choices.length()>0,"没有找到带酒店专属详情的结果，可换用城市名或途牛查房型。");
        return obj("choices",choices,"at",at,"provider","pilot");
    }
    private static JSONObject rates(WebFares owner,OpenInventory.Pick hotel,JSONObject data,String start,String end,
                                    int adults,long nights,long at)throws Exception{
        check(same(data,"hotel_id",hotel.id)&&same(data,"check_in",start)&&same(data,"check_out",end)&&
                same(data,"guests",String.valueOf(adults)),"酒店返回的入住条件有变，请重新查询。");
        JSONArray rates=data.optJSONArray("rates"),rows=new JSONArray();
        Set<String> unique=new HashSet<>();
        if(rates!=null)for(int i=0;i<Math.min(120,rates.length());i++){
            JSONObject r=rates.optJSONObject(i);
            if(r==null||!same(r,"hotel_id",hotel.id)||!same(r,"check_in",start)||!same(r,"check_out",end)
                    ||!same(r,"guests",String.valueOf(adults))||r.optInt("max_occupancy",adults)<adults||!r.optBoolean("available",true))continue;
            String room=text(r,"room_name",132),board=text(r,"board_type",80);
            if(room.isEmpty()||!r.optString("currency",data.optString("currency")).equals("CNY"))continue;
            // A nightly value is sufficient only for one night. Never extrapolate.
            int total=OpenInventory.cents(r.opt("total_price"));
            if(total<1&&nights==1)total=OpenInventory.cents(r.opt("price"));
            if(total<1)continue;
            String policy=r.opt("refundable") instanceof Boolean?(r.optBoolean("refundable")?"可退，见时限":"不可退款"):"";
            String info=board+(policy.isEmpty()?"":(board.isEmpty()?"":" · ")+policy);
            if(!unique.add(room+"|"+info+"|"+total))continue;
            String summary=start+" — "+end+" · "+adults+" 位成人 · 1 间 · "+room+(info.isEmpty()?"":" · "+info);
            String key=owner.remember(new WebFares.Detail("hotel",hotel.href,hotel.title,start,end,room,at,summary));
            rows.put(obj("kind","hotel","hotelName",hotel.title,"title",room,"room",room,"sub",hotel.title,"info",info,
                    "nights",nights,"rooms",1,"vendor","Pilot","adults",adults,"start",start,"end",end,"unit",total,
                    "total",total,"currency","CNY","level","dated","booking",key,"option",room));
        }
        check(rows.length()>0,"平台没有返回可核对的房型人民币总价，请换用途牛或其他酒店。");
        return obj("provider","pilot","rows",rows,"at",at);
    }
}
