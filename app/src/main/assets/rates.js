'use strict';
// A notebook of prices the traveller typed, separated from orders, expenses
// and time-limited supplier observations. Never persist an external link.
const Rates=(()=>{
  const Q=typeof Quotes==='object'?Quotes:require('./quotes.js');
  const kinds=['rail','flight','hotel','ticket'];
  const normalize=x=>String(x||'').replace(/\s+/g,'').replace(/市$/,'');
  const moves=k=>['rail','flight'].includes(k);
  const railCode=/^[A-Z]?\d{1,6}$/,flightCode=/^[A-Z0-9]{2}\d{1,5}[A-Z]?$/;
  const legal=(x,n)=>typeof x==='string'&&x.length<=n&&!/[\x00-\x1f]|:\/\/|\u202e/.test(x);
  const assert=(ok,hint)=>{if(!ok)throw Error(hint||'报价记录格式不正确。');};
  const units={person:'每人',room:'每间每晚',group:'全部合计'};
  const times=x=>x.unit==='group'?1:x.unit==='room'?x.rooms*((Date.parse(x.end)-Date.parse(x.start))/86400000):x.adults;
  const amount=x=>times(x)*x.cents;
  function check(x){
    assert(x&&kinds.includes(x.kind)&&/^[\w-]{1,80}$/.test(x.id)&&Number.isSafeInteger(x.at)&&x.at>0);
    assert(legal(x.from,30)&&legal(x.to,30)&&x.to&&(!moves(x.kind)||x.from&&normalize(x.from)!==normalize(x.to)),'请补全出发和到达城市。');
    assert(Q.okDate(x.start)&&Q.okDate(x.end)&&(x.kind==='hotel'?x.end>x.start&&x.end<=Q.day(x.start,30):x.end===x.start),'请确认日期，酒店最多 30 晚。');
    assert(legal(x.name,80)&&x.name&&legal(x.variant,80)&&x.variant,'请填写商品名称和席别、房型或票种。');
    assert(legal(x.vendor,30)&&x.vendor,'填写价格来源，例如平台或门店。');
    assert(!moves(x.kind)||(x.kind==='rail'?railCode:flightCode).test(x.name),'请填写正式车次或航班号。');
    assert(!x.time||/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time),'请核对出发时间。');
    assert(Number.isInteger(x.adults)&&x.adults>=1&&x.adults<=9&&Number.isInteger(x.rooms)&&x.rooms>=1&&x.rooms<=x.adults,'请确认人数和房间数（1 至 9）。');
    assert(x.unit==='group'||x.unit===(x.kind==='hotel'?'room':'person'));
    assert(Number.isInteger(x.cents)&&x.cents>=1&&amount(x)<=1e9,'录入正数价格，最多两位小数，合计不超过一千万元。');
    assert(typeof x.inclusive==='boolean');
  }
  function validate(list){
    assert(Array.isArray(list)&&list.length<=300);list.forEach(check);assert(new Set(list.map(x=>x.id)).size===list.length);
  }
  function match(x,q){
    if(x.kind!==q.kind||x.start!==q.start||x.end!==q.end||x.adults!==q.adults||q.ages?.length||normalize(x.to)!==normalize(q.to))return false;
    if(moves(x.kind))return normalize(x.from)===normalize(q.from)&&(!q.number||x.name===q.number);
    if(x.kind==='hotel'&&x.rooms!==q.rooms)return false;
    const word=String(x.kind==='hotel'?q.keyword||'':q.scenic||'').replace(q.to,'');
    return !word||x.name.includes(word)||word.includes(x.name);
  }
  function asRow(x){
    check(x);const moving=moves(x.kind),hotel=x.kind==='hotel',title=x.name+' · '+x.variant,eligible=x.inclusive;
    return {kind:hotel?'room':x.kind,manual:true,recordId:x.id,vendor:x.vendor,at:x.at,title,sub:moving?
      x.from+' → '+x.to:x.to,unit:x.cents,tag:units[x.unit],time:x.time,code:moving?x.name:'',
      fareClass:moving?x.variant:'',roomName:hotel?x.variant:'',property:hotel?x.name:'',
      scenicName:x.kind==='ticket'?x.name:'',ticketName:x.kind==='ticket'?x.variant:'',
      total:eligible?amount(x):null,reason:eligible?'':'费用未核全，不计入方案预算',
      info:'手动录入 · '+(times(x)===1?'':times(x)+' 份 · ')+'合计 '+Q.price(amount(x)),
      departAt:x.time?Date.parse(x.start+'T'+x.time+':00+08:00'):null};
  }
  let editing=null,last;
  function form(q,old=null){
    last=q;editing=old;
    const k=old?.kind||q.kind,travel=moves(k),hotel=k==='hotel',air=k==='flight';
    const name=travel?(air?'航班号':'车次（含高铁、动车）'):hotel?'酒店全名':'景区名称';
    const variant=travel?(air?'舱位':'席别'):hotel?'房型与早餐':'票种 / 场次';
    const options=hotel?[['room',units.room]]:[['person',units.person]];
    options.push(['group',units.group]);
    const d=old||q,defaultName=travel?q.number||'':hotel?q.keyword:q.scenic;
    show((old?'修改':'记录')+Q.kinds[k]+'价格',`<section class="rateEditor" data-kind="${k}">
      <div class="pair">${travel?input('entryFrom','出发城市',d.from||'',30):''}${input('entryTo','目的城市',d.to||'',30)}</div>
      <div class="pair">${field('entryStart',hotel?'入住日期':travel?'出发日期':'游玩日期',d.start,'date')}
        ${hotel?field('entryEnd','离店日期',d.end,'date'):travel?time('entryTime','出发时刻（选填）',d.time||''):''}</div>
      ${input('entryName',name,old?.name||defaultName||'',travel?12:80)}
      ${input('entryVariant',variant,old?.variant||'',80)}
      ${input('entryVendor','价格来源',old?.vendor||'',30)}
      <div class="pair">${field('entryPax','成人数',d.adults||1,'number','inputmode="numeric" min="1" max="9"')}
        ${hotel?field('entryRooms','预订间数',d.rooms||1,'number','inputmode="numeric" min="1" max="9"'):''}</div>
      <div class="pair">${field('entryPrice','价格（元）',old?(old.cents/100).toFixed(2):'','text','inputmode="decimal" maxlength="12"')}
      ${select('entryUnit','计价单位',options,old?.unit||options[0][0])}</div>
      <output id="entryCost" aria-live="polite"></output>
      ${checkbox('entryFull','已包含税费等必付费用，可用于预算',old?.inclusive||false)}
      <p class="hint">手动价格会保存到本机和导出的备份，不会作为实时库存。请不要填写证件、订单号或支付链接。</p></section>`,
      (old?btn('mkErase','删除','delete','danger',old.id):'')+okBtn('mkSaveRate','保存报价'));
    liveCost();
  }
  function read(){
    const kind=document.querySelector('.rateEditor')?.dataset.kind;
    const travel=moves(kind),hotel=kind==='hotel',start=val('entryStart'),name=val('entryName');
    return {kind,id:editing?.id||J.uid(),at:Date.now(),from:travel?Regions.cityValue('entryFrom'):'',to:Regions.cityValue('entryTo'),start,end:hotel?val('entryEnd'):start,
      time:travel?val('entryTime'):'',name:travel?name.toUpperCase().replace(/\s/g,''):name,variant:val('entryVariant'),vendor:val('entryVendor'),
      adults:num('entryPax'),rooms:hotel?num('entryRooms'):1,cents:Q.cents(val('entryPrice')),unit:val('entryUnit'),inclusive:$('entryFull').checked};
  }
  function liveCost(){
    const out=$('entryCost');if(!out)return;
    const x=read(),total=amount(x),qty=times(x);
    out.textContent=Number.isSafeInteger(total)&&total>0&&total<=1e9&&qty>0&&x.adults>0?
      '小计 '+Q.price(total)+'　·　人均 '+Q.price(Math.ceil(total/x.adults)):'输入金额后计算小计和人均费用';
  }
  function saved(q){
    last=q;
    const all=db.rateBook||[],list=all.filter(x=>x.kind===q.kind);
    show('我的报价 · '+Q.kinds[q.kind],`<p class="hint">点击记录编辑。仅对比相同日期、路线、人数和间数；手动报价不代表库存。</p>
       <div class="card menu">${list.map(x=>row('mkRateEdit',x.name+' · '+x.variant+'　'+Q.price(amount(x)),'edit',
        x.start+' · '+x.to+' · '+x.adults+' 人 · '+x.vendor+' · '+stamp(x.at),x.id)).join('')||'<p>还没有这个品类的报价。</p>'}</div>`,
       btn('mkRate','新增','plus','light')+(list.length?okBtn('mkRateList','按条件对比'):''));
  }
  function edit(id){
    const x=db.rateBook?.find(x=>x.id===id);assert(x);
    form(last,x);
  }
  function save(){
    const x=read();check(x);const next=[x,...(db.rateBook||[]).filter(r=>r.id!==x.id)];
    assert(next.length<=300,'请先删除不需要的报价。');
    const merged={...last,kind:x.kind,start:x.start,end:x.end,from:x.from,to:x.to,adults:x.adults,ages:[],agesText:'',rooms:x.rooms,
      number:'',keyword:'',scenic:x.kind==='ticket'?x.name:'',fast:false,economy:false,useAI:false};
    act(()=>{db.rateBook=next;},'已记录 '+Q.price(amount(x))+' · 手动报价');
    return merged;
  }
  function remove(id){act(()=>{db.rateBook=(db.rateBook||[]).filter(r=>r.id!==id);},'已删除这条价格');}
  if(typeof document!=='undefined')document.addEventListener('input',e=>{if(e.target.closest('.rateEditor'))liveCost();});
  return {validate,amount,asRow,match,form,save,edit,saved,remove};
})();
if(typeof module!=='undefined')module.exports=Rates;
