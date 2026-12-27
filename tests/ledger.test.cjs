'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const script = name => fs.readFileSync(path.join(__dirname,'../app/src/main/assets/',name+'.js'),'utf8');
const plain = x => JSON.parse(JSON.stringify(x));
function harness(){
  const t={date:'2027-05-01',days:[{},{}],expenses:[]};
  const ui={trip:()=>t,db:{day:0},act:fn=>fn(),confirmBox:(...args)=>ui.confirmation=args};
  const ledger=vm.runInNewContext(script('store')+'\nconst J=Journal;\n'+script('ledger')+'\nLedger;',ui);
  return {t,ledger,ui};
}
const member=id=>({id,name:id,budget:0,taste:'',from:'',to:''});
const expense=(cents,payer,participants)=>({day:0,name:'车票',cents,payer,participants});
const order=(id,patch={})=>({id,name:'演出预约 A218',kind:'ticket',status:'confirmed',date:'2027-05-01',
  time:'15:00',remind:'2027-04-29',note:'私密备注',cents:39250,...patch});

test('兼容旧账目，不将未指定付款的费用加入结算',()=>{
  const {ledger:l,t}=harness();
  t.expenses.push({name:'手填',cents:1023,day:0});
  l.validate(t);
  assert.deepEqual(plain(l.settle(t)),{total:1023,unassigned:1023,unassignedCount:1,rows:[],transfers:[]});
  t.members=['a','b'].map(member);
  t.expenses.push(expense(45,'a',['b']));
  const result=l.settle(t);
  assert.equal(result.total,1068);
  assert.equal(result.unassigned,1023);
  assert.deepEqual(plain(result.transfers),[{from:'b',to:'a',cents:45}]);
});
test('用整数分处理小数、上限和错误输入',()=>{
  const {ledger:l}=harness();
  for(const [s,n] of [['0',0],['0.01',1],['8.22',822],['7.2',720],['10000000.00',1e9]])assert.equal(l.parseCents(s),n);
  for(const s of ['0.203','.1','3.','+10','-3','3e2','', '10000000.01','Infinity','42元'])assert.throws(()=>l.parseCents(s));
});
test('余下分币按参与者顺序分配，支持垫付人不参与和多方相抵',()=>{
  const {ledger:l,t}=harness();
  t.members=['A','B','C','D'].map(member);
  t.expenses=[expense(1000,'A',['B','C','D']),expense(510,'C',['A','B']),expense(2,'D',['C','A','B'])];
  l.validate(t);
  const r=l.settle(t);
  assert.deepEqual(plain(r.rows.map(x=>x.due)),[256,589,334,333]);
  assert.deepEqual(plain(r.rows.map(x=>x.balance)),[744,-589,176,-331]);
  assert.deepEqual(plain(r.transfers),[{from:'B',to:'A',cents:589},{from:'D',to:'A',cents:155},{from:'D',to:'C',cents:176}]);
});
test('多人、多笔、极值结算的分币守恒，建议金额为正且可清零',()=>{
  const {ledger:l,t}=harness();
  t.members=Array.from({length:50},(_,k)=>member('m'+k));
  t.expenses=Array.from({length:3000},(_,k)=>expense(k%2?1e9:k+1,'m'+(k%50),
    t.members.filter((m,i)=>i%3!==k%3).map(m=>m.id)));
  l.validate(t);
  const r=l.settle(t),balances=new Map(r.rows.map(x=>[x.id,x.balance]));
  assert.equal(r.rows.reduce((s,n)=>s+n.due,0),r.total);
  assert.equal(r.rows.reduce((s,n)=>s+n.paid,0),r.total);
  assert.ok(r.transfers.length<50);
  for (const tr of r.transfers){
    assert.ok(tr.from!==tr.to&&tr.cents>0&&Number.isSafeInteger(tr.cents));
    balances.set(tr.from,balances.get(tr.from)+tr.cents);
    balances.set(tr.to,balances.get(tr.to)-tr.cents);
  }
  assert.ok(Array.from(balances.values()).every(n=>n===0));
});
test('拒绝伪造日期、引用失效、重复分摊、无效状态和重复订单入账',()=>{
  const {ledger:l,t}=harness();
  t.members=['a','b'].map(member);
  t.orders=[order('q')];
  t.expenses=[{...expense(95,'a',['a','b']),orderId:'q'}];
  l.validate(t);
  const changes=[
    x=>x.members.push(member('a')), x=>x.members[0].from='2027-02-29',x=>x.members[1].budget=-1,
    x=>x.members[1].name=' ',x=>x.members[0].taste='a'.repeat(121),
    x=>Object.assign(x.members[0],{from:'2027-02-03',to:'2027-01-01'}),
    x=>x.expenses[0].payer='c',x=>x.expenses[0].participants=['b','b'],x=>x.expenses[0].participants=[],
    x=>x.expenses.push({...x.expenses[0]}),x=>delete x.expenses[0].payer,x=>x.orders=[],
    x=>x.orders[0].kind='toString',x=>x.orders[0].status='paid',x=>x.orders[0].time='24:00',
    x=>x.orders[0].date='2027-04-31',x=>x.orders[0].remind='2027-05-02',x=>x.orders[0].cents=-20,
    x=>x.orders.push(order('q'))
  ];
  for(const mutate of changes){const other=plain(t);mutate(other);assert.throws(()=>l.validate(other));}
});
test('按时间排序，提醒不泄漏订单名称、金额、号码和备注',()=>{
  const {ledger:l,t}=harness();
  t.orders=[order('a'),order('b',{time:'08:00',kind:'train',remind:''}),
    order('c',{time:'',kind:'stay',status:'pending'}),order('d',{status:'used'}),order('e',{status:'cancelled'})];
  l.validate(t);
  assert.deepEqual(plain(l.ordersOn(t,'2027-05-01')),[{name:'火车',time:'08:00'},{name:'门票',time:'15:00'},{name:'住宿',time:''}]);
  assert.equal(l.ordersOn(t,'2027-04-29').length,0);
  assert.equal(l.reminders(t,'2027-04-28').length,0);
  for(const d of ['2027-04-29','2027-05-01'])assert.deepEqual(plain(l.reminders(t,d)),
    [{name:'门票',time:'15:00',date:'2027-05-01'},{name:'住宿',time:'',date:'2027-05-01'}]);
  assert.equal(l.reminders(t,'2027-05-02').length,0);
});
test('删除与标记取消需复核，保留账目，拒绝移除在用同伴',()=>{
  const {ledger:l,t,ui}=harness();
  t.members=['a','b'].map(member);t.orders=[order('q')];t.expenses=[{...expense(425,'a',['b']),orderId:'q'}];
  assert.throws(()=>l.action('ldRemovePerson','a'));assert.throws(()=>l.action('ldRemovePerson','b'));
  l.action('ldCancel','q');assert.equal(t.orders[0].status,'confirmed');
  assert.equal(ui.confirmation[2],'ldCancelYes');
  l.action(ui.confirmation[2],ui.confirmation[3]);
  assert.equal(t.orders[0].status,'cancelled');assert.equal(t.expenses[0].cents,425);
  l.action('ldRemoveOrder','q');assert.equal(t.orders.length,1);
  l.action(ui.confirmation[2],ui.confirmation[3]);assert.equal(t.orders.length,0);
  assert.equal(t.expenses.length,1);assert.equal(t.expenses[0].orderId,undefined);
  l.validate(t);
});
