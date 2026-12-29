'use strict';
const J=Journal, $=id=>document.getElementById(id);
const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(action,text,ico='',cls='light',arg='',title='')=>`<button class="${cls}" type="button" data-a="${action}" data-i="${h(arg)}" ${title?'aria-label="'+h(title)+'" title="'+h(title)+'"':''}>${ico?icon(ico,cls.includes('mini')?16:20):''}${text}</button>`;
const row=(a,label,ico,description='',arg='')=>btn(a,`<span class="expand"><b>${h(label)}</b>${description?`<small>${h(description)}</small>`:''}</span>${icon('chevron',16)}`,ico,'row',arg);
const field=(id,label,value='',type='text',extra='')=>`<label>${label}<input id="${id}" type="${type}" value="${h(value)}" ${extra}></label>`;
const input=(id,label,value,n=64)=>Regions.wrap(id,field(id,label,value,'text',`maxlength="${n}"`));
const time=(i,l,v)=>field(i,l,v,'time');
const select=(id,label,options,value)=>`<label>${label}<select id="${id}">${options.map(([v,k])=>`<option value="${h(v)}" ${String(value??'')===String(v??'')?'selected':''}>${h(k)}</option>`).join('')}</select></label>`;
const checkbox=(id,label,on)=>`<label class="check"><input type="checkbox" id="${id}" ${on?'checked':''}>${label}</label>`;
const val=id=>$(id).value.trim(),num=id=>Number(val(id));
let bagFrom='detail',restoreJob='',sorting='';
let db,tab='plan',previous='plan',bagTab='tasks',timer,preview=null,importRows=[],pending=null,storedText='',restoreData=null,editTarget,focused,translatePhoto=false;
const trip=()=>db.trips.find(t=>t.uid===db.active), day=()=>trip()?.days[db.day], draft=()=>day()?.draft;
const current=()=>J.latest(day()), city=()=>trip()?.city||'';
const all=[...Planner.catalog,...Atlas.catalog], base=new Map(all.map(s=>[s.id,s]));
const date=i=>J.dateAt(trip().date,i);
const pretty=d=>`${+d.slice(5,7)}月${+d.slice(-2)}日 周${'日一二三四五六'[new Date(d+'T12:00:00').getDay()]}`;
const money=n=>'¥'+(n/100).toFixed(2);
const stamp=n=>new Date(n).toLocaleString('zh-CN',{hour12:false});
const by=(d,id)=>d.stops.find(x=>x.id===id);
const modeNames={walking:'步行',driving:'驾车',transit:'公交',bicycling:'骑行'};
const sources={manual:'手填',amap:'高德'};
const iconBtn=(a,k,i,title)=>btn(a,'',k,'plain sq',i,title);
function toast(text) {
  $('toast').textContent=text;$('toast').hidden=false;
  clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,3500);
}
function requireThat(test,msg){if(!test)throw Error(msg);}
function show(title,body,footer='') {
  Voice.cancel();
  const opening=$('overlay').hidden;
  if($('postForm')||$('sheet').querySelector('[data-a="mergeBackup"]'))cleanDraft();
  if($('cbActive')&&!body.includes('id="cbActive"'))Cashbook.reset();
  if(opening)focused=document.activeElement;
  $('overlay').hidden=false;
  $('shell').setAttribute('inert','');
  document.body.classList.add('modal');
  $('sheet').innerHTML=`<div class="between sheetHead"><h2 id="title">${h(title)}</h2>${iconBtn('close','x','','关闭')}</div><div class="scroll">${body}</div>${footer?`<div class="foot">${footer}</div>`:''}`;
  $('sheet').querySelector('button').focus({preventScroll:true});
  Motion.present(opening);
}
function cleanDraft(){
  Postbook.finish();
  if(restoreJob)Host.releasePostPhotos?.(restoreJob);
  restoreJob='';restoreData=null;
}
function dismissSheet(){if(!Souvenir.intercept()&&!Postbook.question())close();}
function close() {
  cleanDraft();
  Regions.dismiss();
  if($('cbActive'))Cashbook.reset();
  if($('currentFace'))Host.forgetPreview?.();
  if($('letterPreview'))PostShare.dismiss();
  if(!$('overlay').hidden)Motion.dismiss();
  $('overlay').hidden=true;$('sheet').innerHTML='';$('shell').removeAttribute('inert');
  document.body.classList.remove('modal');
  if(focused?.isConnected)focused.focus({preventScroll:true});
  Footprints.resume();
  if(tab==='lens')queueMicrotask(Lens.resume);
}
function okBtn(a,label,arg=''){return btn(a,label,'','primary grow',arg);}
function confirmBox(title,text,a,arg='',label='确认'){
  show(title,`<p>${h(text)}</p>`,btn('close','取消')+okBtn(a,label,arg));
}
function act(fn,msg,hide=true,reset=false){
  const old=J.copy(db);
  try {fn();J.write(db);} catch(e){db=old;throw e;}
  if(hide)close();
  render(reset);
  if(msg)toast(msg);
}
function edit(fn,msg='草稿已保存在本机'){
  act(()=>{fn(draft());day().dirty=true;tab='detail';},msg);
}
function dayTabs() {
  return `<div class="days" id="days">${trip().days.map((d,i)=>btn('day',`第 ${i+1} 天${i===db.day?' · '+date(i).slice(5).replace('-','/') :''}`,'','day '+(i===db.day?'on':''),i)).join('')}${btn('moreDay','加一天','plus','plain mini')}</div>`;
}
function stats(p){
  return `<div class="stats">${[[p.timeline.length,'个地点'],[p.travelTotal,'分钟在途'],[p.waitTotal,'分钟等待'],[p.returnAt,'预计抵达']].map(([v,l])=>`<div><strong>${h(v)}</strong><small>${l}</small></div>`).join('')}</div>`;
}
function notice(q,p){
  return (q.stops.some(s=>s.open==='00:00'&&s.close==='23:59')?'部分开放时间未填写，排程未限制其时段。':'')+'请核实交通、预约和开放时间。';
}
function timeline(d,p,readOnly=false){
  const endpoint=(time,name,ic,text)=>`<div class="point end"><time>${h(time)}</time><i>${icon(ic,14)}</i><b>${h(name)} · ${text}</b></div>`;
  const via=(n,s)=>s==="endpoint"?"":`<div class="via">${icon('car',14)} ${n} 分钟 · ${sources[s]}</div>`;
  return `<div class="timeline">${d.origin?endpoint(d.start,d.origin,'home','出发'):''}${p.timeline.map((r,i)=>{
    const s=by(d,r.id);
    return `${via(r.travel,r.source)}<div class="point"><time>${r.start}<small>${r.leave}</small></time><i>${i+1}</i><div>
    <div class="between"><b>${h(s.name)} ${s.fixed?'<em>预约</em>':''}</b>${readOnly?'':iconBtn('stop','edit',s.id,'编辑'+s.name)}</div>
    <small>${r.arrive} 到达${r.wait?' · 等待 '+r.wait+' 分钟':''} · 停留 ${s.stay} 分钟</small>
    ${!readOnly&&located(s)?btn('wayDay','步行前往','walk','mini tint',s.id):''}${s.note?`<p class="note">${h(s.note)}</p>`:''}</div></div>`;
  }).join('')}${via(p.returnTravel,p.returnSource)}${d.destination?endpoint(p.returnAt,d.destination,'flag','抵达'):''}</div>`;
}
function skipped(d,p){
  return p.skipped.length?`<div class="warn"><b>另有 ${p.skipped.length} 站未排入</b>${p.skipped.map(x=>`<p>${h(by(d,x.id).name)} · ${h(x.reason)}</p>`).join('')}</div>`:'';
}
function editor(q,p) {
  const count=q.stops.filter(s=>s.selected).length;
  const order=sorting===trip().uid+':'+db.day&&q.stops.length>1;
  const canRoute=(count+Number(!!q.origin)+Number(!!q.destination))>1;
  return `${q.stops.length?`<div class="between selectedCount"><small>已选 ${count} 站 · 每天最多 8 站</small>
    ${q.stops.length>1?btn('reorder',order?'完成排序':'调整顺序',order?'check':'list','mini plain'):''}</div>`:''}
  <div class="dayStops">${q.stops.map((s,i)=>`<div class="candidate">
    <input type="checkbox" data-a="toggle" data-i="${s.id}" aria-label="选择${h(s.name)}" ${s.selected?'checked':''}>
    <button class="link expand" data-a="stop" data-i="${s.id}"><b>${h(s.name)}</b>
    <small>停留 ${s.stay} 分钟${s.fixed?' · '+s.fixed+' 预约':''}${s.open==='00:00'&&s.close==='23:59'?'':' · '+s.open+'–'+s.close}</small></button>
    ${order?`<div class="actions">${i?iconBtn('up','up',i,'向上移动'):''}${i<q.stops.length-1?iconBtn('down','down',i,'向下移动'):''}</div>`:iconBtn('stop','chevron',s.id,'修改地点与预约：'+s.name)}</div>`).join('')}</div>
  <div class="addHere">
    <div class="inline"><input id="quickStop" maxlength="520" autocomplete="off" enterkeyhint="done" aria-label="输入地名，多站用顿号分隔，回车加入" placeholder="${count?'再加一站':'地名，可用顿号分隔'}">${btn('quickAdd','加入','plus','primary')}</div>
    <div class="localWays">${btn('add','高德搜索','search','plain mini')+btn('paste','导入攻略','link','plain mini')}</div>
  </div>
  ${count?`<div class="agendaActions">${canRoute?btn('routing','查交通','route','light grow'):''}${btn('preview','预览路线','arrow','primary grow')}</div>`:''}
  ${count&&canRoute?btn('legs','手填分段用时','clock','plain full mini'):''}
  ${p?btn('discard','保留原计划 · v'+p.v,'history','plain full'):''}`;
}
// Explicit delimiters only: never treat spaces in a station or street address as a list.
function quickNames(value){
  return Array.from(new Set(value.split(/(?:、|→|⇒|->)/u).map(s=>s.trim()).filter(Boolean)));
}
function quickAdd(){
  const names=quickNames(val('quickStop'));
  requireThat(names.length,'先写下地名，也可以点「高德搜索」。');
  requireThat(names.length<=8,'一次最多加 8 站；长清单请用「导入攻略」。');
  requireThat(names.every(s=>s.length<=64),'单个地名请控制在 64 字以内。');
  const next=names.filter(name=>!draft().stops.some(s=>s.name.trim()===name));
  requireThat(next.length,'这一天已经有这个地点了，点地名可以修改。');
  const room=Math.max(0,8-draft().stops.filter(s=>s.selected).length);
  const msg=next.length>room?`已添加 ${next.length} 站，其中 ${next.length-room} 站先放入候选`:
      `第 ${db.day+1} 天已加入 ${next.length} 站`+(next.length<names.length?'，已跳过重复地点':'');
  edit(q=>next.forEach(name=>append(q,unknown(name))),msg);
}
function bag(){
  const t=trip(),sum=t.expenses.reduce((n,e)=>n+e.cents,0);
  return `<section class="single tripBag"><div class="between"><h2>${h(t.name)}</h2>${btn('library','切换','folder','plain mini')}</div>
  <div class="card"><div class="segments">${[['tasks','清单'],['money','记账'],['memo','手记']].map(([k,l])=>btn('bagTab',l,'','segment '+(bagTab===k?'on':''),k)).join('')}</div>
  ${bagTab==='tasks'?`<h3>已备好 ${t.tasks.filter(s=>s.done).length} / ${t.tasks.length} 项</h3>
  <div class="inline"><input id="task" placeholder="证件、充电器、预约凭证…" maxlength="100">${btn('addTask','添加','plus','primary')}</div>
  ${t.tasks.map((s,i)=>`<div class="candidate"><label class="check expand ${s.done?'done':''}"><input type="checkbox" data-a="taskDone" data-i="${i}" ${s.done?'checked':''}>${h(s.name)}</label>${iconBtn('delTask','x',i,'移除清单项')}</div>`).join('')}`:
  bagTab==='money'?`<div class="between"><h2>${money(sum)}</h2>${btn('budget','设置预算','edit','mini plain')}</div>
  <p class="hint">${t.budget?`预算 ${money(t.budget)} · ${sum>t.budget?'已超出':'剩余'} ${money(Math.abs(t.budget-sum))}`:'所有天数合计 · 人民币'}</p>
  <div class="duo">${btn('ldExpense','记一笔','plus','primary grow')+btn('ldMoney','同行分账','scale','tint grow')}</div>
  ${Cashbook.tools()}
  <div class="menu"><h3>账单记录 · ${t.expenses.length}</h3>${t.expenses.map((e,i)=>Cashbook.line(e,i)).reverse().join('')||'<p class="hint">确认保存后，在这里查看明细。</p>'}</div>`:
  `<label>这趟旅行的住宿、车次与随笔<textarea id="memo" rows="10" maxlength="5000" placeholder="记录住宿地址、返程车次或今天的见闻…">${h(t.notes)}</textarea></label>${okBtn('saveMemo','保存手记')}`}
  </div></section>`;
}
function configHint(){
  return (Host.configured()?'已配置 · ':'待配置 · ')+Host.model();
}
function library(trash=false){
  show(trash?'回收站':'我的行程',db.trips.filter(x=>!!x.trash===trash).map(t=>`<div class="candidate">
    <button class="expand link" data-a="${trash?'recover':'switch'}" data-i="${t.uid}"><b>${h(t.name)} ${t.uid===db.active?'<em>当前</em>':''}</b><small>${h(t.city)} · ${t.date} · ${t.days.length} 天</small></button>
    ${trash?btn('recover','恢复','','mini tint',t.uid):''}${iconBtn(trash?'erase':'remove','delete',t.uid,trash?'永久删除':'移入回收站')}</div>`).join('')||(trash?'<p class="empty">回收站为空</p>':'<p>暂无行程</p>'),trash?btn('close','关闭'):okBtn('new','新建行程'));
}
function tripForm(create,prefill=""){
  const t=trip();
  show(create?'新建行程':'行程信息',
    input('city','目的地城市',create?prefill:t.city,32)+
    `<div class="pair">${field('date','首日日期',create?J.dateAt():t.date,'date','min="1900-01-01" max="9998-12-31"')+field('count','天数',create?1:t.days.length,'number','min="1" max="60"')}</div>
    ${input('name','行程名称（选填）',create?'':t.name)}
    ${create?'':'<p class="hint">只能移除末尾没有记录的日期。</p>'}`,
    okBtn('saveTrip',create?'创建行程':'保存修改',create?(prefill?'addNew':'new'):'edit'));
  $('name').placeholder='留空就用城市命名';
  if(create&&!prefill)$('city').focus();
  if(!create&&t.region)Regions.mark($('city'),{title:t.region});
}
function saveTrip(create,place=null){
  const c=Regions.cityValue('city'),region=Regions.selected('city')?.title||'',name=val('name')||c+'之旅',dt=val('date'),n=num('count');
  requireThat(c&&dt&&dt>='1900-01-01'&&dt<='9998-12-31','请填写目的地和有效日期。');
  requireThat(Number.isInteger(n)&&n>=1&&n<=60,'天数应为 1 到 60 之间的整数。');
  if(!create)requireThat(!trip().days.slice(n).some(d=>d.draft.stops.length||d.history.length)&&!trip().expenses.some(e=>e.day>=n),'末尾日期已有记录，请保留这些日期。');
  act(()=>{
    if(create){
      requireThat(db.trips.length<200,'请先清理不再使用的行程。');
      const t=J.trip(name,c,dt,n);t.region=region;db.trips.unshift(t);db.active=t.uid;db.day=0;if(place)append(draft(),place);
    }else{
      const t=trip();Object.assign(t,{city:c,region,name,date:dt});
      while(t.days.length<n)t.days.push(J.day());t.days.length=n;db.day=Math.min(db.day,n-1);db.day=Math.min(n-1,db.day);
    }
    tab='detail';
  },create?'已创建，可以开始添加地点':'行程信息已更新',true,true);
}

