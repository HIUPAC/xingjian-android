package cn.xingjian.local;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class AlertReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i){
        if(i==null || i.getAction()==null)return;
        switch (i.getAction()) {
            case TripAlerts.PULSE, Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED,
                    Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED,
                    "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED" -> { }
            default -> {return;}
        }
        Context app=c.getApplicationContext();
        PendingResult pending=goAsync();
        TripAlerts.SERIAL.execute(()->{
            try{TripAlerts.channels(app);TripAlerts.reconcile(app);}
            finally{pending.finish();}
        });
    }
}
