package cn.xingjian.local;

import java.time.LocalDateTime;
import java.util.*;
import static cn.xingjian.local.AlbumRules.*;

public final class AlbumRulesTest {
    private static int checks;
    static void verify(boolean ok){if(!ok)throw new AssertionError("album "+checks);checks++;}
    static final LocalDateTime NOON=LocalDateTime.of(2024,2,29,12,0);
    static Shot p(int seconds,double x,double y){
        return new Shot("p"+seconds,"上海",NOON.plusSeconds(seconds),x,y,0,60);
    }
    static boolean pair(int seconds,double x,double y){
        return group(List.of(p(0,121,31),p(seconds,x,y))).stream().allMatch(d->d.stayed);
    }
    // Compare the index with an intentionally slow exact reference on test-only points.
    static void reference(List<Shot> photos){
        Set<String> expected=new HashSet<>(),actual=new HashSet<>();
        for(Shot x:photos)for(Shot y:photos){
            long dt=x.seconds-y.seconds;
            if(x.city.equals(y.city)&&dt>=900&&dt<=8*3600&&VisitAtlas.distance(x.x,x.y,y.x,y.y)<=1600){
                expected.add(x.city+x.date);expected.add(y.city+y.date);
            }
        }
        int count=0;long latest=Long.MAX_VALUE;
        for(Day d:group(photos)){
            if(d.stayed)actual.add(d.city+d.date);
            count+=d.shots.size();
            for(int i=1;i<d.shots.size();i++)verify(d.shots.get(i-1).seconds<=d.shots.get(i).seconds);
            long first=d.shots.get(0).seconds/86400;
            verify(first<=latest);latest=first;
        }
        verify(expected.equals(actual));verify(count==photos.size());
    }
    public static void main(String[] args){
        verify(taken(null,null)==null);
        verify(taken("2024:02:29 12:00:00","2020:02:01 15:00:20").equals(NOON));
        verify(taken("2023:02:29 12:00:00","2024:02:29 12:00:00").equals(NOON));
        verify(taken("2024:02:29 24:00:00","1899:12:21 10:00:00")==null);
        verify(taken("2024-02-29 23:52:03","0000:00:00 00:00:00")==null);
        verify(passing(14,"N")&&passing(16,"M")&&passing(26,null)&&!passing(25,"K"));
        verify(!passing(-30,"K")&&!passing(Double.NaN,"N"));
        verify(light(4)==4&&light(5)==1&&light(11)==2&&light(16)==3&&light(19)==4);
        verify(group(List.of()).isEmpty());
        verify(!pair(899,121,31)&&pair(900,121,31)&&pair(28800,121,31)&&!pair(28801,121,31));
        verify(pair(1200,121.016,31)&&!pair(1200,121.018,31));
        verify(!pair(2700,121.5,31));
        verify(!group(List.of(p(0,121,31))).get(0).stayed);
        List<Day> midnight=group(List.of(p(43500,121,31),p(42500,121,31)));
        verify(midnight.size()==2&&midnight.get(0).stayed&&midnight.get(1).stayed);
        verify(midnight.get(0).date.equals("2024-03-01")&&midnight.get(1).date.equals("2024-02-29"));
        reference(List.of(p(0,179.998,62),p(1000,-179.999,62),p(1500,179.975,62)));
        reference(List.of(p(0,121,31),new Shot("a","苏州",NOON.plusHours(1),121,31,5,40)));
        Shot edgeEarly=new Shot("edge1","上海",NOON.minusMinutes(30),121,31,3,60,true);
        Shot edgeLate=new Shot("edge2","上海",NOON.plusMinutes(30),121,31,3,60,true);
        List<Day> mixed=group(List.of(edgeLate,p(0,121,31),edgeEarly));
        verify(mixed.size()==2&&mixed.stream().noneMatch(d->d.stayed));
        Day ring=mixed.stream().filter(d->d.stationEdge).findFirst().orElseThrow();
        verify(ring.shots.equals(List.of(edgeEarly,edgeLate)));
        List<Day> confirmed=group(List.of(p(0,121,31),edgeEarly,p(1800,121,31)));
        verify(confirmed.size()==2&&confirmed.stream().allMatch(d->d.stationEdge!=d.stayed));
        Shot next=new Shot("edge3","上海",NOON.plusHours(13),121,31,3,50,true);
        verify(group(List.of(next,edgeLate,p(41400,121,31))).stream().noneMatch(d->d.stayed));
        Random random=new Random(634);
        for(int test=0;test<100;test++){
            List<Shot> list=new ArrayList<>();
            double y=(test%3==0?78:test%3==1?31:-60);
            for(int i=0;i<48;i++)list.add(p(random.nextInt(86400*5),121+random.nextDouble()*.07,y+random.nextDouble()*.05));
            reference(list);
        }
        List<Shot> burst=new ArrayList<>();
        for(int n=0;n<MAX_PHOTOS;n++)burst.add(p(n,121,31));
        verify(group(burst).get(0).stayed&&group(burst).get(0).shots.size()==MAX_PHOTOS);
        float[] animal=new float[1000];
        animal[281]=.24f;animal[282]=.22f;animal[283]=.19f;verify(theme(animal)==0);
        animal[281]=.51f;animal[282]=.26f;animal[283]=.23f;verify(theme(animal)==0);
        animal[281]=.75f;animal[282]=.21f;animal[283]=.04f;verify(theme(animal)==7);
        float[] score=new float[1000];
        verify(theme(score)==0&&theme(new float[12])==0);
        score[974]=.22f;verify(theme(score)==0);
        score[972]=.14f;verify(theme(score)==1);
        score[978]=.2f;score[975]=.17f;verify(theme(score)==0);
        score[978]=.5f;verify(theme(score)==2);
        score[0]=Float.NaN;verify(theme(score)==0);
        System.out.println("AlbumRules: "+checks+" checks passed");
    }
}
