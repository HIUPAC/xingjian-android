package cn.xingjian.local;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.net.Uri;
import android.util.AtomicFile;
import android.webkit.WebResourceResponse;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/**
 * Private journal pictures, separate from the 4 MB metadata store. Only opaque local IDs
 * can reach WebView; no document grants, paths, original files or EXIF survive an import.
 */
final class PostPhotos {
    private static final int MAX_JPEG=2<<20, MAX_JSON=4<<20, MAX_ITEMS=AlbumRules.MAX_PHOTOS;
    // Shared across all journal writes, sweeps and thumbnail requests.
    private static final Pattern PHOTO_ID=Pattern.compile("[a-f0-9]{32}");
    private static final Pattern LOCAL_FILE=Pattern.compile("[0-9a-f]{32}(-s)?\\.jpg");
    private static final Pattern ROUTE=Pattern.compile("memory/"+LOCAL_FILE.pattern());
    private static final Pattern IN_ZIP=Pattern.compile("photos/[0-9a-f]{32}\\.jpg");
    private final File dir;
    private final Map<String,Set<String>> pending=new HashMap<>();

    PostPhotos(Context app) {
        dir=new File(app.getNoBackupFilesDir(),"postbook");
    }
    static String uid(){return UUID.randomUUID().toString().replace("-","");}
    private static boolean id(String s){return s!=null&&PHOTO_ID.matcher(s).matches();}
    private File file(String key,boolean small) throws IOException {
        if(!id(key))throw new IOException();
        return new File(dir,key+(small?"-s.jpg":".jpg"));
    }

