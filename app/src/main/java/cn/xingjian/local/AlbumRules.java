package cn.xingjian.local;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.ResolverStyle;
import java.util.*;

/** Pure local rules, also used in the host JVM tests. No wall-clock timezone conversion. */
final class AlbumRules {
    static final int MAX_PHOTOS=6000;
    private static final DateTimeFormatter EXIF=DateTimeFormatter.ofPattern("uuuu:MM:dd HH:mm:ss",Locale.ROOT)
            .withResolverStyle(ResolverStyle.STRICT);
    private static final LocalDate EARLIEST=LocalDate.of(1900,1,1);
    static LocalDateTime taken(String original,String digitized) {
        for(String value:new String[]{original,digitized}){
            if(value==null||value.length()>30)continue;
            try{
                LocalDateTime t=LocalDateTime.parse(value.trim(),EXIF);
                if(!t.toLocalDate().isBefore(EARLIEST))return t;
            }catch(java.time.DateTimeException ignored){}
        }
        return null;
    }
    static int light(int hour){return hour<5||hour>=19?4:hour<11?1:hour<16?2:3;}
    static boolean passing(double speed,String ref){
        if(!Double.isFinite(speed)||speed<=0)return false;
        double kmh=speed*("N".equalsIgnoreCase(ref)?1.852:"M".equalsIgnoreCase(ref)?1.609344:1);
        return kmh>25;
    }

    // Coordinates live only until we have built the local groups; do not serialise Shot.
    static final class Shot {
        final String id,city,date;
        final long seconds;
        final int hour,theme,quality;
        final double x,y;
        final boolean stationEdge;
        Shot(String id,String city,LocalDateTime t,double lng,double lat,int theme,int quality){
            this(id,city,t,lng,lat,theme,quality,false);
        }
        Shot(String id,String city,LocalDateTime t,double lng,double lat,int theme,int quality,boolean edge){
            stationEdge=edge;
            this.id=id;this.city=city;this.date=t.toLocalDate().toString();hour=light(t.getHour());
            seconds=t.toEpochSecond(ZoneOffset.UTC); // ordering of camera wall times, not a UTC capture claim
            x=lng;y=lat;this.theme=theme;this.quality=quality;
        }
    }
    static final class Day {
        final String city,date;
        final List<Shot> shots=new ArrayList<>();
        final boolean stationEdge;
        boolean stayed;
        Day(Shot p){city=p.city;date=p.date;stationEdge=p.stationEdge;}
    }
    /**
     * Sliding [15 min, 8 h] time window per city. A cell spans at least the
     * search radius at the highest latitude of this city. Thus even near the
     * poles only nine cells need probing. Check metres, not cell membership.
     * Keep older candidates too: a more recent shot on the far side of the
     * same cell must not hide a genuine stay. Time is the camera's wall time.
     */
    static List<Day> group(List<Shot> photos) {
        Map<String,List<Shot>> cities=new LinkedHashMap<>();
        // Never let a station-edge photo support a stay, even across midnight
        // or alongside a legitimate visit to the same city on the same day.
        Map<String,Day> review=new LinkedHashMap<>();
        for(Shot p:photos){
            if(p.stationEdge)
                review.computeIfAbsent(p.city+p.date,k->new Day(p)).shots.add(p);
            else cities.computeIfAbsent(p.city,k->new ArrayList<>()).add(p);
        }
        List<Day> all=new ArrayList<>(review.values());
        for(Day d:all)d.shots.sort(Comparator.comparingLong(s->s.seconds));
        for(List<Shot> city:cities.values()){
            city.sort(Comparator.comparingLong(s->s.seconds));
            Map<String,Day> days=new LinkedHashMap<>();
            double pole=0;
            for(Shot p:city){
                days.computeIfAbsent(p.date,k->new Day(p)).shots.add(p);
                pole=Math.max(pole,Math.abs(p.y));
            }
            double scale=111195d/1601,west=city.get(0).x;
            double xScale=scale*Math.cos(Math.toRadians(pole));
            long[] cells=new long[city.size()];
            for(int i=0;i<city.size();i++){
                Shot p=city.get(i);
                double dx=Math.IEEEremainder(p.x-west,360);
                cells[i]=(long)Math.floor(dx*xScale)*65536L+(long)Math.floor(p.y*scale);
            }
            Map<Long,ArrayDeque<Shot>> bins=new HashMap<>();
            int lo=0,hi=0;
            for(int i=0;i<city.size();i++){
                Shot p=city.get(i);
                Day today=days.get(p.date);
                while(hi<i&&p.seconds-city.get(hi).seconds>=900){
                    bins.computeIfAbsent(cells[hi],k->new ArrayDeque<>()).addLast(city.get(hi));
                    hi++;
                }
                while(lo<hi&&p.seconds-city.get(lo).seconds>8*3600){
                    ArrayDeque<Shot> lane=bins.get(cells[lo]);
                    lane.removeFirst();
                    if(lane.isEmpty())bins.remove(cells[lo]);
                    lo++;
                }
                // At most two calendar dates in the window. Once both have a
                // witness, the denser the album, the more pair checks we skip.
                if(lo==hi)continue;
                Day first=days.get(city.get(lo).date);
                if(today.stayed&&first.stayed)continue;
                search:
                for(int dx=-1;dx<=1;dx++)for(int dy=-1;dy<=1;dy++){
                    ArrayDeque<Shot> lane=bins.get(cells[i]+dx*65536L+dy);
                    if(lane==null)continue;
                    for(Shot earlier:lane){
                        Day other=days.get(earlier.date);
                        if(today.stayed&&other.stayed)continue;
                        if(VisitAtlas.distance(p.x,p.y,earlier.x,earlier.y)<=1600){
                            today.stayed=other.stayed=true;
                            if(first.stayed)break search;
                        }
                    }
                }
            }
            all.addAll(days.values());
        }
        all.sort(Comparator.comparing((Day d)->d.date).reversed().thenComparing(d->d.city));
        return all;
    }

