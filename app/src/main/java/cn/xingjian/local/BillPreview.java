package cn.xingjian.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.*;
import android.view.*;
import android.widget.*;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.function.Consumer;

/** The user sees and can mask exactly the one re-encoded page offered to MiMo.
 * Decoding and JPEG encoding are worker operations; a URI never crosses the JS bridge. */
@android.annotation.SuppressLint("ViewConstructor") // transient preview requires a bitmap; never inflated from XML
final class BillPreview extends View {
    private final Rect bounds=new Rect();
    private final Bitmap evidence;
    private final ArrayList<Rect> masks=new ArrayList<>();
    private final Paint paint=new Paint(Paint.FILTER_BITMAP_FLAG);
    private boolean drawing;
    private Rect active;
    private int startX,startY;
    private final int targetWidth;
    private BillPreview(Activity ctx,Bitmap picture,int width) {
        super(ctx);
        targetWidth=width;evidence=picture;bounds.set(0,0,picture.getWidth(),picture.getHeight());
        setContentDescription("选中的一张凭证，可上下滚动查看。打开遮挡模式后，在图片上拖出矩形。");
        setBackgroundColor(Color.WHITE);
        setFocusable(true);
    }
    private static int px(Activity a,int dp){return Math.round(a.getResources().getDisplayMetrics().density*dp);}
    @Override protected void onMeasure(int width,int height){
        int w=resolveSize(targetWidth,width);
        setMeasuredDimension(w,Math.max(1,Math.round((float)w*evidence.getHeight()/evidence.getWidth())));
    }
    @Override protected void onDraw(Canvas c){
        super.onDraw(c);if(evidence.isRecycled())return;
        c.save();
        c.scale((float)getWidth()/evidence.getWidth(),(float)getHeight()/evidence.getHeight());
        c.drawBitmap(evidence,null,bounds,paint);
        paint.setColor(Color.BLACK);
        for(Rect r:masks)c.drawRect(r,paint);
        if(active!=null)c.drawRect(active,paint);
        c.restore();
    }
    @Override public boolean performClick(){super.performClick();return true;}
    @Override public boolean onTouchEvent(MotionEvent e){
        if(!drawing||getWidth()==0||getHeight()==0)return false;
        int x=Math.min(evidence.getWidth(),Math.max(0,Math.round(e.getX()*evidence.getWidth()/getWidth())));
        int y=Math.min(evidence.getHeight(),Math.max(0,Math.round(e.getY()*evidence.getHeight()/getHeight())));
        switch(e.getActionMasked()){
            case MotionEvent.ACTION_DOWN -> {
                if(masks.size()>=32)return false;
                getParent().requestDisallowInterceptTouchEvent(true);
                startX=x;startY=y;active=new Rect(x,y,x,y);
            }
            case MotionEvent.ACTION_MOVE,MotionEvent.ACTION_UP -> {
                if(active==null)return false;
                active.set(Math.min(x,startX),Math.min(y,startY),Math.max(x,startX),Math.max(y,startY));
                if(e.getActionMasked()==MotionEvent.ACTION_UP){
                    if(!active.isEmpty())masks.add(active);
                    active=null;
                    getParent().requestDisallowInterceptTouchEvent(false);
                    performClick();
                }
            }
            case MotionEvent.ACTION_CANCEL -> {active=null;getParent().requestDisallowInterceptTouchEvent(false);}
        }
        invalidate();
        return true;
    }
    private void enable(Button toggle){
        drawing=!drawing;
        toggle.setText(drawing?"结束遮挡":"拖动遮挡隐私");
        NativeGlass.button(toggle,drawing);
    }
    static void show(Activity a,Bitmap bitmap,boolean ai,String model,Consumer<ArrayList<Rect>> send){
        int margin=px(a,16);
        LinearLayout box=new LinearLayout(a);box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(margin,margin,margin,0);
        TextView hint=new TextView(a);hint.setTextSize(14);hint.setTextColor(Color.rgb(45,45,45));
        hint.setText(ai?"仅将下方这一张图（含未遮挡的文字及二维码）发送到小米 "+model+"，可能产生费用。请先遮挡姓名、证件、订单号和付款码。":"只在本机查看。账本只保存你确认的字段，不保存原图。");
        box.addView(hint);
        ScrollView scroll=new ScrollView(a);
        BillPreview image=new BillPreview(a,bitmap,a.getResources().getDisplayMetrics().widthPixels-margin*2);
        scroll.addView(image,new ScrollView.LayoutParams(-1,-2));
        if(ai){
            LinearLayout bar=new LinearLayout(a);
            Button mask=new Button(a);mask.setText("拖动遮挡隐私");NativeGlass.button(mask,false);
            mask.setOnClickListener(v->image.enable(mask));
            Button undo=new Button(a);undo.setText("撤销");NativeGlass.button(undo,false);
            undo.setOnClickListener(v->{if(!image.masks.isEmpty()){image.masks.remove(image.masks.size()-1);image.invalidate();}});
            bar.addView(mask,new LinearLayout.LayoutParams(0,-2,1));
            LinearLayout.LayoutParams undoSize=new LinearLayout.LayoutParams(-2,-2);
            undoSize.setMargins(px(a,10),0,0,0);bar.addView(undo,undoSize);
            bar.setPadding(0,px(a,8),0,px(a,8));box.addView(bar);
        }
        scroll.setPadding(0,px(a,6),0,0);
        int limit=Math.round(a.getResources().getDisplayMetrics().heightPixels*(ai?.42f:.59f));
        box.addView(scroll,new LinearLayout.LayoutParams(-1,limit));
        AlertDialog.Builder builder=new AlertDialog.Builder(a).setTitle(ai?"用 AI 识别照片":"核对原图")
                .setView(box).setNegativeButton(ai?"不发送":"关闭",null);
        if(ai)builder.setPositiveButton("同意并识别",(d,w)->send.accept(new ArrayList<>(image.masks)));
        AlertDialog dialog=builder.create();
        if(dialog.getWindow()!=null)dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnDismissListener(d->{scroll.removeAllViews();new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(()->{if(!bitmap.isRecycled())bitmap.recycle();},500);});
        dialog.show();NativeGlass.dialog(dialog);
    }

    static byte[] redact(byte[] jpeg,ArrayList<Rect> masks){
        if(masks.isEmpty())return jpeg;
        BitmapFactory.Options options=new BitmapFactory.Options();options.inMutable=true;
        Bitmap picture=BitmapFactory.decodeByteArray(jpeg,0,jpeg.length,options);
        if(picture==null)throw new IllegalArgumentException();
        try{
            Canvas c=new Canvas(picture);
            Paint paint=new Paint();paint.setColor(Color.BLACK);
            for(Rect r:masks)c.drawRect(r,paint);
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            if(!picture.compress(Bitmap.CompressFormat.JPEG,89,out))throw new IllegalArgumentException();
            return out.toByteArray();
        }finally{picture.recycle();}
    }
}
