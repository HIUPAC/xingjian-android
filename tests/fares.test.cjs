'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {extract}=require('../app/src/main/assets/fares.js');
test('报价提取：保留座席、起价、单位和小数，不把不同票种叠加',()=>{
  assert.deepEqual(extract('二等座 ￥117.50  一等座 ¥212.00\n商务座\n¥ 2,510.50'),[
    {tag:'二等座',cents:11750,unit:''},{tag:'一等座',cents:21200,unit:''},{tag:'商务座',cents:251050,unit:''}
  ]);
  assert.deepEqual(extract('家庭房 340元/间夜\n每晚均价¥99/晚\n成人票 ￥30起\n学生票 RMB15/人\n儿童票 ¥0'),[
    {tag:'家庭房',cents:34000,unit:'/间夜'},{tag:'每晚均价',cents:9900,unit:'/晚'},
    {tag:'成人票',cents:3000,unit:'起'},{tag:'学生票',cents:1500,unit:'/人'},{tag:'儿童票',cents:0,unit:''}
  ]);
  assert.deepEqual(extract('大床房\n¥\n115.90\n大床房 ¥115.90'),[{tag:'大床房',cents:11590,unit:''}]);
});
test('报价提取：不提取模糊数字、其他货币、订单号、里程和优惠明细',()=>{
  for(const s of ['未报价','2026年12月30日 13:10','票价 590','订单号 1234578','¥501.666','¥8.333元','¥380000','¥-89','优惠 ¥30','已省19元','满100元减20元','酒店押金 ￥200','原价 90元','退改 ¥88','HKD 680','USD $20','JPY ¥600','日元 ¥100','里程 230公里','https://example.org/p/¥880'])assert.deepEqual(extract(s),[],s);
});
test('报价提取：返回值仅含固定描述、整数分和单位，超过 16 档截断',()=>{
  const text='<strong>旅客姓名</strong> 1234568\n某商家私人备注 188元\n'+Array.from({length:32},(_,i)=>'￥'+i).join('\n');
  const items=extract(text);
  assert.equal(items.length,16);
  assert.equal(items[0].tag,'截图金额');assert.equal(items[0].cents,18800);
  assert.doesNotMatch(JSON.stringify(items),/strong|旅客|私人|1234568/);
});
test('报价图与订单图对 OCR 金额标签的处理一致',()=>{
  assert.deepEqual(extract('应付全额 ¥590.00\n实付金颜￥100.50'),[
    {tag:'应付金额',cents:59000,unit:''},{tag:'实付金额',cents:10050,unit:''}]);
  assert.deepEqual(extract('应付全额59000\n实付金颜 15\n实付金颜$100.00'),[]);
});
test('仅按手选份数折算到分，小数进一分，不接受越界、负数、小数份数或非数字',()=>{
  const {convert}=require('../app/src/main/assets/fares.js');
  assert.equal(convert(0,2,1),0);assert.equal(convert(10001,1,3),3334);
  assert.equal(convert(22500,2,3),15000);assert.equal(convert(145,99,99),145);
  for(const inputs of [[-1,1,1],[null,1,1],[1.5,1,1],[300,1.5,1],[300,100,5],[10,0,1],[100,1,0],[10000000,2,1],[300,1,Infinity],[300,1,NaN]])
    assert.throws(()=>convert(...inputs));
});
