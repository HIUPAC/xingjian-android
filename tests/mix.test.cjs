'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const base='../app/src/main/assets/';
const Mix=require(base+'mix.js'),Q=require(base+'quotes.js'),B=require(base+'bookings.js'),Regions=require(base+'regions.js');
const date=Q.day(Q.shanghai().slice(0,10),1),end=Q.day(date,1);
const q={kind:'bundle',source:'offline',route:'rail',adults:2,rooms:1,ages:[],from:'甲城',to:'乙城',start:date,end,rt:true,
  hotel:true,scenic:'甲园',visit:2,fast:true,economy:false,preference:'均衡'};
const x={kind:'rail',from:'甲城',to:'乙城',name:'G12',variant:'二等座',time:'09:00',cents:12000,
  unit:'person',adults:2,rooms:1,vendor:'门店',at:Date.now(),id:'out',inclusive:true,start:date,end:date};
const book=[x,{...x,from:q.to,to:q.from,name:'D9',cents:8800,time:'15:50',start:end,end,id:'back'},
  {...x,kind:'hotel',name:'甲馆',variant:'大床房',from:'',time:'',cents:19900,unit:'room',id:'stay',end},
  {...x,kind:'ticket',name:'甲园',variant:'成人票',from:'',time:'',cents:3200,unit:'person',id:'park',start:end,end}];
const offline=(input=q,notes=book)=>Mix.lookup(input,notes,()=>true,()=>{},()=>{throw Error('意外联网');});
const webId='12451212-1234-5678-1234-12345678901';
test('只用手填组合：人数、返程方向、离店及参观日，均以已记录明细为准',async()=>{
  const result=await offline();
  assert.equal(result.errors.length,0);assert.equal(result.rows.length,1);
  const o=result.rows[0];
  assert.equal(o.total,67900);assert.equal(Q.split(o)[0].amount,41600);
  assert.equal(Q.until(o),Math.min(x.at+86400000,Date.parse(date+'T09:00:00+08:00')));
  assert.equal(B.targets(o,q)[1].from,q.to);assert.equal(B.targets(o,q)[1].start,end);
  assert.equal(B.targets(o,q)[2].variant,'大床房');assert.equal(B.targets(o,q)[3].start,end);
  assert.equal(Q.brief(q,[{...o,id:'Q1'}]).choices.length,1);
  for(const change of [{adults:3},{fast:true,rt:true,from:'丙城'},{scenic:'乙园'},{visit:1}]){
    assert.equal((await offline({...q,...change})).rows.length,0);
  }
  for(const change of [{ages:[6]},{breakfast:true}])await assert.rejects(offline({...q,...change}));
  assert.equal((await offline(q,[...book.slice(1),{...x,name:'K55'}])).rows.length,0);
});
test('不完整的报价仅展示，不作为小计或模型预算；过时及不适用的票种不匹配',async()=>{
  const partial=await offline(q,[...book.slice(1),{...x,inclusive:false}]);
  assert.equal(partial.rows[0].total,null);assert.equal(partial.rows[0].unit,null);
  assert.equal(Q.brief(q,partial.rows).choices.length,0);
  for(const change of [{at:x.at-86400001},{variant:'学生票'},{name:'甲园北门'}]){
    assert.equal((await offline(q,[...book.slice(0,3),{...book[3],...change}])).rows.length,0);
  }
});
test('网页和手填整合：只保留各自的跳转引用；不同方案复用同一酒店查询，不复用过期价',async()=>{
  const calls=[];
  const result=await Mix.lookup({...q,source:'mix',route:'both',rt:false,scenic:''},[],()=>true,()=>{},async a=>{
    calls.push(a);const rail=a.kind==='rail',hotel=a.kind==='hotel';
    return {at:Date.now(),rows:[hotel?{kind:'hotel',title:'甲馆',unit:22500,booking:webId+1}:
      {kind:a.kind,code:rail?'G125':'CA1201',title:'报价',time:'13:50',duration:'2h21m',stationFrom:'甲',stationTo:'乙',
        stockNote:'6张',fareClass:rail?'二等座':'经济舱',unit:8900,booking:webId+(rail?2:3)}]};
  });
  assert.equal(calls.filter(c=>c.kind==='hotel').length,1);
  assert.equal(result.rows.length,2);
  const [train,plane]=result.rows;
  assert.equal(train.parts[0].amount,17800);assert.equal(plane.parts[0].amount,null);
  assert.equal(Q.brief(q,result.rows).choices.length,0);
  assert.equal(B.targets(train,q)[0].quoted.booking,webId+2);
  assert.equal(B.targets(plane,q)[1].quoted.booking,webId+1);
  assert.equal(plane.parts[1].display,'¥225起');
  assert.ok(Q.expired(train,train.at+600001));
});
test('同日不能拼出返程早于到达的路线；用户取消后不再读取下一页',async()=>{
  const day={...q,source:'mix',rt:true,end:date,visit:1,hotel:false};
  let events=0;
  const request=async a=>{
    events++;
    const ticket=a.kind==='ticket';
    return {at:Date.now(),rows:[ticket?{kind:'ticket',vendor:'去哪儿',title:'成人票',level:'product',unit:3200,
        booking:webId+7,scenicName:'甲园',ticketName:'成人票'}:
      {kind:'rail',code:'G125',title:'报价',time:a.to===q.to?'13:50':'14:40',duration:'2h21m',stationFrom:a.from,stationTo:a.to,
        stockNote:'6张',fareClass:'二等座',unit:8900,booking:webId+events}]};
  };
  const r=await Mix.lookup(day,[],()=>true,()=>{},request);
  assert.equal(r.rows.length,0);assert.match(r.errors[0],/衔接/);
  events=0;
  assert.equal(await Mix.lookup(day,[],()=>events===0,()=>{},request),null);
  assert.equal(events,1);
});
test('航班须同时核对日期上下文、出发时间、真实机场，不把市代码或另一机场当同一航段',()=>{
  const item={kind:'flight',title:'CA123',time:'07:00',origin:'北京首都国际机场',dest:'上海虹桥国际机场',from:'北京',to:'上海'};
  const row={kind:'flight',code:'CA123',time:'07:00',stationFrom:'首都 T3',stationTo:'虹桥 T2',departureIata:'PEK',arrivalIata:'SHA',booking:webId+2};
  assert.ok(B.agrees(item,row));assert.ok(!B.agrees(item,{...row,time:'07:05'}));
  assert.ok(!B.agrees({...item,arrivalIata:'PVG'},row));assert.ok(!B.agrees({...item,dest:'浦东'},row));
  assert.ok(B.agrees({...item,arrivalIata:'SHA',departureIata:'PEK'},row));
});
test('城市级查价：保留真实城市名，未确认的街道和同名区县不能发给第三方',()=>{
  for(const label of ['西安','长沙','上海','武汉','南京','重庆','北京','深圳','石家庄','乌鲁木齐'])assert.doesNotThrow(()=>Regions.checkTown(label));
  for(const label of ['朝阳区','鼓楼区','西湖区','中山路55号','某地某街','123456789'])assert.throws(()=>Regions.checkTown(label));
});

