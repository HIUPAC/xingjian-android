package cn.xingjian.local;

import java.net.URLEncoder;
import java.util.Objects;
import java.util.regex.Pattern;

import okhttp3.HttpUrl;
import org.json.JSONArray;
import org.json.JSONObject;

/** Only supplier-issued product URLs are routable. Browser text fragments are
 * client-side hints, never query parameters or a claim that the SKU is reserved. */
final class ProductPage {
    private ProductPage(){}
    private static final Pattern LOCALE=Pattern.compile("/[a-z]{2}(?:-[A-Z]{2})?");
    private static final Pattern SUPPLIER_TERM=Pattern.compile("[\\p{L}\\p{M}\\p{N} ·()（）+【】'&,./:\\-–—]{2,164}");

    /** Brek's public language switch may add /zh-CN or /en-US before /stay/.
     * No redirects to account, search, cart, different dates or other properties. */
    static boolean samePage(String kind,String issued,String candidate){
        if(issued==null||candidate==null||candidate.length()>1500)return false;
        if(candidate.equals(issued))return WebFares.parameters(kind,issued)!=null;
        if(!"hotel".equals(kind)||!BrekRates.link(issued)||!candidate.startsWith("https://www.brek.com/")||
                candidate.indexOf('\\')>=0||candidate.indexOf('#')>=0)return false;
        HttpUrl want=HttpUrl.parse(issued),next=HttpUrl.parse(candidate);
        if(want==null||next==null||!want.host().equals(next.host())||!next.isHttps()||next.port()!=443||
                next.encodedPathSegments().size()!=3||next.querySize()!=want.querySize()||
                !next.queryParameterNames().equals(want.queryParameterNames())||
                !next.username().isEmpty()||!next.password().isEmpty())return false;
        String locale="/"+next.encodedPathSegments().get(0);
        if(!LOCALE.matcher(locale).matches()||!next.encodedPath().equals(locale+want.encodedPath())||
                !candidate.startsWith("https://www.brek.com"+locale+want.encodedPath()+"?"))return false;
        for(String k:want.queryParameterNames())if(!Objects.equals(want.queryParameter(k),next.queryParameter(k)))return false;
        return true;
    }

    static String destination(WebFares.Detail d){
        if(d==null||d.kind==null||WebFares.parameters(d.kind,d.url)==null)return null;
        // An opaque flight link, a train fragment or an affiliate booking URL
        // may be signed. Preserve it byte for byte.
        if(!OpenInventory.link(d.kind,d.url)||!d.kind.matches("ticket|hotel")||d.selection.isEmpty())return d.url;
        String section="ticket".equals(d.kind)?"activityBookingForm":"";
        String v=d.variant;
        if(v==null||!SUPPLIER_TERM.matcher(v).matches()||v.contains("://")||v.matches(".*[0-9]{7}.*"))
            return section.isEmpty()?d.url:d.url+"#"+section;
        try{
            String word=URLEncoder.encode(v,"UTF-8").replace("+","%20").replace("-","%2D");
            if(d.url.length()+word.length()>1900)return d.url;
            return d.url+"#"+section+":~:text="+word;
        }catch(java.io.UnsupportedEncodingException ignored){return d.url;}
    }
    /** Local annotation only. The public HTML source cannot bind all of
     * these conditions. Do not append guessed fields to its booking links. */
    static String party(JSONObject input,boolean hotel){
        int adults=input.optInt("adults",0),rooms=input.optInt("rooms",0);
        JSONArray ages=input.optJSONArray("ages");
        int children=ages==null?0:ages.length();
        if(adults<1||adults>9||children>5||adults+children>9)return "";
        return " · "+adults+" 成人"+(children==0?"":" "+children+" 儿童")+
            (hotel&&rooms>0&&rooms<=adults?" · "+rooms+" 间":"");
    }
}
