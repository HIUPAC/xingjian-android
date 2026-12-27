package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import static cn.xingjian.local.McpWire.obj;

/** Fixed catalog: search & price a cart. No ordering, contacts, cancellation, payment or open-ended model tools. */
final class OfferQuery {
    final String service,name,kind;
    final JSONObject args;
    private OfferQuery(String kind,String service,String name,JSONObject args){
        this.kind=kind;this.service=service;this.name=name;this.args=args;
    }
    static void check(boolean ok,String why)throws McpWire.Problem{if(!ok)throw new McpWire.Problem(why);}
    private static String word(JSONObject o,String k,int max,boolean required)throws McpWire.Problem{
        String raw=o.opt(k) instanceof String?o.optString(k):"",s=raw.trim();
        check((!required||!s.isEmpty())&&s.length()<=max&&!raw.matches("(?s).*[\\p{Cntrl}<>|@/\\\\].*"),"请核对城市、景点或酒店名称。");
        return s;
    }
    private static int integer(JSONObject o,String k,int max)throws McpWire.Problem{
        int n=o.optInt(k,-1);check(n>0&&n<=max&&o.optDouble(k,-1)==n,"请核对人数、房间数与日期。");return n;
    }
    static OfferQuery build(JSONObject q,LocalDate today)throws Exception{
        String kind=q.optString("kind","");
        boolean pack=kind.equals("bundle");
        String route=pack?q.optString("route",""):kind.equals("seat")?"rail":kind.equals("cabin")?"flight":kind;
        boolean split=pack&&route.equals("airRail");
        boolean travel=route.equals("rail")||route.equals("flight")||split;
        String from=word(q,"from",30,travel),to=word(q,"to",30,!kind.equals("ticket"));
        check(!travel||!from.equals(to),"交通的出发城市和到达城市不能相同。");
        String start=q.optString("start","");
        LocalDate first=LocalDate.parse(start);
        check(!first.isBefore(today)&&!first.isAfter(today.plusDays(365)),"请选择今天起一年内的出行日期。");
        int adults=integer(q,"adults",9);
        if(travel&&!pack){
            JSONObject args=obj("departureCityName",from,"arrivalCityName",to,"departureDate",start);
            if(kind.equals("cabin")||kind.equals("seat")){
                String code=word(q,"code",12,true);
                check(code.matches("[0-9A-Za-z]{2,12}"),"请选择搜索返回的班次。");
                if(kind.equals("cabin"))return new OfferQuery(kind,"flight","multiCabinDetails",args.put("flightNo",code));
                return new OfferQuery(kind,"train","queryTrainDetail",obj("trainNum",code,"departureDate",start,
                        "departureStationName",word(q,"stationFrom",40,true),"arrivalStationName",word(q,"stationTo",40,true)));
            }
            if(kind.equals("rail"))args.put("searchType","5");
            return new OfferQuery(kind,kind.equals("rail")?"train":"flight",
                    kind.equals("rail")?"searchLowestPriceTrain":"searchLowestPriceFlight",args);
        }
        String scenic=word(q,"scenic",64,kind.equals("ticket"));
        if(kind.equals("ticket"))return new OfferQuery(kind,"ticket","query_cheapest_tickets",
                obj("scenic_name",scenic,"depart_date",start));
        check(pack||kind.equals("hotel")||kind.equals("room"),"请选择有效的查询类型。");
        String end=q.optString("end","");
        int days=(int)ChronoUnit.DAYS.between(first,LocalDate.parse(end))+1;
        int rooms=integer(q,"rooms",9);
        check(days>=(pack?1:2)&&days<=31,"请核对离店或返程日期，最多 30 晚。");
        check(rooms<=adults,"每间房至少安排一位成人。");
        JSONArray ages=q.optJSONArray("ages");
        if(ages==null)ages=new JSONArray();
        check(ages.length()<=5&&adults+ages.length()<=9,"一次最多查询 9 位旅客，含至多 5 名儿童。");
        for(int i=0;i<ages.length();i++){
            int age=ages.optInt(i,-1);
            check(ages.opt(i) instanceof Number&&age>=0&&age<=17&&ages.optDouble(i,-1)==age,"请填写每位儿童的实际周岁。");
            check(!(route.equals("flight")||split)||age>=2,"途牛机票组合不支持未满 2 周岁婴儿，请改选火车方案。");
        }
        String keyword=word(q,"keyword",60,false);
        if(!pack){
            JSONObject args=obj("checkIn",start,"checkOut",end,"adultNum",adults,"childNum",ages.length());
            if(ages.length()>0)args.put("childAges",ages);
            if(kind.equals("room")){
                String id=q.optString("hotelId","");
                check(id.matches("[1-9]\\d{0,17}"),"请从实时酒店结果选择房型。");
                args.put("hotelId",Long.parseLong(id)).put("roomNum",rooms);
                return new OfferQuery(kind,"hotel","tuniuHotelDetail",args);
            }
            args.put("cityName",to);
            if(!keyword.isEmpty())args.put("keyword",keyword);
            return new OfferQuery(kind,"hotel","tuniuHotelSearch",args);
        }
        check(travel||route.equals("stay"),"请选择交通方式或仅住游。");
        boolean withHotel=days>1&&q.optBoolean("hotel",true);
        check((split?2:travel?1:0)+(withHotel?1:0)+(scenic.isEmpty()?0:1)>=2,"组合查价至少需要两类资源，请补充景点、交通或住宿。");
        JSONObject info=obj("startCityName",from.isEmpty()?to:from,"destCityName",to,"departDate",start,
                "returnDate",end,"tripDays",days,"adultCount",adults,"childCount",ages.length());
        if(ages.length()>0)info.put("childAges",ages);
        JSONArray specs=new JSONArray();
        if(withHotel){
            JSONObject hotel=obj("roomCount",rooms);
            JSONObject must=new JSONObject();
            if(!keyword.isEmpty()){
                if(q.optBoolean("fixedHotel"))must.put("hotelName",keyword);
                else hotel.put("preferences",obj("locationKeyword",keyword));
            }
            String roomName=word(q,"roomTerm",50,false);
            if(!roomName.isEmpty())must.put("roomTypeKeyword",roomName);
            if(q.optBoolean("breakfast",false))must.put("minBreakfastCount",1);
            if(must.length()>0)hotel.put("requirements",must);
            specs.put(obj("resourceType","HOTEL","hotel",hotel));
        }
        boolean rt=q.optBoolean("rt",false);
        if(split)check(rt&&days>1,"空铁联程需要离开日之后的返程日期。");
        String outbound=q.optString("outNo",""),inbound=q.optString("backNo","");
        if(split)check(outbound.isEmpty()&&inbound.isEmpty(),"空铁联程请先取消班次限定。");
        if(!outbound.isEmpty()||!inbound.isEmpty()){
            String format=route.equals("rail")?"[A-Z]?\\d{1,5}":"[A-Z0-9]{2}\\d{3,4}[A-Z]?";
            check(travel&&(outbound.isEmpty()||outbound.matches(format))&&
                    (inbound.isEmpty()||rt&&inbound.matches(format)),"请检查指定车次或航班号。");
            check(!route.equals("flight")||!outbound.isEmpty(),"限定返程航班时需同时填写去程。");
            if(route.equals("rail")&&q.optBoolean("fast",false))
                check((outbound.isEmpty()||outbound.matches("[GCD]\\d+"))&&(inbound.isEmpty()||inbound.matches("[GCD]\\d+")),
                        "限定高铁时只支持 G、C、D 字头车次。");
        }
        if(route.equals("rail")){
            for(int i=0;i<(rt?2:1);i++){
                JSONObject rail=obj("day",new JSONArray().put(i==0?1:days),"startCityName",i==0?from:to,
                        "destCityName",i==0?to:from,"selectionStrategy","RECOMMEND_ALTERNATIVE");
                String number=i==0?outbound:inbound;
                if(!number.isEmpty())rail.put("trainNo",number).put("selectionStrategy","EXACT_MATCH");
                if(q.optBoolean("fast",false))rail.put("trainTypes",new JSONArray().put("HIGH_SPEED").put("INTERCITY").put("EMU"));
                specs.put(obj("resourceType","TRAIN","train",rail));
            }
        }else if(route.equals("flight")||split){
            JSONObject flight=obj("day",new JSONArray().put(1),"internationalFlag","DOMESTIC",
                    "journeyScope",rt&&!split?"ROUND_TRIP":"OUTBOUND","selectionStrategy","RECOMMEND_ALTERNATIVE");
            if(!outbound.isEmpty())flight.put("flightNo",outbound).put("selectionStrategy","EXACT_MATCH");
            if(!inbound.isEmpty())flight.put("returnFlightNo",inbound);
            if(q.optBoolean("economy",false))flight.put("cabinType","ECONOMY");
            specs.put(obj("resourceType","FLIGHT","flight",flight));
            if(split){
                // Outbound flight + inbound train are different real legs.
                // No dummy segment or unrelated purchase is added to get a rate.
                JSONObject rail=obj("day",new JSONArray().put(days),"startCityName",to,
                        "destCityName",from,"selectionStrategy","RECOMMEND_ALTERNATIVE");
                if(q.optBoolean("fast"))rail.put("trainTypes",new JSONArray().put("HIGH_SPEED").put("INTERCITY").put("EMU"));
                specs.put(obj("resourceType","TRAIN","train",rail));
            }
        }
        if(!scenic.isEmpty()){
            int day=integer(q,"visit",days);
            String type=ages.length()==0?"ADULT":"UNLIMITED";
            specs.put(obj("resourceType","TICKET","ticket",obj("day",new JSONArray().put(day),
                    "destCityName",to,"scenicName",scenic,"personTypeName",type,"selectionStrategy","EXACT_MATCH")));
        }
        // Creates a temporary selection/quotation on the supplier; it does not create an order.
        return new OfferQuery(kind,"package-booking","package_booking_create",obj("baseInfo",info,"resourceSpecs",specs));
    }
    private static final Set<String> ALLOWED=new HashSet<>(Arrays.asList((
            "data success successCode totalPageNum currentPageNum trainNum departStationName destStationName trainType departureTime arrivalTime duration price seatAvailable "+
            "flightNumber airlineCompany departureAirport arrivalAirport departureTerminal arrivalTerminal basePrice totalTax cabinClass remainingSeats totalDuration flyTime type craftType shareFlightNo "+
            "trainInfo seatInfo leftNumber seatStatus saleStatus arriveDate flightInfo cabinInfo cabinClassCodes buyCondition refundChangeRule baggageInfo mealCode "+
            "hotels hotelId hotelName starName address business commentScore lowestPrice cityName meal refund roomName roomArea distance "+
            "roomTypes roomTypeName bedType maxOccupancy roomSize floor ratePlans ratePlanName rmbPrices mealText cancelDesc count "+
            "scenic_name tickets startPrice departsDate startDate endDate ticketTypeName resName "+
            "resources resourceType resourceName priceInfo currency totalAmount scope verificationStatus priceChanged unitAmount quantity "+
            "hotel flight train ticket stay room ratePlan checkInDate checkOutDate nights roomCount hotelLevel breakfastCountsPerNight cancellationPolicy instantConfirm "+
            "nightlyPrices date amount taxIncluded adultPrice childPrice fareAmount airportTax fuelSurcharge fuelTax taxAmount "+
            "journeyScope flightItems outboundItems returnItems flightNo codeShare airlineName departureCityName arrivalCityName departureAirportName arrivalAirportName "+
            "departureAirportCode arrivalAirportCode departTime arriveTime departDate departureDate arrivalDate cabinCode cabinName trainNo trainTypeName "+
            "departureStation arrivalStation departureStationName arrivalStationName durationDay seatType seatName remainingCount "+
            "scenicName ticketResourceName useDate personTypeName enterTypeName advanceBookDay advanceBookHour cancelText").split(" ")));
    private static Object clean(Object src,int depth)throws Exception{
        if(depth>10||src==null||src==JSONObject.NULL)return null;
        if(src instanceof JSONArray){
            JSONArray in=(JSONArray)src,out=new JSONArray();
            for(int i=0;i<Math.min(in.length(),100);i++){
                Object a=clean(in.opt(i),depth+1);
                if(a!=null)out.put(a);
            }
            return out;
        }
        if(src instanceof JSONObject){
            JSONObject in=(JSONObject)src,out=new JSONObject();
            Iterator<String> it=in.keys();
            while(it.hasNext()){
                String k=it.next();
                if(ALLOWED.contains(k)||k.matches("(?:gjrw|rw|rz|swz|tdz|wz|yw|yz|edz|ydz|dw|ydw|edw)(?:Price|Num)"))
                    out.put(k,clean(in.opt(k),depth+1));
            }
            return out;
        }
        if(src instanceof String){
            String s=((String)src).trim();
            if(s.length()>300||s.contains("://"))return null;
            return s.replaceAll("[\\p{Cntrl}\\u202a-\\u202e\\u2066-\\u2069]","");
        }
        return src instanceof Number||src instanceof Boolean?src:null;
    }
    private static final Set<String> TERMS=new HashSet<>(Arrays.asList((
            "二等座 一等座 商务座 特等座 硬座 软座 硬卧 软卧 高级软卧 动卧 一等卧 二等卧 无座 "+
            "超级经济舱 高端经济舱 经济舱 公务舱 商务舱 头等舱 含早餐 不含早餐 可免费取消 可退 不可退 公开价 批发价 外币折算").split(" ")));
    // Only typed prices and trip constraints may leave for AI. No merchant prose, URLs or personal fields.
    static String brief(String raw)throws Exception{
        check(raw!=null&&raw.length()<=10000,"请重新查价后再分析。");
        JSONObject data=new JSONObject(raw);
        JSONArray rows=data.getJSONArray("choices"),out=new JSONArray();
        check(rows.length()>0&&rows.length()<=12,"没有足够的报价。");
        String preference=data.optString("preference","");
        check(preference.matches("省钱|省时|均衡|舒适"),"请选择预算偏好。");
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i);
            String kind=row.optString("kind",""),ref=row.optString("id","");
            check(kind.matches("rail|flight|hotel|room|ticket|bundle")&&ref.matches("Q(?:[1-9][0-9]{0,2}|1[01][0-9]{2}|1200)"),"请重新选择候选项。");
            JSONArray parts=row.getJSONArray("parts"),detail=new JSONArray();
            check(parts.length()>0&&parts.length()<=6,"请选择有效报价。");
            for(int j=0;j<parts.length();j++){
                JSONObject p=parts.getJSONObject(j);
                check(p.optString("kind","").matches("rail|flight|hotel|room|ticket"),"报价类别有误。");
                JSONObject item=obj("类型",p.getString("kind"));
                if(!p.isNull("amount")){
                    long cents=p.getLong("amount");
                    check(cents>=0&&cents<=1000000000,"报价金额有误。");
                    item.put("分",cents);
                }
                detail.put(item);
            }
            long sum=row.getLong("total");
            check(sum>=0&&sum<=1000000000,"本次金额超出范围。");
            JSONObject pick=obj("编号",ref,"类别",kind,"报价小计分",sum,"构成",detail);
            JSONArray labels=row.optJSONArray("features"),terms=new JSONArray();
            if(labels!=null)for(int n=0;n<Math.min(labels.length(),8);n++){
                String term=labels.optString(n,"");
                if(TERMS.contains(term))terms.put(term);
            }
            if(terms.length()>0)pick.put("已知条件",terms);
            if(row.optInt("minutes",0)>0&&row.getInt("minutes")<10000)pick.put("交通分钟",row.getInt("minutes"));
            if(row.optString("time","").matches("(?:[01][0-9]|2[0-3]):[0-5][0-9]"))pick.put("出发时间",row.getString("time"));
            out.put(pick);
        }
        long budget=data.optLong("budget",0);
        JSONObject input=obj("出发",LocalDate.parse(data.getString("start")).toString(),
                "结束",LocalDate.parse(data.getString("end")).toString(),
                "人数",integer(data,"count",9),"偏好",preference,"备选",out);
        if(budget>0&&budget<=1000000000)input.put("上限分",budget);
        return "[JSON] 你是行程预算比较助手。仅按下列已核对报价、日期和人数比较，同等条件优先符合上限和偏好的方案。"
                +"金额已经按整组计算，绝不乘人数或猜测缺失费用。缺时间不能判断快慢。外币折算只能用于参考；批发价需核对登录条件。只有明确给出席别、舱位、早餐或退改条件时才可比较舒适度。请从已有编号中选一个首选和至多两个不同备选。"
                +"只返回 {\"pick\":\"首选编号\",\"alternatives\":[\"备选编号\"],\"focus\":\"cost|time|comfort|balance\"}，focus 填四者之一。不要输出金额或说明。"+"\n"+input;
    }
    JSONObject filtered(JSONObject result)throws Exception{
        if(result.optBoolean("success",true)==false||result.optBoolean("successCode",true)==false||!result.isNull("error"))
            throw new McpWire.Problem("途牛没有提供可用报价，请核对城市、日期、人数或更换查询条件。");
        // Supplier handles, quote/session IDs, untrusted links, model display hints and raw tool messages stay out of the page.
        JSONObject safe=(JSONObject)clean(result,0);
        check(safe.toString().length()<600000,"报价数量过多，请缩小搜索范围。");
        return safe;
    }
}
