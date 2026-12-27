package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

import okhttp3.HttpUrl;

import static cn.xingjian.local.McpWire.obj;

/** Two public HTML pages, only when a user searches for a named attraction.
 * The native reader never fetches a booking form, account or ordering URL. */
final class PublicTickets {
    private PublicTickets(){}
    private static final String SITE="https://touch.piao.qunar.com";
    private static final String LIST="/touch/list.htm";
    private static final String DETAIL="/touch/detail_[1-9][0-9]{0,16}\\.html";
    private static final Pattern RESERVE=Pattern.compile(Pattern.quote(SITE)+
            "/touch/order/form\\.htm\\?pid=[1-9]\\d{0,16}&priceId=[1-9]\\d{0,16}&classify=\\d{1,3}&supplierId=[1-9]\\d{0,16}&isTuan=false&sid=[1-9]\\d{0,16}&tuanId=");
    private static final Pattern CHOOSE=Pattern.compile(Pattern.quote(SITE)+
            "/touch/order/selectSpuCategory\\.htm\\?spuId=[1-9]\\d{0,16}&useShelf=true");

    static boolean booking(String address){
        return address!=null&&address.length()<340&&(RESERVE.matcher(address).matches()||CHOOSE.matcher(address).matches());
    }
    static boolean readable(HttpUrl u){
        if(!u.isHttps()||u.port()!=443||!u.host().equals("touch.piao.qunar.com")||
                !u.username().isEmpty()||!u.password().isEmpty()||u.fragment()!=null)return false;
        if(u.encodedPath().matches(DETAIL))return u.query()==null;
        return u.encodedPath().equals(LIST)&&u.querySize()==1&&allowed(u.queryParameter("keyword"));
    }
    private static boolean allowed(String s){
        return s!=null&&s.matches("[\\p{L}\\p{N} ·.（）()\\-【】]{2,64}")&&!s.matches(".*\\d{7}.*");
    }
    private static String key(String s){
        return WebFares.normal(s).replaceFirst("(?:景区门票|门票)$","");
    }
    private static String find(Document list,String city,String scenic)throws McpWire.Problem{
        String keyword=key(scenic);
        if(keyword.startsWith(city)&&keyword.length()>city.length()+1)
            keyword=keyword.substring(city.length()).replaceFirst("^市","");
        int score=0;String best="";
        if(keyword.length()<2)throw new McpWire.Problem("请填写更完整的景区名称。");
        for(Element card:list.select("a.mp-sight-link[href]")){
            String loc=WebFares.word(card,".mp-sight-address");
            if(!loc.matches("^"+Pattern.quote(city)+"市?(?:[· ]|$).*"))continue;
            String name=WebFares.word(card,".mp-sight-name").replaceFirst("[（(][1-5]A[）)]$","");
            String normal=key(name);
            if(normal.startsWith(city)&&normal.length()>city.length()+1)normal=normal.substring(city.length()).replaceFirst("^市","");
            String base=normal.replaceFirst("(?:文化旅游区|旅游度假区|旅游风景区|旅游景区|风景名胜区|风景区|旅游区|景区)$","");
            int rank=keyword.equals(normal)?4:keyword.equals(base)?3:normal.startsWith(keyword)?2:normal.contains(keyword)?1:0;
            if(rank==0||rank<score)continue;
            HttpUrl link=HttpUrl.parse(card.absUrl("href"));
            if(link==null||!link.encodedPath().matches(DETAIL))continue;
            // The results page appends analytics. Follow only the canonical detail path.
            link=link.newBuilder().query(null).build();
            if(!readable(link))continue;
            if(rank==score&&!best.equals(link.toString())){best="";continue;}
            best=link.toString();score=rank;
        }
        if(best.isEmpty())throw new McpWire.Problem("未匹配到唯一景区，请输入完整景区名称和所在城市。");
        return best;
    }
    static JSONObject lookup(WebFares owner,WebFares.Read reader,String to,String scenic,String day,long at,String party)throws Exception{
        if(!allowed(scenic))throw new McpWire.Problem("请只填写景区名称，不要包含网址、手机号或订单信息。");
        String url=HttpUrl.get(SITE+LIST).newBuilder().addQueryParameter("keyword",scenic).build().toString();
        Document list=reader.get(url);
        String detail=find(list,to,scenic);
        Document doc=reader.get(detail);
        String title=WebFares.word(doc,"h1.mp-header-title");
        String address=WebFares.word(doc,".mp-baseinfo-address-txt");
        String expected=key(scenic);
        if(expected.startsWith(to)&&expected.length()>to.length()+1)
            expected=expected.substring(to.length()).replaceFirst("^市","");
        if(title.isEmpty()||!key(title).contains(expected)||!address.contains(to))
            throw new McpWire.Problem("景区名称或所在地与查询不一致，未使用其报价。");
        JSONArray rows=new JSONArray();
        Set<String> seen=new HashSet<>();
        for(Element item:doc.select(".mp-ticket-item[data-tickettype=TICKET]")){
            Element a=item.selectFirst("a.mp-ticket-link[href]");
            if(a==null)continue;
            String href=a.absUrl("href");
            if(!booking(href)||!seen.add(href))continue;
            boolean exact=RESERVE.matcher(href).matches();
            String cost=WebFares.word(a,".mp-ticket-sale").replace(" ","");
            String label,group="";
            if(exact){
                HttpUrl link=HttpUrl.get(href);
                Element data=item.selectFirst(".mp-ticket-detail");
                if(data==null||!data.attr("data-pid").equals(link.queryParameter("pid"))||
                    !data.attr("data-priceid").equals(link.queryParameter("priceId"))||
                    !data.attr("data-sightid").equals(link.queryParameter("sid"))||
                    !data.attr("data-supid").equals(link.queryParameter("supplierId"))||
                    !"预订".equals(WebFares.word(a,".mp-ticket-btn")))continue;
                label=WebFares.word(item,".mp-ticket-title");
            }else{
                if(!cost.endsWith("起"))continue;
                cost=cost.substring(0,cost.length()-1);
                Element box=item.closest(".mp-ticket-type-list");
                if(box==null)continue;
                Element header=box.previousElementSibling();
                if(header!=null&&header.hasClass("mp-ticket-shelf-info"))header=header.previousElementSibling();
                if(header==null||!header.hasClass("mp-ticket-shelf-name"))continue;
                group=WebFares.clean(header.text(),80);
                label=WebFares.word(item,".mp-ticket-type-name");
                if(group.isEmpty())continue;
            }
            int cents=WebFares.price(cost);
            if(label.isEmpty()||cents<1)continue;
            String variant=exact?label:group+" · "+label;
            String terms=WebFares.word(item,".mp-ticket-labelcon");
            String supplier=WebFares.word(item,".mp-ticket-supplier span");
            String info=String.join(" ",supplier,terms).trim();
            String name=title+" · "+variant;
            if(exact&&variant.contains(title))name=variant;
            rows.put(obj("kind","ticket","title",name,"unit",cents,"sub",title+" · "+to,
                    "info",info,"scenicName",title,"ticketName",variant,"ticketLabel",label,
                    "vendor","去哪儿","level",exact?"product":"category",
                    "booking",owner.remember(new WebFares.Detail("ticket",href,title,day,day,variant,at,day+party+" · "+variant+" · 到平台核对使用日与价格"))));
            if(rows.length()>=160)break;
        }
        if(rows.length()==0)throw new McpWire.Problem("未找到带预订详情的票种，请稍后重查。");
        return obj("rows",rows,"at",at,"page",1,"more",false);
    }
}
