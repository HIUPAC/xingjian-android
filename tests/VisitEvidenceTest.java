package cn.xingjian.local;

/** Test-only synthetic location sequences. The shipping service has no test clock or feed. */
public final class VisitEvidenceTest {
    static int checks;
    private static void verify(boolean yes){checks++;if(!yes)throw new AssertionError("visit "+checks);}
    private static final long BASE=3600000L,MIN=60000;
    private static final String DAY="2026-12-29";
    private static final class Route {
        final VisitEvidence v=new VisitEvidence();
        int stamps;
        boolean fix(int city,double minute,double metres,double speed){
            return fix(city,minute,metres,speed,10,0);
        }
        boolean fix(int city,double minute,double metres,double speed,double accuracy,int age){
            long time=BASE+(long)(minute*MIN);
            boolean result=v.offer(city,120.56,31.30+metres/111195d,accuracy,speed,time,time+age*1000L,
                    minute<35?DAY:"2026-12-30");
            if(result)stamps++;
            return result;
        }
    }
    public static void main(String[] args) {
        Route walk=new Route();
        for(int t=0;t<45;t+=3)verify(!walk.fix(1,t,t<18?0:355,0));
        verify(walk.fix(1,45,358,0));
        verify(DAY.equals(walk.v.date())); // first stable date survives midnight
        for(int t=48;t<=150;t+=3)verify(!walk.fix(1,t,350,0));
        verify(walk.stamps==1);
        for(int t=153;t<=198;t+=3)walk.fix(2,t,t<180?20:270,0);
        verify(walk.stamps==2);
        Route rest=new Route();
        for(int t=0;t<120;t+=3)verify(!rest.fix(18,t,t%33,0));
        verify(rest.fix(18,120,20,0));
        Route station=new Route(),train=new Route(),coach=new Route(),border=new Route(),brief=new Route();
        for(int i=0;i<=180;i+=3){
            verify(!station.fix(VisitAtlas.HUB,i,0,0));
            verify(!train.fix(33,i,i*1000,52));
            // Stuck in slow traffic, but no local stop within a walking radius.
            verify(!coach.fix(33,i,i*35,1));
            verify(!border.fix(i%6,i,i*33,0));
            verify(!brief.fix(i%15==0?VisitAtlas.UNCERTAIN:1,i,i*40,0));
        }
        Route crawl=new Route();
        // An initial traffic jam and then over two hours of one-way progress
        // should not become a stamp. Once actually settled it can qualify.
        for(int i=0;i<=147;i+=3)verify(!crawl.fix(44,i,Math.max(0,i-12)*70,i<=12?0:1.2));
        for(int i=150;i<=168;i+=3)crawl.fix(44,i,135*70,0);
        verify(crawl.stamps==1);
        Route circuit=new Route();
        for(int i=0;i<=48;i+=3)circuit.fix(45,i,Math.max(0,i-9)*70,1.2);
        verify(circuit.stamps==0);
        for(int i=51;i<=63;i+=3)circuit.fix(45,i,(87-i)*70,1.2);
        verify(circuit.stamps==1);
        Route layover=new Route();
        for(int i=0;i<=225;i+=3){
            int code=i<90||i>=120?VisitAtlas.HUB:1;
            verify(!layover.fix(code,i,i%36*15,0));
        }
        Route gap=new Route(),jitter=new Route(),drive=new Route(),sparse=new Route();
        for(int t=0;t<115;t++){
            if(t%50<30)verify(!gap.fix(2,t,t%50*21,0));
            verify(!jitter.fix(2,t,t==21?470:t%3,0));
            verify(!drive.fix(3,t,t<13?0:300,t%26==4?9:0));
            verify(!sparse.fix(1,t,t*7,0,t%18==0?5:250,0));
        }
        Route drift=new Route(),stale=new Route();
        for(int t=0;t<=165;t+=3){
            verify(!drift.fix(8,t,t*30,0,10,93));
            verify(!stale.fix(8,0,0,0));
        }
        Route bad=new Route();
        verify(!bad.fix(8,2,0,Double.NaN));
        verify(!bad.fix(8,3,0,0,Double.NaN,0));
        verify(!bad.fix(8,4,0,0,101,0));
        verify(!bad.fix(8,6,0,0,0,0));
        verify(!bad.fix(8,7,0,0,10,-4));
        verify(!bad.fix(8,9,Double.NaN,0));
        verify(bad.v.date()==null);
        Route home=new Route();
        home.fix(0,0,0,0);home.fix(0,10,40,0);home.v.expire(BASE+23*MIN);
        verify(home.v.date()==null);
        for(int t=26;t<=56;t+=3)verify(!home.fix(0,t,t>40?333:0,0));
        home.v.reset("已停止");verify(home.v.date()==null);
        Route spaced=new Route();
        for(int t=0;t<=48;t+=12)verify(!spaced.fix(20,t,t>24?470:0,0)); // 5 fixes are not 6
        verify(!spaced.fix(20,49,470,0)); // duplicate provider fix
        verify(spaced.fix(20,52,470,0));
        System.out.println("VisitEvidence: "+checks+" checks passed");
    }
}
