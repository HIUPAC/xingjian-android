package cn.xingjian.local;

import android.animation.ObjectAnimator;
import android.animation.PropertyValuesHolder;
import android.animation.StateListAnimator;
import android.animation.ValueAnimator;
import android.app.AlertDialog;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.view.View;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.OvershootInterpolator;
import android.widget.Button;
import android.widget.EditText;

/** Native controls use the same monochrome controls, small squeeze and soft
 * settle as the WebView. Keep the platform's touch and accessibility events. */
final class NativeGlass {
    private NativeGlass(){}
    private static final int ACTION=Color.BLACK,INK=Color.BLACK;
    private static int dp(View v,int n){return Math.round(n*v.getResources().getDisplayMetrics().density);}
    private static ObjectAnimator squeeze(View v,boolean down){
        ObjectAnimator motion=ObjectAnimator.ofPropertyValuesHolder(v,
                PropertyValuesHolder.ofFloat(View.SCALE_X,down?.959f:1f),
                PropertyValuesHolder.ofFloat(View.SCALE_Y,down?.94f:1f));
        motion.setDuration(down?92:285);
        motion.setInterpolator(down?new DecelerateInterpolator():new OvershootInterpolator(1.25f));
        return motion;
    }
    private static GradientDrawable pill(View v,boolean primary,boolean focused){
        GradientDrawable surface=new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                primary?new int[]{ACTION,ACTION}:new int[]{Color.WHITE,Color.WHITE});
        surface.setCornerRadius(dp(v,32));
        surface.setStroke(dp(v,focused?2:1),focused?Color.BLACK:primary?Color.BLACK:0x71000000);
        return surface;
    }
    static void button(Button b,boolean primary){
        if(b==null)return;
        b.setAllCaps(false);b.setMinWidth(0);b.setMinimumWidth(0);
        b.setMinimumHeight(dp(b,40));b.setMinHeight(dp(b,40));
        b.setTextColor(primary?Color.WHITE:ACTION);b.setTextSize(14);
        StateListDrawable content=new StateListDrawable();
        content.addState(new int[]{android.R.attr.state_focused},pill(b,primary,true));
        content.addState(new int[0],pill(b,primary,false));
        b.setBackgroundTintList(null);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(primary?0x47ffffff:0x25191919),content,null));
        b.setPadding(dp(b,13),0,dp(b,13),0);
        if(ValueAnimator.areAnimatorsEnabled()){
            StateListAnimator states=new StateListAnimator();
            states.addState(new int[]{android.R.attr.state_enabled,android.R.attr.state_pressed},squeeze(b,true));
            states.addState(new int[0],squeeze(b,false));
            b.setStateListAnimator(states);
        }else b.setStateListAnimator(null);
        b.setElevation(dp(b,1));
    }
    static void glyph(Button b,String label){
        int icon=switch(label){
            case "返回" -> R.drawable.lucide_back;
            case "关闭" -> R.drawable.lucide_x;
            case "查找" -> R.drawable.lucide_search;
            case "复制日期和规格","复制所选条件" -> R.drawable.lucide_copy;
            case "网页加载失败，点此重试" -> R.drawable.lucide_refresh;
            default -> R.drawable.lucide_external;
        };
        android.graphics.drawable.Drawable glyph=b.getResources().getDrawable(icon,b.getContext().getTheme()).mutate();
        glyph.setTint(b.getCurrentTextColor());
        b.setCompoundDrawablesRelativeWithIntrinsicBounds(glyph,null,null,null);
        b.setCompoundDrawablePadding(dp(b,6));
        b.setContentDescription(label);
        if(label.equals("返回")||label.equals("关闭")||label.equals("查找")){
            b.setText("");
            b.setPadding(dp(b,14),0,dp(b,14),0);
            b.setCompoundDrawablePadding(0);
        }
    }
    static void field(EditText edit){
        StateListDrawable bg=new StateListDrawable();
        for(boolean focus:new boolean[]{true,false}){
            GradientDrawable fill=new GradientDrawable();
            fill.setCornerRadius(dp(edit,16));fill.setColor(Color.WHITE);
            fill.setStroke(dp(edit,1),focus?ACTION:0x457d7d7d);
            bg.addState(focus?new int[]{android.R.attr.state_focused}:new int[0],fill);
        }
        edit.setBackgroundTintList(null);
        edit.setBackground(bg);
        edit.setPadding(dp(edit,13),dp(edit,9),dp(edit,13),dp(edit,9));
        edit.setMinHeight(dp(edit,46));edit.setTextSize(15);
        edit.setTextColor(INK);edit.setHintTextColor(0xff626262);
    }
    static void dialog(AlertDialog d){
        for(int which:new int[]{AlertDialog.BUTTON_POSITIVE,AlertDialog.BUTTON_NEGATIVE,AlertDialog.BUTTON_NEUTRAL}){
            Button b=d.getButton(which);
            if(b==null||b.getVisibility()!=View.VISIBLE)continue;
            button(b,which==AlertDialog.BUTTON_POSITIVE);
            if(which==AlertDialog.BUTTON_NEUTRAL)b.setTextColor(0xff303030);
            if(b.getLayoutParams() instanceof android.view.ViewGroup.MarginLayoutParams params){
                params.setMargins(dp(b,4),dp(b,4),dp(b,4),dp(b,4));
                b.setLayoutParams(params);
            }
        }
    }
}