test('分项组合限定去返程时只采用已选择的班次及方向',async()=>{
  const exact=await offline({...q,outNo:'G12',backNo:'D9'});
  assert.equal(exact.rows.length,1);
  const others=await offline({...q,outNo:'G21',backNo:'D9'});
  assert.equal(others.rows.length,0);
});
test('预订核对不可将另一日、反方向及其他入住时段的链接带入行程',()=>{
  const t={kind:'rail',title:'G12',from:q.from,to:q.to,start:date};
  const row={kind:'rail',code:'G12',booking:webId+1,query:{start:date,from:q.from,to:q.to}};
  assert(B.agrees(t,row));assert(!B.agrees({...t,start:end},row));
  assert(!B.agrees({...t,from:q.to,to:q.from},row));
  const stay={kind:'hotel',title:'甲馆',to:q.to,start:date,end};
  const offer={kind:'hotel',title:'甲馆',query:{start:date,end,to:q.to},booking:webId+2};
  assert(B.agrees(stay,offer));
  assert(!B.agrees({...stay,end:Q.day(end,1)},offer));
  assert(!B.agrees({...stay,to:'丙城'},offer));
});

test('地址匹配去除行政区间隔，但保留楼幢、单元和房号的斜线与连字符',()=>{
  const hit=Regions.exact(Regions.match('中国 江苏省 / 南京市 / 鼓楼区 中山路 2-1号 3/4 室'));
  assert.equal(hit.district,'鼓楼区');assert.equal(hit.suffix,'中山路 2-1号 3/4 室');
});
