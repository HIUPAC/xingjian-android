package cn.xingjian.local;

import android.content.ContentResolver;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapRegionDecoder;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.graphics.RectF;
import androidx.exifinterface.media.ExifInterface;
import android.net.Uri;
import android.os.Looper;
import android.os.SystemClock;

import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/** On-device OCR with the packaged Chinese model. Call from a worker thread. */
public final class ScreenshotOcr {
    private static final int MAX_FILE = 32 * 1024 * 1024;
    private static final int MAX_TEXT = 20_000;
    private static final int MARGIN = 128;

    private ScreenshotOcr() {}

    static final class Problem extends Exception {
        private static final long serialVersionUID = 1L;
        Problem(String message) { super(message); }
    }

    public static String read(Context ctx, Uri uri) throws Exception {
        return read(ctx,uri,null,null);
    }

    // Optional one-time image preview is made from the same bytes as OCR. No second fetch
    // from the provider, no EXIF/GPS data, and no bitmap or encoded image enters WebView.
    static String read(Context ctx, Uri uri, byte[] rendered, java.util.function.Consumer<byte[]> photo) throws Exception {
        if (Looper.myLooper() == Looper.getMainLooper())
            throw new Problem("图片识别需要在后台线程运行。");
        if (rendered == null && (uri == null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())))
            throw new Problem("请从系统相册或文件选择器中选择截图。");
        try {
            return decode(ctx, uri, rendered, photo);
        } catch (Problem e) {
            throw e;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new Problem("已停止识别。");
        } catch (TimeoutException e) {
            throw new Problem("识别超时，请将长截图分段后重试。");
        } catch (SecurityException e) {
            throw new Problem("没有读取这张图片的权限，请重新选择。");
        } catch (IOException e) {
            throw new Problem("无法读取截图，请确认图片已保存到本机，并尝试 PNG 或 JPEG 格式。");
        } catch (OutOfMemoryError e) {
            throw new Problem("可用内存不足，请裁剪截图或分段识别。");
        } catch (Exception | LinkageError e) {
            throw new Problem("本机文字识别未完成，请换一张清晰截图或直接粘贴文字。");
        }
    }

    @SuppressWarnings("deprecation")
    private static String decode(Context ctx, Uri uri, byte[] rendered, java.util.function.Consumer<byte[]> photo) throws Exception {
        // Providers may return non-seekable pipes. Bound the encoded size and unlink the
        // private scratch file BEFORE receiving any bytes. Closing its fd frees the data.
        File file = File.createTempFile("ocr-", ".tmp", ctx.getCacheDir());
        try (RandomAccessFile data = new RandomAccessFile(file, "rw")) {
            if (!file.delete()) throw new IOException();
            try (InputStream in = rendered == null ? ctx.getContentResolver().openInputStream(uri) : new java.io.ByteArrayInputStream(rendered)) {
                if (in == null) throw new IOException();
                byte[] buffer = new byte[32 * 1024];
                int count;
                while ((count = in.read(buffer)) != -1) {
                    if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
                    if (data.length() + count > MAX_FILE)
                        throw new Problem("图片超过 32 MB，请压缩或分段截图。");
                    data.write(buffer, 0, count);
                }
            }
            if (data.length() == 0) throw new IOException();
            data.seek(0);
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFileDescriptor(data.getFD(), null, bounds);
            int w = bounds.outWidth, h = bounds.outHeight;
            if (w < 32 || h < 32) throw new Problem("图片太小或格式无法解码，请选清晰的 PNG 或 JPEG 截图。");
            if (w > 65_535 || h > 65_535 || (long) w * h > 120_000_000L)
                throw new Problem("截图尺寸过大，请分段导入。");
            Matrix rotation = orientation(data);
            if (photo!=null) {
                data.seek(0);
                try { preview(data, rotation, w, h, photo); }
                catch (IllegalArgumentException | OutOfMemoryError unavailable) { /* still try local tiled OCR */ }
            }
            data.seek(0);
            BitmapRegionDecoder decoder = BitmapRegionDecoder.newInstance(data.getFD(), false);
            if (decoder == null) throw new IOException();
            try (TextRecognizer recognizer = TextRecognition.getClient(
                    new ChineseTextRecognizerOptions.Builder().build())) {
                return tiles(decoder, rotation, recognizer);
            } finally {
                decoder.recycle();
            }
        } finally {
            // Only reachable with a directory entry if opening/unlinking failed before writing.
            if (file.exists()) file.delete();
        }
    }

    private static void preview(RandomAccessFile data, Matrix rotation, int w, int h, java.util.function.Consumer<byte[]> photo) throws IOException {
        BitmapFactory.Options opts=new BitmapFactory.Options();
        opts.inSampleSize=1;
        while(Math.max(w,h)/opts.inSampleSize>2400)opts.inSampleSize*=2;
        Bitmap input=BitmapFactory.decodeFileDescriptor(data.getFD(),null,opts);
        if(input==null)return;
        Bitmap upright=null;
        try{
            upright=rotation.isIdentity()?input:Bitmap.createBitmap(input,0,0,input.getWidth(),input.getHeight(),rotation,true);
            if(upright!=input)input.recycle();
            java.io.ByteArrayOutputStream out=new java.io.ByteArrayOutputStream();
            if(!upright.compress(Bitmap.CompressFormat.JPEG,90,out))return;
            if(out.size()>1900000){
                out.reset();
                if(!upright.compress(Bitmap.CompressFormat.JPEG,74,out))return;
            }
            if(out.size()<=1900000)photo.accept(out.toByteArray());
        }finally{
            if(!input.isRecycled())input.recycle();
            if(upright!=null&&!upright.isRecycled())upright.recycle();
        }
    }

    private static Matrix orientation(RandomAccessFile data) throws IOException {
        Matrix matrix = new Matrix();
        data.seek(0);
        int orientation;
        try {
            orientation = new ExifInterface(data.getFD()).getAttributeInt(
                    ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
        } catch (IOException | IllegalArgumentException ignored) {
            return matrix; // Screenshots frequently have no EXIF.
        }
        switch (orientation) {
            case ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90);
            case ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180);
            case ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(270);
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1, 1);
            case ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1, -1);
            case ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.setRotate(90); matrix.postScale(-1, 1); }
            case ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.setRotate(90); matrix.postScale(1, -1); }
        }
        return matrix;
    }

    private static String tiles(BitmapRegionDecoder decoder, Matrix rotation, TextRecognizer recognizer)
            throws Exception {
        // Work in upright coordinates, then map each strip back to its encoded pixels.
        RectF whole = new RectF(0, 0, decoder.getWidth(), decoder.getHeight());
        rotation.mapRect(whole);
        int width = Math.round(whole.width()), height = Math.round(whole.height());
        Matrix source = new Matrix(rotation);
        source.postTranslate(-whole.left, -whole.top);
        Matrix inverse = new Matrix();
        if (!source.invert(inverse)) throw new IOException();
        boolean lowRam = Runtime.getRuntime().maxMemory() <= 192L * 1024 * 1024;
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        options.inSampleSize = 1;
        // Never downscale an entire long page to fit a single OCR frame.
        while (width > (lowRam ? 1440 : 2048) * options.inSampleSize) options.inSampleSize *= 2;
        int stride = (lowRam ? 1152 : 1536) * options.inSampleSize;
        int overlap = MARGIN * options.inSampleSize;
        long deadline = SystemClock.elapsedRealtime() + 180_000L;
        ArrayList<Row> rows = new ArrayList<>();
        int chars = 0;
        for (int core = 0; core < height; core += stride) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
            if (SystemClock.elapsedRealtime() > deadline) throw new TimeoutException();
            int top = Math.max(0, core - overlap), bottom = Math.min(height, core + stride + overlap);
            RectF region = new RectF(0, top, width, bottom);
            inverse.mapRect(region);
            Rect encoded = new Rect();
            region.round(encoded);
            Bitmap slice = decoder.decodeRegion(encoded, options);
            if (slice == null) throw new IOException();
            if (!rotation.isIdentity()) {
                Bitmap upright = Bitmap.createBitmap(slice, 0, 0, slice.getWidth(), slice.getHeight(), rotation, false);
                if (upright != slice) slice.recycle();
                slice = upright;
            }
            Task<Text> task = null;
            try {
                task = recognizer.process(InputImage.fromBitmap(slice, 0));
                Text text = Tasks.await(task, 30, TimeUnit.SECONDS);
                float scaleX = (float) width / slice.getWidth();
                float scaleY = (float) (bottom - top) / slice.getHeight();
                int previousCount = rows.size();
                for (Text.TextBlock block : text.getTextBlocks()) {
                    for (Text.Line line : block.getLines()) {
                        Rect b = line.getBoundingBox();
                        String value = line.getText().trim();
                        if (b == null || b.isEmpty() || value.isEmpty()) continue;
                        // Reject a cut line at the *outer* margin. The adjacent tile sees it whole.
                        if ((top > 0 && b.top <= 2) || (bottom < height && b.bottom >= slice.getHeight() - 2))
                            continue;
                        RectF box = new RectF(b.left * scaleX, top + b.top * scaleY,
                                b.right * scaleX, top + b.bottom * scaleY);
                        Row row = new Row(value, box, Math.min(b.top, slice.getHeight() - b.bottom));
                        int match = -1;
                        if (core > 0 && box.top < core + overlap) {
                            for (int i = previousCount - 1; i >= 0; i--) {
                                if (rows.get(i).sameLine(row)) { match = i; break; }
                            }
                        }
                        if (match == -1) {
                            rows.add(row);
                            chars += value.length() + 1;
                        } else if (rows.get(match).clearance < row.clearance) {
                            chars += value.length() - rows.set(match, row).text.length();
                        }
                    }
                }
            } finally {
                // A timed out or interrupted worker must not invalidate an in-flight image.
                if (task == null || task.isComplete()) slice.recycle();
                else {
                    Bitmap pending = slice;
                    task.addOnCompleteListener(Runnable::run, ignored -> pending.recycle());
                }
            }
            if (chars - 1 > MAX_TEXT || bottom == height) break;
        }
        if (rows.isEmpty()) throw new Problem("没有识别到文字，请换一张文字更清晰的截图。");
        return join(rows);
    }

    private static final class Row {
        final String text;
        final RectF box;
        final int clearance;
        Row(String text, RectF box, int clearance) {
            this.text = text; this.box = box; this.clearance = clearance;
        }
        boolean sameLine(Row other) {
            RectF b = other.box;
            float intersection = Math.min(box.right, b.right) - Math.max(box.left, b.left);
            return intersection >= 0.65f * Math.max(box.width(), b.width())
                && Math.abs(box.centerY() - b.centerY()) < 0.45f * Math.min(box.height(), b.height());
        }
    }

    private static String join(List<Row> rows) {
        rows.sort(Comparator.comparingDouble(row -> row.box.centerY()));
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < rows.size();) {
            RectF first = rows.get(i).box;
            int next = i + 1;
            while (next < rows.size()) {
                RectF b = rows.get(next).box;
                if (b.centerY() - first.centerY() >= 0.45f * Math.min(first.height(), b.height())) break;
                next++;
            }
            rows.subList(i, next).sort(Comparator.comparingDouble(row -> row.box.left));
            if (out.length() > 0) out.append('\n');
            for (int k = i; k < next; k++) {
                if (k != i) out.append(' ');
                out.append(rows.get(k).text);
            }
            if (out.length() > MAX_TEXT) {
                String notice = "\n【文字过长，后续内容请分段识别】";
                int end = MAX_TEXT - notice.length();
                if (Character.isHighSurrogate(out.charAt(end - 1))) end--;
                return out.substring(0, end) + notice;
            }
            i = next;
        }
        return out.toString();
    }
}
