'use strict';
// Deliberately independent of the chat / order / quotation import paths.
// Only user-checked, typed fields reach Ledger; OCR text and model responses stay transient.
const Cashbook = (() => {
  const R=Receipts, src=R.sources, inside=(t,stamp)=>stamp>=t.date&&stamp<=J.dateAt(t.date,t.days.length-1);
  const sourceList=Object.entries(src);
  const icons={'餐饮':'utensils','交通':'train','住宿':'hotel','门票':'ticket','购物':'basket','娱乐':'drama','其他':'receipt'};
  const preset=(q='')=>`<div class="cbTags">${R.categories.map(x=>btn('cbCategory',x,'','mini'+(x===q?' primary':' light'),x)).join('')}</div>`;
  const templates=()=>db.billTemplates||[];
  const limits={category:16,source:16,paid:10,note:180,key:20,value:80};
  const glyph=e=>Object.prototype.hasOwnProperty.call(icons,e.category)?icons[e.category]:'receipt';
  const channels={'alipay':'支付宝','wechat':'微信支付'};
  function valid(e){
    const ok=Object.keys(limits).every(k=>e[k]===undefined||typeof e[k]==='string'&&e[k].length<=limits[k]);
    return ok&&(!e.source||Object.prototype.hasOwnProperty.call(src,e.source))
      &&(!e.paid||/^\d{4}-\d\d-\d\d$/.test(e.paid)&&R.day(e.paid)===e.paid)
      &&(e.via===undefined||['local','vision','table','manual'].includes(e.via));
  }
  function validateTemplates(items){
    if(!Array.isArray(items)||items.length>24||!items.every(o=>o&&valid(o)&&typeof o.name==='string'&&o.name.trim()&&o.name.length<=120
      &&(o.cents===null||Number.isInteger(o.cents)&&o.cents>0&&o.cents<=1e9)))throw Error('自定义记账模板格式不正确。');
  }
  const tMeta=e=>[e.paid||'',e.category,e.source&&e.source!=='custom'?src[e.source]:'',e.via==='vision'?'AI 核对':''].filter(Boolean).map(h).join(' · ');
  function line(e,i,details=''){
    return `<button class="row cbEntry" data-a="ldExpense" data-i="${i}">
    ${icon(glyph(e),20)}<span class="expand"><b>${h(e.name)}</b><small>${tMeta(e)||'第 '+(e.day+1)+' 天 · '+date(e.day)}${details}</small>
    ${e.key&&e.value?`<small>${h(e.key)}：${h(e.value)}</small>`:''}</span><strong>${money(e.cents)}</strong>${icon('chevron',15)}</button>`;
  }
  function tools(){
    return `<section class="cbTools" aria-label="识别账单">
      <div class="cbIntro"><div><h3>识别账单</h3><small>支付宝、微信、发票与车票</small></div>${iconBtn('cbHelp','info','','识别说明')}</div>
      <div class="cbGrid">${[['camera','拍照','camera'],['photos','选图','imagePlus'],['files','文件','fileText'],['paste','文字','paste']].map(([i,text,k])=>btn('cbPick',text,k,'cbTool light',i)).join('')}</div>
      <div class="cbExtra">${btn('cbDIY','自定义账单','edit','plain mini')}${btn('cbPick','AI 识图','spark','plain mini','vision')}</div>
    </section>`;
  }
  function help(){
    show('识别账单',`<div class="cbHelp">
      <h3>相册、拍照或发票</h3><p>可选 1–8 张图，包含支付宝与微信支付明细、铁路车票、餐饮和购物小票等。发票优先读取价税合计。照片尽量正拍，保留标题、商户、金额和日期。</p>
      <h3>手机本机处理</h3><p>支持一份 PDF（最多 6 页）或导出的 CSV、XLSX。表格需包含日期、用途或商户、金额。仅导入首张识别成功的工作表，不读取账号及订单号作为记账字段。请先自行解压或解密，无须提供支付密码。</p>
      <h3>用 AI 补充识别</h3><p>先拍摄或选择单笔凭证，在核对页点「用 AI 识别」。仅在原生预览中确认后向小米 MiMo 发送这一张压缩图，不发送整个账单文件。建议先遮住个人信息，调用可能产生模型费用。</p>
      <h3>核对再保存</h3><p>只记人民币支出。退款、收款与未付款不进入分摊；发票、票面价或收据不代表已付，请自行核实。不会自动记账或发起支付。</p></div>`,okBtn('close','知道了'));
  }
  function extra(e={},simple=false){
    const category=e.category||'';
    return `<div class="cbFields">
      ${input('cbCategory','分类（可自定义）',category,16)}${preset(category)}
      <div class="pair ldDates">${select('cbSource','凭证来源',sourceList,e.source||'custom')}${field('cbPaid','交易日期（选填）',e.paid||e.date||'','date','min="1900-01-01" max="2199-12-31"')}</div>
      <details class="cbDetails" ${e.key||e.value||e.note?'open':''}><summary>备注与自定义字段 ${icon('down',16)}</summary>
        ${input('cbNote','备注',e.note||'',180)}
        <div class="pair ldDates">${input('cbKey','字段名称',e.key||'',20)}${input('cbValue','字段内容',e.value||'',80)}</div>
      </details>
      ${simple?'':checkbox('cbTemplate','另存为常用模板',false)}
    </div>`;
  }
  function fields(){
    const info={category:val('cbCategory')||'其他',source:val('cbSource')};
    for(const [k,id]of [['paid','cbPaid'],['note','cbNote'],['key','cbKey'],['value','cbValue']])if(val(id))info[k]=val(id);
    requireThat(!!info.key===!!info.value,'自定义字段的名称和内容请一起填写，或都留空。');
    requireThat(valid(info),'请核对交易日期和分类。');
    return info;
  }
  function saveTemplate(e){
    if(!$('cbTemplate')?.checked)return;
    const {name,cents,category,source,key}=e;
    const template={name,cents,category,source};
    if(key)template.key=key;
    const list=templates().filter(r=>r.name!==name);
    requireThat(list.length<24,'已存 24 个模板，请先移除不再使用的模板。');
    db.billTemplates=[template,...list];
  }
  function diy(){
    show('自定义账单',`<p class="hint">自己起名、定分类、加字段。常用模板只保留名称、金额、分类、凭证来源和字段名，填好仍需核对保存。</p>
      <div class="cbTemplates">${templates().map((t,i)=>`<div class="cbTemplate">${btn('cbUse',`<span><b>${h(t.name)}</b><small>${h(t.category)} · ${money(t.cents)}</small></span>`,glyph(t),'plain',i)}${iconBtn('cbRemove','delete',i,'移除这个模板')}</div>`).join('')}</div>
      <div class="card menu">${row('cbPick','从个人账单文字提取','paste','用名称和金额逐行整理','custom')}</div>`,okBtn('ldExpense','新记一笔'));
  }
  function pick(mode){
    if(mode==='files')return show('选择账单文件',`<div class="card menu">
      ${row('cbPick','导入账单明细','table','支付宝、微信及个人 CSV 或 XLSX · 8 MB 内','table')}
      ${row('cbPick','识别 PDF 发票','fileText','电子发票、电子客票等 · 12 MB 内，最多 6 页','pdf')}</div>
      <p class="hint">请先在本机解压、解密。只读你选择的文件，不需要登录支付账户。文件和交易流水号不写入账本。</p>`);
    if(mode==='vision')return show('AI 识别照片',`<div class="card menu">${row('cbPick','拍一张凭证','camera','打开系统相机，原图只在本机暂存','camera')+row('cbPick','从相册选择','imagePlus','选择单笔凭证照片或截图','photos')}</div><p class="hint">先在本机识别，再点「用 AI 识别」预览并遮挡隐私。你明确同意后才发送这张图片到小米。</p>`);
    if(mode==='paste'||mode==='custom')return paste('',mode==='custom');
    if(['pdf','table','camera','photos'].includes(mode))return Host.billPick(mode);
  }
  function paste(text='',custom=false){
    show('从文字识别',`<label>账单文字<textarea id="cbText" maxlength="20000" rows="8" placeholder="粘贴账单详情或小票文字，不需要流水号、密码或验证码">${h(text)}</textarea></label>
      ${select('cbMode','类型',[['','自动识别'],...sourceList],custom?'custom':'')}
      <p class="hint">自定义账单每行一项，名称和金额用空格或冒号隔开。多张独立凭证可用单独一行 --- 分隔。仅在本机提取。</p>`,okBtn('cbParse','识别并核对'));
  }
  let draft=null,reviewIdx=-1;
  function reset(){
    if(draft?.id)Host.billForget?.(draft.id);
    draft=null;reviewIdx=-1;
  }
  function fresh(id=0){
    reset();draft={id,trip:trip()?.uid,rows:[],pages:[],scope:'all',page:0,table:false,skipped:0,thinking:-1};
  }
  function screen(title,body,footer=''){
    show(title,`<div id="cbActive">${body}</div>`,footer);
  }
  function rowsFrom(text,hint=''){
    const rows=R.parse(text,trip().date,hint);
    requireThat(rows.length,'请粘贴账单明细。');fresh();
    draft.rows=rows;initRows();
  }
  const blocked=r=>!!r.issue;
  const info=r=>blocked(r)?R.issues[r.issue]||'不是已确认支出':r.warning||(r.duplicate?'疑似重复，需单独核对':r.outside?'不在行程日期内':!r.date?'交易日期未识别':'');
  function initRows(){
    const t=trip();
    requireThat(t&&draft&&t.uid===draft.trip,'请先选择要记账的行程。');
    const similar=new Map();
    const remember=e=>{if(!e.cents)return;const key=e.cents;const rows=similar.get(key)||[];rows.push(e);similar.set(key,rows);};
    for(const e of t.expenses)remember({...e,date:e.paid||J.dateAt(t.date,e.day)});
    draft.rows.forEach((r,n)=>{
      r.index=n;r.selected=false;
      r.duplicate=!r.issue&&R.duplicates(r,similar.get(r.cents)||[]);
      if(!r.issue)remember(r);
      r.outside=r.date&&!inside(t,r.date);
      r.day=r.date&&!r.outside?t.days.findIndex((_,k)=>J.dateAt(t.date,k)===r.date):db.day;
    });
    if(!draft.rows.length){reset();return show('没有可核对的账单','<p>请换一张清晰照片，或选择明细表格。</p>',okBtn('cbPick','粘贴文字','paste'));}
    if(draft.rows.length===1&&!blocked(draft.rows[0]))return edit(0);
    if(draft.table&&draft.rows.some(r=>inside(t,r.date)&&!blocked(r)))draft.scope='trip';
    list();
  }
  function approvable(r){
    return !r.issue&&(r.reviewed||r.cents>0&&r.name&&r.date&&!r.warning&&!r.outside&&!r.duplicate);
  }
  function visible(){
    return draft.rows.filter(r=>draft.scope==='all'||(draft.scope==='trip'&&inside(trip(),r.date)&&!blocked(r))||
      (draft.scope==='check'&&!blocked(r)&&!approvable(r))||draft.scope==='chosen'&&r.selected);
  }
  function list(){
    requireThat(draft?.trip===trip()?.uid,'请重新选择账单。');
    reviewIdx=-1;
    const shown=visible(),per=26,count=draft.rows.filter(r=>r.selected).length,
      max=Math.max(1,Math.ceil(shown.length/per));
    draft.page=Math.max(0,Math.min(draft.page,max-1));
    const page=shown.slice(draft.page*per,draft.page*per+per);
    const amount=draft.rows.reduce((n,r)=>n+(r.selected?r.cents:0),0);
    const filtered=draft.rows.filter(r=>r.issue).length;
    const tab=(label,k)=>btn('cbScope',label,'','mini '+(draft.scope===k?'primary':'light'),k);
    const heading=`<div class="cbReviewHeading"><small>${h(trip().name)} · 已选 ${count} 笔</small><strong>${money(amount)}</strong></div>`;
    screen('核对账单',heading+`<div class="cbTags">${tab('全部 '+draft.rows.length,'all')}${tab('行程内','trip')}${tab('待核对','check')}${tab('已选','chosen')}</div>
      <p class="hint">${filtered?'已拦下 '+filtered+' 条非支出或状态不明的记录。':''}${draft.skipped?'有 '+draft.skipped+' 行缺少有效字段。':''}勾选表示已核对；疑似重复、缺字段和跨日期的记录需要逐笔确认。</p>
      <div class="cbChoose">${btn('cbPagePick','勾选本页可记支出','check','mini plain')}${btn('cbClear','全部取消','','mini plain')}</div>
      <div class="cbReviewList">${page.map(r=>`<article class="cbItem">
        ${blocked(r)?`<span class="cbSkip">${icon('minus',18)}</span>`:
          btn(r.selected||approvable(r)?'cbToggle':'cbEdit',r.selected?icon('check',18):icon(approvable(r)?'plus':'edit',16),'','cbToggle sq '+(r.selected?'primary':'light'),r.index,r.selected?'取消选择':approvable(r)?'选择':'逐笔核对')}
        <button data-a="${r.issue?'cbWhy':'cbEdit'}" data-i="${r.index}" class="cbBill plain"><span><b>${h(r.name||src[r.source])}</b><strong>${r.cents?money(r.cents):'金额待核对'}</strong></span>
          <small>${h([r.date||'日期待核对',src[r.source],r.category].join(' · '))}</small>
          ${info(r)?`<small class="cbReason">${icon('info',13)}${h(info(r))}</small>`:''}</button></article>`).join('')||'<p>这一项还没有记录。</p>'}</div>
      ${max>1?`<div class="between">${btn('cbPage','上一页','back','mini light',-1)}<small>${draft.page+1} / ${max}</small>${btn('cbPage','下一页','chevron','mini light',1)}</div>`:''}
      <p class="hint">仅保存已勾选的人民币支出，之后可在分账中指定付款人和参与者。</p>`,
      count?okBtn('cbSave','确认记入 '+count+' 笔 · '+money(amount)):okBtn('close','不保存，退出'));
  }
  function edit(index){
    const r=draft?.rows[index],t=trip();
    requireThat(t&&t.uid===draft?.trip&&r&&!blocked(r),'请重新选择账单。');
    reviewIdx=index;
    const page=draft.pages[r.photo];
    const single=draft.rows.length===1;
    const must=r.duplicate||r.outside||!r.date||r.warning||r.ai;
    const note=[r.warning,r.duplicate?'与账本或本批其他账目相似，请确认不是同一笔。':'',
      r.outside?'交易在行程日期之外，请核对要归入哪一天。':!r.date?'没有识别到完整日期，请核对归属日。':'',
      r.ai?'AI 可能识别有误，请逐项核对。':''].filter(Boolean).join(' ');
    const cost=r.cents?(r.cents/100).toFixed(2):'';
    const ai=page?.preview&&page.count===1;
    screen('核对支出',`<div class="cbProof"><div>${icon(r.ai?'spark':'receipt',19)}<b>${h(src[r.source])} · ${r.ai?'AI 结果':'本机识别'}</b></div>
        ${page?.preview?btn('cbLook','原图','photo','mini light',r.photo):''}</div>
      ${ai?`<div class="cbAI">${btn('cbVision','用 AI 识别','spark','light mini',r.photo)}<small>可先遮挡信息，确认后发送</small></div>`:''}
      ${page?.error?`<p class="hint">${h(page.error)}</p>`:''}
      ${note?`<div class="cbWarning">${icon('alert',16)}<span>${h(note)}</span></div>`:''}
      <label>支出金额（人民币）<input id="cbAmount" inputmode="decimal" autocomplete="off" maxlength="13" placeholder="核对实际金额" value="${h(cost)}"></label>
      ${input('cbName','用途或商家',r.name,120)}
      ${select('cbDay','记入「'+h(t.name)+'」',t.days.map((_,k)=>[k,'第 '+(k+1)+' 天 · '+date(k)]),r.day)}
      ${extra(r,true)}
      ${must?checkbox('cbChecked','已核对凭证、归属日及金额，不会重复记账',false):''}
      <p class="hint">只保存上面的账单字段。不会保存图片、流水号或识别原文，凭证不等于付款证明。</p>`,
      (single?'':btn('cbBack','返回列表'))+okBtn('cbApply',single?'确认记入账本':'核对并勾选'));
  }
  function apply(){
    const r=draft?.rows[reviewIdx],t=trip();
    requireThat(r&&t&&t.uid===draft.trip&&!r.issue,'请重新选择账单。');
    requireThat(draft.thinking<0,'正在识别照片，请稍候。');
    const cents=Ledger.parseCents(val('cbAmount')),name=val('cbName'),day=num('cbDay');
    requireThat(cents>0&&name&&t.days[day],'请填写用途和实际支出金额。');
    const data=fields();
    const updated={...r,...data,date:data.paid||'',paid:data.paid||'',name,cents,day,note:data.note||'',key:data.key||'',value:data.value||''};
    const existing=[...t.expenses.map(e=>({...e,date:e.paid||J.dateAt(t.date,e.day)})),...draft.rows.filter(v=>v!==r&&v.selected)];
    const duplicate=R.duplicates(updated,existing);
    if(!$('cbChecked')&&(duplicate||updated.date&&!inside(t,updated.date))){
      Object.assign(r,updated,{duplicate,outside:updated.date&&!inside(t,updated.date)});
      edit(reviewIdx);toast('金额或日期变更，请再次核对。');return;
    }
    requireThat(!$('cbChecked')||$('cbChecked').checked,'请核对后勾选确认。');
    Object.assign(r,updated,{selected:true,reviewed:true,warning:'',duplicate:false,outside:false});
    if(draft.rows.length===1)save();else list();
  }
  function save(){
    const t=trip(),chosen=draft?.rows.filter(r=>r.selected);
    requireThat(t&&t.uid===draft?.trip&&chosen?.length&&chosen.every(approvable),'请先核对要记入的支出。');
    requireThat(t.expenses.length+chosen.length<=3000,'单个行程最多 3000 笔支出，请减少所选数量。');
    const added=chosen.map(r=>{
      const e={name:r.name,cents:r.cents,day:r.day,category:r.category,source:r.source,
        via:r.ai?'vision':draft.table?'table':'local'};
      if(r.date)e.paid=r.date;
      for(const k of ['note','key','value'])if(r[k])e[k]=r[k];
      requireThat(valid(e)&&e.name&&e.cents>0&&t.days[e.day],'请核对名称、金额和日期。');
      return e;
    });
    act(()=>{t.expenses.push(...added);},'已保存 '+added.length+' 笔到本机账本');
    if(tab!=='ledger'&&!(tab==='bag'&&bagTab==='money'))Ledger.action('ldMoney');
  }
  function event(event,payload){
    if(!trip()){
      if(event==='billStart')Host.billForget?.(Number(payload));
      return toast('请先创建或打开要记账的行程，再选择凭证。');
    }
    if(event==='billHint')return toast(payload);
    if(event==='billText')return paste(payload);
    if(event==='billStart'){
      fresh(Number(payload));
      return screen('识别账单',`<div class="cbReading">${icon('spin',24)}<b>正在本机读取</b><small>凭证不会自动上传或记账</small></div>`,btn('close','停止并退出','x','light grow'));
    }
    if(event==='billError'){
      if($('cbActive'))close();
      return toast(payload);
    }
    if(!draft||!$('cbActive')||draft.trip!==trip().uid)return;
    if(event==='billBatch'){
      const data=JSON.parse(payload);if(data.id!==draft.id)return;
      if(data.rows){
        draft.table=true;draft.skipped=data.skipped||0;
        draft.rows=R.fromTable(data.rows,trip().date);
      }else for(const [photo,p] of data.pages.entries()){
        const rows=R.parse(p.text,trip().date);
        if(!rows.length)rows.push({source:'other',name:'',category:'其他',issue:'',cents:null,date:'',warning:'请核对原图或用 AI 补充识别。'});
        draft.pages.push({preview:p.preview,error:p.error,count:rows.length});
        for(const row of rows)draft.rows.push({...row,photo});
      }
      return initRows();
    }
    const busy=(on)=>{
      const b=$('sheet').querySelector('[data-a="cbVision"]');if(!b)return;
      b.disabled=on;b.setAttribute('aria-busy',String(on));
      b.innerHTML=on?icon('spin',16)+'正在识别':icon('spark',16)+'用 AI 识别';
      for(const x of $('cbActive').querySelectorAll('input,select,textarea,button'))x.disabled=on;
    };
    if(event==='billThinking'){draft.thinking=Number(payload);busy(true);return;}
    if(event==='billVisionError'){draft.thinking=-1;busy(false);return toast(payload);}
    if(event==='billVision'){
      const data=JSON.parse(payload);
      if(data.id!==draft.id||data.index!==draft.thinking)return;
      draft.thinking=-1;busy(false);
      const r=draft.rows[reviewIdx];
      if(!r||r.photo!==data.index)return;
      const v=R.fromVision(data.text,r);
      if(!v)return toast('AI 未识别到单笔有效凭证，请手动核对。');
      if(v.issue){
        Object.assign(r,{issue:v.issue,selected:false});
        toast('AI 提示：'+R.issues[v.issue]+'，未记账。');return list();
      }
      const chosenDate=v.date||r.date;
      const day=trip().days.findIndex((_,i)=>date(i)===chosenDate);
      const repeated=R.duplicates({...v,date:chosenDate,name:v.name||r.name},trip().expenses.map(e=>({...e,date:e.paid||date(e.day)})).concat(draft.rows.filter(a=>a!==r)));
      // Model output is an editable suggestion, never a write. Preserve a local conflict.
      Object.assign(r,v,{name:v.name||r.name,date:v.date||r.date,day:day>=0?day:r.day,
        outside:!!chosenDate&&day<0,duplicate:r.duplicate||repeated,selected:false,reviewed:false});
      edit(reviewIdx);
    }
  }
  function action(a,i){
    const t=trip(),k=Number(i);
    requireThat(t,'请先选择行程。');
    switch(a){
      case 'cbHelp':return help();
      case 'cbPick':return pick(i);
      case 'cbDIY':return diy();
      case 'cbUse':return Ledger.expenseForm(t,'','',templates()[k]);
      case 'cbRemove':return confirmBox('移除模板','只移除常用模板，账本中保存的支出不会改变。','cbRemoveYes',i,'移除');
      case 'cbRemoveYes':act(()=>db.billTemplates.splice(k,1),'模板已移除');return diy();
      case 'cbCategory':
        $('cbCategory').value=i;
        for(const b of $('sheet').querySelectorAll('[data-a="cbCategory"]')){
          b.className='mini '+(b.dataset.i===i?'primary':'light');
          b.setAttribute('aria-pressed',String(b.dataset.i===i));
        }
        return;
      case 'cbParse':return rowsFrom(val('cbText'),val('cbMode'));
    }
    requireThat(draft&&t.uid===draft.trip,'核对已结束，请重新选择。');
    const r=draft.rows[k];
    switch(a){
      case 'cbWhy':
        if(draft.pages[r.photo]?.preview)return Host.billPreview(draft.id,r.photo,false);
        return toast((R.issues[r.issue]||'请检查原始账单')+'，未作为人民币支出。');
      case 'cbLook':case 'cbVision':return Host.billPreview(draft.id,k,a==='cbVision');
      case 'cbScope':draft.scope=i;draft.page=0;return list();
      case 'cbPage':draft.page+=k;return list();
      case 'cbEdit':return edit(k);
      case 'cbBack':requireThat(draft.thinking<0,'请等图片识别完成。');return list();
      case 'cbApply':return apply();
      case 'cbSave':return save();
      case 'cbClear':draft.rows.forEach(r=>r.selected=false);return list();
      case 'cbPagePick':visible().slice(draft.page*26,draft.page*26+26).filter(approvable).forEach(r=>r.selected=true);return list();
      case 'cbToggle':if(r&&approvable(r)){const scroll=$('sheet').querySelector('.scroll').scrollTop;r.selected=!r.selected;list();$('sheet').querySelector('.scroll').scrollTop=scroll;}return;
    }
  }
  return {action,event,tools,extra,fields,line,reset,saveTemplate,valid,validateTemplates};
})();

