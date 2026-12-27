package cn.xingjian.local;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.util.AtomicFile;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileNotFoundException;
import java.nio.charset.StandardCharsets;
import java.time.ZoneId;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** All journal reads and alarm mutations are serialized. Long weather I/O uses a separate job. */
final class TripAlerts {
    static final String OPEN="cn.xingjian.local.SHOW_ALERT", PULSE="cn.xingjian.local.REMINDER";
    static final String CLOCK="travel.times.v1", SKY="travel.sky.v1";
    static final int WEATHER=36001, FIRST=36002;
    static final ExecutorService SERIAL=Executors.newSingleThreadExecutor();
    private static final Object STATE=new Object();
    private static final String PREF="travel.alerts.v1";
    private static final long PERIOD=4*AlertPlan.HOUR;
    private TripAlerts(){}

    static SharedPreferences prefs(Context c){return c.getApplicationContext().getSharedPreferences(PREF,0);}
    static JSONObject object(String s){
        try{return new JSONObject(s);}catch(Exception ignored){return new JSONObject();}
    }
    static JSONArray array(String s){
        try{return new JSONArray(s);}catch(Exception ignored){return new JSONArray();}
    }
    static AlertPlan.Options options(Context c){return new AlertPlan.Options(object(prefs(c).getString("options","{}")));}
    static JSONObject journal(Context c) throws Exception {
        synchronized(MainActivity.FILE_LOCK){
            File f=new File(c.getNoBackupFilesDir(),"journeys.json");
            try{
                byte[] b=new AtomicFile(f).readFully();
                if(b.length>4*1024*1024)throw new java.io.IOException();
                return new JSONObject(new String(b,StandardCharsets.UTF_8));
            }catch(FileNotFoundException e){if(!f.exists())return new JSONObject();throw e;}
        }
    }
    static AlertPlan plan(Context c,AlertPlan.Options opt) throws Exception {
        return new AlertPlan(journal(c),opt,ZoneId.systemDefault(),System.currentTimeMillis());
    }

    static void channels(Context c){
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        if(nm==null)return;
        NotificationChannel clock=new NotificationChannel(CLOCK,"出发与预约",NotificationManager.IMPORTANCE_HIGH);
        clock.setDescription("行程、交通、预约和订单时间");
        clock.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        NotificationChannel sky=new NotificationChannel(SKY,"天气变化",NotificationManager.IMPORTANCE_DEFAULT);
        sky.setDescription("行程城市的近期预报出现变化");
        sky.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        nm.createNotificationChannel(clock);nm.createNotificationChannel(sky);
    }
    static boolean allowed(Context c){
        NotificationManager nm=c.getSystemService(NotificationManager.class);
        return nm!=null&&nm.areNotificationsEnabled()&&(Build.VERSION.SDK_INT<33||
                c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED);
    }
    static boolean channel(Context c,String name){
        if(!allowed(c))return false;
        NotificationChannel ch=c.getSystemService(NotificationManager.class).getNotificationChannel(name);
        return ch!=null&&ch.getImportance()!=NotificationManager.IMPORTANCE_NONE;
    }
    static boolean exact(Context c){
        AlarmManager am=c.getSystemService(AlarmManager.class);
        return am!=null&&(Build.VERSION.SDK_INT<31||am.canScheduleExactAlarms());
    }

