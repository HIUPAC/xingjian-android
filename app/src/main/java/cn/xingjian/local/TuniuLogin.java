package cn.xingjian.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.widget.EditText;
import org.json.JSONObject;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.List;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import okhttp3.*;
import static cn.xingjian.local.McpWire.obj;

/**
 * Public OAuth client, PKCE/S256. The system browser owns all credential entry.
 * The short-lived callback is bound to IPv4 loopback on this handset only. No
 * WebView access to authorization codes, tokens, account or traveler details.
 */
final class TuniuLogin {
    private static final String ROOT="https://openapi.tuniu.cn/oauth2/";
    private static final String SCOPE="capability:invoke", ALIAS="cn.xingjian.local.quote.v1";
    private static final String AGAIN="途牛尚未连接或授权已到期，请重新连接。";
    private static final String[] SERVICES=PhoneReturn.QUOTES;
    private static final String RENEW="grant.all", LONG_SCOPE=SCOPE+" offline_access";
    private final Object rotate=new Object();
    private static final String MANUAL="manual";
    private final Activity activity;
    private final SharedPreferences prefs;
    private final ExecutorService io;
    private final Consumer<String> event;
    private final Runnable clearSessions;
    private final AtomicInteger generation=new AtomicInteger();
    private volatile ServerSocket listener;
    private volatile boolean busy;
    private volatile boolean closed,authorizing;
    private volatile String checking="";
    private static final String COMBO="package-booking", COMBO_REFRESH="grant.combo";
    String checking(){return checking;}
    private String renewable(String service){
        if(COMBO.equals(service)&&valid(COMBO_REFRESH))return COMBO_REFRESH;
        return RENEW;
    }

