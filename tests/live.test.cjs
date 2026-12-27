'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const I=require('../app/src/main/assets/inventory.js');
const L=require('../app/src/main/assets/live.js');
const B=require('../app/src/main/assets/bookings.js');
const Q=require('../app/src/main/assets/quotes.js');
const M=require('../app/src/main/assets/mix.js');
const at=Date.now(),start=Q.day(Q.shanghai(at).slice(0,10),4),end=Q.day(start,2);
const ref='61487151-4a52-4193-b524-ae74ae0c92fd';
const settings={start,end,adults:2,ages:[],rooms:1,from:'上海',to:'北京',source:'live'};
const q={...settings,kind:'flight',end:start};
const flight={kind:'flight',title:'测试航班',vendor:'Kiwi.com',adults:2,partyPrice:true,unit:12200,total:12200,
  time:'14:31',departAt:Date.parse(start+'T14:31:00+08:00'),fareClass:'经济舱',booking:ref,start,code:'TEST',currency:'CNY'};
const tour={...settings,kind:'ticket',from:'',to:'上海市',scenic:'上海中心大厦',end:start};
const option={kind:'ticket',title:'票种',ticketName:'118th Floor Observation Deck Ticket',ticketLabel:'成人票',
  scenicName:'Shanghai Tower Ticket',level:'dated',vendor:'JTR',adults:2,unit:2345,total:4690,currency:'CNY',start,booking:ref};
const room={...settings,kind:'hotel',from:'',keyword:'旅行旅馆'};
const rate={kind:'hotel',start,end,ages:[],ticketName:'',title:'大床房',hotelName:'旅行旅馆',room:'大床房',rooms:1,
  adults:2,nights:2,level:'dated',booking:ref,vendor:'Brek',currency:'USD',foreign:3000,total:20288,unit:20288,
  taxIncluded:true,exchangeDay:start,exchangeRate:'6.76267'};
