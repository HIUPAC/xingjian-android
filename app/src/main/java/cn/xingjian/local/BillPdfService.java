package cn.xingjian.local;

import android.app.Service;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.*;
import java.io.FileOutputStream;

/** Untrusted PDFs render in an isolated UID with no access to app files, network or keys.
 * The session receives only duplicated descriptors to unlinked input/output scratch files. */
public final class BillPdfService extends Service {
    static final int MAX_PAGES=6;
    private HandlerThread worker;
    private Messenger server;
    @Override public void onCreate(){
        super.onCreate();
        worker=new HandlerThread("invoice-page");
        worker.start();
        server=new Messenger(new Handler(worker.getLooper(),this::render));
    }
    @Override public IBinder onBind(Intent intent){return server.getBinder();}
    @Override public void onDestroy(){worker.quitSafely();super.onDestroy();}
    @SuppressWarnings("deprecation")
    private boolean render(Message request){
        int result=0;
        Messenger response=request.replyTo;
        try(ParcelFileDescriptor file=request.getData().getParcelable("pdf");
            ParcelFileDescriptor output=request.getData().getParcelable("page");
            FileOutputStream os=new FileOutputStream(output.getFileDescriptor());
            PdfRenderer pdf=new PdfRenderer(ParcelFileDescriptor.dup(file.getFileDescriptor()))){
            int count=pdf.getPageCount();
            if(count>MAX_PAGES)result=-1;
            else if(request.arg1>=0&&request.arg1<count){
                try(PdfRenderer.Page page=pdf.openPage(request.arg1)){
                    int w=page.getWidth(),h=page.getHeight();
                    if(w<1||h<1||(long)Math.max(w,h)>12L*Math.min(w,h))throw new IllegalArgumentException();
                    float scale=2304f/Math.max(w,h);
                    Bitmap bitmap=Bitmap.createBitmap(Math.round(w*scale),Math.round(h*scale),Bitmap.Config.ARGB_8888);
                    try{
                        bitmap.eraseColor(Color.WHITE);
                        page.render(bitmap,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                        if(bitmap.compress(Bitmap.CompressFormat.JPEG,94,os)){os.flush();result=count;}
                    }finally{bitmap.recycle();}
                }
            }
        }catch(SecurityException encrypted){result=-2;}
        catch(Exception|OutOfMemoryError failure){result=0;}
        try{if(response!=null)response.send(Message.obtain(null,1,result,0));}catch(RemoteException ignored){}
        return true;
    }
}
