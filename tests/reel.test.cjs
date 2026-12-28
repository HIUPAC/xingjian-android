'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const P=require('../app/src/main/assets/passport.js');
const R=require('../app/src/main/assets/reel.js');
const city='南京',date='2024-04-07',later='2025-01-03';
const key=name=>name==='Nanjing'?city:P.key(name);
const id=n=>n.toString(16).padStart(32,'0');
const shot=(i,k=2,q=65,h=1)=>[id(i),k,q,h];
const row=(shots,other={})=>({shots,city,date,stay:true,...other});
const note=(data={})=>({id:'m1',city,date,mood:'',text:'',photos:[],...data});
let serial=0;
const uid=()=>'x_'+(++serial);
const add=(db,groups)=>R.merge(db,groups,uid,key);
const plan=(db,rows)=>R.plan(db,rows,later,key);

test('只给可信的时间和城市分组，一个证据也不能凭空补出',()=>{
  assert.deepEqual(plan({},[]),{groups:[],transfers:0,repeats:0});
  for(const bad of [{date:'2024-02-30'},{date:'2050-01-01'},{date:'1880-12-15'},
    {stay:1},{city:' '},{city:'南京\n杭州'},{shots:null},{shots:[['content://image',1,2,3]]},
    {shots:[shot(1,11)]},{shots:[shot(1,1,102)]},{shots:[shot(1,1,1.3)]},{shots:[shot(1,1,0,5)]}]){
    assert.throws(()=>plan({},[row([shot(1)],bad)]));
  }
  assert.throws(()=>plan({},null));
  const {groups,repeats}=plan({},[row([shot(1),shot(1),shot(2)]),row([shot(1),shot(3)],{city:'东京',stay:false})]);
  assert.equal(repeats,2);assert.deepEqual(groups.map(x=>[x.city,x.shots.length,x.certain]),[[city,2,true],['东京',1,false]]);
});

test('车站外围只提示，不能借同城同日手记或另一组的可信标记自动盖章',()=>{
  const db={passport:[note({text:'城墙',mood:'惊喜'})]};
  const prompts=plan(db,[
    row([shot(1)],{stationEdge:true,stay:false}),
    row([shot(2)],{stationEdge:false,stay:false}),
    row([shot(3)],{stationEdge:true,stay:true,date:later})
  ]).groups;
  assert.deepEqual(prompts.map(g=>[g.stationEdge,g.certain]),[[false,true],[true,false],[true,false]]);
  const approved=add(db,prompts.filter(g=>g.certain));
  assert.equal(approved.added,1);
  assert.deepEqual(approved.entries[0].photos,[id(2)]);
  assert.equal(approved.entries[0].stationEdge,undefined);
  assert.equal(approved.entries[0].text,'城墙');
  assert.throws(()=>plan(db,[row([shot(4)],{stationEdge:'true'})]));
});

test('同城同日补全；不同日不能借用旧行程作停留证据，自动跳过已收录',()=>{
  const db={passport:[note({city:'Nanjing',photos:[id(1)]})]};
  const {groups,repeats}=plan(db,[row([shot(1),shot(2)],{stay:false}),row([shot(3)],{stay:false,date:later})]);
  assert.equal(repeats,1);assert.deepEqual(groups.map(g=>[g.city,g.certain]),[['Nanjing',true],['Nanjing',false]]);
  const r=add(db,groups);assert.equal(r.fresh,0);assert.equal(r.cities,1);assert.equal(r.entries.length,2);
  assert.deepEqual(r.entries[1].frames,[null,[2,65,1]]);
  assert.equal(P.groups(r.entries).length,1);
  assert.equal(add({passport:r.entries},groups).added,0);
});

