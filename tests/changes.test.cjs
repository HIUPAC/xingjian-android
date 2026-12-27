'use strict';
// Run with node --test tests/changes.test.cjs. No network, emulator or credentials.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const path=require('node:path');
const fs=require('node:fs');
const src=name=>fs.readFileSync(path.join(__dirname,'../app/src/main/assets',name+'.js'),'utf8');
const Planner=require('../app/src/main/assets/planner.js');

function setup(){
  const env=vm.createContext({Planner, Blob, Host:{store:()=>true,hasMap:()=>true}});
  vm.runInContext(src('store')+'\nthis.J=Journal;',env);
  const j=env.J;
  const t=j.trip('计划','苏州','2026-05-03');
  const q=t.days[0].draft;
  q.stops=Planner.catalog.slice(0,3).map(p=>({...p,selected:true,note:'不要分享私密备注'}));
  q.stops[1].fixed='10:20';
  Object.assign(q.legs,{'garden>museum':10,'museum>pingjiang':20,'garden>pingjiang':12});
  q.routes['garden>museum']={at:1,distance:220,minutes:10};
  const db=j.initial();db.trips.push(t);db.active=t.uid;
  const fields={};
  Object.assign(env,{db,tab:'detail',trip:()=>t,day:()=>t.days[0],draft:()=>t.days[0].draft,date:()=>t.date,city:()=>t.city,
    requireThat:(pass,msg)=>{if(!pass)throw Error(msg);},by:(d,id)=>d.stops.find(s=>s.id===id),
    h:x=>String(x),icon:()=>'',select:()=>'',field:()=>'',btn:()=>'',okBtn:()=>'',time:()=>'',row:()=>'',
    val:id=>fields[id].value,$:id=>fields[id],confirmBox:()=>{},
    Ledger:{ordersOn:()=>[{name:'订单识别号私人信息',time:'09:30'}],validate:()=>{}},
    Week:{validate:()=>{},shareChanges:text=>{env.share=text;},askChanges:prompt=>{env.prompt=prompt;}},
    show:(title,text)=>{env.sheet={title,text};},act:fn=>{fn();j.write(db);}});
  env.Orders={listForDay:()=>[{kind:'train',name:'私人订单',status:'confirmed',date:t.date,time:'09:30',note:'私密内容'}]};
  env.Host.configured=()=>true;env.Host.ask=prompt=>{env.prompt=prompt;};
  env.face=()=>'';env.pretty=x=>x;env.modeNames={walking:'步行'};env.pending=null;
  vm.runInContext(src('changes')+'\n'+src('advisor')+'\nthis.api=Changes;this.analyze=()=>Advisor.action("advAsk");',env);
  return {j,q,t,db,fields,env,...env.api};
}

test('延误按已知单向车程计算错过预约的分钟数，备选成功，旧草稿不变',()=>{
  const {q,compute}=setup();
  const before=JSON.stringify(q);
  const result=compute(q,{type:'delay',delay:30});
  assert.equal(result.base.ok,true);
  assert.match(result.impact.join(' '),/10:20 预约将迟到 20 分钟/);
  assert.ok(result.list.length>=2);
  const shorter=result.list.find(x=>x.title.includes('缩短'));
  assert.equal(shorter.p.timeline[1].start,'10:20');
  assert.equal(shorter.q.stops[0].stay,30);
  assert.equal(shorter.q.stops[1].stay,60);
  assert.equal(JSON.stringify(q),before);
});

test('途中延误仅更新指定路段，移除原高德来源，不缩短已走过的站',()=>{
  const {q,compute}=setup();
  const {list}=compute(q,{type:'delay',leg:'museum',delay:8});
  for(const option of list){
    assert.equal(option.q.start,'09:00');
    assert.equal(option.q.stops[0].stay,60);
    assert.equal(option.q.legs['garden>museum'],18);
    assert.equal(option.q.routes['garden>museum'],undefined);
    assert.equal(option.q.legs['museum>pingjiang'],20);
    assert.equal(option.q.keepOrder,true);
  }
  assert.equal(q.routes['garden>museum'].minutes,10);
  assert.throws(()=>compute(q,{type:'delay',leg:'garden',delay:2}),/选择延误/);
  assert.throws(()=>compute(q,{type:'delay',delay:0}),/延误分钟/);
  assert.throws(()=>compute(q,{type:'delay',delay:500}),/时段/);
});

test('取消预约、跳过或另行改约保留不同选择，账单与候选不受影响',()=>{
  const {q,compute}=setup();
  const {list}=compute(q,{type:'cancel',stop:'museum',newTime:'11:30'});
  assert.equal(list.length,2);
  assert.equal(list[0].q.stops[1].selected,false);
  assert.equal(list[0].q.stops[1].fixed,null);
  assert.equal(list[1].q.stops[1].fixed,'11:30');
  assert.equal(list[1].p.timeline[1].start,'11:30');
  assert.equal(q.stops[1].fixed,'10:20');
  const release=compute(q,{type:'cancel',stop:'museum'}).list[1];
  assert.equal(release.q.stops[1].fixed,null);
  assert.match(release.notes[0],/重新预约/);
});