test('机票使用平台多位旅客合计，只按匹配人数币种舱位的报价核算一次',()=>{
  const decode=v=>I.decode(q,{provider:'kiwi',at,rows:[{...flight,...v}]});
  const a=decode({})[0];assert.equal(a.total,12200);assert.match(a.tag,/全员含税/);
  for(const bad of [{currency:'HKD'},{total:24400},{adults:1},{partyPrice:false},{fareClass:'公务舱'},
    {start:end},{booking:'https://example.com/'},{time:'15:30'},{total:0},{vendor:'别家'}])assert.deepEqual(decode(bad),[]);
  assert(!L.applicable(q,{...a,channel:'',tax:null}));
  assert(!L.applicable(q,{...a,departAt:at-1}));
});
test('实名票种按日期逐项核验，两张成人票、二人套票不重复乘，跨产品撤销',async()=>{
  assert.equal(I.english(tour.to),'Shanghai');
  const list={at,choices:[{ref,title:'Shanghai Tower Ticket'}],provider:'jtr'};
  let calls=[];
  const r=await I.lookup(tour,()=>true,async input=>{
    calls.push(input);if(!input.ref)return list;
    return {at,rows:[option,{...option,total:3040,unit:3040,pack:true,ticketLabel:'2 人套票'},
      {...option,unit:470,pack:true,total:940,ticketLabel:'2 人套票'},{...option,total:1234},
      {...option,ticketLabel:'儿童票'},{...option,ticketLabel:'儿童票',total:null}],provider:'jtr'};
  });
  assert.equal(calls.length,2);assert(!calls[0].scenic&&!calls[0].from);assert.equal(calls[1].ref,ref);
  assert.deepEqual(r.rows.map(x=>x.total),[4690,3040,null]);assert.equal(B.targets(r.rows[0],tour)[0].variant,option.ticketName);
  assert.equal(I.choose(tour,[...list.choices,...list.choices]),null);
  assert.equal(I.choose(tour,[{title:'Shanghai Zoo Ticket'}]),null);
  let valid=true;
  assert.equal(await I.lookup(tour,()=>valid,async()=>{valid=false;return list;}),null);
});
test('房型实价和外币口径分开；只接纳原币已含税且与查询日期人数房数一致的报价',()=>{
  const decode=patch=>I.decode(room,{at,provider:'brek',rows:[{...rate,...patch}]});
  const row=decode({})[0];assert.equal(row.original,'US$30');assert.equal(row.total,20288);assert(row.indicative);
  const selection=B.targets(row,room)[0];assert.equal(selection.title,'旅行旅馆');assert.equal(selection.variant,'大床房');
  for(const bad of [{taxIncluded:false},{currency:'CNY'},{ages:[8]},{hotelName:''},{rooms:2},{nights:1},{unit:null},{room:''},{exchangeDay:''}])
    assert.deepEqual(decode(bad),[]);
  const noFX=decode({total:null,unit:null})[0];assert.equal(noFX.original,'US$30');assert(!L.applicable(room,noFX));
});
test('授权缺失或受限：不唤起额外授权页面，选用公开报价；不要求账号',async()=>{
  for(const connected of [false,true]){
    let attempts=0;
    const r=await L.run(q,{connected,tuniu:async()=>{attempts++;throw Error('受限');},
      send:async arg=>{assert.equal(arg.provider,'kiwi');return {at,provider:'kiwi',rows:[flight]};}});
    assert.equal(r.rows.length,1);assert.equal(attempts,Number(connected));
  }
});
test('酒店检索只返回目录，明确选到门店后再查询对应入住日、人数和房型',async()=>{
  const listing={at,body:{hotels:[{hotelName:'旅行旅馆',hotelId:'187',lowestPrice:0}]}};
  const calls=[];
  const tuniu=async arg=>{
    calls.push(arg);
    return arg.kind==='hotel'?listing:{at,body:{hotelId:187,hotelName:'旅行旅馆',roomTypes:[
      {roomTypeName:'标准房',maxOccupancy:2,ratePlans:[{rmbPrices:'212.13',count:4}]}]}};
  };
  const r=await L.run({...room,end:Q.day(start,1)},{connected:true,tuniu,send:async()=>assert.fail()});
  assert.equal(r.rows[0].total,21213);
  assert.equal(calls.length,2);assert.equal(calls[1].hotelId,'187');assert.equal(calls[1].adults,2);
  assert.equal(calls[0].start,calls[1].start);assert(!r.options[0].unit);
  const mismatch=await L.run({...room,keyword:'另一家'},{connected:true,tuniu,send:async()=>assert.fail()});
  assert.equal(mismatch.rows.length,0);assert.equal(calls.length,3);
});
test('只合计同一房型每一晚独立的价格，缺晚、错日或错误总额都拒收',()=>{
  const row={at,roomRef:ref},data={at,start,end,rooms:1,total:48291,stock:1,days:[{day:start,amount:26111},{day:Q.day(start,1),amount:22180}]};
  assert.equal(I.itemize(room,row,data).total,48291);
  for(const bad of [{total:52222},{rooms:2},{end:start},{stock:0},{at:at-600000},{days:[...data.days].reverse()},{days:[data.days[0]]}])
    assert.equal(I.itemize(room,row,{...data,...bad}),null);
});
test('组合查询用分项的真实总额，外币保留估算标志，预订带上原商品规格',async()=>{
  const plan={...settings,kind:'bundle',route:'flight',hotel:true,source:'dynamic',keyword:'旅行旅馆',rt:false};
  const r=await M.lookup(plan,[],()=>true,()=>{},null,async arg=>{
    const input=arg.kind==='hotel'?{provider:'brek',rows:[rate],at}:{provider:'kiwi',rows:[flight],at};
    return {rows:I.decode(arg,input),errors:[],notes:[]};
  });
  assert.equal(r.rows[0].total,32488);assert(r.rows[0].indicative);assert.equal(r.rows[0].parts[1].targets[0].variant,'大床房');
});