test('有接续订单的换乘可否决一组照片；计划本身不证明去过',()=>{
  const order={kind:'train',status:'confirmed',date};
  const t={uid:'t',city,date,days:[{}],orders:[
    {...order,from:'北京南站',to:'南京南站',time:'07:00',endTime:'10:00'},
    {...order,from:'南京站',to:'上海站',time:'12:00',endTime:'14:00'}
  ]};
  const r=plan({trips:[t]},[row([shot(1),shot(2)])]);
  assert.equal(r.transfers,2);assert.deepEqual(r.groups,[]);
  assert.equal(plan({trips:[t]},[row([shot(1)],{stationEdge:true})]).transfers,1);
  t.orders[1].status='cancelled';
  assert.equal(plan({trips:[t]},[row([shot(2)],{stay:false})]).groups[0].certain,false);
  const groups=plan({trips:[t]},[row([shot(2)])]).groups;
  assert.equal(add({trips:[t]},groups).entries[0].trip,'t');
  assert.equal(add({trips:[t,{...t,uid:'b'}]},groups).entries[0].trip,'');
});

test('新照片不覆盖原文、封面、定位锚点；9 张换页；撤回只还原改动过的记录',()=>{
  const original=note({text:'从巷口走到桥下',mood:'松弛',anchor:[1188,320],automatic:true,photos:[id(1)],cover:id(1)});
  const db={passport:[original]};
  const result=add(db,[row(Array.from({length:10},(_,i)=>shot(i+2)))]);
  assert.equal(result.entries.length,2);assert.equal(result.added,10);
  assert.deepEqual(original.photos,[id(1)]);
  const same=result.entries.find(e=>e.id===original.id);
  assert.equal(same.photos.length,9);assert.equal(same.frames[0],null);assert.equal(same.mood,original.mood);assert.equal(same.text,original.text);
  assert.equal(P.groups(result.entries)[0].cover,original.cover);
  assert.deepEqual(result.entries[0].anchor,original.anchor);
  const second=add({passport:result.entries},[row([shot(20)],{date:later})]);
  const unrelated=note({id:'onGPS',date:later,city:'澳门'});
  const reverted=R.undo(second.entries.concat(unrelated),[result.undo,second.undo]);
  assert.deepEqual(reverted,[original,unrelated]);
  const changed=structuredClone(second.entries);changed[0].text='新的日记';
  assert.throws(()=>R.undo(changed,[second.undo]),/改动/);
  assert.throws(()=>R.undo([],[result.undo]),/变化/);
});

test('模型主题只用于整理和提问，不对画面、地名或心情编故事。封面有手动优先级',()=>{
  const {entries}=add({},[row([shot(1,1,88),shot(2,1,96),shot(3,3,84)]),row([shot(4,2,82,4)],{date:later})]);
  assert.ok(entries.every(e=>!e.text&&!e.mood));
  const g=P.groups(entries)[0],day=g.items[1];
  assert.deepEqual(R.tag(day),['山野','建筑']);assert.match(R.caption(day),/山路/);
  assert.equal(g.cover,id(2));
  assert.deepEqual(R.ranked(g).map(x=>x.id),[id(2),id(4),id(3),id(1)]);
  day.cover=id(1);assert.equal(R.ranked(g)[0].id,id(1));
  delete day.cover;day.illustrated=true;assert.equal(P.groups(entries)[0].cover,'');
  assert.deepEqual(R.tag(note()),[]);assert.ok(R.caption(note()));
});

test('含图备份、纯文字备份可先后导入，不错位也不重复；不接收伪造帧标签',()=>{
  const {entries}=add({},[row([shot(1,3),shot(2,2)])]);
  const plain=P.portable(entries);
  assert.equal(plain[0].frames,undefined);assert.deepEqual(plain[0].photos,[]);
  const restore=structuredClone(entries);restore[0].photos=[id(3),id(4)];
  P.merge(plain,restore,new Map(),uid);
  assert.deepEqual(plain[0].frames,entries[0].frames);assert.deepEqual(plain[0].photos,[id(3),id(4)]);
  P.merge(plain,restore,new Map(),uid);assert.equal(plain.length,1);P.validate(plain);
  for(const frames of [[],[0,2],[[1,55,4]],[null,[1,101,2]],[null,[-1,10,2]],[null,'photo']]){
    assert.throws(()=>P.validate([{...entries[0],frames}]));
  }
});

