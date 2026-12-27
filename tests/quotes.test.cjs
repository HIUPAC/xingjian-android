'use strict';
// Small contract fixtures, offline only. The Android module contains no price fixtures.
const {test}=require('node:test'),assert=require('node:assert/strict');
const Q=require('../app/src/main/assets/quotes.js');
const at=Date.parse('2028-02-28T08:00:00+08:00');
const q={kind:'rail',from:'甲城',to:'乙城',adults:2,rooms:1,ages:[],start:'2028-02-28',end:'2028-03-01',preference:'省钱'};
const parse=(input,body)=>Q.parse(input,{body,at});
const train={trainNum:'G12',departStationName:'甲城西',destStationName:'乙城东',departureTime:'2028-02-28 19:29',arrivalTime:'2028-02-29 01:00',
  duration:'5时31分',price:{edzPrice:'72.5',ydzPrice:'165',rwPrice:'238.50',yzPrice:'',tdzPrice:'2xx'},seatAvailable:{edzNum:99,ydzNum:0,rwNum:1}};
const flight={flightNumber:'AA123',departureAirport:'甲',arrivalAirport:'乙',departureTime:'2028-02-28 09:05',arrivalTime:'2028-02-28 11:05',
  basePrice:'166',totalTax:'28.5',remainingSeats:'2',totalDuration:'2h0m',cabinClass:'经济舱'};
