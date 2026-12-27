
package cn.xingjian.local;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import org.json.JSONObject;
import java.util.concurrent.Executor;
import java.util.function.BiConsumer;

/**
 * One explicitly started foreground walk or single fix. Nothing is stored by the app,
 * not even a last-known position. Never use an IP city as a location substitute.
 */
final class WayLocation {
    static final int PERMISSION=17;
    private final Activity activity;
    private final LocationManager manager;
    private final Executor network;
    private final SecureMiMo amap;
    private final BiConsumer<String,String> notify;
    private final Handler main=new Handler(Looper.getMainLooper());
    private int id,fixes;
    private volatile int generation;
    private boolean alive,permissionPending,route,waiting,busy,areaOnly;
    private long last;
    private Location lastSent;
    private LocationListener listener;

    WayLocation(Activity a, SecureMiMo client, Executor worker,BiConsumer<String,String> send){
        activity=a;amap=client;network=worker;notify=send;
        manager=a.getSystemService(LocationManager.class);
    }
    private boolean allowed(String permission){
        return activity.checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;
    }
    private boolean precise(){return allowed(Manifest.permission.ACCESS_FINE_LOCATION);}
    private boolean coarse(){return allowed(Manifest.permission.ACCESS_COARSE_LOCATION);}
    void locateArea(int request){
        if(request<=0)return;
        if(id!=0||permissionPending){
            try{notify.accept("areaLocation",McpWire.obj("id",request,"reason","请先结束正在进行的定位。").toString());}
            catch(Exception ignored){}
            return;
        }
        start(request,false,true);
    }
    void stopArea(int request){
        if(areaOnly&&request==id)stop();
    }
    void start(int request,boolean follow){start(request,follow,false);}
    private void start(int request,boolean follow,boolean district){
        if(request<=0||permissionPending)return;
        stop();
        id=request;route=follow;areaOnly=district;
        if(!amap.configured()){fail("请先在「我的」中配置高德地图。");return;}
        if(!precise()&&(follow||!coarse())){
            permissionPending=true;
            try{
                activity.requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION},PERMISSION);
            }catch(RuntimeException e){fail("无法请求位置权限，请在系统设置中检查。");}
            return;
        }
        waiting=true;
        resume();
    }
    void granted(){
        if(!permissionPending||id==0)return;
        permissionPending=false;
        if(!precise()&&route){fail("步行引导需要精确位置。可在系统设置开启，或使用高德地图导航。");return;}
        if(!precise()&&!coarse()){fail("未允许定位。仍可手动搜索地点和规划路线。");return;}
        waiting=true;
        resume();
    }
    void resume(){
        if(!alive||!activity.hasWindowFocus()||!waiting||id==0)return;
        waiting=false;
        subscribe();
    }
    void visibility(boolean show){
        alive=show;
        if(show){resume();return;}
        // The permission activity itself can pause the host before a fix starts.
        if(!permissionPending&&id>0)pause("已暂停定位，回到页面后可重新开始。");
    }

    @SuppressLint("MissingPermission") // guarded for each provider by precise()/coarse()
    private void subscribe(){
        if(manager==null||(!precise()&&!coarse())){fail("未获得可用的位置权限。");return;}
        final int token=generation;
        listener=new LocationListener(){
            @Override public void onLocationChanged(Location location){if(token==generation) accept(location);}
            @Override public void onProviderEnabled(String provider){}
            @Override public void onProviderDisabled(String provider){}
            @Override public void onStatusChanged(String provider,int status,Bundle extras){}
        };
        boolean any=false;
        for(String p:new String[]{LocationManager.GPS_PROVIDER,LocationManager.NETWORK_PROVIDER,"fused"}){
            if(LocationManager.GPS_PROVIDER.equals(p)&&!precise())continue;
            if("fused".equals(p)&&Build.VERSION.SDK_INT<31)continue;
            try{
                if(!manager.isProviderEnabled(p))continue;
                manager.requestLocationUpdates(p,4000,0f,listener,Looper.getMainLooper());
                any=true;
            }catch(RuntimeException unavailable){/* Some devices have no network provider. */}
        }
        if(!any){fail("没有可用的定位服务，请开启手机定位后重试。");return;}
        main.postDelayed(firstTimeout,45000);
        main.postDelayed(sessionTimeout,15*60_000L);
    }
    private final Runnable firstTimeout=()->fail("暂时没有足够准确的新位置。请到开阔处再试，或用高德地图导航。");
    private final Runnable sessionTimeout=()->pause("本次引导已满 15 分钟，为节约地图额度已暂停。");
    @SuppressWarnings("deprecation")
    private void accept(Location loc){
        if(!alive||busy||id==0||loc==null||!activity.hasWindowFocus())return;
        if(Build.VERSION.SDK_INT>=31?loc.isMock():loc.isFromMockProvider())return;
        long now=SystemClock.elapsedRealtime(),age=now-loc.getElapsedRealtimeNanos()/1_000_000L;
        if(age< -1000||age>20000||!loc.hasAccuracy()||!Float.isFinite(loc.getAccuracy())||
                loc.getAccuracy()<=0||loc.getAccuracy()>(route?55:5000))return;
        if(!precise()&&(route||!coarse())){fail("位置权限已变更，请重新开始。");return;}
        if(lastSent!=null&&(now-last<12000||lastSent.distanceTo(loc)<12&&now-last<60000))return;
        if(fixes>=45){pause("本次定位已达更新上限，需要时请继续。");return;}
        lastSent=new Location(loc);last=now;busy=true;
        main.removeCallbacks(firstTimeout);
        if(!route)unsubscribe();
        final int token=generation,job=id;
        final boolean initial=fixes++==0,exact=precise(),district=areaOnly;
        final Location copy=lastSent;
        network.execute(()->{
            if(token!=generation)return;
            try{
                String key=amap.mapKey();
                if(token!=generation)return;
                JSONObject point=AmapPosition.convert(key,copy.getLongitude(),copy.getLatitude());
                point.put("id",job).put("accuracy",Math.round(copy.getAccuracy())).put("precise",exact)
                        .put("at",copy.getTime());
                if(initial&&token==generation){
                    JSONObject area=null;
                    try{area=AmapPosition.reverse(key,point);}
                    catch(Exception e){
                        // Fall back below only while this lookup still owns the fix.
                    }
                    if(token==generation&&(area==null||district&&area.optString("district").isEmpty())){
                        try{
                            JSONObject alternative=AmapPosition.webAddress(key,point);
                            if(area==null||!alternative.optString("district").isEmpty()||!alternative.optString("adcode").isEmpty())area=alternative;
                        }catch(Exception ignored){}
                    }
                    if(area!=null)point.put("area",area);
                }
                final String payload=district
                        ? AmapClient.districtResult(point.optJSONObject("area"),job,Math.round(copy.getAccuracy()),exact).toString()
                        : point.toString();
                main.post(()->{
                    if(token!=generation||!alive)return;
                    busy=false;
                    if(!activity.hasWindowFocus()){pause("定位已暂停。");return;}
                    if(SystemClock.elapsedRealtime()-now>60000){fail("位置结果超时，请重新定位。");return;}
                    notify.accept(district?"areaLocation":"wayLocation",payload);
                    if(!route)stop();
                });
            }catch(Exception e){
                main.post(()->{if(token==generation)fail(e instanceof AmapClient.Problem ?
                        e.getMessage():"高德坐标转换未成功，请检查网络和地图配置。");});
            }
        });
    }
    private void fail(String reason){finish("wayError",reason);}
    private void pause(String reason){finish("wayPaused",reason);}
    private void finish(String event,String reason){
        if(id>0)try{notify.accept(areaOnly?"areaLocation":event,McpWire.obj("id",id,"reason",reason).toString());}catch(Exception ignored){}
        stop();
    }
    private void unsubscribe(){
        if(listener!=null&&manager!=null)try{manager.removeUpdates(listener);}catch(RuntimeException ignored){}
        listener=null;
    }
    void stop(){
        generation++;
        main.removeCallbacks(firstTimeout);
        main.removeCallbacks(sessionTimeout);
        unsubscribe();
        lastSent=null;last=0;fixes=0;id=0;
        busy=waiting=route=permissionPending=areaOnly=false;
    }
}
