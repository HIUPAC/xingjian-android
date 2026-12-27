package cn.xingjian.local;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputFilter;
import android.view.Gravity;
import android.view.GestureDetector;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebStorage;
import android.webkit.WebResourceResponse;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/** Isolated, read-only product viewer. No JS interface, account session, script
 * injection, form submission or result callback. Find-in-page is performed by
 * the platform, not by a script that reads the user's browser. */
public final class CatalogActivity extends Activity {
    private static boolean isolated;
    private WebView web;
    private String product,kind;
    private TextView status;
    private EditText variant;
    private int attempt;
    private boolean found,blocked,unique,visible,locating;
    private static final int TRIES=18;
    private LinearLayout cover;
    private TextView notice,chosen;
    private ProgressBar progress;
    private String target,searching;
    private static final int ink=Color.BLACK,caption=Color.BLACK;
    private int dp(int n){return Math.round(getResources().getDisplayMetrics().density*n);}
    private Button action(String label,boolean primary,View.OnClickListener click){
        Button b=new Button(this);
        b.setText(label);
        NativeGlass.button(b,primary);
        NativeGlass.glyph(b,label);
        b.setOnClickListener(click);return b;
    }
    private boolean current(){
        if(WebFares.current(getIntent().getLongExtra("issued",-1),System.currentTimeMillis()))return true;
        Toast.makeText(this,"预订链接已过期，请重新查价。",Toast.LENGTH_SHORT).show();
        finish();
        return false;
    }
    private void external(){
        if(!current())return;
        Uri u=Uri.parse(product);
        // The text directive is a client-only scroll hint, NOT a reservation.
        // Only reuse unedited supplier wording that uniquely matched on screen.
        if(found&&!blocked&&unique&&term().equals(target)&&target.equals(searching)
                &&getIntent().getBooleanExtra("quoted",false)&&u.getFragment()==null
                &&target.length()<=164&&target.matches("[\\p{L}\\p{N} ·()（）+【】\\-]{2,164}")
                &&!target.matches(".*[0-9]{7}.*")){
            String word=Uri.encode(target).replace("-","%2D");
            u=u.buildUpon().encodedFragment(":~:text="+word).build();
        }
        try{startActivity(new Intent(Intent.ACTION_VIEW,u).addCategory(Intent.CATEGORY_BROWSABLE));}
        catch(RuntimeException unavailable){Toast.makeText(this,"没有可打开商品的浏览器。",Toast.LENGTH_SHORT).show();}
    }
    private String term(){return variant.getText().toString().trim();}
    /** An SPA may populate room rates long after onPageFinished, or keep a
     * noncritical resource open. Retry local find only, never reload or re-quote. */
    private void find(){
        if(web==null||isFinishing()||!locating||blocked||found||term().isEmpty())return;
        if(!ProductPage.samePage(kind,product,web.getUrl())){schedule(1250);return;}
        searching=term();
        attempt++;
        web.findAllAsync(searching);
        // On some WebViews a lookup during navigation has no callback.
        schedule(2700);
    }
    private final Runnable locate=this::find;
    private final Runnable timeout=()->fail("商品页暂时没有匹配项，请在平台确认规格和库存。",false);
    private void schedule(long millis){
        if(web==null||isFinishing()||!locating||blocked||found||attempt>=TRIES)return;
        web.removeCallbacks(locate);
        web.postDelayed(locate,millis);
    }
    private void reveal(){
        if(web==null||isFinishing()||blocked)return;
        overlay.setVisibility(View.GONE);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        visible=true;
    }
    private void committed(WebView v,String url){
        if(web==null||isFinishing()||blocked||!locating||found||!ProductPage.samePage(kind,product,url))return;
        reveal();
        status.setText("正在查找所选规格 · 仅预览，预订请打开平台");
        schedule(350);
    }
    private void stopFind(){
        locating=false;
        web.removeCallbacks(timeout);web.removeCallbacks(locate);
    }
    private void fail(String reason,boolean terminal){
        if(web==null||isFinishing()||blocked||(!terminal&&found))return;
        blocked|=terminal;
        stopFind();
        found=false;searching=null;
        if(blocked)web.stopLoading();
        if(visible&&!blocked){
            status.setText(reason);
            return;
        }
        notice.setText(reason);
        progress.setVisibility(View.GONE);
        overlay.setVisibility(View.VISIBLE);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        status.setText("未确认同一规格，未自动选择其他商品");
    }
    private void waitForProduct(){
        if(web==null||blocked)return;
        stopFind();
        found=false;attempt=0;searching=null;locating=true;
        if(!visible){
            overlay.setVisibility(View.VISIBLE);
            web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            progress.setVisibility(View.VISIBLE);
            notice.setText("正在平台商品页查找名称…");
        }
        status.setText("正在定位所选规格，预订前请复核日期、人数和价格");
        web.postDelayed(timeout,38000);
        schedule(1200);
    }
    /** The in-app preview is for reading only, including on JavaScript
     * storefronts where a tap could otherwise start a purchase flow. */
    private static final class Preview extends WebView {
        private final GestureDetector gestures;
        Preview(Activity owner){
            super(owner);
            gestures=new GestureDetector(owner,new GestureDetector.SimpleOnGestureListener(){
                @Override public boolean onDown(MotionEvent e){return true;}
                @Override public boolean onScroll(MotionEvent first,MotionEvent next,float dx,float dy){
                    scrollBy(Math.round(dx),Math.round(dy));return true;
                }
                @Override public boolean onFling(MotionEvent first,MotionEvent next,float vx,float vy){
                    flingScroll(-Math.round(vx),-Math.round(vy));return true;
                }
                @Override public boolean onSingleTapUp(MotionEvent e){return performClick();}
            });
            setOnClickListener(v->Toast.makeText(owner,"此处仅供核对，预订请点右上角「平台预订」。",Toast.LENGTH_SHORT).show());
            setFocusable(false);
        }
        @Override public boolean onTouchEvent(MotionEvent event){return gestures.onTouchEvent(event);}
        @Override public boolean performClick(){return super.performClick();}
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        Intent intent=getIntent();
        product=intent.getStringExtra("product");kind=intent.getStringExtra("type");
        if(!("hotel".equals(kind)||"ticket".equals(kind))||PublicTickets.booking(product)||WebFares.parameters(kind,product)==null){finish();return;}
        if(!current())return;
        target=intent.getStringExtra("variant");
        if(Build.VERSION.SDK_INT<28||target==null||target.trim().isEmpty()){external();finish();return;}
        if(!isolated){
            try{WebView.setDataDirectorySuffix("public-products-v1");isolated=true;}
            catch(IllegalStateException error){external();finish();return;}
        }
        LinearLayout root=new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(Color.WHITE);
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v,insets)->{
                android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.ime()|WindowInsets.Type.displayCutout());
                v.setPadding(i.left,i.top,i.right,i.bottom);return WindowInsets.CONSUMED;
            });
        }
        LinearLayout top=new LinearLayout(this);
        top.setGravity(Gravity.CENTER_VERTICAL);top.setPadding(dp(12),dp(10),dp(12),dp(8));
        top.addView(action("返回",false,v->finish()),-2,dp(48));
        TextView title=new TextView(this);
        title.setText(intent.getStringExtra("title"));title.setTextColor(ink);title.setTextSize(16);
        title.setPadding(dp(10),0,dp(10),0);title.setMaxLines(2);title.setGravity(Gravity.CENTER);
        title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        top.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        top.addView(action("平台预订",true,v->external()),-2,dp(48));root.addView(top);
        TextView context=new TextView(this);
        context.setTextColor(ink);context.setTextSize(13);
        boolean dated=intent.getBooleanExtra("dated",false);
        context.setText(dated?intent.getStringExtra("when"):getString(R.string.product_dates,Uri.parse(product).getHost(),intent.getStringExtra("when")));
        context.setMaxLines(4);context.setEllipsize(android.text.TextUtils.TruncateAt.END);
        context.setTextIsSelectable(true);
        context.setPadding(dp(18),0,dp(18),dp(4));root.addView(context);
        LinearLayout find=new LinearLayout(this);
        find.setGravity(Gravity.CENTER_VERTICAL);find.setPadding(dp(14),0,dp(14),0);
        variant=new EditText(this);
        variant.setSingleLine();variant.setSaveEnabled(false);
        variant.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        NativeGlass.field(variant);
        variant.setFilters(new InputFilter[]{new InputFilter.LengthFilter(164)});
        variant.setHint("hotel".equals(kind)?"查找具体房型":"查找票种或场次");
        variant.setText(target);variant.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
        variant.setOnEditorActionListener((v,action,event)->{search();return true;});
        LinearLayout.LayoutParams searchParams=new LinearLayout.LayoutParams(0,dp(48),1);
        searchParams.setMarginEnd(dp(8));
        find.addView(variant,searchParams);
        find.addView(action("查找",false,v->search()),-2,dp(48));root.addView(find);
        status=new TextView(this);
        status.setPadding(dp(18),dp(4),dp(18),dp(9));status.setTextSize(13);status.setTextColor(caption);
        status.setText("商品页预览 · 请到平台核对日期、房量或票种后预订");root.addView(status);
        web=new Preview(this);
        WebSettings s=web.getSettings();
        s.setAllowContentAccess(false);s.setAllowFileAccess(false);s.setGeolocationEnabled(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        // A separate process and data directory; no web storage is shared
        // with the main app, OAuth browser or any existing platform session.
        s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSaveFormData(false);
        CookieManager.getInstance().setAcceptCookie(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        web.setSaveEnabled(false);
        web.setWebViewClient(new WebViewClient(){
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
                if(r.isForMainFrame()&&(!ProductPage.samePage(kind,product,r.getUrl().toString())||!"GET".equals(r.getMethod())))
                    return new WebResourceResponse("text/plain","utf-8",new java.io.ByteArrayInputStream(new byte[0]));
                return null;
            }
            @Override public void onReceivedHttpError(WebView v,WebResourceRequest req,WebResourceResponse resp){
                if(req.isForMainFrame())fail("平台暂不提供预览，请在平台核对详情。",true);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){
                if(!r.isForMainFrame())return true;
                if("GET".equals(r.getMethod())&&ProductPage.samePage(kind,product,r.getUrl().toString()))return false;
                if(!found)fail("平台要求跳转或登录后查看。请直接打开商品核对详情。",true);
                else status.setText("这里仅供查看。请点击上方「平台预订」继续。");
                return true;
            }
            @Override public void onPageCommitVisible(WebView v,String u){committed(v,u);}
            @Override public void onPageFinished(WebView v,String u){committed(v,u);}
            @Override public void onReceivedError(WebView v,WebResourceRequest req,WebResourceError error){
                if(req.isForMainFrame())fail("预览未能载入。请在平台打开该商品。",true);
            }
        });
        web.setFindListener((current,hits,done)->{
            if(!done||isFinishing()||web==null||blocked||!term().equals(searching)||term().isEmpty())return;
            web.removeCallbacks(locate);
            if(hits>0){
                found=true;unique=hits==1;
                stopFind();reveal();
                status.setText(getString(R.string.product_match,current+1,hits));
            }else if(attempt<TRIES)schedule(attempt<=4?900:2150);
            else fail("预览中未找到相同名称，请在平台核对库存和退改规则。",false);
        });
        FrameLayout body=new FrameLayout(this);
        body.addView(web,new FrameLayout.LayoutParams(-1,-1));
        cover=new LinearLayout(this);cover.setOrientation(LinearLayout.VERTICAL);
        cover.setGravity(Gravity.CENTER);cover.setBackgroundColor(Color.WHITE);
        cover.setClickable(true);cover.setPadding(dp(20),dp(8),dp(20),dp(8));
        LinearLayout card=new LinearLayout(this);card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER);
        GradientDrawable surface=new GradientDrawable();surface.setColor(Color.WHITE);
        surface.setCornerRadius(dp(27));card.setBackground(surface);
        card.setPadding(dp(20),dp(22),dp(20),dp(22));card.setElevation(dp(2));
        progress=new ProgressBar(this);card.addView(progress,dp(34),dp(34));
        chosen=new TextView(this);chosen.setGravity(Gravity.CENTER);
        chosen.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        chosen.setTextSize(19);chosen.setTextColor(ink);chosen.setMaxLines(3);
        chosen.setText(target);chosen.setPadding(0,dp(8),0,dp(10));card.addView(chosen);
        TextView when=new TextView(this);when.setGravity(Gravity.CENTER);when.setTextColor(ink);
        when.setText(intent.getStringExtra("when"));card.addView(when);
        notice=new TextView(this);notice.setTextColor(ink);notice.setTextSize(14);
        notice.setLineSpacing(dp(3),1);notice.setGravity(Gravity.CENTER);
        notice.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        notice.setPadding(0,dp(12),0,dp(8));card.addView(notice);
        TextView tip=new TextView(this);tip.setTextSize(13);tip.setGravity(Gravity.CENTER);
        tip.setTextColor(ink);
        tip.setText(dated?"上方保留已查条件。平台未自动带入时，请按原规格选择。":"平台可能默认今天，请在预订前核对日期。");
        tip.setPadding(0,0,0,dp(18));card.addView(tip);
        card.addView(action("hotel".equals(kind)?"打开该酒店":"打开该景区",true,v->external()),-1,dp(46));
        Button copy=action("复制日期和规格",false,v->{
            android.content.ClipboardManager clipboard=getSystemService(android.content.ClipboardManager.class);
            if(clipboard==null)return;
            String details=title.getText().toString()+"　"+intent.getStringExtra("when")+"　"+chosen.getText();
            android.content.ClipData clip=android.content.ClipData.newPlainText("所选条件",details);
            android.os.PersistableBundle flags=new android.os.PersistableBundle();
            flags.putBoolean("android.content.extra.IS_SENSITIVE",true);
            clip.getDescription().setExtras(flags);clipboard.setPrimaryClip(clip);
            if(Build.VERSION.SDK_INT<33)Toast.makeText(this,"已复制所选条件",Toast.LENGTH_SHORT).show();
        });
        LinearLayout.LayoutParams copyParams=new LinearLayout.LayoutParams(-1,dp(46));
        copyParams.topMargin=dp(10);card.addView(copy,copyParams);
        cover.addView(card,new LinearLayout.LayoutParams(-1,-2));
        android.widget.ScrollView scroll=new android.widget.ScrollView(this);
        scroll.setFillViewport(true);scroll.addView(cover);
        // Hide the whole cover while showing a match; otherwise ScrollView
        // would consume the user's scrolls on the underlying product page.
        body.addView(scroll,new FrameLayout.LayoutParams(-1,-1));
        overlay=scroll;
        root.addView(body,new LinearLayout.LayoutParams(-1,0,1));
        setContentView(root);top.setFocusableInTouchMode(true);top.requestFocus();
        waitForProduct();web.loadUrl(product);
    }
    private View overlay;
    private void search(){
        if(web==null||!current())return;
        if(blocked){Toast.makeText(this,"请在平台上核对商品",Toast.LENGTH_SHORT).show();return;}
        if(term().isEmpty()){variant.setError("请输入所选规格名称");variant.requestFocus();return;}
        if(found&&term().equals(searching)){web.findNext(true);return;}
        chosen.setText(term());
        searching=null;web.removeCallbacks(locate);web.clearMatches();found=false;attempt=0;
        waitForProduct();find();
    }
    @Override protected void onDestroy(){
        if(web!=null){
            stopFind();
            web.setFindListener(null);web.stopLoading();web.setWebViewClient(new WebViewClient());
            if(web.getParent() instanceof android.view.ViewGroup parent)parent.removeView(web);
            web.clearHistory();web.destroy();web=null;
            WebStorage.getInstance().deleteAllData();
        }
        super.onDestroy();
    }
}
