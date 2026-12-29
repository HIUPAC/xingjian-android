package cn.xingjian.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.provider.CalendarContract;
import android.view.MotionEvent;
import android.content.ClipboardManager;
import android.content.ClipData;
import java.util.ArrayList;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.AtomicFile;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.time.ZoneId;
import java.util.concurrent.*;

public final class MainActivity extends Activity {
    private static final String ROOT = "https://appassets.androidplatform.net/";
    private static final int OPEN = 1, SAVE = 2, PHOTO = 3, HTML = 5, ICS = 6, TICKETS = 7, NOTIFICATIONS = 8, PRICES = 9, PORTRAIT = 10,
            MEMORY_PHOTOS = 21, STAMP_PNG = 22, PORTABLE = 23, MEMO = 24, LIMIT = 4 * 1024 * 1024;
    static final Object FILE_LOCK = new Object();
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    // Request state is changed on the UI thread. A queued worker rechecks its
    // generation and foreground status before it may contact MiMo.
    private volatile int generation;
    private volatile boolean foreground;
    private boolean requesting;
    private long lastInteraction, lastSubmit;
    private WebView web;
    private SecureMiMo ai, amap;
    private VoiceInput voice;
    private final ExecutorService network = Executors.newFixedThreadPool(3);
    private final ExecutorService vision = Executors.newSingleThreadExecutor();
    private OfferService offers;
    private LocalPortrait portrait;
    private AlbumExport album;
    private PostPhotos photos;
    private AlbumController roll;
    private String photoJob;
    private int photoLimit;
    private BillCapture bills;
    private final WebFares publicPrices = new WebFares();
    private WayLocation way;
    private FrameLayout chrome;
    private AtomicFile data;
    private String pendingExport;
    private int pendingExportCode;
    private int priceGrant;
    private long priceGrantExpires;
    private long revision;
    private boolean ready;
    private boolean scanning, pricing;
    private static final int MAX_ORDERS = 8;

