package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import java.time.LocalDate;
import java.time.ZoneId;
import static cn.xingjian.local.McpWire.obj;

/**
 * Explicit opt-in only. Bounded public search, fixed criteria, no token, no
 * user data, no purchases. Print counts and public prices, not URLs or IDs.
 */
public final class PublicRatesSmoke {
    private static final WebFares web=new WebFares();
    private static final LocalDate today=LocalDate.now(ZoneId.of("Asia/Shanghai"));
    public static void main(String[] sources)throws Exception{
        for(String p:sources)try{
            if(p.equals("kiwi")){
                JSONObject q=obj("provider",p,"kind","flight","adults",2,"from","上海","to","北京","start",today.plusDays(3).toString());
                print(web.lookup(q),p);
            }else if(p.equals("brek")){
                JSONObject q=obj("provider",p,"kind","hotel","adults",2,"rooms",1,"keyword","Novotel Nanjing Central Suning",
                        "to","南京","start",today.plusDays(3).toString(),"end",today.plusDays(5).toString());
                JSONObject data=web.lookup(q);
                JSONArray rows=data.getJSONArray("rows");
                JSONObject r=rows.getJSONObject(0);
                if(!r.getBoolean("taxIncluded")||!r.getString("currency").equals("USD")||
                   !BrekRates.link(web.resolve(r.getString("booking"),System.currentTimeMillis()).url))throw new AssertionError();
                System.out.println("Brek: "+rows.length()+" room offers. "+r.getString("title")+" USD "+r.getInt("foreign")/100.0+
                   " / 2 nights, 2 adults. FX: "+r.optString("exchangeDay",""));
            }else if(p.equals("jtr")||p.equals("pilot")){
                boolean jtr=p.equals("jtr");
                JSONObject q=obj("provider",p,"kind",jtr?"ticket":"hotel","adults",2,"rooms",1,
                        "to",jtr?"上海":"南京","keyword",jtr?"":"南京金陵饭店","cityEnglish","Shanghai",
                        "start",today.plusDays(jtr?20:3).toString(),"end",today.plusDays(jtr?20:4).toString());
                JSONArray list=web.lookup(q).getJSONArray("choices");
                System.out.println(p+" matches: "+list.length());
                for(int i=0;i<list.length();i++){
                    JSONObject o=list.getJSONObject(i);
                    if(jtr?!o.getString("title").equals("Shanghai Tower Ticket"):
                            !o.getString("title").matches("(?i).*?(?:金陵饭店|Jinling Hotel).*"))continue;
                    print(web.lookup(q.put("ref",o.getString("ref"))),p);
                    break;
                }
            }else throw new IllegalArgumentException();
        }catch(McpWire.Problem e){
            System.out.println(p+" unavailable: "+e.status+" "+e.getMessage());
            failures++;
        }
        // OkHttp 3 owns non-daemon HTTP/2 readers on the JVM.
        System.exit(failures>0?1:0);
    }
    private static int failures;
    static void print(JSONObject data,String provider)throws Exception{
        JSONArray rows=data.getJSONArray("rows");
        int n=0;
        for(int i=0;i<rows.length();i++){
            JSONObject r=rows.getJSONObject(i);
            if(r.isNull("total")||!"CNY".equals(r.getString("currency")))continue;
            WebFares.Detail target=web.resolve(r.getString("booking"),System.currentTimeMillis());
            if(!OpenInventory.link(target.kind,target.url))throw new AssertionError("Invalid booking link");
            if(n++==0)System.out.println(provider+" / "+r.getString("start")+" / "+r.getString("title")+" / CNY "+r.getInt("total")/100.0+" for "+r.getInt("adults")+" adults");
        }
        if(n==0)throw new AssertionError("No comparable rows");
        System.out.println(provider+": "+n+" priced selections, "+rows.length()+" rows");
    }
}
