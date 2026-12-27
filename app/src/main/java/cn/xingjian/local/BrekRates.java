package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import okhttp3.HttpUrl;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.HashSet;
import java.util.Set;

import static cn.xingjian.local.McpWire.obj;
import static cn.xingjian.local.OpenInventory.word;
import static cn.xingjian.local.OfferQuery.check;

/**
 * Brek's public, read-only room offers. Ignore directory floor prices,
 * masked bands and unavailable/sold-out offers. Keep the public benchmark
 * distinct from a wholesale quote (which may require platform login).
 * A price always belongs to a property, a rate, a full stay and a party.
 */
final class BrekRates {
    interface Rates { FxReference latest(); }
    private static final Set<String> KEYS=Set.of("checkin","checkout","adults","children","ages","roomArrangements",
            "wholesaleExperience","source","utm_source","utm_medium","utm_campaign","mcp_request_id","rooms");
    private static final String ORIGIN="https://www.brek.com/stay/";
    static boolean link(String href){
        if(href==null||href.length()>1400||!href.startsWith(ORIGIN)||href.contains("\\")||href.indexOf('#')>=0)return false;
        HttpUrl u=HttpUrl.parse(href);
        if(u==null||!u.encodedPath().matches("/stay/[0-9a-f]{24}")||!href.startsWith(ORIGIN+u.encodedPath().substring(6)+"?")||
                u.queryParameterNames().size()!=u.querySize()||!KEYS.containsAll(u.queryParameterNames()))return false;
        for(String k:u.queryParameterNames()){
            String s=u.queryParameter(k);
            if("ages".equals(k)&&"".equals(s))continue;
            if(s==null||!s.matches(k.equals("roomArrangements")?"[a-zA-Z0-9\\[\\],: \"{}]{2,880}":"[a-zA-Z0-9_.,\\-]{1,105}"))return false;
        }
        try{
            LocalDate d=LocalDate.parse(u.queryParameter("checkin"));
            LocalDate end=LocalDate.parse(u.queryParameter("checkout"));
            return end.isAfter(d)&&end.compareTo(d.plusDays(30))<=0&&u.queryParameter("adults").matches("[1-9]")&&
                    u.queryParameter("children").matches("[0-5]");
        }catch(RuntimeException invalid){return false;}
    }

    private final String start,end,title,city,signature;
    private final int adults,rooms;
    private final JSONArray ages;
    private final long nights;
    private final boolean preferPublic;

    BrekRates(JSONObject q,String to,LocalDate date,int adults,String prefix)throws Exception{
        this.start=date.toString();this.end=q.getString("end");
        this.city=to;this.adults=adults;
        this.preferPublic=q.optBoolean("preferPublic",true);
        this.nights=ChronoUnit.DAYS.between(date,LocalDate.parse(end));
        check(nights>0&&nights<=30,"请选择一至三十晚的入住时间。");
        this.rooms=OpenInventory.count(q,"rooms",8);
        this.ages=q.optJSONArray("ages")==null?new JSONArray():q.getJSONArray("ages");
        check(adults>=rooms&&adults<=8*rooms&&ages.length()<=5&&adults+ages.length()<=9,"请核对人数，每间至少一位成人。");
        for(int i=0;i<ages.length();i++){
            int n=ages.optInt(i,-1);
            check(ages.opt(i) instanceof Number&&n>=0&&n<=17&&ages.optDouble(i)==n,"请按周岁填写儿童年龄。");
        }
        String value=q.optString("keyword","").trim();
        this.title=value.isEmpty()?"":OpenInventory.term(value,60);
        this.signature=prefix+"|"+end+"|"+rooms+"|"+ages+"|"+title;
    }
    private JSONObject args()throws Exception{
        JSONObject args=obj("destination",city,"checkinDate",start,"checkoutDate",end,
                "adults",adults,"rooms",rooms,"currency","USD");
        if(ages.length()>0)args.put("children",ages.length()).put("childrenAges",ages);
        return args;
    }
    private boolean covers(JSONObject stay){
        if(stay==null||!start.equals(stay.optString("checkinDate"))||!end.equals(stay.optString("checkoutDate"))||
                !stay.optString("currency").equals("USD")||stay.optInt("adults",-1)!=adults||stay.optInt("rooms",-1)!=rooms||
                stay.optInt("children",-1)!=ages.length())return false;
        JSONArray a=stay.optJSONArray("childrenAges");
        return (a==null&&ages.length()==0)||(a!=null&&a.toString().equals(ages.toString()));
    }
    /** For a room handoff, verify the platform's URL instead of fabricating
     * a reservation query. Multi-room allocations may not be dropped. */
    boolean carries(String href,String id,JSONObject stay)throws Exception{
        if(!link(href))return false;
        HttpUrl u=HttpUrl.get(href);
        if(!u.encodedPath().equals("/stay/"+id)||!start.equals(u.queryParameter("checkin"))||
                !end.equals(u.queryParameter("checkout"))||!String.valueOf(adults).equals(u.queryParameter("adults"))||
                !String.valueOf(ages.length()).equals(u.queryParameter("children")))return false;
        String a=u.queryParameter("ages");
        if(ages.length()>0&&!ages.join(",").equals(a)||ages.length()==0&&a!=null&&!a.isEmpty())return false;
        if(u.queryParameter("rooms")!=null&&!String.valueOf(rooms).equals(u.queryParameter("rooms")))return false;
        String allocation=u.queryParameter("roomArrangements");
        if(allocation==null)return rooms==1;
        try{
            JSONArray specs=new JSONArray(allocation),actual=stay.getJSONArray("roomArrangements");
            if(specs.length()!=rooms||actual.length()!=rooms)return false;
            int numAdults=0,numChildren=0;
            for(int i=0;i<rooms;i++){
                JSONObject part=specs.getJSONObject(i),announced=actual.getJSONObject(i);
                int n=part.getInt("adults");
                JSONArray child=part.getJSONArray("childrenAges");
                if(n<1||n!=announced.getInt("adults")||part.optInt("infants",0)!=0||
                  !child.toString().equals(announced.getJSONArray("childrenAges").toString())||
                  child.length()!=part.optInt("children",child.length()))return false;
                numAdults+=n;numChildren+=child.length();
            }
            return numAdults==adults&&numChildren==ages.length();
        }catch(Exception mismatch){return false;}
    }

