package cn.xingjian.local;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.OperationCanceledException;
import android.os.SystemClock;
import android.util.AtomicFile;
import android.util.Base64;

import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.time.LocalDate;
import java.util.Collection;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BiConsumer;

/** Activity-scoped opt-in. A granted permission alone never starts another scan. */
final class AlbumController {
    static final int REQUEST=2306;
    private final Activity app;
    private final PostPhotos photos;
    private final AtomicFile journal;
    private final BiConsumer<String,String> result;
    private final ExecutorService lane=Executors.newSingleThreadExecutor();
    private boolean visible,closed,asking;
    private long requestedAt;
    private String active;
    private AlbumSource.Options options;
    private AlbumEngine running;

    AlbumController(Activity a,PostPhotos store,AtomicFile data,BiConsumer<String,String> callback){
        app=a;photos=store;journal=data;result=callback;
        lane.execute(()->{
            File[] files=outbox().listFiles();
            if(files!=null)for(File f:files)if(f.getName().matches("[a-f0-9]{32}\\.jpg")&&
                f.lastModified()<System.currentTimeMillis()-86400000L)f.delete();
        });
    }
    String access(){
        return "{\"access\":\""+AlbumSource.access(app)+"\",\"gps\":"+AlbumSource.metadata(app)+"}";
    }
    private void screen(){
        // Do not acquire a wake lock or run location in the background.
        app.getWindow().getDecorView().setKeepScreenOn(visible&&!closed&&running!=null);
    }
    void visible(boolean on){
        visible=on;screen();
        if(running!=null)running.visibility(on);
        if(on){
            resume();
            result.accept("rollAccess",access());
        }
    }
    private void error(String id,String message){
        if(id.equals(active))release(id);
        result.accept("roll","{\"phase\":\"error\",\"job\":"+JSONObject.quote(id)+",\"message\":"+JSONObject.quote(message)+"}");
    }
    void begin(String id,String from,String to,String omit,boolean smart,boolean reselect){
        if(closed||id==null||!id.matches("[a-z0-9_]{1,72}"))return;
        if(active!=null||asking){if(!id.equals(active))error(id,"还有照片正在整理。");return;}
        active=id;requestedAt=SystemClock.elapsedRealtime();
        try{
            LocalDate start=LocalDate.parse(from),end=LocalDate.parse(to);
            if(start.isBefore(LocalDate.of(1900,1,1))||end.isBefore(start)||end.isAfter(LocalDate.now())
                    ||omit==null||omit.length()>32)throw new IllegalArgumentException();
            options=new AlbumSource.Options(start,end,omit,smart);
            if(!AlbumSource.allowed(app)||reselect&&"selected".equals(AlbumSource.access(app))){
                asking=true;
                app.requestPermissions(AlbumSource.permissions(),REQUEST);
            }else resume();
        }catch(RuntimeException invalid){
            asking=false;error(id,"无法开始。请检查日期和相册权限。");
        }
    }
    void permissionResult(){
        if(!asking)return;
        asking=false;
        result.accept("rollAccess",access());
        if(active==null)return;
        if("none".equals(AlbumSource.access(app)))error(active,"未获得相册权限。可以只允许部分照片，也可以继续手动补记。");
        else if(!AlbumSource.metadata(app))error(active,"没有获得照片中的位置信息。允许读取原始照片位置后再试，不需要开启实时定位。");
        else resume();
    }
    private void resume(){
        if(!visible||closed||active==null||asking||options==null||running!=null)return;
        if(!AlbumSource.allowed(app)||SystemClock.elapsedRealtime()-requestedAt>180000L){
            error(active,"本次授权已结束，请重新点击整理。");return;
        }
        AlbumEngine job=new AlbumEngine(app,photos,journal,active,options,msg->result.accept("roll",msg));
        running=job;options=null;screen();
        lane.execute(()->run(job));
    }
    private void run(AlbumEngine job){
        String data=null,reason="";
        try{data=job.run();}
        catch(OperationCanceledException cancelled){reason="已停止整理。";}
        catch(SecurityException revoked){reason="照片访问范围已变化。请重新授权后再整理。";}
        catch(android.database.sqlite.SQLiteException broken){reason="本机索引不可用，请检查空间或清除扫描索引后重试。";}
        catch(Exception|OutOfMemoryError failure){reason="未能完成本次整理，请检查可用空间并缩小日期范围。";}
        String json=data,problem=reason;
        app.runOnUiThread(()->{
            if(closed||running!=job||!job.id.equals(active))return;
            running=null;screen();
            if(json==null)error(job.id,problem);
            else if(!AlbumSource.allowed(app))error(job.id,"相册权限已关闭，本次未加入照片。");
            else result.accept("roll",json);
        });
    }
    // The page owns the existing revisioned AtomicFile writer. Only release staged
    // images AFTER it has committed the selected IDs (or cancelled).
    void release(String id){
        if(id==null||!id.equals(active))return;
        active=null;options=null;
        if(running!=null){running.abort();running=null;screen();}
        lane.execute(()->{
            Set<String> dropped;
            synchronized(MainActivity.FILE_LOCK){dropped=photos.release(id,journal);}
            AlbumIndex.forget(app,dropped);
        });
    }
    void forget(Collection<String> ids){
        try{if(!ids.isEmpty())lane.execute(()->AlbumIndex.forget(app,ids));}
        catch(java.util.concurrent.RejectedExecutionException closed){/* pruned at the next scan */}
    }
    void reset(){
        release(active);
    }
    void close(){
        closed=true;reset();lane.shutdown();
    }
    void clear(){
        if(closed||active!=null)return;
        lane.execute(()->{
            boolean ok;
            try{ok=AlbumIndex.clear(app);}catch(RuntimeException e){ok=false;}
            result.accept("rollCleared",ok?"已清除扫描索引。照片与记忆已保留。":"暂时无法清除索引，请稍后再试。");
        });
    }

