package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static cn.xingjian.local.McpWire.obj;
import static cn.xingjian.local.OfferQuery.check;

/**
 * Free, read-only supply. A user's search can disclose only the criteria on
 * the form. Supplier handles stay native. They are bound to the search, expire
 * in ten minutes, and are not usable to query another date or a different room.
 */
final class OpenInventory {
    interface Reader { JSONObject read(String channel,String tool,JSONObject args) throws Exception; }
    private static final Pattern AIR=Pattern.compile("https://(?:www\\.)?kiwi\\.com/u/[a-zA-Z0-9_-]{5,90}");
    private static final Pattern TOUR=Pattern.compile("https://www\\.jtrholidays\\.com/activity/[a-z0-9][a-z0-9_-]{1,186}/?");
    private static final Pattern GROUP=Pattern.compile("(?i)\\bgroup of ([1-9])\\b");
    private static final DateTimeFormatter SHORT_DAY=DateTimeFormatter.ofPattern("dd/MM/uuuu",Locale.ROOT);
    private static final ZoneId LOCAL=ZoneId.of("Asia/Shanghai");
    private final WebFares owner;
    private final Reader api;
    private final LinkedHashMap<String,Pick> catalog=new LinkedHashMap<>();
    static final class Pick {
        final String signature,id,title,href,label;
        final long at;
        Pick(String signature,String id,String title,String href,String label,long at){
            this.signature=signature;this.id=id;this.title=title;this.href=href;this.label=label;this.at=at;
        }
    }
    OpenInventory(WebFares owner,Reader api){this.owner=owner;this.api=api;}
    synchronized void clear(){catalog.clear();}
    private synchronized String remember(Pick item){
        catalog.values().removeIf(d->!WebFares.current(d.at,item.at));
        while(catalog.size()>=200)catalog.remove(catalog.keySet().iterator().next());
        String key=UUID.randomUUID().toString();
        catalog.put(key,item);return key;
    }
    private synchronized Pick pick(String key,String signature,long at)throws Exception{
        Pick p=catalog.get(key);
        check(p!=null&&WebFares.current(p.at,at)&&p.signature.equals(signature),"人数、日期或商品已变动，请重新查询。");
        return p;
    }
    static boolean link(String kind,String href){
        if(href==null||href.length()>1400)return false;
        return switch(kind){
            case "flight" -> AIR.matcher(href).matches();
            case "ticket" -> TOUR.matcher(href).matches();
            case "hotel" -> BrekRates.link(href)||OpenStay.link(href);
            default -> false;
        };
    }
    static String word(JSONObject o,String key,int len){
        return o!=null&&o.opt(key) instanceof String?WebFares.clean(o.optString(key),len):"";
    }
    static String term(String value,int length)throws McpWire.Problem{
        String s=value.trim();
        check(!s.isEmpty()&&s.length()<=length&&!s.matches(".*\\d{7}.*")&&
                s.matches("[\\p{L}0-9 .·'’（）()\\-【】]+"),"请只填写地名或酒店，不要输入网址、联系方式或订单号。");
        return s;
    }
    static int cents(Object money){
        if(money==null||money==JSONObject.NULL)return -1;
        String number=String.valueOf(money).trim();
        if(!number.matches("[0-9]{1,8}(?:\\.[0-9]{1,2})?"))return -1;
        try{
            int result=new BigDecimal(number).movePointRight(2).intValueExact();
            return result>0&&result<=1000000000?result:-1;
        }catch(ArithmeticException e){return -1;}
    }
    private static String city(String raw)throws McpWire.Problem{
        return WebFares.city(term(raw,34));
    }
    static int count(JSONObject o,String key,int max)throws Exception{
        int value=o.optInt(key,-1);
        check(o.opt(key) instanceof Number&&value>0&&value<=max&&o.optDouble(key)==value,"请核对成人数和房间数。");
        return value;
    }
    JSONObject query(JSONObject q,LocalDate today,long at)throws Exception {
        String provider=q.optString("provider"),kind=q.optString("kind");
        boolean plane="kiwi".equals(provider)&&"flight".equals(kind);
        boolean tickets="jtr".equals(provider)&&"ticket".equals(kind);
        boolean hotel=("pilot".equals(provider)||"brek".equals(provider))&&"hotel".equals(kind);
        check(plane||tickets||hotel,"渠道与查价类型不符。");
        int adults=count(q,"adults",9);
        String start=q.getString("start");
        LocalDate date=LocalDate.parse(start);
        check(!date.isBefore(today)&&!date.isAfter(today.plusDays(365))&&start.equals(date.toString()),"请核对查询日期。");
        JSONArray ages=q.optJSONArray("ages");
        check(ages==null||ages.length()==0||hotel,"儿童票请使用途牛组合查询。");
        String to=city(q.optString("to",""));
        check(!to.isEmpty(),"请填写目的城市。");
        String ref=q.optString("ref","");
        if(plane){
            String from=city(q.optString("from",""));
            check(!from.isEmpty()&&!from.equals(to)&&ref.isEmpty(),"请分别填写出发城市和到达城市。");
            return flights(q,from,to,date,adults,at);
        }
        String signature=provider+"|"+to+"|"+date+"|"+adults;
        if(tickets){
            String location=term(q.optString("cityEnglish",""),50);
            check(location.matches("[A-Za-z][A-Za-z.' -]{1,49}"),"请补充城市英文名或拼音。");
            signature+="|"+location;
            if(!ref.isEmpty())return admission(pick(ref,signature,at),start,adults,at);
            JSONObject result=api.read("jtr","search_activities",obj("destination",location,"limit",50));
            JSONArray rows=result.optJSONArray("activities"),choices=new JSONArray();
            java.util.Set<String> unique=new java.util.HashSet<>();
            if(rows!=null)for(int i=0;i<Math.min(50,rows.length());i++){
                JSONObject v=rows.optJSONObject(i);
                if(v==null||!WebFares.normal(location).equals(WebFares.normal(word(v,"city",50))))continue;
                String title=word(v,"title",140),id=word(v,"activity_id",36),address=v.optString("booking_url","");
                if(!link("ticket",address)||!id.matches("[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}")||
                        title.isEmpty()||!unique.add(id))continue;
                String name=word(v,"city",50)+" · "+word(v,"country",60);
                String handle=remember(new Pick(signature,id,title,address,name,at));
                // The search price_from is deliberately not a selectable quote.
                choices.put(obj("title",title,"sub",name,"ref",handle));
            }
            check(choices.length()>0,"JTR 在这座城市未找到可核对的景区，可用去哪儿查看票种或用途牛查住游组合。");
            return obj("choices",choices,"at",at,"provider","jtr");
        }
        if("brek".equals(provider))return new BrekRates(q,to,date,adults,signature)
                .lookup(owner,api,ref,q.optInt("page",1),at,this::remember,this::pick,FxReference::latest);
        return OpenStay.query(owner,api,q,to,date,adults,at,signature,ref,this::remember,this::pick);
    }
    private JSONObject flights(JSONObject q,String from,String to,LocalDate date,int adults,long at)throws Exception{
        String start=date.toString(),filter=q.optString("number","").toUpperCase(Locale.ROOT);
        check(filter.matches("[A-Z0-9]{0,12}"),"请核对航班号。");
        String cabin=q.optString("cabin","M");
        check(cabin.matches("M|W|C|F"),"请重新选择舱等。");
        String cabinLabel=switch(cabin){case "C" -> "商务舱";case "F" -> "头等舱";case "W" -> "超级经济舱";default -> "经济舱";};
        String expected=switch(cabin){case "C" -> "business";case "F" -> "first";case "W" -> "premiumeconomy";default -> "economy";};
        JSONObject v=api.read("kiwi","search-flight",obj("flyFrom",from,"flyTo",to,"departureDate",SHORT_DAY.format(date),
                "adults",adults,"cabinClass",cabin,"max_sector_stopovers",0,"currency","CNY","locale","zh","sort","price"));
        JSONObject p=v.optJSONObject("passengers");
        check(v.isNull("error")&&p!=null&&p.optInt("adults",-1)==adults&&p.optInt("children",0)==0&&
                p.optInt("infants",0)==0&&"CNY".equals(v.optString("currency")),"Kiwi.com 未确认本次人数或人民币报价。");
        JSONArray records=v.optJSONArray("itineraries"),rows=new JSONArray();
        java.util.Set<String> unique=new java.util.HashSet<>();
        if(records!=null)for(int i=0;i<Math.min(records.length(),80);i++){
            JSONObject item=records.optJSONObject(i);
            if(item==null||!"oneway".equals(item.optString("tripType"))||!item.isNull("inbound"))continue;
            String url=item.optString("bookingUrl","");
            int sum=cents(item.opt("price"));
            JSONObject leg=item.optJSONObject("outbound");
            if(!link("flight",url)||sum<1||leg==null||leg.optInt("stops",-1)!=0)continue;
            JSONArray segments=leg.optJSONArray("segments");
            if(segments==null||segments.length()!=1||segments.optJSONObject(0)==null)continue;
            JSONObject s=segments.getJSONObject(0);
            String no=word(s,"flightNumber",11).replace(" ","").toUpperCase(Locale.ROOT);
            String dep=word(s,"departureTime",26),arr=word(s,"arrivalTime",26);
            String a=word(s,"from",3),b=word(s,"to",3);
            if(!no.matches("[A-Z0-9]{2}[0-9]{1,5}[A-Z]?")||(!filter.isEmpty()&&!no.equals(filter))||
                    !a.matches("[A-Z]{3}")||!b.matches("[A-Z]{3}")||a.equals(b)||
                    !leg.optString("from").equals(a)||!leg.optString("to").equals(b)||
                    !leg.optString("departureTime").equals(dep)||!leg.optString("arrivalTime").equals(arr)||
                    !dep.startsWith(start+"T")||!expected.equals(WebFares.normal(word(s,"cabinClass",24)))||
                    !expected.equals(WebFares.normal(word(leg,"cabinClass",24))))continue;
            long depart;
            try{
                depart=LocalDateTime.parse(dep).atZone(LOCAL).toInstant().toEpochMilli();
                if(depart<=at||!LocalDateTime.parse(arr).isAfter(LocalDateTime.parse(dep)))continue;
            }catch(java.time.DateTimeException bad){continue;}
            // The domestic comparison assumes China local time on both legs.
            if(!china(s.optString("fromCountry"))||!china(s.optString("toCountry")))continue;
            String source=word(s,"fromName",64),dest=word(s,"toName",64);
            if(source.isEmpty()||dest.isEmpty()||!unique.add(url))continue;
            String variant=cabinLabel+" · "+adults+" 人",title=no+" · "+cabinLabel;
            String booking=owner.remember(new WebFares.Detail("flight",url,no,start,start,cabinLabel,at,
                    start+" "+dep.substring(11,16)+" · "+no+" · "+variant+" · "+a+" → "+b+" · ¥"+BigDecimal.valueOf(sum,2).toPlainString()));
            // price is already for the returned passenger set, not per person.
            rows.put(obj("kind","flight","title",title,"code",no,"fareClass",cabinLabel,"unit",sum,"total",sum,
                "start",start,"adults",adults,"vendor","Kiwi.com","partyPrice",true,"currency","CNY",
                "stationFrom",source,"stationTo",dest,"departureIata",a,"arrivalIata",b,
                "route",source+" → "+dest,"time",dep.substring(11,16),"until",arr.substring(11,16),
                "minutes",Math.max(0,s.optInt("durationSeconds",0)/60),"departAt",depart,
                "info",word(s,"carrierName",68)+" · "+adults+" 位成人 · 直飞","booking",booking));
        }
        check(rows.length()>0,"Kiwi.com 未返回匹配日期、人数与舱等的国内直飞航班。请查途牛舱价或调整条件。");
        return obj("provider","kiwi","at",at,"rows",rows);
    }
    private static boolean china(String value){return value.matches("中国|中国大陆|中國|China|CN|中国内地");}

