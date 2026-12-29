'use strict';
const face=()=>'<img class="face" src="sun.svg" alt="">';
const brand=()=>`<div class="brand">${face()}<strong>行笺</strong></div>`;
const bell=()=>btn('inbox','提醒','bell','headAction','','出行提醒');
const toolsButton=()=>btn('tripTools','更多','more','headAction','','更多行程工具');
const mode=(a,v,ic,k='')=>btn(a,'<span>'+h(v)+'</span>',ic,'modeOption priceShortcut',k,v);
function render(reset=false){
  const t=trip();
  if(!t&&['bag','detail','ledger'].includes(tab))tab='plan';
  const chat=tab==='ai',explore=tab==='explore',home=tab==='plan',mine=tab==='mine',orders=tab==='orders';
  const oldPage=document.body.dataset.page;
  if(oldPage==='ai')Voice.cancel();
  if(oldPage==='lens'&&tab!=='lens')Lens.depart();
  if(oldPage==='guide'&&tab!=='guide')Guidance.dispose();
  const before=Motion.snapshot();
  document.body.dataset.page=tab;
  Host.theme(tab);
  $('top').hidden=chat||explore;
  $('top').innerHTML=chat||explore?'':home?`${brand()}<div class="actions">${bell()}${t?btn('new','新建','plus','topCreate'):''}</div>`:
    mine?`<strong>我的</strong><div class="actions">${btn('settings','设置','settings','headAction')}</div>`:
    orders?`<strong>我的订单</strong><div class="actions">${btn('fareMenu','平台订单','external','headAction')}</div>`:
    `${iconBtn('back','back','','返回')}<b>${({lens:'整理相册',trail:'旅行足迹',postAlbum:'城市邮册',postCity:'城市记忆',market:'查价比选',guide:'位置与步行',weekend:tab==='weekend'?Week.heading():'',ledger:'同行与订单',settings:'设置与备份',inbox:'提醒中心',detail:'行程日历',bag:'旅行行囊'})[tab]||''}</b>${tab==='trail'?(db.passport?.length&&!Footprints.placing()?btn('memoOpen','纪念册','book','headAction','','制作旅行纪念册'):'<span></span>'):tab==='postAlbum'?btn('postNew','记录','plus','headAction','','记录到访城市'):tab==='postCity'?btn('postDownload','存为图片','download','headAction','','保存邮票为图片'):tab==='detail'?toolsButton():tab==='market'?iconBtn('mkNotebook','receipt','','我的报价'):tab==='inbox'?iconBtn('ntSettings','settings','','提醒设置'):'<span class="sq" aria-hidden="true"></span>'}`;
  $('nav').hidden=!(explore||home||mine||orders);
  LiquidTabs.update(tab);
  $('main').innerHTML=tab==='lens'?Lens.view():tab==='trail'?Footprints.view():tab==='postCity'?Postbook.cityPage():tab==='postAlbum'?Postbook.album():tab==='market'?Market.view():tab==='guide'?Guidance.view():tab==='weekend'?Week.view():tab==='ledger'?Ledger.view():home?landing():mine?profile():explore?explorer():chat?chatView():orders?Orders.view():tab==='inbox'?Reminders.view():tab==='bag'?bag():tab==='settings'?settings():dashboard();
  if($('days')){
    const a=$('days').querySelector('.on');
    if(a)$('days').scrollLeft=a.offsetLeft-$('days').offsetLeft-38;
  }
  if(explore)paintMap();
  if(chat)chatEnd();
  if(reset)window.scrollTo(0,0);
  Motion.render(before);
  Postbook.paint();
  Footprints.mount();
  if(tab==='lens')Lens.mount();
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
  const others=all.filter(x=>x!==t).sort((a,b)=>b.date.localeCompare(a.date));
  const visit=t&&Postbook.tripLink(t);
  const tools=t?btn('expenseQuick','随手记账','receipt','homeAction')+(visit||btn('bag','行李清单','bag','homeAction')):
      btn('paste','导入攻略','link','homeAction')+btn('createAI','让 AI 规划','spark','homeAction');
  return `<section class="landing folio calm ${t?'hasTrips':''}">
    <section class="boarding"><div class="exposure" aria-hidden="true"></div><div class="headlines">${content}</div></section>
    <div class="homePair">${tools}</div>
    ${next?`<button data-a="inbox" class="todayBar">${icon('bellRing',17)}<span class="expand">${h(next.label)} · ${h(next.date.slice(5))} ${h(next.time)}</span>${icon('chevron',15)}</button>`:''}
    ${others.length?`<div class="between sectHead"><h2>其他行程</h2>${btn('library','全部行程','chevron','plain mini')}</div>
      <div class="menu tripList">${others.slice(0,2).map(x=>`<button data-a="switch" data-i="${x.uid}" class="row">
        <span class="dateStamp"><small>${+x.date.slice(5,7)} 月</small><b>${x.date.slice(8)}</b></span>
        <span class="expand"><b>${h(x.name)}</b><small>${h(x.city)} · ${x.days.length} 天 · ${total(x)} 个地点</small></span>${icon('chevron',16)}</button>`).join('')}</div>`:''}
    <section class="departure">
      <div class="between spread"><h2>出行比价</h2>${btn('mkOpen','算整趟花费'+icon('chevron',15),'','plain mini','bundle')}</div>
      ${Market.categories()}
    </section>
    ${Week.banner()}
  </section>`;
}
function profile(){
  const list=db.trips.filter(t=>!t.trash),notes=list.filter(t=>t.notes).length;
  return `<section class="profile quietMe">
    <section class="membership">
      <button class="account" data-a="account"><span class="profileSun">${Portrait.circle()}</span><span class="expand"><b>${h(db.profile.name)}</b>
        <small>${h(db.profile.region||db.profile.origin||'编辑头像与旅行偏好')}</small></span>${icon('chevron',17)}</button>
    </section>
    ${Postbook.feature()+Footprints.entry()+Lens.entry()}
    <div class="menu kept">
      ${row('library','我的行程','folder','')+row('favs','收藏地点','heart','')+(list.length?row('expenseQuick','旅行账本','receipt',''): '')+
        (notes?row('stories','行程手记','note',notes+' 篇随笔'):'')+row('mkNotebook','手填报价','tag','','saved')}
    </div>
    <details class="quietFold" id="rideOptions"><summary>出行服务<span>12306、滴滴</span>${icon('down',17)}</summary>
    <div class="menu">${row('railApp','铁路 12306','train','去 12306 查车票或购票')+row('rideDidi','滴滴打车','car','在滴滴确认上下车点')+row('mkAccount','途牛查价','shield','连接或管理查询授权')}</div></details>
  </section>`;
}
function settings(){
  return `<section class="single settingsPage">
    <div class="card menu">${row('typeSettings','字体与动效','type',Appearance.label()+' · 底栏玻璃效果')}${row('ntSettings','后台提醒','bell',Reminders.description(Reminders.state()))}
    ${row('trailControl','自动记录足迹','locate',Footprints.state().on?'已开启 · 管理定位':'到访自动盖邮票，排除路过和中转')}
    ${row('mapKey','高德地图','map',Host.hasMap()?'已配置 · 地图、地点、路线与天气':'配置 Web 服务 Key')}
    ${row('mkAccount','途牛查价','layers','手机授权、查询限制与断开连接')+row('key','小米 MiMo','spark',configHint())}</div>
    <div class="card menu">${row('export','导出本机备份','download','行程、账本、对话与城市邮册')+row('restore','从备份导入','folder','选择 JSON 或含照片的 ZIP')+row('trash','回收站','delete',db.trips.filter(t=>t.trash).length+' 个行程')}</div>
    <details class="quietFold"><summary>隐私与联网${icon('down',17)}</summary>
      <p>城市邮册保存在本机，不包含原图路径或精确定位。照片按最长边 1600 像素压缩，去除原始元数据。文字备份不含照片；换机前请导出含照片的 ZIP。卸载会清除本机记录。</p><p>行程、订单、账目和手填报价保存在手机上。导出备份是明文，含个人资料和手填报价，请妥善保管。头像只存于本机，不随备份导出。</p>
      <p>订单和账单默认由本机 ML Kit 识别，原图不进备份。只有在账本中预览并明确同意后，才将所选的一张压缩图片（含未遮挡的信息）发给小米 MiMo；文件导入不读取支付账户。识别组件可能联网发送使用与性能指标。打开第三方平台后，由你核对价格和确认支付。</p>
      <p>语音只在助手前台录制，每次最长 60 秒。录音中左滑取消，不会上传。听写、转文字或松开发送，会把本次音频交给小米 MiMo 转写；只有发送才会继续提问。录音不保存在手机文件或备份中，已发出的请求可能计费。</p>
      <p>发送对话时，问题、最近 6 条对话、旅行偏好和关联行程会发给小米 MiMo。攻略提取使用文字和城市。行程调整按页面所示发送当日资料。请求可能计费。</p>
      <p>本机输入的密钥加密保存。地图与预报直连高德。开启天气提醒后会联网查询临近出发的城市，关闭后清除天气缓存。</p>
      <p>综合查价会按所选品类向途牛（如已连接）、同程、Kiwi.com、Brek、JTR 发送必要的城市、日期、人数、儿童年龄和商品条件；外币参考价使用欧洲央行汇率。网页查价会读取同程公开页，查票种还会向去哪儿发送景区名。核对规格和预订时会打开对应平台的商品页。不会使用浏览器现有登录信息抓取报价。</p>
      <p>途牛查价通过本机浏览器授权，所选出行条件发给途牛。只有选择 MiMo 比较后才发送去标识化报价、日期和人数等。行笺不代下单、退订或支付。</p>
      <p>地区联想在本机完成。点「高德核对」才会将所填地址发给高德核对地区。高德定位仅在你开启时使用。坐标发送给高德进行转换和地址解析，步行引导期间会更新位置。步行引导切到后台停止，不写入备份和对话。</p><p>自动记录需要单独开启。通过系统前台服务在锁屏或切到后台时继续判断，通知栏可以停止。离线识别到访城市，只保存城市和日期，不保存或上传定位轨迹。手动地图标注只保存约 0.1° 的位置。纪念册 PDF 可能包含个人照片和日记，请保存在可信位置。</p>
      <p>「从相册找回足迹」只在你发起时读取已授权的本机原图和照片位置，在手机上整理，不联网识图。邮册保留压缩副本，不会删除相册原图。可以在整理页清除扫描索引、管理系统权限，或在城市记忆中删除副本。系统分享只发送自己预览并选择的明信片。</p>
      ${btn('getKey','高德 Key 申请说明','external','plain mini')}</details>
    <div class="about">${face()} 行笺　6.4.0</div></section>`;
}
function dashboard(){
  const t=trip(),d=day(),q=d.draft,p=current(),out=d.dirty?null:p?.plan;
  const wx=Changes.cached(),sky=wx&&Changes.forecastFor(wx,date(db.day)).row;
  return `<section class="column itinerary">
    <div class="planTitle">
      <div class="overline">${icon('pin',14)} ${h(t.region||t.city)}　·　${t.days.length} 天</div>
      <button class="coverTitle" data-a="rename" aria-label="修改行程：${h(t.name)}">${h(t.name)} ${icon('edit',16)}</button>
      <div class="hint">${pretty(t.date)} 出发</div>
    </div>
    ${dayTabs()}
    <div class="dailyInfo">
      <button data-a="chgWeather">${icon('cloud',18)}${sky?h(sky.dayWeather+' '+sky.dayTemp+'° / '+sky.nightTemp+'°'):'查看天气'}</button>
      ${btn('advOpen','AI 调整行程','spark','plain mini')}
    </div>
    ${Orders.daily(t,date(db.day))}
    <section class="planCard agenda">
    <div class="between"><h2>${out?'当天路线':q.stops.length?'当天地点':'今天想去哪儿？'}</h2>${btn('params','时间与交通','clock','mini plain')}</div>
    ${q.scheduled||q.stops.length||out?`<div class="sub">${h(q.start)} ${h(q.origin||'出发')}　–　${h(q.end)} ${h(q.destination||'结束')}　·　${modeNames[q.mode]}</div>`:''}
    ${out?stats(out)+timeline(q,out)+skipped(q,out)+`<div class="duo">${btn('adjust','调整路线','edit','tint grow')+btn('share','分享行程','share','primary grow')}</div>
    <p class="hint">已保存 v${p.v} · ${stamp(p.ts)}<br>${notice(q,out)}</p>`:editor(q,p)}
    </section>
    ${Postbook.tripLink(t,'inDay')}
    <div class="tripShelf">${btn('ordScan','识别订单','scan')+btn('expenseQuick','记账','receipt')+btn('bag','清单','bag')}</div>
  </section>`;
}
function tripTools(){
  const t=trip(),p=current();
  show('行程工具',`<section id="tripTools"><h3>安排旅程</h3><div class="menu">
    ${row('chgOpen','处理临时变更','clock','晚点、改期或取消后的安排')+row('inbox','出行提醒','bell')+
    row('wkCalendar','添加到日历','date')+row('history','路线历史','history',p?'最近保存于 '+stamp(p.ts):'查看保存过的路线')}</div>
    <h3>出行途中</h3><div class="menu">
    ${row('routing','高德路线规划','route','核对地点，获取分段用时')+row('dayMap','在地图上查看','map')+
    row('ldOpen','同伴与订单','people')+row('ldMoney','同行分账','scale')+row('mkOpen','比较整趟花费','layers','','bundle')+row('wkSites','平台订单','external')}</div>
    <h3>记录与分享</h3><div class="menu">
    ${row('postNew','收集城市邮票','pin','中途去了其他城市？也可以记在这里。')+row('story','写行程手记','note','',t.uid)+row('wkBrief','分享行程草稿','share')+
    row('ai','问 AI','assistant')+row('library','管理行程','folder')}</div></section>`);
}
function extraActions(a,i){
  switch(a){
    case 'tripTools':return tripTools();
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
    case 'story':case 'taskList':bagFrom=tab;return act(()=>{if(db.active!==i)db.day=0;db.active=i;bagTab=a==='story'?'memo':'tasks';tab='bag';},'',true,true);
    case 'bag':case 'expenseQuick':
      if(!trip())return tripForm(true);
      close();if(tab!=='bag')bagFrom=tab;tab='bag';bagTab=a==='bag'?'tasks':'money';render(true);return;
    default:return mapActions(a,i);
  }
}
