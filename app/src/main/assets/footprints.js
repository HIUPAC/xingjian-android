'use strict';
const Footprints=(()=>{
  let prior='',camera=null,from='mine',returnY=0,driver,placing='',anchor=null,forceInitial=null;
  const groups=()=>Passport.groups(db.passport);
  function state(){
    try{return JSON.parse(Host.trailState?.()||'{}');}catch(_){return {};}
  }
  const summary=s=>s.on?'已开启 · '+(s.status||'等待定位'):
    s.status&&s.status!=='尚未开启'?s.status:'到访自动盖邮票';
  function entry(){
    const n=groups().length;
    return `<button type="button" class="trailEntry" data-a="trailOpen"><span>${icon('globe',21)}<b>旅行足迹</b></span><span>${state().on?'自动记录中':n?'查看点亮的城市':'开启自动记录'}${icon('chevron',15)}</span></button>`;
  }
  const autoRow=s=>`<button class="trailAuto" data-a="trailControl" aria-label="管理自动记录">
    ${icon(s.on?'locate':'target',20)}<span class="expand"><b>自动记录</b><small id="trailStatus">${h(summary(s))}</small></span>
    <span class="trailPill ${s.on?'isOn':''}" id="trailBadge">${s.on?'管理':'开启'}</span></button>`;
  function cityRow(g){
    const located=TravelMap.point(g);
    return `<div class="trailItem">
      <button data-a="postView" data-i="${h(g.key)}" class="trailCity">
        <span class="trailThumb">${Postbook.paper(g)}</span>
        <span class="expand"><b>${h(g.name)}</b><small>${g.first.replaceAll('-','.')} · ${g.items.length} 条记忆${g.count?' · '+g.count+' 张照片':''}</small></span>
        ${icon('chevron',16)}
      </button>
      ${!located||g.anchor?btn('trailPlace',g.anchor?'调整标注':'标在地图上','pin','mini light',g.key):''}
    </div>`;
  }
  function view(){
    const all=groups(),n=all.filter(TravelMap.point).length,selecting=all.find(g=>g.key===placing);
    const label=selecting?'为'+h(selecting.name)+'选位置':n?'点亮了 '+n+' 座城市':all.length?'给城市标个位置':'从第一座城市开始';
    return `<section class="trailPage">
      <div class="trailIntro"><div><h1>${label}</h1>
      <p>${selecting?'拖动地图，把城市移到十字中心。':n?'点地标，翻看邮票、照片和日记。':all.length?'在下方城市列表里手动标注。':'到访自动点亮，也能补记以前的旅行。'}</p></div>
      ${selecting?'':btn('postNew','补记','plus','light mini','','补记去过的城市')}</div>
      <div class="trailPane" id="trailPane" aria-label="城市足迹地图，可拖动和缩放">
        <canvas aria-hidden="true"></canvas><div class="trailMarkers"></div>
        ${selecting?'<div class="trailCross">'+icon('target',42)+'</div>':''}
        <div class="trailScale">${iconBtn('trailZoom','plus','2','放大足迹地图')+iconBtn('trailZoom','minus','.5','缩小足迹地图')+iconBtn('trailZoom','focus','0','查看全部城市')}</div>
        <span class="trailCredit">Natural Earth · GeoNames</span>
      </div>
      ${selecting?`<section class="trailEditing">
        <small>仅保存手选的大致位置，精度约 0.1°。不会读取手机定位。</small>
        <div class="trailJump">${field('trailCity','跳到附近城市','','search','maxlength="32" placeholder="输入城市名"')}${btn('trailJump','查找','search','light')}</div>
        <div>${btn('trailCancel','放弃','','light grow')+okBtn('trailSave','保存标注')}</div>
        ${selecting.anchor?btn('trailUnpin','移除手动标注','','plain full'):''}</section>`:
      `${autoRow(state())+Lens.entry()}
      <small id="trailSkipped" role="status">${h(skipped)}</small>
      ${all.length?`<section class="trailList">
        <h2>去过的城市 <small>${all.length}</small></h2>
        ${n!==all.length?'<p>还有 '+(all.length-n)+' 座城市没有匹配到位置，可手动标注。</p>':''}
        ${all.slice(0,limit).map(cityRow).join('')}
        ${limit<all.length?btn('trailMore','查看更早的城市','down','plain full'):''}
      </section>`:''}
      <details class="trailSources"><summary>地图说明与数据来源</summary>
      <p>黑色标记为实际记录的城市，浅色地名仅作参考。示意图使用城市代表点，不显示定位轨迹，不用于导航。手动标注只影响纪念地图。</p>
      <p>Natural Earth · GeoNames (CC BY 4.0) · OurAirports · © OpenStreetMap contributors (ODbL)，铁路点位来自 chinese-railway-gtfs (CC BY 4.0)。离线数据经筛选、简化和归并，覆盖可能不全。</p>
      <p class="trailLicense">自然地理：naturalearthdata.com<br>地名和交通：geonames.org · ourairports.com<br>铁路站点：github.com/wensimehrp/chinese-railway-gtfs<br>© OpenStreetMap contributors · openstreetmap.org/copyright<br>CC BY 4.0 · creativecommons.org/licenses/by/4.0/<br>ODbL · opendatacommons.org/licenses/odbl/1-0/</p></details>`}
    </section>`;
  }
  let limit=16,skipped='',stale=false,lastOn;
  // Never replace a form while the user is writing. If a receipt or service
  // transition arrived behind a sheet, refresh only after it is dismissed.
  function resume(){
    if(!stale)return;
    queueMicrotask(()=>{
      if(stale&&!placing&&$('overlay').hidden&&['plan','mine','postAlbum','trail','detail','settings'].includes(tab))render();
    });
  }
  function mount(){
    stale=false;
    driver?.destroy();driver=null;
    const page=$('trailPane');if(tab!=='trail'||!page)return;
    const points=groups().map(TravelMap.point).filter(Boolean);
    const key=JSON.stringify(points);
    if(!placing&&key!==prior){camera=null;prior=key;}
    driver=TravelMap.attach(page,points,placing?forceInitial:camera,(cam,pt,selected)=>{
      if(placing){
        if(selected)anchor=pt;
        const save=page.parentElement.querySelector('[data-a=trailSave]');
        if(save)save.disabled=!anchor;
        forceInitial=cam;
      }else camera=cam;
    },!!placing);
  }
  function back(){
    if(placing){placing='';render(true);return;}
    tab=from;render(true);window.scrollTo(0,returnY);
  }
  function sync(){
    if(!db||!Host.trailState)return;
    const s=state();
    if(lastOn!==!!s.on)stale=true;
    lastOn=!!s.on;
    if(Array.isArray(s.pending)&&s.pending.length){
      const result=Passport.receive(db,s.pending,J.dateAt(),TravelMap.canonical);
      if(result.added.length){
        const before=db.passport;
        try{db.passport=result.entries;J.write(db);}
        catch(err){db.passport=before;toast('有足迹等待写入。'+err.message);return;}
        stale=true;camera=null;
        if($('overlay').hidden)toast(result.added.length===1?'自动收到了'+result.added[0].city+'的邮票':'已收集 '+result.added.length+' 枚城市邮票');
      }
      if(result.skipped.length){
        skipped='按已订的接续交通略过了'+result.skipped.slice(0,3).join('、')+'。如果有游玩，可以补记。';
        if($('trailSkipped'))$('trailSkipped').textContent=skipped;
      }
      if(result.done.length)Host.trailAck?.(JSON.stringify(result.done));
      if(result.done.length<s.pending.length&&db.passport?.length>=3000)toast('有足迹待保存，请先备份整理邮册。');
    }
    resume();
    for(const id of ['trailStatus','trailStateText'])if($(id))$(id).textContent=summary(s);
    if($('trailBadge')){
      $('trailBadge').textContent=s.on?'管理':'开启';
      $('trailBadge').classList.toggle('isOn',!!s.on);
    }
    if($('trailSetup')&&$('trailSetup').dataset.active!==String(!!s.on)){
      if(s.on){close();toast('自动记录已开启，可从通知栏停止。');}
      else control();
    }
  }
  function notice(){
    const s=state();
    if(!s.on)return;
    if(!$('overlay').hidden||placing||document.activeElement?.matches('input,textarea,select,[contenteditable]')){
      toast(summary(s));return;
    }
    control();
  }
  function control(){
    const s=state(),on=!!s.on;
    const until=on&&s.ends?'预计 '+new Date(s.ends).toLocaleString('zh-CN',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})+' 停止':'直到停止记录';
    const help=`<details class="trailSources"><summary>如何排除路过和中转？</summary>
      <p>只看近期多次精确定位。排除高速移动和已收录的车站、机场等区域。离开枢纽后，在同一座城市持续观察：有短暂停留和步行等活动满 45 分钟，或在当地停留满 2 小时才收集。已确认的同一行程中，如有 6 小时内接续去第三地的车票或机票，也会参考本机订单排除换乘。单次定位、车票和计划都不能生成邮票。</p>
      <p>系统省电、定位中断、城市交界或地图覆盖不足会漏记。长时间在枢纽外中转也可能误记，可在城市记忆中编辑或删除。已拥有的城市不会重复盖章。</p>
    </details>`;
    show('自动记录足迹',`<section id="trailSetup" class="trailSetup" data-active="${on}">
      ${on?`<h3>${icon('locate',22)} 正在记录</h3><p id="trailStateText">${h(summary(s))}</p>
         <p>${h(until)}${s.exclude?' · 不记录'+h(s.exclude):''}</p><p>停止后不再读取位置，已收集的邮票会保留。</p>`:
      `<p><b>手机在游玩时自动盖邮戳。</b> 开启后需要精确位置和通知权限。切到其他应用或锁屏时仍会用定位，通知栏可随时停止。</p>
      ${select('trailDuration','记录时长',[['24','24 小时'],['168','7 天'],['0','直到手动关闭']],'168')}
      ${field('trailExclude','不记录的城市（选填）','','text','maxlength="32" placeholder="例如自己的常住城市"')}
      <small>关闭定位、强行停止应用或重启手机会中断记录，需要重新开启。</small>`}
      <p>在本机用离线地名和已保存的交通订单排除中转。只记到访城市和日期，不上传定位，不保存坐标轨迹。</p>${help}
      <div id="trailIssue" role="status">${!on&&s.status&&!['尚未开启','已停止自动记录'].includes(s.status)?h(s.status):''}</div>
      ${!on&&s.location===false?btn('trailSettings','打开系统定位设置','settings','plain full','gps'):''}
      ${!on&&(s.precise===false||s.notify===false)?btn('trailSettings','管理系统权限','settings','plain full'):''}</section>`,
      btn('close',on?'返回':'暂不开启','','light grow')+okBtn(on?'trailStop':'trailStart',on?'停止记录':'同意并开启'));
  }
  function error(msg){if($('trailIssue'))$('trailIssue').textContent=msg;else toast(msg);}
  function place(clear){
    const all=groups(),g=all.find(g=>g.key===placing);
    requireThat(g&&(clear||Passport.pin(anchor)),'请选择城市位置。');
    const before=J.copy(db.passport);
    try{
      g.items.forEach(e=>{if(clear)delete e.anchor;else e.anchor=anchor.slice();});
      J.write(db);
    }catch(err){db.passport=before;throw err;}
    placing='';camera=null;render(true);toast(clear?'已移除手动位置':'已标注城市');
  }
  function action(a,i){
    switch(a){
      case 'trailOpen':
        if(tab!=='trail'){from=tab;returnY=scrollY;}
        camera=null;placing='';limit=16;tab='trail';return render(true);
      case 'trailMore':limit+=16;return render();
      case 'trailZoom':return driver?.zoom(Number(i));
      case 'trailControl':return control();
      case 'trailSettings':return Host.trailSettings?.(i==='gps');
      case 'trailStart':{
        requireThat(Host.trailStart,'请更新安卓客户端后开启。');
        const raw=val('trailExclude'),resolved=TravelMap.lookup(raw);
        if(raw&&!resolved)return error('没有匹配到城市，请填城市名或留空。');
        Host.trailStart(num('trailDuration'),resolved?.[0]||'');
        return;
      }
      case 'trailStop':Host.trailStop?.();close();return;
      case 'trailGroup':{
        const items=driver?.near(i)||[];
        if(!items.length)return;
        const cities=new Map(groups().map(g=>[g.key,g]));
        show('这里有 '+items.length+' 座城市','<div class="menu">'+items.map(p=>{
          const g=cities.get(p.key);
          return row('trailVisit',p.name,'pin',g.items.length+' 条记忆 · '+g.count+' 张照片',p.key);
        }).join('')+'</div>',btn('trailFocus','放大这一带','focus','light full',i));
        return;
      }
      case 'trailFocus':{
        const keys=new Set((driver?.near(i)||[]).map(p=>p.key));
        close();return driver?.frame(keys);
      }
      case 'trailVisit':close();return Postbook.action('postView',i);
      case 'trailPlace':{
        const g=groups().find(o=>o.key===i);if(!g)return;
        const p=TravelMap.point(g);
        placing=i;anchor=null;forceInitial=p?{x:p.x,y:p.y,s:34}:camera;
        return render(true);
      }
      case 'trailJump':{
        const dest=TravelMap.lookup(val('trailCity'));
        requireThat(dest,'没有找到这个城市，可以直接在地图上拖动缩放。');
        $('trailCity').blur();return driver?.focus(dest[1],dest[2]);
      }
      case 'trailSave':return place(false);
      case 'trailUnpin':return place(true);
      case 'trailCancel':return back();
    }
  }
  return {entry,view,mount,back,sync,resume,notice,action,error,state,placing:()=>!!placing};
})();