    private JSONObject admission(Pick product,String start,int adults,long at)throws Exception{
        JSONObject v=api.read("jtr","check_availability",obj("activity_id",product.id,"date",start,"pax",adults));
        check(Boolean.TRUE.equals(v.opt("available"))&&start.equals(v.optString("date")),
                "该景区在所选日期未返回可售票种，请改日期或更换产品。");
        check(product.href.equals(v.optString("booking_url"))&&link("ticket",product.href),
                "景区预订地址已变化，请重新查询。");
        JSONArray options=v.optJSONArray("options"),rows=new JSONArray();
        java.util.Set<String> unique=new java.util.HashSet<>();
        if(options!=null)for(int i=0;i<Math.min(options.length(),80);i++){
            JSONObject o=options.optJSONObject(i);
            if(o==null||!Boolean.TRUE.equals(o.opt("available")))continue;
            String option=word(o,"option",160);
            JSONArray people=o.optJSONArray("pax_types");
            if(option.isEmpty()||people==null)continue;
            Matcher group=GROUP.matcher(option);
            boolean onlyGroup=group.find();
            if(onlyGroup&&Integer.parseInt(group.group(1))!=adults)continue;
            for(int j=0;j<Math.min(20,people.length());j++){
                JSONObject p=people.optJSONObject(j);
                if(p==null||!"CNY".equals(p.optString("currency"))||Boolean.FALSE.equals(p.opt("available")))continue;
                String type=word(p,"type",60),note=word(p,"note",145);
                int unit=cents(p.opt("price"));
                if(unit<1)continue;
                // Some products display a group price next to a single-adult
                // price. A pack for N is counted once, never N times.
                Matcher pack=GROUP.matcher(type);
                boolean exactGroup=pack.matches()&&Integer.parseInt(pack.group(1))==adults&&
                        note.toLowerCase(Locale.ROOT).matches("1\\s+package\\s*=\\s*"+adults+"\\s+(?:people|persons|pax)");
                String label=exactGroup?adults+" 人套票":switch(type.toLowerCase(Locale.ROOT)){
                    case "adult","adults" -> "成人票";
                    case "children","child" -> "儿童票";
                    case "senior","seniors" -> "长者票";
                    case "student" -> "学生票";
                    default -> "";
                };
                if(label.isEmpty()||onlyGroup&&!exactGroup||!unique.add(option+"|"+type+"|"+unit))continue;
                boolean adult=label.equals("成人票");
                long sum=unit*(long)(exactGroup?1:adults);
                boolean eligible=(exactGroup||adult)&&sum<=1000000000L;
                String variant=option+" · "+label;
                String count=exactGroup?"1 份":eligible?adults+" 张":"未核对人数";
                if(eligible)count+=" · ¥"+BigDecimal.valueOf(sum,2).toPlainString();
                String booking=owner.remember(new WebFares.Detail("ticket",product.href,product.title,start,start,option,at,
                        start+" · "+adults+" 人 · "+variant+" · "+count));
                rows.put(obj("kind","ticket","title",variant,"scenicName",product.title,"ticketName",option,"ticketLabel",label,
                        "sub",product.title+" · "+start,"info",note,"option",option,"level","dated","pack",exactGroup,
                        "adults",adults,"start",start,"unit",unit,"total",eligible?sum:JSONObject.NULL,
                        "reason",eligible?"":"与成人购票条件不同，仅展示票种单价。","booking",booking,"currency","CNY","vendor","JTR"));
                if(rows.length()>=120)break;
            }
            if(rows.length()>=120)break;
        }
        check(rows.length()>0,"该日没有可核对的人民币分票种报价，请更换日期或景区。");
        return obj("provider","jtr","rows",rows,"at",at);
    }
}