test('天气换站不套用收藏的旧预约、备注或其他路段，真实候选沿用本日记录',()=>{
  const {q,compute}=setup();
  const s={...Planner.catalog[3],fixed:'12:00',note:'私人信息'};
  const adjust=()=>compute(q,{type:'weather',stop:'museum',backup:s}).list[1];
  let swap=adjust();
  assert.equal(swap.q.stops[1].id,s.id);
  assert.equal(swap.q.stops[1].fixed,null);
  assert.equal(swap.q.stops[1].note,'');
  assert.match(swap.notes.join(' '),/核对用时/);
  assert.equal(swap.q.legs['garden>'+s.id],undefined);
  q.stops.push({...s,selected:false});
  swap=adjust();
  assert.equal(swap.q.stops.length,4);
  assert.equal(swap.q.stops[1].fixed,'12:00');
  assert.equal(swap.q.stops[1].selected,true);
  assert.equal(q.stops[3].selected,false);
  assert.throws(()=>compute(q,{type:'weather',stop:'garden',backup:q.stops[1]}),/已在当天/);
});

test('未知用时不会被当作零分钟或得出确切的迟到时间',()=>{
  const {q,compute}=setup();q.legs={};q.routes={};
  const result=compute(q,{type:'delay',delay:55});
  assert.match(result.impact.join(' '),/用时未确认/);
  assert.doesNotMatch(result.impact.join(' '),/迟到/);
  assert.ok(result.list.every(x=>!x.p.ok));
});

test('高德天气只匹配行程日期，过期、未来时间异常、无对应日期均不冒充预报',()=>{
  const {forecastFor}=setup(),iso='2026-05-03';
  const now=Date.parse('2026-05-01T09:00:00+08:00');
  const weather={reportTime:'2026-05-01 08:00:00',days:[{date:'2026-05-01'},{date:iso}]};
  assert.equal(forecastFor(weather,iso,now).row.date,iso);
  for(const ms of [now-7200000-1,now+86400000])assert.match(forecastFor(weather,iso,ms).error,/过期/);
  assert.match(forecastFor(weather,'2026-05-05',now).error,/不在/);
  assert.match(forecastFor({...weather,reportTime:''},iso,now).error,/过期/);
});

test('仅手动确认更新草稿，旧版本可恢复，分享与 AI 先预览且不带订单和备注',()=>{
  const {q,t,action,j,env}=setup();
  const d=t.days[0];j.save(d,0);
  const before=JSON.stringify(d),events=()=>action('chgAnalyze','cancel');
  env.$=id=>id==='chgStop'?{value:'museum'}:null;env.val=()=> 'museum';
  action('chgOpen');action('chgType','cancel');events();
  assert.match(env.sheet.text,/订单识别号私人信息/);
  assert.throws(()=>action('chgApply','0'),/先查看/);
  action('chgAsk');assert.equal(env.prompt,undefined);env.analyze();
  assert.match(env.prompt,/09:30/);assert.doesNotMatch(env.prompt,/私人|私密/);
  action('chgReview','0');
  assert.equal(JSON.stringify(d),before);
  action('chgApply','0');assert.equal(d.dirty,true);
  assert.equal(d.draft.stops[1].selected,false);
  assert.equal(d.history.length,1);assert.equal(d.history[0].data.stops[1].selected,true);
  assert.equal(env.share,undefined);
  action('chgShare');assert.doesNotMatch(env.share,/私人|私密/);
  action('chgUndoAsk');action('chgUndo');
  assert.equal(JSON.stringify(d),before);
  assert.equal(q.stops[1].selected,true);
});

test('过期预览和撤销不能覆盖新编辑',()=>{
  const {db,t,fields,action}=setup();
  fields.chgDelay={value:'5'};
  action('chgOpen');action('chgAnalyze','delay');action('chgReview','0');
  db.rev++;
  assert.throws(()=>action('chgApply','0'),/行程已变化/);
  action('chgOpen');action('chgAnalyze','delay');action('chgReview','0');action('chgApply','0');
  t.days[0].draft.start='09:45';
  assert.throws(()=>action('chgUndo'),/无法直接撤销/);
});

test('只在用户显式选择时查询天气，关闭面板后不覆盖其他弹层',async()=>{
  const {env,fields,action}=setup();
  const calls=[];env.request=async payload=>{calls.push(payload);return {};};
  fields.chgScope={value:'320102'};fields.chgForecast={isConnected:false};
  action('chgWeather');assert.equal(calls.length,0);
  await action('chgFetch','',{});
  assert.equal(calls.length,1);assert.equal(calls[0].adcode,'320102');
  assert.equal(fields.chgForecast.innerHTML,undefined);
});
