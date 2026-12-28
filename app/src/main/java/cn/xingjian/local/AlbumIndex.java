package cn.xingjian.local;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteStatement;

import java.io.File;
import java.util.*;

/**
 * Rebuildable, app-private acceleration data. No file name, URI, exact position,
 * per-photo timestamp, bitmap or album title. A cached positive must still point
 * to a photo referenced by the current journal, never just an old row ID.
 */
final class AlbumIndex implements AutoCloseable {
    private final SQLiteDatabase db;
    private final SQLiteStatement lookup,source,token;
    private final Map<String,String> updates=new LinkedHashMap<>();
    private final Map<String,Object[]> signatures=new LinkedHashMap<>();
    private final Set<String> live;
    private static File path(Context c){return new File(c.getNoBackupFilesDir(),"album-index-v1.db");}
    static boolean clear(Context context){
        File f=path(context);return !f.exists()||SQLiteDatabase.deleteDatabase(f);
    }
    AlbumIndex(Context app,Set<String> saved){
        live=saved;
        db=SQLiteDatabase.openOrCreateDatabase(path(app),null);
        try{
            db.execSQL("CREATE TABLE IF NOT EXISTS sources(k TEXT PRIMARY KEY NOT NULL, outcome TEXT NOT NULL) WITHOUT ROWID");
            db.execSQL("CREATE TABLE IF NOT EXISTS prints(pid TEXT PRIMARY KEY NOT NULL, raw TEXT NOT NULL, reduced TEXT NOT NULL, sig BLOB NOT NULL) WITHOUT ROWID");
            // 6.3.0 treated the entire rail buffer as a hard exclusion. Recheck
            // those negatives once, without decoding the rest of a large library.
            if(db.getVersion()<1){
                db.beginTransaction();
                try{
                    db.delete("sources","outcome=?",new String[]{AlbumSource.HUB});
                    db.setVersion(1);
                    db.setTransactionSuccessful();
                }finally{db.endTransaction();}
            }
            lookup=db.compileStatement("SELECT COALESCE((SELECT outcome FROM sources WHERE k=?),'')");
            source=db.compileStatement("INSERT OR REPLACE INTO sources(k,outcome) VALUES(?,?)");
            token=db.compileStatement("INSERT OR REPLACE INTO prints(pid,raw,reduced,sig) VALUES(?,?,?,?)");
        }catch(RuntimeException e){db.close();throw e;}
    }
    // The strings below are SHA-256 names of MediaStore generations. Empty when
    // the platform does not provide a trustworthy generation number.
    String hit(String key){
        if(key.isEmpty())return "";
        String s=updates.get(key);
        if(s==null){
            lookup.bindString(1,key);
            s=lookup.simpleQueryForString();
        }
        return s.length()==32&&!live.contains(s)?"":s;
    }
    void remember(String key,String value){
        if(!key.isEmpty())updates.put(key,value);
        if(updates.size()>=192)flush();
    }
    void signature(String id,String raw,String thumb,FramePrint sig){
        signatures.put(id,new Object[]{id,raw,thumb,sig.pack()});
        if(signatures.size()>=96)flush();
    }
    void load(Map<String,String> days,FramePrint.Index index,Set<String> missing){
        List<String> gone=new ArrayList<>();
        try(Cursor rows=db.rawQuery("SELECT pid,raw,reduced,sig FROM prints",null)){
            while(rows.moveToNext()){
                String id=rows.getString(0);
                if(!live.contains(id)){gone.add(id);continue;}
                index.add(id,days.get(id),0,rows.getString(1),rows.getString(2),FramePrint.unpack(rows.getBlob(3)));
                missing.remove(id);
            }
        }
        prune(gone);
    }
    private void prune(Collection<String> ids){
        if(ids.isEmpty())return;
        db.beginTransaction();
        try{
            for(String id:ids)db.delete("prints","pid=?",new String[]{id});
            db.execSQL("DELETE FROM sources WHERE length(outcome)=32 AND NOT EXISTS(SELECT 1 FROM prints WHERE pid=outcome)");
            db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
    // Called after the final commit or cancellation. Forgotten files should not
    // leave a persistent fingerprint even if the user never does another scan.
    static void forget(Context app,Collection<String> ids){
        if(ids.isEmpty()||!path(app).exists())return;
        try(AlbumIndex i=new AlbumIndex(app,Collections.emptySet())){i.prune(ids);}
        catch(RuntimeException ignored){/* A subsequent lookup also checks the live photo set. */}
    }
    private void flush(){
        if(updates.isEmpty()&&signatures.isEmpty())return;
        db.beginTransaction();
        try{
            for(Map.Entry<String,String> e:updates.entrySet()){
                source.bindString(1,e.getKey());source.bindString(2,e.getValue());source.execute();
            }
            for(Object[] v:signatures.values()){
                token.bindString(1,(String)v[0]);token.bindString(2,(String)v[1]);token.bindString(3,(String)v[2]);
                token.bindBlob(4,(byte[])v[3]);token.execute();
            }
            db.setTransactionSuccessful();updates.clear();signatures.clear();
        }finally{db.endTransaction();}
    }
    @Override public void close(){
        try{flush();}finally{lookup.close();source.close();token.close();db.close();}
    }
}
