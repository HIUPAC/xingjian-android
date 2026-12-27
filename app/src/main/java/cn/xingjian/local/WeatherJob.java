package cn.xingjian.local;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/** Network-only background task. No GPS, AI, screenshots, contacts or booking details. */
public final class WeatherJob extends JobService {
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private final Map<Integer,Task> live=new HashMap<>();

    private final class Task implements Runnable {
        final JobParameters params;
        volatile boolean cancelled;
        Future<?> future;
        Task(JobParameters params){this.params=params;}
        boolean stopped(){return cancelled||Thread.currentThread().isInterrupted();}
        @Override public void run(){
            Context app=getApplicationContext();
            try{
                AlertPlan.Options opt=TripAlerts.options(app);
                if(!opt.weather||!TripAlerts.channel(app,TripAlerts.SKY))return;
                AlertPlan plan=TripAlerts.plan(app,opt);
                if(!plan.hasFuture){TripAlerts.refresh(app);return;}
                if(plan.cities.isEmpty()){TripAlerts.status(app,"尚未进入预报日期范围");return;}
                SecureMiMo vault=new SecureMiMo(app,true);
                if(!vault.configured()){TripAlerts.status(app,"未配置高德，暂时无法检查天气");return;}
                JSONObject stamps=TripAlerts.object(TripAlerts.prefs(app).getString("attempts","{}"));
                List<String> names=new ArrayList<>(plan.cities.keySet());
                names.sort(Comparator.comparingLong(n->stamps.optLong(n)));
                int good=0,bad=0;
                for(String city:names){
                    if(stopped()||good+bad>=4)break;
                    if(!TripAlerts.claim(app,city,System.currentTimeMillis(),params.getJobId()==TripAlerts.FIRST))continue;
                    try{
                        JSONObject req=new JSONObject().put("city",city).put("op","weather");
                        JSONObject last=TripAlerts.object(TripAlerts.forecast(app,city));
                        if(last.optString("adcode").matches("[1-9][0-9]{5}"))req.put("adcode",last.getString("adcode"));
                        if(stopped())return;
                        JSONObject data=AmapClient.call(vault.mapKey(),req);
                        if(stopped())return;
                        TripAlerts.weather(app,city,data);good++;
                    }catch(Exception failure){bad++;}
                }
                if(!stopped()&&good+bad>0)TripAlerts.status(app,"高德预报已检查 "+good+" 个城市"+
                        (bad==0?"":"，"+bad+" 个未成功，请核对城市、网络与高德额度"));
            }catch(Exception ignored){if(!stopped())TripAlerts.status(app,"天气检查未完成，请稍后再试");}
            finally{
                main.post(()->{
                    if(live.get(params.getJobId())==this){
                        live.remove(params.getJobId());
                        jobFinished(params,false);
                    }
                });
            }
        }
    }
    @Override public boolean onStartJob(JobParameters params){
        Task t=new Task(params);live.put(params.getJobId(),t);
        t.future=io.submit(t);return true;
    }
    @Override public boolean onStopJob(JobParameters params){
        Task t=live.remove(params.getJobId());
        if(t!=null){t.cancelled=true;t.future.cancel(true);}
        return false;
    }
    @Override public void onDestroy(){
        for(Task t:live.values())t.cancelled=true;
        live.clear();io.shutdownNow();super.onDestroy();
    }
}
