package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.select.Elements;
import okhttp3.ConnectionPool;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.SSLException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

import static cn.xingjian.local.McpWire.obj;

/**
 * User-initiated reading of public travel cards. No account, cookies,
 * scripts, private JSON services, orders, payment, generic fetch or proxy.
 * Only labels/amounts and an expiring local reference reach the journal UI.
 */
final class WebFares {
    private static final String ROOT="https://m.ly.com/travel/";
    private static final int LIMIT=4*1024*1024;
    private static final String EMPTY="公开页未显示可核对的报价。请换日期、缩短关键词，或使用途牛查价。";
    private static final ZoneId ZONE=ZoneId.of("Asia/Shanghai");
    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
            // These URLs are built locally and restricted to two fixed HTTPS sites below.
            // Honour Android network DNS (including VPN mappings) and standard TLS.
            // The separate reader for arbitrary shared links keeps its stricter DNS policy.
            .connectTimeout(7,TimeUnit.SECONDS).readTimeout(12,TimeUnit.SECONDS).callTimeout(20,TimeUnit.SECONDS)
            .connectionPool(new ConnectionPool(3,10,TimeUnit.SECONDS))
            // Only idempotent HTTPS reads. A network change or closed pooled socket
            // can be recovered by OkHttp. No application retries on access limits.
            .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(true).build();

    interface Read { Document get(String url) throws Exception; }
    private final Read reader;
    private final OpenInventory live=new OpenInventory(this,McpWire::inventory);
    private final Map<String,Map<String,String>> routes=new HashMap<>();
    private final Map<String,Long> indexed=new HashMap<>();
    private final LinkedHashMap<String,Detail> details=new LinkedHashMap<>();
    static final class Detail {
        final String kind,url,title,date,end,variant,selection;
        final long at;
        Detail(String kind,String url,String title,String date,String end,String variant,long at){
            this(kind,url,title,date,end,variant,at,"");
        }
        Detail(String kind,String url,String title,String date,String end,String variant,long at,String selection){
            this.kind=kind;this.url=url;this.title=title;this.date=date;this.end=end;this.variant=variant;this.at=at;
            this.selection=selection;
        }
    }
    WebFares(){this(WebFares::load);}
    WebFares(Read reader){this.reader=reader;}

    private static void check(boolean ok,String message)throws McpWire.Problem{
        if(!ok)throw new McpWire.Problem(message);
    }
    static boolean html(String header,byte[] body){
        String type=header.split(";",2)[0].trim().toLowerCase(Locale.ROOT);
        if(type.equals("text/html")||type.equals("application/xhtml+xml"))return true;
        if(!type.isEmpty()&&!type.equals("text/plain"))return false;
        // Some public pages omit a charset / MIME. Require an HTML document,
        // not just HTML tags inside JSON or arbitrary text. No scripts run.
        String prefix=new String(body,0,Math.min(body.length,256),StandardCharsets.UTF_8)
                .replaceFirst("^\\uFEFF","").trim().toLowerCase(Locale.ROOT);
        return prefix.startsWith("<!doctype html")||prefix.startsWith("<html>")||prefix.startsWith("<html ");
    }
    static Document load(String url)throws Exception{
        HttpUrl endpoint=HttpUrl.get(url);
        check(PublicTickets.readable(endpoint)||url.startsWith(ROOT)&&endpoint.host().equals("m.ly.com")&&endpoint.encodedPath()
                .matches("/travel/(train|flight|hotel|scenery)(?:-sitemap|/[A-Za-z0-9_-]{1,120})"),"不支持的公开页面。");
        Request request=new Request.Builder().url(endpoint)
                .header("User-Agent","Xingjian/6.0 Android itinerary (public fare reader)")
                .header("Accept","text/html").header("Accept-Language","zh-CN,zh;q=0.9")
                .header("Cache-Control","no-cache").build();
        try(Response response=CLIENT.newCall(request).execute()){
            check(response.code()!=429,"平台暂时限制了访问频率，请稍后再查。");
            check(response.isSuccessful()&&response.body()!=null,"公开页不可用或需要验证，请改用途牛或手动录入。");
            check(response.body().contentLength()<=LIMIT,"线路返回的页面过大，请缩小查询范围。");
            String age=response.header("Age","0");
            if(!url.endsWith("-sitemap")&&age.matches("[0-9]{1,12}"))
                check(Long.parseLong(age)<600,"公开页数据已过期，请稍后重新查价。");
            try(InputStream in=response.body().byteStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buffer=new byte[16384];int n;
                while((n=in.read(buffer))!=-1){
                    check(n<=LIMIT-out.size(),"公开页超过 4 MB，未继续读取。");
                    out.write(buffer,0,n);
                }
                byte[] page=out.toByteArray();
                check(html(response.header("Content-Type",""),page),"平台未返回公开报价页面，请稍后再试。");
                return Jsoup.parse(new ByteArrayInputStream(page),"UTF-8",url);
            }
        }
    }