    JSONObject lookup(WebFares owner,OpenInventory.Reader api,String ref,int page,long at,OpenStay.Register register,
                      OpenStay.Resolve resolve,Rates fx)throws Exception{
        check(page>=1&&page<=10,"酒店页码超出范围，请重新搜索。");
        if(!ref.isEmpty()){
            OpenInventory.Pick hotel=resolve.recover(ref,signature,at);
            JSONObject result=api.read("brek","get_accommodation_offers",args().put("propertyId",hotel.id));
            return prices(owner,hotel.id,result,at,fx);
        }
        JSONArray choices=new JSONArray();
        Set<String> ids=new HashSet<>();
        if(!title.isEmpty()&&page==1){
            JSONObject result;
            try{result=api.read("brek","get_accommodation_offers",args().put("hotelName",title));}
            catch(McpWire.Problem unlisted){
                if(unlisted.status!=McpWire.Problem.MISSING_HOTEL)throw unlisted;
                result=new JSONObject();
            }
            JSONObject item=result.optJSONObject("property");
            if(item!=null&&WebFares.normal(title).equals(WebFares.normal(word(item,"name",160)))&&
               result.optString("propertyId").matches("[0-9a-f]{24}")&&result.optJSONArray("offers")!=null&&result.getJSONArray("offers").length()>0)
                return prices(owner,result.getString("propertyId"),result,at,fx);
            // A provider can return an English brand name for a Chinese
            // query. Offer that exact property for review, never auto-book it.
            if(item!=null&&covers(result.optJSONObject("stay"))&&
                    !word(item,"name",160).isEmpty()&&result.optString("propertyId").matches("[0-9a-f]{24}")&&
                    result.optString("propertyId").equals(item.optString("id"))){
                String id=item.getString("id"),name=word(item,"name",160),address=word(item,"address",160);
                String key=register.keep(new OpenInventory.Pick(signature,id,name,"",address,at));
                choices.put(obj("ref",key,"title",name,"sub",address));
                ids.add(id);
            }
        }
        JSONObject result=api.read("brek","search_accommodations",args().put("page",page));
        check(covers(result.optJSONObject("search")),"酒店平台未确认查询日期、房间数或入住人数。");
        JSONArray list=result.optJSONArray("accommodations");
        if(list!=null)for(int i=0;i<Math.min(list.length(),60);i++){
            JSONObject p=list.optJSONObject(i);
            if(p==null)continue;
            String id=p.optString("id",""),name=word(p,"name",160),location=word(p,"address",160);
            String tag=location.isEmpty()?word(p,"city",64):location;
            if(name.isEmpty()||!id.matches("[0-9a-f]{24}")||!ids.add(id))continue;
            String key=register.keep(new OpenInventory.Pick(signature,id,name,"",tag,at));
            choices.put(obj("ref",key,"title",name,"sub",tag));
        }
        check(choices.length()>0,"未找到可供选择的酒店。请改用酒店全名或另一平台。");
        return obj("provider","brek","choices",choices,"at",at,"page",page,
                "more",result.optInt("page",1)==page&&page<10&&result.optInt("totalPages",1)>page);
    }
    private JSONObject prices(WebFares owner,String id,JSONObject data,long at,Rates fx)throws Exception{
        JSONObject stay=data.optJSONObject("stay"),hotel=data.optJSONObject("property");
        check(covers(stay)&&id.equals(data.optString("propertyId"))&&id.equals(hotel==null?null:hotel.optString("id")),
                "供应方没有确认同一酒店、入住日期、房数和人数。");
        String name=word(hotel,"name",160);
        check(!name.isEmpty(),"酒店名缺失。");
        JSONArray offers=data.optJSONArray("offers"),rows=new JSONArray();
        Set<String> unique=new HashSet<>();
        FxReference exchange=null;
        boolean tried=false;
        if(offers!=null)for(int i=0;i<Math.min(offers.length(),90);i++){
            JSONObject r=offers.optJSONObject(i);
            if(r==null||!id.equals(r.optString("propertyId")))continue;
            String href=r.optString("detailsUrl",""),room=word(r,"roomTypeName",130);
            if(room.isEmpty()||!carries(href,id,stay))continue;
            JSONObject sale=r.optJSONObject("wholesale");
            if(sale==null||!"available".equals(sale.optString("availability"))||!"USD".equals(sale.optString("currency"))
               ||!Boolean.TRUE.equals(sale.opt("includesTaxesAndFees"))||!sale.isNull("maskedTotal")&&!sale.optString("maskedTotal").isEmpty())continue;
            int wholesale=OpenInventory.cents(sale.opt("total"));
            if(wholesale<=0)continue;
            JSONObject compare=r.optJSONObject("comparison");
            int listed=compare!=null&&"USD".equals(compare.optString("currency"))&&
                    "Public Rate".equalsIgnoreCase(compare.optString("label"))&&
                    Boolean.TRUE.equals(compare.opt("includesTaxesAndFees"))&&
                    (compare.isNull("maskedTotal")||compare.optString("maskedTotal").isEmpty())&&
                    (compare.isNull("availability")||"available".equals(compare.optString("availability")))?
                        OpenInventory.cents(compare.opt("total")):-1;
            boolean usePublic=preferPublic&&listed>0;
            int usd=usePublic?listed:wholesale;
            String atProperty=word(r,"payAtProperty",32);
            boolean settled=atProperty.matches("\\$0(\\.00)?|USD\\s*0(\\.00)?");
            int capacity=r.isNull("occupancyMax")?-1:r.optInt("occupancyMax",-1);
            if(capacity>=0&&capacity*rooms<adults+ages.length())continue;
            String meal=flag(r,"breakfastIncluded","含早餐","不含早餐");
            String terms=flag(r,"refundable","可退，注意时限","不可退款");
            String cancel=word(r,"cancellationSummary",200);
            String beds=word(r,"beds",90);
            String info=join(beds,meal,terms,cancel);
            if(!unique.add(room+"|"+info+"|"+capacity+"|"+wholesale+"|"+listed+"|"+atProperty))continue;
            boolean usable=settled&&(usePublic||!preferPublic);
            if(usable&&!tried){exchange=fx.latest();tried=true;}
            int cny=!usable||exchange==null?-1:exchange.convert(usd);
            String label=(usePublic?"公开价 ":"批发价（平台可能要求登录） ")+"US$"+BigDecimal.valueOf(usd,2).toPlainString();
            String selection=start+" — "+end+" · "+adults+" 成人"+(ages.length()==0?"":" "+ages.length()+" 儿童")+
                    " · "+rooms+" 间 · "+room+" · "+join(beds,meal,terms,cancel,label);
            String handle=owner.remember(new WebFares.Detail("hotel",href,name,start,end,room,at,selection));
            rows.put(obj("kind","hotel","vendor","Brek","title",room,"room",room,"hotelName",name,"option",room,
                    "start",start,"end",end,"adults",adults,"rooms",rooms,"ages",ages,"nights",nights,"level","dated",
                    "info",info,"meal",meal,"beds",beds,"available",true,"policy",terms,"detail",cancel,"max",capacity,
                    "booking",handle,"currency","USD","foreign",usd,"wholesale",!usePublic,"wholesaleTotal",wholesale,"publicTotal",listed>0?listed:JSONObject.NULL,"taxIncluded",true,"atProperty",atProperty,
                    "total",cny>0?cny:JSONObject.NULL,"unit",cny>0?cny:JSONObject.NULL,
                    "exchangeDay",exchange==null?"":exchange.day.toString(),"exchangeRate",exchange==null?"":exchange.rate(),
                    "reason",preferPublic&&!usePublic?"没有可核对的公开价，批发价未计入预算。":!settled?"到店费用待核对，未计入预算。":cny<=0?"汇率未更新，仅展示美元原价，未计入人民币预算。":""));
        }
        check(rows.length()>0,"未返回含税的可售房型总价，未使用打码价格或低价区间。");
        return obj("provider","brek","rows",rows,"at",at);
    }
    private static String flag(JSONObject r,String key,String yes,String no){
        return r.opt(key) instanceof Boolean?(r.optBoolean(key)?yes:no):"";
    }
    private static String join(String... parts){
        StringBuilder b=new StringBuilder();
        for(String s:parts)if(!s.isEmpty())b.append(b.length()==0?"":" · ").append(s);
        return b.toString();
    }
}
