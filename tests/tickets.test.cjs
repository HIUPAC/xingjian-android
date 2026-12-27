'use strict';
// Parser regression fixtures only: outside app/src and never included in the APK.
const test=require('node:test'),assert=require('node:assert/strict');
const T=require('../app/src/main/assets/tickets.js');
const trip=(city,uid='a',date='2026-12-30',names=[])=>({uid,city,date,days:[{draft:{stops:names.map(name=>({name}))}},{},{}]});
const refs=[trip('南京市')];
const parse=(text,list=refs)=>T.parse(text,list);
const examples=[
  "已出票\n火车票\n乘车日期：2026年12月30日 周三\n南京南站 → 上海虹桥站\n08:40 G1234 09:55\n下单时间2026-12-01 09:10\n乘车人：李某\n实付金额 ¥ 123.00\n优惠 ¥10",
  "航班信息\nMU 5412\n上海虹桥机场T2 → 南京禄口国际机场T1\n2026-12-30 12:55 — 14:10\n订单总额：¥1,240.50\n登机时间12:20",
  "入住酒店:南京山水酒店(玄武店)\n入住时间 2026年12月31日 14:00\n退房时间 1月1日 12:00\n预订成功\n实际支付 ¥388.00",
  "预约成功\n南京博物院 参观门票\n预约日期：12月31日\n预约时段：09:00-12:00\n已付：0元",
  "中国铁路12306\n出发站：北京南\n到达站：南京南\nG101\n12月31日 周四\n07:10 11:15\n二等座\n订单编号: 07888997888989",
  "12:12\n酒店订单\n南京古都大酒店\n2026.12.30 - 01.01\n14:00后入住 12:00前离店\n订单金额 330",
  "订单详情\n航班号：3U8633\n出发机场：成都双流国际机场\n到达机场：南京禄口国际机场\n2026/12/31\n起飞 23:10 到达 01:30 +1天\n购票成功",
  "预约场馆：故宫博物院\n2026年12月30日\n入馆时间 09:00 - 10:00\n实付金额\n¥60.00\n身份证 已遮盖"
];
test('铁路出发、到达、实付、隐私字段过滤',()=>{
  const r=parse(examples[0]);
  assert.equal(r.uid,'a');
  assert.deepEqual(r.data,{kind:'train',amountKind:'paid',provider:'',name:'G1234',from:'南京南站',to:'上海虹桥站',time:'08:40',endTime:'09:55',date:'2026-12-30',endDate:'',cents:12300,status:'confirmed',city:''});
  assert.doesNotMatch(JSON.stringify(r),/李某|下单|优惠/);
});
test('机票忽略登机口时间、金额千分位、总额不冒充实付',()=>{
  const {data,uid,notes}=parse(examples[1]);assert.equal(uid,'a');
  assert.equal(data.kind,'flight');assert.equal(data.name,'MU5412');assert.equal(data.to,'南京禄口国际机场T1');
  assert.equal(data.time,'12:55');assert.equal(data.endTime,'14:10');assert.equal(data.cents,124050);assert.match(notes.join(''),/合计/);
});
test('酒店跨年及退房',()=>{
  const {data}=parse(examples[2]);assert.equal(data.name,'南京山水酒店(玄武店)');assert.equal(data.date,'2026-12-31');
  assert.equal(data.time,'14:00');assert.equal(data.endDate,'2027-01-01');assert.equal(data.endTime,'12:00');assert.equal(data.cents,38800);
});
test('景区时间窗、零元、年份取自唯一匹配',()=>{
  const r=parse(examples[3]);assert.equal(r.uid,'a');assert.equal(r.data.name,'南京博物院');
  assert.equal(r.data.time,'09:00');assert.equal(r.data.endTime,'12:00');assert.equal(r.data.cents,0);
  assert.match(r.notes.join(''),/年份/);assert.equal(r.data.date,'2026-12-31');
  assert.equal(parse(examples[3],[]).data.date,'');
});
test('明确车站与车次，订单号不外传',()=>{
  const r=parse(examples[4]);assert.equal(r.data.from,'北京南');assert.equal(r.data.to,'南京南');assert.equal(r.data.name,'G101');assert.equal(r.uid,'a');
  assert.doesNotMatch(JSON.stringify(r),/0788/);
});
test('酒店同一行的多个日期、先后时段',()=>{
  const d=parse(examples[5]).data;assert.equal(d.kind,'stay');assert.equal(d.name,'南京古都大酒店');assert.equal(d.time,'14:00');
  assert.equal(d.endDate,'2027-01-01');assert.equal(d.endTime,'12:00');
});
test('次日航班与数字开头的航司',()=>{
  const d=parse(examples[6]).data;assert.equal(d.kind,'flight');assert.equal(d.name,'3U8633');assert.equal(d.date,'2026-12-31');
  assert.equal(d.endDate,'2027-01-01');assert.equal(d.time,'23:10');assert.equal(d.endTime,'01:30');
});
test('相同日期不同目的地不能误挂，精确景点优先，回收站除外',()=>{
  assert.equal(parse(examples[7]).uid,'');
  const attraction=trip('北京','bj','2026-12-30',['故宫博物院']);
  const r=parse(examples[7],[...refs,attraction]);assert.equal(r.data.cents,6000);assert.equal(r.uid,'bj');
  assert.equal(parse(examples[7],[{...attraction,trash:true}]).uid,'');
  assert.equal(parse(examples[7],[{...attraction,date:'2026-12-31'}]).uid,'');
});
test('日期冲突及目的地相同且时间重叠需手动选择',()=>{
  assert.equal(parse(examples[3],[...refs,trip('南京','b','2027-12-30')]).uid,'');
  assert.equal(parse(examples[0],[...refs,trip('南京市','b')]).uid,'');
  assert.equal(parse(examples[0],[trip('上海','a'),trip('南京市','b')]).uid,'');
});
test('不把订单时间、优惠券、手机号等当作旅行时间和票价',()=>{
  const r=parse('火车票 车次 G888\n订单编号 13'+'0'.repeat(9)+'\n下单时间：2026-12-30 16:12\n支付时间\n2026-12-30 16:14\n优惠 ¥66\n南京南站');
  assert.equal(r.data.date,'');assert.equal(r.data.time,'');assert.equal(r.data.cents,null);assert.equal(r.uid,'');assert.equal(r.confident,false);
});
test('实付价高于合计优先级，多个实付金额不猜',()=>{
  const d=s=>parse(s).data.cents;
  assert.equal(d('订单总额 600.00\n优惠券 ¥100\n实付：¥500.5'),50050);
  assert.equal(d('定金¥123\n押金¥123.00'),null);assert.equal(d('实付 12.123'),null);
  assert.equal(d('实付 69.90\n实付 99.00'),null);assert.equal(d('实付 500元\n实付 500'),50000);
  assert.equal(d('实付 HKD 400.00'),null);assert.equal(d('实付 US$100.00'),null);assert.equal(d('总价 200美元'),null);
});
test('状态和时区跨日信息严格取自文本',()=>{
  assert.equal(parse(examples[6]+'\n已退票').data.status,'cancelled');
  assert.equal(parse(examples[3]+'\n已核销').data.status,'used');
  assert.equal(parse(examples[1]+'\n待支付').data.status,'pending');
  assert.equal(parse(examples[6].replace('+1天','')).data.endDate,'');
  assert.equal(parse('酒店订单\n入住酒店：杭州宾馆\n入住日期 2026年2月30日').data.date,'');
});
test('重复检测：同班次/同日，不影响次日或不同时段',()=>{
  const row=parse(examples[0]).data,t={orders:[{...row,id:'id'}]};
  assert.equal(T.duplicate(t,row).id,'id');assert.equal(T.duplicate(t,{...row,date:'2026-12-31'}),undefined);
  assert.equal(T.duplicate(t,{...row,time:'09:00'}),undefined);assert.equal(T.duplicate(t,{...row,kind:'flight'}),undefined);
  assert.equal(T.duplicate(t,{...row,name:'G123'}),undefined);
});
test('无关文本或非法输入不虚构行程',()=>{
  for(const s of ['',null,'不知道去哪里','实付500','订单号：202612301931900']){const r=parse(s);assert.equal(r.confident,false);assert.equal(r.uid,'');}
  assert.ok(T.dateOK('2028-02-29'));assert.ok(!T.dateOK('2026-02-29'));assert.ok(!T.timeOK('25:10'));
});
test('票面价和应付不当实付，状态栏下的日期、倒计时和人数不当金额',()=>{
  const order=s=>parse('铁路12306\n已出票\nG202\n'+s).data;
  for(const v of ['待支付\n2026年12月30日','待付款\n2026-12-26','待支付 6分钟','待支付\n1234567','合计 3 人','合计 1 间','票价￥160/人','票价￥160元/人','押金实付￥150','实付88英镑'])assert.equal(order(v).cents,null,v);
  assert.equal(order('票价 ¥123.50').cents,12350);assert.equal(order('票面价 33元').amountKind,'face');
  assert.equal(order('票价 ￥123.50\n订单合计 ￥150').cents,15000);
  assert.equal(order('待付款\n￥80\n总费用￥120').amountKind,'due');
  assert.equal(order('待支付￥90\n订单金额￥120\n实际支付 85元').cents,8500);
});
test('铁路版式按上下两行取无站字站名，排除旅客和支付倒计时',()=>{
  const r=parse('火车票\n待支付 00:09:58\n12月31日 周四\n乘车人\n何北\n南京南\n08:00\nG 112\n09:59\n上海虹桥\n二等座');
  assert.equal(r.data.from,'南京南');assert.equal(r.data.to,'上海虹桥');
  assert.equal(r.data.name,'G112');assert.equal(r.data.time,'08:00');assert.equal(r.data.endTime,'09:59');
  assert.equal(r.data.date,'2026-12-31');assert.equal(r.uid,'a');
  assert.doesNotMatch(JSON.stringify(r),/何北|00:09/);
});
test('多段班次不强行关联，重复的同班次标题不影响匹配',()=>{
  for(const s of ['已出票\n火车票\n南京南站 → 杭州站\nG1234\nG111','已出票\n航班号 MU0123\n南京禄口机场 → 广州白云机场\n返程 MU0321']){
    const r=parse(s+'\n2026年12月31日 09:00');
    assert.equal(r.uid,'');assert.equal(r.multi,true);assert.equal(r.confident,false);
  }
  assert.equal(parse(examples[0]+'\n车次G1234').uid,'a');
});
test('只有唯一、同日、同类型的本机记录允许核对更新，不凭模糊车站或订单编号覆盖',()=>{
  const row=parse(examples[0]).data;
  const old={...row,id:'local',time:'07:45',cents:2250,status:'pending',amountKind:'due'};
  const pick=orders=>T.revision({orders},row);
  assert.deepEqual(pick([old]),{id:'local',patch:{time:'08:40',cents:12300,status:'confirmed',amountKind:'paid'}});
  assert.equal(old.time,'07:45');
  for(const extra of [{date:'2026-12-31'},{kind:'flight'},{name:'G12341'},{from:'杭州东'},{status:'used'},{status:'cancelled'}])
    assert.equal(pick([{...old,...extra}]),null);
  assert.equal(pick([old,{...old,id:'local2',time:'06:45'}]),null);
});
test('取消只提议变更状态；不拿应付款覆盖实付，不用缺失时刻擦除旧时刻',()=>{
  const row=parse(examples[0]).data;
  const t={orders:[{...row,id:'key'}]};
  assert.deepEqual(T.revision(t,{...row,status:'cancelled',cents:0,time:'11:00'}),{id:'key',patch:{status:'cancelled'}});
  assert.equal(T.revision(t,{...row,status:'pending',cents:1,amountKind:'due',time:'',endTime:''}),null);
  assert.equal(T.revision(t,{...row,time:'11:00',endTime:''}),null);
  assert.equal(T.revision(t,row),null);
  assert.equal(t.orders[0].cents,12300);
});
test('同屏计划与预计时刻按明确标签独立选择，不把行程历时当票面出发时间',()=>{
  const flight=parse('携程旅行\n航班动态\nMU5200 已出票\n2026-12-31\n南京禄口机场 → 杭州萧山机场\n计划起飞 12:30 预计起飞 14:10\n计划到达 14:00 预计到达 15:40');
  assert.equal(flight.data.time,'14:10');assert.equal(flight.data.endTime,'15:40');assert.match(flight.notes.join(''),/预计/);
  const train=parse('12306\n车次 G567\n2026年12月30日\n南京南 02时05分 上海虹桥\n原定开车时间 17:05\n变更后发车 17:45\n到达 19:00\n已出票');
  assert.equal(train.data.provider,'rail');assert.equal(train.data.from,'南京南');assert.equal(train.data.to,'上海虹桥');
  assert.equal(train.data.time,'17:45');assert.equal(train.data.endTime,'19:00');
  assert.equal(parse('12306\n车次 G567\n2026年12月30日\n南京南 02时05分 上海虹桥').data.time,'');
});
test('设备 OCR 误读箭头、金额时，只在双端完整地名和明确人民币标记下清理',()=>{
  const flight=parse('机票\n携程\n航班号MU5200\n南京禄口国际机场一成都双流国际机场\n起飞日期 2026年12月28日\n起飞时间13:10\n到达时间16:40\n应付全额¥590.00\n待支付').data;
  assert.equal(flight.from,'南京禄口国际机场');assert.equal(flight.to,'成都双流国际机场');
  assert.equal(flight.cents,59000);assert.equal(flight.amountKind,'due');assert.equal(flight.status,'pending');
  const train=parse('火车票\n铁路12306\n车次G127\n南京南站一杭州东站\n出发日期 2026年12月27日\n原定开车时间 08:45\n变更后开车 09:05\n预计到达11:25\n实付金颜¥100.50\n已出票').data;
  assert.equal(train.cents,10050);assert.equal(train.amountKind,'paid');
  assert.equal(train.from,'南京南站');assert.equal(train.to,'杭州东站');
  assert.equal(parse('实付金颜10050').data.cents,null);
  assert.equal(parse('应付全额$590.00').data.cents,null);
  assert.equal(parse('长春一汽站→北京站\n车次 G123').data.from,'长春一汽站');
});


