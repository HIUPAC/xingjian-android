package cn.xingjian.local;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.PersistableBundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/** Local reference shown over a Custom Tab. Read-only and intentionally has
 * no endpoint, WebView, URL extras, account permissions or booking actions. */
public final class SelectionActivity extends Activity {
    private int dp(int n){return Math.round(getResources().getDisplayMetrics().density*n);}
    private void line(LinearLayout root,String value,int size,boolean bold){
        TextView v=new TextView(this);
        v.setText(value);v.setTextColor(Color.BLACK);v.setTextSize(size);v.setPadding(0,0,0,dp(12));
        v.setLineSpacing(dp(3),1);v.setTextIsSelectable(true);
        if(bold)v.setTypeface(Typeface.DEFAULT_BOLD);
        root.addView(v,-1,-2);
    }
    private Button action(String text,boolean primary,android.view.View.OnClickListener click){
        Button button=new Button(this);
        button.setText(text);
        NativeGlass.button(button,primary);
        NativeGlass.glyph(button,text);
        button.setOnClickListener(click);
        return button;
    }
    private boolean current(){
        return WebFares.current(getIntent().getLongExtra("issued",-1),System.currentTimeMillis());
    }
    @Override protected void onCreate(Bundle saved){
        super.onCreate(saved);
        String title=getIntent().getStringExtra("title"),conditions=getIntent().getStringExtra("when");
        if(title==null||conditions==null||!current()){
            Toast.makeText(this,"报价已经过期，请回行笺刷新。",Toast.LENGTH_SHORT).show();finish();return;
        }
        setFinishOnTouchOutside(true);
        LinearLayout panel=new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);panel.setGravity(Gravity.CENTER_HORIZONTAL);
        panel.setPadding(dp(22),dp(23),dp(22),dp(18));
        line(panel,"行笺 · 所选条件",14,false);
        line(panel,title,19,true);
        line(panel,conditions,16,false);
        line(panel,"仅供与平台核对。请确认实际选项、退改和最终价格；行笺不会提交订单。",14,false);
        Button back=action("回到预订页",true,v->finish());
        panel.addView(back,-1,dp(48));
        Button copy=action("复制所选条件",false,v->{
            if(!current()){finish();return;}
            ClipboardManager manager=getSystemService(ClipboardManager.class);
            if(manager==null)return;
            ClipData data=ClipData.newPlainText("所选条件",title+"\n"+conditions);
            PersistableBundle flags=new PersistableBundle();
            flags.putBoolean("android.content.extra.IS_SENSITIVE",true);
            data.getDescription().setExtras(flags);
            manager.setPrimaryClip(data);
            if(Build.VERSION.SDK_INT<33)Toast.makeText(this,"已复制所选条件",Toast.LENGTH_SHORT).show();
        });
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,dp(48));
        lp.topMargin=dp(10);panel.addView(copy,lp);
        ScrollView screen=new ScrollView(this);screen.addView(panel);
        setContentView(screen);
    }
}