test('6000 张同日照片按线性游标分配，容量溢出显式报告，不出现空记录',()=>{
  const rows=[row(Array.from({length:6000},(_,i)=>shot(i)))];
  const {entries,added,skipped,undo}=add({},plan({},rows).groups);
  assert.equal(added,6000);assert.equal(skipped,0);assert.equal(entries.length,667);
  assert.equal(entries.at(-1).photos.length,6);
  assert.equal(new Set(entries.flatMap(e=>e.photos)).size,6000);
  assert.ok(Buffer.byteLength(JSON.stringify(entries))<1024*1024);
  const extra=add({passport:entries},[row([shot(6001)])]);
  assert.equal(extra.added,0);assert.equal(extra.skipped,1);
  assert.deepEqual(R.undo(entries,[undo]),[]);
  const full=Array.from({length:3000},(_,i)=>note({id:'n'+i,city:'北京'}));
  assert.equal(add({passport:full},[row([shot(0)])]).skipped,1);
  assert.equal(add({passport:full},[row([shot(0)],{city:'北京'})]).added,1);
});

test('跨城市按时间、主题和自己的笔记检索；同一张图须同时符合画面和时段',()=>{
  const entries=[
    note({photos:[id(1),id(2)],frames:[[1,87,1],[2,44,4]],text:'和朋友在桥上'}),
    note({city:'西安',date:'2024-11-10',photos:[id(3)],frames:[[1,88,4]]}),
    note({city:'武汉',date:'2024-12-22',photos:[id(4)]})
  ];
  const hit=q=>R.search(entries,q,'2025-03-15')?.flatMap(d=>d.photos);
  assert.deepEqual(R.collections(entries),[{count:2,name:'山野'},{count:1,name:'水岸'}]);
  assert.deepEqual(hit('去年春天的山野'),[id(1)]);
  assert.deepEqual(hit('夜里的山野'),[id(3)]);
  assert.deepEqual(hit('南京市 夜里 山野'),[]);
  assert.deepEqual(hit('2024年11月'),[id(3)]);
  assert.deepEqual(hit('去年冬天'),[id(4)]);
  assert.deepEqual(hit('4月 水岸 朋友'),[id(2)]);
  assert.deepEqual(hit('2024-04-07'),[id(1),id(2)]);
  assert.deepEqual(hit('去年 五月 美食'),[]);
  assert.equal(hit('南京'),undefined);
});

test('检索区分日期和月份，别名不放宽同一张照片的时段要求',()=>{
  const entries=[
    note({city:'南京',date:'2024-07-07',photos:[id(1),id(2)],frames:[[5,83,4],[5,70,2]]}),
    note({city:'南京',date:'2024-07-10',photos:[id(3)],frames:[[5,78,4]]}),
    note({city:'北京',date:'2024-11-02',photos:[id(4)],frames:[[4,82,1]]})
  ];
  const hit=q=>R.search(entries,q,'2025-03-15')?.flatMap(d=>d.photos);
  assert.deepEqual(hit('2024-07-07'),[id(1),id(2)]);
  assert.deepEqual(hit('去年七月7号晚上 美食'),[id(1)]);
  assert.deepEqual(hit('去年11月2日 清晨'),[id(4)]);
  assert.deepEqual(hit('去年十一月 早上 街巷'),[id(4)]);
  assert.deepEqual(hit('2024年7月中午的美食'),[id(2)]);
});

test('跨城主题卡片只接收检索命中的照片，不附原始关键词、手记、城市或心情',()=>{
  const entries=[
    note({city:'南京',date:'2024-07-07',photos:[id(1),id(2),id(3)],frames:[[5,92,4],[5,83,4],[1,99,4]],
          text:'私人内容',mood:'期待',cover:id(3)}),
    note({city:'苏州',date:'2024-07-10',photos:[id(4),id(5)],frames:[[5,77,4],[5,99,1]],text:'私人内容'})
  ];
  const hits=R.search(entries,'去年夏天 夜里 美食 私人内容','2025-03-15');
  const card=R.story(entries,hits);
  assert.equal(card.name,'美食');
  assert.deepEqual(card.picks.map(p=>p.id),[id(1),id(4),id(2)]);
  assert.deepEqual(Object.keys(card.picks[0]),['id','date']);
  assert.doesNotMatch(JSON.stringify(card),/南京|苏州|期待|私人内容|去年夏天/);
  assert.equal(R.story(entries,null),null);
  assert.equal(R.story(entries,[]),null);
  assert.equal(R.story(entries,R.search(entries,'2024年','2024-12-31')).name,'旅行片段');
});