const hotel={hotelId:60,hotelName:'旅舍',lowestPrice:155,roomTypes:[{roomTypeName:'大床房',bedType:'双人床',maxOccupancy:2,ratePlans:[{rmbPrices:'155.20',count:1,cancelDesc:'不可退'}]}]};
const ticket={resName:'入场',startPrice:'55',startDate:'2028-02-01',departsDate:'2028-02-28',endDate:'2028-02-29'};
const bq={...q,kind:'bundle',route:'rail',hotel:true,rt:true,scenic:'景区',visit:2,budget:130000};
const info=n=>({currency:'CNY',totalAmount:n});
const pack=()=>({success:true,data:{priceInfo:{...info(1000.05),scope:'SELECTED_RESOURCES',verificationStatus:'ESTIMATED'},resources:[
  {resourceType:'HOTEL',priceInfo:info(500.05),hotel:{hotelName:'旅舍',stay:{checkInDate:q.start,checkOutDate:q.end,nights:2,roomCount:1}}},
  {resourceType:'TRAIN',priceInfo:{...info(200),quantity:2},train:{trainNo:'G12',duration:'1时09分',departDate:q.start,departureTime:'13:00'}},
  {resourceType:'TRAIN',priceInfo:{...info(180),quantity:2},train:{trainNo:'G13',duration:'1时01分',departDate:q.end,departureTime:'15:00'}},
  {resourceType:'TICKET',priceInfo:{...info(120),quantity:2},ticket:{scenicName:'景区',ticketResourceName:'入场',useDate:'2028-02-29',personTypeName:'ADULT'}}
]}});
test('金额使用整数分，起价、区间、掩码和空白都不能参与计算',()=>{
  for(const v of [null,0,'0.0','4xx','80起','99~120','-12','NaN','0.001','1e9','1,0','¥11,000,000','免费','待核对',[],{},Infinity])
    assert.equal(Q.cents(v),null);
  assert.equal(Q.cents('0.00',true),0);
  assert.equal(Q.cents('￥ 1,533.45元'),153345);assert.equal(Q.cents('0.01'),1);
  assert.equal(Q.price(9999099),'¥99,990.99');assert.equal(Q.price(null),'待核价');
  assert.equal(Q.price(700000),'¥7,000');
});
test('以北京时间校验真实人数、闰日和合法往返日期',()=>{
  assert.equal(Q.day(q.start,1),'2028-02-29');
  assert.equal(Q.shanghai(Date.parse('2028-02-28T16:10:00Z')),'2028-02-29 00:10');
  assert.equal(Q.validate(bq,q.start),'');assert.equal(Q.validate({...q,kind:'ticket',scenic:'景点',to:''},q.start),'');
  for(const change of [{from:q.to},{from:''},{to:''},{start:'2028-02-31'},{end:'2028-02-15'},{ages:[-1]},{adults:0},{adults:10},{rooms:3},
    {visit:4},{route:'both',ages:[1]},{hotel:false,scenic:''},{route:'flight',ages:[0]},{ages:[3.5]},{ages:[2,3,4,5,6,7]}])
    assert.ok(Q.validate({...bq,...change},q.start));
  assert.ok(Q.validate({...q,kind:'hotel',end:q.start},q.start));
});
test('火车：按席别和人数核算，保留余量不足标记、跨日和实际车站',()=>{
  const rows=parse(q,{data:[train]});
  assert.equal(rows.length,3);assert.equal(rows[0].total,14500);assert.equal(rows[0].minutes,331);
  assert.equal(rows[0].until,'01:00 +1');assert.equal(rows[0].stationFrom,train.departStationName);
  assert.equal(rows[1].stock,0);assert.equal(rows[2].total,null);
  assert.equal(Q.ordered(rows)[0].total,14500);
});
test('火车：余量不明、过时、日期不符、出发前过期和空价',()=>{
  const row=(...a)=>parse(q,{data:a.map(x=>({...train,...x}))});
  assert.ok(row({seatAvailable:{}}).every(r=>r.total===null));
  assert.ok(row({departureTime:'2028-02-28 07:59'}).every(r=>r.total===null));
  assert.deepEqual(row({departureTime:'2028-02-27 08:30'},{price:{}},{trainNum:''}),[]);
  assert.deepEqual(parse(q,{successCode:false,data:[train]}),[]);
  const r=row({departureTime:'2028-02-28 08:01'})[0];
  assert.equal(Q.expired(r,at),false);assert.equal(Q.expired(r,at+60000),true);
  assert.equal(Q.expired(row({})[0],at+600000),true);
  assert.equal(Q.expired(r,at-61000),true);
});
test('核对车次必须同站同日，不能把停售席位选入预算',()=>{
  const spec={...q,kind:'seat',stationFrom:train.departStationName,stationTo:train.destStationName,code:train.trainNum};
  const data={trainInfo:{...train,departsDate:q.start,departTime:'13:23',arriveTime:'16:23'},seatInfo:[
    {seatName:'一等',leftNumber:3,price:200.55,seatStatus:'有'},{seatName:'二等',leftNumber:10,price:80,seatStatus:'停售'}]};
  const rows=parse(spec,{data});
  assert.equal(rows[0].total,40110);assert.equal(rows[1].total,null);
  for(const change of [{code:'ZZ'},{stationTo:'另一站'},{start:q.end}])
    assert.deepEqual(parse({...spec,...change},{data}),[]);
});
test('机票：税费加一次；缺失税费、遮挡、缺票不能参加总价比较',()=>{
  const a=parse({...q,kind:'flight'},{data:[flight,{...flight,totalTax:'0'},{...flight,totalTax:null},
    {...flight,basePrice:'2xx'},{...flight,remainingSeats:'1'},{...flight,totalTax:'xx'}]});
  assert.deepEqual(a.map(x=>x.total),[38900,33200,null,null,null]);assert.equal(a[0].minutes,120);
  assert.match(a[2].info,/待核对/);assert.equal(Q.ordered(a)[0],a[1]);
});
test('同航班舱位详情展示行李和退改，不接受错号或多航段拼接',()=>{
  const body={flightInfo:[{...flight}],cabinInfo:[{basePrice:'365',totalTax:'16',remainingSeats:'4',refundChangeRule:'不可退',baggageInfo:'无托运'}]};
  let target={...q,kind:'cabin',code:flight.flightNumber};
  const rows=parse(target,body);
  assert.equal(rows[0].total,76200);assert.match(rows[0].info,/无托运/);
  assert.deepEqual(parse({...target,code:'ZZ999'},body),[]);
  assert.deepEqual(parse(target,{...body,flightInfo:[flight,flight]}),[]);
});
test('酒店：起价不当全程总价，房型仅在单间单晚且库存及住客上限匹配时计费',()=>{
  const r=parse({...q,kind:'hotel'},{hotels:[hotel]})[0];
  assert.equal(r.unit,15500);assert.ok(r.floor);assert.equal(r.total,null);
  const room={...q,kind:'room',hotelId:60,end:'2028-02-29'};
  assert.equal(parse(room,hotel)[0].total,15520);
  for(const change of [{rooms:2},{end:'2028-03-01'},{ages:[8]}])assert.equal(parse({...room,...change},hotel)[0].total,null);
  assert.equal(parse(room,{...hotel,hotelId:61}).length,0);
  assert.equal(parse(room,{...hotel,roomTypes:[{...hotel.roomTypes[0],maxOccupancy:undefined}]})[0].total,null);
});
test('门票：即使起价日期恰好相同也只报起价，排除跨可售期、遮挡与空金额',()=>{
  const rows=parse({...q,kind:'ticket',scenic:'景区'},{tickets:[ticket,{...ticket,startPrice:'1xx'},{...ticket,endDate:'2028-02-27'},{...ticket,startPrice:null}]});
  assert.equal(rows.length,1);assert.equal(rows[0].unit,5500);assert.equal(rows[0].total,null);
  assert.match(rows[0].tag,/起价/);
});
test('行程组合：按平台选中资源小计，不再按人数相乘，不拆成人或儿童价',()=>{
  const [o]=parse(bq,pack());assert.equal(o.total,100005);
  assert.equal(o.minutes,130);assert.equal(o.parts[3].amount,12000);assert.match(o.tag,/预估/);
  const b=pack();delete b.data.resources[1].priceInfo;
  assert.equal(parse(bq,b)[0].parts[1].amount,null);
  assert.equal(parse(bq,b)[0].total,100005);
});
test('行程组合：不参与不完整、错误币种、票种、返程、数量或小计不符的预算',()=>{
  for(const alter of [
    d=>{d.priceInfo.totalAmount=500;}, d=>{d.priceInfo.currency='USD';},d=>{d.priceInfo.scope='OTHER';},d=>{d.priceInfo.verificationStatus='';},
    d=>{d.resources.shift();},d=>{d.resources.push(d.resources[3]);},d=>{d.resources[2].train.departDate=q.start;},
    d=>{d.resources[0].hotel.stay.roomCount=2;},d=>{d.resources[1].priceInfo.quantity=1;},d=>{d.resources[1].train.departureTime='07:00';},
    d=>{d.resources[3].ticket.useDate=q.end;},d=>{d.resources[3].ticket.scenicName='另一处';},d=>{d.resources[3].ticket.personTypeName='CHILD';}]){
    const b=pack();alter(b.data);assert.ok(parse(bq,b).every(o=>o.total===null));
  }
});
test('机票往返用一份联合报价；只能采用日期和方向完整的航段',()=>{
  const query={...bq,route:'flight'},b=pack();
  b.data.resources.splice(1,2,{resourceType:'FLIGHT',priceInfo:info(380),flight:{
    outboundItems:[{flightNo:'AA1',departureTime:q.start+' 09:35'}],returnItems:[{flightNo:'AA2',departureTime:q.end+' 20:30'}]}});
  assert.equal(parse(query,b)[0].total,100005);
  const ins=b.data.resources[1].flight;
  ins.returnItems[0].departureTime=q.start+' 20:30';assert.equal(parse(query,b)[0].total,null);
  ins.returnItems=[];assert.equal(parse(query,b)[0].total,null);
});
test('MiMo 仅接收去标识化、未过期的候选报价，输出只采信已存在编号',()=>{
  const now=Date.now(),rows=Array.from({length:20},(_,i)=>({id:'Q'+(i+1),kind:'rail',at:now,total:100*(i+1),unit:100*(i+1),minutes:120-i,
     title:'私人名称',time:i<10?'09:10':'08:30'}));
  const input=Q.brief({...q,secret:'未共享'},rows.concat([{id:'bad',total:null,at:now},{id:'old',total:1,at:now-620000}]));
  const t=JSON.stringify(input);assert.doesNotMatch(t,/未共享|私人名称|bad|old/);
  assert.ok(input.choices.length<=12&&input.choices.some(c=>c.id==='Q20'));
  assert.throws(()=>Q.model({pick:'bad'},input));
  assert.throws(()=>Q.model({pick:'Q5'},{choices:[]}));
  assert.deepEqual(Q.model({pick:'Q1',alternatives:['Q1','Q2','Q2','Q99','Q3','Q4'],focus:'cost',amount:1},input),
      {pick:'Q1',alternatives:['Q2','Q3'],focus:'支出'});
  assert.equal(Q.model({pick:'Q1',focus:'陌生文本'},input).focus,'综合条件');
});
test('组合资源乱序：识别真正去程、分项汇总、余票和房间容量，不把返程当去程过期',()=>{
  const b=pack(),s=b.data.resources;
  const [h,t,back]=s;
  back.train.departureTime='07:00';
  t.train.seatName='一等座';
  s.reverse();
  h.hotel.room={maxOccupancy:2,ratePlan:{breakfastCountsPerNight:[2,2],cancellationPolicy:'FREE_CANCELLATION'}};
  const [o]=parse(bq,b);
  assert.equal(o.total,100005);assert.equal(o.time,'13:00');assert.ok(o.features.includes('可免费取消'));
  assert.ok(o.features.includes('一等座')&&o.features.includes('含早餐'));
  assert.deepEqual(Q.split(o).map(l=>l.amount),[12000,38000,50005]);
  delete t.priceInfo;assert.deepEqual(Q.split(parse(bq,b)[0]),[]);
  h.hotel.room.maxOccupancy=1;assert.equal(parse(bq,b)[0].total,null);
  h.hotel.room.maxOccupancy=2;t.train.remainingCount='1';assert.equal(parse(bq,b)[0].total,null);
  t.train.remainingCount='5';t.train.departureCityName='乙城';assert.equal(parse(bq,b)[0].total,null);
});
test('机票回程缺日期、人群数量不符和被遮挡金额不能算作完整方案',()=>{
  const query={...bq,route:'flight'},b=pack();
  const f={outboundItems:[{flightNo:'AA1',departureTime:q.start+' 09:35'}],returnItems:[{flightNo:'AA2',departureTime:'20:30'}]};
  b.data.resources.splice(1,2,{resourceType:'FLIGHT',priceInfo:info(380),flight:f});
  const total=()=>parse(query,b)[0].total;
  assert.equal(total(),null);f.returnItems[0].departureDate=q.end;assert.equal(total(),100005);
  f.returnItems[0].arrivalCityName='丙';assert.equal(total(),null);
  f.returnItems[0].arrivalCityName=q.from+'市';assert.equal(total(),100005);
  const money=b.data.resources[1].priceInfo;
  money.adultPrice={quantity:1};assert.equal(total(),null);
  money.adultPrice.quantity=2;assert.equal(total(),100005);
  money.totalAmount='3xx';assert.equal(total(),null);
});
test('仅允许已知席别进入建议，十分钟、出发时刻两种到期边界均生效',()=>{
  const row={...parse(q,{data:[train]})[0],at:Date.now(),departAt:null,id:'Q1',fareClass:'二等座 · 敏感文本'};
  const b=Q.brief(q,[row]);assert.deepEqual(b.choices[0].features,['二等座']);
  assert.doesNotMatch(JSON.stringify(b),/敏感文本|甲城西|G12/);
  assert.equal(Q.until(row),row.at+600000);
  assert.equal(Q.expired(row,row.at+599999),false);assert.equal(Q.expired(row,row.at+600000),true);
  row.departAt=row.at+4000;assert.equal(Q.until(row),row.departAt);
  assert.ok(Q.expired(row,row.at+4000));
});
test('同条件两地比较：按城市正确分开地标与景区，不重复使用另一座城市的报价',()=>{
  const pair={...bq,pair:true,route:'both',keyword:'车站',other:'丙城',otherKeyword:'广场',otherScenic:'乙园'};
  const items=Q.cases(pair);
  assert.deepEqual(items.map(v=>[v.route,v.to,v.scenic,v.keyword]),[
    ['rail','乙城','景区','车站'],['rail','丙城','乙园','广场'],['flight','乙城','景区','车站'],['flight','丙城','乙园','广场']]);
  for(const it of items)assert.equal(Q.validate(it,'2028-02-25'),'');
  assert.throws(()=>Q.cases({...pair,other:'乙城市'}));
  assert.throws(()=>Q.cases({...pair,otherScenic:''}));
  assert.equal(Q.cases({...pair,pair:false}).length,2);
  assert.equal(Q.cases({...q,pair:true}).length,1);
});

