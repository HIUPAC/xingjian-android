package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import org.jsoup.Jsoup;
import java.io.File;
import java.time.LocalDate;
import static cn.xingjian.local.McpWire.obj;

/** Static contract tests. The optional public-page check uses only user-supplied, saved HTML. */
public final class WebFaresTest {
    static int count;
    private static void ok(boolean b){if(!b)throw new AssertionError("web fares #"+count);count++;}
    private static void refused(OfferQueryTest.Work w)throws Exception{
        try{w.run();throw new AssertionError("unexpected success "+count);}catch(Exception expected){count++;}
    }
    public static void main(String[] args)throws Exception{
        String rail="https://m.ly.com/trainnin1/touch/#/v2/trainDetail?no=G501&date=2026-12-30";
        String hotel="https://m.elong.com/hotel/hoteldetail?hotelId=51101001";
        String flight="https://m.ly.com/ft/touch/book15?fn=MU5100&dd=2026-12-30";
        String ticket="https://m.ly.com/scenery_1/detail/?sceneryId=227415";
        ok(WebFares.parameters("rail",rail).queryParameter("no").equals("G501"));
        ok(WebFares.parameters("hotel",hotel)!=null);
        ok(WebFares.parameters("flight",flight)!=null);
        ok(WebFares.parameters("ticket",ticket)!=null);
        for(String invalid:new String[]{"http://m.ly.com/","https://m.ly.com/","file:///no","https://guest@m.ly.com/ft/touch/book15",
                flight+"&return=not-a-product",flight+"&dd=2026-12-31",flight+"#outside",flight.replace("m.ly.com","other.site"),
                flight+"&refId=javascript%3A%2F%2F",ticket.replace("detail","payment"),rail.replace("trainDetail","login"),
                rail+"&other=2",hotel+"&x=1",hotel.replace("51101001","-1"),"https://m.ly.com/travel/hotel/224"}){
            for(String k:new String[]{"rail","flight","hotel","ticket"})ok(WebFares.parameters(k,invalid)==null);
        }
        byte[] markup="\ufeff <!DOCTYPE html><html>".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        ok(WebFares.html("TEXT/HTML; charset=UTF-8",markup));
        ok(WebFares.html("application/xhtml+xml",markup));
        ok(WebFares.html("text/plain",markup)&&WebFares.html("",markup));
        ok(!WebFares.html("application/json",markup)&&!WebFares.html("image/png",markup));
        ok(!WebFares.html("text/plain","unavailable".getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        ok(WebFares.price("￥12.30")==1230);
        ok(WebFares.price("¥ 123,456.5")==12345650);
        ok(WebFares.price("¥0.10")==10);
        for(String invalid:new String[]{"12","¥1起","¥4-6","$12","¥12,45","¥-20","¥1.239","¥0","¥1.2/人","¥99999999"})ok(WebFares.price(invalid)<0);
        ok(PhoneReturn.resources("train",true).length==5);
        ok(PhoneReturn.resources("flight",true)[0].endsWith("/flight"));
        ok(PhoneReturn.resources("hotel",false).length==1);
        refused(()->PhoneReturn.resources("order",true));
        refused(()->PhoneReturn.refresh("order","client","unused"));
        okhttp3.FormBody params=PhoneReturn.refresh("ticket","client","unused");
        ok(params.size()==4&&params.value(3).equals(McpWire.tuniuResource("ticket")));
        JSONObject limited=obj("resource",McpWire.tuniuResource("hotel"));
        ok(PhoneReturn.permits(limited,"hotel")&&!PhoneReturn.permits(limited,"flight"));
        limited.put("resource",new JSONArray().put(McpWire.tuniuResource("train")).put(McpWire.tuniuResource("ticket")));
        ok(PhoneReturn.permits(limited,"train")&&!PhoneReturn.permits(limited,"hotel"));
        ok(PhoneReturn.audiences(limited,"train",true).length==2);
        ok(PhoneReturn.audiences(limited,"train",false).length==1);
        ok(PhoneReturn.audiences(new JSONObject(),"train",true).length==1);
        JSONObject bulk=obj("aud",new JSONArray(PhoneReturn.resources("package-booking",true)));
        ok(PhoneReturn.audiences(bulk,"package-booking",true).length==5);
        ok(PhoneReturn.audiences(bulk,"package-booking",false).length==1);
        bulk.put("resource",McpWire.tuniuResource("train"));
        ok(PhoneReturn.audiences(bulk,"train",true).length==1);
        refused(()->PhoneReturn.audiences(bulk,"hotel",true));
        ok(PhoneReturn.pending("hotel"::equals).length==4);
        ok(PhoneReturn.pending(key->false)[0].equals("package-booking"));
        ok(PhoneReturn.pending(key->true).length==0);
        refused(()->PhoneReturn.audiences(limited,"flight",true));
        refused(()->PhoneReturn.audiences(limited,"order",true));
        ok("停车场 · 近地铁".equals(WebFares.tags(org.jsoup.Jsoup.parse("<div class=tags><span class=tag>停车场</span><span class=tag>近地铁</span><span class=tag>近地铁</span></div>"),".tags")));
        refused(()->PhoneReturn.validateToken(limited,"train"));
        refused(()->PhoneReturn.validateToken(obj("access_token","no-real-token","scope","openid"),"train"));
        refused(()->PhoneReturn.validateToken(obj("access_token","no-real-token","expires_in",0),"train"));
        PhoneReturn.validateToken(obj("access_token","no-real-token","scope","capability:invoke offline_access"),"train");count++;
        String sku="https://touch.piao.qunar.com/touch/order/selectSpuCategory.htm?spuId=2455654&useShelf=true";
        ok(WebFares.parameters("ticket",sku)!=null);
        ok(WebFares.parameters("hotel",sku)==null);
        ok(!PublicTickets.readable(okhttp3.HttpUrl.get(sku)));
        String listing="https://touch.piao.qunar.com/touch/list.htm?keyword=";
        ok(PublicTickets.readable(okhttp3.HttpUrl.get(listing+"牛首山")));
        for(String value:new String[]{"","123456789","南京&next=value","%0Auser","https://site","南京#fragment"}){
            ok(!PublicTickets.readable(okhttp3.HttpUrl.get(listing+value)));
        }
        for(String value:new String[]{sku+"&go=other",sku.replace("https:","http:"),sku.replace("selectSpuCategory","submit"),sku.replace("qunar.com","qunar.com.local")})
            ok(!PublicTickets.booking(value));
        WebFares reader=new WebFares(url->{throw new AssertionError("no external request expected");});
        refused(()->reader.lookup(obj("kind","order")));
        refused(()->reader.lookup(obj("kind","hotel","start","1900-01-01","end","1900-01-02","to","南京")));
        refused(()->reader.resolve("missing",System.currentTimeMillis()));
        System.out.println("WebFares & grants: "+count+" checks passed");
        String dir=System.getenv("XINGJIAN_PUBLIC_PAGES");
        if(dir!=null&&!dir.isEmpty())publicPages(dir);
    }

    private static void publicPages(String dir)throws Exception{
        java.util.Map<String,String> pages=java.util.Map.of("train-sitemap","lyr","flight-sitemap","lyf",
                "hotel-sitemap","lyh","scenery-sitemap","lysc","train/beijing-shanghai?date=2026-12-30","lyr3",
                "flight/BJS-SHA?date=2026-12-30","lyf3","hotel/224?checkIn=2026-12-30&checkOut=2027-01-01","lyh3",
                "scenery/224","lysn","train/nanjing-shanghai?date=2026-12-30","lyr4");
        WebFares feeds=new WebFares(url->{
            String file=pages.get(url.substring("https://m.ly.com/travel/".length()));
            if(file==null)throw new AssertionError("unexpected directory route "+url);
            return Jsoup.parse(new File(dir,file+".html"),"UTF-8",url);
        });
        final long now=System.currentTimeMillis();
        if(new File(dir,"qmcity2.html").exists()){
            WebFares tickets=new WebFares(url->{
                if(!PublicTickets.readable(okhttp3.HttpUrl.get(url)))throw new AssertionError("reader requested non-public resource");
                String file=url.contains("/list.htm")?"qmcity2":"qticket";
                return Jsoup.parse(new File(dir,file+".html"),"UTF-8",url);
            });
            JSONObject query=obj("kind","ticket","to","南京","start","2026-12-30","scenic","牛首山","provider","qunar");
            JSONArray sold=tickets.search(query,LocalDate.parse("2026-12-27"),now).getJSONArray("rows");
            int products=0;
            for(int i=0;i<sold.length();i++){
                JSONObject row=sold.getJSONObject(i);
                WebFares.Detail selected=tickets.resolve(row.getString("booking"),now+5000);
                if(row.getString("level").equals("product"))products++;
                ok(selected.variant.equals(row.getString("ticketName"))&&PublicTickets.booking(selected.url)&&row.getInt("unit")>0);
                ok(!row.toString().contains("https://")&&!PublicTickets.readable(okhttp3.HttpUrl.get(selected.url)));
            }
            ok(products>0&&sold.length()>products);
            query.put("to","上海");
            refused(()->tickets.search(query,LocalDate.parse("2026-12-27"),now));
            System.out.println("Public ticket options: "+products+" product links + "+(sold.length()-products)+" ticket categories");
        }
        for(String type:new String[]{"rail","flight","hotel","ticket","long"}){
            boolean longList=type.equals("long");
            boolean moving=type.equals("rail")||type.equals("flight")||longList;
            String k=longList?"rail":type;
            JSONObject input=obj("kind",k,"from",longList?"南京":"北京","to",moving?"上海":"南京",
                    "start","2026-12-30","end","2027-01-01");
            JSONObject out=feeds.search(input,LocalDate.parse("2026-12-27"),now);
            JSONArray rows=out.getJSONArray("rows");
            ok(rows.length()>0);
            for(int i=0;i<rows.length();i++){
                JSONObject row=rows.getJSONObject(i);
                String id=row.getString("booking");
                WebFares.Detail d=feeds.resolve(id,now+240);
                ok(d.kind.equals(k)&&row.getInt("unit")>0&&!row.toString().contains("https://"));
                if(moving)ok(d.title.equals(row.getString("code"))&&d.variant.equals(row.getString("fareClass")));
                if(i==0)refused(()->feeds.resolve(id,now+600000));
            }
            System.out.println("Saved public HTML: "+type+" "+rows.length()+" rows · "+rows.getJSONObject(0).getString("title")+" · "+rows.getJSONObject(0).getInt("unit")+" fen");
        }
    }
}
