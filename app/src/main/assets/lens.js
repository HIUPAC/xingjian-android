'use strict';
// A foreground, user-initiated run. The native worker stages opaque photo copies;
// this page alone commits references through the same revision guard as the diary.
const Lens=(()=>{
  let from='mine',returnY=0,job='',phase='',state=null;
  const date=d=>d.replace(/^(\d+)-0?(\d+)-0?(\d+)$/,'$1 年 $2 月 $3 日');
  const actions=(a,label,ic='',cls='primary full',i='')=>btn('roll'+a,label,ic,cls,i);
  const entry=()=>`<button type="button" class="trailEntry rollEntry" data-a="rollOpen">
    <span>${icon('imagePlus',21)}<b>从相册找回足迹</b></span><span>按城市整理${icon('chevron',15)}</span></button>`;
  const now=()=>({start:'',end:'',omit:'',smart:true,review:false,reviewed:[],groups:[],limit:12,progress:{},error:'',added:0,fresh:0,keys:new Set()});
  function access(){
    try{return JSON.parse(Host.rollAccess?.()||'{}');}catch(_){return {};}
  }
  function permission(){
    const p=access(),ready=p.gps&&p.access==='all',limited=p.gps&&p.access==='selected';
    const title=ready?'整理本机照片':limited?'整理已选照片':'授权并整理';
    const status=ready?'允许访问全部照片':limited?'只访问你选择的照片':
      p.access&&p.access!=='none'?'还需允许读取照片中的位置':'仅在点击后申请相册与照片位置权限';
    return `${actions('Start',title,'imagePlus')}${limited?actions('Select','重新选择照片并整理','','plain full'):''}
      <small>${icon('lock',14)}${status}</small>`;
  }
  function refresh(){
    if(phase==='setup'&&$('rollAccess'))$('rollAccess').innerHTML=permission();
  }
  function form(){
    const t=J.dateAt(),bounds=`min="1900-01-01" max="${t}"`;
    return `<div class="rollPrints" aria-hidden="true">${['camp','beacon','coast'].map(n=>`<img src="${n}.png" alt="">`).join('')}</div>
      <h1>找回照片里的城市</h1>
      <p>从原图的时间和位置找出停留过的城市，按天整理照片，点亮地图并盖上邮票。</p>
      <div class="rollOptions">
        ${checkbox('rollSmart','在手机上识别画面主题',state.smart)}
        ${checkbox('rollReview','存入前先核对每一组',state.review)}
      </div>
      <p class="rollHint">默认自动收录有停留证据的照片。位置不明的不猜，可能是路过的留给你核对。</p>
      <div id="rollAccess">${permission()}</div>
      <details class="rollDetail" ${state.start||state.end||state.omit?'open':''}>
        <summary>限定日期或排除常住城市</summary>
        <div class="rollDates">${field('rollFrom','开始日期',state.start,'date',bounds)+field('rollTo','结束日期',state.end,'date',bounds)}</div>
        ${field('rollOmit','跳过这座城市',state.omit,'text','maxlength="32" autocomplete="off" placeholder="不填则包含全部城市"')}
      </details>
      <details class="rollDetail"><summary>整理规则与隐私</summary>
        <p>只读取系统允许的本机图片。照片较多时建议接上电源，切到后台会暂停，返回后继续。下次点击整理时会优先跳过未变化的照片。</p>
        <p>同城相距约 1.6 公里以内、间隔 15 分钟到 8 小时的不同照片，或邮册已有同城同日记录，才自动归档。过滤已知交通枢纽核心区、高速移动和明确中转。铁路站点外围的照片会单独列出，不自动收录。照片可能来自他人，想先筛选可开启核对。</p>
        <p>不需要实时定位。只保留去除原始元数据的照片副本、城市、日期和用于选图的粗略时段与画面特征。主题来自本机模型，可以关闭或更正。不会上传，也不会改动或删除相册原图。</p>
        <p>清除索引不删除已归档的记忆。要移除副本，请在城市页编辑或删除记忆。最多保留 ${Passport.MAX_PHOTOS} 张、3000 条记忆。</p>
        ${actions('Settings','管理系统权限','settings','plain full')+actions('Reset','清除扫描索引','eraser','plain full')}
      </details>`;
  }
  function loading(){
    return `<div class="rollWaiting"><div class="rollLens">${icon('scan',42)}</div>
      <h1 id="rollPhase">正在打开相册</h1>
      <progress aria-label="照片整理进度" id="rollProgress" max="1"></progress>
      <p id="rollCount" role="status">正在检查照片访问范围…</p>
      <p class="rollHint">整理时屏幕保持点亮。切到后台会暂停，返回后继续；退出整理不会改动原图。</p>
      ${actions('Stop','停止整理','','light full')}</div>`;
  }
  function update(){
    const {counts:c={},phase:p,kept}=state.progress;
    if(!$('rollProgress')||!p)return;
    const index=p==='indexing',total=index?c.baseline:c.total,n=index?c.indexed:c.seen;
    $('rollPhase').textContent=index?'核对已有照片':p==='opening'?'正在打开相册':'按日期寻找足迹';
    if(total){
      $('rollProgress').max=total;$('rollProgress').value=n||0;
      $('rollCount').textContent=`${n||0} / ${total} 张`+(index?'':`　·　找到 ${kept||0} 张`);
    }
  }
  function details(){
    const {counts:c={},model,elapsed,limit}=state.progress;
    const lines=[
      ['检查照片',c.seen||0],['复用本机索引',c.cache],['已收录或重复', (c.duplicate||0)+(state.repeats||0)],
      ['其中画面近乎相同',c.similar],['没有可用的拍摄位置',c.gps],['缺少原始拍摄时间',c.date],
      ['不在日期范围',c.range],['排除的城市',c.home],['交通枢纽或高速移动',(c.hub||0)+(c.fast||0)],
      ['车站附近，需本人核对',state.edgeCount],['有接续交通的中转',state.transfers],['城市归属不明确',c.area],['原图过大',c.large],
      ['不支持或无法读取',c.failed],['本机模型看过',c.inferred],['识别出画面主题',c.tagged]
    ];
    return `${limit||state.skipped?`<p class="rollHint">${limit==='space'?'手机可用空间偏低，已提前停止。':'邮册容量不足，未能收录全部。请先备份并整理已有记忆。'}</p>`:''}
      ${model==='error'?'<p class="rollHint">画面识别未能完成，已按原图的日期和位置整理。</p>':''}
      <details class="rollDetail" id="rollDetails"><summary>整理明细 · ${c.seen||0} 张 · ${(elapsed/1000).toFixed(2)} 秒</summary>
        <dl>${lines.filter((x,i)=>!i||x[1]).map(([k,n])=>`<div><dt>${k}</dt><dd>${n} 张</dd></div>`).join('')}</dl>
        ${c.volumes||c.unavailable?'<p>部分存储卷或旧预览暂时不可读，稍后可以重新整理。</p>':''}
        ${c.gps||c.date?'<p>截屏和转发图片常缺少原始时间或位置。可以从邮册手动记录；以后拍摄可在相机中开启位置记录。</p>':''}
        <p>重复照片仅跳过导入，不会删除系统相册里的原图。索引命中、去重和主题统计可能重叠。</p>
      </details>`;
  }
  function image(p){
    return `<img loading="lazy" alt="" src="memory/${p[0]}-s.jpg">`;
  }
  function pending(){
    const list=state.groups;
    if(!list.length)return '';
    const start=list.some(g=>g.certain);
    const hint=start?'已勾选有停留证据的分组。':list.some(g=>g.stationEdge)?
      '车站附近或停留较短的照片不会自动加入。':'这些照片不足以判断停留。';
    return `<div class="rollQueue"><div class="between"><h2>${start?'核对照片':'到过这里吗？'}</h2>
      ${actions('All',list.every(g=>g.selected)?'取消全选':'全选','','plain mini')}</div>
      <p>${hint}勾选去过的日期，点照片可细选。</p>
      <div id="rollRows">${list.slice(0,state.limit).map((g,i)=>`<div class="rollRow">
        <label><input type="checkbox" data-roll="${i}" ${g.selected?'checked':''}><span><b>${h(g.city)}</b><small>${date(g.date)} · ${g.shots.length}${g.pool&&g.pool.length!==g.shots.length?"/"+g.pool.length:""} 张</small>${g.stationEdge?'<small>车站附近，可能是中转</small>':g.certain?'<small>有停留记录</small>':''}</span></label>
        <button data-a="rollPick" data-i="${i}" aria-label="细选${h(g.city)}${g.date}${g.stationEdge?'车站附近':''}的照片">${g.shots.slice(0,2).map(image).join('')}${icon('chevron',14)}</button>
      </div>`).join('')}</div>
      ${list.length>state.limit?actions('More','更多日期','down','plain full'):''}
      <div class="rollSave">${actions('Commit','存入所选照片','check')}</div></div>`;
  }
  function saved(){
    const {added,fresh,keys}=state;
    if(!added)return '';
    const cities=Passport.groups(db.passport).filter(g=>keys.has(g.key));
    return `<div class="rollWins"><h1>收下了 ${added} 张照片</h1>
      <p>整理到 ${cities.length} 座城市${fresh?'，新点亮 '+fresh+' 座':'的记忆里'}。</p>
      <div class="rollStamps">${cities.slice(0,3).map(g=>`<button data-a="rollVisit" data-i="${h(g.key)}" aria-label="查看${h(g.name)}的记忆">${Postbook.paper(g)}</button>`).join('')}</div>
      ${actions('Map','查看足迹地图','globe')}</div>`;
  }
  function result(){
    const empty=!state.added&&!state.groups.length,c=state.progress.counts||{};
    const noPhotos=!c.total&&state.progress.limit!=='capacity';
    const heading=noPhotos?'没有读到照片':c.duplicate===c.seen&&c.seen?'这些照片都已收下':'没有新的足迹';
    return `${saved()||(!empty?'':`<h1>${heading}</h1><p>${noPhotos?'请检查已授权的照片范围，或把云端原图下载到本机。':'没有可新增的照片。打开明细可查看原因。'}</p>`)}
      ${pending()}${details()}
      <div class="rollEnd">${actions('Again','重新整理','refresh','plain')}${state.reviewed.length?actions('Undo','撤回本次收录','history','plain'):''}</div>`;
  }
  function view(){
    if(!state){state=now();phase='setup';}
    const body=phase==='loading'?loading():phase==='error'?`<h1>这次没能整理</h1>
      <p>${h(state.error)}</p>${actions('Again','返回重新选择')+actions('Settings','检查相册权限','settings','plain full')}`:
      phase==='result'?result():form();
    return `<section class="rollPage roll-${phase}">${body}</section>`;
  }
  function updateSelected(){
    const save=document.querySelector('[data-a=rollCommit]');
    if(!save||!state)return;
    const list=state.groups.filter(g=>g.selected),n=list.reduce((n,g)=>n+g.shots.length,0);
    save.textContent=n?`存入 ${list.length} 组 · ${n} 张照片`:'选择去过的日期';
    save.setAttribute('aria-label',save.textContent);
    save.disabled=!n;
    save.closest('.rollSave').hidden=!n;
    document.querySelector('[data-a=rollAll]').textContent=list.length===state.groups.length?'取消全选':'全选';
  }
  function mount(){
    if(phase==='loading')update();
    if(phase==='result')updateSelected();
  }
  function release(){
    const key=job;job='';
    if(key)Host.releaseRoll?.(key);
  }
  function depart(){release();state=null;phase='';}
  function back(){
    if(phase==='loading')return action('rollStop');
    tab=from;render(true);scrollTo(0,returnY);
  }
  function begin(reselect){
    if(phase!=='setup'||job)return;
    requireThat(Host.scanRoll&&Host.releaseRoll,'请更新到支持整理相册的安卓版本。');
    const start=val('rollFrom'),end=val('rollTo'),omit=val('rollOmit'),today=J.dateAt();
    requireThat(!start||Passport.dateOK(start)&&start<=today,'请检查开始日期。');
    requireThat(!end||Passport.dateOK(end)&&end<=today,'请检查结束日期。');
    requireThat(!start||!end||start<=end,'开始日期不能晚于结束日期。');
    const home=omit?TravelMap.lookup(omit)?.[0]:'';
    requireThat(!omit||home,'未找到这座城市，请填写完整的城市名。');
    const smart=$('rollSmart').checked,review=$('rollReview').checked;
    state={...now(),start,end,omit,smart,review};
    job=J.uid();phase='loading';
    try{Host.scanRoll(job,start||'1900-01-01',end||today,home,smart,reselect);}
    catch(_){release();phase='setup';throw Error('无法打开本机相册，请稍后重试。');}
    render(true);
  }
  function replace(entries){
    const old=db.passport;
    try{db.passport=entries;J.write(db);}
    catch(err){db.passport=old;throw err;}
  }
  function commit(){
    const selected=state.groups.filter(g=>g.selected);
    if(!selected.length)return;
    const result=Reel.merge(db,selected,J.uid,TravelMap.canonical);
    if(result.added){
      replace(result.entries);
      state.reviewed.push(result.undo);
      for(const e of result.entries)if(result.undo.next.has(e.id))state.keys.add(Passport.key(e.city));
      state.added+=result.added;state.fresh+=result.fresh;
    }
    state.skipped=(state.skipped||0)+result.skipped;
    state.groups=state.groups.filter(g=>!g.selected);
    if(!state.groups.length)release();
  }
  function event(payload){
    if(!job||phase!=='loading'||tab!=='lens')return;
    let msg;
    try{msg=JSON.parse(payload);}catch(_){return;}
    if(!msg||msg.job!==job)return;
    // If the last image finishes during the stop dialog, respect that decision.
    if($('rollStopPrompt')&&(msg.phase==='done'||msg.phase==='error')){state.hold=payload;return;}
    if(msg.phase==='error'){
      release();phase='error';state.error=msg.message||'请稍后再试。';render(true);return;
    }
    state.progress=msg;
    if(msg.phase!=='done'){update();return;}
    try{
      const planned=Reel.plan(db,msg.groups,J.dateAt(),TravelMap.canonical);
      delete msg.groups;
      state.transfers=planned.transfers;state.repeats=planned.repeats;
      state.edgeCount=planned.groups.reduce((n,g)=>n+(g.stationEdge?g.shots.length:0),0);
      state.groups=planned.groups.map(g=>({...g,selected:g.certain}));
      phase='result';
      if(!state.review)commit();
      if(!state.groups.length)release();
    }catch(err){
      if(!state.groups.length){
        phase='error';release();state.error=err.message;
      }else toast('尚未加入。'+err.message);
    }
    render(true);
  }
  function resume(){
    if(state?.hold&&!$('rollStopPrompt')){
      const data=state.hold;delete state.hold;event(data);
    }
  }
  function pick(index,limit=36){
    const g=state.groups[index];if(!g)return;
    // Keep the whole set available until commit. Closing the sheet cancels a
    // draft, and reopening it lets the user add a previously unchecked image.
    g.pool??=g.shots;
    if(limit===36||!g.picks){
      const kept=new Set(g.shots);
      g.picks=new Set();
      g.pool.forEach((shot,n)=>{if(kept.has(shot))g.picks.add(n);});
    }
    show(g.city+' · '+g.date,`<p>取消勾选的照片不会加入这组，原图不受影响。</p>
      <div class="rollPick">${g.pool.slice(0,limit).map((p,n)=>`<label>${image(p)}<input aria-label="第 ${n+1} 张" type="checkbox" data-pick="${n}" data-index="${index}" ${g.picks.has(n)?'checked':''}></label>`).join('')}</div>
      ${g.pool.length>limit?actions('Next','查看更多照片','down','plain full',index+':'+(limit+36)):''}`,
      actions('PickAll',g.picks.size===g.pool.length?'取消全选':'全选','','plain',index)+
      actions('Choose','选好 '+g.picks.size+' 张','','primary grow',index));
  }
  function again(){
    const {omit,smart,review,start,end}=state;
    release();state={...now(),omit,smart,review,start,end};phase='setup';render(true);
  }
  function action(a,i){
    if(a==='rollOpen'){
      if(tab==='lens')return;
      from=tab;returnY=scrollY;state=now();phase='setup';tab='lens';return render(true);
    }
    if(!state||tab!=='lens')return;
    switch(a){
      case 'rollStart':case 'rollSelect':return begin(a==='rollSelect');
      case 'rollSettings':return Host.trailSettings?.(false);
      case 'rollReset':return confirmBox('清除扫描索引？','照片和日记都会保留。下次整理将重新读取原图。','rollClear','','清除');
      case 'rollClear':Host.clearRoll?.();return close();
      case 'rollStop':
        if(phase==='loading')show('停止整理？','<p id="rollStopPrompt">不会存入本次尚未整理完的照片，也不会改动相册原图。</p>',btn('close','继续整理')+okBtn('rollCancel','停止'));
        return;
      case 'rollCancel':close();return again();
      case 'rollAll':{
        const choose=!state.groups.every(g=>g.selected);
        state.groups.forEach(g=>g.selected=choose);
        document.querySelectorAll('[data-roll]').forEach(el=>el.checked=choose);
        return updateSelected();
      }
      case 'rollMore':state.limit+=12;return render();
      case 'rollPick':return pick(+i);
      case 'rollNext':{
        const [n,cap]=i.split(':').map(Number);
        const y=$('sheet').querySelector('.scroll').scrollTop;
        pick(n,cap);$('sheet').querySelector('.scroll').scrollTop=y;return;
      }
      case 'rollPickAll':{
        const g=state.groups[i];
        const all=g.picks.size===g.pool.length;
        g.picks=all?new Set():new Set(g.pool.map((_,i)=>i));
        document.querySelectorAll('[data-pick]').forEach(el=>el.checked=!all);
        document.querySelector('[data-a=rollChoose]').textContent='选好 '+g.picks.size+' 张';
        document.querySelector('[data-a=rollPickAll]').textContent=all?'全选':'取消全选';return;
      }
      case 'rollChoose':{
        const g=state.groups[i];
        g.selected=!!g.picks.size;
        g.shots=g.selected?g.pool.filter((_,n)=>g.picks.has(n)):g.pool;
        delete g.picks;close();return render();
      }
      case 'rollCommit':if(phase==='result'){commit();render(true);}return;
      case 'rollAgain':return again();
      case 'rollMap':case 'rollVisit':
        tab=from;scrollTo(0,returnY);
        if(a==='rollMap')return Footprints.action('trailOpen');
        return Postbook.action('postView',i);
      case 'rollUndo':return confirmBox('撤回本次收录？','将撤回本次存入的 '+state.added+' 张照片和对应的新邮票。不会改动系统相册原图。','rollRevert','','撤回');
      case 'rollRevert':replace(Reel.undo(db.passport,state.reviewed));close();again();toast('已撤回本次收录');return;
    }
  }
  document.addEventListener('change',e=>{
    const el=e.target;
    if(!state||phase!=='result')return;
    if(el.matches('[data-roll]')){
      const g=state.groups[+el.dataset.roll];
      if(g)g.selected=el.checked;
      updateSelected();
    }else if(el.matches('[data-pick]')){
      const g=state.groups[+el.dataset.index];
      if(!g?.picks)return;
      const index=+el.dataset.pick;
      if(el.checked)g.picks.add(index);else g.picks.delete(index);
      document.querySelector('[data-a=rollChoose]').textContent='选好 '+g.picks.size+' 张';
      document.querySelector('[data-a=rollPickAll]').textContent=g.picks.size===g.pool.length?'取消全选':'全选';
    }
  });
  return {view,entry,action,event,back,depart,refresh,mount,resume};
})();
