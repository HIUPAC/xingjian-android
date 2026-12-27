package cn.xingjian.local;

import java.io.IOException;
import java.io.InputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;

/** Only an exact, bounded loopback callback with the pending one-time state can finish login. */
final class PhoneReturn {
    private PhoneReturn(){}
    static final String[] QUOTES={"train","flight","hotel","ticket","package-booking"};
    static String[] resources(String primary,boolean all)throws McpWire.Problem{
        java.util.LinkedHashSet<String> resources=new java.util.LinkedHashSet<>();
        resources.add(McpWire.tuniuResource(primary));
        if(all)for(String service:QUOTES)resources.add(McpWire.tuniuResource(service));
        return resources.toArray(new String[0]);
    }
    // RFC 8707: authorization can cover multiple resources. Every code/refresh
    // exchange asks the issuer for a token for exactly ONE of those resources.
    static okhttp3.FormBody refresh(String service,String client,String refresh)throws McpWire.Problem{
        return new okhttp3.FormBody.Builder()
                .add("grant_type","refresh_token").add("refresh_token",refresh)
                .add("client_id",client).add("resource",McpWire.tuniuResource(service)).build();
    }
    static boolean permits(org.json.JSONObject grant,String requested)throws McpWire.Problem{
        String audience=McpWire.tuniuResource(requested);
        // The single-resource request binds the response if no indicator is
        // echoed. Never infer *additional* recipients from an absent indicator.
        for(String field:new String[]{"resource","aud","audience"}){
            if(!grant.has(field))continue;
            org.json.JSONArray recipients=grant.optJSONArray(field);
            if(recipients==null){
                if(!audience.equals(grant.optString(field)))return false;
            }else{
                boolean present=false;
                for(int j=0;j<recipients.length();j++)if(audience.equals(recipients.optString(j)))present=true;
                if(!present)return false;
            }
        }
        return true;
    }
    // Only honor additional audiences if the issuer explicitly returned
    // their full resource indicators in this combined grant. Omission is
    // *not* a wildcard. The local client has no order or traveler routes.
    static String[] audiences(org.json.JSONObject grant,String requested,boolean combined)throws McpWire.Problem{
        if(!permits(grant,requested))throw new McpWire.Problem("途牛未授权所选品类。");
        java.util.LinkedHashSet<String> services=new java.util.LinkedHashSet<>();
        services.add(requested);
        if(combined&&(grant.optJSONArray("resource")!=null||grant.optJSONArray("aud")!=null||
                grant.optJSONArray("audience")!=null)){
            for(String type:QUOTES)if(permits(grant,type))services.add(type);
        }
        return services.toArray(new String[0]);
    }
    // Only exchange the refresh grant for destinations originally requested
    // together. Never use the access token itself as a cross-service credential.
    static String[] pending(java.util.function.Predicate<String> ready){
        java.util.List<String> todo=new java.util.ArrayList<>();
        for(String key:new String[]{"package-booking","hotel","flight","train","ticket"})
            if(!ready.test(key))todo.add(key);
        return todo.toArray(new String[0]);
    }
    static void validateToken(org.json.JSONObject grant,String requested)throws Exception{
        if(!"bearer".equalsIgnoreCase(grant.optString("token_type","Bearer")) ||
                !grant.optString("access_token","").matches("[!-~]{8,16384}") ||
                grant.optLong("expires_in",3600)<=30 || !permits(grant,requested))
            throw new IOException();
        if(grant.has("scope")&&!java.util.Arrays.asList(grant.optString("scope").split("\\s+")).contains("capability:invoke"))
            throw new IOException();
    }
    static okhttp3.FormBody exchange(String service,String code,String client,String verifier,String redirect)
            throws McpWire.Problem {
        // MCP resource indicators bind both steps of the code flow to the same
        // protected resource. An authorization for hotel cannot be used on train.
        return new okhttp3.FormBody.Builder()
                .add("grant_type","authorization_code").add("code",code).add("client_id",client)
                .add("code_verifier",verifier).add("redirect_uri",redirect)
                .add("resource",McpWire.tuniuResource(service)).build();
    }
    // null = ignore unrelated traffic (including browser preconnections).
    // "" = user declined / provider returned a failure for this state.
    static String accept(InputStream in,int port,String pending) throws IOException {
        if(pending==null||pending.isEmpty())return null;
        String target=line(in);
        if(!target.startsWith("GET /oauth/callback?")||!target.endsWith(" HTTP/1.1"))return null;
        String host=null;
        int size=0;
        for(int n=0;n<64;n++){
            String header=line(in);
            if(header.isEmpty())break;
            size+=header.length();
            if(n==63||size>16384)return null;
            if(header.regionMatches(true,0,"host:",0,5)){
                if(host!=null)return null;
                host=header.substring(5).trim();
            }
        }
        if(!("127.0.0.1:"+port).equals(host))return null;
        String query=target.substring(target.indexOf('?')+1,target.lastIndexOf(' '));
        if(query.indexOf('#')>=0||query.indexOf(' ')>=0)return null;
        String state=null,code=null;
        boolean failed=false;
        try{
            for(String item:query.split("&")){
                int k=item.indexOf('=');
                if(k<=0)return null;
                String name=URLDecoder.decode(item.substring(0,k),StandardCharsets.UTF_8.name());
                String value=URLDecoder.decode(item.substring(k+1),StandardCharsets.UTF_8.name());
                if(name.equals("state")){
                    if(state!=null)return null;
                    state=value;
                }else if(name.equals("code")){
                    if(code!=null)return null;
                    code=value;
                }else if(name.equals("error"))failed=true;
                else if(name.equals("iss")&&!"https://openapi.tuniu.cn".equals(value))return null;
            }
        }catch(IllegalArgumentException invalid){return null;}
        if(!pending.equals(state))return null;
        if(failed||code==null||!code.matches("[!-~]{1,4096}"))return "";
        return code;
    }
    private static String line(InputStream in)throws IOException{
        StringBuilder sb=new StringBuilder();
        for(int n=0;n<8192;n++){
            int c=in.read();
            if(c=='\n')return sb.toString();
            if(c=='\r')continue;
            if(c<32||c>126)throw new IOException();
            sb.append((char)c);
        }
        throw new IOException();
    }
}