function params(){
  const d=draft();
  show('时间与交通',`<div class="pair">${input('from','起点（可空）',d.origin)+input('to','终点（可空）',d.destination)+time('start','出发时间',d.start)+time('end','最晚抵达',d.end)+select('mode','交通方式',Object.entries(modeNames),d.mode)}</div>
  ${checkbox('order','按清单顺序规划',d.keepOrder)}
  <p class="hint">起终点留空表示从首站开始、末站结束。更改交通方式会清除对应分段用时。选择自动排序时，请先在高德路线规划里查询其他方向。</p>`,okBtn('saveParams','应用到草稿'));
}
function legs(){
  const d=draft(),s=d.stops.filter(x=>x.selected);
  requireThat(s.length,'请先勾选地点。');
  const labels=s.map(x=>[x.id,x.name]);
  const from=d.origin?[['origin',d.origin],...labels]:labels,to=d.destination?[...labels,['destination',d.destination]]:labels;
  const name=id=>from.concat(to).find(x=>x[0]===id)?.[1]||'';
  show('分段用时',select('a','从',from,'origin')+select('b','到',to,to[Number(!d.origin&&to.length>1)][0])+field('duration','单向用时（分钟）','','number','min="0" max="1439"')+
    checkbox('missing','标记该方向无法通行',false)+`<p class="hint">只设置选中的方向。返回方向需单独填写。</p>${Object.entries(d.legs).map(([k,n])=>`<div class="candidate"><span class="expand">${k.split('>').map(x=>h(name(x)||by(d,x)?.name)).join(' → ')} · ${n==null?'不通':n+' 分钟'}</span>${iconBtn('delLeg','x',k,'删除分段')}</div>`).join('')}`,btn('close','完成')+okBtn('saveLeg','添加或更新'));
}
function specific(id){return by(draft(),id)||db.favorites.find(s=>s.id===id)||base.get(id);}
function stopForm(id='',name=''){
  const s=id?specific(id):{id:'u_'+J.uid(),city:city(),name,address:'',open:'00:00',close:'23:59',fixed:null,stay:60,priority:3,source:'manual'};
  editTarget=J.copy(s);
  const exists=by(draft(),s.id);
  show(exists?'编辑地点':'添加地点',
    (s.source==='manual'||s.source==='ai'?input('pname','地点名称',s.name):`<h3>${h(s.name)}</h3>`)+input('address','区域或地址',s.address,160)+
    `<div class="pair">${time('open','开放时间',s.open)+time('closeTime','最晚离开',s.close)+field('stay','停留分钟数',s.stay,'number','min="1" max="1439"')+select('priority','优先级',[1,2,3,4,5].map(n=>[n,n+(n===5?' · 最高':'')]),s.priority)+time('fixed','固定预约（可空）',s.fixed)+btn('noFixed','清空预约','','tint mini')}</div>
    <p class="hint">未填写开放时段时默认不限制时段。停留时间可按需修改。</p>
    ${input('note','备注',s.note,500)}
    <div class="duo">${btn('map','高德地图','map','plain mini','form')+ (exists?btn('like','收藏 / 取消','heart','plain mini',id):'')}</div>`,
    (exists?btn('deleteStop','移除','','danger',id):'')+okBtn('saveStop',exists?'保存到草稿':'加入当天'));
}
function saveStop(){
  const s={...editTarget,name:$('pname')?val('pname'):editTarget.name,address:val('address'),open:val('open'),close:val('closeTime'),fixed:val('fixed')||null,
    stay:num('stay'),priority:num('priority'),note:val('note'),selected:by(draft(),editTarget.id)?.selected??true};
  const point=Regions.selected('address');
  if(point?.precise){
    Object.assign(s,{source:'amap',lat:point.lat,lng:point.lng,poi:'',city:point.city||s.city,adcode:point.adcode});
    delete s.photo;delete s.average;
  }else if(s.address!==editTarget.address&&s.source==='amap'){
    s.source='manual';for(const k of ['poi','lat','lng','adcode','average','photo'])delete s[k];
  }
  requireThat(s.name&&s.open&&s.close&&s.open<s.close,'请填写地名并检查开放时段。');
  requireThat(Number.isInteger(s.stay)&&s.stay>=1&&s.stay<=1439,'停留时长应为 1 到 1439 分钟的整数。');
  edit(d=>{const old=by(d,s.id);if(old){if(old.name!==s.name||old.address!==s.address||old.lat!==s.lat||old.lng!==s.lng)resetLegs(d,s.id);
    d.stops[d.stops.indexOf(old)]=s;}else append(d,s);});
}
function append(d,s){
  if(by(d,s.id))return;
  requireThat(d.stops.length<120,'当天候选清单已满。');
  d.stops.push({...s,note:s.note||'',selected:d.stops.filter(x=>x.selected).length<8});
}
function previewPlan(version){
  const d=day(),q=version?version.data:d.draft,p=J.planOf(q),saved=current();
  if(!p.ok){show('暂时排不下',`<div class="warn">${h(p.error)}</div><p>草稿已保留，之前保存的行程没有改变。</p>`,btn('params','调整时间')+okBtn('routing','查询交通'));return;}
  preview={rev:db.rev,version:saved?.v||0,data:J.copy(q)};
  const old=saved?.plan;
  const removed=old?old.timeline.filter(r=>!p.timeline.some(x=>x.id===r.id)).map(r=>by(saved.data,r.id).name):[];
  const desc=old?`原计划 ${old.timeline.length} 站，${old.returnAt} 抵达。新安排 ${p.timeline.length} 站，${p.returnAt} 抵达。${removed.length?'本次未排入 '+h(removed.join('、'))+'。':''}`:'核对时间与地点，确认后存为第一个版本。';
  show(version?'历史版本 v'+version.v:'路线预览',`<p>${desc}</p>${stats(p)}${timeline(q,p,true)}${skipped(q,p)}<p class="hint">${notice(q,p)}</p>`,
    btn('close','继续编辑')+(saved&&!version?btn('discard','保留原计划','','tint'):'')+okBtn('commit',version?'另存为新版本':'采用新安排'));
}
function historyList(){
  const data=day().history;
  show('第 '+(db.day+1)+' 天 · 历史版本','<p class="hint">每一天保留最近 12 个正式版本，点开可预览或重新采用。</p>'+
    (data.slice().reverse().map(x=>!x.plan?row('restoreDraft','v'+x.v+' · 旧版草稿','history',stamp(x.ts),x.v):row('version',`v${x.v} · ${x.plan.timeline.length} 站 · ${x.plan.returnAt} 抵达`,'history',stamp(x.ts),x.v)).join('')||'<p>还没有已保存的版本。</p>'));
}
function share(){
  const rows=trip().days.map((d,i)=>{
    const v=J.latest(d); if(!v?.plan)return '';
    const {data:q,plan:p}=v;
    return ['第 '+(i+1)+' 天 '+date(i),q.start+' 从'+(q.origin||'首站')+'出发',
      ...p.timeline.map((r,j)=>`${j+1}. ${r.start}–${r.leave} ${by(q,r.id).name}（在途 ${r.travel} 分钟）`),
      p.returnAt+' 抵达'+(q.destination||'末站')+'（在途 '+p.returnTravel+' 分钟）',notice(q,p)].join('\n');
  }).filter(Boolean);
  requireThat(rows.length,'请先保存一个正式版本。');
  const text=[trip().name,...rows].join('\n\n');
  show('分享已保存行程',`<p class="hint">只包含各天最新正式路线。请确认下方文字可以分享。</p><textarea id="shared" readonly rows="10">${h(text)}</textarea>`,okBtn('send','打开系统分享'));
}
function backup(){
  const snapshot={...db};
  if(db.passport)snapshot.passport=Passport.portable(db.passport);
  Host.exportJson(JSON.stringify(snapshot));
  close();
}
function exportChoice(){
  const n=(db.passport||[]).reduce((n,e)=>n+e.photos.length,0);
  show('导出本机备份',`<p>包括行程、回收站、城市邮册、账本、对话和同行资料。不含服务密钥或头像。文件未加密，请妥善保存。</p>
    ${n?`<p>邮册有 ${n} 张照片。换机时选含照片的 ZIP，导入时无需解压。</p>`:''}`,
    n?btn('exportYes','仅文字 JSON','','light grow')+okBtn('portableYes','含照片 ZIP'):okBtn('exportYes','导出 JSON'));
}
function importFile(raw,job=''){
  try{
    const x=J.parse(raw,true,!!job);
    const photos=(x.passport||[]).reduce((n,e)=>n+e.photos.length,0);
    const desc=x.passport?.length?'，合并 '+x.passport.length+' 条城市记忆和 '+photos+' 张照片':'';
    confirmBox('导入备份','将新增 '+x.trips.length+' 个行程副本，合并收藏'+desc+'。已有周末草案和原记录不会被覆盖。','mergeBackup','','确认导入');
    restoreData=x;restoreJob=job;
  }catch(e){
    if(job)Host.releasePostPhotos?.(job);
    toast('无法识别该备份，请选择行笺导出的完整 JSON 或 ZIP。');
  }
}