    static String clean(String s,int max){
        String v=s.replaceAll("[\\p{Cntrl}\\u202a-\\u202e\\u2066-\\u2069]","").trim();
        return v.length()>max||v.contains("://")?"":v;
    }
    static String city(String s){
        return clean(s,32).replaceAll("\\s+","").replaceFirst("市$","");
    }
    static String normal(String s){
        return s.toLowerCase(Locale.ROOT).replaceAll("[\\s，,·、.\\-()（）【】]","");
    }
    static String word(Element parent,String selector){
        Element e=parent.selectFirst(selector);
        return e==null?"":clean(e.text(),150);
    }
    static String tags(Element parent,String selector){
        Element box=parent.selectFirst(selector);
        if(box==null)return "";
        java.util.Set<String> names=new java.util.LinkedHashSet<>();
        for(Element e:box.select(".tag")){
            String name=clean(e.text(),36);
            if(!name.isEmpty())names.add(name);
            if(names.size()==6)break;
        }
        return names.isEmpty()?word(parent,selector):clean(String.join(" · ",names),200);
    }
    private Map<String,String> index(String type)throws Exception{
        // Only city names and routing slugs are reused, never old prices.
        long now=System.currentTimeMillis();
        synchronized(routes){
            long ts=indexed.getOrDefault(type,0L);
            if(now>=ts&&now-ts<21600000L&&routes.containsKey(type))return routes.get(type);
        }
        Document doc=reader.get(ROOT+type+"-sitemap");
        Map<String,String> names=new HashMap<>();
        String prefix=switch(type){
            case "train" -> "train-sitemap/train-city-";
            case "flight" -> "flight-sitemap/city-";
            default -> type+"/";
        };
        for(Element a:doc.select("a[href]")){
            String href=a.absUrl("href"),name=city(a.text());
            if(href.startsWith(ROOT+prefix)&&!name.isEmpty()){
                String slug=href.substring((ROOT+prefix).length());
                boolean valid=switch(type){
                    case "train" -> slug.matches("[a-z0-9]{1,52}");
                    case "flight" -> slug.matches("[A-Z]{3}");
                    default -> slug.matches("[1-9]\\d{0,7}");
                };
                if(valid)names.putIfAbsent(name,slug);
            }
            if(type.equals("hotel")&&href.startsWith(ROOT+"hotel/")){
                String slug=href.substring((ROOT+"hotel/").length());
                if(slug.matches("[a-z0-9]{1,36}-[a-z0-9-]{1,74}"))names.putIfAbsent("@"+name,slug);
            }
        }
        check(!names.isEmpty(),"同程未提供有效城市目录，请稍后再查。");
        synchronized(routes){routes.put(type,names);indexed.put(type,now);}
        return names;
    }
    private static String code(Map<String,String> names,String city)throws McpWire.Problem{
        String value=names.get(city);
        if(value==null&&city.endsWith("站"))value=names.get(city.substring(0,city.length()-1));
        check(value!=null,"公开页目录没有这个城市，请使用地级市名称或改用途牛。");
        return value;
    }
    private static final Set<String> RAIL_FIELDS=new HashSet<>(Arrays.asList(
            "no long from to depStation arrStation depCityCode depCityId arrCityCode arrCityId fromCity toCity trainId date student stationnamefrom stationnameto btoMinTicketPrice".split(" ")));
    private static final Set<String> AIR_FIELDS=new HashSet<>(Arrays.asList(
            "tt dcn acn dcc acc dac aac dd depDateTime fn pt isFromTop clickIndex dct an cn baby refId cabin platcode pagefrom".split(" ")));
    static HttpUrl parameters(String kind,String href){
        if(href==null||href.length()>1400||href.contains("\\")||href.matches("(?s).*[\\p{Cntrl}].*"))return null;
        HttpUrl url=HttpUrl.parse(href);
        if(url==null||!url.isHttps()||url.port()!=443||!url.username().isEmpty()||!url.password().isEmpty())return null;
        if(OpenInventory.link(kind,href))return url;
        if(kind.equals("ticket")&&PublicTickets.booking(href))return url;
        String domain=kind.equals("hotel")?"m.elong.com":"m.ly.com";
        if(!url.host().equals(domain)||!href.startsWith("https://"+domain+"/"))return null;
        String path=url.encodedPath();
        if(kind.equals("rail")){
            String prefix="/v2/trainDetail?";
            if(!path.equals("/trainnin1/touch/")||url.query()!=null||url.encodedFragment()==null||
                    !url.encodedFragment().startsWith(prefix))return null;
            url=HttpUrl.parse(ROOT+"?"+url.encodedFragment().substring(prefix.length()));
            if(url==null)return null;
        }else if(kind.equals("flight")){
            if(!path.equals("/ft/touch/book15"))return null;
        }else if(kind.equals("hotel")||kind.equals("ticket")){
            boolean hotel=kind.equals("hotel");
            String id=url.queryParameter(hotel?"hotelId":"sceneryId");
            if(!path.equals(hotel?"/hotel/hoteldetail":"/scenery_1/detail/")||
                    url.querySize()!=1||id==null||!id.matches("[1-9]\\d{0,17}")||url.fragment()!=null)return null;
            return url;
        }else return null;
        if(url.fragment()!=null||url.querySize()!=url.queryParameterNames().size()||
                !(kind.equals("rail")?RAIL_FIELDS:AIR_FIELDS).containsAll(url.queryParameterNames()))return null;
        for(int i=0;i<url.querySize();i++){
            String val=url.queryParameterValue(i);
            if(val==null||!val.matches("[\\p{L}0-9 _.@:+()（）\\-]{0,130}"))return null;
        }
        return url;
    }
    private static final Pattern MONEY=Pattern.compile("[¥￥]\\s*[1-9\\d][\\d,]*(?:\\.\\d{1,2})?");
    static int price(String label){
        if(!MONEY.matcher(label).matches()||!label.matches("[¥￥]\\s*(?:\\d{1,7}|\\d{1,3}(?:,\\d{3}){1,2})(?:\\.\\d{1,2})?"))return -1;
        try{
            int amount=new BigDecimal(label.substring(1).replace(",","").trim()).movePointRight(2).intValueExact();
            return amount>0&&amount<=1000000000?amount:-1;
        }catch(ArithmeticException|NumberFormatException invalid){return -1;}
    }
    synchronized String remember(Detail detail){
        // Enough for a capped round trip per rail/flight plus stay and
        // attraction. Never persist capabilities or allow unbounded growth.
        while(details.size()>=4200)details.remove(details.keySet().iterator().next());
        String key=UUID.randomUUID().toString();details.put(key,detail);return key;
    }
    static boolean current(long issued,long now){
        return issued>=0&&now>=issued&&now-issued<600000L;
    }
    synchronized Detail resolve(String id,long now)throws McpWire.Problem{
        Detail d=details.get(id);
        check(d!=null&&current(d.at,now)&&parameters(d.kind,d.url)!=null,"这条预订链接已过期，请重新查询。");
        return d;
    }
    void clear(){
        synchronized(this){details.clear();}
        live.clear();
    }
    JSONObject lookup(JSONObject input)throws McpWire.Problem{
        long now=System.currentTimeMillis();
        synchronized(this){details.values().removeIf(d->now<d.at||now-d.at>=600000L);}
        try{
            LocalDate today=LocalDate.now(ZONE);
            if(input.optString("provider").matches("kiwi|jtr|pilot|brek"))return live.query(input,today,now);
            return search(input,today,now);
        }
        catch(McpWire.Problem e){throw e;}
        catch(java.time.DateTimeException e){throw new McpWire.Problem("请填写有效的出行日期。");}
        catch(SSLException e){throw new McpWire.Problem("与平台的安全连接未建立，请检查网络和系统时间。");}
        catch(SocketTimeoutException e){throw new McpWire.Problem("读取报价超时，请检查网络后重试。");}
        catch(IOException e){throw new McpWire.Problem("公开网页暂时无法读取，请检查网络或改用其他价格来源。");}
        catch(Exception e){throw new McpWire.Problem(EMPTY);}
    }
    JSONObject search(JSONObject q,LocalDate today,long at)throws Exception{
        String kind=q.optString("kind","");
        boolean rail=kind.equals("rail"),air=kind.equals("flight"),hotel=kind.equals("hotel"),move=rail||air;
        check(move||hotel||kind.equals("ticket"),"公开页支持火车、机票、酒店和门票单项查价。");
        String type=rail?"train":kind.equals("ticket")?"scenery":kind;
        String from=city(q.optString("from","")),to=city(q.optString("to",""));
        check(!to.isEmpty()&&(!move||(!from.isEmpty()&&!from.equals(to))),move?"请填写不同的出发和到达城市。":"请填写目的城市。");
        String start=q.getString("start"),end=hotel?q.getString("end"):start;
        LocalDate day=LocalDate.parse(start),last=LocalDate.parse(end);
        check(!day.isBefore(today)&&!day.isAfter(today.plusDays(365))&&
                (!hotel||last.isAfter(day)&&!last.isAfter(day.plusDays(30))),"请核对出发和离店日期。");
        String number=clean(q.optString("number",""),12).toUpperCase(Locale.ROOT);
        check(!move||number.matches("[A-Z0-9]{0,12}"),"车次和航班号只能填写字母与数字。");
        String key=clean(q.optString(hotel?"keyword":"scenic",""),64);
        int page=q.optInt("page",1);
        check(page>=1&&page<=(move?1:50),"请选择有效的结果页。");
        if("qunar".equals(q.optString("provider"))){
            check(kind.equals("ticket")&&page==1,"只支持查询指定景区的票种。");
            return PublicTickets.lookup(this,reader,to,key,start,at,ProductPage.party(q,false));
        }
        Map<String,String> names=index(type);
        String slug=move?code(names,from)+"-"+code(names,to):code(names,to);
        if(hotel&&!key.isEmpty()&&names.containsKey("@"+key)){
            String candidate=names.get("@"+key);
            // A district name may be shared by different cities. A hotel name
            // or an address cannot be sent as a text query to an arbitrary site.
            if(candidate.startsWith(index("train").getOrDefault(to,"?")+"-"))slug=candidate;
        }
        String url=ROOT+type+"/"+slug+(page>1?"-"+page:"")+
                (move?"?date="+start:hotel?"?checkIn="+start+"&checkOut="+end:"");
        Document doc=reader.get(url);
        Elements dates=doc.select("input[type=date]");
        if(move||hotel)check(!dates.isEmpty()&&dates.get(0).val().equals(start)
                &&(!hotel||dates.size()>1&&dates.get(1).val().equals(end)),"网页显示的日期不一致，未使用其报价。");
        String title=word(doc,"h1.page-title");
        if(!move&&slug.matches("\\d+"))check(city(title).contains(to),"网页显示的城市不一致，未使用其报价。");
        ArrayList<JSONObject> rows=new ArrayList<>();
        Map<JSONObject,Detail> links=new IdentityHashMap<>();
        Set<String> unique=new HashSet<>();
        for(Element card:doc.select("a."+type+"-card[href]")){
            String href=card.absUrl("href");
            HttpUrl params=parameters(kind,href);
            if(params==null)continue;
            if(move){
                String no=params.queryParameter(rail?"no":"fn");
                if(no==null||!no.matches(rail?"[A-Z]?\\d{1,6}":"[A-Z0-9]{2}\\d{1,5}[A-Z]?")||
                        !number.isEmpty()&&!number.equals(no)||!start.equals(params.queryParameter(rail?"date":"dd"))||
                        !from.equals(city(params.queryParameter(rail?"fromCity":"dcn")==null?"":params.queryParameter(rail?"fromCity":"dcn")))||
                        !to.equals(city(params.queryParameter(rail?"toCity":"acn")==null?"":params.queryParameter(rail?"toCity":"acn"))))continue;
                Elements times=card.select(".time"),places=card.select(rail?".station":".airport");
                if(times.size()<2||places.size()<2)continue;
                String route=word(card,rail?".train-code":".airline-tag");
                if(!route.equals(no)&&!route.endsWith(" "+no))continue;
                String dep=times.first().text(),arr=times.last().text();
                String origin=clean(places.first().text(),42),destination=clean(places.last().text(),42);
                if(!dep.matches("(?:[01]\\d|2[0-3]):[0-5]\\d")||origin.isEmpty()||destination.isEmpty())continue;
                if(rail&&(!origin.equals(params.queryParameter("from"))||!destination.equals(params.queryParameter("to"))))continue;
                if(rail&&q.optBoolean("fast")&&!no.matches("[GCD]\\d+"))continue;
                if(air&&!(start+" "+dep).equals(params.queryParameter("depDateTime")))continue;
                for(Element item:card.select(rail?".seat-row":".cabin-row")){
                    String variant=word(item,rail?".seat-name":".cabin-name");
                    String stock=rail?word(item,".seat-num"):"";
                    int cents=price(word(item,rail?".seat-price":".cabin-price .price"));
                    if(variant.isEmpty()||cents<1||!unique.add(no+"|"+origin+"|"+destination+"|"+variant+"|"+cents))continue;
                    if(air&&q.optBoolean("economy")&&!variant.contains("经济"))continue;
                    JSONObject row=obj("kind",kind,"title",route+" · "+variant,"fareClass",variant,"code",no,
                            "unit",cents,"time",dep,"until",clean(arr,15),"stationFrom",origin,"stationTo",destination,
                            "duration",word(card,".duration"),"stockNote",stock,"route",origin+" → "+destination);
                    if(air){
                        String departure=params.queryParameter("dac"),arrival=params.queryParameter("aac");
                        if(departure==null||arrival==null||!departure.matches("[A-Z]{3}")||!arrival.matches("[A-Z]{3}"))continue;
                        row.put("departureIata",departure).put("arrivalIata",arrival);
                    }
                    String note=start+" "+dep+ProductPage.party(q,false)+" · "+no+" · "+variant+" · "+
                            origin+" → "+destination+" · ¥"+java.math.BigDecimal.valueOf(cents,2).toPlainString()+(rail?"/人":"/人，税费待核");
                    links.put(row,new Detail(kind,href,no,start,end,variant,at,note));
                    rows.add(row);
                }
            }else{
                String name=word(card,hotel?".hotel-name":".scenery-name");
                int cents=price(word(card,".price-box .price"));
                String where=word(card,hotel?".hotel-area":".scenery-addr");
                String term=normal(key),target=normal(name+where);
                if(term.startsWith(to)&&term.length()>to.length())term=term.substring(to.length()).replaceFirst("^市","");
                if(name.isEmpty()||cents<1||!unique.add(href)||!term.isEmpty()&&!target.contains(term)&&!term.contains(normal(name))&&!slug.contains("-"))continue;
                JSONObject row=obj("kind",kind,"title",name,"unit",cents,"sub",where,"info",tags(card,hotel?".hotel-tags":".scenery-tags"));
                String note=start+(hotel?" — "+end:"")+ProductPage.party(q,hotel);
                links.put(row,new Detail(kind,href,name,start,end,"",at,note));
                rows.add(row);
            }
        }
        boolean more=false;
        if(!move&&page<50){
            String next=ROOT+type+"/"+slug+"-"+(page+1);
            for(Element a:doc.select("a[href]"))if(a.absUrl("href").split("\\?",2)[0].equals(next)){more=true;break;}
        }
        if(!more)check(!rows.isEmpty(),EMPTY);
        rows.sort(Comparator.comparingInt(o -> o.optInt("unit")));
        JSONArray array=new JSONArray();int size=0;
        for(JSONObject r:rows){
            size+=r.toString().length()+50;if(size>450000||array.length()>=900)break;
            r.put("booking",remember(links.get(r)));
            array.put(r);
        }
        return obj("rows",array,"at",at,"page",page,"more",more,"truncated",rows.size()>array.length());
    }
}