test('指定班次与酒店时，拒绝替代房型、不同价计划、缺项及替代车次',()=>{
  const pick={...bq,outNo:'G12',backNo:'G13',roomRef:'selection',roomPin:{name:'旅舍',type:'双人房',plan:'无早'}};
  const p=pack();p.data.resources[0].hotel.room={roomTypeName:'双人房',ratePlan:{ratePlanName:'无早'}};
  assert.equal(parse(pick,p)[0].total,100005);
  assert.equal(parse({...pick,outNo:'G13'},p).length,0);
  assert.equal(parse({...pick,backNo:'G14'},p).length,0);
  assert.equal(parse({...pick,roomPin:{...pick.roomPin,type:'单人房'}},p).length,0);
  assert.equal(parse({...pick,roomPin:{...pick.roomPin,plan:'含早'}},p).length,0);
  p.data.resources.shift();
  assert.equal(parse(pick,p).length,0);
  assert.equal(Q.validate({...bq,backNo:'G14',rt:false},q.start),'请核对班次号与所选交通方式。');
  assert.notEqual(Q.validate({...bq,outNo:'G12',pair:true},q.start),'');
  assert.equal(Q.validate({...bq,route:'flight',outNo:'KN5978',backNo:'KN5977'},q.start),'');
  assert.notEqual(Q.validate({...bq,route:'flight',outNo:'KN5978#KN5966'},q.start),'');
});
