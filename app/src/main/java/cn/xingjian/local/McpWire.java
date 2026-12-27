package cn.xingjian.local;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import okhttp3.*;

/**
 * Bounded Streamable HTTP for a single endpoint. Redirects, cookies, logging and
 * automatic retries are deliberately disabled. Neither URLs nor headers come
 * from the model, from a guide, or from the WebView.
 */
final class McpWire {
    static final class Problem extends Exception {
        static final int MISSING_HOTEL=4040;
        final int status;
        Problem(String message) { this(message,0); }
        Problem(String message,int status) { super(message,null); this.status=status; }
    }
    static final OkHttpClient HTTP = new OkHttpClient.Builder()
            .connectTimeout(8,TimeUnit.SECONDS).readTimeout(30,TimeUnit.SECONDS)
            .writeTimeout(12,TimeUnit.SECONDS).callTimeout(36,TimeUnit.SECONDS)
            .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).build();
    static final MediaType JSON=MediaType.get("application/json; charset=utf-8");
    private static final int LIMIT=2*1024*1024;
    private final HttpUrl url;
    private final String auth, value;
    private String publicSource="";
    private String session="",protocol="2025-06-18";
    private int sequence;
    private boolean ready;

    private McpWire(HttpUrl url,String auth,String value) {
        this.url=url;this.auth=auth;this.value=value;
    }
    static String tuniuResource(String endpoint) throws Problem {
        if(endpoint==null || !endpoint.matches("hotel|flight|train|ticket|package-booking"))
            throw new Problem("无效的报价类别。");
        return "https://openapi.tuniu.cn/hybrid/mcp/"+endpoint;
    }
    static McpWire tuniu(String endpoint,boolean key,String credential) throws Problem {
        if(credential==null
                || !credential.matches("[!-~]{8,16384}")) throw new Problem("请重新连接途牛账号。",401);
        return new McpWire(HttpUrl.get(tuniuResource(endpoint)),
                key?"apiKey":"Authorization",key?credential:"Bearer "+credential);
    }
    static McpWire amap(String key) throws Problem {
        if(key==null || !key.matches("[A-Za-z0-9]{16,64}"))throw new Problem("请先配置高德 Web 服务 Key。");
        return new McpWire(HttpUrl.get("https://mcp.amap.com/mcp").newBuilder().addQueryParameter("key",key).build(),"","");
    }
    /** Fixed, anonymous, read-only MCP clients. No credential, cookie, redirect,
     * account operation, arbitrary endpoint or tool may be supplied by a page. */
    static JSONObject inventory(String provider,String tool,JSONObject args)throws Exception {
        String target;
        boolean standard=false;
        switch(provider){
            case "kiwi" -> {
                if(!"search-flight".equals(tool))throw new Problem("只支持查询机票。");
                target="https://mcp.kiwi.com/";standard=true;
            }
            case "jtr" -> {
                if(!"search_activities".equals(tool)&&!"check_availability".equals(tool))throw new Problem("只支持查询活动和票价。");
                target="https://api.jtrholidays.com/mcp/v1";
            }
            case "brek" -> {
                if(!"search_accommodations".equals(tool)&&!"get_accommodation_offers".equals(tool))
                    throw new Problem("只支持查询酒店和房价。");
                target="https://mcp.brek.com/mcp";
            }
            case "pilot" -> {
                if(!"search_hotels".equals(tool)&&!"get_room_rates_for_hotel".equals(tool))throw new Problem("只支持查酒店和房型。");
                target="https://mcp.pilotplans.com/mcp";
            }
            default -> throw new Problem("没有该报价源。");
        }
        McpWire wire=new McpWire(HttpUrl.get(target),"","");
        wire.publicSource=provider;
        // JTR and Pilot document direct stateless tools/call; Kiwi negotiates
        // Streamable HTTP first. Never reuse a provider's session elsewhere.
        wire.ready=!standard;
        return wire.call(tool,args);
    }
    static JSONObject obj(Object... pairs) throws Exception {
        JSONObject o=new JSONObject();
        for(int i=0;i<pairs.length;i+=2)o.put((String)pairs[i],pairs[i+1]);
        return o;
    }
    static String bounded(InputStream in,int max) throws IOException {
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        byte[] buffer=new byte[8192];int n;
        while((n=in.read(buffer))!=-1) {
            if(out.size()+n>max)throw new IOException();
            out.write(buffer,0,n);
        }
        return new String(out.toByteArray(),StandardCharsets.UTF_8);
    }
    private Problem httpError(int code){
        if(!publicSource.isEmpty()){
            if(code==429)return new Problem("公开查价额度暂时用完，请稍后再查或更换渠道。",429);
            if(code==401||code==403)return new Problem("平台未开放这项查询，请更换渠道。",code);
            return new Problem("报价平台暂未响应（"+code+"）。",code);
        }
        boolean map=auth.isEmpty();
        if(code==401||code==403)return new Problem(map?"高德 MCP 未授权，请检查 Web 服务权限。":"途牛授权失效或无此查询权限，请重新连接。",code);
        if(code==429)return new Problem(map?"高德请求已达限额，请稍后重试。":"途牛查询已达限额，请稍后重试或明天再查。",code);
        return new Problem((map?"高德 MCP":"途牛")+"暂未响应（"+code+"），请稍后重试。",code);
    }
    private JSONObject rpc(String method,JSONObject params,boolean notify) throws Exception {
        int id=++sequence;
        JSONObject body=obj("jsonrpc","2.0","method",method,"params",params);
        if(!notify)body.put("id",id);
        Request.Builder b=new Request.Builder().url(url)
                .header("Accept","application/json, text/event-stream")
                .header("Cache-Control","no-store")
                .post(RequestBody.create(JSON,body.toString()));
        if(!auth.isEmpty())b.header(auth,value);
        if(!publicSource.isEmpty())b.header("User-Agent","Xingjian-Android/6.0 (public travel search)");
        if(!session.isEmpty())b.header("Mcp-Session-Id",session);
        if(!method.equals("initialize"))b.header("MCP-Protocol-Version",protocol);
        try(Response r=HTTP.newCall(b.build()).execute()) {
            if(!r.isSuccessful())throw httpError(r.code());
            if(method.equals("initialize")) {
                String returned=r.header("Mcp-Session-Id","");
                if(!returned.matches("[!-~]{0,1024}"))throw new IOException();
                session=returned;
            }
            if(notify)return new JSONObject();
            ResponseBody rb=r.body();
            if(rb==null||rb.contentLength()>LIMIT)throw new IOException();
            boolean sse=r.header("Content-Type","").toLowerCase(java.util.Locale.ROOT).contains("event-stream");
            JSONObject packet;
            if(sse) {
                // Some servers keep the HTTP stream open after one complete RPC.
                StringBuilder data=new StringBuilder();
                long left=LIMIT;
                while(true){
                    okio.BufferedSource src=rb.source();
                    String line=src.exhausted()?null:src.readUtf8LineStrict(left);
                    if(line!=null)left-=line.getBytes(StandardCharsets.UTF_8).length+1;
                    if(left<0)throw new IOException();
                    if(line==null||line.isEmpty()){
                        if(data.length()>0){
                            JSONObject part=new JSONObject(data.toString());
                            if(part.optInt("id",-1)==id){packet=part;break;}
                            data.setLength(0);
                        }
                        if(line==null)throw new IOException();
                    }else if(line.startsWith("data:"))data.append(line.substring(5).trim()).append('\n');
                }
            }else packet=new JSONObject(bounded(rb.byteStream(),LIMIT));
            return result(packet,id);
        }
    }
    static JSONObject result(JSONObject packet,int id) throws Exception {
        if(packet.optInt("id",-1)!=id || !"2.0".equals(packet.optString("jsonrpc")))throw new IOException();
        JSONObject error=packet.optJSONObject("error");
        if(error!=null){
            int code=error.optInt("code",0);
            if(code==-32601||code==-32602)throw new Problem("平台不支持本次查询，请核对条件或换一种查询方式。");
            if(code==429||code==-32029)throw new Problem("已到查询限额，请稍后重试。",429);
            throw new Problem("平台未完成查询，请核对账号权限和出行条件。");
        }
        return packet.getJSONObject("result");
    }
    static JSONObject content(JSONObject result) throws Exception {
        if(result.optBoolean("isError"))throw new Problem("查询未成功，请检查城市全名、日期或服务额度。");
        JSONObject structured=result.optJSONObject("structuredContent");
        if(structured!=null&&structured.length()>0)return structured;
        JSONArray blocks=result.optJSONArray("content");
        if(blocks!=null)for(int i=0;i<Math.min(blocks.length(),12);i++){
            JSONObject block=blocks.optJSONObject(i);
            if(block==null||!"text".equals(block.optString("type")))continue;
            String s=block.optString("text","").trim();
            int start=s.indexOf('{');
            if(start<0)continue;
            try{
                Object parsed=new JSONTokener(s.substring(start)).nextValue();
                if(parsed instanceof JSONObject)return (JSONObject)parsed;
            }catch(Exception ignored){}
        }
        throw new Problem("平台没有返回可核对的结构化结果，请换个条件重试。");
    }
    synchronized JSONObject call(String name,JSONObject arguments) throws Exception {
        if(!ready){
            JSONObject init=rpc("initialize",obj("protocolVersion",protocol,"capabilities",new JSONObject(),
                    "clientInfo",obj("name","xingjian-android","version","6.0.0")),false);
            String v=init.optString("protocolVersion","");
            if(!v.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}"))throw new IOException();
            protocol=v;
            rpc("notifications/initialized",new JSONObject(),true);
            ready=true;
        }
        JSONObject data=rpc("tools/call",obj("name",name,"arguments",arguments),false);
        if(!publicSource.isEmpty()&&data.optBoolean("isError")){
            String msg=String.valueOf(data.optJSONArray("content")).toLowerCase(java.util.Locale.ROOT);
            if(msg.contains("quota")||msg.contains("rate limit"))
                throw new Problem("该渠道的查询额度暂时用完，可改用途牛或稍后再试。",429);
            if(publicSource.equals("brek")&&name.equals("get_accommodation_offers")&&arguments.has("hotelName")&&
                    (msg.contains("no hotels")||msg.contains("no properties")||msg.contains("not found")||msg.contains("no matching")))
                throw new Problem("没有按名称找到这家酒店。",Problem.MISSING_HOTEL);
            throw new Problem("渠道未提供报价，请核对目的地和日期，或切换渠道。");
        }
        return content(data);
    }
}
