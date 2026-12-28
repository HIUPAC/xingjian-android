'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const P=require('../app/src/main/assets/passport.js');
const p1='a'.repeat(32),p2='b'.repeat(32),p3='c'.repeat(32);
const memory=(id,other={})=>({id,city:'南京市',text:'风起',mood:'',photos:[],date:'2026-03-18',trip:'t',...other});

test('邮册 · 没有默认足迹，城市后缀、全半角、大小写和补记顺序不影响分组',()=>{
  assert.deepEqual(P.groups(),[]);
  assert.equal(P.key('  ＴＯＫＹＯ '),P.key('Tokyo'));
  assert.equal(P.key('南京市'),P.key('南京'));
  assert.equal(P.key('市川'), '市川');
  const items=[memory('a'),memory('b',{city:' 南京 ',date:'2025-10-01'}),
    memory('c',{city:'苏州市',date:'2026-03-20'}),memory('d',{city:'南京',photos:[p1]})];
  const raw=JSON.stringify(items);
  P.validate(items);
  const groups=P.groups(items);
  assert.deepEqual(groups.map(g=>g.name),['苏州','南京']);
  assert.equal(groups[1].dates,2);
  assert.equal(groups[1].count,1);
  assert.equal(groups[1].first,'2025-10-01');
  assert.deepEqual(groups[1].items.map(e=>e.id),['a','d','b']);
  assert.equal(JSON.stringify(items),raw);
});
test('邮册 · 回看只选已记录的往日内容，优先同月同日，跨闰年不差一天',()=>{
  assert.equal(P.since('2024-02-28','2024-03-01'),2);
  assert.equal(P.since('2025-03-30','2025-03-31'),1);
  const items=[memory('empty',{text:''}),memory('today',{date:'2026-05-01'})];
  assert.equal(P.recall(items,'2026-05-01'),null);
  items.push(memory('lastweek',{date:'2026-04-24',mood:'雀跃',text:''}));
  assert.equal(P.recall(items,'2026-05-01').label,'7 天前');
  items.push(memory('special',{date:'2023-05-01',text:'',photos:[p1]}));
  const r=P.recall(items,'2026-05-01');
  assert.equal(r.label,'3 年前的今天');assert.equal(r.item.id,'special');
});
test('邮册 · 自选照片或插画优先，未选择时取最近一张，移除照片后自动恢复插画',()=>{
  const list=[memory('new',{photos:[p2,p3]}),memory('old',{date:'2024-02-29',photos:[p1]})];
  assert.equal(P.groups(list)[0].cover,p2);
  list[1].cover=p1;
  assert.equal(P.groups(list)[0].cover,p1);
  list[1].illustrated=true;
  assert.equal(P.groups(list)[0].cover,'');
  assert.equal(P.groups(P.portable(list))[0].cover,'');
  assert.doesNotMatch(JSON.stringify(P.portable(list)),/cover|illustrated|a{32}|b{32}|c{32}/);
});
test('邮册 · 不接受伪日期、重复照片、异常 ID、外部路径和越界文本',()=>{
  assert.ok(P.dateOK('2024-02-29'));
  const bad=[{id:'a" onclick="'},{id:null},{date:'2025-02-29'},{date:'2025-04-31'},{date:'0010-01-01'},
    {text:'字'.repeat(2001)},{city:' '},{city:'南京\n北京'},{photos:[p1,p1]},{photos:Array(10).fill(p1)},
    {photos:['file:///sdcard/Pictures/a.jpg']},{cover:p2,photos:[p1]},{illustrated:'1'},{mood:'未知'},
    {trip:123},{mediaTag:'a/b'}];
  for(const item of bad)assert.throws(()=>P.validate([memory('x',item)]),/格式/);
  assert.throws(()=>P.validate([memory('x'),memory('x')]),/格式/);
  assert.throws(()=>P.validate([memory('x',{photos:[p1]}),memory('y',{photos:[p1]})]),/格式/);
  assert.throws(()=>P.validate(Array(3001)),/3000/);
  const many=Array.from({length:2000},(_,n)=>memory('x'+n,{photos:[0,1,2].map(i=>(3*n+i).toString(16).padStart(32,'0'))}));
  P.validate(many);
  assert.throws(()=>P.validate(many.concat(memory('x',{photos:['f'.repeat(32)]}))),/6000/);
});
test('邮册 · JSON 后再导入含照片 ZIP 可补回照片；重复导入不重复，行程重映射，冲突不覆盖',()=>{
  const source=[memory('x',{photos:[p1],mediaTag:'original',cover:p1})],target=[];
  const links=new Map([['t','newTrip']]);let seq=0;
  const add=x=>P.merge(target,x,links,()=>('copy'+(++seq)));
  add(P.portable(source));assert.equal(target[0].trip,'newTrip');
  add(source);assert.equal(target.length,1);assert.equal(target[0].cover,p1);
  add([memory('x',{photos:[p3],mediaTag:'original'})]);assert.equal(target.length,1);
  const replacement=[memory('x',{photos:[p2],mediaTag:'changed',illustrated:true})];
  add(replacement);add(replacement);assert.equal(target.length,2);
  assert.deepEqual(target.map(x=>x.photos[0]),[p2,p1]);
  add([memory('x',{text:'改写',trip:'missing'})]);assert.equal(target.length,3);
  assert.equal(target[0].trip,'');assert.equal(target[2].text,'风起');
  P.validate(target);
});