    static String state(Context c){
        try{
            SharedPreferences p=prefs(c);
            return options(c).json().put("allowed",allowed(c)).put("exact",exact(c))
                    .put("clockOK",channel(c,CLOCK)).put("weatherOK",channel(c,SKY))
                    .put("asked",p.getBoolean("asked",false)).put("api",Build.VERSION.SDK_INT)
                    .put("effectiveExact",p.getBoolean("effectiveExact",false))
                    .put("error",p.getString("error","")).put("status",p.getString("status",""))
                    .put("last",p.getLong("last",0)).put("history",array(p.getString("history","[]")))
                    .put("upcoming",array(p.getString("upcoming","[]"))).put("count",p.getInt("count",0))
                    .put("zone",ZoneId.systemDefault().getId()).toString();
        }catch(Exception e){return "{}";}
    }
    static String forecast(Context c,String city){
        if(city==null||city.length()>32||!options(c).weather)return "";
        JSONObject value=object(prefs(c).getString("sky","{}")).optJSONObject(city);
        if(value==null||!AlertPlan.fresh(value,System.currentTimeMillis()))return "";
        return value.toString();
    }
    static void configure(Context c,String json) throws Exception{
        AlertPlan.Options opts=new AlertPlan.Options(new JSONObject(json));
        synchronized(STATE){
            SharedPreferences.Editor e=prefs(c).edit().putString("options",opts.json().toString());
            if(!opts.weather)e.remove("sky").remove("status").remove("last").remove("attempts");
            if(!e.commit())throw new java.io.IOException();
        }
        if(!opts.active())c.getSystemService(NotificationManager.class).cancelAll();
    }
    static void clear(Context c){
        synchronized(STATE){prefs(c).edit().remove("history").apply();}
        c.getSystemService(NotificationManager.class).cancelAll();
    }
    static JSONObject resolve(Context c,Intent intent){
        if(intent==null||!OPEN.equals(intent.getAction())||intent.getData()==null)return null;
        String token=intent.getData().getLastPathSegment();
        if(token==null||token.length()!=36)return null;
        JSONArray history=array(prefs(c).getString("history","[]"));
        for(int i=0;i<history.length();i++){
            JSONObject m=history.optJSONObject(i);
            if(m!=null&&token.equals(m.optString("token")))return m;
        }
        return null;
    }
    static void refresh(Context c){
        Context app=c.getApplicationContext();
        SERIAL.execute(()->reconcile(app));
    }
    static void reconcile(Context c){
        try{
            AlertPlan.Options opt=options(c);
            AlertPlan p=opt.active()?plan(c,opt):null;
            synchronized(STATE){
                if(!options(c).json().toString().equals(opt.json().toString()))return;
                update(c,p,opt);
            }
        }catch(Exception e){
            prefs(c).edit().putString("error","提醒计划未更新。请重新打开行笺，检查本机行程与系统权限。").apply();
        }
    }
    private static void update(Context c,AlertPlan plan,AlertPlan.Options options) throws Exception {
        SharedPreferences pref=prefs(c);
        JSONObject seen=object(pref.getString("seen","{}")), kept=new JSONObject();
        long now=System.currentTimeMillis();
        for(Iterator<String> it=seen.keys();it.hasNext();){
            String k=it.next();
            if(seen.optLong(k)>now-48*AlertPlan.HOUR)kept.put(k,seen.optLong(k));
        }
        JSONArray soon=new JSONArray();
        int count=0;
        boolean can=channel(c,CLOCK);
        long next=0;
        if(plan!=null){
            for(AlertPlan.Event e:plan.events){
                if(kept.has(e.key))continue;
                if(e.at<=now){
                    if(can&&e.start>=now-10*AlertPlan.MIN){
                        JSONObject row=e.json();
                        String note=e.time+" · "+e.label+(e.start<now?"，请立即核对":"，请预留时间");
                        if(deliver(c,row,e.label+"提醒",note))kept.put(e.key,now);
                    }
                }else{
                    if(next==0)next=e.at;
                    if(count++<32)soon.put(e.json());
                }
            }
        }
        boolean precise=arm(c,can?next:0);
        boolean watch=plan!=null&&plan.hasFuture&&options.weather&&channel(c,SKY);
        boolean needsFirst=false;
        if(watch){
            JSONObject attempts=object(pref.getString("attempts","{}"));
            for(String city:plan.cities.keySet()){
                long last=attempts.optLong(city);
                if(last==0||last>now||now-last>=PERIOD){needsFirst=true;break;}
            }
        }
        String error="";
        try{jobs(c,watch,needsFirst);}catch(RuntimeException e){error="系统未允许天气后台任务，请检查应用的电池和通知设置。";}
        SharedPreferences.Editor edit=pref.edit().putString("seen",kept.toString()).putString("error",error)
                .putString("upcoming",soon.toString()).putInt("count",count).putBoolean("effectiveExact",precise);
        if(plan!=null){
            JSONArray history=array(pref.getString("history","[]")), valid=new JSONArray();
            for(int j=0;j<history.length();j++){
                JSONObject event=history.optJSONObject(j);
                if(event!=null&&plan.activeTrips.contains(event.optString("trip")))valid.put(event);
                else if(event!=null)c.getSystemService(NotificationManager.class).cancel(event.optString("token"),1);
            }
            edit.putString("history",valid.toString());
            if(options.weather){
                for(String field:new String[]{"sky","attempts"}){
                    JSONObject src=object(pref.getString(field,"{}")), dst=new JSONObject();
                    for(String city:plan.allWeatherCities)if(src.has(city))dst.put(city,src.get(city));
                    edit.putString(field,dst.toString());
                }
                if(plan.cities.isEmpty())edit.putString("status",plan.hasFuture?"临近出行前再检查天气":"暂无即将出发的行程");
            }
        }
        edit.apply();
    }