window.nativeResult=(event,payload)=>{
  try{
    if(event==='roll')return Lens.event(payload);
    if(event==='rollAccess')return Lens.refresh();
    if(event==='rollCleared'||event==='rollShared')return toast(payload);
    if(event==='trailChanged')return Footprints.sync();
    if(event==='trailNotice')return Footprints.notice();
    if(event==='trailError')return Footprints.error(payload);
    if(event==='memoProgress')return Souvenir.event(payload);
    if(event==='postPhotos')return Postbook.received(payload);
    if(event==='postArchive'){
      const split=payload.indexOf('|');
      if(split===32)return importFile(payload.slice(split+1),payload.slice(0,split));
      return toast('照片备份无法打开。');
    }
    if(event.startsWith('bill'))return Cashbook.event(event,payload);
    if(event==='areaLocation')return Regions.position(payload);
    if(event==='facePreview')return Portrait.set(payload);
    if(event==='faceError')return toast(payload);
    if(event==='marketAuth')return Market.changed(payload);
    if(event==='wayLocation'||event==='wayError'||event==='wayPaused')return Guidance.event(event,payload);
    if(event.startsWith('price'))return Fares.event(event,payload);
    if(event.startsWith('ticket'))return Orders.event(event,payload);
    if(event.startsWith('alerts')||event==='openReminder')return Reminders.event(event,payload);
    if(event==='response')return response(payload);
    if(event==='guide'||event==='article'){
      storedText=payload;paste(event==='guide'||!$('guide'));suggestCity();
      if(event==='article')toast('已在本机读取 '+payload.length+' 字');return;
    }
    if(event==='reading'){reading=true;toast('正在本机识别文字…');return;}
    if(event==='ocrError'||event==='photoCancel'){Week.resetPhoto();reading=false;translatePhoto=false;if(payload)toast(payload);return;}
    if(event==='ocr'){
      reading=false;
      if(Week.receivePhoto(payload))return toast('已识别到输入框，点击「本地提取地点」进行核对。');
      if(translatePhoto){
        translatePhoto=false;
        ai('请将以下内容翻译成中文，说明关键旅行信息。\n'+payload.slice(0,3900));
        return toast('已填入识别文字，点发送后交给小米翻译。');
      }
      const exists=!!$('guide');
      if(!exists&&Tickets.parse(payload,db.trips).confident)return Orders.readBatch([{text:payload}]);
      if(exists)remember();
      storedText=payload;paste(!exists);suggestCity();toast('已识别 '+payload.length+' 字，请核对后提取地点。');return;
    }
    if(event==='microphone')return toast(payload);
    if(event==='voice'||event==='voiceLevel')return Voice.receive(event,payload);
    if(event==='config'){if(tab==='market')Market.changed();else if(tab==='settings'||tab==='ai'){if(tab==='ai')close();render();}toast(configHint());return;}
    if(event==='mapConfig'){
      if($('query'))searchSheet(val('query'),target,val('region'));
      else if($('progress'))routing();else render();
      toast(Host.hasMap()?'已保存高德配置':'高德配置已清除');return;
    }
    if(event==='import')return importFile(payload);
    if(event==='reply'||event==='failure')finishAi(event,payload);
  }catch(e){toast(e instanceof SyntaxError?'返回内容无法解析，请重试。':e.message);}
};
function handle(a,i,el){
  // Don't leave a success message covering the user's next view or its controls.
  if(!$('toast').hidden){clearTimeout(timer);$('toast').hidden=true;}
  if(el?.closest('#tripTools, #chatTools')&&a!=='close')close();
  if(a.startsWith('roll'))return Lens.action(a,i);
  if(a.startsWith('letter'))return PostShare.action(a,i);
  if(a.startsWith('trail'))return Footprints.action(a,i);
  if(a.startsWith('memo'))return Souvenir.action(a,i);
  if(a.startsWith('post'))return Postbook.action(a,i);
  if(a.startsWith('loc')&&a!=='locate')return Regions.action(a,i,el);
  if(a.startsWith('mk'))return Market.action(a,i);
  if(a.startsWith('way'))return Guidance.action(a,i);
  if(a.startsWith('ord'))return Orders.action(a,i);
  if(a.startsWith('nt'))return Reminders.action(a,i);
  if(a.startsWith('adv'))return Advisor.action(a,i);
  if(a.startsWith('fare'))return Fares.action(a,i);
  if(a.startsWith('wk'))return Week.action(a,i,el);
  if(a.startsWith('cb'))return Cashbook.action(a,i);
  if(a.startsWith('ld'))return Ledger.action(a,i,el);
  if(a.startsWith('chg'))return Changes.action(a,i,el);
  const t=trip(),q=draft(),d=day(),n=Number(i);
  const switchTo=id=>{
    const t=db.trips.find(t=>t.uid===id);
    const currentDay=t?.days.findIndex((_,n)=>J.dateAt(t.date,n)===J.dateAt());
    db.day=currentDay>=0?currentDay:id===db.active?db.day:0;
    db.active=id;sorting='';tab=id?'detail':'plan';
  };
  const getTrip=()=>db.trips.find(t=>t.uid===i);
  switch(a){
    case 'close':return dismissSheet();
    case 'quickAdd':return quickAdd();
    case 'reorder':sorting=sorting===t.uid+':'+db.day?'':t.uid+':'+db.day;return render();
    case 'tab':if(i==='explore')return mapTab();tab=i;return render(true);
    case 'library':return library();
    case 'trash':return library(true);
    case 'new':return tripForm(true);
    case 'rename':return tripForm(false);
    case 'saveTrip':return saveTrip(i!=='edit',i==='addNew'?addNext:null);
    case 'switch':return act(()=>switchTo(i),'',true,true);
    case 'remove':return confirmBox('移入回收站','移除“'+getTrip().name+'”？可以在设置中恢复。','removeYes',i);
    case 'removeYes':return act(()=>{getTrip().trash=true;if(i===db.active)switchTo(db.trips.find(t=>!t.trash)?.uid||'');},'已移入回收站');
    case 'erase':return confirmBox('永久删除','删除“'+getTrip().name+'”及全部历史记录？此操作无法撤销。','eraseYes',i,'永久删除');
    case 'eraseYes':return act(()=>db.trips=db.trips.filter(t=>t.uid!==i||!t.trash),'已永久删除');
    case 'recover':return act(()=>{getTrip().trash=false;if(!db.active)switchTo(i);},'已恢复至我的行程');
    case 'day':sorting='';return act(()=>{db.day=n;},'');
    case 'moreDay':requireThat(t.days.length<60,'每个行程最多 60 天。');return act(()=>{t.days.push(J.day());db.day=t.days.length-1;},'已添加一天');
    case 'params':return params();
    case 'saveParams':{
      const origin=val('from'),destination=val('to'),start=val('start'),end=val('end'),mode=val('mode');
      requireThat(start&&end&&start<end,'结束时间应晚于出发时间。');
      return edit(x=>{
        if(mode!==x.mode)resetLegs(x);
        if(origin!==x.origin){resetLegs(x,'origin');delete x.originPlace;}
        if(destination!==x.destination){resetLegs(x,'destination');delete x.destinationPlace;}
        Object.assign(x,{origin,destination,start,end,mode,scheduled:true,keepOrder:$('order').checked});
      });
    }
    case 'legs':return legs();
    case 'saveLeg':{
      const from=val('a'),to=val('b'),z=$('missing').checked?null:num('duration');
      requireThat(from!==to&&!(from==='origin'&&to==='destination'),'请选择不同的地点，并包含至少一个游览地点。');
      requireThat(z===null||val('duration')&&Number.isInteger(z)&&z>=0&&z<=1439,'请填写 0 到 1439 之间的分钟数。');
      edit(x=>{const key=from+'>'+to;delete x.routes[key];x.legs[key]=z;},'已更新分段用时');return legs();
    }
    case 'delLeg':edit(x=>{delete x.routes[i];delete x.legs[i];});return legs();
    case 'adjust':return edit(()=>{},'可修改地点与顺序，原计划仍保留');
    case 'stop':return stopForm(i);
    case 'custom':return stopForm('',$('query')?val('query'):'');
    case 'noFixed':$('fixed').value='';return;
    case 'saveStop':return saveStop();
    case 'deleteStop':return edit(x=>{x.stops=x.stops.filter(s=>s.id!==i);resetLegs(x,i);},'已从草稿移除');
    case 'toggle':
      if(el.checked&&q.stops.filter(s=>s.selected).length>=8){el.checked=false;throw Error('每天最多选 8 站，请先取消其他地点。');}
      return edit(x=>by(x,i).selected=el.checked,'');
    case 'up':case 'down':return edit(x=>{const other=n+(a==='up'?-1:1);[x.stops[n],x.stops[other]]=[x.stops[other],x.stops[n]];x.keepOrder=true;},'已按清单顺序规划');
    case 'like':{
      const place=specific(i),liked=db.favorites.some(p=>sameSpot(p,place));
      act(()=>{if(liked)db.favorites=db.favorites.filter(p=>!sameSpot(p,place));
        else{requireThat(db.favorites.length<800,'收藏已满。');db.favorites.push(J.copy(place));}},liked?'已取消收藏':'已加入收藏',false);
      close();return;
    }
    case 'map':{
      const s=i==='form'?editTarget:specific(i),name=i==='form'&&$('pname')?val('pname'):s.name;
      requireThat(name,'请先填写地点。');
      const query=s.city+' '+name;
      Host.map(query);return;
    }
    case 'key':return Host.settings();
    case 'restoreDraft':return edit(()=>{d.draft=J.copy(d.history.find(h=>h.v===n).data);},'已恢复旧版地点，请重新核对交通');
    case 'preview':return previewPlan();
    case 'history':return historyList();
    case 'version':return previewPlan(d.history.find(v=>v.v===n));
    case 'commit':requireThat(preview&&preview.rev===db.rev,'草稿已有变化，请重新预览。');
      return act(()=>{d.draft=preview.data;J.save(d,preview.version);tab='detail';},'行程已保存在本机',true,true);
    case 'discard':return act(()=>{d.draft=J.copy(current().data);d.dirty=!current().plan;},'已保留原计划');
    case 'share':return share();
    case 'send':return Host.share(val('shared'));
    case 'bagTab':bagTab=i;return render();
    case 'addTask':requireThat(val('task')&&t.tasks.length<500,'请输入清单项，最多 500 项。');return act(()=>t.tasks.push({name:val('task'),done:false}));
    case 'taskDone':return act(()=>t.tasks[n].done=el.checked);
    case 'delTask':return act(()=>t.tasks.splice(n,1),'清单项已移除');
    case 'saveMemo':return act(()=>t.notes=val('memo'),'手记已保存');
    case 'expense':return Ledger.action('ldExpense');
    case 'budget':return show('旅行预算',field('amount','金额（元）',t.budget/100,'number','min="0" step="0.01"'),okBtn('saveMoney','保存','budget'));
    case 'saveMoney':{
      const cents=Ledger.parseCents(val('amount'));
      return act(()=>t.budget=cents,'预算已保存');
    }
    case 'delExpense':return confirmBox('移除账目','删除这笔 '+money(t.expenses[n].cents)+' 的支出？','delExpenseYes',i);
    case 'delExpenseYes':return act(()=>t.expenses.splice(n,1),'已删除');
    case 'export':return exportChoice();
    case 'portableYes':Host.exportPortable();return close();
    case 'exportYes':return backup();
    case 'restore':return Host.importJson();
    case 'mergeBackup':return act(()=>{
      const x=restoreData;
      requireThat(x&&x.trips.length+db.trips.length<=200,'合并后不能超过 200 个行程。');
      if(!db.outing&&x.outing)db.outing=J.copy(x.outing);
      if(x.billTemplates?.length){
        const merged=[...(db.billTemplates||[])];
        for(const e of x.billTemplates)if(!merged.some(v=>v.name===e.name))merged.push(J.copy(e));
        requireThat(merged.length<=24,'合并后记账模板超过 24 个，请先整理模板。');db.billTemplates=merged;
      }
      const remap=new Map();
      for(const old of x.trips){
        const t=J.copy(old);t.uid=J.uid();remap.set(old.uid,t.uid);
        t.name=t.name.slice(0,59)+'（导入）';db.trips.push(t);
        if(x.active===old.uid)switchTo(t.uid);
      }
      if(x.active)db.day=x.day;
      if(x.passport?.length){
        db.passport??=[];
        Passport.merge(db.passport,x.passport,remap,J.uid);
      }
      requireThat(x.chats.length+db.chats.length<=50,'对话过多，请先清理。');
      for(const c of x.chats)db.chats.push({...c,id:J.uid(),trip:remap.get(c.trip)||''});
      for(const s of x.favorites)if(!db.favorites.some(a=>sameSpot(a,s)))db.favorites.push(s);
      requireThat(db.favorites.length<=800,'合并后收藏超过 800 项。');
    },'备份已合并',true,true);
    default:return extraActions(a,i);
  }
}

