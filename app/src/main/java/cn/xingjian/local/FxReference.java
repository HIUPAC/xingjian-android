package cn.xingjian.local;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import org.jsoup.parser.Parser;

/** For display and indicative household budgets only. Use one publication
 * for both legs of the conversion. No search/user data is sent to the ECB. */
final class FxReference {
    private static final OkHttpClient HTTP=new OkHttpClient.Builder()
            .followRedirects(false).followSslRedirects(false)
            .retryOnConnectionFailure(false).callTimeout(8,TimeUnit.SECONDS).build();
    private static final String ECB="https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
    private static FxReference sample;
    private static long loaded;
    final LocalDate day;
    private final BigDecimal usd,cny;
    private FxReference(LocalDate day,BigDecimal usd,BigDecimal cny){
        this.day=day;this.usd=usd;this.cny=cny;
    }
    static FxReference read(String text,LocalDate today){
        try{
            if(text==null||text.length()>65536||text.contains("<!DOCTYPE"))return null;
            var nodes=Jsoup.parse(text,ECB,Parser.xmlParser()).select("Cube[time]");
            if(nodes.size()!=1)return null;
            Element data=nodes.first();
            LocalDate day=LocalDate.parse(data.attr("time"));
            if(day.isAfter(today)||day.isBefore(today.minusDays(7)))return null;
            var us=data.select("Cube[currency=USD][rate]");
            var cn=data.select("Cube[currency=CNY][rate]");
            if(us.size()!=1||cn.size()!=1)return null;
            String dollar=us.first().attr("rate"),yuan=cn.first().attr("rate");
            if(!dollar.matches("[0-9]{1,3}(?:\\.[0-9]{1,8})?")||!yuan.matches("[0-9]{1,3}(?:\\.[0-9]{1,8})?"))return null;
            BigDecimal u=new BigDecimal(dollar),r=new BigDecimal(yuan);
            return u.signum()>0&&r.signum()>0?new FxReference(day,u,r):null;
        }catch(RuntimeException invalid){return null;}
    }
    int convert(int cents){
        if(cents<1)return -1;
        try{
            int fen=BigDecimal.valueOf(cents).multiply(cny).divide(usd,0,RoundingMode.HALF_UP).intValueExact();
            return fen>0&&fen<=1000000000?fen:-1;
        }catch(ArithmeticException invalid){return -1;}
    }
    String rate(){return cny.divide(usd,6,RoundingMode.HALF_UP).stripTrailingZeros().toPlainString();}
    static synchronized FxReference latest(){
        long now=System.currentTimeMillis();
        LocalDate day=LocalDate.now(ZoneId.of("Europe/Berlin"));
        if(now>=loaded&&now-loaded<(sample==null?60000L:1800000L))return sample;
        loaded=now;sample=null;
        try(Response r=HTTP.newCall(new Request.Builder().url(ECB).build()).execute()){
            if(r.isSuccessful()&&r.body()!=null&&r.body().contentLength()<=65536)
                sample=read(McpWire.bounded(r.body().byteStream(),65536),day);
        }catch(Exception ignored){/* the exact USD price remains usable without conversion */}
        return sample;
    }
}
