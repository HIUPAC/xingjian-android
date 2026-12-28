package cn.xingjian.local;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.net.Uri;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import androidx.exifinterface.media.ExifInterface;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

/**
 * MediaStore only. No traversal of files, cloud pickers, unrestricted grants, or
 * fallback to GPS/network location. IDs, EXIF, and open descriptors stay native.
 */
final class AlbumSource {
    static final String GPS="gps",DATE="date",AREA="area",HUB="hub",FAST="fast",
            HOME="home",RANGE="range",FAIL="failed",LARGE="large";
    private static final long LIMIT=64L<<20;
    private static final String[] HEX=new String[256];
    static {for(int i=0;i<256;i++)HEX[i]=Integer.toHexString(256+i).substring(1);}
    private static MessageDigest digest(){
        try{return MessageDigest.getInstance("SHA-256");}
        catch(NoSuchAlgorithmException bad){throw new IllegalStateException(bad);}
    }
    private static String hex(byte[] bytes){
        StringBuilder out=new StringBuilder(64);
        for(byte b:bytes)out.append(HEX[b&255]);
        return out.toString();
    }
    static String hash(byte[] bytes){return hex(digest().digest(bytes));}
    private static boolean granted(Context c,String permission){
        return c.checkSelfPermission(permission)==PackageManager.PERMISSION_GRANTED;
    }
    static String access(Context c){
        if(Build.VERSION.SDK_INT<33)return granted(c,Manifest.permission.READ_EXTERNAL_STORAGE)?"all":"none";
        if(granted(c,Manifest.permission.READ_MEDIA_IMAGES))return "all";
        return Build.VERSION.SDK_INT>=34&&granted(c,Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)?"selected":"none";
    }
    static boolean metadata(Context c){
        return Build.VERSION.SDK_INT<29||granted(c,Manifest.permission.ACCESS_MEDIA_LOCATION);
    }
    static boolean allowed(Context c){return !"none".equals(access(c))&&metadata(c);}
    static String[] permissions(){
        List<String> asks=new ArrayList<>();
        if(Build.VERSION.SDK_INT>=33)asks.add(Manifest.permission.READ_MEDIA_IMAGES);
        else asks.add(Manifest.permission.READ_EXTERNAL_STORAGE);
        if(Build.VERSION.SDK_INT>=34)asks.add(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED);
        if(Build.VERSION.SDK_INT>=29)asks.add(Manifest.permission.ACCESS_MEDIA_LOCATION);
        return asks.toArray(new String[0]);
    }
    static final class Table implements AutoCloseable {
        private final Uri base;
        private final String prefix;
        private final Cursor rows;
        final int size;
        static Set<String> volumes(Context app){
            if(Build.VERSION.SDK_INT<29)return Collections.singleton("external");
            return new TreeSet<>(MediaStore.getExternalVolumeNames(app));
        }
        Table(Context c,String volume,CancellationSignal cancel) throws IOException{
            base=MediaStore.Images.Media.getContentUri(volume);
            String version=null;
            if(Build.VERSION.SDK_INT>=30){
                try{version=MediaStore.getVersion(c,volume);}catch(IllegalArgumentException unavailable){/* no cache */}
            }
            prefix=version==null||version.isEmpty()?"":"v2-atlas1/"+volume+"/"+version+"/";
            List<String> columns=new ArrayList<>(Arrays.asList(
                MediaStore.MediaColumns._ID,MediaStore.MediaColumns.SIZE,MediaStore.MediaColumns.MIME_TYPE));
            if(!prefix.isEmpty()&&Build.VERSION.SDK_INT>=30)columns.add(MediaStore.MediaColumns.GENERATION_MODIFIED);
            String filter=Build.VERSION.SDK_INT>=29?MediaStore.MediaColumns.IS_PENDING+"=0":null;
            if(Build.VERSION.SDK_INT>=30)filter+=" AND "+MediaStore.MediaColumns.IS_TRASHED+"=0";
            rows=c.getContentResolver().query(base,columns.toArray(new String[0]),filter,null,
                    MediaStore.Images.ImageColumns.DATE_TAKEN+" DESC, "+MediaStore.MediaColumns._ID+" DESC",cancel);
            if(rows==null)throw new IOException("No media cursor");
            try{size=rows.getCount();}catch(RuntimeException e){rows.close();throw e;}
        }
        Row next(){
            if(!rows.moveToNext())return null;
            long id=rows.getLong(0),length=rows.getLong(1);
            String mime=rows.getString(2);
            long gen=prefix.isEmpty()?0:rows.getLong(3);
            String key=gen<=0?"":hash((prefix+id+"/"+gen+"/"+length).getBytes(StandardCharsets.UTF_8));
            Uri uri=ContentUris.withAppendedId(base,id);
            if(Build.VERSION.SDK_INT>=29)uri=MediaStore.setRequireOriginal(uri);
            return new Row(key,uri,length,mime);
        }
        @Override public void close(){rows.close();}
    }
    record Row(String key,Uri uri,long size,String mime){}
    record Options(LocalDate start,LocalDate end,String omit,boolean smart){}
    static final class Read implements AutoCloseable {
        final Row row;
        String reason="",city="",raw="";
        int orientation;
        boolean stationEdge;
        double x,y;
        LocalDateTime time;
        FileInputStream stream;
        Read(Row r){row=r;}
        Read skip(String why){close();reason=why;return this;}
        @Override public void close(){
            if(stream!=null)try{stream.close();}catch(IOException ignored){}
            stream=null;
        }
        Bitmap decode(Matrix matrix)throws IOException{
            stream.getChannel().position(0);
            BitmapFactory.Options opts=new BitmapFactory.Options();
            opts.inJustDecodeBounds=true;
            BitmapFactory.decodeFileDescriptor(stream.getFD(),null,opts);
            opts.inSampleSize=LocalPortrait.sample(opts.outWidth,opts.outHeight,1600);
            opts.inJustDecodeBounds=false;
            Bitmap b=BitmapFactory.decodeFileDescriptor(stream.getFD(),null,opts);
            if(b==null)throw new IOException("Unreadable photo");
            LocalPortrait.orient(matrix,orientation);
            return b;
        }
    }
    private static final ThreadLocal<byte[]> BUFFER=ThreadLocal.withInitial(()->new byte[64*1024]);
    // Called on a bounded metadata pool. Successful inspections transfer a single
    // descriptor to the decode lane so the media row cannot be swapped under us.
    static Read inspect(ContentResolver resolver,Row row,Options options,VisitAtlas atlas,CancellationSignal cancel){
        Read r=new Read(row);
        try {
            cancel.throwIfCanceled();
            if(row.size>LIMIT)return r.skip(LARGE);
            if(row.mime==null||!SetOfImages.supports(row.mime))return r.skip(FAIL);
            ParcelFileDescriptor fd=resolver.openFileDescriptor(row.uri,"r",cancel);
            if(fd==null)return r.skip(FAIL);
            r.stream=new ParcelFileDescriptor.AutoCloseInputStream(fd);
            if(fd.getStatSize()>LIMIT)return r.skip(LARGE);
            if(fd.getStatSize()==0)return r.skip(FAIL);
            ExifInterface e=new ExifInterface(fd.getFileDescriptor());
            double[] xy=e.getLatLong();
            if(xy==null||!VisitAtlas.valid(xy[1],xy[0]))return r.skip(GPS);
            r.y=xy[0];r.x=xy[1];
            r.time=AlbumRules.taken(e.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL),
                                    e.getAttribute(ExifInterface.TAG_DATETIME_DIGITIZED));
            if(r.time==null)return r.skip(DATE);
            LocalDate date=r.time.toLocalDate();
            if(date.isBefore(options.start)||date.isAfter(options.end))return r.skip(RANGE);
            double error=e.getAttributeDouble(ExifInterface.TAG_GPS_H_POSITIONING_ERROR,20);
            VisitAtlas.PhotoMatch place=atlas.photo(r.x,r.y,error>0?error:20);
            int code=place.code();
            if(code==VisitAtlas.HUB)return r.skip(HUB);
            if(code<0)return r.skip(AREA);
            if(AlbumRules.passing(e.getAttributeDouble(ExifInterface.TAG_GPS_SPEED,0),
                    e.getAttribute(ExifInterface.TAG_GPS_SPEED_REF)))return r.skip(FAST);
            r.city=atlas.name(code);
            r.stationEdge=place.stationEdge();
            if(r.city.equalsIgnoreCase(options.omit))return r.skip(HOME);
            r.orientation=e.getAttributeInt(ExifInterface.TAG_ORIENTATION,1);
            r.stream.getChannel().position(0);
            MessageDigest md=digest();
            int n;long read=0;byte[] buf=BUFFER.get();
            while((n=r.stream.read(buf))!=-1){
                cancel.throwIfCanceled();
                if((read+=n)>LIMIT)return r.skip(LARGE);
                md.update(buf,0,n);
            }
            if(read==0)return r.skip(FAIL);
            r.raw=hex(md.digest());
            return r;
        }catch(SecurityException e){r.close();throw e;}
        catch(IOException|RuntimeException|OutOfMemoryError ignored){return r.skip(FAIL);}
    }
    private static final class SetOfImages {
        static boolean supports(String mime){
            return switch(mime){
                case "image/jpeg","image/jpg","image/heic","image/heif","image/png","image/webp","image/avif" -> true;
                default -> false;
            };
        }
    }
}