JourneyGlass.onCopy(id=>Market.action('mkCopy',id));
document.addEventListener('click',async e=>{
  if(e.target===$('overlay'))return dismissSheet();
  const b=e.target.closest('[data-a]');if(!b||b.hasAttribute('data-merge'))return;
  // 语音直发只认原生录音的一次性授权。分享、听写和识图仅填入草稿。
  if(!e.isTrusted&&(/^(post|trail|memo|roll|letter|mk|way|face|locCheck|cb|portableYes)/.test(b.dataset.a)||['voice','key','rideDidi','railApp','navHere','navLeg','navDrive','navigate','wkSite','ask','aiImport','send','wkAskOK','wkCalendarOK','wkCalendarFile','wkShareOK','wkSite','chgFetch','exportYes','advAsk','chgAsk','ordScan','ntSave','ntExact','ntGrant','ntChannel','fareGo','fareCheckout','fareScan'].includes(b.dataset.a)))return;
  try{await handle(b.dataset.a,b.dataset.i||'',b);}catch(err){toast(err.message||'操作失败，请检查填写内容。');}
});
document.addEventListener('input',e=>{
  if(e.target.id==='guide')storedText=e.target.value;
  if(e.target.id==='question'){
    composer=e.target.value;$('chatGo').innerHTML=goButton();
    fitQuestion();
  }
});
window.appBack=()=>{
  if(Voice.cancel())return true;
  if(Regions.dismiss())return true;
  if(!$('overlay').hidden){dismissSheet();return true;}
  if(tab==='lens'){Lens.back();return true;}
  if(tab==='trail'){Footprints.back();return true;}
  if(tab==='postAlbum'||tab==='postCity')return Postbook.back();
  if(tab==='market'){Market.back();return true;}
  if(tab==='guide'){Guidance.leave();return true;}
  if(tab==='explore'&&document.querySelector('.drawer.expanded')){setDrawer(false);return true;}
  if(tab==='plan')return false;
  if(tab==='weekend'){Week.back();return true;}
  if(tab==='ledger'){tab=trip()?'detail':'plan';render(true);return true;}
  tab=tab==='ai'?chatBack:tab==='explore'?mapBack:tab==='bag'?bagFrom:['settings','inbox'].includes(tab)?previous:'plan';
  render(true);return true;
};
document.addEventListener('keydown',e=>{
  if($('areaPicker')){if(e.key==='Escape'){e.preventDefault();Regions.dismiss();}return;}
  Motion.key(e);
  if(e.key==='Escape')window.appBack();
  if(e.key==='Enter'&&!e.isComposing&&e.target.id==='trailCity'){e.preventDefault();try{Footprints.action('trailJump');}catch(err){toast(err.message);}return;}
  if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&e.target.id==='quickStop'){
    e.preventDefault();try{quickAdd();}catch(error){toast(error.message);}return;
  }
  if(e.key==='Enter'&&e.target.id==='task')document.querySelector('[data-a=addTask]').click();
  if(e.key==='Enter'&&e.target.id==='query')document.querySelector('[data-a=lookup]').click();
});
try{db=J.read();if(!db.rev)J.write(db);render();}
catch(e){$('main').innerHTML='<div class="card"><h2>无法打开行程</h2><p>请检查可用空间与存储。为防止数据丢失，应用不会自动重置。</p></div>';}