test('同一班次不同席舱、出行人、房间、儿童组成和房型不当成相同商品',()=>{
  const choice=B.targets({...flight,fareClass:'普通经济舱'},q)[0];
  const row=I.decode(q,{provider:'kiwi',at,rows:[flight]})[0];
  assert(B.agrees(choice,row));
  for(const p of [{variant:'超级经济舱'},{variant:'经济舱 · Y'},{adults:1},{ages:[9]},{start:end}]){
    assert(!B.agrees({...choice,...p},row));
  }
  const train={...row,kind:'rail',fareClass:'二等座'};
  assert(!B.agrees({...choice,kind:'rail',variant:'一等座'},train));
  const hotel=I.decode(room,{at,provider:'brek',rows:[{...rate,room:'1.5 米床',publicTotal:3750,wholesale:true}]})[0];
  const target=B.targets(hotel,room)[0];
  assert(B.agrees(target,hotel));
  assert.match(hotel.info,/同房型公开价 US\$37.5/);
  for(const p of [{variant:'15米床'},{rooms:2},{ages:[7]},{end:start}])assert(!B.agrees({...target,...p},hotel));
});
test('选择途牛门店后受限：保留门店的正式名称并改查独立房型，不唤起二次授权',async()=>{
  for(const connected of [true,false]){
    let requested=0,second=0;
    const choice={at,title:room.keyword,provider:'tn',hotelId:'61'};
    const r=await L.run({...room,keyword:'旅馆'},{choice,connected,tuniu:async()=>{requested++;throw Error('该品类未开放')},
      send:async req=>{second++;assert.equal(req.provider,'brek');assert.equal(req.keyword,room.keyword);
        return {provider:'brek',at,rows:[rate]};}});
    assert.equal(requested,Number(connected));assert.equal(second,1);assert.equal(r.rows.length,1);
    assert.equal(r.rows[0].foreign,3000);assert.equal(r.rows[0].channel,'brek');
  }
});
test('同名门店需核对地址：合并目录，不以第一个结果假定为所选酒店',async()=>{
  const r=await L.run(room,{connected:true,tuniu:async arg=>{
    assert.equal(arg.kind,'hotel');
    return {at,body:{hotels:[{hotelName:room.keyword,hotelId:1,address:'东区'},{hotelName:room.keyword,hotelId:2,address:'西区'}]}};
  },send:async arg=>{assert.equal(arg.provider,'brek');return {at,provider:'brek',choices:[{ref,title:room.keyword,sub:'北区'}]}}});
  assert.equal(r.rows.length,0);assert.equal(r.options.length,3);assert.equal(r.selected,null);
  assert.equal(r.options[2].lookupKey,room.keyword);
});


test('公开价默认参与全晚预算，批发价需主动选择，核对页沿用所选口径',()=>{
  const input={...rate,publicTotal:3000,wholesaleTotal:2800,wholesale:false,meal:'含早餐',policy:'可退，注意时限'};
  const parse=(p={},target=room)=>I.decode(target,{at,provider:'brek',rows:[{...input,...p}]});
  const pub=parse()[0];
  assert.deepEqual(pub.rates,{public:'US$30',wholesale:'US$28'});
  assert.equal(pub.original,pub.rates.public);assert.equal(pub.total,20288);
  assert.deepEqual(pub.features,['含早餐','可退','公开价','外币折算']);
  assert(I.params(room).preferPublic);
  assert.equal(parse({wholesale:true,foreign:2800}).length,0);
  assert.equal(parse({foreign:2800}).length,0);
  assert.equal(parse({publicTotal:null}).length,0);
  const miss=parse({publicTotal:null,wholesale:true,foreign:2800,total:null,unit:null})[0];
  assert.equal(miss.original,'US$28');assert.equal(Q.brief(room,[miss]).choices.length,0);
  const plan={...room,hotel:true,kind:'bundle',route:'flight',rt:false,preferPublic:false};
  const hotelQ=M.legs(plan).find(x=>x.q.kind==='hotel').q;
  assert(!I.params(hotelQ).preferPublic);
  const reduced=parse({foreign:2800,wholesale:true,total:18935,unit:18935},hotelQ)[0];
  assert.equal(reduced.total,18935);assert.equal(reduced.original,reduced.rates.wholesale);
  assert.equal(parse({},hotelQ).length,0);
  assert.match(reduced.tag,/批发价/);
});

