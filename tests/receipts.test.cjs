'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../app/src/main/assets/receipts.js');
const single=raw=>R.parse(raw,'2026-12-31')[0];
const has=(row,expected)=>{for(const [k,v] of Object.entries(expected))assert.equal(row[k],v,k+': '+JSON.stringify(row));};
test('支付宝：实付优先且只输出投影字段，不保留号码与付款码',()=>{
  const raw='支付宝 账单详情\n南京书店\n− 128.30\n交易成功\n付款时间 2026-12-26 10:31:14\n支付方式 余额宝\n商家名称 南京书店\n订单号 1234567890123\n原价 ¥150.30\n优惠 ¥22.00\n实付金额 ¥128.30';
  has(single(raw),{source:'alipay',name:'南京书店',cents:12830,date:'2026-12-26',issue:''});
  assert.ok(!JSON.stringify(single(raw)).includes('12345678'));
});
test('微信支付：线下商户、付款时间、支出符号和申请退款入口',()=>{
  has(single('微信支付\n-￥32.80\n当前状态\n支付成功\n支付时间\n2026年12月25日 14:05:02\n商户全称\n街头面馆\n转账单号 abc\n申请退款'),{source:'wechat',name:'街头面馆',cents:3280,date:'2026-12-25',category:'餐饮',issue:''});
  has(single('微信支付\n商户消费\n交通卡\n-15.60\n2026/12/20 11:38'),{source:'wechat',cents:1560,name:'交通卡',date:'2026-12-20'});
});
test('电子发票：以小写含税合计核对大写，不拿税额、单价或发票号码',()=>{
  const invoice='电子发票（普通发票）\n开票日期：2026年12月26日\n*餐饮服务*餐费 1 100.00 6% 6.00\n合计 ¥100.00 ¥6.00\n价税合计（大写）壹佰零陆元整 （小写） ￥106.00';
  has(single(invoice),{source:'invoice',name:'餐费',category:'餐饮',date:'2026-12-26',cents:10600});
  assert.equal(single(invoice.replace('106.00','105.00')).cents,null);
  assert.equal(single(invoice.split('价税')[0]).cents,null);
  assert.equal(single('增值税电子发票\n价税合计(大写) 壹仟贰佰伍拾叁元肆角贰分').cents,125342);
});
test('铁路客票取票价，不把车次、座号、手机号及出发时刻当作钱',()=>{
  has(single('中国铁路 12306\n南京南 G110 北京南\n2026年12月30日 09:23 开\n04车12A号 二等座\n票价：￥443.50元\n乘车人 李某某'),{source:'train',name:'G110 火车票',date:'2026-12-30',cents:44350,category:'交通'});
  assert.equal(single('火车票 G66\n03车42号\n2026年12月30日 19:54\n订单号 123456789012').cents,null);
});
test('场景小票：现金找零/优惠不计支出，冲突的总额不猜测',()=>{
  has(single('小票\n小城百货\n合计 38.00\n现金 100.00\n找零 62.00'),{name:'小城百货',cents:3800,source:'shop'});
  has(single('酒店名称：秦淮宾馆\n入住 2026-12-20\n房费￥630\n实付 ¥600.00\n折扣 30元'),{name:'秦淮宾馆',category:'住宿',cents:60000});
  assert.equal(single('付款金额30元\n付款金额60元').cents,null);
  assert.equal(single('海边小馆\n鱼 ¥38.00\n饭 ¥5.00\n总计 ¥43.00').cents,4300);
  assert.equal(single('饮料 ¥8.00\n咖啡 ¥23.00').cents,null);
});
test('拒绝将退款、收入、未支付、已取消及外币当作普通支出',()=>{
  for(const [line,reason]of [['退款成功','refund'],['收到转账','income'],['已取消','void'],['待支付','due'],['HKD 123','foreign'],['红字发票','refund'],['交易关闭','void']]){
    has(single('微信支付\n-28.88\n'+line),{issue:reason});
  }
  assert.equal(single('微信支付\n收款码收款\n+¥23.00').issue,'income');
  assert.equal(single('商户消费\n实付 USD 34.93').cents,null);
});
test('自定义文字批量录入，跨年日期推断，无效日期不修补',()=>{
  const custom=R.parse('拼车: 33.50\n下午茶 19元\n地铁 8','2026-12-31','custom');
  assert.deepEqual(custom.map(r=>[r.name,r.cents]),[['拼车',3350],['下午茶',1900],['地铁',800]]);
  has(R.parse('DIY旅行\n个人早餐: 28.40元','2026-12-31','custom')[0],{cents:2840});
  assert.equal(R.day('1月2号','2026-12-31'),'2027-01-02');
  assert.equal(R.day('2027-02-29','2026-12-31'),'');
  assert.equal(R.day('2024-02-29 13:20','2024-01-03'),'2024-02-29');
  assert.equal(R.day('￥10.21','2026-12-31'),'');
});
test('微信列表保留商家、方向、日期；两个独立明细不能合并为一笔',()=>{
  const rows=R.parse('微信支付\n街角小店 -15.63\n12月27日 08:23\n午餐 -128.00\n12月28日 11:53\n旅费返款 +10.00\n12月29日 18:32','2026-12-27');
  assert.deepEqual(rows.map(r=>[r.name,r.date,r.cents,r.issue]),[['街角小店','2026-12-27',1563,''],['午餐','2026-12-28',12800,''],['旅费返款','2026-12-29',1000,'income']]);
  const docs=R.parse('支付宝\n甲店\n实付30.30元\n---\n微信支付\n乙店\n实付12.50元');
  assert.equal(docs[1].source,'wechat');
});
test('导出表格识别交易方向和退款，拒绝错币种及可疑值',()=>{
  const cases=[
    ['alipay','2026-12-25 13:20:55','超市','晚饭','餐饮','支出','88.92','交易成功'],
    ['wechat','2026-12-26 16:22','商店','退款','商户消费','收入','¥3.20','退款成功'],
    ['wechat','2026-12-27','交通卡','','充值','/','100.00','充值成功'],
    ['wechat','2026-12-29','停车场','','缴费','未知','28.00','支付成功'],
    ['custom','2026-12-30','花园酒店','','','','1,200.21','']
  ];
  assert.deepEqual(R.fromTable(cases).map(x=>[x.cents,x.issue]),[[8892,''],[320,'refund'],[10000,'transfer'],[2800,'uncertain'],[120021,'']]);
  for(const value of ['1.221','1e2','¥ 0000123.234','68.','100000000.00','0','3,95','1,33,500','1.23USD'])assert.equal(R.fen(value),null);
});
test('AI 仅认单据对象，不能改动支付方向、扩大金额或引入用户敏感数据',()=>{
  const receipt={bill:true,source:'alipay',date:'2026-12-29',name:'餐厅 13'+'0'.repeat(9),category:'餐饮',currency:'CNY',amount:'53.20',direction:'expense'};
  const ai=(p={},local={})=>R.fromVision(JSON.stringify({...receipt,...p}),local);
  has(ai(),{name:'餐厅',cents:5320,date:'2026-12-29',source:'alipay',issue:''});
  assert.equal(ai({bill:false}),null);
  assert.equal(ai({direction:'run'}),null);
  assert.equal(ai({},{issue:'void'}).issue,'void');
  assert.equal(ai({},{cents:3400}).cents,null);
  assert.equal(ai({currency:'JPY'}).cents,null);
  assert.equal(ai({date:'2026-02-29'}).date,'');
  assert.equal(ai({amount:'5.812'}).cents,null);
  assert.equal(ai({name:'付款码 https://invalid.test/1234'}).name,'付款码');
  assert.equal(R.fromVision('非 JSON'),null);
});
test('重复导入同一商家和金额时提示，不同日期不误判',()=>{
  const meal={name:'老城餐厅',cents:1015,date:'2026-12-19'};
  assert.ok(R.duplicates(meal,[{...meal,name:'老城餐厅(一店)'}]));
  assert.ok(!R.duplicates(meal,[{...meal,date:'2026-12-21'}]));
});

