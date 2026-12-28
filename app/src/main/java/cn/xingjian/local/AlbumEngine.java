package cn.xingjian.local;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.os.CancellationSignal;
import android.os.OperationCanceledException;
import android.os.SystemClock;
import android.util.AtomicFile;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;

/**
 * One job = one ordered writer. Look ahead at most eight metadata records on two
 * readers, decode one image at a time, reuse one inference session. No bitmap
 * queue, no large Binder payload, no permanent original-file grants.
 */
final class AlbumEngine {
    static final int LOOKAHEAD=8;
    final String id;
    private final Context context;
    private final PostPhotos photos;
    private final AtomicFile journal;
    private final AlbumSource.Options options;
    private final Consumer<String> notify;
    private final CancellationSignal cancel=new CancellationSignal();
    private final FramePrint.Index matches=new FramePrint.Index();
    private final ArrayList<AlbumRules.Shot> shots=new ArrayList<>();
    private final ArrayDeque<Future<AlbumSource.Read>> pending=new ArrayDeque<>();
    private final Set<AlbumSource.Read> open=new HashSet<>();
    private final ExecutorService readers=Executors.newFixedThreadPool(2);
    private final long started=SystemClock.elapsedRealtime();
    private final Map<String,Integer> count=new LinkedHashMap<>();
    private long sentAt;
    private boolean visible=true;
    private int remaining;
    private String stopReason="";
    private SceneReader model;
    private boolean modelFailed;
    private VisitAtlas atlas;
    private AlbumIndex cache;
    private final ByteArrayOutputStream encoded=new ByteArrayOutputStream(64000);

