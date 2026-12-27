'use strict';
const face=()=>'<img class="face" src="sun.svg" alt="">';
const brand=()=>`<div class="brand">${face()}<strong>行笺</strong></div>`;
const bell=()=>iconBtn('inbox','bell','','出行提醒');
const mode=(a,v,ic,k='')=>`<label class="modeOption">${btn(a,'',ic,'modeButton inkPress',k,v)}<span>${h(v)}</span></label>`;
function render(reset=false){
  const t=trip();
  if(!t&&['bag','detail','ledger'].includes(tab))tab='plan';
  const chat=tab==='ai',explore=tab==='explore',home=tab==='plan',mine=tab==='mine',orders=tab==='orders';
  const oldPage=document.body.dataset.page;
  if(oldPage==='guide'&&tab!=='guide')Guidance.dispose();
  const before=Motion.snapshot();
  document.body.dataset.page=tab;
  Host.theme(tab);
  $('top').hidden=chat||explore;
  $('top').innerHTML=chat||explore?'':home?`${brand()}<div class="actions">${bell()}${t?btn('new','新建','plus','topCreate'):iconBtn('library','folder','','行程管理')}</div>`:
    mine?`<strong>我的</strong><div class="actions">${bell()}${iconBtn('settings','settings','','设置')}</div>`:
    orders?`<strong>我的订单</strong><div class="actions">${bell()}${iconBtn('fareMenu','external','','订单与平台')}</div>`:
    `${iconBtn('back','back','','返回')}<b>${({market:'查价比选',guide:'位置与步行',weekend:tab==='weekend'?Week.heading():'',ledger:'同行与订单',settings:'设置与备份',inbox:'提醒中心',detail:'行程日历',bag:'旅行行囊'})[tab]||''}</b>${tab==='detail'?iconBtn('library','folder','','我的行程'):tab==='market'?iconBtn('mkNotebook','receipt','','我的报价'):tab==='inbox'?iconBtn('ntSettings','settings','','提醒设置'):'<span class="sq" aria-hidden="true"></span>'}`;
  $('nav').hidden=!(explore||home||mine||orders);
  LiquidTabs.update(tab);
  $('main').innerHTML=tab==='market'?Market.view():tab==='guide'?Guidance.view():tab==='weekend'?Week.view():tab==='ledger'?Ledger.view():home?landing():mine?profile():explore?explorer():chat?chatView():orders?Orders.view():tab==='inbox'?Reminders.view():tab==='bag'?bag():tab==='settings'?settings():dashboard();
  if($('days')){
    const a=$('days').querySelector('.on');
    if(a)$('days').scrollLeft=a.offsetLeft-$('days').offsetLeft-38;
  }
  if(explore)paintMap();
  if(chat)chatEnd();
  if(reset)window.scrollTo(0,0);
  Motion.render(before);
}
function landing(){
  const t=trip(),all=db.trips.filter(t=>!t.trash);
  const total=x=>x.days.reduce((n,d)=>n+d.draft.stops.filter(s=>s.selected).length,0);
  const today=J.dateAt();
  const info=t=>t.date>today?'即将出发':J.dateAt(t.date,t.days.length-1)<today?'已结束':'进行中';
  const reminders=Reminders.state();
  const next=reminders.upcoming.find(e=>all.some(x=>x.uid===e.trip)&&e.at>=Date.now());
  const content=t?
    `<div class="boardingDate"><span class="folioBadge">${info(t)}</span> <span>${h(t.region||t.city)}</span></div>
      <h1>${h(t.name)}</h1><small class="tripStamp">${pretty(t.date)} 出发　·　${t.days.length} 天</small>
      ${btn('switch','查看行程','arrowUpRight','heroButton',t.uid)}`:
    `<time class="boardingDate">${icon('date',16)} ${pretty(today)}</time>
      <h1>下一站，去哪儿？</h1>
      ${btn('new','新建行程','plus','heroButton')}`;
  return `<section class="landing folio ${t?'hasTrips':''}">
    <section class="boarding"><div class="exposure" aria-hidden="true"></div><div class="headlines">${content}</div></section>
    ${next?`<button data-a="inbox" class="todayBar">${icon('bellRing',17)}<span class="expand">${h(next.label)} · ${h(next.date.slice(5))} ${h(next.time)}</span>${icon('chevron',15)}</button>`:''}
    <section class="departure">
      <div class="between spread"><h2>出行比价</h2>${btn('mkOpen','组合预算','layers','inkPress tint mini','bundle')}</div>
      ${Market.categories()}
    </section>
    ${Week.banner()}
    <div class="between spread"><h2>常用工具</h2>${btn('inbox','提醒','bell','plain mini')}</div>
    <div class="flatTools">
     ${btn('ordScan','识别订单','scan','light inkPress')+btn('paste','导入攻略','link','light inkPress')+btn('advOpen','行程调整','spark','light inkPress')+btn('fareMenu','平台订单','orders','light inkPress')}
    </div>
    <div class="between sectHead"><h2>我的行程 ${all.length?'<span>'+all.length+'</span>':''}</h2>${all.length?btn('library','管理','folder','plain mini'):btn('createAI','让 AI 来规划','spark','plain mini')}</div>
    ${all.length?`<div class="card menu tripList">${all.slice().sort((a,b)=>Number(b.uid===db.active)-Number(a.uid===db.active)||b.date.localeCompare(a.date)).map(x=>`<button data-a="switch" data-i="${x.uid}" class="row">
        <span class="dateStamp"><small>${+x.date.slice(5,7)} 月</small><b>${x.date.slice(8)}</b></span>
        <span class="expand"><b>${h(x.name)}</b>${t.uid===x.uid?'<em>当前</em>':''}<small>${h(x.city)} · ${x.days.length} 天 · ${total(x)} 个地点 · ${(x.orders||[]).length} 笔订单</small></span>${icon('chevron',16)}</button>`).join('')}</div>`:
      `<button class="startNote" data-a="paste"><span class="tileIcon">${icon('paste',26)}</span><span class="expand"><b>已有攻略，直接导入</b><small>截图、链接或聊天文字都可以</small></span>${icon('arrow',18)}</button>`}
    <div class="card menu">${row('inbox','出行提醒','bell',Reminders.description(reminders))}${t?row('expenseQuick','随手记账','coin','拍照识别、导入账单，或与同伴分账'):''}</div>
  </section>`;
}
function profile(){
  const list=db.trips.filter(t=>!t.trash),notes=list.filter(t=>t.notes).length;
  return `<section class="profile">
    <section class="membership">
      <button class="account" data-a="account"><span class="profileSun">${Portrait.circle()}</span><span class="expand"><b>${h(db.profile.name)}</b>
        <small>${h(db.profile.region||db.profile.origin||db.profile.taste||'设置头像与旅行偏好')}</small></span>${icon('edit',18)}</button>
      <button class="myStats" data-a="stories">${[[list.length,'行程'],[new Set(list.map(t=>t.city)).size,'目的地'],[notes,'手记']].map(([n,name])=>`<span><b>${n}</b>${name}</span>`).join('')}</button>
    </section>
    <div class="vaultTools">${row('mkNotebook','我的报价','receipt',(db.rateBook||[]).length+' 条手填价格','saved')}${row('mkAccount','途牛查价','shield',Market.state()==='off'?'手机授权':'管理授权')}</div>
    <h3>旅行收纳</h3>
    <div class="card menu">${row('library','全部行程','folder','查看、切换和整理')+row('railApp','铁路 12306','train','打开 12306，核对车次和购票')+row('rideDidi','滴滴打车','car','在滴滴确认上下车点')+row('favs','收藏地点','heart',db.favorites.length+' 处收藏')+row('expenseQuick','我的账本','receipt','记账、识别票据和查看支出')+row('bag','我的行囊','bag','准备清单、账本与手记')+row('paste','攻略收集','link','截图、文本与链接')}</div>
    <h3>服务与数据</h3>
    <div class="card menu">${row('inbox','出行提醒','bell',Reminders.description(Reminders.state()))+row('settings','设置与备份','settings','地图、模型、备份与回收站')}</div>
  </section>`;
}
function settings(){
  return `<section class="single settingsPage">
    <div class="card menu">${row('typeSettings','字体与动效','type',Appearance.label()+' · 底栏玻璃效果')}${row('ntSettings','后台提醒','bell',Reminders.description(Reminders.state()))}
    ${row('mapKey','高德地图','map',Host.hasMap()?'已配置 · 地图、地点、路线与天气':'配置 Web 服务 Key')}
    ${row('mkAccount','途牛查价','layers','手机授权、查询限制与断开连接')+row('key','小米 MiMo','spark',configHint())}</div>
    <div class="card menu">${row('export','导出本机备份','download','含行程、同伴、订单、账目与对话，不含密钥')+row('restore','从备份导入','folder','合并为新副本')+row('trash','回收站','delete',db.trips.filter(t=>t.trash).length+' 个行程')}</div>
    <div class="card"><h3>隐私与联网</h3><p>行程、订单、账目和手填报价保存在手机上。导出备份是明文，含个人资料和手填报价，请妥善保管。头像只存于本机，不随备份导出。</p>
      <p>订单和账单默认由本机 ML Kit 识别，原图不进备份。只有在账本中预览并明确同意后，才将所选的一张压缩图片（含未遮挡的信息）发给小米 MiMo；文件导入不读取支付账户。识别组件可能联网发送使用与性能指标。打开第三方平台后，由你核对价格和确认支付。</p>
      <p>发送对话时，问题、最近 6 条对话、旅行偏好和关联行程会发给小米 MiMo。攻略提取使用文字和城市。行程调整按页面所示发送当日资料。请求可能计费。</p>
      <p>本机输入的密钥加密保存。地图与预报直连高德。开启天气提醒后会联网查询临近出发的城市，关闭后清除天气缓存。</p>
      <p>综合查价会按所选品类向途牛（如已连接）、同程、Kiwi.com、Brek、JTR 发送必要的城市、日期、人数、儿童年龄和商品条件；外币参考价使用欧洲央行汇率。网页查价会读取同程公开页，查票种还会向去哪儿发送景区名。核对规格和预订时会打开对应平台的商品页。不会使用浏览器现有登录信息抓取报价。</p>
      <p>途牛查价通过本机浏览器授权，所选出行条件发给途牛。只有选择 MiMo 比较后才发送去标识化报价、日期和人数等。行笺不代下单、退订或支付。</p>
      <p>地区联想在本机完成。点「高德核对」才会将所填地址发给高德核对地区。高德定位仅在你开启时使用。坐标发送给高德进行转换和地址解析，步行引导期间会更新位置。切到后台停止，不写入备份和对话。</p>
      ${btn('getKey','高德 Key 申请说明','external','plain mini')}</div>
    <div class="about">${face()} 行笺　6.0.0</div></section>`;
}
function dashboard(){
  const t=trip(),d=day(),q=d.draft,p=current(),out=d.dirty?null:p?.plan;
  const wx=Changes.cached(),sky=wx&&Changes.forecastFor(wx,date(db.day)).row;
  return `<section class="column"><div class="planTitle">
    <div class="overline">${icon('pin',14)} ${h(t.region||t.city)}　·　${t.days.length} 天</div>
    <button class="coverTitle" data-a="rename">${h(t.name)} ${icon('edit',17)}</button>
    <div class="hint">${pretty(t.date)} 起　·　${h(t.date.slice(0,4))} 年</div></div>
    <div class="modeRow dayModes">${mode('ordScan','识别订单','scan')+mode('paste','导入攻略','link')+mode('bag','旅行行囊','bag')+mode('ai','问 AI','assistant')}</div>
    ${dayTabs()}
    <div class="dayPanel"><button data-a="chgWeather" class="dayWeather">${icon('cloud',21)}<span class="expand"><b>${sky?h(sky.dayWeather+' '+sky.dayTemp+'° / '+sky.nightTemp+'°'):'查看天气'}</b><small>${sky?h(wx.city+' · 高德预报'):h(pretty(date(db.day)))}</small></span></button>
      ${btn('advOpen','AI 调整','spark','mini tint')}</div>
    <div class="wkDayActions">${btn('chgOpen','临时变更','route','plain mini')+btn('inbox','提醒','bell','plain mini')+btn('wkCalendar','日历','date','plain mini')}</div>
    ${Orders.daily(t,date(db.day))}
    <div class="card planCard">
    <div class="between"><h2>${d.dirty?'当日地点':'当日路线'}</h2>${btn('params','时间与交通','settings','mini tint')}</div>
    <div class="sub">${h(q.start)} ${h(q.origin||'首站')} 出发　${h(q.end)} 前结束 · ${modeNames[q.mode]}</div>
    ${out?stats(out)+timeline(q,out)+skipped(q,out)+`<div class="duo">${btn('adjust','调整路线','edit','tint grow')+btn('share','分享行程','share','primary grow')}</div>
    <p class="hint">已保存 v${p.v} · ${stamp(p.ts)}<br>${notice(q,out)}</p>`:editor(q,p)}
    </div>
    <div class="card menu">${row('ldOpen','同伴与订单','person',(t.members||[]).length+' 位同行人 · '+(t.orders||[]).length+' 笔订单')+row('ldMoney','一起分账','scale',t.expenses.length+' 笔支出 · 查看分摊与垫付')+row('mkOpen','比较出行预算','layers','用本次日期和人数查途牛组合报价','bundle')+row('wkSites','其他平台与订单','external','火车、机票、酒店和门票')+row('wkBrief','分享草稿','share','核对内容后再选择分享对象')}</div>
    <div class="card menu">${row('routing','高德路线规划','route','匹配地点、逐段查询用时和路线')+row('dayMap','在地图上查看','map','查看已确认位置的地点')+row('history','历史版本','history',p?'最近保存于 '+stamp(p.ts):'还没有正式版本')}</div>
  </section>`;
}
function extraActions(a,i){
  switch(a){
    case 'typeSettings':return Appearance.menu();
    case 'typeSave':return Appearance.save();
    case 'typeLegal':return Appearance.notices();
    case 'back':return appBack();
    case 'settings':case 'inbox':previous=tab;tab=a;return render(true);
    case 'account':return Portrait.editor();
    case 'facePick':return Host.pickPortrait();
    case 'faceDefault':return Portrait.set('');
    case 'saveProfile':return Portrait.save();
    case 'stories':return show('旅行手记',db.trips.filter(t=>!t.trash).map(t=>row('story',t.name,'edit',t.notes||'写下旅途见闻',t.uid)).join('')||'<p>创建旅行计划后，可在这里写手记。</p>',okBtn('new','新建行程'));
    case 'orderReminder':act(()=>{db.active=i;db.day=0;});return Ledger.action('ldOrders');
    case 'story':case 'taskList':return act(()=>{db.active=i;db.day=0;bagTab=a==='story'?'memo':'tasks';tab='bag';},'',true,true);
    case 'bag':case 'expenseQuick':
      if(!trip())return tripForm(true);
      close();tab='bag';bagTab=a==='bag'?'tasks':'money';render(true);return;
    default:return mapActions(a,i);
  }
}
