'use strict';
// 行程内的本地记录。此模块没有网络、支付、分享和自动退订入口。
const Ledger = (() => {
  const kinds={train:'火车',flight:'航班',ride:'其他交通',stay:'住宿',ticket:'门票',meal:'用餐',other:'其他'};
  const labels={pending:'待确认',confirmed:'已预订',used:'已使用',cancelled:'已取消'};
  const check=(condition,msg='同伴、分账或订单数据不完整。')=>{if(!condition)throw Error(msg);};
  const members=t=>t.members||[], orders=t=>t.orders||[];
  const validId=id=>typeof id==='string'&&/^[\w-]{1,80}$/.test(id)&&!['__proto__','prototype','constructor'].includes(id);
  const str=(s,n)=>typeof s==='string'&&s.length<=n;
  const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&s>='1900-01-01'&&s<='9999-12-31'&&J.dateAt(s)===s;
  const validCents=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e9;
  const active=o=>o.status==='pending'||o.status==='confirmed';
  const inTrip=(t,date)=>date>=t.date&&date<=J.dateAt(t.date,t.days.length-1);
  const byTime=(a,b)=>a.date.localeCompare(b.date)||(a.time||'24').localeCompare(b.time||'24');
  const summary=o=>({name:kinds[o.kind],time:o.time});
  const ordersOn=(t,isoDate)=>orders(t).filter(o=>active(o)&&o.date===isoDate).sort(byTime).map(summary);
  const reminders=(t,today=J.dateAt())=>orders(t).filter(o=>active(o)&&o.remind&&o.remind<=today&&o.date>=today)
    .sort(byTime).map(o=>({...summary(o),date:o.date}));
  function validate(t){
    const ids=new Set(),orderIds=new Set(),recorded=new Set();
    check(t.members===undefined||Array.isArray(t.members)&&t.members.length<=50);
    for(const m of members(t)){
      check(m&&validId(m.id)&&!ids.has(m.id));ids.add(m.id);
      check(str(m.name,32)&&m.name.trim()&&str(m.taste,120)&&validCents(m.budget));
      check((m.from===''||validDay(m.from))&&(m.to===''||validDay(m.to))&&(!m.from||!m.to||m.from<=m.to));
    }
    check(t.orders===undefined||Array.isArray(t.orders)&&t.orders.length<=500);
    for(const o of orders(t)){
      check(o&&validId(o.id)&&!orderIds.has(o.id));orderIds.add(o.id);
      check(typeof o.kind==='string'&&Object.keys(kinds).includes(o.kind)&&typeof o.status==='string'&&Object.keys(labels).includes(o.status));
      check(str(o.name,80)&&o.name.trim()&&str(o.note,300)&&validDay(o.date));
      check(o.time===''||str(o.time,5)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(o.time));
      check(o.remind===''||validDay(o.remind)&&o.remind<=o.date);
      check(o.cents===null||validCents(o.cents));
      for(const key of ['from','to','city'])if(o[key]!==undefined)check(str(o[key],key==='city'?32:64));
      if(o.source!==undefined)check(['scan','text','manual'].includes(o.source));
      if(o.provider!==undefined)check(['','rail','ctrip'].includes(o.provider));
      if(o.amountKind!==undefined)check(['','paid','due','total','face','manual'].includes(o.amountKind));
      if(o.endDate!==undefined)check(o.endDate===''||validDay(o.endDate)&&o.endDate>=o.date);
      if(o.endTime!==undefined)check(o.endTime===''||str(o.endTime,5)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(o.endTime));
      check(!o.time||!o.endTime||o.endDate>o.date||o.endTime>=o.time);
      check(o.kind!=='stay'||!o.endTime||o.endDate);
    }
    for(const e of t.expenses){
      if(e.orderId!==undefined){
        check(orderIds.has(e.orderId)&&!recorded.has(e.orderId));
        recorded.add(e.orderId);
      }
      if(e.payer===undefined&&e.participants===undefined)continue;
      check(ids.has(e.payer)&&Array.isArray(e.participants)&&e.participants.length>0&&e.participants.length<=ids.size);
      check(e.participants.every(p=>ids.has(p))&&new Set(e.participants).size===e.participants.length);
    }
  }
  function parseCents(s){
    check(/^\d+(?:\.\d{1,2})?$/.test(s),'金额请用数字填写，最多两位小数。');
    const [whole,part='']=s.split('.');
    const n=Number(whole)*100+Number(part.padEnd(2,'0'));
    check(validCents(n),'单笔金额不能超过 1000 万元。');
    return n;
  }
  // 只按已指定的付款人和参与者分摊。付款人可以只垫付，不必参与分摊。
  function settle(t){
    const rows=members(t).map(m=>({id:m.id,paid:0,due:0})),accounts=new Map(rows.map(r=>[r.id,r]));
    let total=0,unassigned=0,unassignedCount=0;
    for(const e of t.expenses){
      total+=e.cents;
      if(!e.payer){unassigned+=e.cents;unassignedCount++;continue;}
      accounts.get(e.payer).paid+=e.cents;
      const n=e.participants.length,q=Math.floor(e.cents/n),r=e.cents%n;
      e.participants.forEach((id,i)=>accounts.get(id).due+=q+(i<r?1:0));
    }
    const receive=[],pay=[],transfers=[];
    for(const row of rows){
      row.balance=row.paid-row.due;
      if(row.balance)(row.balance>0?receive:pay).push({id:row.id,left:Math.abs(row.balance)});
    }
    receive.sort((a,b)=>b.left-a.left);pay.sort((a,b)=>b.left-a.left);
    let j=0;
    for(const from of pay)while(from.left>0){
      const to=receive[j],cents=Math.min(from.left,to.left);
      transfers.push({from:from.id,to:to.id,cents});
      from.left-=cents;to.left-=cents;if(!to.left)j++;
    }
    return {total,unassigned,unassignedCount,rows,transfers};
  }
  let section='ldPeople';
  const tabs=[['ldPeople','同伴'],['ldMoney','分账'],['ldOrders','订单']];
  function view(){
    const t=trip();
    return `<section class="single ld">
      <div class="ldHeading"><b>${h(t.name)}</b><small>${pretty(t.date)}出发 · ${t.days.length} 天</small></div>
      <div class="segments">${tabs.map(([k,l])=>btn(k,l,'','segment'+(section===k?' on':''))).join('')}</div>
      ${section==='ldPeople'?peopleView(t):section==='ldMoney'?moneyView(t):ordersView(t)}
    </section>`;
  }
  const hero=(title,subtitle,verb,label)=>`<section class="ldHero"><small>${title}</small><strong>${subtitle}</strong>
    ${btn(verb,label,'plus','primary')}</section>`;
  function peopleView(t){
    const ms=members(t),last=J.dateAt(t.date,t.days.length-1);
    const start=ms.reduce((v,m)=>m.from&&m.from>v?m.from:v,t.date);
    const end=ms.reduce((v,m)=>m.to&&m.to<v?m.to:v,last);
    const overlap=start>end?'没有重合日期':pretty(start)+(start===end?'':' 至 '+pretty(end));
    const limited=ms.filter(m=>m.from&&m.from>t.date||m.to&&m.to<last);
    const stats=settle(t);
    return hero(ms.length?'行程内共同可用 · '+ms.length+' 人':'同伴与时间',''+(ms.length?overlap:'谁一起去？'),'ldPerson','添加同伴')+
      (ms.length?`<p class="hint">未填日期按不限计算。${limited.length?'有 '+limited.length+' 人无法参加全程，请协调时间。':'已填的时间均可覆盖本次行程。'}</p>`:
       '<p>把自己也加进来，记下每个人能出行的日期、预算和偏好。这里只需昵称。</p>')+
      (ms.length?`<div class="card menu">${ms.map((m,i)=>{
        const amount=stats.rows[i].due;
        const span=m.from&&m.to?m.from+' 至 '+m.to:m.from?m.from+' 起':m.to?'截至 '+m.to:'日期不限';
        const cost=m.budget?'预算 '+money(m.budget)+(amount>m.budget?' · 超出 '+money(amount-m.budget):''):'未填预算';
        return `<button class="row" data-a="ldPerson" data-i="${h(m.id)}">
          <span class="ldAvatar">${h(Array.from(m.name.trim())[0])}</span><span class="expand"><b>${h(m.name)}</b>${limited.includes(m)?'<em>日期冲突</em>':''}
          <small>${span}</small><small>${cost}${amount?' · 分摊 '+money(amount):''}</small>${m.taste?'<small>'+h(m.taste)+'</small>':''}</span>${icon('edit',16)}</button>`;
      }).join('')}</div>`:'')+
      `<div class="card menu">${row('ldMoney','一起分账','scale',stats.unassignedCount?stats.unassignedCount+' 笔待分摊':'账本合计 '+money(stats.total))}${row('ldOrders','交通、住宿和门票','bag',orders(t).filter(active).length+' 笔待出行记录')}</div>`;
  }
  const decimal=n=>n===null?'':(n/100).toFixed(2);
  const amountField=(name,n,placeholder='')=>field('ldAmount',name,decimal(n),'text','inputmode="decimal" maxlength="14" placeholder="'+placeholder+'"');
  const dateField=(id,name,value)=>field(id,name,value,'date','min="1900-01-01" max="9999-12-31"');
  function personForm(t,id){
    const m=members(t).find(m=>m.id===id);
    check(!id||m);check(m||members(t).length<50,'同一行程最多 50 位同伴。');
    show(m?'同伴资料':'添加同伴',
      input('ldName','昵称',m?.name||'',32)+
      `<div class="pair ldDates">${dateField('ldFrom','最早出发',m?.from||'')}${dateField('ldTo','最晚返回',m?.to||'')}</div>`+
      amountField('个人预算（元）',m?.budget||null,'选填')+input('ldTaste','个人偏好（选填）',m?.taste||'',120)+
      '<p class="hint">日期可留空。昵称和预算只在本机管理，导出备份会包含这些资料。</p>',
      (m?btn('ldRemovePerson','移除','','danger',m.id):'')+okBtn('ldSavePerson','保存',id));
  }
  function savePerson(t,id){
    const m={id:id||J.uid(),name:val('ldName'),from:val('ldFrom'),to:val('ldTo'),budget:parseCents(val('ldAmount')||'0'),taste:val('ldTaste')};
    check(m.name,'请输入昵称。');
    check(!members(t).some(p=>p.id!==id&&p.name.trim()===m.name),'昵称重复，请加上能区分同伴的字。');
    check(!m.from||!m.to||m.from<=m.to,'最晚返回不能早于最早出发。');
    const old=members(t).find(p=>p.id===id);
    check(!id||old);
    act(()=>{if(old)Object.assign(old,m);else(t.members||(t.members=[])).push(m);},'同伴资料已保存');
  }
  function memberName(t,id){
    const ms=members(t),m=ms.find(x=>x.id===id);
    return m.name+(ms.some(x=>x!==m&&x.name===m.name)?' · '+(ms.indexOf(m)+1):'');
  }
  function moneyView(t){
    const result=settle(t),ms=members(t);
    const balance=t.budget-result.total;
    const name=id=>h(memberName(t,id));
    let html=hero('全程已记支出',money(result.total),'ldExpense','记一笔')+
      `<div class="between"><small>${t.budget?'预算 '+money(t.budget)+' · '+(balance<0?'超出 ':'剩余 ')+money(Math.abs(balance)):'未设置旅行总预算'}</small>${btn('budget','总预算','edit','mini plain')}</div>`;
    html+=Cashbook.tools();
    if(result.unassignedCount)html+=`<div class="ldNotice">${result.unassignedCount} 笔共 ${money(result.unassigned)} 待分摊。点击下方账目补充付款人和参与者后计入结算。</div>`;
    if(!ms.length)html+=row('ldPeople','先添加同伴','person','添加自己和同行的人，按每一笔支出分别分摊');
    else {
      html+=`<div class="card"><h3>结算建议</h3>${result.transfers.map(r=>`<div class="ldTransfer"><span>${name(r.from)}</span>${icon('arrow',17)}<span>${name(r.to)}</span><b>${money(r.cents)}</b></div>`).join('')||'<p>'+(result.total===result.unassigned?'还没有指定分摊的账目。':'已分摊的账目无需互相补款。')+'</p>'}
        <small>只计算已分摊的支出，不会自动转账。</small>
        <details><summary>查看每人垫付与分摊</summary>${result.rows.map(r=>`<div class="ldAmounts"><b>${name(r.id)}</b><small>垫付 ${money(r.paid)} · 分摊 ${money(r.due)}</small></div>`).join('')}</details>
      </div>`;
    }
    return html+`<div class="card menu"><h3>账目明细 · ${t.expenses.length}</h3>${t.expenses.map((e,n)=>Cashbook.line(e,n,(e.payer?' · '+name(e.payer)+' 付 · '+e.participants.length+' 人分摊':' · 待分摊')+(e.orderId?' · 关联订单':''))).reverse().join('')||'<p>行囊中的账目也会显示在这里。</p>'}</div>`;
  }
  const findOrder=(t,id)=>orders(t).find(o=>o.id===id);
  const recorded=(t,id)=>t.expenses.findIndex(e=>e.orderId===id);
  function expenseForm(t,index,orderId='',preset=null){
    const ms=members(t),e=index===''?null:t.expenses[Number(index)],o=orderId?findOrder(t,orderId):null;
    check(index===''||e);check(!orderId||o&&inTrip(t,o.date)&&o.status!=='cancelled'&&recorded(t,o.id)===-1,'该订单已记账、已取消或日期在行程之外。');
    const dayNo=o?t.days.findIndex((_,d)=>J.dateAt(t.date,d)===o.date):e?e.day:db.day;
    const split=ms.length?select('ldPayer','谁先付的钱？',[['','暂不分摊'],...ms.map(m=>[m.id,memberName(t,m.id)])],e?.payer||'')+
      `<fieldset class="ldShares"><legend>哪些人分摊？</legend>${ms.map((m,k)=>checkbox('ldSplit'+k,h(memberName(t,m.id)),e?.participants?e.participants.includes(m.id):true)).join('')}</fieldset>
      <p class="hint">选择付款人才开始分摊。按勾选人员均分，余下的分币按名单顺序依次分配。</p>`:
      '<p class="hint">暂无同伴。先记账，之后可补充分摊。</p>';
    show(o?'将实付金额记入账本':e?'编辑账目':'记一笔',
      input('ldName','用途',e?e.name:o?o.name:preset?.name||'',120)+
      `<div class="pair ldDates">${amountField('金额（元）',e?e.cents:o?o.cents:preset?.cents??null)}${select('ldDay','日期',t.days.map((_,k)=>[k,date(k)]),dayNo)}</div>`+
      Cashbook.extra(e||preset||(o?{source:o.kind==='train'?'train':'other',paid:o.date,category:Receipts.category(o.name,o.kind)}:{}))+
      ((o||e?.orderId)?'<p class="hint">已关联订单。请核对实际支出，账本和订单金额分别保存，不会发起扣款。</p>':'')+split,
      (e?btn('delExpense','删除','','danger',index):'')+okBtn('ldSaveExpense','保存账目',o?'order:'+o.id:index));
  }
  function saveExpense(t,arg){
    const order=arg.startsWith('order:')?findOrder(t,arg.slice(6)):null;
    const old=arg&&!order?t.expenses[Number(arg)]:null;
    check(!arg||old||order&&recorded(t,order.id)<0);
    const e={name:val('ldName'),day:Number(val('ldDay')),cents:parseCents(val('ldAmount')),...Cashbook.fields(),via:old?.via||'manual'};
    check(e.name&&e.cents>0,'请填写用途和正数金额。');
    check(old||t.expenses.length<3000,'账本最多 3000 笔。');
    if(order||old?.orderId)e.orderId=order?.id||old.orderId;
    if($('ldPayer')&&val('ldPayer')){
      e.payer=val('ldPayer');
      e.participants=members(t).filter((m,k)=>$('ldSplit'+k).checked).map(m=>m.id);
      check(e.participants.length,'请勾选至少一位参与者。');
    }
    act(()=>{Cashbook.saveTemplate(e);if(old)t.expenses[Number(arg)]=e;else t.expenses.push(e);},'已保存到账本');
  }
  function ordersView(t){
    const sorted=orders(t).slice().sort((a,b)=>Number(active(b))-Number(active(a))||byTime(a,b));
    const today=J.dateAt(),alerts=reminders(t,today);
    return hero('本机登记 · 待确认 '+sorted.filter(o=>o.status==='pending').length+' 笔',sorted.filter(active).length+' 笔待出行记录','ldOrder','登记订单')+
      `<div class="duo">${btn('ordScan','识别截图','scan','tint grow')+btn('fareMenu','查价 / 支付','external','light grow')}</div>
      <p class="hint">仅在本机登记。查看单笔订单可核对平台价格、登记已付费用。</p>
      ${alerts.length?`<div class="ldNotice">${icon('bell',16)} 请核对 ${alerts.length} 笔订单，查看下方「需核对」标记。</div>`:''}
      <div class="card menu">${sorted.map(o=>`<button class="row" data-a="ldOrder" data-i="${h(o.id)}">
        <span class="ldType">${icon(({train:'route',flight:'compass',ride:'car',stay:'home',ticket:'date',meal:'clock',other:'bag'})[o.kind],21)}</span>
        <span class="expand"><b>${h(o.name)}</b>${active(o)&&!inTrip(t,o.date)?'<em>行程外</em>':''}${o.remind&&o.remind<=today&&o.date>=today&&active(o)?'<em>需核对</em>':''}
        <small>${kinds[o.kind]} · ${o.date} ${o.time}</small>
        <small>${labels[o.status]}${o.cents!==null?' · '+h(Fares.amount(o)):''}${recorded(t,o.id)>=0?' · 已记账':''}</small></span>${icon('chevron',16)}</button>`).join('')||'<p>登记车次、航班、住宿、餐厅或景区预约，按出行日期整理。</p>'}</div>`;
  }
  function orderForm(t,id){
    const o=findOrder(t,id);
    check(!id||o);check(o||orders(t).length<500,'每个行程最多 500 笔订单。');
    const linked=id?recorded(t,id):-1;
    const options=Object.entries(labels).filter(([key])=>key!=='cancelled'||o?.status==='cancelled');
    const extra=linked>=0?btn('ldExpense','查看已记账金额 '+money(t.expenses[linked].cents),'scale','tint full',linked):
      !o||o.status==='cancelled'?'':inTrip(t,o.date)?btn('ldRecord','按已保存订单记账','plus','tint full',id):
      '<p class="ldNotice">订单日期在行程外，请核对票面日期后再记账。</p>';
    show(o?'订单记录':'登记订单',
      (o?Fares.entry(o):'')+(o&&extra?extra+'<small>如有修改，请先保存再转到账本。</small>':'')+
      `<div class="pair">${select('ldKind','类型',Object.entries(kinds),o?.kind||'train')}${select('ldStatus','状态',options,o?.status||'pending')}</div>`+
      input('ldName','名称或车次',o?.name||'',80)+
      (db.trips.filter(t=>!t.trash).length>1&&linked<0?select('ldTrip','所属行程',db.trips.filter(t=>!t.trash).map(t=>[t.uid,t.name+' · '+t.date]),t.uid):'<small>所属行程 · '+h(t.name)+(linked<0?'':'（已记账，不可直接移动）')+'</small>')+
      `<div class="pair ldDates">${dateField('ldDate','出行或入住日期',o?.date||date(db.day))}${time('ldTime','时间（选填）',o?.time||'')}
      ${amountField('金额（元）',o?.cents??null,'选填')}${dateField('ldRemind','提醒日期（选填）',o?.remind||'')}</div>`+
      `<details class="orderMore" ${o?.source==='scan'||o?.source==='text'||o?.endDate||o?.from?'open':''}><summary>到达、退房与金额来源</summary>
      <div class="pair ldDates">${input('ldFrom','出发地',o?.from||'')}${input('ldTo','到达地',o?.to||'')}
        ${dateField('ldEnd','结束或退房日期',o?.endDate||'')}${time('ldEndTime','到达或退房时间',o?.endTime||'')}
        ${select('ldAmountKind','金额类型',[['','待核对'],...Object.entries(Fares.tags)],o?.amountKind??'manual')}
        ${select('ldProvider','原平台',[['','其他或未知'],...Object.entries(Fares.providers)],o?.provider||'')}</div></details>
      <small>在提醒中心启用后按手机时区提醒。未填时间不发时刻提醒，可另选核对日。变更行程不会改动平台订单。</small>
      <label>备注（选填）<textarea id="ldNote" rows="3" maxlength="300" placeholder="取票方式、入住要求、退改期限…">${h(o?.note||'')}</textarea></label>
      <small>请勿录入证件号、手机号、完整订单号或付款凭据。备份会包含此记录。</small>`+
      (o&&active(o)?btn('ldCancel','标为已取消','','danger full',o.id):''),
      (o?btn('ldRemoveOrder','删除','','danger',o.id):'')+okBtn('ldSaveOrder','保存记录',id));
  }
  function saveOrder(t,id){
    const o=findOrder(t,id);
    check(!id||o);
    const data={id:id||J.uid(),name:val('ldName'),date:val('ldDate'),time:val('ldTime'),kind:val('ldKind'),
      from:val('ldFrom'),to:val('ldTo'),endDate:val('ldEnd'),endTime:val('ldEndTime'),source:o?.source||'manual',
      amountKind:val('ldAmount')?val('ldAmountKind'):'',provider:val('ldProvider'),status:val('ldStatus'),note:val('ldNote'),remind:val('ldRemind'),cents:val('ldAmount')?parseCents(val('ldAmount')):null};
    check(data.status!=='cancelled'||o?.status==='cancelled','取消需要单独确认。');
    check(data.name&&validDay(data.date),'请填写订单名称和有效日期。');
    check(!data.remind||data.remind<=data.date,'提醒日期不能晚于使用日期。');
    check(!data.endDate||validDay(data.endDate)&&data.endDate>=data.date,'请检查结束日期。');
    check(!data.time||!data.endTime||data.endDate>data.date||data.endTime>=data.time,'跨天请填写结束日期。');
    check(data.kind!=='stay'||!data.endTime||data.endDate,'请补充离店日期。');
    const dest=$('ldTrip')?db.trips.find(x=>x.uid===val('ldTrip')&&!x.trash):t;
    check(dest&&(!o||dest===t||recorded(t,o.id)<0),'无法移动已记账的订单。');
    check(!o||t===dest||!findOrder(dest,o.id),'该行程中已存在此订单。');
    act(()=>{
      if(t!==dest&&o)t.orders=t.orders.filter(x=>x!==o);
      if(o&&dest===t)Object.assign(o,data);
      else(dest.orders||(dest.orders=[])).push({...o,...data});
      if(dest!==t){db.active=dest.uid;db.day=Math.max(0,dest.days.findIndex((_,i)=>J.dateAt(dest.date,i)===data.date));}
    },'已保存到本机，平台订单不变');
  }
  function action(a,i='',el){
    const t=trip();
    check(t,'请先选择行程。');
    if(a==='ldOpen'||tabs.some(([k])=>k===a)){
      close();section=a==='ldOpen'?'ldPeople':a;tab='ledger';return render(true);
    }
    const m=members(t).find(x=>x.id===i),o=findOrder(t,i);
    switch(a){
      case 'ldPerson':return personForm(t,i);
      case 'ldSavePerson':return savePerson(t,i);
      case 'ldRemovePerson':case 'ldRemovePersonYes':
        check(m);check(!t.expenses.some(e=>e.payer===i||e.participants?.includes(i)),'这位同伴关联了账目，请先修改付款人和分摊人员。');
        if(a==='ldRemovePerson')return confirmBox('移除同伴','从本次行程移除「'+m.name+'」？','ldRemovePersonYes',i,'确认移除');
        return act(()=>{t.members=t.members.filter(p=>p!==m);},'已移除同伴');
      case 'ldExpense':return expenseForm(t,i);
      case 'ldSaveExpense':return saveExpense(t,i);
      case 'ldRecord':return expenseForm(t,'',i);
      case 'ldOrder':return orderForm(t,i);
      case 'ldSaveOrder':return saveOrder(t,i);
      case 'ldCancel':case 'ldCancelYes':
        check(o&&active(o));
        if(a==='ldCancel')return confirmBox('仅标记本机记录','确认已在原平台取消「'+o.name+'」（'+o.date+'）？将忽略未保存的编辑。这里只登记结果，不会发起退订、退款或改动账本。','ldCancelYes',i,'已核对并标记');
        return act(()=>{o.status='cancelled';},'本机记录已标为取消');
      case 'ldRemoveOrder':case 'ldRemoveOrderYes':
        check(o);
        if(a==='ldRemoveOrder')return confirmBox('删除本机订单记录','删除「'+o.name+'」（'+o.date+'）？账本保留，平台订单不变。','ldRemoveOrderYes',i,'确认删除');
        return act(()=>{
          const index=recorded(t,i);if(index>=0)delete t.expenses[index].orderId;
          t.orders=t.orders.filter(x=>x!==o);
        },'已删除本机记录');
    }
  }
  return {view,action,validate,ordersOn,reminders,settle,parseCents,expenseForm};
})();