    AlbumEngine(Context app,PostPhotos photos,AtomicFile file,String job,AlbumSource.Options opt,Consumer<String> callback){
        context=app.getApplicationContext();this.photos=photos;journal=file;id=job;options=opt;notify=callback;
    }
    synchronized void visibility(boolean on){visible=on;notifyAll();}
    void abort(){
        cancel.cancel();
        visibility(true);
        closePending();
    }
    private void closePending(){
        synchronized(open){
            for(AlbumSource.Read r:open)r.close();
            open.clear();
        }
    }
    private synchronized void checkpoint(){
        while(!visible&&!cancel.isCanceled()){
            try{wait();}catch(InterruptedException e){throw new OperationCanceledException();}
        }
        cancel.throwIfCanceled();
    }
    private void checkAccess(){
        checkpoint();
        if(!AlbumSource.allowed(context))throw new SecurityException();
    }
    private void inc(String key){count.put(key,count.getOrDefault(key,0)+1);}
    private JSONObject report(String phase)throws Exception{
        return new JSONObject().put("job",id).put("phase",phase).put("counts",new JSONObject(count))
                .put("model",!options.smart()?"off":modelFailed?"error":model==null?"idle":"ready")
                .put("kept",shots.size()).put("limit",stopReason)
                .put("elapsed",SystemClock.elapsedRealtime()-started);
    }
    private void progress(String phase)throws Exception{
        long t=SystemClock.elapsedRealtime();
        if(t-sentAt<275)return;
        sentAt=t;
        checkAccess();
        notify.accept(report(phase).toString());
    }
    private String result()throws Exception{
        checkAccess();
        JSONArray batches=new JSONArray();
        for(AlbumRules.Day g:AlbumRules.group(shots)){
            JSONArray ids=new JSONArray();
            for(AlbumRules.Shot p:g.shots)
                ids.put(new JSONArray().put(p.id).put(p.theme).put(p.quality).put(p.hour));
            batches.put(new JSONObject().put("city",g.city).put("date",g.date)
                    .put("stay",g.stayed).put("stationEdge",g.stationEdge).put("shots",ids));
        }
        return report("done").put("groups",batches).toString();
    }
    String run()throws Exception{
        List<AlbumSource.Table> tables=new ArrayList<>();
        try{
            checkAccess();
            Map<String,String> saved;
            synchronized(MainActivity.FILE_LOCK){saved=PostPhotos.dates(journal);}
            remaining=AlbumRules.MAX_PHOTOS-saved.size();
            if(remaining<=0){stopReason="capacity";return result();}
            progress("opening");
            int total=0;
            for(String vol:AlbumSource.Table.volumes(context)){
                checkpoint();
                try{
                    AlbumSource.Table table=new AlbumSource.Table(context,vol,cancel);
                    tables.add(table);total+=table.size;
                }catch(IOException|IllegalArgumentException unmounted){inc("volumes");}
            }
            if(tables.isEmpty())throw new IOException("No available collection");
            count.put("total",total);
            if(total==0)return result();
            try(AlbumIndex index=new AlbumIndex(context,saved.keySet())){
                cache=index;
                sentAt=0;
                progress("scanning");
                try{
                    for(AlbumSource.Table table:tables){
                        AlbumSource.Row row;
                        while(stopReason.isEmpty()&&(row=table.next())!=null){
                            checkpoint();
                            String known=cache.hit(row.key());
                            if(!known.isEmpty()){
                                inc("cache");inc(known.length()==32?"duplicate":known);inc("seen");
                                progress("scanning");continue;
                            }
                            // A full incremental hit must not allocate the world grid, rebuild
                            // fingerprints, touch a bitmap or initialize the interpreter.
                            if(atlas==null){
                                progress("opening");
                                try(InputStream cities=context.getAssets().open("visit.idx");
                                    InputStream ports=context.getAssets().open("transfer.idx");
                                    InputStream rail=context.getAssets().open("rail.csv")){
                                    atlas=new VisitAtlas(cities,ports,rail);
                                }
                                prepare(saved);sentAt=0;
                            }
                            submit(row);
                            if(pending.size()>=LOOKAHEAD)take();
                        }
                        if(!stopReason.isEmpty())break;
                    }
                    while(!pending.isEmpty()&&stopReason.isEmpty())take();
                }catch(PostPhotos.SpaceLow low){stopReason="space";}
            }
            return result();
        }finally{
            try{for(AlbumSource.Table table:tables)table.close();}
            finally{
                cancel.cancel();
                readers.shutdownNow();closePending();
                if(model!=null)model.close();
                shots.clear();
            }
        }
    }
    private void submit(AlbumSource.Row row){
        pending.addLast(readers.submit(()->{
            checkpoint();
            AlbumSource.Read r=AlbumSource.inspect(context.getContentResolver(),row,options,atlas,cancel);
            synchronized(open){
                if(cancel.isCanceled()){r.close();throw new OperationCanceledException();}
                if(r.stream!=null)open.add(r);
            }
            return r;
        }));
    }
    private void take()throws Exception{
        AlbumSource.Read r;
        try{r=pending.removeFirst().get();}
        catch(ExecutionException failed){
            if(failed.getCause() instanceof SecurityException)throw new SecurityException();
            throw failed;
        }
        synchronized(open){open.remove(r);}
        try(r){
            checkpoint();
            if(!r.reason.isEmpty()){
                inc(r.reason);
                // Only context-independent failures can be skipped on a second run.
                // Filtering dates, excluding home, permission failures and read errors can change.
                // Hub changes are migrated in AlbumIndex. Other exclusions follow the atlas
                // version in the key. A changed photo gets a new generation.
                switch(r.reason){
                    case AlbumSource.GPS,AlbumSource.DATE,AlbumSource.LARGE,
                         AlbumSource.HUB,AlbumSource.AREA,AlbumSource.FAST -> cache.remember(r.row.key(),r.reason);
                }
            }else{
                String prior=matches.exact(r.raw);
                if(prior!=null)duplicate(r,prior,false);
                else process(r);
            }
        }catch(PostPhotos.SpaceLow low){throw low;}
        catch(IOException|IllegalArgumentException|OutOfMemoryError invalid){inc("failed");}
        inc("seen");progress("scanning");
        if(shots.size()>=remaining&&count.get("seen")<count.get("total"))stopReason="capacity";
    }