    TuniuLogin(Activity activity,ExecutorService io,Consumer<String> event,Runnable clearSessions){
        this.activity=activity;
        this.prefs=activity.getSharedPreferences("tn-device",Context.MODE_PRIVATE);
        this.io=io;this.event=event;this.clearSessions=clearSessions;
    }
    private boolean valid(String audience){
        return prefs.contains(audience+".box")&&prefs.getLong(audience+".until",0)>System.currentTimeMillis();
    }
    // The five protected URLs are distinct audiences. A single-audience
    // token must never be used on another resource.
    String state(String service){
        return busy?"busy":localState(service);
    }
    private String localState(String service){
        if(valid(MANUAL))return "key";
        if(Arrays.asList(SERVICES).contains(service)){
            if(valid(service))return "on";
            if(prefs.getBoolean("denied."+service,false))return "denied";
            if(valid(renewable(service)))return "renew";
            return prefs.contains(service+".box")?"expired":"off";
        }
        return "off";
    }
    String state(){
        if(busy)return "busy";
        if(valid(MANUAL))return "key";
        if(valid(RENEW)||valid(COMBO_REFRESH))return "on";
        boolean expired=prefs.contains(RENEW+".box");
        for(String service:SERVICES){
            if(valid(service))return "on";
            if(prefs.contains(service+".box"))expired=true;
        }
        return expired?"expired":"off";
    }
    private static String random(){
        byte[] b=new byte[32];new SecureRandom().nextBytes(b);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }
    private static SecretKey sealKey(boolean create)throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        SecretKey key=(SecretKey)ks.getKey(ALIAS,null);
        if(key!=null)return key;
        if(!create)throw new IOException();
        KeyGenerator gen=KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).setRandomizedEncryptionRequired(true).build());
        return gen.generateKey();
    }
    private synchronized void save(int current,String token,long until,String audience,String client)throws Exception{
        if(closed||generation.get()!=current||!token.matches("[!-~]{8,16384}"))throw new IOException();
        SharedPreferences.Editor edit=prefs.edit();
        seal(edit,token,until,audience,client);
        if(!edit.commit())throw new IOException();
        clearSessions.run();
    }
    private static void seal(SharedPreferences.Editor edit,String token,long until,String audience,String client)throws Exception{
        if(!token.matches("[!-~]{8,16384}"))throw new IOException();
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,sealKey(true));
        c.updateAAD(audience.getBytes(StandardCharsets.US_ASCII));
        byte[] raw=obj("token",token,"until",until,"client",client).toString().getBytes(StandardCharsets.UTF_8);
        byte[] box;
        try{box=c.doFinal(raw);}finally{Arrays.fill(raw,(byte)0);}
        edit.putString(audience+".box",Base64.getEncoder().encodeToString(box))
                .putString(audience+".iv",Base64.getEncoder().encodeToString(c.getIV()))
                .putLong(audience+".until",until);
    }
    private static void remove(SharedPreferences.Editor edit,String audience){
        edit.remove(audience+".iv").remove(audience+".until").remove(audience+".box");
    }
    // Publish a rotated refresh token and its single-resource access token in
    // one write. An interrupted rotation must never resurrect a forgotten grant.
    private synchronized boolean storeAccess(int current,JSONObject grant,String service,String client,
                                              boolean multi,boolean rotating)throws Exception{
        if(closed||generation.get()!=current)throw new IOException();
        PhoneReturn.validateToken(grant,service);
        long ttl=(Math.min(604800,grant.optLong("expires_in",3600))-30)*1000L;
        SharedPreferences.Editor edit=prefs.edit();
        String slot=multi?RENEW:COMBO_REFRESH;
        if(!rotating){
            if(multi){
                for(String name:SERVICES){remove(edit,name);edit.remove("denied."+name);}
                remove(edit,RENEW);
                remove(edit,COMBO_REFRESH);
            }else if(COMBO.equals(service))remove(edit,COMBO_REFRESH);
        }
        for(String audience:PhoneReturn.audiences(grant,service,multi&&!rotating)){
            edit.remove("denied."+audience);
            seal(edit,grant.getString("access_token"),System.currentTimeMillis()+ttl,audience,client);
        }
        if(multi||COMBO.equals(service)){
            String next=grant.optString("refresh_token","");
            long seconds=grant.optLong("refresh_expires_in",grant.optLong("refresh_token_expires_in",0));
            if(next.matches("[!-~]{1,16384}")&&!next.equals("null")){
                long until=seconds<=0?Long.MAX_VALUE:System.currentTimeMillis()+1000L*Math.min(seconds,31536000L);
                seal(edit,next,until,slot,client);
            }
        }
        if(!edit.commit())throw new IOException();
        if(!rotating)clearSessions.run();
        return (multi||COMBO.equals(service))&&valid(slot);
    }

    private synchronized JSONObject read(String audience)throws Exception{
        byte[] iv=Base64.getDecoder().decode(prefs.getString(audience+".iv",""));
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,sealKey(false),new GCMParameterSpec(128,iv));
        c.updateAAD(audience.getBytes(StandardCharsets.US_ASCII));
        byte[] raw=c.doFinal(Base64.getDecoder().decode(prefs.getString(audience+".box","")));
        try{return new JSONObject(new String(raw,StandardCharsets.UTF_8));}finally{Arrays.fill(raw,(byte)0);}
    }
    synchronized void rejected(int observed,String service,int status){
        if(closed||busy||observed!=generation.get()||valid(MANUAL)||!Arrays.asList(SERVICES).contains(service))return;
        if(status!=401&&status!=403)return;
        SharedPreferences.Editor edit=prefs.edit();
        edit.putLong(service+".until",0);
        if(status==403)edit.putBoolean("denied."+service,true);
        edit.apply();
    }
    int generation(){return generation.get();}
    private void renew(int current,String service)throws Exception{
        synchronized(rotate){
            if(closed||current!=generation.get())throw new IOException();
            if(valid(service))return;
            if(!"renew".equals(localState(service)))throw new McpWire.Problem(AGAIN,401);
            String slot=renewable(service);
            JSONObject auth=read(slot);
            if(auth.getLong("until")<=System.currentTimeMillis())throw new McpWire.Problem(AGAIN,401);
            String client=auth.getString("client");
            JSONObject token;
            try{
                token=post("token",PhoneReturn.refresh(service,client,auth.getString("token")));
            }catch(GrantError error){
                synchronized(this){
                    if(!closed&&generation.get()==current){
                        if(error.rejected)prefs.edit().putBoolean("denied."+service,true).apply();
                        else prefs.edit().putLong(slot+".until",0).apply();
                    }
                }
                throw new McpWire.Problem(error.rejected?
                        "平台未授予此品类，请在途牛连接里单独授权，或读取公开商品页。":"途牛长期授权已失效，请在手机重新连接。",401);
            }
            storeAccess(current,token,service,client,RENEW.equals(slot),true);
        }
    }
    // One browser consent. Do not call any supplier search tool here, nor
    // launch another browser on a refusal. Each new token is scoped and the
    // next exchange reads the replacement refresh token from the Keystore.
    private String prepare(int current){
        for(String service:PhoneReturn.pending(s->!"renew".equals(localState(s)))){
            if(closed||generation.get()!=current)break;
            checking=service;
            try{renew(current,service);}
            catch(Exception problem){
                if("denied".equals(localState(service)))continue;
                break; // Invalid grant, offline or rate limited: never retry in a loop.
            }
        }
        int ready=0;
        for(String key:SERVICES)if(valid(key))ready++;
        if(ready==SERVICES.length)return "途牛已连接四类单项和组合报价。";
        return "途牛已连接 "+ready+" / "+SERVICES.length+" 项。"+(valid(COMBO)?"可直接使用组合查价。":"其余可选免登录查价。");
    }
    synchronized void resumeGrant(){
        if(busy||closed||valid(MANUAL)||!valid(RENEW))return;
        int current=generation.incrementAndGet();
        busy=true;authorizing=false;checking="resume";
        event.accept("");
        io.execute(()->finish(current,prepare(current)));
    }
    McpWire channel(String service)throws McpWire.Problem{
        int current=generation.get();
        try{
            if(closed||busy||!Arrays.asList(SERVICES).contains(service))throw new IOException();
            boolean manual=valid(MANUAL);
            if(!manual&&!valid(service))renew(current,service);
            JSONObject box=read(manual?MANUAL:service);
            if(closed||busy||current!=generation.get()||box.getLong("until")<=System.currentTimeMillis())throw new IOException();
            return McpWire.tuniu(service,manual,box.getString("token"));
        }catch(McpWire.Problem problem){throw problem;}
        catch(Exception e){throw new McpWire.Problem("无法读取途牛授权，请检查网络或重新连接。",401);}
    }
    private static final class GrantError extends IOException {
        final boolean rejected;
        GrantError(boolean rejected){this.rejected=rejected;}
    }
    private static JSONObject post(String endpoint,RequestBody body)throws Exception{
        Request request=new Request.Builder().url(ROOT+endpoint).header("Accept","application/json").post(body).build();
        try(Response response=McpWire.HTTP.newCall(request).execute()){
            if(!response.isSuccessful()){
                if(response.code()==429)throw new McpWire.Problem("途牛授权请求过多，请稍后再查。",429);
                if(endpoint.equals("token")&&response.code()==400&&response.body()!=null){
                    String reason=new JSONObject(McpWire.bounded(response.body().byteStream(),65536)).optString("error","");
                    if(reason.matches("invalid_target|invalid_scope|access_denied|insufficient_scope"))throw new GrantError(true);
                    if(reason.matches("invalid_grant|invalid_client|unauthorized_client"))throw new GrantError(false);
                }
                throw new IOException();
            }
            if(endpoint.equals("revoke"))return new JSONObject();
            if(response.body()==null)throw new IOException();
            return new JSONObject(McpWire.bounded(response.body().byteStream(),65536));
        }
    }
    private void finish(int current,String message){
        activity.runOnUiThread(()->{
            if(closed||generation.get()!=current||!busy)return;
            busy=authorizing=false;checking="";
            event.accept(message);
        });
    }
    private void stopListening(){
        ServerSocket s=listener;listener=null;
        if(s!=null)try{s.close();}catch(Exception ignored){}
    }
    void cancel(){
        if(!closed&&!busy)return;
        generation.incrementAndGet();busy=authorizing=false;checking="";stopListening();
        if(!closed)event.accept("已取消连接。");
    }
    void end(){closed=true;cancel();clearSessions.run();}
    private static ServerSocket bind(int port)throws IOException{
        ServerSocket s=new ServerSocket(port,3,InetAddress.getByName("127.0.0.1"));
        s.setSoTimeout(1200);return s;
    }
    private String register(String callback,int port,boolean multi)throws Exception{
        String suffix=multi?".all":"";
        String old=prefs.getString("client_id"+suffix,"");
        if(!old.isEmpty()&&port==prefs.getInt("port"+suffix,0))return old;
        org.json.JSONArray types=new org.json.JSONArray().put("authorization_code");
        if(multi)types.put("refresh_token");
        JSONObject d=obj("client_name","行笺 Android","redirect_uris",new org.json.JSONArray().put(callback),
                "grant_types",types,
                "response_types",new org.json.JSONArray().put("code"),"token_endpoint_auth_method","none","scope",multi?LONG_SCOPE:SCOPE);
        JSONObject result=post("register",RequestBody.create(McpWire.JSON,d.toString()));
        String id=result.getString("client_id");
        if(id.isEmpty()||id.length()>512||!"none".equals(result.optString("token_endpoint_auth_method","none")))throw new IOException();
        prefs.edit().putString("client_id"+suffix,id).putInt("port"+suffix,port).apply();
        return id;
    }
    void login(String requested,boolean multi){
        if(busy||closed||valid(MANUAL)||!Arrays.asList(SERVICES).contains(requested))return;
        int current=generation.incrementAndGet();
        String service=multi?COMBO:requested;
        boolean persistent=multi||COMBO.equals(service);
        busy=authorizing=true;event.accept("");
        io.execute(()->{
            String message="连接途牛失败，请检查网络后重试，或在连接设置中使用自己的途牛开放平台 Key。";
            ServerSocket local=null;
            try{
                int port=prefs.getInt(persistent?"port.all":"port",0);
                try{local=bind(port);}catch(IOException e){local=bind(0);}
                if(closed||generation.get()!=current)return;
                listener=local;
                port=local.getLocalPort();
                String callback="http://127.0.0.1:"+port+"/oauth/callback";
                String client=register(callback,port,persistent);
                String state=random(),verifier=random();
                String challenge=Base64.getUrlEncoder().withoutPadding().encodeToString(
                        MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
                Uri.Builder destination=Uri.parse(ROOT+"auth").buildUpon()
                        .appendQueryParameter("response_type","code").appendQueryParameter("client_id",client)
                        .appendQueryParameter("redirect_uri",callback).appendQueryParameter("scope",persistent?LONG_SCOPE:SCOPE)
                        .appendQueryParameter("state",state).appendQueryParameter("code_challenge",challenge)
                        .appendQueryParameter("code_challenge_method","S256");
                for(String resource:PhoneReturn.resources(service,multi))destination.appendQueryParameter("resource",resource);
                if(persistent)destination.appendQueryParameter("prompt","consent");
                Uri link=destination.build();
                activity.runOnUiThread(()->{
                    if(closed||current!=generation.get())return;
                    if(!activity.hasWindowFocus()||activity.isFinishing()){cancel();return;}
                    try{activity.startActivity(new Intent(Intent.ACTION_VIEW,link).addCategory(Intent.CATEGORY_BROWSABLE));}
                    catch(RuntimeException e){finish(current,"无法打开浏览器，请安装支持 HTTPS 的浏览器或用途牛 Key 连接。");stopListening();}
                });
                long end=android.os.SystemClock.elapsedRealtime()+240000;
                while(current==generation.get()&&!closed&&android.os.SystemClock.elapsedRealtime()<end){
                    try(Socket socket=local.accept()){
                        if(!socket.getInetAddress().isLoopbackAddress())continue;
                        socket.setSoTimeout(2000);
                        String code=PhoneReturn.accept(new java.io.BufferedInputStream(socket.getInputStream()),port,state);
                        if(code==null)continue;
                        if(code.isEmpty()){
                            message=multi?"未完成全品类授权，可选择单项连接或使用公开商品页。":"途牛未授权，可以稍后再试。";reply(socket,false);break;
                        }
                        // The all-in-one and the package-only paths can be renewed.
                        // Neither requests a profile, passenger or order scope.
                        try{
                            JSONObject grant=post("token",PhoneReturn.exchange(service,code,client,verifier,callback));
                            boolean keep=storeAccess(current,grant,service,client,multi,false);
                            reply(socket,true);
                            authorizing=false;
                            if(multi)message=prepare(current);
                            else message=COMBO.equals(service)?"已连接途牛组合查价。"+(keep?"下次查价可续期。":"授权到期后需重连。"):"已连接途牛，可以查询报价。";
                        }catch(Exception badGrant){
                            prefs.edit().remove(persistent?"client_id.all":"client_id").apply();
                            message="授权没有生效，请重新连接或改用途牛开放平台 Key。";reply(socket,false);
                        }
                        break;
                    }catch(IOException disconnected){if(local.isClosed())break;}
                }
                if(android.os.SystemClock.elapsedRealtime()>=end)message="授权等待超时，请重新连接。";
            }catch(Exception ignored){}
            finally{
                if(listener==local)listener=null;
                if(local!=null)try{local.close();}catch(Exception ignored){}
                finish(current,message);
            }
        });
    }
    private static void reply(Socket s,boolean ok){
        String text=ok?"已连接途牛":"未完成授权";
        byte[] out=("<!doctype html><html lang=zh-CN><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>行笺</title>"
                +"<body style='margin:12%;color:#191919;background:#fafafa;font-family:sans-serif'><h2>"+text+"</h2><p>请返回行笺，关闭此页面即可。</p></body></html>").getBytes(StandardCharsets.UTF_8);
        try{
            java.io.OutputStream os=s.getOutputStream();
            os.write(("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: "+out.length
                    +"\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Security-Policy: default-src 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'\r\nReferrer-Policy: no-referrer\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            os.write(out);os.flush();
        }catch(Exception ignored){}
    }
    void manual(){
        if(closed||busy||"on".equals(state()))return;
        EditText edit=new EditText(activity);edit.setMaxLines(1);
        edit.setHint("途牛开放平台 API Key");edit.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
        edit.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);edit.setSaveEnabled(false);
        NativeGlass.field(edit);
        edit.setFilterTouchesWhenObscured(true);
        edit.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI |
                android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING |
                android.view.inputmethod.EditorInfo.IME_ACTION_DONE);
        android.widget.FrameLayout box=new android.widget.FrameLayout(activity);
        int side=Math.round(20*activity.getResources().getDisplayMetrics().density);
        box.setPadding(side,0,side,side/2);box.addView(edit,-1,-2);
        AlertDialog d=new AlertDialog.Builder(activity).setTitle("使用自己的途牛 Key")
                .setMessage("仅用于查询报价，在本机加密保存。请勿输入小米或高德的密钥。")
                .setView(box).setNegativeButton("取消",null).setPositiveButton("保存",null).create();
        d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        d.setOnDismissListener(x->edit.setText(""));
        d.setOnShowListener(x->d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            String value=edit.getText().toString().trim();
            if(!value.matches("[!-~]{12,512}")){edit.setError("请检查 Key 格式");return;}
            d.dismiss();
            int current=generation.incrementAndGet();busy=true;
            io.execute(()->{
                try{save(current,value,Long.MAX_VALUE,MANUAL,"");finish(current,"已在本机保存，首次查询时验证。");}
                catch(Exception e){finish(current,"保存失败，请检查设备密钥库。");}
            });
        }));
        d.show();
        NativeGlass.dialog(d);
    }
    // Do not send any credentials to a guessed revocation endpoint. Only use
    // the pinned HTTPS endpoint if explicitly advertised by this issuer.
    private boolean canRevoke(){
        Request meta=new Request.Builder().url("https://openapi.tuniu.cn/.well-known/oauth-authorization-server")
                .header("Accept","application/json").build();
        try(Response response=McpWire.HTTP.newCall(meta).execute()){
            if(!response.isSuccessful()||response.body()==null)return false;
            JSONObject info=new JSONObject(McpWire.bounded(response.body().byteStream(),65536));
            return "https://openapi.tuniu.cn".equals(info.optString("issuer"))
                    &&(ROOT+"revoke").equals(info.optString("revocation_endpoint"));
        }catch(Exception ignored){return false;}
    }
    synchronized void forget(){
        if(closed||busy)return;
        int current=generation.incrementAndGet();stopListening();busy=true;
        clearSessions.run();
        io.execute(()->{
            List<JSONObject> old=new ArrayList<>();
            boolean remote=true;
            for(String k:new String[]{RENEW,COMBO_REFRESH}){
                if(prefs.contains(k+".box"))try{old.add(read(k));}
                catch(Exception ignored){remote=false;}
            }
            for(String service:SERVICES){
                if(prefs.contains(service+".box"))try{old.add(read(service));}
                catch(Exception ignored){remote=false;}
            }
            boolean cleared=prefs.edit().clear().commit();
            try{
                KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
                if(ks.containsAlias(ALIAS))ks.deleteEntry(ALIAS);
            }catch(Exception ignored){cleared=false;}
            if(!cleared)finish(current,"本机清除未完全成功，请在途牛控制台撤销授权。");
            else if(old.isEmpty()||!canRevoke())finish(current,"已清除本机凭据。如需撤销授权或 Key，请前往途牛控制台。");
            else{
                for(JSONObject token:old)try{
                    post("revoke",new FormBody.Builder().add("token",token.getString("token")).add("client_id",token.getString("client")).build());
                }catch(Exception ignored){remote=false;}
                finish(current,remote?"已请求撤销授权并清除本机凭据。":"已清除本机凭据。请前往途牛控制台核对授权。");
            }
        });
    }
}