    // Coarse, non-personal themes for the bundled ImageNet 1K label order.
    // Do not infer who a person is, their mood, a city, or a travel date from pixels.
    private static final byte[] SCENES=new byte[1000];
    private static void set(int theme,int... classes){for(int i:classes)SCENES[i]=(byte)theme;}
    static {
        Arrays.fill(SCENES,0,398,(byte)7); // animals
        set(1,970,972,974,979,980);
        set(2,437,449,460,536,718,973,975,976,977,978);
        set(3,406,425,442,483,497,500,525,538,562,624,649,663,668,682,698,727,821,825,832,835,839,853,858,873,888,900,915);
        set(4,424,454,476,498,582,703,704,788,865,919,920);
        set(5,415,440,441,467,469,504,505,509,550,572,809,849,922);
        Arrays.fill(SCENES,923,958,(byte)5);Arrays.fill(SCENES,959,970,(byte)5);
        set(6,580,984,985,986,988,989,990,991,992,993,994,995,996,997);
        set(8,404,405,444,466,468,472,484,510,547,565,576,603,612,625,628,654,665,670,694,705,779,780,814,820,829,871,874,914);
        set(9,401,402,420,486,513,541,546,558,566,579,594,683,699,776,819,854,875,889);
        set(10,429,430,450,522,574,671,672,701,736,768,795,801,802,805,852,890,981,983);
    }
    static int theme(float[] p){
        if(p.length!=1000)return 0;
        float[] sums=new float[11];
        int top=0;
        for(int i=0;i<p.length;i++){
            if(!Float.isFinite(p[i])||p[i]<0||p[i]>1.01f)return 0;
            sums[SCENES[i]]+=p[i];
            if(p[i]>p[top])top=i;
        }
        int k=SCENES[top];
        if(k==0||p[top]<.115f||sums[k]<.30f)return 0;
        // 398 labels feed "animals". A large pooled score alone often just
        // reflects textured backgrounds. Require strong single-class evidence.
        if(k==7&&(p[top]<.50f||p[top]<sums[k]*.55f))return 0;
        for(int i=1;i<sums.length;i++)if(i!=k&&sums[i]*1.20f>=sums[k])return 0;
        return k;
    }
}
