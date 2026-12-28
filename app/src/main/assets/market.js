'use strict';
// One foreground quote session. It never enters journeys.json, order OCR, the
// assistant's chat history or an export. No entry in this file creates an order.
const Market=(()=>{
  const {day:shift,price,kinds,shanghai}=Quotes;
  const art={rail:'train',flight:'plane',hotel:'bed',ticket:'ticket',bundle:'layers',room:'bed'};
  const names={rail:'火车票',flight:'机票',hotel:'酒店',ticket:'门票',bundle:'组合'};
  const types=Object.keys(names);
  const service={rail:'train',flight:'flight',hotel:'hotel',ticket:'ticket',bundle:'package-booking',room:'hotel'};
  const overall=()=>Host.marketState?.()||'off';
  const curr=()=>tab==='market'&&form?form.kind:'bundle';
  const state=(k=curr())=>Host.marketStateOf?.(service[k])||overall();
  const connected=()=>['key','on','renew'].includes(state());
  const combo=q=>q.kind==='bundle',stay=q=>['hotel','room'].includes(q.kind);
  const travel=q=>['rail','flight','seat','cabin'].includes(q.kind)||combo(q)&&q.route!=='stay';
  const period=q=>combo(q)||stay(q);
  const quoted=o=>o.original||price(o.unit);
  const total=o=>(o.indicative?'约 ':'')+price(o.total);
  const totalPeople=q=>q.adults+(q.ages?.length||0);
  const number=(id,title,n,min,max)=>field(id,title,n,'number',`inputmode="numeric" min="${min}" max="${max}" step="1"`);
  const toggle=(a,v,label,pressed)=>`<button type="button" data-a="${a}" data-i="${v}" aria-pressed="${pressed}">${label}</button>`;
  const chips=(a,list,value)=>`<div class="segments" data-segment="${a==='mkRoute'?'交通组合':a==='mkSort'?'报价排序':'筛选'}">${list.map(([k,v])=>toggle(a,k,v,k===value)).join('')}</div>`;
  const picture=(k)=>`<span class="print print-${k}" aria-hidden="true"></span>`;
  const categories=()=>`<div class="modeRow" role="group" aria-label="单项查价">${types.slice(0,4).map(k=>mode('mkOpen',kinds[k],art[k],k)).join('')}</div>`;
  const destinations=q=>combo(q)&&q.pair?[q.to,q.other].join(' / '):q.to;
  const summary=q=>[travel(q)?[q.from,destinations(q)].join(' → '):q.kind==='ticket'?q.scenic:destinations(q),
    q.start+(period(q)&&q.start!==q.end?' 至 '+q.end:''),q.kind==='ticket'?q.adults+' 人 · 门票':totalPeople(q)+' 人',
    (stay(q)||combo(q)&&q.hotel&&q.start<q.end)?q.rooms+' 间':'',
    q.outNo?'去程 '+q.outNo:'',q.backNo?'返程 '+q.backNo:'',q.roomPin?.type].filter(Boolean).join(' · ');
  let form=null,backTo='plan',run=0,stage='form',results=null,prior=null,echo='',active='',selected=[],order='price',showN=12,filterText='',facet='all';
  // One-shot local expiry, not a background refresh or paid polling. WebView
  // may pause JS timers while the price provider / booking app is in front.
  let expiryTimer=0,wakeAt=0;
  function scheduleExpiry(){
    clearTimeout(expiryTimer);wakeAt=0;
    if(tab!=='market'||stage!=='list'||!results)return;
    const now=Date.now();
    const next=Math.min(...results.rows.map(Quotes.until).filter(x=>x>now));
    if(Number.isFinite(next)){
      wakeAt=next;
      expiryTimer=setTimeout(checkExpiry,Math.max(20,next-now+4));
    }
  }
  function checkExpiry(){
    if(tab!=='market'||stage!=='list'||!results||!wakeAt||document.hidden)return;
    if(Date.now()<wakeAt)return scheduleExpiry();
    const ids=document.querySelector('#sheet [data-quote-view]')?.dataset.quoteView.split(',')||[];
    if(ids.some(id=>Quotes.expired(get(id)))){
      close();toast('报价已到期，请刷新后再核对。');
    }
    selected=selected.filter(id=>!Quotes.expired(get(id)));
    if(results.advice&&!live(get(results.advice.pick)))results.advice=null;
    render();
  }
  document.addEventListener('visibilitychange',checkExpiry);
  window.addEventListener('pageshow',checkExpiry);
  function blank(kind,source){
    const t=source===undefined?trip():source;
    const today=shanghai().slice(0,10),start=t?.date>=today?t.date:shift(today,1);
    const days=Math.max(0,(t?.days?.length??2)-1),adults=t?.members?.length||1;
    const end=shift(start,stay({kind})?Math.max(1,days):days);
    return {kind,from:db.profile.origin||'',to:t?.city||'',start,end,adults,ages:[],agesText:'',rooms:1,rt:true,route:'both',hotel:true,
      scenic:'',keyword:'',number:'',visit:1,visitDate:start,budgetLimit:t?.budget?String(t.budget/100):'',preference:'均衡',useAI:false,
      cityEnglish:'',cabin:'',trip:t?.uid||'',pair:false,other:'',otherScenic:'',otherKeyword:'',fast:false,economy:false,breakfast:false};
  }
  function open(kind='bundle',data){
    if(!types.includes(kind))kind='bundle';
    if(tab!=='market')backTo=tab;
    form=data||blank(kind);prior=results=null;run++;echo='';stage='form';active='';selected=[];
    close();tab='market';render(true);
  }
  function weekend(i,pair=false){
    const w=db.outing,o=w?.options?.[Number(i)];
    requireThat(w&&o,'请先选择一个目的地。');
    const a=[w.from,...w.members.map(m=>m.from).filter(Boolean)].sort().pop();
    const b=[w.to,...w.members.map(m=>m.to).filter(Boolean)].sort()[0];
    requireThat(a<=b,'还没有共同出游时间，请先协调日期。');
    const limits=w.members.map(m=>m.budget).filter(v=>v>0);
    const group=limits.length?Math.min(...limits)*w.members.length:0;
    const other=pair?w.options.find(item=>item.city!==o.city):null;
    requireThat(!pair||other,'请先加入另一个目的城市。');
    open('bundle',{...blank('bundle',null),start:a,end:b,visitDate:a,adults:w.members.length||1,from:w.origin||'',to:o.city,
      budgetLimit:group?String(group/100):'',fromWeekend:!!group,pair,other:other?.city||''});
  }
  function point(s){
    const q=blank('ticket',null);
    q.to=s.city||'';q.scenic=s.name||'';open('ticket',q);
  }
  function grab(){
    if(!$('mkStart'))return;
    const q=form;
    for(const [id,key] of Object.entries({mkCnyCabin:'cabin',mkCityEn:'cityEnglish',mkRoomTerm:'roomTerm',mkOutNo:'outNo',mkBackNo:'backNo',mkFrom:'from',mkTo:'to',mkOther:'other',mkNumber:'number',mkOtherSpot:'otherScenic',mkOtherKey:'otherKeyword',mkStart:'start',mkEnd:'end',mkKey:'keyword',mkSpot:'scenic',mkPref:'preference',mkLimit:'budgetLimit',mkAges:'agesText',mkVisit:'visitDate'}))
      if($(id))q[key]=Regions.cityValue(id);
    for(const [id,key] of [['mkAdults','adults'],['mkRooms','rooms']])if($(id))q[key]=num(id);
    for(const [id,key] of [['mkRt','rt'],['mkStay','hotel'],['mkAi','useAI'],['mkFast','fast'],['mkEcon','economy'],['mkMeal','breakfast'],['mkFixedHotel','fixedHotel']])
      if($(id))q[key]=$(id).checked;
    if($('mkWholesale'))q.preferPublic=!$('mkWholesale').checked;
  }
  function snapshot(source){
    grab();
    const q={...form,source,useAI:source!=='typed'&&Boolean($('mkAi')?.checked)};
    form.useAI=false;
    q.ages=period(q)&&q.agesText?q.agesText.split(/[，,、\s]+/).map(v=>/^\d{1,2}$/.test(v)?Number(v):-1):[];
    if(!period(q))q.end=q.start;
    if(!(combo(q)||q.kind==='ticket'))q.scenic='';
    if(!(combo(q)||stay(q)))q.keyword='';
    if(combo(q)&&q.end===q.start)q.hotel=false;
    if(!combo(q)||!q.hotel||q.roomRef){q.roomTerm='';q.fixedHotel=false;}
    if(q.kind==='flight')q.economy=q.cabin==='M';
    q.outNo=(q.outNo||'').trim().toUpperCase();
    q.backNo=q.rt?(q.backNo||'').trim().toUpperCase():'';
    if(combo(q)&&(q.outNo||q.backNo))requireThat(!q.pair&&['rail','flight'].includes(q.route),'指定班次时请选择单一目的城市和交通方式。');
    if(!travel(q))q.from='';
    if(combo(q)&&!q.hotel){q.rooms=1;q.keyword=q.otherKeyword='';}
    q.number=['rail','flight'].includes(q.kind)?(q.number||'').trim().toUpperCase():'';
    if(q.kind==='rail'&&q.fast&&q.number)requireThat(/^[GCD][0-9]+$/.test(q.number),'已限定高铁、城际和动车，请填写 G、C 或 D 字头车次。');
    if(q.number)requireThat(/^[A-Z0-9]{1,12}$/.test(q.number),'车次或航班号只能用字母和数字。');
    if(q.kind==='ticket'&&source!=='tn')requireThat(q.to,'请填写景区所在城市。');
    if(combo(q)&&q.scenic)q.visit=1+(Date.parse(q.visitDate)-Date.parse(q.start))/86400000;
    if(combo(q)&&['offline','mix','dynamic'].includes(source)){const reason=Mix.validate(q);requireThat(!reason,reason);}
    if(q.budgetLimit){
      q.budget=Quotes.cents(q.budgetLimit);requireThat(q.budget!=null,'总预算请填正数，最多两位小数。');
    }
    for(const variant of Quotes.cases(q)){
      if(source!=='typed'&&source!=='offline'){
        Regions.checkTown(variant.from);Regions.checkTown(variant.to);
      }
      const error=Quotes.validate(variant.kind==="ticket"&&['live','independent','web'].includes(source)&&!variant.scenic?{...variant,scenic:variant.to}:variant);requireThat(!error,(q.pair?variant.to+'：':'')+error);
    }
    return q;
  }
  function gates(q){
    const n=(db.rateBook||[]).filter(x=>x.kind===q.kind).length;
    return `<div class="rateGates">${btn('mkRate','录入价格','edit','tint mini')+btn('mkRateHistory','我的报价 · '+n,'book','light mini')}</div>`;
  }
  function formView(){
    const q=form,moving=travel(q),packageMode=combo(q),dates=period(q);
    const length=q.end>q.start,hotel=stay(q)||packageMode&&length&&q.hotel;
    const options=[['both','比价'],['rail','火车'],['flight','飞机'],['airRail','飞去车回'],['stay','住游']];
    const cityFields=`<div class="journeyCities">
        ${moving?input('mkFrom','从哪里出发',q.from,30)+iconBtn('mkSwap','swap','','交换出发和到达城市'):''}
        ${input('mkTo',moving?'到哪里':q.kind==='ticket'?'景区所在城市':'目的城市',q.to,30)}</div>`;
    const trip=packageMode?chips('mkRoute',options,q.route):'';
    const queries=(packageMode&&q.route==='both'?2:1)*(packageMode&&q.pair?2:1);
    const fixed=packageMode&&(q.route==='rail'||q.route==='flight')&&!q.pair;
    const label=q.route==='rail'?'车次':'航班';
    const pairFields=packageMode&&!q.roomRef?`<div class="mkPair">
      ${q.pair?`<div class="between"><b>两地同条件比价</b>${btn('mkPair','移除','x','plain mini')}</div>
        ${input('mkOther','第二座目的城市',q.other,30)}
        <small>使用相同的出行日期、人数和交通方式，不是途经站。</small>`
        :btn('mkPair','再选一座城市对比','plus','plain mini')}</div>`:'';
    const header=packageMode?'比较整趟花费':q.kind==='ticket'?'查当日票种':q.kind==='hotel'?'按日查房型':q.kind==='rail'?'查车次与席别':'查国内航班';
    const passengers=number('mkAdults',dates?'成人数':'成人票数',q.adults,1,9);
    const hotelKey=hotel&&!q.roomRef?input('mkKey',packageMode?'酒店全名或附近地标（可选）':'酒店名称或商圈',q.keyword,60):'';
    const departing=field('mkStart',stay(q)?'入住日期':q.kind==='ticket'?'入园日期':'出发日期',q.start,'date','min="'+shanghai().slice(0,10)+'"');
    return `<div class="mkKinds" data-segment="查价品类">${types.map(k=>toggle('mkKind',k,names[k],q.kind===k)).join('')}</div>
      <div class="marketIntro"><h1>${icon(art[q.kind],22)}${header}</h1><button type="button" class="linkState" data-a="mkAccount">${icon(connected()?'shield':'power',16)}${state()==='renew'?'途牛 · 待验权':connected()?'途牛已连接':state()==='busy'?'连接中':'连接途牛'}</button></div>
      <section class="mkForm panel">${trip}${cityFields}${pairFields}
        ${q.kind==='ticket'?input('mkSpot','景区名称（留空可浏览）',q.scenic,64):''}
        ${packageMode?'':hotelKey}
        <div class="pair mkDates">${departing}
        ${dates?field('mkEnd',packageMode?'结束日期':'离店日期',q.end,'date','min="'+h(q.start)+'"'):passengers}</div>
        ${dates?`<div class="pair">${passengers}${hotel?number('mkRooms','房间数',q.rooms,1,9):''}</div>`:''}
        ${dates?input('mkAges','随行儿童年龄（可选，周岁用逗号隔开）',q.agesText,25):''}
        ${['rail','flight'].includes(q.kind)?input('mkNumber',q.kind==='rail'?'指定车次（可选）':'指定航班号（可选）',q.number||'',12):''}
        ${packageMode?`<div class="mkSwitches">${q.route==='airRail'?'<small>飞机去，火车回</small>':moving?checkbox('mkRt','包含返程',q.rt):''}${length?checkbox('mkStay','包含酒店',q.hotel):''}</div>`:''}
        ${q.roomRef?`<div class="roomPin"><div class="between"><b>限定途牛房型</b>${btn('mkUnpin','解除限定','x','light mini')}</div>
          <strong>${h(q.roomPin.name)}</strong><div>${h(q.roomPin.type)} · ${h(q.roomPin.plan)}</div>
          <small>保留原入住日期和人数，按组合渠道重新核价。仅此房型，不自动替换。</small></div>`:''}
        ${packageMode?hotelKey:''}
        ${hotel&&packageMode&&!q.roomRef?checkbox('mkFixedHotel','只查指定酒店，不换店',q.fixedHotel)+input('mkRoomTerm','房型关键词（可选）',q.roomTerm||'',50):''}
        ${hotel&&packageMode&&q.pair?input('mkOtherKey','另一城市的酒店全名或地标',q.otherKeyword,60):''}
        ${packageMode?`<div class="mkVisit">${input('mkSpot',q.route==='stay'||!hotel?'景区全名':'景区全名（可选）',q.scenic,64)}
        ${q.pair?input('mkOtherSpot','第二座城市的景区全名',q.otherScenic,64):''}
        ${field('mkVisit','入园日期',q.visitDate,'date','min="'+h(q.start)+'" max="'+h(q.end)+'"')}</div>
        <details class="mkTuning" ${q.outNo||q.backNo?'open':''}><summary>筛选条件${fixed?' · 可指定'+label:''}</summary>
        ${fixed?`<div class="${q.rt?'pair':''}">${input('mkOutNo','去程'+label+'号（可选）',q.outNo||'',8)}
        ${q.rt?input('mkBackNo','返程'+label+'号（可选）',q.backNo||'',8):''}</div>`:''}
        ${hotel&&!q.roomRef?checkbox('mkMeal','仅含早餐的住宿',q.breakfast):''}
        ${['rail','both','airRail'].includes(q.route)?checkbox('mkFast','只查高铁、城际和动车',q.fast):''}
        ${['flight','both','airRail'].includes(q.route)?checkbox('mkEcon','航班限经济舱',q.economy):''}
        <p class="hint">住游组合不含交通。当天往返不含住宿。未提供景区名时不查门票。</p></details>`:''}
        ${q.kind==='rail'?checkbox('mkFast','仅高铁、城际和动车',q.fast):''}
        ${q.kind==='flight'?select('mkCnyCabin','舱等',[['','不限（免登录查经济舱）'],['M','经济舱'],['W','超级经济舱'],['C','商务舱'],['F','头等舱']],q.cabin||''):''}
        ${q.kind==='rail'?row('railApp','铁路 12306 购票','train','在手机 12306 核对余票与车次'):''}
      ${q.kind==='ticket'?'<details class="mkTuning"><summary>城市英文名或拼音（选填）</summary>'+input('mkCityEn','英文城市名',q.cityEnglish||'',50)+'</details><p class="hint">只计入所选日期可订的具体票种。</p>'+btn('mkKind','含住宿一起比','layers','tint mini','bundle'):''}
        ${q.kind==='hotel'?'<p class="hint">输入酒店全名可直接核对房型；有同名门店时，先按地址选择。</p>':''}
      </section>
      ${`<details class="panel mkAi" ${q.budgetLimit||q.useAI||q.fromWeekend?'open':''}>
        <summary>${icon('scale',17)}<span>预算与 AI 比较</span>${icon('down',17)}</summary>
        <div class="pair">${field('mkLimit','总预算（元，可选）',q.budgetLimit,'text','inputmode="decimal" maxlength="12"')}
        ${select('mkPref','比较偏好',['均衡','省钱','省时','舒适'].map(x=>[x,x]),q.preference)}</div>
        ${q.fromWeekend?'<small>初始总预算采用同行人中最低的已填上限 × 同行人数，可直接修改。</small>':''}
        ${hotel&&!q.roomRef?checkbox('mkWholesale','用 Brek 批发价比较（平台可能需登录）',q.preferPublic===false)+'<small>默认按含税公开价比较，缺少公开价的房型只展示、不计入预算。</small>':''}
        ${Host.configured()?checkbox('mkAi','查价后自动让 MiMo 比较',q.useAI)+
          '<small>本次仅发送日期、人数、偏好、预算、报价、用时和席别等条件，不发送身份信息、定位或对话。可能产生模型费用。</small>':
          row('key','设置小米 MiMo','spark','不设置也能在本机计算预算和排序')}</details>`}
      <div id="mkIssue" role="alert" class="mkProblem" ${echo?'':'hidden'}>${icon('alert',17)}<span>${h(echo)}</span></div>
      <section class="marketSubmit">
        ${!packageMode?`<div class="directQuote">
          ${btn('mkLive',LiveSearch.caption[q.kind],'search','primary full')}
          <small>${h(LiveSearch.more(q,connected()))}</small>
        </div>`:!q.roomRef?`<div class="directQuote">
          ${btn('mkDynamic','分项查价并组合','layers','primary full')}
          <small>用已连接的途牛和免登录渠道分开查价。酒店、景区请填全名。只计相同日期、人数和规格的报价。</small>
          <details class="sources"><summary>查价渠道与计价说明</summary><p>手机将查询条件发给同程、Kiwi.com、Brek、JTR 及已连接的途牛。美元房价按欧洲央行参考汇率估算。分项组合不自动合并为平台订单。</p></details>
        </div>`:''}
        <details class="otherChannels panel" ${q.roomRef?'open':''}>
          <summary>${q.roomRef?'限定房型':'指定平台查价'}${packageMode&&queries>1?' · 途牛 '+queries+' 次':''} ${icon('down',16)}</summary>
          <div class="channelGrid">
          ${btn('mkQuery',connected()?(packageMode&&queries>1?'途牛 · '+queries+' 组':'途牛查价'):'途牛授权查价','shield',q.roomRef?'primary full':'light full')}
          ${!packageMode?btn('mkWeb',q.kind==='ticket'?'网页查票种':'同程查价','globe','light full')+ (connected()?btn('mkJoint','对照途牛与网页报价','scale','tint full'):'')
            :q.roomRef?'':btn('mkMix','网页组合','globe','light full')}</div>
          <small>${packageMode?'途牛核价需请求 '+queries+' 次。'+(q.roomRef?'':'网页组合用同程查交通和酒店，用去哪儿查景区，支持单目的地和成人票。'):
           q.kind==='ticket'?'途牛仅提供起价参考，不计入预算。网页查票种会按城市查同程，按景区名查去哪儿。':
           '同程按城市、日期查询公开页，关键词留在本机。'+(q.kind==='hotel'?'最多查 3 页。':'')} 只查价，不会下单。</small>
        </details>
        ${!packageMode?gates(q):q.roomRef?'':`<div class="rateGates">${(db.rateBook||[]).length?btn('mkAssemble','用手填价格组合','layers','light mini'):btn('mkNotebook','添加手填报价','plus','light mini')}</div>`}
      </section>
      <div class="card menu">${row('fareMenu','核对已有订单','scan')}</div>`;
  }
  function update(e){
    if(tab!=='market'||stage!=='form'||!['mkStart','mkEnd','mkStay','mkRt'].includes(e.target?.id))return;
    const old=form.start;grab();
    if(form.start&&e.target.id==='mkStart'&&(!form.end||form.end<form.start||stay(form)&&form.end===form.start)){
      form.end=shift(form.start,1);
    }
    if(form.visitDate===old||form.visitDate<form.start||form.visitDate>form.end)form.visitDate=form.start;
    if(period(form)){
      const target=e.target.id;render();$(target)?.focus({preventScroll:true});
    }
  }
  let authKind='bundle';
  function account(k=curr()){
    grab();authKind=types.includes(k)?k:'bundle';
    const status=state(authKind),any=overall(),active=['key','on','renew'].includes(status),working=status==='busy';
    const copy=working?'正在处理授权':status==='key'?'本机已保存途牛 Key':'途牛 · 手机授权';
    const list=types.map(key=>[key,state(key)]);
    const authorized=list.filter(([,value])=>value==='on').map(([key])=>names[key]);
    show(copy,`<section id="mkAccountBox"><p>行笺只查询报价。由你到途牛或铁路 12306 核对并完成预订与支付。</p>
      ${working?'<p role="status">正在连接途牛。手机浏览器授权后，请回到行笺等待各项权限核对完成。</p>':status==='key'?
        '<p class="hint">使用自己的 API Key 访问途牛，首次查询时验证权限。凭据由手机密钥库保护，不写入备份。</p>':
        `<div class="grantHero">${icon('lock',22)}<div><b>一次授权，多类查价</b>
        <p>在手机浏览器确认一次。返回后自动逐项核对权限，不重复弹出登录，不查库存或下单。重新连接全部会替换本机的旧授权。</p></div></div>
        <div class="mkVerify"><b>已连接 ${authorized.length} / 5</b><span>以途牛实际授予范围为准</span></div>
        <div class="mkAuthKinds" role="group" aria-label="途牛查询授权">
        ${list.map(([key,value])=>toggle('mkAuthKind',key,names[key]+({on:' · 已连',expired:' · 到期',renew:' · 待验权',denied:' · 受限'}[value]||''),key===authKind)).join('')}</div>
        <p>${status==='expired'?'此项授权已到期。':status==='denied'?'平台未授予此项权限，请单独连接。':status==='renew'?'下次查询会向途牛核对此项权限，不会自动下单。':active?'已在手机授权，可返回查价。':'若平台不支持合并授权，可单独连接所选品类。如要求付费，请直接返回。'}</p>
        <small>凭据由手机密钥库保护，不写入行程备份。不读取旅客信息和已有订单。${authorized.length?'已连接：'+authorized.join('、')+'。':''}</small>`}
      <p class="hint">平台公布的上限为每分钟 5 次、每天 50 次。请以账号实际额度与条款为准。</p>
      <div class="menu">${!working&&list.some(([,value])=>value==='renew')?row('mkAuth','继续核对授权','refresh','不打开浏览器，使用手机上已有的长期授权','resume'):''}
      ${!working&&status!=='key'&&!['on','renew'].includes(state('bundle'))?row('mkAuth','只连接组合报价','layers','单一授权可同时查机票、火车、酒店和门票。需选至少两类，支持续期。','combo'):''}
      ${row('mkSite','查看途牛查询限制','external','','tnHelp')}
      ${row('mkSite','途牛开放平台控制台','external','管理授权和 API Key','tnKeys')}
      ${any==='off'?row('mkAuth','改用自己的途牛 Key','lock','仅在本机输入，不在聊天中发送','key'):''}
      ${status!=='key'&&!working?row('mkAuth','单独授权 · '+kinds[authKind],'lock',authKind==='bundle'?'可续期，查价需同时选两类及以上':'仅连接这一品类，不申请长期权限','login'):''}
      ${active&&status!=='key'?row('mkAuth','重新连接全部品类','refresh','用同一途牛账号申请长期查价','all'):''}
      ${!working&&any!=='off'?row('mkForget','断开全部途牛连接','delete','清除本机授权与临时报价'):''}</div></section>`,
      working?btn('mkAuth','取消连接','','light','cancel')+okBtn('close','返回'):
      active?okBtn('close','完成'):okBtn('mkAuth','手机授权全部品类','all'));
  }
  function changed(message){
    if($('mkAccountBox'))close();
    if(!connected()&&state()!=='busy'&&results&&!['web','typed','mix','offline','live','independent','dynamic'].includes(results.q.source)){run++;results=prior=null;stage='form';selected=[];}
    if(tab==='market'){grab();render();}
    if(tab==='settings')render();
    if(message)toast(message);
  }
  function displayIssue(msg){
    echo=msg;
    const el=$('mkIssue');
    if(el){el.hidden=false;el.querySelector('span').textContent=msg;el.scrollIntoView({block:'center'});}else toast(msg);
  }
  function sendFields(q){
    const {kind,from,to,start,end,adults,rooms,ages,rt,route,hotel,scenic,keyword,visit,fast,economy,breakfast,hotelId,code,stationFrom,stationTo,outNo,backNo,roomRef,roomTerm,fixedHotel}=q;
    return {kind,from,to,start,end,adults,rooms,ages,rt,route,hotel,scenic,keyword,visit,fast,economy,breakfast,hotelId,code,stationFrom,stationTo,outNo,backNo,roomRef,roomTerm,fixedHotel};
  }
  function resetBudget(){
    if(pending?.type==='market')Host.stopAI();
    Host.budgetConsent?.(0);
  }
  function editForm(){
    run++;resetBudget();results=prior=null;stage='form';selected=[];echo='';render(true);
  }
  async function search(q,page=1,source=q?.source||'tn',only=null,choice=null){
    if(stage==='loading')return;
    if(!$('overlay').hidden)close();
    if((source==='tn'||source==='joint')&&only!=='web'&&!connected())return account();
    if(!q){try{q=snapshot(source);}catch(e){return displayIssue(e.message);}}
    if(pending?.type==='market')return toast('请先等待分析结束或停止分析。');
    if(pending&&q.useAI){return displayIssue('上一次 MiMo 请求还未结束，请稍后查询。');}
    if(['seat','cabin','room'].includes(q.kind)&&!prior)prior=results;
    const ticket=++run;
    const direct=['live','independent'].includes(source);
    let directory=[],chosen=null,hotelNext=false;
    const cases=direct?[]:Quotes.cases(q).flatMap(item=>{
      const providers=only?[only]:source==='joint'?['tn','web']:[source];
      if(page===1&&item.kind==='ticket'&&item.scenic&&providers.includes('web'))providers.push('qunar');
      return providers.map(provider=>({...item,provider}));
    });
    const append=page>1?results:null;
    const rows=append?append.rows.slice():[],errors=[],notes=[],next={...append?.next};let more=false;
    if(only)delete next[only];
    if(!append){filterText='';facet='all';order='price';selected=[];showN=12;}
    active='';stage='loading';echo='';
    const auto=Boolean(q.useAI&&Host.configured()&&page===1);
    Host.budgetConsent?.(auto?ticket:0);
    const include=r=>{
      if(q.number&&r.code!==q.number)return;
      if(r.kind==='rail'&&q.fast&&!/^[GCD]\d+$/.test(r.code))return;
      if(r.kind==='flight'&&q.economy&&!/(?:经济|^economy\b)/i.test(r.fareClass))return;
      if(rows.length<1200&&!rows.some(b=>b.source===r.source&&b.vendor===r.vendor&&b.level===r.level&&b.recordId===r.recordId&&b.identity===r.identity&&b.title===r.title&&b.sub===r.sub&&b.time===r.time&&b.unit===r.unit&&b.info===r.info&&b.hotelId===r.hotelId&&b.roomRef===r.roomRef&&b.total===r.total)){
        r.id='Q'+(rows.length+1);rows.push(r);
      }
    };
    if(page===1&&!combo(q)&&['web','typed','tn','joint'].includes(source))for(const x of db.rateBook||[]){
      if(Rates.match(x,q))include(Rates.asRow(x));
    }
    const previous=results;
    results={q,rows,errors,page,more};render(true);
    if(direct){
      const same=()=>ticket===run&&tab==='market'&&stage==='loading';
      const notify=s=>{if(same()&&$('mkBusy'))$('mkBusy').textContent=s;};
      try{
        const fresh=await LiveSearch.run(q,{valid:same,notify,choice,connected:connected(),send:request,
          tuniu:arg=>request({op:'quote',...sendFields(arg),page:1})});
        if(!same()||!fresh)return;
        for(const r of fresh.rows)include(r);
        notes.push(...fresh.notes);errors.push(...fresh.errors);
        directory=fresh.options;chosen=fresh.selected;hotelNext=!!fresh.more;
      }catch(e){if(!same())return;errors.push(e.message);}
      if(choice&&previous?.q===q){
        const other=directory.length?(previous.directory||[]).filter(old=>!directory.some(x=>x.provider===old.provider)):previous.directory||[];
        if(!directory.length)hotelNext=previous.hotelNext;
        directory=[...other,...directory];chosen=chosen||choice;
      }
    }
    if(combo(q)&&['mix','offline','dynamic'].includes(source)){
      const same=()=>ticket===run&&tab==='market'&&stage==='loading';
      try{
        const local=await Mix.lookup(q,db.rateBook||[],same,s=>{if($('mkBusy'))$('mkBusy').textContent=s;},Bookings.web,
          (arg,notify)=>LiveSearch.run({...arg,source:'live'},{
            valid:same,notify,send:request,connected:['on','key','renew'].includes(state(arg.kind)),
            tuniu:q=>request({op:'quote',...sendFields(q),page:1})}));
        if(!same()||!local)return;
        for(const row of local.rows)include(row);
        errors.push(...local.errors);notes.push(...local.notes);
      }catch(e){if(!same())return;errors.push(e.message);}
      cases.length=0;
    }
    for(let i=0;i<cases.length;i++){
      if(ticket!==run||tab!=='market')return;
      const arg=cases[i],desc=combo(arg)?arg.variant+({rail:'火车组合',flight:'飞机组合',airRail:'空铁联程',stay:'住游组合'})[arg.route]:kinds[q.kind];
      const provider=arg.provider;
      if(provider==='typed')continue;
      const local=provider==='web'||provider==='qunar',label=provider==='qunar'?'去哪儿':local?'同程':'途牛';
      if($('mkBusy'))$('mkBusy').textContent='正在查询'+label+desc+'（'+(i+1)+'/'+cases.length+'）';
      try{
        let data=local?await Bookings.web(arg,page,provider):await request({op:'quote',...sendFields(arg),page});
        for(let count=0;local&&q.kind==='hotel'&&arg.keyword&&!data.rows.length&&data.more&&count<2;count++){
          if(ticket!==run||tab!=='market')return;
          if($('mkBusy'))$('mkBusy').textContent='正在核对同程酒店第 '+(page+1)+' 页…';
          data=await Bookings.web(arg,++page,provider);
        }
        if(ticket!==run||tab!=='market')return;
        const fresh=local?Bookings.normalize(arg,data):Quotes.parse(arg,data).map(r=>({...r,source:'tn',vendor:'途牛'}));
        if(!fresh.length&&!data.more)errors.push(label+desc+'没有可核对的价格，请更换日期或查询条件。');
        for(const a of fresh)include(a);
        if(data.truncated)notes.push('班次较多，按单价显示前 '+data.rows.length+' 条。填写具体车次或航班号可缩小范围。');
        if(q.number&&provider==='tn'&&!fresh.some(x=>x.code===q.number))errors.push('当前途牛页未见此班次，可查同程并输入班次号。');
        if(provider!=='qunar'&&data.more&&page<50)next[provider]=page+1;
      }catch(e){
        if(ticket!==run||tab!=='market')return;
        errors.push(label+desc+'：'+e.message);
        if(source!=='joint'&&/授权|限额|连接途牛|登录/.test(e.message))break;
      }
    }
    if(ticket!==run||tab!=='market')return;
    if(source==='typed'&&!rows.length)errors.push('本机没有与这些条件一致的手动记录。');
    more=rows.length<1200&&Object.keys(next).length>0;
    if(rows.length===1200)notes.push('本次报价已达 1200 条，请缩小范围后再查。');
    results={q,rows,errors,notes,page,more,next,directory,chosen,hotelNext};stage='list';render(true);
    if(auto&&Quotes.brief(q,rows).choices.length)analyze(ticket);
    else Host.budgetConsent?.(0);
  }
  const get=id=>results?.rows.find(r=>r.id===id);
  const live=r=>r?.total!=null&&!Quotes.expired(r);
  const budget=(o,q)=>{
    if(!live(o))return '';
    const diff=q.budget?o.total-q.budget:null;
    const extra=diff==null?'':diff>0?'超预算 '+price(diff):diff<0?'预算还剩 '+price(-diff):'符合预算上限';
    return `<div class="mkCost"><span>${o.kind==='bundle'?'组合小计':stay(q)?'住宿小计':q.adults+' 位成人'} <b>${total(o)}</b></span>${extra?'<span class="'+(diff>0?'over':'under')+'">'+extra+'</span>':''}</div>`;
  };
  const details=r=>r.parts?.length?`<div class="mkParts">${r.parts.map(p=>`<div>${icon(art[p.kind],19)}<span class="expand">${h(p.title)}<small>${h(p.detail)}</small></span><strong>${p.amount==null?h(p.display||'未拆分'):price(p.amount)}</strong></div>`).join('')}</div>`:'';
  const when=o=>o.time&&o.kind!=='bundle'?`<div class="mkRailTime"><b>${h(o.time)}</b><span>${icon('arrow',22)} ${o.minutes?h(o.minutes+' 分钟'):''}</span><b>${h(o.until||'待核对')}</b></div>`:'';
  const clock=o=>new Date(o.at).toLocaleTimeString('zh-CN',{hour12:false});
  function ratePair(o,full=false){
    if(!o.rates)return '';
    const cell=(name,value,used)=>`<div><dt>${name}${used&&o.total!=null?'<span>计入预算</span>':''}</dt><dd>${h(value||'未提供')}</dd></div>`;
    const brief=[o.room.beds,o.room.meal,o.policy].filter(Boolean).join(' · ');
    return `<dl class="mkBands">${cell('公开价',o.rates.public,!o.wholesale)}${cell('批发价',o.rates.wholesale,o.wholesale)}</dl>
      <div class="mkBandNote"><b>${h(o.tag.replace(/^(?:公开价|批发价) · /,''))}</b>${full||!brief?'':' · '+h(brief)}</div>
      <small>${h(full?o.rateNote:'批发价可能需登录。')}${o.extras?' '+h(o.extras):''}</small>
      ${full&&o.fxNote?`<small>${h(o.fxNote)}</small>`:''}`;
  }
  function tile(o,compared=false){
    const q=results.q,sel=selected.includes(o.id),old=Quotes.expired(o);
    return `<article class="mkQuote panel ${compared?'isCompare':''}">
      <div class="mkHead"><div class="expand"><h3>${h(o.title)}</h3><small>${h(o.sub)}</small></div>
      ${o.rates?'':`<div class="mkMoney"><strong>${o.partial?'待核价':quoted(o)}${o.floor?'起':''}</strong><small>${h(o.tag)}</small></div>`}</div>
      ${when(o)}${o.rates?ratePair(o):o.info?`<p class="mkFine">${h(o.info)}</p>`:''}${details(o)}
      ${old?'<p class="mkProblem">报价已过期或班次已出发，请重新查询。</p>':o.reason?`<p class="mkFine">${h(o.reason)}</p>`:budget(o,q)}
      <div class="mkActions">${!compared&&!old?toggle('mkPick',o.id,icon(sel?'check':'plus',16)+(sel?'已选':'对比'),sel):''}
      ${!old&&o.source==='tn'&&((q.kind==='rail'&&o.stationFrom&&o.stationTo)||q.kind==='flight')?
        btn('mkClass',q.kind==='rail'?'核对席别':'查舱位与退改','','light mini',o.id):''}
      ${!old&&o.roomRef&&!o.total&&q.rooms===1&&q.end>shift(q.start,1)&&q.end<=shift(q.start,5)?
        btn('mkNights','逐晚核价 · '+((Date.parse(q.end)-Date.parse(q.start))/86400000)+' 次','history','light mini',o.id):''}
      ${o.kind==='hotel'&&!o.channel&&o.source==='web'&&connected()&&!old&&o.title.length<=60?btn('mkHotelRates','查途牛房型','bed','light mini',o.id):''}
      ${o.kind==='hotel'&&!o.channel&&o.booking&&!old?btn('mkSeekRoom','定位房型','search','light mini',o.id):''}
      ${o.kind==='hotel'&&o.hotelId&&!old?btn('mkRoom','查房型','','light mini',o.id):''}
      ${!old&&o.stock!==0&&(o.roomRef||o.code&&['rail','flight'].includes(o.kind))?
        btn('mkWith','用此'+(o.roomRef?'房型':o.kind==='rail'?'车次':'航班')+'查组合','layers','light mini',o.id):''}
      ${o.kind==='rail'||o.parts?.some(p=>p.kind==='rail')?btn('railApp','12306 购票','train','light mini'):''}
      ${!old&&o.booking&&o.channel?btn('mkSelection','核对规格','list','light mini',o.id):''}
      ${old?btn('mkRefresh','刷新','history','tint mini'):o.stock===0?'':btn('mkBook',o.booking?Bookings.label(o):o.room?'房型详情':'核对预订','external','tint mini',o.id)}</div>
      <small>${o.manual?'手动 · '+h(o.vendor):o.channel?h(o.vendor):o.source==='web'?h(o.vendor)+'公开页':o.source==='mix'?h(o.vendor):'途牛'} · ${h(clock(o))} ${o.manual?'记录':'查询'}${o.booking?' · 在平台复核日期、人数及'+(o.kind==='hotel'?'房型':o.kind==='ticket'?'票种':'席舱'):''}</small></article>`;
  }
  function suggestions(){
    const rows=results.rows.filter(live),low=Quotes.ordered(rows),best=results.advice;
    const quick=Quotes.ordered(rows.filter(r=>r.minutes>0),'speed')[0];
    const chosen=[...(best?[best.pick,...best.alternatives].map(get):[]),low[0],quick,...low].filter(live);
    return [...new Set(chosen)].slice(0,3);
  }
  function costLines(o){
    if(!o.parts)return '';
    const split=Quotes.split(o);
    if(!split.length)return '<small>平台只给出整组小计，分项金额见明细。</small>';
    return `<dl class="mkBreak">${split.map(p=>`<div><dt>${kinds[p.kind]}</dt><dd>${price(p.amount)}</dd></div>`).join('')}</dl>`;
  }
  function budgetView(){
    const {rows,q,advice,fail}=results,all=rows.filter(live);
    if(!all.length)return '';
    const low=Quotes.ordered(all)[0],o=live(get(advice?.pick))?get(advice.pick):low;
    if(!live(o))return '';
    const other=advice?.alternatives.map(get).filter(live)||[];
    const busy=pending?.type==='market';
    return `<section class="mkRec panel">
      <div class="between"><span>${icon(advice?'spark':'coin',19)} ${advice?'MiMo 推荐 · 侧重'+h(advice.focus):'当前可比报价中的最低小计'}</span></div>
      <strong>${total(o)}</strong><b>${h(o.title)}</b>
      <small>${totalPeople(q)} 人 · ${o.source==='mix'?'按分项合计，须分别预订':q.kind==='bundle'?'组合报价，支付前需复核':o.manual?'手填价，不代表可售库存':h(o.vendor||'平台')+' · '+h(clock(o))+' 查询'}${o.time?' · '+h(o.time)+' 出发':''}</small>
      ${costLines(o)}
      ${q.budget?`<small>${o.total>q.budget?'超预算 '+price(o.total-q.budget):'预算内 · 剩余 '+price(q.budget-o.total)}</small>`:''}
      ${o.total>low.total?`<small>比本次最低小计多 ${price(o.total-low.total)}</small>`:''}
      ${other.map(r=>`<small>备选 · ${h(r.title)}　${total(r)}</small>`).join('')}
      ${fail?`<p role="alert">${h(fail)}</p>`:''}
      <div class="mkActions">${btn('mkDetail','明细','list','light mini',o.id)}
      ${all.length>1?btn('mkBest',advice?'备选':'对比','scale','light mini'):''}
      ${busy?btn('mkStop','停止分析','','light mini'):Host.configured()?btn('mkAI',advice?'重新分析':'MiMo 分析','spark','light mini'):btn('key','设置 MiMo','settings','light mini')}</div>
      ${busy?'<small role="status">MiMo 正在比较已返回的报价…</small>':''}</section>`;
  }
  const needle=v=>String(v||'').toLowerCase().replace(/\s+/g,'');
  const facets={
    all:['全部',null],
    adult:['成人',o=>/成人/.test(o.ticketLabel||o.ticketName||o.title)],
    senior:['长者',o=>/老人|长者|老年|高龄/.test(o.ticketName||o.title)],
    young:['学生与儿童',o=>/学生|儿童|亲子|青少年/.test(o.ticketName||o.title)],
    time:['含场次',o=>/\d{1,2}[:：]\d{2}/.test(o.ticketName||o.title)],
    product:['具体商品',o=>o.level==='product'||o.level==='dated']
  };
  function ticketFacets(rows){
    const options=Object.entries(facets).filter(([,v])=>!v[1]||rows.some(v[1]));
    if(options.length<2)return '';
    return `<div class="mkFacets" role="group" aria-label="按票种筛选">${options.map(([k,[label]])=>toggle('mkFacet',k,label,k===facet)).join('')}</div>`;
  }
  const pages=()=>Object.entries(results.next||{}).map(([k,n])=>
    btn('mkPage','查'+(k==='web'?'同程':'途牛')+'第 '+n+' 页','arrow','light full',k)).join('');
  function matching(rows){
    const text=needle(filterText);
    const test=results.q.kind==='ticket'?facets[facet]?.[1]:null;
    const filtered=rows.filter(o=>(!test||test(o))&&(!text||[o.title,o.code,o.vendor,o.sub,o.info,o.roomName,o.ticketName,o.fareClass].some(v=>needle(v).includes(text))));
    const list=Quotes.ordered(filtered,order).sort((a,b)=>Number(Quotes.expired(a))-Number(Quotes.expired(b)));
    const {more,page}=results;
    return `${text||test?`<small role="status">筛选出 ${list.length} 条报价</small>`:''}
      <div class="mkList">${list.slice(0,showN).map(o=>tile(o)).join('')}</div>
      ${list.length>showN?btn('mkMore','显示更多报价','down','light full'):more?pages():''}`;
  }
  document.addEventListener('input',e=>{
    if(e.target.id!=='mkLocalFilter'||tab!=='market'||!results||!$('mkMatches'))return;
    filterText=e.target.value;showN=12;$('mkMatches').innerHTML=matching(results.rows);
    window.JourneyGlass?.sync?.();
  });
  function directoryView(){
    const {q,directory=[],chosen,rows}=results;
    const direct=['live','independent'].includes(q.source);
    if(!direct)return '';
    const manual=q.source==='live'&&q.kind==='hotel'&&connected()&&directory.some(item=>item.provider==='tn')&&!directory.some(item=>item.provider==='brek');
    const next=results.hotelNext?(q.hotelPage||1)+1:0;
    const type=q.kind==='ticket'?'景区':'酒店';
    const options=directory.length?`<details class="liveDirectory" ${!chosen||!rows.length?'open':''}>
      <summary>${chosen?'更换':'选择'}${type} <small>${directory.length} 家</small></summary>
      ${directory.map((item,i)=>{
        const zh=q.kind==='ticket'?Inventory.chinese(item.title):'';
        return `<button data-a="mkDirectory" data-i="${i}" class="liveOption">
        ${icon(art[q.kind],22)}<span class="expand"><strong>${h(zh||item.title)}</strong>
        <small>${h([zh?item.title:'',item.sub,item.provider==='tn'?'途牛':Inventory.brand[item.provider]].filter(Boolean).join(' · '))}</small></span>${icon(chosen?.ref&&chosen.ref===item.ref||chosen?.hotelId&&chosen.hotelId===item.hotelId?'check':'arrow',18)}</button>`;
      }).join('')}
    </details>`:'';
    return `${chosen?`<h2 class="livePlace">${h(Inventory.chinese(chosen.title)||chosen.title)}</h2>`:''}${options}
      ${manual?btn('mkIndependent','单独查 Brek 房型','search','light full'):''}
      ${q.kind==='hotel'&&(q.hotelPage>1||next)?`<div class="mkActions">${q.hotelPage>1?btn('mkHotelPage','上一页','back','light mini',String(q.hotelPage-1)):''}${next?btn('mkHotelPage','更多酒店 · 第 '+next+' 页','arrow','light mini',String(next)):''}</div>`:''}`;
  }
  function list(){
    const {q,rows,errors,notes=[],page,more}=results;
    const travelOnly=['rail','flight','seat','cabin'].includes(q.kind),canTime=travelOnly&&rows.length>1;
    const backLabel=q.kind==='room'?'返回酒店':q.kind==='cabin'?'返回航班':'返回车次';
    return `<div class="mkSummary"><button data-a="mkEdit" class="mkConditions"><span class="expand"><b>${h(kinds[q.kind])} · 修改条件</b><small>${h(summary(q))}</small></span>${icon('edit',19)}</button>
      ${btn('mkRefresh','','history','sq','', '刷新本次报价')}</div>
      ${errors.length?`<div class="mkProblem" role="alert">${errors.map(h).join('<br>')}<div class="mkActions">${(['tn','joint'].includes(q.source)?btn('mkAccount','管理授权','lock','plain mini'):'')+btn('mkEdit','修改条件','edit','plain mini')}</div></div>`:''}
      ${notes.length?`<p class="hint" role="status">${notes.map(h).join('<br>')}</p>`:''}
      ${directoryView()}
      ${!rows.length&&results.directory?.length?`<p class="hint">${q.kind==='ticket'?'按景区选择，再查当天可订票种。':'按地址选择，再核对房型价格和退改。'}</p>`:!rows.length?`<section class="mkEmpty panel">${icon('search',32)}<h2>暂无可比报价</h2><p>${q.roomRef?'本次未核实同一酒店、房型和价计划，请尝试重新查房型。':q.outNo||q.backNo?'本次没有匹配所选车次或航班的方案，请核对日期与方向。':'请核对日期、城市、车次或关键词，也可以切换价格来源。'}</p>${btn('mkEdit','重新选择','','primary')}${more?pages():''}</section>`:
      `${budgetView()}
      ${q.kind==='hotel'&&connected()&&rows.some(r=>r.source==='web'&&!r.channel)?'<small>点「查途牛房型」会将这家酒店的名称、日期和入住人数发送至途牛核对。</small>':''}
      ${['ticket','hotel'].includes(q.kind)?row('mkBundle','查指定日组合价','layers',q.kind==='ticket'?'加住宿或交通，核对所选日期的门票报价':'同时比较整段住宿与交通费用'):''}
      <div class="between sectHead"><h2>${['live','independent'].includes(q.source)?'按所选条件报价':q.source==='offline'?'手填组合':['mix','dynamic'].includes(q.source)?'分项组合':q.source==='typed'?'我的记录':q.source==='joint'||rows.some(r=>r.manual)?'跨来源比价':q.source==='web'?(q.kind==='ticket'?'公开票价':'同程公开页'):'途牛报价'} · ${rows.length}</h2>${prior?btn('mkReturn',backLabel,'back','plain mini'):''}</div>
      ${['live','independent','mix','offline','dynamic'].includes(q.source)?'':`<p class="hint">${q.kind==='ticket'?'平台起价未核对入园日，不计入预算。':q.kind==='bundle'?'只合计完整组合，不含其他个人支出。':q.kind==='hotel'?'起价不计入预算，选择房型可核对库存。':'仅比较本次报价，最终以平台确认为准。'}</p>`}
      ${canTime?chips('mkSort',[['price','低价优先'],['speed','耗时优先'],['time','早出发']],order):''}
      ${q.kind==='ticket'&&rows.length>2?ticketFacets(rows):''}
      ${rows.length>3||filterText?`<div class="mkFilter">${icon('search',18)}<input id="mkLocalFilter" value="${h(filterText)}" autocomplete="off" maxlength="64" type="search" aria-label="筛选已有报价" placeholder="${q.kind==='ticket'?'筛选票种、场次、平台':'筛选本次结果、平台、规格'}"></div>`:''}
      <div id="mkMatches">${matching(rows)}</div>
      <p class="hint">价格和库存可能变化，请在预订平台核对余量、退改条件和支付金额。</p>`}
      ${selected.length?`<div class="mkTray"><span>已选 ${selected.length}/3</span>${btn('mkClear','清空','','plain mini')}${btn('mkCompare',selected.length>1?'比较所选':'查看选择','scale','primary mini')}</div>`:''}`;
  }
  function view(){
    if(!form)form=blank('bundle');
    scheduleExpiry();
    return `<section class="market" data-step="${stage}">${stage==='form'?formView():stage==='loading'?
      `<section class="mkWait panel" aria-busy="true">${picture(results.q.kind==='bundle'?'rail':results.q.kind==='room'?'hotel':results.q.kind)}
      <div class="busySignal">${icon('spin',24)}</div><h2 role="status" id="mkBusy">正在读取最新报价</h2><p>${h(summary(results.q))}</p>${btn('mkEdit','停止等待','x')}</section>`:list()}</section>`;
  }
  function referenceComparison(items){
    const air=results.q.kind==='flight'||results.q.kind==='cabin';
    const values=items.filter(r=>!Quotes.expired(r)&&(air?r.kind==='flight'&&r.base>0:r.kind==='ticket'&&r.level==='product'));
    if(values.length<2)return '';
    const priceOf=o=>air?o.base:o.unit;
    values.sort((a,b)=>priceOf(a)-priceOf(b));
    const start=priceOf(values[0]);
    return `<div class="mkCompare panel"><h3>${air?'每人票面价差':'所选票种价差'}</h3>${values.map(r=>{
      const d=priceOf(r)-start;
      return `<div><span class="expand"><b>${h(r.title)}</b><small>${h(r.vendor)} · ${d?'多 '+price(d):'所选最低'}</small></span><strong>${price(priceOf(r))}</strong></div>`;
    }).join('')}<p class="hint">${air?'未含税费、行李等附加费用。':'票种、场次与适用人群可能不同，请在平台核对入园日期。'}此对比不代替最终应付总额。</p></div>`;
  }
  function compare(ids){
    const items=ids.map(get).filter(Boolean),can=items.filter(live);
    if(!items.length)return;
    const low=Quotes.ordered(can)[0]?.total;
    const floors=Quotes.ordered(items.filter(o=>o.floor&&!Quotes.expired(o)));
    const heading=items.length>1?'比较所选报价':'报价明细';
    const q=results.q;
    show(heading,`<div class="market" data-quote-view="${h(ids.join(','))}"><p>${h(summary(q))}</p>
      ${can.length>1?`<div class="mkCompare panel">${Quotes.ordered(can).map((r,i)=>`<div><span class="expand"><b>${h(r.title)}</b><small>${i===0?'已选最低':r.total===low?'与最低小计相同':'多 '+price(r.total-low)}${r.minutes?' · '+r.minutes+' 分钟':''}</small></span><strong>${total(r)}</strong></div>`).join('')}</div>`:''}
      ${referenceComparison(items)}
      ${floors.length>1?`<div class="mkCompare panel"><h3>比较平台起价</h3>${floors.map((o,i)=>`<div><span class="expand"><b>${h(o.title)}</b><small>${i===0?'所选最低起价':o.unit===floors[0].unit?'相同起价':'起价相差 '+price(o.unit-floors[0].unit)}</small></span><strong>${price(o.unit)}起</strong></div>`).join('')}</div>`:''}
      ${can.length!==items.length?'<p class="hint">起价、缺项、余量不足或过期的商品仅供查看，不参与总额比较。</p>':''}
      ${items.map(r=>tile(r,true)).join('')}</div>`);
  }
  function pairWith(id){
    const o=get(id),q=results.q;
    requireThat(o&&!Quotes.expired(o)&&o.stock!==0,'请重新查价后再选择。');
    const plan={...blank('bundle'),to:q.to,start:q.start,visitDate:q.start,adults:q.adults,ages:q.ages||[],agesText:(q.ages||[]).join(','),
      budgetLimit:q.budgetLimit||'',preference:q.preference||'均衡',trip:q.trip||'',rooms:1,rt:false};
    if(o.roomRef){
      requireThat(q.rooms===1&&o.property&&o.roomName,'请重新选择一间房。');
      plan.roomRef=o.roomRef;plan.end=q.end;plan.route='rail';
      plan.roomPin={name:o.property,type:o.roomName,plan:o.room.plan,at:o.at,to:q.to,start:q.start,end:q.end,
        adults:q.adults,ages:q.ages.join(',')};
    }else{
      requireThat(o.code&&['rail','flight'].includes(o.kind),'请先选择班次。');
      plan.from=q.from;plan.route=o.kind;plan.outNo=o.code;
      plan.end=plan.end>q.start&&plan.end<=shift(q.start,30)&&plan.trip&&trip()?.date===q.start?plan.end:shift(q.start,1);
      plan.fast=o.kind==='rail'&&q.fast;plan.economy=o.kind==='flight'&&q.economy;
    }
    open('bundle',plan);
  }
  function roomSummary(o){
    const r=o.room;
    const terms=[['价格方案',r.plan],['床型',r.beds],['楼层',r.floor],['面积',r.size>0?r.size+' ㎡':''],['入住上限',r.capacity?r.capacity+' 人 / 间':''],['餐食',r.meal],['退改',r.cancel],['可售',o.stock!=null?o.stock+' 间':o.available?'可订，未列余量':'待平台核对']];
    return `${o.rates?ratePair(o,true):o.original?`<small>${h(o.original)} · ${h(o.tag)}</small><p class="mkFine">${h(o.info)}</p>`:''}${o.nightly?`<dl class="mkFacts">${o.nightly.map(x=>`<div><dt>${h(x.day)}</dt><dd>${price(x.amount)}</dd></div>`).join('')}</dl>`:''}<dl class="mkFacts">${terms.filter(x=>x[1]).map(([label,v])=>`<div><dt>${label}</dt><dd>${h(v)}</dd></div>`).join('')}</dl><small>${h(o.vendor||'途牛')} · ${h(clock(o))} 查询</small>`;
  }
  function preview(id){
    const o=get(id),q=results.q;
    requireThat(o&&!Quotes.expired(o),'报价已过期，请重新查询。');
    active=id;
    const resources=o.parts||[{kind:o.kind,title:o.title,detail:[o.sub,o.time,o.info].filter(Boolean).join(' · '),amount:o.unit}];
    const t=trip();
    const apply=live(o)&&t&&t.uid===q.trip&&o.kind==='bundle'&&o.destination===t.city&&q.start===t.date&&q.end===shift(t.date,t.days.length-1);
    show(o.room?'房型与预订详情':'核对预订详情',`<div class="market" data-quote-view="${h(id)}"><p>${h(summary(o.destination?{...q,to:o.destination,pair:false}:q))}</p>
      <section class="panel"><h3>${h(o.title)}</h3>${details(o)||when(o)+'<p>'+h(o.sub)+'</p>'}
        ${o.room?roomSummary(o):o.info?`<p class="mkFine">${h(o.info)}</p>`:''}
        ${budget(o,q)||(o.partial?'':`<p>${quoted(o)}${o.floor?'起':''} · ${h(o.tag)}</p>`)}${o.reason?'<p>'+h(o.reason)+'</p>':''}</section>
      ${Bookings.panel(o,q,prior?[...results.rows,...prior.rows]:results.rows)}
      <div class="mkActions">${btn('mkCopy','复制所选条件','copy','tint mini',id)}
      ${o.room?btn('mkRefresh',o.channel?'重新查价':'刷新该店房价','refresh','light mini'):''}
      ${apply?btn('mkApply','设为行程预算','coin','light mini',id):''}</div>
      <div class="menu">${resources.some(p=>p.kind==='rail')?row('railApp','铁路 12306 购票','train','打开手机 12306，按日期和车次重新核价'):''}</div><p class="hint">单独预订时价格可能与组合不同，请在平台确认票种、日期、退改规则和最终金额。</p></div>`,okBtn('close','返回比较'));
  }
  function analyze(job){
    requireThat(!pending,'还有一个请求正在处理。');
    const input=Quotes.brief(results.q,results.rows);
    requireThat(input.choices.length,'未找到可用于分析的完整报价，请刷新。');
    results.fail='';
    pending={type:'market',run,input};render();
    try{Host.analyzePrices(job,JSON.stringify(input));}
    catch(e){pending=null;results.fail='MiMo 未启动，请检查模型设置。';render();}
  }
  function finish(task,event,payload){
    if(task.run!==run||tab!=='market'||stage!=='list')return;
    try{
      if(event==='failure')throw Error(payload);
      const r=Quotes.model(JSON.parse(payload),task.input);
      requireThat(live(get(r.pick)),'报价已过期，请刷新。');
      results.advice=r;
    }catch(e){results.fail=e instanceof SyntaxError?'没有读到有效建议，请重试。':e.message;}
    render();
  }
  function back(){
    if(prior&&stage!=='form'){run++;resetBudget();results=prior;prior=null;stage='list';selected=[];order='price';filterText='';facet='all';render(true);return;}
    if(stage!=='form')return editForm();
    run++;resetBudget();form=results=prior=null;tab=backTo;render(true);
  }
  async function findHotel(id){
    const selected=get(id),session=results,ticket=run;
    requireThat(selected?.kind==='hotel'&&selected.source==='web'&&!Quotes.expired(selected),'请先刷新酒店报价。');
    if(!connected())return account('hotel');
    const q={...session.q,source:'tn',useAI:false,keyword:selected.title};
    const same=o=>o.source==='tn'&&o.hotelId&&!Quotes.expired(o)&&Bookings.agrees({kind:'hotel',to:q.to,start:q.start,end:q.end,title:o.title},selected);
    let hotels=session.rows.filter(same);
    show('在途牛查房型',`<div id="roomMatch"><h3>${h(selected.title)}</h3><p>${h(summary(q))}</p><p role="status">正在按酒店名和入住日期核对…</p></div>`);
    const box=$('roomMatch');
    const current=()=>box.isConnected&&ticket===run&&tab==='market'&&results===session;
    try{
      if(!hotels.length){
        const data=await request({op:'quote',...sendFields(q),page:1});
        if(!current())return;
        hotels=Quotes.parse(q,data).map(r=>({...r,source:'tn',vendor:'途牛'})).filter(same);
      }
      if(!current())return;
      if(hotels.length!==1){
        box.innerHTML=`<p>${hotels.length?'多个同名酒店，请从酒店列表核对地址后再选。':'途牛未返回名称一致的酒店。未替换成附近其他酒店。'}</p>`;
        return;
      }
      const hotel=hotels[0];
      // Only the matching supplier ID from this search may be used. The
      // public hotel's own booking reference still belongs to that provider.
      return search({...q,kind:'room',hotelId:hotel.hotelId,hotelName:hotel.title});
    }catch(error){if(current())box.textContent=error.message;}
  }
  async function recheckNights(id){
    const row=get(id),session=results,ticket=run;
    requireThat(row?.roomRef&&!Quotes.expired(row)&&session.q.rooms===1,'请先重新查房。');
    resetBudget();close();
    stage='loading';render(true);
    $('mkBusy').textContent='逐晚确认同一房型、餐食和退改';
    let error='';
    const current=()=>ticket===run&&session===results&&tab==='market'&&stage==='loading';
    try{
      const data=await request({op:'quote',kind:'nightly',roomRef:row.roomRef});
      if(!current())return;
      const updated=Inventory.itemize(results.q,row,data);
      if(!updated)throw Error('各晚报价不全，未合计。');
      Object.assign(row,updated);
      results.advice=null;results.fail='';
    }catch(e){error=e.message;}
    if(!current())return;
    stage='list';render();
    if(error)toast(error);else compare([id]);
  }
  function action(a,i){
    switch(a){
      case 'mkOpen':return open(i);
      case 'mkWeekend':return weekend(i);
      case 'mkRivals':return weekend(0,true);
      case 'mkWith':return pairWith(i);
      case 'mkUnpin':grab();delete form.roomPin;delete form.roomRef;return render();
      case 'mkPair':{
        grab();
        requireThat(!form.outNo&&!form.backNo,'两地比较需要先清空限定的班次。');
        form.pair=!form.pair;render();
        if(form.pair)$('mkOther')?.focus();
        return;
      }
      case 'mkPoint':return point(addNext);
      case 'mkNotebook':{
        const all=db.rateBook||[];
        return show('我的报价',`<p class="hint">记录线下和其他平台的价格。按行程、日期和人数与在线报价对比。</p>
          <div class="card menu">${types.slice(0,4).map(k=>{
            const found=all.filter(x=>x.kind===k);
            return row('mkRecords',kinds[k],art[k],found.length?found.length+' 条 · '+found[0].to+' · '+found[0].start:'还没有报价，点击新增',k);
          }).join('')}</div>`);
      }
      case 'mkRecords':{
        if(!types.slice(0,4).includes(i))return;
        const x=(db.rateBook||[]).find(x=>x.kind===i);
        const q=blank(i);
        if(x)Object.assign(q,{start:x.start,end:x.end,from:x.from,to:x.to,adults:x.adults,rooms:x.rooms,scenic:i==='ticket'?x.name:''});
        open(i,q);
        return x?Rates.saved(form):Rates.form(form);
      }
      case 'mkAccount':return account();
      case 'mkAuthKind':return account(i);
      case 'mkAuth':close();return i==='combo'?Host.marketConnect('login','package-booking'):Host.marketConnect(i,service[authKind]);
      case 'mkForget':return confirmBox('断开途牛','将清除这台手机上的途牛凭据和临时报价，并尝试撤销授权。不会取消已有订单。','mkAuth','forget','断开');
      case 'mkSite':
        if(['tnKeys','tnHelp'].includes(i))return Host.travelSite(i);
        return;
      case 'mkSwap':grab();[form.from,form.to]=[form.to,form.from];return render();
      case 'mkKind':case 'mkRoute':case 'mkBundle':
        grab();form.useAI=false;
        if(a==='mkRoute'){
          if(form.route!==i)form.outNo=form.backNo='';
          form.route=i;
          if(i==='airRail'){form.rt=true;if(form.end<=form.start)form.end=shift(form.start,1);}
        }else{
          if(i!==form.kind){delete form.roomPin;delete form.roomRef;form.outNo=form.backNo='';}
          const old=form.kind;
          form.kind=a==='mkBundle'?'bundle':i;
          if(form.kind!=='bundle'||old==='ticket')form.pair=false;
          if(form.kind==='bundle'&&old==='ticket'){form.route='stay';form.hotel=true;form.visitDate=form.start;}
          if(form.kind==='hotel'||form.route==='stay')if(form.start&&form.end<=form.start)form.end=shift(form.start,1);
        }
        return editForm();
      case 'mkLive':return search(null,1,'live');
      case 'mkIndependent':return search({...results.q,source:'independent',hotelPage:1,useAI:false});
      case 'mkHotelPage':{
        const page=Number(i);
        requireThat(results.q.kind==='hotel'&&Number.isInteger(page)&&page>0&&page<=10,'请重新选择酒店。');
        return search({...results.q,source:'independent',hotelPage:page,useAI:false});
      }
      case 'mkDirectory':{
        const option=results?.directory?.[Number(i)];
        requireThat(option&&stage==='list'&&!Quotes.expired(option),'商品已过期，请刷新。');
        return search(results.q,1,results.q.source,null,option);
      }
      case 'mkQuery':return search();
      case 'mkWeb':return search(null,1,'web');
      case 'mkDynamic':return search(null,1,'dynamic');
      case 'mkMix':return search(null,1,'mix');
      case 'mkAssemble':return search(null,1,'offline');
      case 'mkJoint':return search(null,1,'joint');
      case 'mkRate':grab();return Rates.form(form);
      case 'mkRateHistory':grab();return Rates.saved(form);
      case 'mkRateEdit':return Rates.edit(i);
      case 'mkSaveRate':form=Rates.save();render(true);return search(null,1,'typed');
      case 'mkErase':return confirmBox('删除报价','只删除这一条手动记录，不会操作任何订单。','mkEraseYes',i,'确认删除');
      case 'mkEraseYes':return Rates.remove(i);
      case 'mkRateList':return search(null,1,'typed');
      case 'mkMatchAll':return Bookings.matchAll();
      case 'mkGoProduct':return Bookings.go(i);
      case 'mkLocate':return Bookings.locate(i);
      case 'mkNextMatch':return Bookings.more(i);
      case 'mkRefresh':return search({...results.q,useAI:false});
      case 'mkNights':return recheckNights(i);
      case 'mkClass':{
        const o=get(i);
        requireThat(o?.code&&!Quotes.expired(o)&&['rail','flight'].includes(results.q.kind),'请重新查询班次。');
        const q={...results.q,source:'tn',kind:o.kind==='rail'?'seat':'cabin',code:o.code,stationFrom:o.stationFrom,stationTo:o.stationTo,useAI:false};
        return search(q);
      }
      case 'mkSeekRoom':{
        const r=get(i);requireThat(r?.booking&&!Quotes.expired(r),'请重新查价后再选择。');
        show('定位房型',`<section class="market">
          <article class="panel"><h3>${h(r.title)}</h3><p>${h(summary(results.q))}</p>
          <small>${h(r.sub)} · ${price(r.unit)} 起</small></article>
          ${input('mkLookRoom','房型全名','',60)}
          <p class="hint">在这家酒店的公开商品页内查找房型名称。页面若要求登录，请在平台核对日期、餐食与退改。不会自动选择相近房型。</p>
          </section>`,okBtn('mkFindRoom','在该酒店内查找',i));
        return;
      }
      case 'mkFindRoom':if(Bookings.variant(get(i),val('mkLookRoom')))close();return;
      case 'mkHotelRates':return findHotel(i);
      case 'mkRoom':{
        const o=get(i);requireThat(o?.hotelId&&!Quotes.expired(o),'请重新查询酒店。');
        const q={...results.q,source:'tn',kind:'room',hotelId:o.hotelId,hotelName:o.title,useAI:false};
        return search(q);
      }
      case 'mkPage':if(results?.more&&['tn','web'].includes(i)&&results.next?.[i])return search(results.q,results.next[i],results.q.source,i);return;
      case 'mkMore':showN+=12;return render();
      case 'mkEdit':return stage==='loading'?back():editForm();
      case 'mkReturn':return back();
      case 'mkPick':{
        selected=selected.filter(id=>!Quotes.expired(get(id)));
        requireThat(!Quotes.expired(get(i)),'报价已过期，请重新查询。');
        if(selected.includes(i))selected=selected.filter(x=>x!==i);
        else{requireThat(selected.length<3,'最多同时比较 3 项。');selected.push(i);}
        return render();
      }
      case 'mkClear':selected=[];return render();
      case 'mkFacet':if(Object.hasOwn(facets,i)){facet=i;showN=12;render();}return;
      case 'mkSort':order=i;return render();
      case 'mkSelection':return preview(i);
      case 'mkDetail':return compare([i]);
      case 'mkBest':return compare(suggestions().map(r=>r.id));
      case 'mkCompare':return compare(selected);
      case 'mkBook':{
        const picked=get(i);
        requireThat(picked&&!Quotes.expired(picked)&&picked.stock!==0,'报价已过期或无票，请刷新。');
        if(picked.booking)return Bookings.checkout(picked,results.q);
        return preview(i);
      }
      case 'mkCopy':{
        const r=get(i);
        requireThat(live(r)||r&&!Quotes.expired(r),'请重新查询后再复制。');
        const parts=r.parts?.map(p=>p.title+' '+p.detail+' '+(p.amount==null?p.display||'未拆分':price(p.amount))).join('\n')||[r.title,r.sub,r.time,r.info].filter(Boolean).join(' ');
        const q=r.destination?{...results.q,to:r.destination,pair:false}:results.q;
        return Host.copy(summary(q)+'\n'+parts+'\n'+(r.manual?'手动 · '+r.vendor:r.vendor||'途牛')+' '+(r.partial?'':quoted(r))+(r.floor?'起':'')+' · '+r.tag);
      }
      case 'mkApply':{
        const r=get(i);requireThat(live(r)&&r.kind==='bundle','请重新查价。');
        return confirmBox('设置整趟预算','将「'+trip().name+'」的预算上限设为 '+price(r.total)+'，替换原预算。不会记作实际支出。','mkApplyYes',i,'设置预算');
      }
      case 'mkApplyYes':{
        const r=get(i),q=results.q,t=trip();
        requireThat(t&&t.uid===q.trip&&t.city===r?.destination&&q.start===t.date&&q.end===shift(t.date,t.days.length-1)&&live(r)&&r.kind==='bundle','行程或报价已变化，请重新查询。');
        return act(()=>{t.budget=r.total;},'已设置行程预算。');
      }
      case 'mkAI':return confirmBox('让 MiMo 比较','仅发送出行日期、人数、预算偏好和本次有效报价、用时和席别等条件。不会发送姓名、定位、证件或对话。可能产生模型费用。','mkAIYes','','开始比较');
      case 'mkAIYes':close();return analyze(0);
      case 'mkStop':return Host.stopAI();
    }
  }
  return {state,view,action,changed,back,finish,update,categories};
})();
document.addEventListener('change',e=>Market.update(e));
