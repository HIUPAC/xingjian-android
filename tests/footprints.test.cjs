'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const F=require('../app/src/main/assets/travelmap.js');
const P=require('../app/src/main/assets/passport.js');
const cityRows=require('../app/src/main/assets/trailcities.js');
const clock='2026-10-04',d='2026-10-03';
const id=n=>'auto_'+n.toString(16).padStart(32,'0');
const receipt=(n,city,date=d)=>({id:id(n),city,date});
const trip=(city='上海',uid='t')=>({uid,city,date:'2026-10-02',days:[{},{}]});
const note=(id,city,extra={})=>({id,city,date:d,text:'风从桥上经过。',mood:'松弛',photos:[],trip:'',...extra});
const range=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));

test('足迹 · 计划本身不点亮；合格到访去重，写入失败可重试，只关联唯一同城同行期',()=>{
  const t=trip(),db={trips:[t]};
  assert.deepEqual(P.receive(db,[],clock).entries,[]);
  const raw=[receipt(1,'上海市'),receipt(1,'上海'),receipt(2,'上海'),receipt(3,'杭州')];
  const next=P.receive(db,raw,clock,F.canonical);
  assert.equal(db.passport,undefined);
  assert.equal(next.added.length,2);
  assert.equal(next.added[0].automatic,true);
  assert.equal(next.added[0].trip,'t');
  assert.equal(next.added[1].trip,'');
  assert.equal(next.added[0].date,d);
  assert.deepEqual(next.added[0].photos,[]);
  const replay=P.receive({...db,passport:next.entries},raw,clock,F.canonical);
  assert.deepEqual(replay.added,[]);
  assert.deepEqual(replay.entries,next.entries);
  const ambiguous=[t,trip('上海市','t2')];
  assert.equal(P.receive({trips:ambiguous},raw,clock).added[0].trip,'');
  assert.equal(P.receive({trips:[{...t,trash:true}]},raw,clock).added[0].trip,'');
  assert.equal(P.receive(db,[receipt(6,'上海',clock)],clock).added[0].trip,'');
});
test('足迹 · 人工记忆优先，别名不叠盖；错误、未来、满额记录不可被确认丢弃',()=>{
  const first=note('u','Tokyo');
  const next=P.receive({passport:[first]},[receipt(1,'东京'),receipt(2,'上海','2031-11-10'),null,
    receipt(3,'南京','2026-02-29'),{...receipt(4,'南京'),id:'other'},receipt(5,'城\n市')],clock,F.canonical);
  assert.deepEqual(next.entries,[first]);assert.deepEqual(next.done,[id(1)]);
  const db={passport:range(3000,n=>note('m'+n,'南京市'))};
  const full=P.receive(db,[receipt(6,'南京'),receipt(7,'苏州')],clock);
  assert.deepEqual(full.done,[id(6)]);
  assert.equal(full.entries.length,3000);
  assert.deepEqual(P.receive({passport:[note(id(7),'杭州')]},[receipt(7,'苏州')],clock).added,[]);
});
test('足迹 · 在已确认的短时换乘窗口排除过境；回程、取消、已订住宿或分属两个行程不拦截',()=>{
  const train={kind:'train',from:'北京南站',to:'南京南站',date:d,endTime:'10:00',status:'used'};
  const onward={kind:'flight',from:'南京禄口国际机场T2',to:'上海浦东机场',date:d,time:'12:30',status:'confirmed'};
  const itinerary=(...orders)=>({...trip(),orders});
  const queue=[receipt(1,'南京市')];
  const qualified=(...orders)=>P.receive({trips:[itinerary(...orders)]},queue,clock,F.canonical);
  const skip=qualified(train,onward);
  assert.equal(skip.added.length,0);assert.deepEqual(skip.skipped,['南京市']);assert.deepEqual(skip.done,[id(1)]);
  for(const fix of [{status:'cancelled'},{status:'pending'},{time:'16:01'},{to:'北京大兴国际机场'},
    {date:clock},{time:''},{from:'北京南站'}]){
    assert.equal(qualified(train,{...onward,...fix}).added.length,1);
  }
  for(const kind of ['stay','ticket']){
    assert.equal(qualified(train,onward,{kind,city:'南京市',date:d,status:'confirmed'}).added.length,1);
  }
  assert.equal(P.connection([itinerary(train),itinerary(onward)],'南京',d),false);
  assert.equal(P.connection([{...itinerary(train,onward),trash:true}],'南京',d),false);
  const overnight=itinerary({...train,endTime:'23:20'},{...onward,time:'01:15',date:clock});
  assert.ok(P.connection([overnight],'南京',d));assert.ok(P.connection([overnight],'南京',clock));
  assert.equal(P.connection([overnight],'南京','2026-10-02'),false);
});
test('足迹 · 手工标注按 0.1 度保存，文本备份无照片 ID，重复导入保留原日记',()=>{
  const entry=note('m1','旅人小镇',{anchor:[1206,314],photos:['a'.repeat(32)],automatic:true});
  P.validate([entry]);
  const [g]=P.groups([entry]);
  assert.equal(F.point(g).x,120.6);assert.ok(Math.abs(F.latitude(F.point(g).y)-31.4)<1e-6);
  const saved=P.portable([entry]);assert.deepEqual(saved[0].anchor,[1206,314]);
  assert.equal(saved[0].automatic,true);assert.deepEqual(saved[0].photos,[]);
  const prior=[note('m1','旅人小镇')];
  P.merge(prior,saved,new Map(),()=>0);assert.equal(prior.length,1);assert.deepEqual(prior[0].anchor,[1206,314]);
  for(const invalid of [[120.51,31.21],[1,2,3],null,'[1,2]',[0,841],[1801,234],[NaN,2]]){
    assert.throws(()=>P.validate([{...entry,anchor:invalid}]));
  }
  assert.throws(()=>P.validate([{...entry,automatic:1}]));
  assert.equal(F.point({name:'远方小镇'}),null);
});
test('足迹 · 地图仅匹配已知地名，不将未知名称放到默认坐标',()=>{
  assert.ok(cityRows.length>6000);
  for(const [s,x,y] of cityRows){
    assert.ok(Number.isFinite(x)&&x>=-180&&x<=180&&Number.isFinite(y)&&Math.abs(y)<85);
    assert.ok(s&&s.length<=32);
  }
  for(const [s,city] of [['南京市','南京'],['Hong Kong','香港'],['東京','东京'],
    ['New York City','纽约'],['Paris','巴黎'],['澳门特别行政区','澳门'],['江苏省南京市','南京'],['Green Bay','格林贝'],
    ['苏州市姑苏区','苏州'],['Nanjing','南京'],['Shanghai','上海'],['Xi’an','西安'],
    ['马鞍山市和县','马鞍山'],['南京市鼓楼区','南京'],['上海市静安区','上海']]){
    assert.equal(F.lookup(s)?.[0],city);
  }
  for(const s of ['',null,'鼓楼区','没有这个小镇','javascript:alert(1)','<img>'])assert.equal(F.lookup(s),null);
});
test('足迹 · 跨日期变更线的城市按更短的范围构图，缩放时指尖下的地标不漂移',()=>{
  const points=[{x:179,y:20,key:'a'},{x:-179,y:28,key:'b'}],w=345,h=370;
  const c=F.fit(points,w,h,50);
  assert.ok(Math.abs(c.x)>170);
  for(const p of points){
    const [x,y]=F.project(p,c,w,h);
    assert.ok(x>40&&x<w-40&&y>40&&y<h-40);
    const cam=F.cameraAt(c,{x,y},{x:x+10,y:y-15},w,h,2);
    const [a,b]=F.project(p,cam,w,h);assert.ok(Math.abs(x+10-a)<1e-6&&Math.abs(y-15-b)<1e-6);
  }
  const near=[{x:120,y:30},{x:120.05,y:30.05},{x:125,y:32}];
  assert.deepEqual(F.clusters(near,{x:122,y:30,s:35},w,h).map(g=>g.items.length),[2,1]);
  assert.equal(F.clusters([],{x:122,y:30,s:35},w,h).length,0);
  for(const p of [-84,-30,0,27.51,84])assert.ok(Math.abs(p-F.latitude(F.north(p)))<1e-8);
  for(const pts of [[],near.slice(0,1),near,[...near,...points]])assert.ok(F.fit(pts,w,h).s>0);
});

