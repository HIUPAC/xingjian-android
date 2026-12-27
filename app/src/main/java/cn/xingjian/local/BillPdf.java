package cn.xingjian.local;

import android.content.*;
import android.net.Uri;
import android.os.*;
import java.io.*;
import java.util.concurrent.*;
import java.util.function.Consumer;

/** Call off the UI thread. The PDF worker is not given content-provider access. */
final class BillPdf implements ServiceConnection {
    private final CompletableFuture<Messenger> bound=new CompletableFuture<>();
    @Override public void onServiceConnected(ComponentName name,IBinder token){bound.complete(new Messenger(token));}
    @Override public void onServiceDisconnected(ComponentName name){bound.completeExceptionally(new IOException());}
    static final class Problem extends Exception { Problem(String message){super(message);} }
    static void read(Context context,Uri uri,Consumer<byte[]> page)throws Exception{
        BillPdf bridge=new BillPdf();
        File pdf=File.createTempFile("slip-", ".tmp", context.getCacheDir());
        boolean attached=false;
        try(RandomAccessFile data=new RandomAccessFile(pdf,"rw")){
            if(!pdf.delete())throw new IOException();
            try(InputStream input=context.getContentResolver().openInputStream(uri)){
                if(input==null)throw new IOException();
                byte[] buf=new byte[16384];
                for(int n;(n=input.read(buf))!=-1;){
                    if(Thread.currentThread().isInterrupted())throw new InterruptedException();
                    if(data.length()+n>12*1024*1024)throw new Problem("请选 12 MB 以内的 PDF。");
                    data.write(buf,0,n);
                }
            }
            data.seek(0);
            attached=context.bindService(new Intent(context,BillPdfService.class),bridge,Context.BIND_AUTO_CREATE);
            if(!attached)throw new IOException();
            Messenger render=bridge.bound.get(10,TimeUnit.SECONDS);
            int count=1;
            for(int i=0;i<count;i++){
                File image=File.createTempFile("slip-", ".tmp",context.getCacheDir());
                try(RandomAccessFile output=new RandomAccessFile(image,"rw")){
                    if(!image.delete())throw new IOException();
                    CompletableFuture<Integer> done=new CompletableFuture<>();
                    Message msg=Message.obtain(null,1,i,0);
                    msg.replyTo=new Messenger(new Handler(Looper.getMainLooper(),r->{done.complete(r.arg1);return true;}));
                    data.seek(0);
                    try(ParcelFileDescriptor src=ParcelFileDescriptor.dup(data.getFD());
                        ParcelFileDescriptor dst=ParcelFileDescriptor.dup(output.getFD())){
                        msg.getData().putParcelable("pdf",src);
                        msg.getData().putParcelable("page",dst);
                        render.send(msg);
                    }
                    count=done.get(18,TimeUnit.SECONDS);
                    if(count==-1)throw new Problem("请分开导入，一份 PDF 最多 6 页。");
                    if(count==-2)throw new Problem("请先使用自己的密码在本机解密 PDF，再选择文件。");
                    if(count<=i||count>BillPdfService.MAX_PAGES||output.length()<32||output.length()>6*1024*1024)throw new IOException();
                    byte[] bytes=new byte[(int)output.length()];
                    output.seek(0);output.readFully(bytes);
                    try{page.accept(bytes);}finally{java.util.Arrays.fill(bytes,(byte)0);}
                }finally{if(image.exists())image.delete();}
            }
        }finally{
            if(attached)context.unbindService(bridge);
            if(pdf.exists())pdf.delete();
        }
    }
}