    @Override protected void onCreate(Bundle instance) {
        super.onCreate(instance);
        TripAlerts.channels(this);
        portrait = new LocalPortrait(this);
        album = new AlbumExport(this,status->notifyPage("memoProgress",status));
        offers=new OfferService(this,network,message -> notifyPage("marketAuth",message));
        ai = new SecureMiMo(this);
        bills = new BillCapture(this,vision,network,ai,this::notifyPage,()->foreground);
        data = new AtomicFile(new File(getNoBackupFilesDir(), "journeys.json"));
        photos = new PostPhotos(this);
        roll = new AlbumController(this,photos,data,this::notifyPage);
        io.execute(() -> {synchronized(FILE_LOCK){photos.sweep(data);}});
        amap = new SecureMiMo(this, true);
        way = new WayLocation(this,amap,network,this::notifyPage);
        FrameLayout frame = chrome = new FrameLayout(this);
        web = new WebView(this);
        web.setFilterTouchesWhenObscured(true);
        voice = new VoiceInput(this, ai,
                () -> foreground && ready && localPage() && web.isShown() && !requesting,
                this::notifyPage, network);
        frame.setBackgroundColor(Color.WHITE);
        frame.addView(web);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(frame);
        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings s = web.getSettings();
        s.setAllowContentAccess(false);
        s.setAllowFileAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setGeolocationEnabled(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setJavaScriptEnabled(true);
        s.setBlockNetworkLoads(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                voice.cancel(false);
                way.stop();
                enableHours=-1;asking=0;omit="";
                bills.reset();
                roll.reset();
                album.cancel(null);
                if(pendingExportCode==MEMO){pendingExport=null;pendingExportCode=0;}
                ready = false;
                priceGrant = 0;
                lastInteraction = 0;
                requesting = false;
                generation++;
            }
            @Override public void onPageFinished(WebView view, String url) {
                if ((ROOT + "index.html").equals(url)) {
                    ready = true;
                    trailChanged.run();
                    receiveText();
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest req) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
                String url = r.getUrl().toString();
                if (url.startsWith(ROOT) && r.getMethod().equals("GET")) {
                    String name = url.substring(ROOT.length());
                    if (!r.isForMainFrame() && name.startsWith("memory/")) {
                        WebResourceResponse photo=photos.image(name);
                        if(photo!=null)return photo;
                    }
                    String mime = switch (name) {
                        case "index.html" -> "text/html";
                        case "app.css", "weekend.css", "ledger.css", "cashbook.css", "changes.css", "sunrise.css", "journey.css", "local.css", "glass-base.css", "glass.css", "folio.css", "postbook.css", "trail.css", "lens.css", "voice.css" -> "text/css";
                        case "coast.png", "postcards.png", "camp.png", "beacon.png" -> "image/png";
                        case "sun.svg" -> "image/svg+xml";
                        case "song.woff2", "fang.woff2", "wenkai.woff2" -> "font/woff2";
                        case "planner.js", "maps.js", "assistant.js", "voice.js", "imports.js", "views.js", "atlas.js",
                                "areas.js", "regions.js", "portrait.js", "passport.js", "postage.js", "postbook.js", "trailcities.js", "trailearth.js", "travelmap.js", "footprints.js", "souvenir.js", "reel.js", "lens.js", "postshare.js", "app.js", "store.js", "icons.js", "weekend.js", "ledger.js", "receipts.js", "cashbook.js", "changes.js",
                                "tickets.js", "orders.js", "reminders.js", "advisor.js", "fares.js", "quotes.js", "rates.js", "inventory.js", "bookings.js", "live.js", "mix.js", "market.js",
                                "guidance.js", "motion.js", "glass-kit.js", "glass.js" -> "application/javascript";
                        default -> null;
                    };
                    if (mime != null) try {
                        return new WebResourceResponse(mime, (mime.startsWith("image/") || mime.startsWith("font/")) ? null : "UTF-8", getAssets().open(name));
                    } catch (IOException ignored) {}
                }
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null,
                        new ByteArrayInputStream(new byte[0]));
            }
        });
        web.addJavascriptInterface(new Bridge(), "Host");
        web.loadUrl(ROOT + "index.html");
    }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        if (voice != null) voice.touch(event);
        return super.dispatchTouchEvent(event);
    }

    @Override public void onConfigurationChanged(android.content.res.Configuration config) {
        super.onConfigurationChanged(config);
        if (voice != null) voice.cancel(true);
    }

    @Override public void onUserInteraction() {
        super.onUserInteraction();
        lastInteraction = SystemClock.elapsedRealtime();
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        foreground = focused;
        if (!focused) {
            lastInteraction = 0;
            if (voice != null) voice.cancel(true);
        }
        else if(way!=null){way.resume();startIfGranted();}
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = hasWindowFocus();
        way.visibility(true);
        VisitService.listen(trailChanged);
        roll.visible(true);
        if(ready){trailChanged.run();startIfGranted();}
        syncAlerts();
    }

    @Override protected void onPause() {
        foreground = false;
        voice.cancel(true);
        priceGrant = 0;
        lastInteraction = 0;
        VisitService.detach(trailChanged);
        roll.visible(false);
        way.visibility(false);
        super.onPause();
    }

    private boolean localPage() {
        return web != null && !isFinishing() && !isDestroyed() && (ROOT + "index.html").equals(web.getUrl());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        voice.cancel(true);
        setIntent(intent);
        if (ready) receiveText();
    }

    // A shared text is an untrusted draft, never a command or network request.
    private void receiveText() {
        Intent in = getIntent();
        if (in == null) return;
        if (VisitService.OPEN.equals(in.getAction())) {
            // View-only hint: never start or stop recording from an activity intent.
            setIntent(new Intent());
            if(VisitService.active())notifyPage("trailNotice","");
            return;
        }
        if (TripAlerts.OPEN.equals(in.getAction())) {
            setIntent(new Intent());
            JSONObject item=TripAlerts.resolve(this,in);
            if(item!=null)notifyPage("openReminder",item.toString());
            else notifyPage("openReminder","{}");
            return;
        }
        boolean many=Intent.ACTION_SEND_MULTIPLE.equals(in.getAction());
        if (!many && !Intent.ACTION_SEND.equals(in.getAction())) return;
        setIntent(new Intent());
        try {
            if (in.getType() != null && in.getType().startsWith("image/")) {
                ArrayList<Uri> images=many?in.getParcelableArrayListExtra(Intent.EXTRA_STREAM):new ArrayList<>();
                if(!many)images.add(in.getParcelableExtra(Intent.EXTRA_STREAM));
                if(images==null||images.isEmpty()||images.size()>MAX_ORDERS){toast("请一次分享 1 至 8 张截图。");return;}
                for(Uri u:images)if(u==null||!"content".equals(u.getScheme())){toast("请从相册选择截图。");return;}
                AlertDialog.Builder dlg=new AlertDialog.Builder(this).setNegativeButton("取消",null);
                if(images.size()==1){
                    dlg.setTitle("选择本机识别用途")
                        .setItems(new String[]{"识别订单，核对后关联行程","只提取报价，不创建订单","识别攻略，整理地点","识别账单，核对后记账"},(d,i)->{
                            if(i==0)recognizeOrders(images);
                            else if(i==1){
                                if(pricing){toast("正在提取报价，请稍候。");return;}
                                notifyPage("priceShared","");
                                recognize(images.get(0),true);
                            }else if(i==3)bills.shared(images);
                            else recognize(images.get(0));
                        });
                }else{
                    dlg.setTitle("在行笺中识别")
                        .setMessage("将在本机识别 "+images.size()+" 张图片，核对后再保存。")
                        .setNeutralButton("识别账单",(d,i)->bills.shared(images))
                        .setPositiveButton("识别订单",(d,i)->recognizeOrders(images));
                }
                NativeGlass.dialog(dlg.show());
                return;
            }
            if (!"text/plain".equals(in.getType())) return;
            CharSequence raw = in.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (raw == null || raw.length() > 20000 || raw.toString().trim().isEmpty()) {
                toast("请分享 1 到 20000 字的文字。");
                return;
            }
            String text = raw.toString();
            NativeGlass.dialog(new AlertDialog.Builder(this)
                    .setTitle("选择文字用途")
                    .setNeutralButton("识别账单",(d,i)->notifyPage("billText",text))
                    .setMessage("将替换未提交的输入，已保存的行程不变。链接仅在你点击解析后联网读取。")
                    .setPositiveButton("放入攻略", (d,i) -> notifyPage("guide",text))
                    .setNegativeButton("取消", null).show());
        } catch (RuntimeException e) {toast("无法读取分享内容，请手动粘贴。");}
    }

    private void toast(String text) {
        runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_LONG).show());
    }
    private void notifyPage(String event, String payload) {
        String value = JSONObject.quote(payload).replace("\u2028","\\u2028").replace("\u2029","\\u2029");
        runOnUiThread(() -> {
            if (localPage() && ready) web.evaluateJavascript("window.nativeResult&&nativeResult('"+event+"',"+value+")", null);
        });
    }
    private String read(InputStream input) throws IOException {
        try (InputStream in = input; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            if (in == null) throw new IOException();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) {
                if (out.size() + n > LIMIT) throw new IOException();
                out.write(buf, 0, n);
            }
            return out.toString("UTF-8");
        }
    }
    // A shared draft, a background task or a stale page cannot launch an external intent.
    // Consume one native interaction per action and check WebView user activation as well.
    private void externalAction(Runnable action) {
        runOnUiThread(() -> {
            if (!localPage() || !ready || !foreground || !web.isShown()) return;
            long touched = lastInteraction;
            lastInteraction = 0;
            if (touched == 0 || SystemClock.elapsedRealtime() - touched > 5000) {
                toast("请在行笺页面点击要执行的操作。");
                return;
            }
            web.evaluateJavascript("navigator.userActivation ? navigator.userActivation.isActive : null", active -> {
                if (!localPage() || !ready || !foreground || !web.isShown()) return;
                if (SystemClock.elapsedRealtime() - touched > 5000 ||
                        !("true".equals(active) || "null".equals(active))) {
                    toast("请在行笺页面重新点击。");
                    return;
                }
                action.run();
            });
        });
    }

    private boolean launch(Intent intent) {
        if(intent==null)return false;
        try{startActivity(intent);return true;}
        catch(ActivityNotFoundException|SecurityException invalid){return false;}
    }
    private void offerWeb(String name,String url){
        if(url==null||!foreground||!localPage())return;
        NativeGlass.dialog(new AlertDialog.Builder(this).setTitle("无法打开"+name)
                .setMessage("手机还未安装、已停用或版本不支持此次跳转。要改用官方网页吗？")
                .setNegativeButton("留在行笺",null)
                .setPositiveButton("打开网页",(dialog,index)->{
                    if(!launch(new Intent(Intent.ACTION_VIEW,Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE)))
                        toast("未找到可用浏览器，请安装或启用"+name+"。");
                }).show());
    }
    private void openTravelApp(String code){
        String name=PlatformLinks.packageName(code);
        if(name==null)return;
        Intent intent=null;
        try{intent=getPackageManager().getLaunchIntentForPackage(name);}
        catch(SecurityException ignored){}
        // Do not pass rider information, the origin, a passenger name or a fare.
        if(intent!=null&&launch(intent.setPackage(name)))return;
        String display=PlatformLinks.DIDI.equals(name)?"滴滴出行":PlatformLinks.RAIL.equals(name)?"铁路 12306":"高德地图";
        offerWeb(display,PlatformLinks.web(code));
    }
    private void openDirections(PlatformLinks.Directions links){
        if(links==null){toast("请先核对高德地点和交通方式。");return;}
        Intent first=new Intent(Intent.ACTION_VIEW,Uri.parse(links.app)).setPackage(PlatformLinks.AMAP);
        if(launch(first))return;
        if(!links.app.equals(links.route)&&launch(new Intent(Intent.ACTION_VIEW,
                Uri.parse(links.route)).setPackage(PlatformLinks.AMAP)))return;
        offerWeb("高德地图",links.web);
    }

    private void open(Intent intent, int code) {open(intent,code,null);}

    private void open(Intent intent, int code, String export) {
        externalAction(() -> {
            try {
                if (code == SAVE || code == ICS || code == STAMP_PNG || code == PORTABLE || code == MEMO) {
                    if (pendingExport != null) {
                        if(code==MEMO)notifyPage("memoProgress","cancel");
                        toast("请先完成当前的文件保存。"); return;
                    }
                    pendingExport = export;
                    pendingExportCode = code;
                }
                if(code==MEMO)notifyPage("memoProgress","choose");
                if (code == 0) startActivity(intent);
                else startActivityForResult(intent, code);
            } catch (ActivityNotFoundException | SecurityException e) {
                if (code == SAVE || code == ICS || code == STAMP_PNG || code == PORTABLE || code == MEMO) {pendingExport = null; pendingExportCode = 0;}
                if(code==MEMO)notifyPage("memoProgress","cancel");
                if (code == PRICES) notifyPage("priceCancel","");
                toast(Intent.ACTION_INSERT.equals(intent.getAction())
                        ? "未找到可编辑的系统日历，请改为保存 .ics 文件。"
                        : "设备上没有可处理此操作的应用。");
            }
        });
    }

    private void recognize(Uri uri) { recognize(uri,false); }

    // Never route a price screenshot into a guide, a chat draft or an order.
    private void recognize(Uri uri,boolean prices) {
        if(prices){
            if(pricing){toast("正在提取报价，请稍候。");return;}
            pricing=true;
        }
        notifyPage(prices?"priceReading":"reading","");
        String failure=prices?"priceCancel":"ocrError";
        vision.execute(() -> {
            try { notifyPage(prices?"priceText":"ocr", ScreenshotOcr.read(this, uri)); }
            catch (ScreenshotOcr.Problem e) {notifyPage(failure,e.getMessage());}
            catch (Exception | LinkageError e) { notifyPage(failure,"未能识别文字，请选清晰的本地截图或分段截图再试。"); }
            finally { if(prices)runOnUiThread(()->pricing=false); }
        });
    }

    private void syncAlerts() {
        android.content.Context app=getApplicationContext();
        TripAlerts.SERIAL.execute(()->{
            TripAlerts.reconcile(app);
            notifyPage("alertsChanged","");
        });
    }

    private void recognizeOrders(ArrayList<Uri> images) {
        if(scanning){toast("订单识别正在进行，请稍后。");return;}
        if(images==null||images.isEmpty()||images.size()>MAX_ORDERS){
            notifyPage("ticketError","一次最多识别 8 张订单截图。");return;
        }
        scanning=true;
        vision.execute(()->{
            org.json.JSONArray batch=new org.json.JSONArray();
            try{
                for(int i=0;i<images.size();i++){
                    if(Thread.currentThread().isInterrupted())return;
                    notifyPage("ticketReading",(i+1)+" / "+images.size());
                    JSONObject item=new JSONObject();
                    try{
                        Uri image=images.get(i);
                        if(image==null||!"content".equals(image.getScheme()))throw new IOException();
                        item.put("text",ScreenshotOcr.read(this,image));
                    }catch(ScreenshotOcr.Problem e){item.put("error",e.getMessage());}
                    catch(Exception|LinkageError e){item.put("error","图片无法识别，请重新选择或手动填写。");}
                    batch.put(item);
                }
                notifyPage("ticketBatch",batch.toString());
            }catch(Exception e){notifyPage("ticketError","图片处理未完成，请分批重试。");}
            finally{runOnUiThread(()->scanning=false);}
        });
    }

    @Override public void onRequestPermissionsResult(int requestCode,String[] permissions,int[] results) {
        super.onRequestPermissionsResult(requestCode,permissions,results);
        if(requestCode==VoiceInput.PERMISSION){voice.permissionResult();return;}
        if(requestCode==AlbumController.REQUEST){roll.permissionResult();return;}
        if(requestCode==NOTIFICATIONS)syncAlerts();
        if(requestCode==WayLocation.PERMISSION)way.granted();
        if(asking!=0&&requestCode==asking){
            asking=0;
            if(requestCode==TRAIL_LOCATION&&!VisitService.permission(this))
                trailFail("未获得精确位置。仍可以手动补记城市，不会自动定位。");
            else if(requestCode==TRAIL_NOTIFICATION&&!VisitService.visible(this))
                trailFail("未允许通知，已取消自动记录。");
            else startIfGranted();
        }
    }
    private void notificationPermission(){
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                !=android.content.pm.PackageManager.PERMISSION_GRANTED&&
                (!TripAlerts.prefs(this).getBoolean("asked",false)||shouldShowRequestPermissionRationale(android.Manifest.permission.POST_NOTIFICATIONS))){
            TripAlerts.prefs(this).edit().putBoolean("asked",true).apply();
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},NOTIFICATIONS);
        }else alertSettings("notifications");
    }
    private void alertSettings(String mode){
        try{
            if("exact".equals(mode)&&Build.VERSION.SDK_INT>=31)
                startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        Uri.parse("package:"+getPackageName())));
            else startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,getPackageName()));
        }catch(ActivityNotFoundException|SecurityException e){
            try{startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:"+getPackageName())));}
            catch(Exception ignored){toast("请从系统设置中打开行笺的应用权限。");}
        }
    }

    private static final int TRAIL_LOCATION=32, TRAIL_NOTIFICATION=33;
    private final Runnable trailChanged=()->notifyPage("trailChanged","");
    private int enableHours=-1,asking;
    private String omit="";
    private long consentTime;

    private void trailFail(String reason){
        enableHours=-1;asking=0;omit="";
        notifyPage("trailError",reason);
    }
    private void beginVisits(int hours,String city){
        if(VisitService.active()||asking!=0)return;
        if(hours!=24&&hours!=168&&hours!=0)return;
        enableHours=hours;omit=city==null||city.length()>32?"":city;
        consentTime=SystemClock.elapsedRealtime();
        startIfGranted();
    }
    private void startIfGranted(){
        if(enableHours<0||asking!=0||!foreground||!ready||!localPage())return;
        if(SystemClock.elapsedRealtime()-consentTime>180000){
            trailFail("已取消，请重新开启自动记录。");return;
        }
        try{
            if(!VisitService.systemOn(this)){
                trailFail("请先打开手机的定位开关，再开启自动记录。");return;
            }
            if(!VisitService.permission(this)){
                asking=TRAIL_LOCATION;
                requestPermissions(new String[]{android.Manifest.permission.ACCESS_FINE_LOCATION,
                        android.Manifest.permission.ACCESS_COARSE_LOCATION},asking);
                return;
            }
            if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    !=android.content.pm.PackageManager.PERMISSION_GRANTED){
                asking=TRAIL_NOTIFICATION;
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS},asking);
                return;
            }
            if(!VisitService.visible(this)){
                trailFail("请先在系统设置允许行笺显示自动记录通知，方便随时停止。");return;
            }
            startForegroundService(VisitService.intent(this,enableHours,omit));
            enableHours=-1;omit="";
        }catch(RuntimeException unavailable){trailFail("自动记录未启动，请检查系统权限后重试。");}
    }

    public final class Bridge {
        @JavascriptInterface public String rollAccess(){return roll.access();}
        @JavascriptInterface public void scanRoll(String id,String start,String end,String omit,boolean smart,boolean reselect){
            externalAction(()->roll.begin(id,start,end,omit,smart,reselect));
        }
        @JavascriptInterface public void releaseRoll(String id){runOnUiThread(()->roll.release(id));}
        @JavascriptInterface public void clearRoll(){externalAction(roll::clear);}
        @JavascriptInterface public void sharePostcard(String jpeg){externalAction(()->roll.share(jpeg));}
        @JavascriptInterface public String trailState(){return VisitService.snapshot(MainActivity.this);}
        @JavascriptInterface public boolean trailAck(String ids){return VisitService.ack(MainActivity.this,ids);}
        @JavascriptInterface public void trailStart(int hours,String city){externalAction(()->beginVisits(hours,city));}
        @JavascriptInterface public void trailStop(){
            externalAction(()->{enableHours=-1;omit="";VisitService.stop(MainActivity.this);});
        }
        @JavascriptInterface public void trailSettings(boolean gps){
            Intent intent=gps?new Intent(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS):
                new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName()));
            open(intent,0);
        }
        @JavascriptInterface public String alertState(){return TripAlerts.state(MainActivity.this);}
        @JavascriptInterface public String localWeather(String city){return TripAlerts.forecast(MainActivity.this,city);}
        @JavascriptInterface public void alertAction(String action,String value){
            if(action==null||value==null||value.length()>1024)return;
            externalAction(()->{
                MainActivity a=MainActivity.this;
                switch(action){
                    case "save" -> TripAlerts.SERIAL.execute(()->{
                        try{
                            TripAlerts.configure(a,value);
                            TripAlerts.reconcile(a);
                            notifyPage("alertsSaved","");
                            if(TripAlerts.options(a).active()&&!TripAlerts.allowed(a)&&
                                    !TripAlerts.prefs(a).getBoolean("asked",false))runOnUiThread(()->{
                                if(foreground&&localPage())notificationPermission();
                            });
                        }catch(Exception e){notifyPage("alertsError","设置无法保存，请重试。");}
                    });
                    case "clear" -> {TripAlerts.clear(a);notifyPage("alertsChanged","");}
                    case "permission" -> notificationPermission();
                    case "notifications","exact" -> alertSettings(action);
                }
            });
        }
        @JavascriptInterface public void billPick(String mode) {
            if(mode!=null)externalAction(()->bills.pick(mode));
        }
        @JavascriptInterface public void billPreview(int session,int index,boolean ai) {
            externalAction(()->bills.preview(session,index,ai));
        }
        @JavascriptInterface public void billForget(int session) {
            runOnUiThread(()->bills.forget(session));
        }
        @JavascriptInterface public void orderPhotos(){
            open(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true).setType("image/*"),TICKETS);
        }
        // On-device display preferences; separate from trips, credentials and exports.
        @JavascriptInterface public int appearance() {
            return getSharedPreferences("appearance",MODE_PRIVATE).getInt("style",0);
        }
        @JavascriptInterface public void saveAppearance(int bits) {
            if(bits<0||bits>31||(bits&7)>4)return;
            getSharedPreferences("appearance",MODE_PRIVATE).edit().putInt("style",bits).apply();
        }
        @JavascriptInterface public String fontNotices(){
            try{return read(getAssets().open("font-notices.txt"))+"\n\n"+read(getAssets().open("glass-notices.txt"));}
            catch(IOException e){return "请查看随行笺附带的 font-notices.txt。";}
        }
        @JavascriptInterface public void theme(String tab) {
            int color = switch (tab) {
                case "ai" -> Color.WHITE;
                case "explore", "plan", "mine", "orders" -> Color.WHITE;
                default -> Color.WHITE;
            };
            runOnUiThread(() -> chrome.setBackgroundColor(color));
        }
        @JavascriptInterface public String checkingGrant(){return offers.login.checking();}
        @JavascriptInterface public String marketState(){return offers.login.state();}
        @JavascriptInterface public String marketStateOf(String service){return offers.login.state(service);}
        @JavascriptInterface public void marketConnect(String operation,String service){
            if(operation==null)return;
            externalAction(()->{
                switch(operation){
                    case "login" -> offers.login.login(service,false);
                    case "all" -> offers.login.login(service,true);
                    case "resume" -> offers.login.resumeGrant();
                    case "key" -> offers.login.manual();
                    case "cancel" -> offers.login.cancel();
                    case "forget" -> offers.login.forget();
                }
            });
        }
        @JavascriptInterface public void locateArea(int request){
            externalAction(()->way.locateArea(request));
        }
        @JavascriptInterface public void stopArea(int request){runOnUiThread(()->way.stopArea(request));}
        @JavascriptInterface public void position(int id,boolean follow){
            externalAction(()->way.start(id,follow));
        }
        @JavascriptInterface public void stopPosition(){runOnUiThread(way::stop);}
        @JavascriptInterface public boolean hasMap() {return amap.configured();}
        @JavascriptInterface public void mapSettings() {
            runOnUiThread(() -> amap.settings(() -> notifyPage("mapConfig","")));
        }
        @JavascriptInterface public void request(int id, String body) {
            if (body == null || body.length() > 200000) return;
            network.execute(() -> {
                JSONObject response = new JSONObject();
                try {
                    response.put("id",id);
                    JSONObject req = new JSONObject(body);
                    if ("webFares".equals(req.optString("op"))) {
                        if(!foreground)throw new McpWire.Problem("请回到行笺后再读取公开报价。");
                        if("jtr".equals(req.optString("provider"))&&req.optString("cityEnglish","").isEmpty()&&Build.VERSION.SDK_INT>=29){
                            String city=WebFares.city(req.optString("to",""));
                            if(city.matches("[\\p{IsHan}]{2,12}"))try{
                                String latin=android.icu.text.Transliterator.getInstance("Han-Latin; Latin-ASCII")
                                        .transliterate(city).replaceAll("[^A-Za-z]","");
                                if(latin.length()>1)req.put("cityEnglish",Character.toUpperCase(latin.charAt(0))+latin.substring(1));
                            }catch(RuntimeException ignored){ /* user can supply a city spelling */ }
                        }
                        response.put("data", publicPrices.lookup(req));
                    } else if ("quote".equals(req.optString("op"))) {
                        if(!foreground)throw new McpWire.Problem("请回到行笺后再查价。");
                        response.put("data", offers.query(req));
                    } else if ("guide".equals(req.optString("op"))) {
                        response.put("data", new JSONObject().put("text", GuideReader.read(req.getString("url"))));
                    } else {
                        response.put("data", AmapClient.call(amap.mapKey(),req));
                    }
                } catch (Exception e) {
                    String msg = (e instanceof McpWire.Problem || e instanceof AmapClient.Problem || e instanceof GuideReader.UserError || e instanceof SecureMiMo.UserError)
                        ? e.getMessage() : "无法读取该内容，请检查网络。如网页需要登录或动态加载，请改用截图或粘贴正文。";
                    try {response.put("error",msg);} catch (Exception ignored) {}
                }
                notifyPage("response", response.toString());
            });
        }
        @JavascriptInterface public void guideFile() {
            open(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES,
                        new String[]{"text/html","application/xhtml+xml","text/plain"}),HTML);
        }
        @JavascriptInterface public void pickPostPhotos(String job,int limit) {
            if (job==null || !job.matches("[a-z0-9_]{1,80}") || limit<1 || limit>9) return;
            externalAction(() -> {
                if(photoJob!=null){notifyPage("postPhotos",job+"|busy");return;}
                photoJob=job;
                photoLimit=limit;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
                            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,limit>1)
                            .putExtra(Intent.EXTRA_LOCAL_ONLY,true),MEMORY_PHOTOS);
                } catch (SecurityException | ActivityNotFoundException e) {
                    photoJob=null;
                    notifyPage("postPhotos",job+"|error");
                }
            });
        }
        @JavascriptInterface public void releasePostPhotos(String job) {
            if(job==null||!job.matches("[a-z0-9_]{1,80}"))return;
            // Queue behind decoding, so late callbacks cannot leave staged images behind.
            vision.execute(()->{ synchronized(FILE_LOCK){photos.release(job,data);} });
        }
        @JavascriptInterface public void beginMemo(String title,int count) {
            if(count<2||count>AlbumPdf.MAX_PAGES||title==null||title.length()>70){
                notifyPage("memoProgress","failed");return;
            }
            String safe=title.replaceAll("[^\\p{L}\\p{N} _-]","").trim();
            open(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/pdf").putExtra(Intent.EXTRA_TITLE,(safe.isEmpty()?"行笺-旅行纪念册":safe)+".pdf"),
                    MEMO,Integer.toString(count));
        }
        @JavascriptInterface public void memoPage(String id,int n,String data){album.page(id,n,data);}
        @JavascriptInterface public void memoCancel(String id){if(id!=null)album.cancel(id);}
        @JavascriptInterface public void savePostcard(String png) { savePrint(png,"行笺-城市邮票.png"); }
        @JavascriptInterface public void saveLetter(String png) { savePrint(png,"行笺-旅行明信片.png"); }
        private void savePrint(String png,String name) {
            if(png==null||!png.startsWith("iVBORw0KGgo")||png.length()>7*1024*1024){
                toast("未能生成图片，请换一张照片后重试。");return;
            }
            open(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("image/png").putExtra(Intent.EXTRA_TITLE,name),STAMP_PNG,png);
        }
        @JavascriptInterface public void exportPortable() {
            try {
                String raw;
                synchronized(FILE_LOCK){raw=read(data.openRead());}
                open(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/zip").putExtra(Intent.EXTRA_TITLE,"行笺-行程与照片.zip"),PORTABLE,raw);
            } catch(Exception unavailable){toast("无法读取本机记录，请重新打开行笺。");}
        }
        @JavascriptInterface public String portrait() { return portrait.current(); }
        @JavascriptInterface public boolean setPortrait(boolean useDefault) {
            return portrait.commit(useDefault);
        }
        @JavascriptInterface public void forgetPreview() { portrait.discard(); }
        @JavascriptInterface public void pickPortrait() {
            open(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .putExtra(Intent.EXTRA_LOCAL_ONLY,true).setType("image/*"),PORTRAIT);
        }
        @JavascriptInterface public void pricePhoto() {
            open(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("image/*"), PRICES);
        }
        @JavascriptInterface public void photo() {
            open(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("image/*"),PHOTO);
        }
        @JavascriptInterface public boolean hasMicrophoneAccess() { return voice.permitted(); }
        @JavascriptInterface public void microphone() { externalAction(voice::permission); }
        @JavascriptInterface public void voiceStart(int id) {
            runOnUiThread(() -> voice.start(id, false));
        }
        @JavascriptInterface public void voiceTap(int id) {
            externalAction(() -> voice.start(id, true));
        }
        @JavascriptInterface public void voiceFinish(int id, String mode, String context) {
            if ("done".equals(mode)) externalAction(() -> voice.finish(id, "done", ""));
            else runOnUiThread(() -> voice.finish(id, mode, context));
        }
        @JavascriptInterface public void voiceDrop(int id) {
            runOnUiThread(() -> voice.drop(id));
        }
        @JavascriptInterface public void askVoice(int id) {
            runOnUiThread(() -> {
                String prompt = voice.take(id);
                if (prompt != null) beginAsk(prompt, true);
                else if (!requesting) notifyPage("failure","语音发送已取消，文字留在输入框中。");
            });
        }
        @JavascriptInterface public void copy(String text) {
            if (text == null || text.length()>64000) return;
            externalAction(() -> ((ClipboardManager)getSystemService(CLIPBOARD_SERVICE))
                    .setPrimaryClip(ClipData.newPlainText("行笺",text)));
        }
        @JavascriptInterface public void navigate(String from, String to, String mode) {
            externalAction(()->openDirections(PlatformLinks.directions(from,to,mode)));
        }
        @JavascriptInterface public void browseMap(String keyword) {
            if (keyword == null || keyword.length()>160) return;
            open(new Intent(MainActivity.this,PublicMapActivity.class).putExtra("keyword",keyword),0);
        }
        @JavascriptInterface public void amapPage(boolean setup) {
            open(new Intent(Intent.ACTION_VIEW,Uri.parse(setup ?
                "https://lbs.amap.com/api/webservice/guide/create-project/get-key" : "https://www.amap.com/")),0);
        }
        @JavascriptInterface public String load() {
            synchronized (FILE_LOCK) {
                try {
                    String raw = read(data.openRead());
                    revision = new JSONObject(raw).getLong("rev");
                    return raw;
                } catch (FileNotFoundException e) {
                    if (!data.getBaseFile().exists()) {revision = 0; return "";}
                    return "error";
                } catch (Exception e) { return "error"; }
            }
        }
        @JavascriptInterface public boolean store(String raw) {
            synchronized (FILE_LOCK) {
                FileOutputStream out = null;
                try {
                    byte[] bytes = raw.getBytes(StandardCharsets.UTF_8);
                    if (bytes.length > LIMIT) return false;
                    JSONObject next=new JSONObject(raw);
                    if(next.getLong("rev") != revision+1)return false;
                    java.util.Set<String> before=java.util.Collections.emptySet(),after=PostPhotos.refs(next);
                    if (data.getBaseFile().exists()) {
                        JSONObject previous=new JSONObject(read(data.openRead()));
                        if (previous.getLong("rev") != revision) return false;
                        before=PostPhotos.refs(previous);
                    } else if (revision != 0) return false;
                    out = data.startWrite();
                    out.write(bytes);
                    data.finishWrite(out);
                    out = null;
                    if (!raw.equals(read(data.openRead()))) return false;
                    revision++;
                    photos.afterCommit(before,after);
                    if(!before.isEmpty()){
                        before.removeAll(after);
                        if(!before.isEmpty())roll.forget(before);
                    }
                    TripAlerts.refresh(MainActivity.this);
                    return true;
                } catch (Exception e) {
                    if (out != null) data.failWrite(out);
                    return false;
                }
            }
        }
        @JavascriptInterface public boolean configured() {return ai.configured();}
        @JavascriptInterface public String model() {return ai.model();}
        @JavascriptInterface public void settings() {
            runOnUiThread(() -> ai.settings(() -> notifyPage("config","")));
        }
        // A single foreground click may also explicitly request analysis of the
        // asynchronous quotes. It never authorizes free-form chat or another query.
        @JavascriptInterface public void budgetConsent(int job) {
            if(job<=0){runOnUiThread(()->priceGrant=0);return;}
            externalAction(()->{
                priceGrant=job;
                priceGrantExpires=SystemClock.elapsedRealtime()+150000;
            });
        }
        @JavascriptInterface public void analyzePrices(int job,String raw) {
            runOnUiThread(()->{
                if(!localPage()||requesting)return;
                boolean granted=job>0&&priceGrant==job&&SystemClock.elapsedRealtime()<priceGrantExpires;
                priceGrant=0;
                if(job>0&&!granted){notifyPage("failure","分析授权已结束，可在本页重新点「让 MiMo 比较」。");return;}
                try{beginAsk(OfferQuery.brief(raw),granted);}
                catch(Exception invalid){notifyPage("failure","未发送报价，请刷新后再分析。");}
            });
        }
        @JavascriptInterface public void ask(String prompt) {
            runOnUiThread(() -> beginAsk(prompt,false));
        }
        private void beginAsk(String prompt,boolean approvedAction) {
            // Do not deliver a duplicate failure into the first request's reply slot.
            if (!localPage() || requesting) return;
            if (!ready || !foreground || !web.isShown()) {
                notifyPage("failure","请回到行笺页面后再发送。"); return;
            }
            if (prompt == null || prompt.length() > 12000 || prompt.trim().isEmpty()) {
                notifyPage("failure","请输入内容，较长的攻略请分段发送。"); return;
            }
            long now = SystemClock.elapsedRealtime();
            if (lastSubmit != 0 && now - lastSubmit < 700) {
                notifyPage("failure","刚刚已提交，请稍后再试。"); return;
            }
            boolean recentInput = lastInteraction != 0 && now - lastInteraction <= 5000;
            lastInteraction = 0;
            requesting = true;
            int ticket = ++generation;
            // Use the page's transient user activation. Older WebViews without
            // UserActivation must have received recent user input in this activity.
            web.evaluateJavascript("navigator.userActivation ? navigator.userActivation.isActive : null", active -> {
                if (ticket != generation || !requesting) return;
                if (!localPage() || !ready || !foreground || !web.isShown()
                        || !(approvedAction || "true".equals(active) || ("null".equals(active) && recentInput))) {
                    complete(ticket,"failure","请在行笺页面点击发送或提取。"); return;
                }
                lastSubmit = SystemClock.elapsedRealtime();
                io.execute(() -> {
                    if (ticket != generation) return;
                    if (!foreground || SystemClock.elapsedRealtime() - now > 5000) {
                        complete(ticket,"failure","请求尚未发出，请回到页面重试。"); return;
                    }
                    try {complete(ticket, "reply", ai.ask(prompt));}
                    catch (SecureMiMo.UserError e) {complete(ticket,"failure", e.getMessage());}
                    catch (Exception e) {complete(ticket,"failure", "MiMo 未能返回结果，请检查网络、密钥及可用额度。");}
                });
            });
        }
        private void complete(int ticket, String type, String content) {
            runOnUiThread(() -> {
                if (ticket != generation || !requesting) return;
                requesting = false;
                if (localPage()) notifyPage(type,content);
            });
        }
        @JavascriptInterface public void stopAI() {
            runOnUiThread(() -> {
                if (!requesting || !localPage()) return;
                requesting = false;
                generation++;
                notifyPage("failure","已停止等待。已发出的请求仍可能计费。");
            });
        }
        @JavascriptInterface public void map(String query) {
            if (query == null || query.length() > 180) return;
            Uri uri = Uri.parse("https://uri.amap.com/search").buildUpon()
                    .appendQueryParameter("keyword", query).appendQueryParameter("callnative","1").build();
            open(new Intent(Intent.ACTION_VIEW, uri),0);
        }
        @JavascriptInterface public void share(String text) {
            if (text == null || text.length() > 64000 || text.trim().isEmpty()) {
                toast("请核对分享内容及长度。"); return;
            }
            open(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT,text),"分享文字行程"),0);
        }
        @JavascriptInterface public void calendar(String title, String day, String start, String end, String description) {
            ZoneId zone = ZoneId.systemDefault();
            long[] span = TravelAction.times(title,day,start,end,description,zone);
            if (span == null) {
                toast("请核对日历标题、说明和手机时区下的同日起止时间。"); return;
            }
            // Hand the reviewed text to the calendar editor. The calendar app owns saving.
            open(new Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI)
                    .putExtra(CalendarContract.Events.TITLE, title)
                    .putExtra(CalendarContract.Events.DESCRIPTION, description)
                    .putExtra(CalendarContract.Events.EVENT_TIMEZONE, zone.getId())
                    .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, span[0])
                    .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, span[1]),0);
        }
        @JavascriptInterface public void calendarFile(String title, String day, String start, String end, String description) {
            String ics = TravelAction.calendarFile(title,day,start,end,description,ZoneId.systemDefault());
            if (ics == null) {
                toast("请核对日历标题、说明和手机时区下的同日起止时间。"); return;
            }
            open(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("text/calendar").putExtra(Intent.EXTRA_TITLE,"行笺-"+day+".ics"),ICS,ics);
        }
        @JavascriptInterface public void bookProduct(String reference,String variant,boolean supplierName) {
            externalAction(()->{
                try{
                    WebFares.Detail detail=publicPrices.resolve(reference,System.currentTimeMillis());
                    boolean selectable="hotel".equals(detail.kind)||"ticket".equals(detail.kind);
                    boolean dated=selectable&&OpenInventory.link(detail.kind,detail.url)&&!detail.selection.isEmpty();
                    String look=dated?detail.variant:variant==null?"":WebFares.clean(variant,80);
                    // A supporting browser can keep the original quote visible even
                    // for products that have no SKU-specific query parameter.
                    if((dated||!selectable||PublicTickets.booking(detail.url))&&BookingBrowser.open(MainActivity.this,detail))return;
                    if(selectable&&!look.isEmpty()&&!PublicTickets.booking(detail.url)&&Build.VERSION.SDK_INT>=28){
                        String when=!detail.selection.isEmpty()?detail.selection:detail.date+(detail.end.equals(detail.date)?"":" 至 "+detail.end);
                        if(!launch(new Intent(MainActivity.this,CatalogActivity.class)
                                .putExtra("product",detail.url).putExtra("type",detail.kind)
                                .putExtra("quoted",dated||supplierName&&look.equals(variant)).putExtra("dated",dated)
                                .putExtra("issued",detail.at).putExtra("when",when).putExtra("title",detail.title).putExtra("variant",look)))
                            toast("未能打开商品预览，请重新查价。");
                    }else{
                        if(!launch(new Intent(Intent.ACTION_VIEW,Uri.parse(detail.url)).addCategory(Intent.CATEGORY_BROWSABLE)))
                            toast("请安装可打开预订详情的浏览器或平台应用。");
                    }
                }catch(McpWire.Problem invalid){toast(invalid.getMessage());}
            });
        }
        @JavascriptInterface public void checkout(String supplied) {
            String url=TravelAction.checkout(supplied);
            if(url==null){toast("仅支持铁路 12306 和携程的官方订单或收银页，请改用订单中心。");return;}
            open(new Intent(Intent.ACTION_VIEW,Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE),0);
        }
        @JavascriptInterface public void travelSite(String code) {
            if(PlatformLinks.packageName(code)!=null){
                externalAction(()->openTravelApp(code));return;
            }
            String url = TravelAction.site(code);
            if (url != null) open(new Intent(Intent.ACTION_VIEW,Uri.parse(url)),0);
        }
        @JavascriptInterface public void exportJson(String text) {
            if (text == null || text.length() > LIMIT) return;
            open(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/json").putExtra(Intent.EXTRA_TITLE,"行笺-行程备份.json"),SAVE,text);
        }
        @JavascriptInterface public void importJson() {
            open(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*"),OPEN);
        }
    }

    private void receiveMemories(int result,Intent intent){
        String job=photoJob;
        int limit=photoLimit;
        photoJob=null;
        if(job==null)return;
        if(result!=RESULT_OK||intent==null){notifyPage("postPhotos",job+"|cancel");return;}
        java.util.Set<Uri> uris=new java.util.LinkedHashSet<>();
        ClipData clips=intent.getClipData();
        if(clips!=null){
            if(clips.getItemCount()>limit){notifyPage("postPhotos",job+"|limit");return;}
            for(int i=0;i<clips.getItemCount();i++)uris.add(clips.getItemAt(i).getUri());
        } else if(intent.getData()!=null)uris.add(intent.getData());
        if(uris.isEmpty()){notifyPage("postPhotos",job+"|error");return;}
        notifyPage("postPhotos",job+"|reading");
        vision.execute(()->{
            ArrayList<String> ids=new ArrayList<>();
            for(Uri uri:uris){
                if(Thread.currentThread().isInterrupted())break;
                try{
                    if(uri!=null)ids.add(photos.add(job,LocalPortrait.sourceBytes(this,uri)));
                }catch(Exception | OutOfMemoryError badPhoto){/* keep the remaining selected photos */}
            }
            notifyPage("postPhotos",job+"|"+(ids.isEmpty()?"error":ids.size()==uris.size()?"ok":"part")
                    +"|"+String.join(",",ids));
        });
    }

    private void restoreJournal(Uri uri) {
        String job=PostPhotos.uid();
        try(BufferedInputStream source=new BufferedInputStream(getContentResolver().openInputStream(uri))){
            source.mark(4);
            int p=source.read(),k=source.read();
            source.reset();
            if(p=='P'&&k=='K'){
                toast("正在检查备份和照片…");
                String raw=photos.restore(job,source);
                notifyPage("postArchive",job+"|"+raw);
            } else notifyPage("import",read(source));
        }catch(Exception | OutOfMemoryError failed){
            synchronized(FILE_LOCK){photos.release(job,data);}
            toast("无法读取备份，请选择行笺导出的 JSON 或含照片的 ZIP。");
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent intent) {
        super.onActivityResult(code,result,intent);
        if(code==MEMORY_PHOTOS){receiveMemories(result,intent);return;}
        if(bills.result(code,result,intent))return;
        if (code == PORTRAIT) {
            if (result == RESULT_OK && intent != null && intent.getData() != null) {
                Uri chosen = intent.getData();
                vision.execute(() -> {
                    try { notifyPage("facePreview",portrait.stage(this,chosen)); }
                    catch (Exception | OutOfMemoryError failure) {
                        notifyPage("faceError","图片无法读取，请选取 16 MB 以内的本机照片。");
                    }
                });
            }
            return;
        }
        if(code==TICKETS){
            if(result!=RESULT_OK||intent==null){notifyPage("ticketCancel","");return;}
            ArrayList<Uri> uris=new ArrayList<>();
            ClipData clips=intent.getClipData();
            if(clips!=null){
                for(int i=0;i<clips.getItemCount()&&i<=MAX_ORDERS;i++)uris.add(clips.getItemAt(i).getUri());
            }else if(intent.getData()!=null)uris.add(intent.getData());
            recognizeOrders(uris);return;
        }
        String content = pendingExportCode == code ? pendingExport : null;
        if (pendingExportCode == code) {pendingExport = null; pendingExportCode = 0;}
        if(code==MEMO){
            if(result!=RESULT_OK||content==null||intent==null||intent.getData()==null)
                notifyPage("memoProgress","cancel");
            else album.start(intent.getData(),Integer.parseInt(content));
            return;
        }
        if (result != RESULT_OK || intent == null || intent.getData() == null) {
            if (code == PHOTO) notifyPage("photoCancel","");
            if (code == PRICES) notifyPage("priceCancel","");
            return;
        }
        Uri uri = intent.getData();
        if (!"content".equals(uri.getScheme())) {
            if (code == PRICES) notifyPage("priceCancel","请用系统文件选择器选择本机图片。");
            if (code == PHOTO) notifyPage("photoCancel","请用系统文件选择器选择本机图片。");
            return;
        }
        if (code == PHOTO || code == PRICES) {recognize(uri,code==PRICES); return;}
        if (code == HTML) {
            network.execute(() -> {
                try (InputStream in=getContentResolver().openInputStream(uri)) {
                    String type="text/plain".equals(getContentResolver().getType(uri)) ? "text/plain" : "text/html";
                    notifyPage("article", GuideReader.extract(GuideReader.limited(in), type));
                } catch (GuideReader.UserError e) {toast(e.getMessage());}
                catch (Exception | LinkageError e) {toast("无法读取文件，请选择 2 MB 以内的 HTML 或纯文字攻略。");}
            });
            return;
        }
        io.execute(() -> {
            try {
                if (code == OPEN) restoreJournal(uri);
                else if (code == PORTABLE || code == STAMP_PNG) {
                    if(content==null){toast("请重新选择要导出的内容。");return;}
                    try (OutputStream out=getContentResolver().openOutputStream(uri,"wt")) {
                        if(out==null)throw new IOException();
                        if(code==PORTABLE)photos.exportTo(content,out);
                        else out.write(android.util.Base64.decode(content,android.util.Base64.NO_WRAP));
                    } catch(Exception | OutOfMemoryError failed){
                        toast(code==PORTABLE?"备份未完成，请检查照片与剩余空间，勿使用残缺文件。":"未能保存邮票，请换个位置重试。");return;
                    }
                    toast(code==PORTABLE?"已导出行程与邮册照片，请妥善保管。":"图片已保存为 PNG");
                }
                else if ((code == SAVE || code == ICS) && content != null) {
                    try (OutputStream out = getContentResolver().openOutputStream(uri,"wt")) {
                        if (out == null) throw new IOException();
                        out.write(content.getBytes(StandardCharsets.UTF_8));
                    }
                    toast(code == ICS ? "日历文件已保存，请在日历应用中导入。" : "备份已保存，不含密钥。");
                } else toast(code == ICS ? "请重新预览并保存日历文件。" : "请重新选择备份文件。");
            } catch (Exception e) {
                toast(code == ICS ? "日历文件保存失败，请换一个位置重试。" : "文件读写失败，请检查权限和大小（最多 4 MB）。");
            }
        });
    }
    @Override public void onBackPressed() {
        web.evaluateJavascript("window.appBack && appBack()", consumed -> {
            if (!"true".equals(consumed)) moveTaskToBack(true);
        });
    }
    @Override protected void onDestroy() {
        foreground = false;
        requesting = false;
        generation++;
        VisitService.detach(trailChanged);
        voice.destroy();
        bills.destroy();
        io.shutdownNow();
        way.stop();
        offers.login.end();
        publicPrices.clear();
        network.shutdownNow();
        album.shutdown();
        roll.close();
        vision.shutdownNow();
        web.removeJavascriptInterface("Host");
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
