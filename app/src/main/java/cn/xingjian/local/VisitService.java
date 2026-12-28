package cn.xingjian.local;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.*;
import android.os.*;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.time.LocalDate;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Explicitly user-started, visible session. Never started by a boot receiver, alarm,
 * trip change or map permission. Nothing here calls the network or opens journeys.json.
 * Only completed city+date receipts survive the service. The page commits them through
 * the journal's normal optimistic writer before acknowledging their random IDs.
 */
public final class VisitService extends Service implements LocationListener {
    static final String CHANNEL="local_visits_1", OPEN="cn.xingjian.local.VISIT_STATUS";
    private static final String START="start", STOP="stop";
    private static final int NOTICE=1683;
    private static final Object LOCK=new Object();
    private static volatile Runnable listener;
    private static volatile boolean running;
    private static volatile String message="尚未开启",excluded="";
    private static volatile long ends;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private final VisitEvidence evidence=new VisitEvidence();
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private VisitAtlas atlas;
    private LocationManager manager;
    private NotificationManager notices;
    private long startedAt,deadline;
    private boolean closing;
    private String lastCity="",lastDay="";

    static boolean permission(Context context){
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED;
    }
    static boolean systemOn(Context context){
        LocationManager m=context.getSystemService(LocationManager.class);
        if(m==null)return false;
        try{return Build.VERSION.SDK_INT>=28?m.isLocationEnabled():
                m.isProviderEnabled("gps")||m.isProviderEnabled("network");}
        catch(RuntimeException blocked){return false;}
    }
    static boolean visible(Context context){
        NotificationManager n=context.getSystemService(NotificationManager.class);
        if(n==null||!n.areNotificationsEnabled())return false;
        NotificationChannel ch=n.getNotificationChannel(CHANNEL);
        return ch==null||ch.getImportance()!=NotificationManager.IMPORTANCE_NONE;
    }
    static void listen(Runnable target){listener=target;}
    static void detach(Runnable target){if(listener==target)listener=null;}
    private static void changed(){
        Runnable fn=listener;
        if(fn!=null)fn.run();
    }
    static Intent intent(Context c,int hours,String omit){
        return new Intent(c,VisitService.class).setAction(START).putExtra("hours",hours).putExtra("omit",omit);
    }
    static boolean active(){return running;}
    static void stop(Context c){
        c.stopService(new Intent(c,VisitService.class));
    }
    private static SharedPreferences prefs(Context c){
        return c.getSharedPreferences("local_visit_receipts",Context.MODE_PRIVATE);
    }
    private static JSONArray receipts(Context c)throws Exception{
        return new JSONArray(prefs(c).getString("pending","[]"));
    }
    static String snapshot(Context c){
        synchronized(LOCK){
            try{
                return new JSONObject().put("on",running).put("status",message).put("ends",ends)
                    .put("exclude",excluded).put("pending",receipts(c)).put("precise",permission(c))
                    .put("location",systemOn(c)).put("notify",visible(c)).toString();
            }catch(Exception e){return "{\"on\":false,\"status\":\"暂时无法读取自动记录\"}";}
        }
    }
    // Acknowledgement is idempotent. Never drop a receipt that arrived after this snapshot.
    static boolean ack(Context c,String data){
        if(data==null||data.length()>8192)return false;
        synchronized(LOCK){
            try{
                java.util.HashSet<String> done=new java.util.HashSet<>();
                JSONArray list=new JSONArray(data);
                for(int i=0;i<list.length();i++)done.add(list.getString(i));
                JSONArray current=receipts(c),keep=new JSONArray();
                for(int i=0;i<current.length();i++){
                    JSONObject item=current.getJSONObject(i);
                    if(!done.contains(item.getString("id")))keep.put(item);
                }
                return prefs(c).edit().putString("pending",keep.toString()).commit();
            }catch(Exception malformed){return false;}
        }
    }
    private boolean record(String city,String date){
        synchronized(LOCK){
            try{
                SharedPreferences p=prefs(this);
                JSONArray pending=receipts(this);
                // A deleted automatic stamp must not immediately reappear in the same place.
                if(city.equals(lastCity)&&date.equals(lastDay))return true;
                for(int i=0;i<pending.length();i++)if(city.equals(pending.getJSONObject(i).optString("city")))return true;
                if(pending.length()>=128)return false;
                pending.put(new JSONObject().put("city",city).put("date",date)
                        .put("id","auto_"+UUID.randomUUID().toString().replace("-","")));
                if(!p.edit().putString("pending",pending.toString()).commit())return false;
                lastCity=city;lastDay=date;return true;
            }catch(Exception e){return false;}
        }
    }

    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent in,int flags,int startId){
        if(in==null||!START.equals(in.getAction())){
            finishSession("已停止自动记录");return START_NOT_STICKY;
        }
        if(running||closing)return START_NOT_STICKY;
        int hours=in.getIntExtra("hours",-1);
        if((hours!=24&&hours!=168&&hours!=0)||!systemOn(this)||!permission(this)||!visible(this)){
            finishSession("请检查精确位置、定位开关和通知权限");return START_NOT_STICKY;
        }
        String omit=in.getStringExtra("omit");
        excluded=omit==null||omit.length()>32?"":omit;
        startedAt=SystemClock.elapsedRealtime();
        deadline=hours==0?0:startedAt+hours*3600000L;
        ends=hours==0?0:System.currentTimeMillis()+hours*3600000L;
        try{
            notices=getSystemService(NotificationManager.class);
            manager=getSystemService(LocationManager.class);
            NotificationChannel channel=new NotificationChannel(CHANNEL,"自动记录旅行足迹",NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("记录开启时持续显示，可直接停止");
            channel.setShowBadge(false);
            notices.createNotificationChannel(channel);
            message="正在准备离线城市索引";
            if(Build.VERSION.SDK_INT>=29)startForeground(NOTICE,notice(),ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTICE,notice());
            running=true;
            changed();
            handler.postDelayed(check,60000);
            worker.execute(()->{
                try(InputStream cities=getAssets().open("visit.idx");
                    InputStream ports=getAssets().open("transfer.idx");
                    InputStream rail=getAssets().open("rail.csv")){
                    VisitAtlas loaded=new VisitAtlas(cities,ports,rail);
                    handler.post(()->{if(!closing){atlas=loaded;subscribe();}});
                }catch(Exception|OutOfMemoryError problem){
                    handler.post(()->finishSession("离线城市索引加载失败，请重新打开记录"));
                }
            });
        }catch(RuntimeException e){finishSession("无法启动定位，请返回行笺检查权限");}
        return START_NOT_STICKY;
    }
    private Notification notice(){
        PendingIntent open=PendingIntent.getActivity(this,NOTICE,new Intent(this,MainActivity.class)
                .setAction(OPEN).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop=PendingIntent.getService(this,NOTICE,new Intent(this,VisitService.class)
                .setAction(STOP),PendingIntent.FLAG_IMMUTABLE);
        // Never put a city, trajectory or coordinates on the lock screen.
        return new Notification.Builder(this,CHANNEL).setSmallIcon(R.drawable.sun_notice)
            .setContentTitle("行笺 · 正在自动记录足迹").setContentText(message)
            .setContentIntent(open).setOnlyAlertOnce(true).setOngoing(true).setShowWhen(false)
            .setCategory(Notification.CATEGORY_SERVICE).setVisibility(Notification.VISIBILITY_PRIVATE)
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_pause,"停止记录",stop).build())
            .build();
    }
    private void update(String status){
        if(closing||status.equals(message))return;
        message=status;
        try{notices.notify(NOTICE,notice());}catch(RuntimeException ignored){}
        changed();
    }
    private final Runnable check=new Runnable(){
        @Override public void run(){
            if(!usable())return;
            evidence.expire(SystemClock.elapsedRealtime());
            update(evidence.status());handler.postDelayed(this,60000);
        }
    };
    private boolean usable(){
        if(closing)return false;
        if(deadline!=0&&SystemClock.elapsedRealtime()>=deadline)finishSession("本次自动记录已结束");
        else if(!permission(this)||!visible(this)||!systemOn(this))finishSession("定位或通知已关闭，自动记录已停止");
        return !closing;
    }
    @SuppressLint("MissingPermission") // usable() checks ACCESS_FINE_LOCATION each time
    private void subscribe(){
        if(!usable())return;
        boolean ok=false;
        for(String p:new String[]{"fused",LocationManager.GPS_PROVIDER,LocationManager.NETWORK_PROVIDER}){
            if("fused".equals(p)&&Build.VERSION.SDK_INT<31)continue;
            try{
                if(manager.isProviderEnabled(p)){
                    manager.requestLocationUpdates(p,180000L,0f,this,Looper.getMainLooper());
                    ok=true;
                }
            }catch(RuntimeException unsupported){/* Fused provider is optional on AOSP. */}
        }
        if(!ok)finishSession("没有可用的定位来源");
        else update(evidence.status());
    }
    @Override @SuppressWarnings("deprecation")
    public void onLocationChanged(Location fix){
        if(fix==null||atlas==null||!usable())return;
        if(Build.VERSION.SDK_INT>=31?fix.isMock():fix.isFromMockProvider())return;
        long t=fix.getElapsedRealtimeNanos()/1000000L,now=SystemClock.elapsedRealtime();
        if(!fix.hasAccuracy()||t<startedAt||t>now+1000||now-t>60000)return;
        double x=fix.getLongitude(),y=fix.getLatitude(),acc=fix.getAccuracy();
        int code=atlas.match(x,y,acc);
        if(code>=0&&!excluded.isEmpty()&&atlas.name(code).equalsIgnoreCase(excluded)){
            evidence.reset("在已排除城市，不计入到访");update(evidence.status());return;
        }
        if(evidence.offer(code,x,y,acc,fix.hasSpeed()?fix.getSpeed():0,t,now,LocalDate.now().toString())){
            if(!record(atlas.name(code),evidence.date())){
                finishSession("暂存空间不足，请打开邮册后重试");return;
            }
            changed();
        }
        update(evidence.status());
    }
    @Override public void onProviderEnabled(String p){}
    @Override public void onProviderDisabled(String p){usable();}
    @Override public void onStatusChanged(String p,int status,Bundle b){}
    private void finishSession(String status){
        if(closing)return;
        closing=true;
        message=status;
        shut();
        stopSelf();
    }
    private void shut(){
        running=false;ends=0;excluded="";
        handler.removeCallbacksAndMessages(null);
        if(manager!=null)try{manager.removeUpdates(this);}catch(RuntimeException ignored){}
        worker.shutdownNow();atlas=null;evidence.reset("");
        stopForeground(STOP_FOREGROUND_REMOVE);
        changed();
    }
    @Override public void onDestroy(){
        if(!closing){closing=true;message="已停止自动记录";shut();}
        super.onDestroy();
    }
}