    private static PendingIntent alarm(Context c,int code){
        Intent in=new Intent(c,AlertReceiver.class).setAction(PULSE);
        return PendingIntent.getBroadcast(c,code,in,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    // A single next-event alarm covers every trip, including lead times that cross midnight.
    // The inexact fallback also survives a subsequent revocation of exact-alarm access.
    private static boolean arm(Context c,long due){
        AlarmManager am=c.getSystemService(AlarmManager.class);
        if(am==null)throw new IllegalStateException();
        PendingIntent exactPi=alarm(c,202), backup=alarm(c,203);
        if(due==0){am.cancel(exactPi);am.cancel(backup);return false;}
        if(exact(c)){
            try{
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,due,exactPi);
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,due+3*AlertPlan.MIN,backup);
                return true;
            }catch(SecurityException ignored){}
        }
        am.cancel(exactPi);
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,due,backup);
        return false;
    }

    private static void jobs(Context c,boolean run,boolean first){
        JobScheduler js=c.getSystemService(JobScheduler.class);
        if(js==null)throw new IllegalStateException();
        if(!run){
            if(js.getPendingJob(WEATHER)!=null)js.cancel(WEATHER);
            if(js.getPendingJob(FIRST)!=null)js.cancel(FIRST);
            return;
        }
        ComponentName worker=new ComponentName(c,WeatherJob.class);
        if(js.getPendingJob(WEATHER)==null){
            JobInfo recurring=new JobInfo.Builder(WEATHER,worker).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true).setPeriodic(PERIOD).build();
            if(js.schedule(recurring)!=JobScheduler.RESULT_SUCCESS)throw new IllegalStateException();
        }
        if(first&&js.getPendingJob(FIRST)==null){
            JobInfo initial=new JobInfo.Builder(FIRST,worker).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setMinimumLatency(2000).build();
            if(js.schedule(initial)!=JobScheduler.RESULT_SUCCESS)throw new IllegalStateException();
        }
    }

    static boolean deliver(Context c,JSONObject event,String title,String detail) throws Exception {
        String channelId=AlertPlan.WEATHER.equals(event.optString("type"))?SKY:CLOCK;
        if(!channel(c,channelId))return false;
        String token=UUID.randomUUID().toString();
        Intent open=new Intent(c,MainActivity.class).setAction(OPEN)
                .setData(new Uri.Builder().scheme("xingjian").authority("alert").appendPath(token).build())
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi=PendingIntent.getActivity(c,0,open,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification minimal=new Notification.Builder(c,channelId).setSmallIcon(R.drawable.lucide_bellring)
                .setContentTitle("行笺").setContentText("有一条出行提醒").build();
        Notification msg=new Notification.Builder(c,channelId).setSmallIcon(R.drawable.lucide_bellring)
                .setColor(Color.rgb(44,44,44)).setContentTitle(title).setContentText(detail)
                .setStyle(new Notification.BigTextStyle().bigText(detail))
                .setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(minimal)
                .setCategory(Notification.CATEGORY_REMINDER).setContentIntent(pi).setAutoCancel(true)
                .setTimeoutAfter(6*AlertPlan.HOUR).build();
        try{
            c.getSystemService(NotificationManager.class).notify(token,1,msg);
        }catch(SecurityException e){return false;}
        JSONArray old=array(prefs(c).getString("history","[]")), list=new JSONArray();
        list.put(event.put("token",token).put("sent",System.currentTimeMillis()).put("detail",detail));
        for(int i=0;i<old.length();i++){
            if(i<39)list.put(old.get(i));
            else c.getSystemService(NotificationManager.class).cancel(old.getJSONObject(i).optString("token"),1);
        }
        prefs(c).edit().putString("history",list.toString()).apply();
        return true;
    }

    // Throttle foreground re-schedules and overlapping first/periodic jobs per city.
    static boolean claim(Context c,String city,long now,boolean first) throws Exception {
        synchronized(STATE){
            if(!options(c).weather||!channel(c,SKY))return false;
            JSONObject attempts=object(prefs(c).getString("attempts","{}"));
            long last=attempts.optLong(city);
            if(now>=last&&now-last<(first?PERIOD:3*AlertPlan.HOUR))return false;
            attempts.put(city,now);
            prefs(c).edit().putString("attempts",attempts.toString()).apply();
            return true;
        }
    }
    static void status(Context c,String message){
        synchronized(STATE){
            if(options(c).weather)prefs(c).edit().putString("status",message).putLong("last",System.currentTimeMillis()).apply();
        }
    }
    static void weather(Context c,String city,JSONObject data) throws Exception {
        long now=System.currentTimeMillis();
        if(!AlertPlan.fresh(data,now))throw new java.io.IOException();
        AlertPlan.Options opt=options(c);
        if(!opt.weather||!channel(c,SKY))return;
        AlertPlan plan=plan(c,opt);
        if(!plan.cities.containsKey(city))return;
        synchronized(STATE){
            if(!options(c).weather||!channel(c,SKY))return;
            SharedPreferences pref=prefs(c);
            JSONObject sky=object(pref.getString("sky","{}")), old=sky.optJSONObject(city);
            if(old!=null&&AlertPlan.reportAt(old)>=AlertPlan.reportAt(data))return;
            Set<String> dates=new HashSet<>();
            for(AlertPlan.Target target:plan.cities.get(city)){
                String diff=AlertPlan.change(old,data,target.date,now);
                if(diff.isEmpty()||!dates.add(target.date))continue;
                String detail=city+" "+target.date.substring(5).replace('-','/')+" · "+diff+"，查看当天安排";
                deliver(c,new JSONObject().put("trip",target.trip).put("date",target.date)
                        .put("label","出行天气").put("type",AlertPlan.WEATHER).put("reportTime",data.optString("reportTime")),
                        old==null?"行前天气提示":"行程天气有变化",detail);
            }
            sky.put(city,data);
            pref.edit().putString("sky",sky.toString()).apply();
        }
    }
}