test('相机金额、交易号、折扣和时间不能被识别成日期或最终实付',()=>{
  const ref='2027-01-01';
  for(const label of ['微信支付\n-12.25','+11.30','¥10.21','订单号:20270101','发票号码:20270101','交易单号 2026-12-25-17'])
    assert.equal(R.day(label,ref),'',label);
  assert.equal(R.day('开票日期：20261231',ref),'2026-12-31');
  assert.equal(R.day('交易日期：12-31 16:09',ref),'2026-12-31');
  assert.equal(R.day('2026 / 12 / 31 10:10',ref),'2026-12-31');
  assert.equal(single('微信支付\n付款成功\n2026-12-30 13:45').cents,null);
  assert.equal(single('支付宝\n优惠金额 12.00\n实付 ¥0.00\n原价 ¥12.00').cents,null);
  assert.equal(single('微信支付\n付款金额:¥0.05').cents,5);
  assert.equal(single('支付宝\n优惠金额 ¥3.60\n-40.50').cents,4050);
  assert.equal(single('支付成功\n退款金额0.01\n实付 ¥42.50').issue,'refund');
  assert.equal(R.fen('+-¥1.09'),null);
});
test('票面常见 OCR 行拆分：仅纠正字段标签，不重写商家名称或冲突的金额',()=>{
  for(const seller of ['销售方：各称: 餐厅排版样张','销售方\n各称: 餐厅排版样张','销 售 方 名 称 : 餐厅排版样张'])
    has(single('普通发票\n购买方\n名称：旅客\n'+seller+'\n价税合计 ￥12.35'),{source:'invoice',name:'餐厅排版样张',cents:1235});
  has(single('微信支付\n商户各称: 各家小店\n实付 29.80'),{name:'各家小店',cents:2980});
  assert.equal(R.fromVision(JSON.stringify({bill:true,name:'A',direction:'expense',currency:'CNY',amount:'5.03',source:['alipay']}),{source:'card'}).source,'card');
});