    WebResourceResponse image(String name) {
        if(!ROUTE.matcher(name).matches())return null;
        try {
            InputStream data=new FileInputStream(file(name.substring(7,39),name.endsWith("-s.jpg")));
            WebResourceResponse result=new WebResourceResponse("image/jpeg",null,data);
            result.setResponseHeaders(Collections.singletonMap("Cache-Control","no-store"));
            return result;
        } catch(IOException unavailable){return null;}
    }
    static Bitmap resize(Bitmap source, Matrix matrix, int edge) {
        RectF bounds=new RectF(0,0,source.getWidth(),source.getHeight());
        Matrix transform=new Matrix(matrix);
        transform.mapRect(bounds);
        float scale=Math.min(1f,edge/Math.max(bounds.width(),bounds.height()));
        transform.postTranslate(-bounds.left,-bounds.top);
        transform.postScale(scale,scale);
        int w=Math.max(1,Math.round(bounds.width()*scale)),h=Math.max(1,Math.round(bounds.height()*scale));
        Bitmap resized=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888);
        try {
            Canvas canvas=new Canvas(resized);
            canvas.drawColor(Color.WHITE);
            canvas.drawBitmap(source,transform,new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG));
            return resized;
        } catch(RuntimeException|Error failure){resized.recycle();throw failure;}
    }
    private static void render(Bitmap source, Matrix matrix, int edge, File dest) throws IOException {
        Bitmap resized=resize(source,matrix,edge);
        try {
            try (FileOutputStream stream=new FileOutputStream(dest)) {
                if(!resized.compress(Bitmap.CompressFormat.JPEG,edge>600?87:82,stream))
                    throw new IOException();
                stream.getFD().sync();
            }
            if(dest.length()==0||dest.length()>MAX_JPEG)throw new IOException();
        } finally {resized.recycle();}
    }
    File thumbnail(String key) throws IOException {return file(key,true);}
    static final class SpaceLow extends IOException {}
    void reserve() throws IOException {
        if(!dir.isDirectory()&&!dir.mkdirs()&&!dir.isDirectory())throw new IOException();
        if(new android.os.StatFs(dir.getAbsolutePath()).getAvailableBytes()<(32L<<20))throw new SpaceLow();
    }
    // Album scan has already made the oriented JPEG thumbnail for visual de-duplication.
    String stage(String job,Bitmap src,Matrix matrix,byte[] thumbnail)throws IOException{
        reserve();
        if(thumbnail.length==0||thumbnail.length>MAX_JPEG)throw new IOException();
        String key=uid();boolean ok=false;
        try{
            render(src,matrix,1600,file(key,false));
            try(FileOutputStream out=new FileOutputStream(file(key,true))){
                out.write(thumbnail);
                out.getFD().sync();
            }
            synchronized(pending){pending.computeIfAbsent(job,k->new HashSet<>()).add(key);}
            ok=true;return key;
        }finally{if(!ok)delete(key);}
    }
    private void delete(String key) {
        try {file(key,true).delete(); file(key,false).delete();} catch(IOException ignored){}
    }
    String add(String job,byte[] bytes) throws IOException {
        if(!dir.isDirectory()&&!dir.mkdirs()&&!dir.isDirectory())throw new IOException();
        // Keep a reserve for the journal and never request eviction of other apps' caches.
        if(new android.os.StatFs(dir.getAbsolutePath()).getAvailableBytes()<(16L<<20))throw new IOException();
        String key=uid();
        Matrix matrix=new Matrix();
        Bitmap src=LocalPortrait.decode(bytes,matrix,1600);
        boolean ok=false;
        try {
            render(src,matrix,1600,file(key,false));
            render(src,matrix,420,file(key,true));
            synchronized(pending){pending.computeIfAbsent(job,k->new HashSet<>()).add(key);}
            ok=true;
            return key;
        } finally {
            src.recycle();
            if(!ok)delete(key);
        }
    }
    // The JSON list is the manifest. Limit work even for an untrusted backup.
    static Set<String> refs(JSONObject data) throws JSONException,IOException {
        Set<String> out=new LinkedHashSet<>();
        if(!data.has("passport"))return out;
        JSONArray all=data.getJSONArray("passport");
        if(all.length()>3000)throw new IOException();
        for(int i=0;i<all.length();i++) {
            JSONArray pics=all.getJSONObject(i).getJSONArray("photos");
            if(pics.length()>9)throw new IOException();
            for(int p=0;p<pics.length();p++){
                String key=pics.getString(p);
                if(!id(key)||!out.add(key)||out.size()>MAX_ITEMS)throw new IOException();
            }
        }
        return out;
    }
    static Map<String,String> dates(AtomicFile journal) throws Exception {
        Map<String,String> result=new HashMap<>();
        if(!journal.getBaseFile().exists())return result;
        JSONObject data=new JSONObject(new String(journal.readFully(),StandardCharsets.UTF_8));
        JSONArray all=data.optJSONArray("passport");
        if(all!=null)for(int i=0;i<all.length();i++){
            JSONObject entry=all.getJSONObject(i);
            JSONArray pics=entry.getJSONArray("photos");
            for(int k=0;k<pics.length();k++)result.put(pics.getString(k),entry.getString("date"));
        }
        return result;
    }
    private static Set<String> saved(AtomicFile journal) throws Exception {
        if(!journal.getBaseFile().exists())return Collections.emptySet();
        return refs(new JSONObject(new String(journal.readFully(),StandardCharsets.UTF_8)));
    }
    // Run with the same lock as AtomicFile. No deletion if the journal cannot be read.
    Set<String> release(String job, AtomicFile journal) {
        try {
            Set<String> saved=saved(journal),staged;
            synchronized(pending){staged=pending.remove(job);}
            if(staged!=null){
                staged.removeAll(saved);
                for(String key:staged)delete(key);
                return staged;
            }
        } catch(Exception ignored){}
        return Collections.emptySet();
    }
    void sweep(AtomicFile journal){
        if(!dir.isDirectory())return;
        try{
            Set<String> saved=saved(journal);
            File[] files=dir.listFiles();
            long cutoff=System.currentTimeMillis()-86400000L;
            if(files!=null)for(File f:files){
                String name=f.getName();
                if(LOCAL_FILE.matcher(name).matches()&&!saved.contains(name.substring(0,32))&&
                        f.lastModified()<cutoff)f.delete();
            }
        }catch(Exception ignored){}
    }
    void afterCommit(Set<String> before,Set<String> after){
        for(String key:before)if(!after.contains(key))delete(key);
    }
    // Build a portable backup from the exact committed revision, never arbitrary JS paths.
    void exportTo(String raw,OutputStream target) throws Exception {
        Set<String> keys=refs(new JSONObject(raw));
        try(ZipOutputStream zip=new ZipOutputStream(new BufferedOutputStream(target))){
            zip.putNextEntry(new ZipEntry("journeys.json"));
            zip.write(raw.getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
            byte[] buf=new byte[32768];
            for(String key:keys){
                File photo=file(key,false);
                if(photo.length()<=0||photo.length()>MAX_JPEG)throw new IOException();
                zip.putNextEntry(new ZipEntry("photos/"+key+".jpg"));
                try(FileInputStream in=new FileInputStream(photo)){
                    int n;
                    while((n=in.read(buf))!=-1)zip.write(buf,0,n);
                }
                zip.closeEntry();
            }
        }
    }
    private static byte[] limited(InputStream in,int limit) throws IOException {
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        byte[] buf=new byte[16384];
        int n;
        while((n=in.read(buf))!=-1){
            if(n>limit-bytes.size()||Thread.currentThread().isInterrupted())throw new IOException();
            bytes.write(buf,0,n);
        }
        return bytes.toByteArray();
    }
    // A ZIP may only supply its own named attachments. Validate every name, decode
    // and assign new random IDs before handing an isolated draft back to the page.
    String restore(String job,InputStream source) throws Exception {
        try(ZipInputStream zip=new ZipInputStream(new BufferedInputStream(source))){
            ZipEntry first=zip.getNextEntry();
            if(first==null||!"journeys.json".equals(first.getName()))throw new IOException();
            JSONObject data=new JSONObject(new String(limited(zip,MAX_JSON),StandardCharsets.UTF_8));
            if(!"xingjian-2".equals(data.optString("format")))throw new IOException();
            Set<String> need=refs(data);
            Map<String,String> map=new HashMap<>();
            ZipEntry item;
            while((item=zip.getNextEntry())!=null){
                String name=item.getName();
                if(!IN_ZIP.matcher(name).matches())throw new IOException();
                String old=name.substring(7,39);
                if(!need.remove(old))throw new IOException();
                byte[] bytes=limited(zip,MAX_JPEG);
                if(bytes.length<4||(bytes[0]&255)!=255||(bytes[1]&255)!=216)throw new IOException();
                map.put(old,add(job,bytes));
            }
            if(!need.isEmpty())throw new IOException();
            JSONArray all=data.optJSONArray("passport");
            if(all!=null)for(int i=0;i<all.length();i++){
                JSONObject e=all.getJSONObject(i);
                JSONArray pics=e.getJSONArray("photos");
                for(int n=0;n<pics.length();n++)pics.put(n,map.get(pics.getString(n)));
                if(e.has("cover"))e.put("cover",map.get(e.optString("cover")));
            }
            return data.toString();
        }
    }
}