    private void duplicate(AlbumSource.Read r,String earlier,boolean similar){
        inc("duplicate");
        if(similar)inc("similar");
        cache.remember(r.row.key(),earlier);
    }
    private int[] scratch;
    private int[] square(Bitmap src){
        if(scratch==null)scratch=new int[420*420];
        int w=src.getWidth(),h=src.getHeight();
        if(w<1||h<1||w>420||h>420)throw new IllegalArgumentException();
        src.getPixels(scratch,0,w,0,0,w,h);
        return FramePrint.pool(scratch,w,h);
    }
    private byte[] thumbnail(String key)throws IOException{
        File file=photos.thumbnail(key);
        long n=file.length();if(n<=0||n>2<<20)throw new IOException();
        try(DataInputStream in=new DataInputStream(new FileInputStream(file))){
            byte[] bytes=new byte[(int)n];in.readFully(bytes);return bytes;
        }
    }
    private static Bitmap decode(byte[] jpg)throws IOException{
        Bitmap b=BitmapFactory.decodeByteArray(jpg,0,jpg.length);
        if(b==null)throw new IOException("Missing preview");
        return b;
    }
    private boolean verify(int[] pixels,String id){
        try{
            Bitmap preview=decode(thumbnail(id));
            try{return FramePrint.samePixels(pixels,square(preview));}
            finally{preview.recycle();}
        }catch(IOException|RuntimeException ignored){return false;}
    }
    // Bootstrap older manually added or ZIP-restored photos once, using only
    // private thumbnails. Re-opening the external album is never necessary.
    private void prepare(Map<String,String> saved)throws Exception{
        Set<String> missing=new LinkedHashSet<>(saved.keySet());
        cache.load(saved,matches,missing);
        count.put("baseline",missing.size());
        for(String id:missing){
            checkpoint();
            try{
                byte[] jpg=thumbnail(id);
                Bitmap b=decode(jpg);
                try{
                    FramePrint sig=FramePrint.from(square(b),b.getWidth(),b.getHeight());
                    String thumb=AlbumSource.hash(jpg);
                    matches.add(id,saved.get(id),0,"",thumb,sig);
                    cache.signature(id,"",thumb,sig);
                }finally{b.recycle();}
            }catch(IOException ignored){inc("unavailable");}
            inc("indexed");progress("indexing");
        }
    }
    private int label(Bitmap preview){
        if(!options.smart()||modelFailed)return 0;
        try{
            if(model==null)model=new SceneReader(context);
            int theme=model.classify(preview);
            inc("inferred");
            if(theme>0)inc("tagged");
            return theme;
        }catch(IOException|RuntimeException|LinkageError|OutOfMemoryError badModel){
            modelFailed=true;
            if(model!=null){model.close();model=null;}
            return 0;
        }
    }
    private void process(AlbumSource.Read r)throws IOException{
        Matrix orient=new Matrix();
        Bitmap src=r.decode(orient);
        try{
            Bitmap preview=PostPhotos.resize(src,orient,420);
            try{
                encoded.reset();
                if(!preview.compress(Bitmap.CompressFormat.JPEG,82,encoded))throw new IOException();
            }finally{preview.recycle();}
            byte[] jpg=encoded.toByteArray();
            String thumb=AlbumSource.hash(jpg),day=r.time.toLocalDate().toString();
            String prior=matches.exact(thumb);
            if(prior!=null){duplicate(r,prior,false);return;}
            Bitmap reduced=decode(jpg);
            try{
                int[] pixels=square(reduced);
                FramePrint sig=FramePrint.from(pixels,reduced.getWidth(),reduced.getHeight());
                long sec=r.time.toEpochSecond(java.time.ZoneOffset.UTC);
                String near=matches.reencoded(day,sec,sig,k->verify(pixels,k));
                if(near!=null){duplicate(r,near,true);return;}
                checkpoint();
                int theme=label(reduced);
                String key=photos.stage(id,src,orient,jpg);
                shots.add(new AlbumRules.Shot(key,r.city,r.time,r.x,r.y,theme,sig.clarity,r.stationEdge));
                matches.add(key,day,sec,r.raw,thumb,sig);
                cache.signature(key,r.raw,thumb,sig);
                cache.remember(r.row.key(),key);
            }finally{reduced.recycle();}
        }finally{src.recycle();}
    }
}
