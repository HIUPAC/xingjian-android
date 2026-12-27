package cn.xingjian.local;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import androidx.core.content.FileProvider;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.function.*;

/** Only local, user-selected documents. The only network branch is behind the native
 * one-image preview, never automatic, and separate from chat, orders and exports. */
final class BillCapture {
    private static final int CAMERA=31, IMAGES=32, TABLE=33, PDF=34;
    private static final int MAX=8;
    private static final String AUTH="cn.xingjian.local.bill-camera";
    private final Activity a;
    private final ExecutorService vision,network;
    private final SecureMiMo model;
    private final BiConsumer<String,String> send;
    private final BooleanSupplier visible;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private volatile int generation=0;
    private File capture;
    private Uri output;
    private int activePicker;
    private boolean thinking;
    private volatile boolean closed;
    private final Map<Integer,byte[]> previews=new HashMap<>();

    BillCapture(Activity context,ExecutorService ocr,ExecutorService net,SecureMiMo ai,
            BiConsumer<String,String> callback,BooleanSupplier active){
        a=context;vision=ocr;network=net;model=ai;send=callback;visible=active;
        // A camera file may have survived a process death. It is never reused.
        File[] previous=folder().listFiles(f->f.getName().matches("scan-[0-9]+\\.jpg"));
        if(previous!=null)for(File f:previous)f.delete();
    }
    private File folder(){return new File(a.getCacheDir(),"bill-camera");}
    private void cleanup(){
        if(output!=null){
            try{a.revokeUriPermission(output,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);}
            catch(RuntimeException ignored){}
            output=null;
        }
        if(capture!=null){capture.delete();capture=null;}
    }
    void pick(String mode){
        if(closed||activePicker!=0)return;
        try{
            Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_LOCAL_ONLY,true);
            switch(mode){
                case "camera" -> {
                    File folder=folder();
                    if(!folder.isDirectory()&&!folder.mkdirs())throw new IOException();
                    capture=File.createTempFile("scan-",".jpg",folder);
                    output=FileProvider.getUriForFile(a,AUTH,capture);
                    activePicker=CAMERA;
                    i=new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT,output)
                        .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION|Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    i.setClipData(ClipData.newRawUri("账单照片",output));
                }
                case "photos" -> {activePicker=IMAGES;i.setType("image/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);}
                case "pdf" -> {activePicker=PDF;i.setType("application/pdf");}
                case "table" -> {activePicker=TABLE;i.setType("*/*");}
                default -> {return;}
            }
            a.startActivityForResult(i,activePicker);
        }catch(IOException|RuntimeException failure){
            activePicker=0;cleanup();
            send.accept("billError","camera".equals(mode)?"无法打开系统相机，请先拍照后从相册选择。":"请使用设备的文件选择器打开账单。");
        }
    }
    boolean result(int code,int status,Intent intent){
        if(code<CAMERA||code>PDF)return false;
        if(code!=activePicker||closed)return true;
        activePicker=0;
        if(status!=Activity.RESULT_OK){cleanup();return true;}
        try{
            if(code==CAMERA){
                if(capture==null||capture.length()==0||output==null)throw new IOException();
                File file=capture;Uri saved=output;capture=null;cleanup();
                start(Collections.singletonList(saved),code,file);
                return true;
            }
            if(intent==null)throw new IOException();
            List<Uri> uris=new ArrayList<>();
            ClipData clips=intent.getClipData();
            if(clips!=null&&code==IMAGES){
                for(int i=0;i<clips.getItemCount()&&i<=MAX;i++)uris.add(clips.getItemAt(i).getUri());
            }else uris.add(intent.getData());
            start(uris,code,null);
        }catch(Exception bad){cleanup();send.accept("billError","读取照片或文件失败，请重新选择。");}
        return true;
    }
    void shared(List<Uri> uris){start(uris,IMAGES,null);}
    private void start(List<Uri> files,int code,File temp){
        if(files==null||files.isEmpty()||files.size()>MAX){send.accept("billError","一次请选择 1 至 8 张账单照片。");return;}
        for(Uri uri:files)if(uri==null||!"content".equals(uri.getScheme())||code!=CAMERA&&AUTH.equals(uri.getAuthority())){
            send.accept("billError","请选择相册或文件管理器中的凭证。");return;
        }
        reset();
        int session=generation;
        send.accept("billStart",Integer.toString(session));
        vision.execute(()->{
            if(!current(session)){if(temp!=null)temp.delete();return;}
            try{
                JSONObject payload;
                if(code==TABLE){
                    try(InputStream input=a.getContentResolver().openInputStream(files.get(0))){
                        payload=BillTable.read(input);
                    }
                }else{
                    JSONArray pages=new JSONArray();
                    if(code==PDF)BillPdf.read(a,files.get(0),data->page(session,pages,null,data));
                    else for(Uri file:files){
                        if(!current(session))return;
                        page(session,pages,file,null);
                    }
                    payload=new JSONObject().put("pages",pages);
                }
                result(session,"billBatch",payload.put("id",session).toString());
            }catch(BillTable.Problem|BillPdf.Problem e){result(session,"billError",e.getMessage());}
            catch(Exception|LinkageError|OutOfMemoryError e){
                result(session,"billError",code==PDF?"无法读取 PDF，请另存无密码的 PDF 或选择发票截图。":"文件读取失败，请解压后选择 CSV / XLSX 或使用清晰的照片。");
            }finally{if(temp!=null)temp.delete();}
        });
    }
    private void page(int session,JSONArray pages,Uri image,byte[] rendered){
        if(!current(session))return;
        int index=pages.length();
        JSONObject obj=new JSONObject();
        String text="",issue="";
        try{
            text=ScreenshotOcr.read(a,image,rendered,bytes->remember(session,index,bytes));
        }catch(ScreenshotOcr.Problem problem){issue=problem.getMessage();}
        catch(Exception|LinkageError|OutOfMemoryError e){issue="本机没有识别到清晰的文字。";}
        try{
            obj.put("text",text).put("error",issue).put("preview",has(session,index));
        }catch(JSONException ignored){}
        pages.put(obj);
    }
    private boolean current(int session){return !closed&&session==generation;}
    private synchronized boolean has(int session,int index){return current(session)&&previews.containsKey(index);}
    private synchronized void remember(int session,int slot,byte[] photo){
        if(!current(session)){Arrays.fill(photo,(byte)0);return;}
        previews.put(slot,photo);
    }
    private synchronized byte[] copy(int session,int slot){
        return has(session,slot)?previews.get(slot).clone():null;
    }
    private void result(int id,String kind,String json){
        handler.post(()->{
            if(!current(id))return;
            send.accept(kind,json);
            if("billError".equals(kind))reset();
            else if("billBatch".equals(kind))handler.postDelayed(()->forget(id),15*60_000L);
        });
    }
    synchronized void reset(){
        generation++;
        for(byte[] raw:previews.values())Arrays.fill(raw,(byte)0);
        previews.clear();thinking=false;
        handler.removeCallbacksAndMessages(null);
    }
    void forget(int session){if(current(session))reset();}
    void destroy(){closed=true;reset();cleanup();}
    private void hint(String s){send.accept("billHint",s);}
    void preview(int session,int index,boolean ai){
        if(thinking){hint("请先等当前照片识别完成。");return;}
        if(!has(session,index)){hint("图片预览已过期，请重新选择。");return;}
        if(ai&&!model.configured()){hint("请先在「我的」配置小米 MiMo。也可以继续使用本机识别。");return;}
        vision.execute(()->{
            byte[] image=copy(session,index);
            if(image==null)return;
            Bitmap photo=null;
            try{photo=BitmapFactory.decodeByteArray(image,0,image.length);}
            catch(RuntimeException|OutOfMemoryError ignored){}
            finally{Arrays.fill(image,(byte)0);}
            Bitmap bitmap=photo;
            a.runOnUiThread(()->{
                if(!current(session)||!visible.getAsBoolean()){if(bitmap!=null)bitmap.recycle();return;}
                if(bitmap==null){hint("暂时无法预览，请重新拍摄。");return;}
                try{
                    BillPreview.show(a,bitmap,ai,model.model(),masks->recognize(session,index,masks));
                }catch(RuntimeException bad){bitmap.recycle();hint("请回到行笺再试。");}
            });
        });
    }
    private void recognize(int session,int index,ArrayList<Rect> masks){
        if(thinking||!current(session))return;
        thinking=true;
        send.accept("billThinking",Integer.toString(index));
        long now=SystemClock.elapsedRealtime();
        // An AlertDialog briefly owns window focus; wait only for the original Activity.
        resume(session,index,masks,now);
    }
    private void resume(int session,int index,ArrayList<Rect> masks,long now){
        if(!current(session))return;
        if(!visible.getAsBoolean()){
            if(SystemClock.elapsedRealtime()-now<1500)handler.postDelayed(()->resume(session,index,masks,now),60);
            else {thinking=false;send.accept("billVisionError","当前不在前台，未发送照片。");}
            return;
        }
        network.execute(()->{
            String kind="billVisionError",message="未能完成图片识别。可保留本机结果或手动修订。";
            byte[] source=copy(session,index),safe=null;
            try{
                if(source==null)return;
                safe=BillPreview.redact(source,masks);
                if(!current(session))return;
                if(!visible.getAsBoolean()||SystemClock.elapsedRealtime()-now>6000)message="应用不在前台或处理时间过长，未发送照片。";
                else{
                    String result=model.bill(safe);
                    message=new JSONObject().put("id",session).put("index",index).put("text",result).toString();
                    kind="billVision";
                }
            }catch(SecureMiMo.UserError error){message=error.getMessage();}
            catch(Exception|OutOfMemoryError ignored){}
            finally{
                if(source!=null)Arrays.fill(source,(byte)0);
                if(safe!=null&&safe!=source)Arrays.fill(safe,(byte)0);
            }
            String event=kind,payload=message;
            handler.post(()->{
                if(current(session)){
                    thinking=false;
                    send.accept(event,payload);
                }
            });
        });
    }
}
