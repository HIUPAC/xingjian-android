package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.ZoneId;
import static cn.xingjian.local.McpWire.obj;

/** Offline tests; optional locally saved, unmodified provider responses. No fixture is packaged. */
public final class OpenInventoryTest {
    private static int count;
    private static void ok(boolean b){if(!b)throw new AssertionError("inventory #"+(count+1));count++;}
    private static void refused(OfferQueryTest.Work w)throws Exception{
        try{w.run();throw new AssertionError("expected rejection "+count);}catch(McpWire.Problem expected){count++;}
    }
    public static void main(String[] args)throws Exception{
        for(Object x:new Object[]{null,"",true,"0.0","起价","99+","-3",1.001,0,30000000,"CNY33.8","9999999999999999",new JSONArray()})ok(OpenInventory.cents(x)==-1);
        ok(OpenInventory.cents("0.01")==1);ok(OpenInventory.cents(1054)==105400);
        ok(OpenInventory.cents("33.1")==3310);
        for(String k:new String[]{"rail","flight","hotel","ticket"}){
            for(String s:new String[]{"https://www.kiwi.com","https://kiwi.com/u/xxxxx?return=1",
                    "https://kiwi.com/account","https://kiwi.com/u/../fakeu","https://www.jtrholidays.com/",
                    "https://evil.www.jtrholidays.com/activity/one","https://www.jtrholidays.com/cart",
                    "https://www.jtrholidays.com/activity/xx?redirect=1","https://pilotplans.com/hotels",
                    "https://pilotplans.com/account","https://pilotplans.com/hotel/aaa?redirect=1",
                    "https://pilotplans.com/hotel/aaa#login","https://pilotplans.com/hotel/abc/../login"})ok(WebFares.parameters(k,s)==null);
        }
        ok(OpenInventory.link("ticket","https://www.jtrholidays.com/activity/shanghai-tower-ticket"));
        String base="https://www.jtrholidays.com/activity/shanghai-tower-ticket";
        WebFares.Detail admission=new WebFares.Detail("ticket",base,"观光厅","2027-01-16","2027-01-16","118th + Café / A-B",1,"票种");
        ok(ProductPage.destination(admission).equals(base+"#activityBookingForm:~:text=118th%20%2B%20Caf%C3%A9%20%2F%20A%2DB"));
        ok(ProductPage.destination(new WebFares.Detail("ticket",base,"","","","未选#日期",1,"票种"))
                .equals(base+"#activityBookingForm"));
        ok(ProductPage.destination(new WebFares.Detail("hotel",base,"","","","",1))==null);
        ok(ProductPage.destination(null)==null);
        ok(ProductPage.party(obj("adults",2,"ages",new JSONArray().put(9),"rooms",2),true).equals(" · 2 成人 1 儿童 · 2 间"));
        ok(ProductPage.party(obj("adults",1,"rooms",4),false).equals(" · 1 成人"));
        ok(ProductPage.party(obj("adults",10),false).isEmpty());
        WebFares owner=new WebFares();
        OpenInventory blocked=new OpenInventory(owner,(a,b,c)->{throw new AssertionError("invalid request reached supply");});
        LocalDate today=LocalDate.of(2026,12,27);
        long at=today.atStartOfDay(ZoneId.of("Asia/Shanghai")).toInstant().toEpochMilli();
        JSONObject q=obj("provider","jtr","kind","ticket","adults",2,"to","上海","cityEnglish","Shanghai","start","2027-01-16");
        for(Object[] pair:new Object[][]{{"provider","kiwi"},{"kind","flight"},{"adults",0},{"adults",1.2},{"adults",10},
                {"ages",new JSONArray().put(2)},{"to","https://x.com"},{"cityEnglish","账号123.com"},{"cityEnglish","12345678910"},
                {"start","2026-12-26"},{"start","2028-02-28"},{"ref","not-issued"}}){
            JSONObject invalid=new JSONObject(q.toString()).put(pair[0].toString(),pair[1]);
            refused(()->blocked.query(invalid,today,at));
        }
        for(String[] pair:new String[][]{{"jtr","get_order"},{"kiwi","search_activities"},{"pilot","create_booking"},{"other","search_hotels"}})
            refused(()->McpWire.inventory(pair[0],pair[1],new JSONObject()));
        String samples=System.getenv("XINGJIAN_LIVE_SAMPLES");
        if(samples!=null&&!samples.isBlank())saved(Path.of(samples),q,today,at);
        System.out.println("OpenInventory: "+count+" checks passed");
    }
    static JSONObject saved(Path dir,String name)throws Exception{
        String s=Files.readString(dir.resolve(name+".json")).trim();
        if(s.startsWith("event:")||s.startsWith("data:"))s=s.lines().filter(x->x.startsWith("data:")).findFirst().orElseThrow().substring(5);
        JSONObject result=new JSONObject(s);
        return McpWire.content(result.has("result")?result.getJSONObject("result"):result);
    }
    static void stays(Path dir,WebFares owner,long at)throws Exception{
        LocalDate today=LocalDate.of(2026,12,27);
        String xml=Files.readString(dir.resolve("fx.xml"));
        FxReference fx=FxReference.read(xml,today);
        ok(fx!=null&&fx.convert(18800)>0);
        ok(FxReference.read(xml,today.plusDays(9))==null&&FxReference.read(xml,today.minusDays(12))==null);
        ok(FxReference.read(xml.replace("CNY","EUR"),today)==null);
        for(boolean multi:new boolean[]{false,true}){
            JSONObject data=saved(dir,multi?"brekmulti":"brekstay"),first=data.getJSONArray("offers").getJSONObject(0);
            String start="2026-12-30",id=data.getString("propertyId"),url=first.getString("detailsUrl");
            JSONObject q=obj("provider","brek","preferPublic",false,"end","2027-01-01","rooms",multi?2:1,
                    "keyword",data.getJSONObject("property").getString("name"),"ages",multi?new JSONArray().put(6):new JSONArray());
            BrekRates test=new BrekRates(q,"南京",LocalDate.parse(start),multi?4:2,"brek");
            OpenInventory.Reader source=(p,t,a)->{
                ok(p.equals("brek")&&t.equals("get_accommodation_offers")&&start.equals(a.getString("checkinDate")));
                return data;
            };
            ok(BrekRates.link(url));
            ok(test.carries(url,id,data.getJSONObject("stay")));
            String localized=url.replace("/stay/","/zh-CN/stay/");
            ok(ProductPage.samePage("hotel",url,localized));
            ok(!ProductPage.samePage("hotel",url,localized.replace(start,"2026-12-29")));
            ok(!ProductPage.samePage("hotel",url,localized.replace("/zh-CN/","/en/account/")));
            ok(!ProductPage.samePage("hotel",url,localized+"&adults=2"));
            ok(!ProductPage.samePage("hotel",url,localized.replace("www.brek.com","other.test")));
            ok(!ProductPage.samePage("hotel",url,localized+"#post"));
            JSONArray rates=test.lookup(owner,source,"",1,at,null,null,()->fx).getJSONArray("rows");
            ok(rates.length()>0);
            JSONObject row=rates.getJSONObject(0);
            ok(row.getString("currency").equals("USD")&&row.getBoolean("taxIncluded"));
            ok(row.getInt("foreign")==OpenInventory.cents(first.getJSONObject("wholesale").get("total")));
            ok(row.getInt("total")==fx.convert(row.getInt("foreign")));
            ok(owner.resolve(row.getString("booking"),at).url.equals(url));
            ok(ProductPage.destination(owner.resolve(row.getString("booking"),at)).split("#")[0].equals(url));
            ok(row.getBoolean("wholesale"));
            if(!row.isNull("publicTotal"))ok(row.getInt("publicTotal")==OpenInventory.cents(first.getJSONObject("comparison").get("total")));
            ok(!rates.toString().contains(id)&&!rates.toString().contains("https:"));
            ok(WebFares.parameters("hotel",url)!=null);
            ok(!BrekRates.link(url+"&next=abc")&&!BrekRates.link(url+"&adults=1")&&!BrekRates.link(url.replace("/stay/","/login/")));
            ok(test.lookup(owner,source,"",1,at,null,null,()->null).getJSONArray("rows").getJSONObject(0).isNull("total"));
            System.out.println("Saved Brek: "+rates.length()+" / "+row.getInt("rooms")+" room(s) / "+row.getInt("nights")+" nights");
            data.put("offers",new JSONArray().put(first));
            BrekRates publicTest=new BrekRates(q.put("preferPublic",true),"南京",LocalDate.parse(start),multi?4:2,"brek");
            JSONObject visible=publicTest.lookup(owner,source,"",1,at,null,null,()->fx).getJSONArray("rows").getJSONObject(0);
            ok(!visible.getBoolean("wholesale")&&visible.getInt("foreign")==row.getInt("publicTotal"));
            ok(visible.getInt("total")==fx.convert(visible.getInt("foreign")));
            ok(visible.getInt("wholesaleTotal")==row.getInt("foreign"));
            ok(owner.resolve(visible.getString("booking"),at).selection.contains("公开价"));
            JSONObject compare=first.getJSONObject("comparison");
            for(String key:new String[]{"maskedTotal","label","currency","includesTaxesAndFees","availability","total"}){
                Object saved=compare.opt(key);
                compare.put(key,key.equals("maskedTotal")?"1XX":"wrong");
                JSONObject unavailable=publicTest.lookup(owner,source,"",1,at,null,null,()->fx).getJSONArray("rows").getJSONObject(0);
                ok(unavailable.isNull("publicTotal")&&unavailable.isNull("unit")&&unavailable.isNull("total"));
                ok(unavailable.getBoolean("wholesale")&&unavailable.getInt("foreign")==row.getInt("foreign"));
                compare.put(key,saved);
            }
            for(String key:new String[]{"maskedTotal","currency","includesTaxesAndFees","availability","total"}){
                JSONObject rate=first.getJSONObject("wholesale");Object saved=rate.get(key);
                rate.put(key,key.equals("maskedTotal")?"1XX":"wrong");
                refused(()->test.lookup(owner,source,"",1,at,null,null,()->fx));
                rate.put(key,saved);
            }
            first.put("detailsUrl",url.replace(start,"2026-12-29"));
            refused(()->test.lookup(owner,source,"",1,at,null,null,()->fx));
            first.put("detailsUrl",url.replace("adults=","other="));
            refused(()->test.lookup(owner,source,"",1,at,null,null,()->fx));
            first.put("detailsUrl",url);
            data.getJSONObject("stay").put("adults",3);
            refused(()->test.lookup(owner,source,"",1,at,null,null,()->fx));
        }
    }
    static void saved(Path dir,JSONObject q,LocalDate today,long at)throws Exception{
        WebFares owner=new WebFares();
        OpenInventory inv=new OpenInventory(owner,(name,tool,params)->{
            if(name.equals("kiwi")){
                ok(tool.equals("search-flight")&&params.getString("departureDate").equals("30/12/2026"));
                return saved(dir,params.getInt("adults")==1?"kwcn":"kwair");
            }
            if(tool.equals("search_activities"))return saved(dir,"jtrsh");
            ok(name.equals("jtr")&&tool.equals("check_availability")&&params.getString("date").equals("2027-01-16")&&params.getInt("pax")==2);
            return saved(dir,"jtrtower");
        });
        for(int i=1;i<=2;i++){
            JSONObject air=obj("provider","kiwi","kind","flight","adults",i,"from","上海","to","北京","start","2026-12-30");
            JSONObject result=inv.query(air,today,at);
            JSONArray rows=result.getJSONArray("rows");
            ok(rows.length()>0&&!result.toString().contains("kiwi.com/u/"));
            JSONObject first=rows.getJSONObject(0);
            ok(first.getBoolean("partyPrice")&&first.getInt("total")==first.getInt("unit")&&first.getInt("adults")==i);
            ok(owner.resolve(first.getString("booking"),at).selection.contains(first.getString("code")));
            WebFares.Detail flight=owner.resolve(first.getString("booking"),at);
            ok(flight.url.equals(ProductPage.destination(flight)));
            ok(first.getInt("total")==OpenInventory.cents(saved(dir,i==1?"kwcn":"kwair").getJSONArray("itineraries").getJSONObject(0).get("price")));
            refused(()->owner.resolve(first.getString("booking"),at+600000));
            System.out.println("Saved Kiwi.com: "+rows.length()+" flights, "+i+" adults, first "+first.getString("code")+" = "+first.getInt("total")+" fen total");
        }
        JSONArray list=inv.query(q,today,at).getJSONArray("choices");
        String id="";
        for(int i=0;i<list.length();i++){
            JSONObject item=list.getJSONObject(i);ok(!item.has("price")&&!item.has("booking")&&!item.has("id"));
            if(item.getString("title").equals("Shanghai Tower Ticket"))id=item.getString("ref");
        }
        ok(!id.isEmpty());
        q.put("ref",id);
        refused(()->inv.query(new JSONObject(q.toString()).put("adults",1),today,at));
        refused(()->inv.query(new JSONObject(q.toString()).put("start","2027-01-17"),today,at));
        refused(()->inv.query(new JSONObject(q.toString()).put("to","北京"),today,at));
        refused(()->inv.query(q,today,at+600000L));
        JSONArray types=inv.query(q,today,at).getJSONArray("rows");
        boolean pack=false,adult=false;
        for(int i=0;i<types.length();i++){
            JSONObject item=types.getJSONObject(i);
            if(item.getBoolean("pack")){ok(item.getInt("total")==item.getInt("unit"));pack=true;}
            else if(item.getString("ticketLabel").equals("成人票")){ok(item.getInt("total")==item.getInt("unit")*2);adult=true;}
            else ok(item.isNull("total"));
            ok(owner.resolve(item.getString("booking"),at).selection.contains(item.getString("ticketName")));
        }
        ok(adult&&pack);
        System.out.println("Saved JTR: "+list.length()+" attractions, tower "+types.length()+" priced admission categories");
        stays(dir,owner,at);
        inv.clear();
        refused(()->inv.query(q,today,at));
    }
}
