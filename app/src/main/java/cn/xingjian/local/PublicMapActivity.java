package cn.xingjian.local;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

/** Separate viewer for the public AMap mobile site. No app bridge or return of browsing data. */
public final class PublicMapActivity extends Activity {
    private WebView browser;
    private String home;
    private int px(int dp) { return Math.round(getResources().getDisplayMetrics().density * dp); }
    private Button action(String text) {
        Button b = new Button(this);
        b.setText(text);
        NativeGlass.button(b,"外部打开".equals(text));
        NativeGlass.glyph(b,text);
        return b;
    }
    private void external() {
        try {startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(home)));}
        catch (RuntimeException e) {Toast.makeText(this,"找不到可打开地图的应用。",Toast.LENGTH_SHORT).show();}
    }
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        String keyword = getIntent().getStringExtra("keyword");
        home = keyword==null || keyword.isEmpty() ? "https://m.amap.com/" :
                Uri.parse("https://uri.amap.com/search").buildUpon().appendQueryParameter("keyword",keyword)
                    .appendQueryParameter("src","xingjian").appendQueryParameter("callnative","0").build().toString();
        LinearLayout root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(248,248,248));
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v,insets)->{
                android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.ime()|WindowInsets.Type.displayCutout());
                v.setPadding(i.left,i.top,i.right,i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        LinearLayout head=new LinearLayout(this);
        Button close=action("关闭"),go=action("外部打开");
        close.setOnClickListener(v->finish());
        go.setOnClickListener(v->external());
        TextView title=new TextView(this);
        title.setText(R.string.map_title);
        title.setTextSize(16);
        title.setGravity(Gravity.CENTER);
        title.setTextColor(Color.rgb(22,22,22));
        title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        head.setPadding(px(12),px(8),px(12),px(8));
        head.addView(close,px(64),-1);
        head.addView(title,new LinearLayout.LayoutParams(0,-1,1));
        head.addView(go,px(90),-1);
        root.addView(head,-1,px(60));
        ProgressBar progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);root.addView(progress,-1,px(2));
        Button retry=action("网页加载失败，点此重试");
        retry.setVisibility(Button.GONE);root.addView(retry,-1,px(52));
        browser=new WebView(this);
        WebSettings s=browser.getSettings();
        // Isolated AMap viewer: no native bridge; page navigation is restricted to HTTPS AMap.
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowContentAccess(false);
        s.setAllowFileAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setGeolocationEnabled(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(browser,false);
        browser.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest req){
                Uri u=req.getUrl();
                String host=u.getHost();
                return !"https".equals(u.getScheme())||host==null||!("amap.com".equals(host)||host.endsWith(".amap.com"));
            }
            @Override public void onPageFinished(WebView view,String url){progress.setVisibility(ProgressBar.INVISIBLE);}
            @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError error){
                if(request.isForMainFrame())retry.setVisibility(Button.VISIBLE);
            }
        });
        retry.setOnClickListener(v->{retry.setVisibility(Button.GONE);browser.loadUrl(home);});
        root.addView(browser,new LinearLayout.LayoutParams(-1,0,1));
        setContentView(root);
        // Probe a blank, local page only. The provider may never paint if WebGL is disabled.
        browser.evaluateJavascript("!!document.createElement('canvas').getContext('webgl')", available -> {
            if (isDestroyed() || isFinishing()) return;
            if ("true".equals(available)) {
                browser.loadUrl(home);
            } else {
                progress.setVisibility(ProgressBar.INVISIBLE);
                browser.setVisibility(WebView.GONE);
                TextView reason = new TextView(this);
                reason.setText("此设备的 WebView 无法使用 WebGL，可能无法绘制高德网页地图。\n\n可以选择外部打开，或返回应用配置高德 Web 服务 Key。内置地图不需要 WebGL。");
                reason.setTextSize(16);
                reason.setPadding(px(28),px(70),px(28),px(24));
                root.addView(reason);
                retry.setText("打开高德客户端或浏览器");
                retry.setVisibility(Button.VISIBLE);
                retry.setOnClickListener(v -> external());
            }
        });
    }
    @Override public void onBackPressed(){if(browser.canGoBack())browser.goBack();else finish();}
    @Override protected void onDestroy(){
        ((LinearLayout)browser.getParent()).removeView(browser);
        browser.destroy();
        super.onDestroy();
    }
}
