package cn.xingjian.local;

/**
 * A candidate exists only in the running service. Count real, independent location
 * fixes using elapsedRealtime (not the wall clock). Never count a timer or a route.
 */
final class VisitEvidence {
    static final long MIN=60_000L;
    static final int WALK_MINUTES=45, REST_MINUTES=120, GAP_MINUTES=12;
    private long start,last,motionAt,slowAt,lastPause;
    private double slowX,slowY,peakAway;
    private boolean stopped;
    private int city=-1,samples,slowCount;
    private double anchorX,anchorY,anchorError,prevX,prevY,prevError;
    private String began;
    private boolean moved,confirmed;
    private String state="等待新的精确定位";
    String status(){return state;}
    String date(){return began;}
    void reset(String reason){
        city=-1;samples=0;start=last=motionAt=slowAt=0;
        stopped=false;lastPause=0;slowX=slowY=peakAway=0;
        anchorX=anchorY=prevX=prevY=prevError=anchorError=0;
        began=null;moved=confirmed=false;state=reason;
    }
    void expire(long now){
        if(city>=0&&now-last>GAP_MINUTES*MIN)reset("定位间隔太长，等待重新判断");
    }
    boolean offer(int code,double x,double y,double accuracy,double speed,long fix,long now,String date) {
        expire(now);
        if(fix<=0||fix>now+1000||now-fix>60000||fix<=last||!VisitAtlas.valid(x,y)||
                !Double.isFinite(accuracy)||accuracy<=0||accuracy>100||!Double.isFinite(speed)){
            if(city<0)state="等待更准确的位置";
            return false;
        }
        if(code==VisitAtlas.HUB){reset("在交通枢纽附近，不计入到访");return false;}
        if(speed>4.2){reset("正在移动，暂不计入到访");return false;}
        if(code<0){reset("城市不明确，暂不计入到访");return false;}
        if(code!=city){
            reset("开始判断停留");
            city=code;start=last=fix;began=date;slowCount=samples=1;
            slowAt=fix;slowX=anchorX=prevX=x;slowY=anchorY=prevY=y;anchorError=prevError=accuracy;
            return false;
        }
        long gap=fix-last;
        // Independent providers often report the same fix several times.
        if(gap<90_000L)return false;
        double segment=VisitAtlas.distance(prevX,prevY,x,y);
        double rate=Math.max(0,segment-prevError-accuracy)*1000d/gap;
        if(rate>3.8||segment>1800){
            reset("移动较快，等待稳定停留");return false;
        }
        // Reject a slow drive through town as well. Three or more observations
        // over at least nine minutes must stay close to one stationary reference.
        if(VisitAtlas.distance(slowX,slowY,x,y)>125){
            slowAt=fix;slowX=x;slowY=y;slowCount=1;
        }else if(++slowCount>=3&&fix-slowAt>=9*MIN){
            stopped=true;lastPause=fix;
        }
        // A second sustained stop or a walk outside the original accuracy circles.
        // A single drifting fix is insufficient. A long stationary visit also counts.
        double walked=VisitAtlas.distance(anchorX,anchorY,x,y)-accuracy-anchorError;
        if(walked>=180&&rate<2.8){
            if(motionAt==0)motionAt=fix;
            if(fix-motionAt>=3*MIN)moved=true;
        }else motionAt=0;
        prevX=x;prevY=y;prevError=accuracy;
        samples++;last=fix;
        if(confirmed)return false;
        long minutes=(fix-start)/MIN;
        // A single pause at the start of a long, one-way crawl is weak evidence:
        // wait until there is another pause, or the person has walked back.
        // A scalar peak suffices; no sequence of positions is kept.
        peakAway=Math.max(peakAway,walked);
        boolean passing=walked>1250&&peakAway-walked<250&&fix-lastPause>18*MIN;
        if(passing){state="还在持续前行，等待当地停留";return false;}
        if(samples>=6&&stopped&&(minutes>=REST_MINUTES||moved&&minutes>=WALK_MINUTES)){
            confirmed=true;state="已完成停留判断，继续记录下一站";return true;
        }
        state="已观察 "+minutes+" 分钟"+(moved?" · 有步行或活动迹象":" · 等待活动或长时停留");
        return false;
    }
}
