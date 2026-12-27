'use strict';
const Orders=(()=>{
  const active=()=>db.trips.filter(t=>!t.trash);
  const kinds={...Tickets.kinds,ride:'其他交通',meal:'用餐',other:'其他'};
  const status={pending:'待确认',confirmed:'已预订',used:'已使用',cancelled:'已取消'};
  const marks={train:'train',flight:'plane',stay:'bed',ticket:'ticket',ride:'car',meal:'utensils',other:'bag'};
  const live=o=>['pending','confirmed'].includes(o.status);
  const span=(t,date)=>t.days.findIndex((d,i)=>J.dateAt(t.date,i)===date);
  const orderDay=(o,date)=>o.date===date||(o.endDate&&o.endDate===date);
  const pairs=()=>active().flatMap(t=>(t.orders||[]).map(o=>({t,o})));
  let mode='active',batch=[],working=false,filter='';
  const route=o=>[o.from,o.to].filter(Boolean).join(' → ');
  const orderTag=(o,t)=>[status[o.status],Fares.amount(o),span(t,o.date)<0?'行程外':'',t.expenses.some(e=>e.orderId===o.id)?'已记账':''].filter(Boolean).join(' · ');
  const when=o=>o.date+(o.time?' '+o.time:'')+(o.endDate||o.endTime?' 至 '+[o.endDate&&o.endDate!==o.date?o.endDate:'',o.endTime].filter(Boolean).join(' '):'');
  function ticket(t,o,isDay=false,iso=''){
    const end=iso&&o.date!==iso&&iso===o.endDate;
    const label=end?(o.kind==='stay'?'退房':'抵达'):kinds[o.kind];
    return `<button type="button" class="ticketRow ${o.status}" data-a="ordOpen" data-i="${h(t.uid+':'+o.id)}">
      <span class="tileIcon ${o.kind}">${icon(marks[o.kind]||'ticket',23)}</span><span class="expand">
      <small>${label}${isDay?'':' · '+h(t.name)}</small>
      <b>${h(o.name)}</b>${route(o)?'<small>'+h(route(o))+'</small>':''}
      ${isDay?'':'<span class="ticketTime">'+h(when(o))+'</span>'}
      <small>${h(orderTag(o,t))}</small></span>
      ${isDay?'<b class="timeTag">'+h((end?o.endTime:o.time)||'待定')+'</b>':''}${icon('chevron',15)}</button>`;
  }
  function listForDay(t,iso){
    return (t.orders||[]).filter(o=>orderDay(o,iso)&&live(o)).sort((a,b)=>
      ((a.date===iso?a.time:a.endTime)||'24').localeCompare((b.date===iso?b.time:b.endTime)||'24'));
  }
  function daily(t,iso){
    const rows=listForDay(t,iso);
    if(!rows.length)return '';
    return `<section class="card dayTickets"><div class="between"><h3>当天订单 · ${rows.length}</h3>${btn('ldOrders','管理','ticket','mini plain')}</div>
      ${rows.map(o=>ticket(t,o,true,iso)).join('')}</section>`;
  }
  function view(){
    const today=J.dateAt();
    const trips=active();
    if(filter&&!trips.some(t=>t.uid===filter))filter='';
    const all=pairs().filter(p=>!filter||p.t.uid===filter);
    const upcoming=o=>live(o)&&(o.endDate||o.date)>=today;
    const rows=all.filter(({o})=>mode==='all'||(mode==='active')===upcoming(o)).sort((a,b)=>
      (a.o.date+(a.o.time||'24')).localeCompare(b.o.date+(b.o.time||'24'))*(mode==='old'?-1:1));
    return `<section class="single orders">
      <div class="scanBanner"><div class="eyebrow">${icon('shield',16)} 本机识别</div><h2>识别订单，关联行程</h2>
        <p>火车票、机票、酒店、景区门票<br>一次选 1–8 张，每张放一笔订单。</p>
        <div class="duo">${btn('ordScan','识别截图','scan','primary grow inkPress')+btn('ordText','粘贴文字','paste','light grow inkPress')}</div></div>
      <div class="card menu">${row('mkOpen','预订前先比价','layers','查车票、机票、房价和门票','bundle')}</div>
      <div class="between"><h3>订单夹</h3>${btn('ordAdd','手动登记','plus','plain mini')}</div>
      ${trips.length>1?select('ordFilter','查看行程',[['','全部行程'],...trips.map(t=>[t.uid,t.name+' · '+t.date])],filter):''}
      <div class="segments" data-segment="订单状态">${[['active','待出行'],['old','已结束'],['all','全部']].map(([m,l])=>`<button type="button" data-a="ordMode" class="segment ${mode===m?'on':''}" data-i="${m}" aria-pressed="${m===mode}">${l}</button>`).join('')}</div>
      <div class="card ticketStack">${rows.length?rows.map(({t,o})=>ticket(t,o)).join(''):
        '<div class="empty">'+icon('ticket',38)+'<h3>'+(all.length?'此分类还没有订单':'还没有登记订单')+'</h3><p>'+(all.length?'切换分类查看其他记录。':'选择订单截图，核对后就能在行程当天看到。')+'</p></div>'}</div>
      <div class="card menu">${row('fareMenu','查看原平台订单','external','12306、携程与已有订单链接')+row('ntSettings','出行提醒','bell','出发、预约、入住退房与天气变化')}</div>
      <p class="hint">只保存你确认的字段。这里不会向平台购票、退订、退款或扣款，实际订单状态请在原平台核实。</p></section>`;
  }
  function scan(){
    requireThat(!working,'正在识别，请稍等。');
    requireThat(typeof Host.orderPhotos==='function','请在新版安卓应用中选择订单截图。');
    close();Host.orderPhotos();
  }
  function pasteOrder(){
    show('粘贴一笔订单',`<p class="hint">只在本机提取。请先去掉姓名、手机号、证件号、订单号和验证码。</p>
        <label>订单文字<textarea id="ordRaw" maxlength="16000" rows="9" placeholder="粘贴出行日期、时间、地点、班次或酒店名、实付金额…"></textarea></label>`,
      btn('close','取消')+okBtn('ordParse','本机识别'));
  }
  function readBatch(values,source='scan'){
    working=false;
    requireThat(Array.isArray(values)&&values.length&&values.length<=8,'一次请选择 1 到 8 张截图。');
    batch=values.map(v=>{
      if(!v?.text?.trim())return {error:v?.error||'没有识别出文字。请更换清晰截图。'};
      const item=Tickets.parse(v.text,active());
      const t=active().find(t=>t.uid===item.uid);
      const update=t&&Tickets.revision(t,item.data);
      // Review stays in memory. The old record is checked again at commit.
      if(update)update.before=JSON.stringify(t.orders.find(o=>o.id===update.id));
      return {...item,source,update};
    });
    return review();
  }
  function changeCard(item,i,t){
    const prior=JSON.parse(item.update.before),next={...prior,...item.update.patch};
    const lines=[];
    const diff=(tag,a,b)=>{
      if(a!==b)lines.push(`<div><small>${tag}</small><span>${h(a||'未填')}</span>${icon('arrow',16)}<b>${h(b||'未填')}</b></div>`);
    };
    diff('状态',status[prior.status],status[next.status]);
    diff(prior.kind==='stay'?'入住':'开始',prior.time,next.time);
    diff(prior.kind==='stay'?'退房':'结束',[prior.endDate,prior.endTime].filter(Boolean).join(' '),[next.endDate,next.endTime].filter(Boolean).join(' '));
    diff('金额',Fares.amount(prior),Fares.amount(next));
    return `<article class="reviewEntry changeOrder" id="oc${i}_row">
      <div class="between"><b>第 ${i+1} 笔 · ${h(prior.name)}</b><em>核对变更</em></div>
      <p>${h(t.name)} · ${h(prior.date)}</p>
      <div class="orderDiff">${lines.join('')}</div>
      ${item.notes.some(n=>n.includes('预计或变更'))?'<p class="warn">含预计或变更时刻，请与最新平台通知核实。</p>':''}
      <small>同日有一笔同名订单，请核实是不是同一笔。只更新上面列出的本机信息，保留备注和账本。${next.status==='cancelled'||next.status==='used'?'这笔订单将不再提醒。':'请另行核对未变动的时刻。'}不会付款、退订或退款。</small>
      ${checkbox('oc'+i+'_keep','确认是同一笔，更新本机记录',false)}
      ${btn('ordSeparate','不是同一笔，重新填写','edit','plain mini',i)}
    </article>`;
  }
  function fields(item,i,prior){
    const k='oc'+i+'_',data=item.data;
    if(item.error)return `<div class="warn">第 ${i+1} 张 · ${h(item.error)}</div>`;
    const t=active().find(t=>t.uid===item.uid);
    if(t&&item.update)return changeCard(item,i,t);
    const duplicate=t&&(Tickets.duplicate(t,data)||Tickets.duplicate({orders:prior.filter(p=>p.uid===item.uid&&p.data).map(p=>p.data)},data));
    const link=t?.uid||(!active().length?'@new':'');
    const options=[['','选择所属行程'],...active().map(t=>[t.uid,t.name+' · '+t.date]),['@new','＋ 新建行程']];
    const warning=duplicate?'本次或已有订单中发现相同记录，默认跳过。':item.reason;
    return `<article id="${k}row" class="reviewEntry">
      <div class="between">${checkbox(k+'keep','第 '+(i+1)+' 笔',!duplicate&&!item.multi)}<em class="${t&&!duplicate?'ok':''}">${duplicate?'重复':t?'已自动匹配':'待关联'}</em></div>
      <details ${batch.length===1||!t||!data.date||!data.name||item.notes.some(n=>n.includes('预计或变更'))?'open':''}><summary>
        <b>${h(data.name||Tickets.kinds[data.kind]||'待补充订单')}</b><small>${h(when(data))}</small>
        <small class="reviewRoute" ${route(data)?'':'hidden'}>${h(route(data))}</small>
        <small class="assignedTrip">${h(t?'→ '+t.name:warning)}</small>
        <small class="priceSource">${h(status[data.status]+' · '+(Fares.amount(data)||'金额待核对'))}</small></summary>
      <div class="ordFields" data-index="${i}">
      ${t||duplicate?'<p class="hint">'+h(warning)+'</p>':''}
      ${select(k+'trip','关联行程',options,link)}
      <div id="${k}new" ${link==='@new'?'':'hidden'}>${input(k+'city','新行程目的地城市',data.city,32)}
      <small>按票面起止日期新建。同批相同城市、日期连续的订单会归在一起。</small></div>
      <div class="pair">${select(k+'kind','类型',[['','请选择'],...Object.entries(Tickets.kinds)],data.kind)}
      ${select(k+'status','票面状态',Object.entries(status),data.status)}</div>
      ${input(k+'name','名称或车次',data.name,80)}
      <div class="pair transport" id="${k}route" ${['train','flight'].includes(data.kind)?'':'hidden'}>
        ${input(k+'from','出发地',data.from)+input(k+'to','到达地',data.to)}</div>
      <div class="pair">${field(k+'date','开始日期',data.date,'date')+time(k+'time','开始时间',data.time)}
        ${field(k+'endDate','结束日期',data.endDate,'date')+time(k+'endTime','结束时间',data.endTime)}</div>
      ${field(k+'cost','金额（人民币，可留空）',data.cents==null?'':(data.cents/100).toFixed(2),'text','inputmode="decimal" maxlength="14"')}
      <div class="pair">${select(k+'amountKind','金额类型',[['','待核对'],...Object.entries(Fares.tags)],data.amountKind)}${select(k+'provider','原平台',[['','其他或未知'],...Object.entries(Fares.providers)],data.provider)}</div>
      ${item.notes.length?'<p class="hint">'+item.notes.map(h).join('。')+'</p>':''}
      <small>酒店按入住、退房填写，景区按预约时段填写。跨天请填写结束日期。按手机时区提醒。</small>
      </div></details></article>`;
  }
  function review(){
    const any=batch.some(item=>!item.error);
    show(any?'核对并关联':'未能识别',`<div class="reviewRows"><p class="hint">${any?'请按原订单检查日期、地点和金额。仅保存勾选的字段，不保存截图和识别原文。':'请选清晰的订单详情页，或改为粘贴订单文字。'}</p>
      ${batch.map((item,i)=>fields(item,i,batch.slice(0,i))).join('')}</div>`,
      any?btn('close','放弃')+okBtn('ordSave','保存并关联'):btn('ordText','粘贴文字')+okBtn('ordScan','重新选图'));
  }
  function collect(i,item){
    const k='oc'+i+'_',v=name=>val(k+name);
    if(item.error||!$(k+'keep').checked)return;
    if(item.update)return {uid:item.uid,update:item.update,data:item.data,source:item.source};
    const focus=(ok,msg)=>{
      if(ok)return;
      const entry=$(k+'row');entry.querySelector('details').open=true;
      entry.scrollIntoView({block:'start'});
      throw Error('第 '+(i+1)+' 笔：'+msg);
    };
    const kind=v('kind'),name=v('name'),date=v('date'),time=v('time'),endDate=v('endDate'),endTime=v('endTime'),uid=v('trip'),city=uid==='@new'?Regions.cityValue(k+'city'):v('city');
    focus(uid&&(uid==='@new'?city:active().some(t=>t.uid===uid)),'请选择行程，新建时请填写目的地城市。');
    focus(kind&&name,'请选择类型并补充名称或班次。');
    focus(Tickets.dateOK(date),'请核对开始日期。');
    focus(!endDate||Tickets.dateOK(endDate)&&endDate>=date,'结束日期不能早于开始日期。');
    focus(!time||!endTime||time<=endTime||endDate>date,'跨天请补充结束日期。');
    focus(kind!=='stay'||!endTime||endDate,'已填退房时间，请补充离店日期。');
    let cents=null;
    if(v('cost'))try{cents=Ledger.parseCents(v('cost'));}catch(e){focus(false,e.message);}
    const travel=['train','flight'].includes(kind);
    const data={id:J.uid(),kind,name,date,time,endDate,endTime,from:travel?v('from'):'',to:travel?v('to'):'',
      status:v('status'),amountKind:cents==null?'':v('amountKind'),provider:v('provider'),cents,note:'',remind:'',source:item.source,city:uid==='@new'?city:item.data.city};
    return {uid,city,data};
  }
  function save(){
    const rows=batch.map((item,i)=>collect(i,item)).filter(Boolean).sort((a,b)=>a.data.date.localeCompare(b.data.date));
    requireThat(rows.length,'请勾选要保存的记录。已登记的订单可直接在订单夹中编辑。');
    const fresh=[],added=[];
    let repeated=0,updated=0;
    act(()=>{
      for(const {uid,city,data,update,source} of rows){
        let t=active().find(x=>x.uid===uid);
        if(update){
          const old=t?.orders?.find(o=>o.id===update.id);
          requireThat(old&&JSON.stringify(old)===update.before,'本机记录有变更，或同一订单勾选了多次。请只选择最新一笔。');
          Object.assign(old,update.patch);
          if(update.patch.cents!=null)old.source=source;
          added.push({t,data:old});updated++;
          continue;
        }
        if(uid==='@new'){
          t=fresh.find(x=>x.city===city&&data.date<=J.dateAt(x.date,x.days.length));
          if(!t){
            requireThat(db.trips.length<200,'行程已满，请先备份并整理。');
            t=J.trip(city+'之旅',city,data.date);fresh.push(t);db.trips.push(t);
          }
          const last=data.endDate||data.date;
          requireThat(J.dateAt(t.date,59)>=last,'新行程不能超过 60 天，请核对日期。');
          while(J.dateAt(t.date,t.days.length-1)<last)t.days.push(J.day());
        }
        requireThat(t,'行程已移除，请重新选择。');
        if(Tickets.duplicate(t,data)){repeated++;continue;}
        t.orders=t.orders||[];requireThat(t.orders.length<500,'单次行程最多 500 笔订单。');
        t.orders.push(data);added.push({t,data});
      }
      requireThat(added.length,'这些记录已登记，无需重复导入。可到订单夹修改。');
      db.active=added[0].t.uid;db.day=Math.max(0,span(added[0].t,added[0].data.date));
      mode='all';filter='';tab='orders';
    },'',true,true);
    const done=[added.length>updated?'已关联 '+(added.length-updated)+' 笔订单':'',updated?'已更新 '+updated+' 笔本机记录':'',repeated?'跳过 '+repeated+' 笔重复记录':''];
    toast(done.filter(Boolean).join('，'));
    batch=[];
  }
  function open(uid,id){
    const t=active().find(t=>t.uid===uid),o=t?.orders?.find(o=>o.id===id);
    requireThat(o,'这笔订单已移除。');
    if(db.active!==uid||tab==='orders')act(()=>{db.active=uid;db.day=Math.max(0,span(t,o.date));});
    Ledger.action('ldOrder',id);
  }
  function action(a,i){
    switch(a){
      case 'ordScan':return scan();
      case 'ordMode':mode=i;return render();
      case 'ordOpen':return open(...i.split(':'));
      case 'ordText':return pasteOrder();
      case 'ordParse':requireThat(val('ordRaw'),'请先粘贴一笔订单。');return readBatch([{text:val('ordRaw')}],'text');
      case 'ordSeparate':{
        const current=batch[Number(i)],entry=$('oc'+i+'_row');
        requireThat(current?.update&&entry,'请重新识别这笔订单。');
        current.update=null;
        entry.outerHTML=fields(current,Number(i),batch.slice(0,Number(i)));
        const panel=$('oc'+i+'_row');
        $('oc'+i+'_keep').checked=false;
        panel.querySelector('details').open=true;panel.scrollIntoView({block:'start'});
        return;
      }
      case 'ordSave':return save();
      case 'ordAdd':{
        if(!trip())return show('选择登记方式',row('new','先建行程','plus','填写目的地和日期后登记订单')+row('ordScan','直接识别订单','scan','核对时新建行程'));
        return Ledger.action('ldOrder');
      }
      case 'ordDay':tab='detail';return render(true);
    }
  }
  function event(type,payload){
    if(type==='ticketReading'){working=true;return toast('本机识别中 · '+payload);}
    working=false;
    if(type==='ticketBatch'){clearTimeout(timer);$('toast').hidden=true;return readBatch(JSON.parse(payload));}
    if(type==='ticketCancel'){clearTimeout(timer);$('toast').hidden=true;return;}
    if(type==='ticketError')return toast(payload||'识别未完成，请重试。');
  }
  // A user correction is not a price verbatim from a receipt.
  document.addEventListener('input',e=>{
    const id=e.target?.id||'';
    if(id!=='ldAmount'&&!/^oc\d+_cost$/.test(id))return;
    const field=id==='ldAmount'?$('ldAmountKind'):$(id.replace(/cost$/,'amountKind'));
    if(field)field.value=val(id)?'manual':'';
  });
  document.addEventListener('change',e=>{
    if(e.target.id==='ordFilter'){filter=e.target.value;return render();}
    const entry=e.target.closest?.('.ordFields');
    if(!entry)return;
    const k='oc'+entry.dataset.index+'_';
    if(e.target.id===k+'trip')$(k+'new').hidden=e.target.value!=='@new';
    if(e.target.id===k+'kind')$(k+'route').hidden=!['train','flight'].includes(e.target.value);
    const summary=entry.parentElement.querySelector('summary');
    summary.querySelector('b').textContent=val(k+'name')||'待补充订单';
    summary.querySelector('small').textContent=when({date:val(k+'date'),time:val(k+'time'),endTime:val(k+'endTime'),endDate:val(k+'endDate')});
    const assigned=val(k+'trip')==='@new'?val(k+'city')||'新建行程':$(k+'trip').selectedOptions[0].textContent;
    summary.querySelector('.assignedTrip').textContent='→ '+assigned;
    const way=summary.querySelector('.reviewRoute');
    way.textContent=route({from:val(k+'from'),to:val(k+'to')});
    way.hidden=!way.textContent||$(k+'route').hidden;
    const price=summary.querySelector('.priceSource');
    try{price.textContent=status[val(k+'status')]+' · '+(val(k+'cost')?Fares.amount({cents:Ledger.parseCents(val(k+'cost')),amountKind:val(k+'amountKind')}):'金额待核对');}
    catch{price.textContent='金额待核对';}
    entry.closest('article').querySelector('em').textContent='已调整';
  });
  return {view,action,event,open,daily,listForDay,readBatch};
})();