    private File outbox(){return new File(app.getCacheDir(),"postcards");}
    // No album URI is accepted. Re-encode the exact preview as a single metadata-free
    // JPEG. Opening the system chooser is a separate, explicit user action.
    void share(String base64){
        if(closed||base64==null||base64.length()>4*1024*1024)return;
        lane.execute(()->{
            File dir=outbox(),file=new File(dir,PostPhotos.uid()+".jpg");
            try{
                if(!dir.isDirectory()&&!dir.mkdirs()&&!dir.isDirectory())throw new java.io.IOException();
                byte[] jpg=Base64.decode(base64,Base64.NO_WRAP);
                BitmapFactory.Options bounds=new BitmapFactory.Options();
                bounds.inJustDecodeBounds=true;
                BitmapFactory.decodeByteArray(jpg,0,jpg.length,bounds);
                if(bounds.outWidth!=1080||bounds.outHeight!=1440||!"image/jpeg".equals(bounds.outMimeType))
                    throw new java.io.IOException();
                Bitmap picture=BitmapFactory.decodeByteArray(jpg,0,jpg.length);
                if(picture==null)throw new java.io.IOException();
                try(FileOutputStream out=new FileOutputStream(file)){
                    if(!picture.compress(Bitmap.CompressFormat.JPEG,95,out))throw new java.io.IOException();
                }finally{picture.recycle();}
                app.runOnUiThread(()->{
                    if(closed||!visible||!app.hasWindowFocus()){file.delete();return;}
                    try{
                        android.net.Uri uri=androidx.core.content.FileProvider.getUriForFile(app,app.getPackageName()+".postcards",file);
                        Intent send=new Intent(Intent.ACTION_SEND).setType("image/jpeg")
                                .putExtra(Intent.EXTRA_STREAM,uri)
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        send.setClipData(android.content.ClipData.newRawUri("行笺明信片",uri));
                        app.startActivity(Intent.createChooser(send,"分享这张明信片"));
                    }catch(RuntimeException unavailable){
                        file.delete();result.accept("rollShared","无法打开系统分享，请尝试保存图片。");
                    }
                });
            }catch(Exception|OutOfMemoryError unavailable){
                file.delete();result.accept("rollShared","未生成图片，请检查可用空间。");
            }
        });
    }
}
