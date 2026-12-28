package cn.xingjian.local;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;

import org.tensorflow.lite.DataType;
import org.tensorflow.lite.Interpreter;
import org.tensorflow.lite.Tensor;

import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.channels.FileChannel;
import java.util.Arrays;

/** One standalone CPU interpreter per user-initiated job. No download, Play Services or remote fallback. */
final class SceneReader implements AutoCloseable {
    static final String MODEL="efficientnet_lite0_int8.tflite";
    private static final int SIZE=224;
    private final ByteBuffer input=buffer(SIZE*SIZE*3),output=buffer(1000);
    private final float[] prob=new float[1000];
    private final int[] pixels=new int[SIZE*SIZE];
    private final byte[] colors=new byte[256];
    private final Rect to=new Rect(0,0,SIZE,SIZE);
    private final Paint paint=new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Bitmap square=Bitmap.createBitmap(SIZE,SIZE,Bitmap.Config.ARGB_8888);
    private final Canvas canvas=new Canvas(square);
    private Interpreter model;
    private final float scale;
    private final int zero;
    private static ByteBuffer buffer(int n){return ByteBuffer.allocateDirect(n).order(ByteOrder.nativeOrder());}

    SceneReader(Context app) throws IOException {
        try(AssetFileDescriptor fd=app.getAssets().openFd(MODEL);
            FileInputStream file=new FileInputStream(fd.getFileDescriptor())){
            ByteBuffer asset=file.getChannel().map(FileChannel.MapMode.READ_ONLY,fd.getStartOffset(),fd.getLength());
            model=new Interpreter(asset,new Interpreter.Options().setNumThreads(2));
            Tensor in=model.getInputTensor(0),out=model.getOutputTensor(0);
            if(in.dataType()!=DataType.UINT8||out.dataType()!=DataType.UINT8||
               !Arrays.equals(in.shape(),new int[]{1,SIZE,SIZE,3})||!Arrays.equals(out.shape(),new int[]{1,1000}))
                throw new IOException("Unexpected scene model");
            scale=out.quantizationParams().getScale();zero=out.quantizationParams().getZeroPoint();
            float step=in.quantizationParams().getScale();int base=in.quantizationParams().getZeroPoint();
            if(!(step>0&&scale>0))throw new IOException("Unquantized scene model");
            for(int c=0;c<256;c++){
                int value=Math.round((c-127f)/(128f*step))+base;
                colors[c]=(byte)Math.min(255,Math.max(0,value));
            }
        }catch(RuntimeException|IOException|LinkageError|OutOfMemoryError e){close();throw e;}
    }
    int classify(Bitmap preview){
        int w=preview.getWidth(),h=preview.getHeight(),edge=Math.min(w,h);
        int x=(w-edge)/2,y=(h-edge)/2;
        canvas.drawBitmap(preview,new Rect(x,y,x+edge,y+edge),to,paint);
        square.getPixels(pixels,0,SIZE,0,0,SIZE,SIZE);
        input.clear();output.clear();
        for(int p:pixels)input.put(colors[(p>>16)&255]).put(colors[(p>>8)&255]).put(colors[p&255]);
        input.rewind();
        model.run(input,output);
        output.rewind();
        for(int i=0;i<1000;i++)prob[i]=Math.max(0,((output.get()&255)-zero)*scale);
        return AlbumRules.theme(prob);
    }
    @Override public void close(){
        if(model!=null){model.close();model=null;}
        square.recycle();
    }
}