test('足迹 · 地图及纪念册以视口裁切，放大时不重复回放整块陆地遮罩',()=>{
  const previous=globalThis.Path2D;
  try{
    for(const [w,h,scale,cam] of [
      [345,370,1,{x:108,y:F.north(32),s:7}],
      [345,370,1,{x:119.7,y:F.north(31.6),s:117}],
      [345,370,1,{x:104.06,y:F.north(30.67),s:2220}],
      [1052,503,2.4,{x:120.6,y:F.north(31.30),s:58}],
      [1052,503,2.4,{x:119.7,y:F.north(31.6),s:374}],
      [345,370,1,{x:179.97,y:F.north(-16),s:46}],
    ]){
      const margin=9*scale;
      let rects=0,land=null;
      globalThis.Path2D=class{
        count=0;
        moveTo(x,y){
          assert.ok(x>=-margin&&x<=w+margin&&y>=-margin&&y<=h+margin);
          this.count++;
        }
        lineTo(x,y){this.moveTo(x,y);}
        closePath(){}
      };
      const ctx={save(){},restore(){},rect(){},beginPath(){},stroke(){},fillText(){},
        fill(path){land??=path;},fillRect(){rects++;},clip(path){assert.equal(path,undefined);}};
      F.backdrop(ctx,w,h,cam,[],scale);
      assert.ok(rects<=2);
      if(cam.x<170)assert.ok(land.count>=4);
      if(cam.s>=50)assert.ok(land.count<2500);
    }
  }finally{
    if(previous===undefined)delete globalThis.Path2D;
    else globalThis.Path2D=previous;
  }
});
