package cn.xingjian.local;

import android.content.ContentResolver;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;

import java.io.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/**
 * Bound to one system document-picker result. Do not expose a path or URI to JS.
 * Spool to an unlinked private file so interrupted rendering cannot leave a
 * readable half-book in Downloads, or keep the whole album in the Java heap.
 */
final class AlbumExport {
    private final Handler timeout=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final Consumer<String> event;
    private final ContentResolver resolver;
    private final File cache;
    private String id="";
    private Uri target;
    private int total;
    private FileOutputStream out;
    private FileInputStream in;
    private AlbumPdf pdf;
    private final Runnable idle=()->submit(()->{if(pdf!=null)end("timeout");});
    private boolean closed;
    AlbumExport(android.content.Context context,Consumer<String> callback){
        event=callback;
        resolver=context.getContentResolver();
        cache=context.getCacheDir();
    }
    private synchronized void submit(Runnable fn){if(!closed)worker.execute(fn);}
    void start(Uri uri,int count){
        submit(()->{
            if(pdf!=null)end("cancel");
            try{
                if(!"content".equals(uri.getScheme())||count<2||count>AlbumPdf.MAX_PAGES)throw new IOException();
                File file=File.createTempFile("book-",".part",cache);
                try{
                    out=new FileOutputStream(file);
                    in=new FileInputStream(file);
                }finally{
                    if(!file.delete())throw new IOException("cannot unlink");
                }
                pdf=new AlbumPdf(new BufferedOutputStream(out,64*1024),count);
                id=PostPhotos.uid();target=uri;total=count;
                request();
            }catch(Exception e){end("failed");}
        });
    }
    private void request(){
        timeout.removeCallbacks(idle);
        timeout.postDelayed(idle,120000L);
        event.accept("page|"+id+"|"+pdf.expected());
    }
    void page(String job,int n,String raw){
        submit(()->{
            if(pdf==null||!id.equals(job))return;
            timeout.removeCallbacks(idle);
            try{
                if(n!=pdf.expected()||raw==null||raw.length()>2800000)throw new IOException();
                byte[] data=Base64.decode(raw,Base64.NO_WRAP);
                BitmapFactory.Options info=new BitmapFactory.Options();
                info.inJustDecodeBounds=true;
                BitmapFactory.decodeByteArray(data,0,data.length,info);
                if(info.outWidth!=AlbumPdf.WIDTH||info.outHeight!=AlbumPdf.HEIGHT||
                    !"image/jpeg".equals(info.outMimeType))throw new IOException();
                pdf.add(n,data);
                if(n+1<total){request();return;}
                pdf.finish();
                event.accept("writing|"+id);
                try(OutputStream dest=resolver.openOutputStream(target,"wt")){
                    if(dest==null)throw new IOException();
                    byte[] buf=new byte[64*1024];
                    for(int r;(r=in.read(buf))!=-1;)dest.write(buf,0,r);
                    dest.flush();
                }
                end("done");
            }catch(Exception e){end("failed");}
        });
    }
    void cancel(String job){
        submit(()->{if(pdf!=null&&(job==null||id.equals(job)))end("cancel");});
    }
    private void end(String result){
        timeout.removeCallbacks(idle);
        if(out!=null)try{out.close();}catch(IOException ignored){}
        if(in!=null)try{in.close();}catch(IOException ignored){}
        in=null;out=null;pdf=null;target=null;
        String former=id;id="";
        if(!result.isEmpty())event.accept(result+"|"+former);
    }
    synchronized void shutdown(){
        if(closed)return;
        closed=true;
        worker.execute(()->end(""));
        worker.shutdown();
    }
}
