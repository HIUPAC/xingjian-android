package cn.xingjian.local;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ImageDecoder;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import androidx.exifinterface.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.util.AtomicFile;
import android.util.Base64;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;

/** No persistent document grant, image path in the journal, original EXIF or online avatar service. */
final class LocalPortrait {
    private static final int PIXELS = 320, MAX_BYTES = 16 << 20;
    private final AtomicFile file;
    private byte[] staged;

    LocalPortrait(Context app) {
        file = new AtomicFile(new File(app.getNoBackupFilesDir(),"face.jpg"));
    }
    private static String preview(byte[] jpg) {
        return jpg == null || jpg.length == 0 ? "" :
                "data:image/jpeg;base64," + Base64.encodeToString(jpg,Base64.NO_WRAP);
    }
    synchronized String current() {
        try { return preview(file.readFully()); }
        catch (IOException unavailable) { return ""; }
    }
    synchronized void discard() { staged = null; }

    synchronized boolean commit(boolean useDefault) {
        if (!useDefault && staged == null) return false;
        FileOutputStream output = null;
        try {
            output = file.startWrite();
            if (!useDefault) output.write(staged);
            file.finishWrite(output);
            staged = null;
            return true;
        } catch (IOException failed) {
            if (output != null) file.failWrite(output);
            return false;
        }
    }

    static byte[] sourceBytes(Context app, Uri uri) throws IOException {
        if (!"content".equals(uri.getScheme())) throw new IOException();
        byte[] bytes;
        try (InputStream in = app.getContentResolver().openInputStream(uri);
             ByteArrayOutputStream encoded = new ByteArrayOutputStream()) {
            if (in == null) throw new IOException();
            byte[] buffer = new byte[16384];
            int n;
            while ((n = in.read(buffer)) != -1) {
                if (n > MAX_BYTES - encoded.size()) throw new IOException();
                encoded.write(buffer,0,n);
            }
            bytes = encoded.toByteArray();
        }
        return bytes;
    }
    static Bitmap decode(byte[] bytes, Matrix orientation, int longest) throws IOException {
        Bitmap source;
        if (Build.VERSION.SDK_INT >= 28) {
            source = ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(bytes)),
                    (decoder,info,unused) -> {
                        decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                        decoder.setTargetSampleSize(sample(info.getSize().getWidth(),info.getSize().getHeight(),longest));
                    });
        } else {
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes,0,bytes.length,opts);
            opts.inSampleSize = sample(opts.outWidth,opts.outHeight,longest);
            opts.inJustDecodeBounds = false;
            source = BitmapFactory.decodeByteArray(bytes,0,bytes.length,opts);
            try (ByteArrayInputStream input = new ByteArrayInputStream(bytes)) {
                int tag = new ExifInterface(input).getAttributeInt(ExifInterface.TAG_ORIENTATION,1);
                orient(orientation,tag);
            } catch (IOException ignored) { /* image has no readable EXIF */ }
        }
        if (source == null) throw new IOException();
        return source;
    }
    String stage(Context app, Uri uri) throws IOException {
        Matrix orientation = new Matrix();
        Bitmap source = decode(sourceBytes(app,uri),orientation,0);
        Bitmap square = Bitmap.createBitmap(PIXELS,PIXELS,Bitmap.Config.ARGB_8888);
        try {
            RectF bounds = new RectF(0,0,source.getWidth(),source.getHeight());
            orientation.mapRect(bounds);
            orientation.postTranslate(-bounds.centerX(),-bounds.centerY());
            float zoom = PIXELS/Math.min(bounds.width(),bounds.height());
            orientation.postScale(zoom,zoom);
            orientation.postTranslate(PIXELS/2f,PIXELS/2f);
            Canvas canvas = new Canvas(square);
            canvas.drawColor(Color.WHITE);
            canvas.drawBitmap(source,orientation,new Paint(Paint.FILTER_BITMAP_FLAG));
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            if (!square.compress(Bitmap.CompressFormat.JPEG,90,out)) throw new IOException();
            synchronized (this) {
                staged = out.toByteArray();
                return preview(staged);
            }
        } finally {
            source.recycle();
            square.recycle();
        }
    }
    static void orient(Matrix orientation,int tag) {
        switch (tag) {
            case 2 -> orientation.setScale(-1,1);
            case 3 -> orientation.setRotate(180);
            case 4 -> orientation.setScale(1,-1);
            case 5 -> { orientation.setRotate(90); orientation.postScale(-1,1); }
            case 6 -> orientation.setRotate(90);
            case 7 -> { orientation.setRotate(-90); orientation.postScale(-1,1); }
            case 8 -> orientation.setRotate(-90);
        }
    }
    static int sample(int w,int h,int longest) {
        if (w < 1 || h < 1 || Math.max(w,h) > 30000 || (long) w*h > 144000000L)
            throw new IllegalArgumentException();
        int step=1;
        if (longest>0) {
            while (Math.max(w,h)/(step*2)>=longest || (long)w*h/step/step>6000000L) step*=2;
        } else {
            while (Math.min(w,h)/(step*2) >= PIXELS || Math.max(w,h)/step > 1600) step*=2;
        }
        return step;
    }
}
