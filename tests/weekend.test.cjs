'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const W=require('../app/src/main/assets/weekend.js');
const input=()=>({
  from:'2027-01-01',to:'2027-01-03',origin:'上海',
  members:[
    {id:'p1',name:'我',from:'',to:'',budget:25000,taste:'逛街、文博'},
    {id:'p2',name:'乙',from:'2027-01-02',to:'',budget:23000,taste:'自然'}
  ],
  options:[{city:'南京',reason:'',places:['一号门','玄武湖','南京博物院','老门东'],prices:[8000,3500,0,20001]}]
});
test('取同行日期交集，冲突时无方案，跨年与闰日也能排',()=>{
  const w=input();
  assert.deepEqual(W.windowOf(w),{from:'2027-01-02',to:'2027-01-03',n:2,late:['乙'],early:[]});
  w.members[0].to=w.from;assert.deepEqual(W.generate(w),[]);
  w.members[0].to=w.members[1].from='';
  for(const [a,b] of [['2027-12-31','2028-01-02'],['2028-02-28','2028-03-01']]){
    w.from=a;w.to=b;assert.equal(W.generate(w)[1].days.length,3);
  }
});
test('交通和票按人，餐食按人天，房费按全组夜数，上取整到分对比预算',()=>{
  const [a,b]=W.generate(input());
  assert.equal(a.total,23000);assert.equal(a.person,11500);
  assert.equal(b.total,50001);assert.equal(b.person,25001);
  assert.deepEqual(b.over.map(m=>m.name),['我','乙']);
  assert.deepEqual(a.days[0],['玄武湖','南京博物院','一号门']);
  assert.equal(a.matched.length,2);assert.deepEqual(a.spare,['老门东']);
});
test('未报价、部分报价和明确免费分开处理，当天往返不算住宿',()=>{
  const w=input(),o=w.options[0];
  o.prices=[null,null,null,null];let [a,b]=W.generate(w);
  assert(!a.known);assert.equal(a.missing.length,3);assert.equal(b.missing.length,4);
  o.prices=[0,0,0,null];[a,b]=W.generate(w);
  assert(a.known&&a.person===0&&!a.missing.length);assert.equal(b.missing.length,1);
  assert.equal(W.cents(''),null);assert.equal(W.cents('0'),0);assert.equal(W.cents('0.29'),29);
  for(const v of ['0.001','-1','100000.50','1e4','NaN',null])assert.throws(()=>W.cents(v));
});
test('一天可比快慢节奏，增加城市可比预算，保留所有候选且不修改输入',()=>{
  const w=input();w.from=w.to;const before=JSON.stringify(w);
  const [a,b]=W.generate(w);assert.equal(a.days[0].length,2);assert.equal(b.days[0].length,4);
  assert.equal(a.spare.length,2);assert.equal(JSON.stringify(w),before);
  w.options.unshift({city:'上海',places:['人民公园'],prices:[0,26000,0,null],reason:''});
  assert.deepEqual(W.generate(w).map(x=>x.o.city),['南京','上海']);
});
test('损坏备份中的异常日期、成员、地名与金额均拒绝',()=>{
  for(const change of [w=>w.to='2027-01-05',w=>w.from='2027-02-29',w=>delete w.members[0].id,
      w=>w.members[0].id='constructor',w=>w.members[1].id='p1',w=>w.options[0].prices[0]=-2,
      w=>w.options[0].places.push('玄武湖'),w=>w.options[0].city=' 市 ']){
    const w=input();change(w);assert.throws(()=>W.validate(w));
  }
});
test('比较页逐项核算全员金额：明示单价与份数，不把未知报价列为零',()=>{
  const w=input(),o=w.options[0];o.prices[1]=null;
  const [day,stay]=W.generate(w);
  assert.deepEqual(day.bill.map(x=>x.sum),[16000,null,0]);
  assert.deepEqual(stay.bill.map(x=>x.sum),[16000,null,0,20001]);
  assert.deepEqual(stay.bill.map(x=>x.unit),['2 人','2 人 × 2 天','2 人','1 晚']);
  assert.equal(stay.total,36001);assert.equal(stay.person,18001);
  assert.deepEqual(stay.missing,['餐食 / 人 / 天']);
});
test('出游条件变更后，复核前保留旧值但不进入比较或超支判断',()=>{
  const w=input(),o=w.options[0],prices=o.prices.slice();o.reviewPrices=true;
  for(const v of W.generate(w)){
    assert.equal(v.known,false);assert.equal(v.over.length,0);assert.ok(v.bill.every(x=>x.sum===null&&x.price===null));
  }
  assert.deepEqual(o.prices,prices);delete o.reviewPrices;
  assert.equal(W.generate(w)[1].person,25001);
  o.reviewPrices='false';assert.throws(()=>W.validate(w));
});
