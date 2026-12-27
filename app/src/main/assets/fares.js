'use strict';
// Read-only price references and explicit external handoff. No payment state callback.
const Fares=(()=>{
  const tags={paid:'票面实付',due:'票面应付',total:'订单总额',face:'票面价格',manual:'手填金额'};
  const providers={rail:'铁路 12306',ctrip:'携程'};
  const channels={rail:['火车票','train','铁路 12306'],flight:['机票','plane','携程机票'],hotel:['酒店','bed','携程酒店'],ticket:['景区门票','ticket','携程门票']};
  const kindKey={train:'rail',flight:'flight',stay:'hotel',ticket:'ticket'};
  const amount=o=>o.cents==null?'':(tags[o.amountKind]||'登记金额')+' '+money(o.cents);
  const col=code=>row('wkSite',channels[code][0]+'查价',channels[code][1],channels[code][2]+(code==='rail'?' · 打开手机 12306 购票':' · 到平台查看可售价格'),code);
  const quotes=r=>[['fare','公交方案'],['tolls','道路收费'],['taxi','打车预估']].filter(([k])=>Number.isSafeInteger(r[k])&&r[k]>0)
    .map(([k,l])=>l+' '+money(r[k])).join(' · ');
  function references(s){
    if(!Number.isSafeInteger(s.average)||s.average<=0)return '';
    return `<p class="fareNote">${icon('coin',18)} 高德人均参考 ${money(s.average)}<small>不是房价或门票报价，具体以预订平台为准。</small></p>`;
  }
  function entry(o){
    const c=kindKey[o.kind];
    if(!c||o.status==='cancelled'||o.status==='used')return '';
    return `<div class="fareNote"><div class="between"><b>${h(amount(o)||'未识别到金额')}</b>
      ${btn('fareOrder',o.status==='pending'&&o.amountKind!=='paid'?'查价 / 去支付':'核对平台订单','external','tint mini',o.id)}</div>
      <small>${h(providers[o.provider]||'请按原购买平台核对')} · 不读取支付结果</small></div>`;
  }
  function paymentRows(provider='',paid=false){
    const list=provider&&providers[provider]?[provider,...Object.keys(providers).filter(p=>p!==provider)]:Object.keys(providers);
    return '<div class="menu">'+list.map(p=>row('fareGo',providers[p]+(p==='rail'?' · 查看订单':' · 我的订单'),'external',
      paid?'在原平台核对订单，勿重复支付':'登录后在原平台选订单'+(p==='rail'?'核对未完成订单':'核价及支付'),p+'Orders')).join('')+
      row('farePaste','已有官方支付页链接','link','粘贴 12306 或携程订单 / 收银页链接')+'</div>';
  }
  function order(id){
    const o=trip()?.orders?.find(o=>o.id===id);
    requireThat(o&&kindKey[o.kind]&&['confirmed','pending'].includes(o.status),'请先保存并核对有效订单。');
    const paid=o.status==='confirmed'||o.amountKind==='paid';
    show('平台订单与价格',`<div class="fareSummary"><small>${h(o.date+' '+o.time)}</small><h3>${h(o.name)}</h3><b>${h(amount(o)||'价格以原平台为准')}</b>
      <small>${o.source==='scan'?'截图识别':o.source==='text'?'订单文字':'本机登记'} · 不是实时支付状态</small></div>
      <h3>${paid?'在原平台核对':'去原平台支付'}</h3>
      ${paymentRows(o.provider,paid)}
      ${col(kindKey[o.kind])}
      ${o.cents!=null&&db.outing?.options.length?'<div id="orderPriceRef" class="quoteTool"></div>':''}
      <p class="hint">行笺不收款、不代下单。打开平台订单中心不会携带本机订单或个人信息。请核对订单、金额和退改规则，已付勿重复支付。</p>`,okBtn('ldOrder','返回本机订单',id));
    const ref=$('orderPriceRef');
    if(ref)linkPrices(ref,[{tag:tags[o.amountKind]||'登记金额',cents:o.cents,unit:''}]);
  }

  // Extract explicitly-denominated RMB amounts only. No raw OCR line or arbitrary
  // label is carried over into the DOM, persistent storage, a URL or a prompt.
  function extract(text){
    const out=[],seen=new Set();
    const type=/(商务座|特等座|一等座|二等座|无座|硬座|硬卧|软卧|经济舱|公务舱|头等舱|成人票|学生票|儿童票|双人票|老人票|大床房|双床房|家庭房|含税总价|每晚均价|房价|票价|含税价|订单总额|实付金额|应付金额|订单金额|合计)/g;
    const lines=String(text||'').slice(0,16000).normalize('NFKC').replace(/(¥|人民币|CNY|RMB)[ \t]*\r?\n(?=\s*\d)/gi,'$1').split(/\r?\n/).slice(0,360);
    let prev='';
    for(const line of lines){
      const value=line.trim().replace(/[ \t]+/g,' ')
        .replace(/(实付|应付|订单)(?:全额|金颜|金額)(?=\s*[:=]?\s*(?:¥|人民币|CNY|RMB)\s*\d)/gi,'$1金额');
      let label=prev;prev='';
      if(!value||/订单号|证件|电话|号码|凭证|座位号|取票码|验证码|姓名|乘车人|联系人|手机号|(?:https?:\/\/|www\.)|HK[D$]|USD|EUR|JPY|GBP|TWD|THB|KRW|港币|美元|日元|日币|港元|韩元|英镑|欧元|泰铢|[$€£]|退改|违约|退款|优惠券|立减|已减|押金|积分|返现|补贴|已省|手续费|立省|定金|订金|划线价|原价/i.test(value))continue;
      const compact=value.replace(/\s/g,'');
      const single=compact.match(type);
      if(single?.length===1&&compact.length<=single[0].length+2)prev=single[0];
      const re=/((?:(?:人民币|RMB|CNY)\s*)?¥\s*|(?:人民币|RMB|CNY)\s*)?(\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.(\d{1,2}))?(?![\d.:%年月日时分折]|,\d|\/\d)(\s*元)?/gi;
      for(const m of value.matchAll(re)){
        if(!m[1]&&(!m[4]||/[\d.,]/.test(value[m.index-1]||'')))continue;
        const cents=Number(m[2].replace(/,/g,''))*100+Number((m[3]||'').padEnd(2,'0'));
        if(!Number.isSafeInteger(cents)||cents>1e7)continue;
        const start=m.index,before=value.slice(0,start).trim(),after=value.slice(m.index+m[0].length).trim();
        if(/[省减返券抵退补−-]$/.test(before)||/(?:优惠|折扣|抵扣|减免|优惠后|抵用|差价|税费|附加费|服务费|费率|折后减)[:：]?$/.test(before)||/^(?:优惠|红包|折|券|抵|立减|补贴|减|积分)/.test(after))continue;
        const near=before.replace(/\s/g,'').match(type)?.pop();
        const unit=(after.match(/^(?:起|\/人|\/张|\/晚|\/间夜|\/间|\/份|每晚)/)||[])[0]||'';
        const tag=near||label||'截图金额';
        const id=tag+'|'+cents+'|'+unit;
        if(!seen.has(id)){seen.add(id);out.push({cents,tag,unit});}
        if(out.length>=16)return out;
      }
    }
    return out;
  }
  // Only normalised amounts, labels and units live as long as the current sheet.
  // There is no price history, saved screenshot, deep link or auto-checkout.
  let priceTarget=null;
  const referencesByPicker=new WeakMap();
  function linkPrices(root,values){
    const choices=db.outing?.options||[];
    if(!choices.length){
      root.innerHTML='<small>在「周末一起去」添加目的地后，可以把报价填入参考预算。</small>';
      return;
    }
    root.innerHTML=select('priceDestination','作为周末出游的参考价',[['','选择目的地'],...choices.map((o,i)=>[i,(i+1)+' · '+o.city])],'')
      +btn('fareUse','带入参考花费','arrow','tint mini full');
    referencesByPicker.set($('priceDestination'),{choices:choices.slice(),values});
  }
  function usePrices(){
    const picker=$('priceDestination'),source=referencesByPicker.get(picker);
    requireThat(source&&/^[0-4]$/.test(picker.value),'请先选择周末目的地。');
    const i=picker.value;
    requireThat(db.outing?.options[i]&&source.choices[i]===db.outing.options[i],'候选目的地已变化，请重新选择。');
    Week.action('wkPrices',i);
    displayPrices($('priceResults'),source.values);
  }
  function convert(cents,copies,divisor){
    if(!Number.isSafeInteger(cents)||cents<0||cents>10000000||
       ![copies,divisor].every(n=>Number.isInteger(n)&&n>=1&&n<=99))throw Error('请核对价格，份数和均分数均为 1 至 99 的整数。');
    const value=Math.ceil(cents*copies/divisor);
    if(value>10000000)throw Error('每项参考价最多 10 万元。');
    return value;
  }
  function scanner(fields=[]){
    const link=fields.length?select('priceField','填入哪项参考价',[['','先选择一项'],...fields.map((label,k)=>[k,label])],''):'';
    return `<div class="quoteTool"><div class="between"><b>报价截图</b>${btn('fareScan','选择截图','scan','tint mini')}</div>
      <small>仅在本机提取人民币价格，不创建订单。请核对日期、人数、计价单位及是否为起价。</small>
      <div id="priceResults" aria-live="polite"></div><div id="priceFill" hidden>${link}
      ${fields.length?`<details class="quoteMath" id="quoteMath"><summary>按份数换算</summary>
        <div class="pair">${field('quoteQty','购买份数 ×',1,'number','min="1" max="99" inputmode="numeric"')}
        ${field('quoteSplit','均分份数 ÷',1,'number','min="1" max="99" inputmode="numeric"')}</div>
        <small>多间房按间数乘，多晚合计按晚数除。只按你填写的份数计算，不足一分向上取整。</small></details>
        <output id="quoteCalc" aria-live="polite"></output>
        <div class="duo">${btn('fareFill','填入参考价','','light mini grow')+btn('fareFill','加到现有价格','plus','tint mini grow','add')}</div>
        <small>只改本页输入框，核对后再保存。单程票不等于往返费用。</small>`:''}</div></div>`;
  }
  function scan(){
    const root=$('priceResults');
    requireThat(root&&typeof Host.pricePhoto==='function','请在新版安卓应用中选择报价截图。');
    requireThat(!priceTarget?.busy,'正在识别，请稍候。');
    priceTarget={root,busy:true};Host.pricePhoto();
  }
  function event(type,payload){
    if(type==='priceShared'){
      // A user-selected Android share from the platform can be received while
      // editing a budget. Keep those unsaved fields. Never put it in chat.
      if(!$('priceResults'))show('提取报价',scanner(),btn('close','关闭')+okBtn('fareMenu','查价与预订'));
      priceTarget={root:$('priceResults'),busy:true};
      return;
    }
    const target=priceTarget;
    if(!target?.root?.isConnected){priceTarget=null;return;}
    if(type==='priceReading'){
      target.root.setAttribute('aria-busy','true');
      target.root.innerHTML='<p class="hint">正在本机提取价格…</p>';
      $('priceFill').hidden=true;
      return;
    }
    priceTarget=null;
    if(target.root.getAttribute('aria-busy')==='true'){
      target.root.removeAttribute('aria-busy');target.root.innerHTML='';
    }
    if(type!=='priceText'){if(payload)toast(payload);return;}
    displayPrices(target.root,extract(payload));
  }
  function displayPrices(root,values){
    const fields=!!$('priceField'),fill=$('priceFill');
    fill.hidden=!values.length;
    if(!values.length){root.innerHTML='<p class="hint">未找到标明 ¥ 或元的可靠价格。可选更清晰的截图或直接查价。</p>';return;}
    const label=q=>q.tag+' · '+money(q.cents)+q.unit;
    root.innerHTML=fields?select('pricePick','选择要参考的金额',[['','暂不选用'],...values.map(q=>[q.cents,label(q)])],''):
      '<div class="quoteResults">'+values.map(q=>'<span>'+h(label(q))+'</span>').join('')+'</div>';
    root.insertAdjacentHTML('beforeend','<small>仅供核对，不是实时价格。关闭后清除候选价。</small>');
    if(fields){
      $('priceField').value='';
      resetMath();
      $('pricePick').onchange=preview;
      $('quoteQty').oninput=$('quoteSplit').oninput=preview;
    }else linkPrices(fill,values);
    root.closest('.quoteTool').scrollIntoView({block:'center'});
  }
  function resetMath(){
    $('quoteQty').value=$('quoteSplit').value='1';
    $('quoteMath').open=false;
    $('quoteCalc').textContent='';
  }
  function calculated(){
    const raw=val('pricePick'),qty=val('quoteQty'),divisor=val('quoteSplit');
    requireThat(raw!=='','请先选择要参考的金额。');
    requireThat([qty,divisor].every(x=>/^[1-9]\d?$/.test(x)),'份数和均分数均须为 1 至 99 的整数。');
    return convert(Number(raw),Number(qty),Number(divisor));
  }
  function preview(){
    const out=$('quoteCalc');
    if(!val('pricePick')){out.textContent='';return;}
    try{out.textContent=money(Number(val('pricePick')))+' × '+val('quoteQty')+' ÷ '+val('quoteSplit')+' = '+money(calculated());}
    catch(e){out.textContent=e.message;}
  }
  function fillQuote(add){
    const key=val('priceField');
    requireThat(val('pricePick')&&/^[0-3]$/.test(key),'请先选择参考金额和要填入的项目。');
    const target=$('wkCost'+key);
    const value=calculated()+(add?(Week.cents(target.value)||0):0);
    requireThat(Number.isSafeInteger(value)&&value>=0&&value<=1e7,'每项参考价最多 10 万元。');
    target.value=(value/100).toFixed(2);
    $('pricePick').value='';resetMath();
    target.scrollIntoView({block:'center'});toast('已填入 '+money(value)+'，核对后再保存。');
  }
  function tripPrices(){
    const t=trip(),items=(t?.orders||[]).filter(o=>kindKey[o.kind]&&o.cents!=null&&['confirmed','pending'].includes(o.status));
    if(!items.length)return '';
    const earliest=J.dateAt();
    const sorted=items.sort((a,b)=>Number(a.date<earliest)-Number(b.date<earliest)||a.date.localeCompare(b.date));
    return '<h3>'+h(t.name)+' · 已登记价格</h3><div class="menu">'+sorted.slice(0,5).map(o=>row('fareOrder',o.name+' · '+amount(o),channels[kindKey[o.kind]][1],o.date+' · '+(providers[o.provider]||'按原购买平台核对'),o.id)).join('')+
      '</div><p class="hint">显示最多 5 笔，来自已保存的订单，不代表实时支付状态。</p>';
  }
  function menu(){
    show('查价与预订',`<div class="menu">${row('mkOpen','在行笺内查价比选','layers','选择日期和人数，比较途牛报价','bundle')}</div>${tripPrices()}<h3>其他平台</h3><div class="menu">${Object.keys(channels).map(col).join('')}</div>
      ${scanner()}
      <h3>已经有订单？</h3>${paymentRows()}
      <p class="hint">行笺不收款、不保存付款链接。平台变价、余票、退改及支付状态以本人登录后的页面为准。可将截图导入，金额只在本机核对。</p>`,btn('ordText','粘贴订单','paste')+okBtn('ordScan','识别订单截图'));
  }
  function action(a,id){
    switch(a){
      case 'fareScan':return scan();
      case 'fareFill':return fillQuote(id==='add');
      case 'fareUse':return usePrices();
      case 'fareMenu':return menu();
      case 'fareOrder':return order(id);
      case 'fareGo':
        requireThat(['railOrders','ctripOrders'].includes(id),'请选择原购买平台。');
        return Host.travelSite(id);
      case 'farePaste':
        return show('打开官方支付页',`<label>原平台提供的 HTTPS 链接<input type="url" id="checkoutUrl" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" maxlength="2048" placeholder="粘贴官方订单或收银页地址"></label>
        <p>只接受 12306 和携程指定官方域名。链接可能含订单信息，确认后将完整链接交给浏览器或平台应用。本机不保存、不解析付款信息。</p>
        <p class="hint">不要粘贴验证码、口令或来源不明的链接。最终金额和支付操作请在原平台确认。</p>`,btn('close','取消')+okBtn('fareCheckout','确认并打开'));
      case 'fareCheckout':{
        const url=val('checkoutUrl');
        requireThat(/^https:\/\/(?:kyfw\.12306\.cn|www\.12306\.cn|(?:m|my|flights|hotels|piao|cashier|pay)\.ctrip\.com)\/[^\s\\]*$/i.test(url),'请检查官方 HTTPS 地址，或改用订单中心。');
        requireThat(typeof Host.checkout==='function','请先更新安卓应用。');
        Host.checkout(url);close();return;
      }
    }
  }
  return {scanner,extract,convert,event,entry,amount,quotes,references,action,tags,providers,menu};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fares;
