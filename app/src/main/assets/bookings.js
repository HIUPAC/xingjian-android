'use strict';
// Booking capabilities are random, short-lived references held by Android.
// Neither OCR, imported backups nor supplier text can supply a launch URL.
const Bookings=(()=>{
  const Q=typeof Quotes==='object'?Quotes:require('./quotes.js');
  const I=typeof Inventory==='object'?Inventory:require('./inventory.js');
  const shop={rail:'车次',flight:'航班',hotel:'酒店',ticket:'景区'};
  const norm=s=>String(s||'').toLowerCase().replace(/[\s·.-]|[（）()【】]/g,'');
  const station=s=>norm(s).replace(/站$/u,'');
  // Never treat a metropolitan code as a specific airport. One source
  // might abbreviate “北京首都国际机场” to “首都 T3” in its display label.
  function sameAirport(c,a,d,b,city){
    if(c&&d)return norm(c)===norm(d);
    if(!a)return true;
    const strip=v=>norm(v).replace(/(?:t\d+[a-z]?|第?[一二三四五六\d]+航站楼)$/i,'')
      .replace(/(?:国际)?机场$/u,'');
    const place=norm(city).replace(/市$/u,'');
    const key=v=>{
      const name=strip(v);
      return place&&name.startsWith(place)&&name.length>place.length?name.slice(place.length).replace(/^市/,''):name;
    };
    return !!b&&!!key(a)&&key(a)===key(b);
  }
  const transport=k=>['rail','flight'].includes(k);
  const fromWeb=q=>({kind:q.kind,from:q.from||'',to:q.to,start:q.start,end:q.end,number:q.number||'',adults:q.adults,ages:q.ages||[],rooms:q.rooms,
    keyword:q.keyword||'',scenic:q.scenic||'',fast:q.fast===true,economy:q.economy===true});
  const web=(q,page=1,provider='web')=>request({op:'webFares',...fromWeb(q),page,provider});
  function normalize(q,data){
    if(!Number.isSafeInteger(data?.at)||!Array.isArray(data.rows))return [];
    return data.rows.flatMap(row=>{
      if(row.kind!==q.kind||!row.title||!Number.isSafeInteger(row.unit)||row.unit<=0||row.unit>1e9||
        !/^[a-f0-9-]{36}$/.test(row.booking))return [];
      // Keep the *requested* leg with each result, including undated floors.
      // These fields narrow cross-provider matching; they do not verify inventory.
      const a={...row,source:'web',at:data.at,vendor:'同程',total:null,
        query:{start:q.start,end:q.end,from:q.from,to:q.to,adults:q.adults,ages:q.ages||[],rooms:q.rooms}};
      if(!transport(row.kind)){
        if(row.kind==='ticket'&&row.vendor==='去哪儿'){
          if(!['product','category'].includes(row.level)||!row.ticketName||!row.scenicName)return [];
          a.vendor=row.vendor;
          a.floor=row.level==='category';
          a.tag=a.floor?'票种起价':'所列票种';
          a.reason='请到平台核对 '+q.start+' 的使用日期和价格。未计入预算。';
          return [a];
        }
        a.tag='页面起价';a.floor=true;
        a.reason=row.kind==='hotel'?'房型与整段总价待平台核对。':'景区列表未绑定指定入园日和票种，不计入预算。';
        if(row.kind==='ticket')a.scenicName=row.title;
        return [a];
      }
      if(!row.code||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(row.time)||q.number&&q.number!==row.code)return [];
      a.sub=row.route;a.minutes=Q.duration(String(row.duration||'').replace(/小时/g,'时'));
      a.tag=row.kind==='rail'?'每位成人':'每人票面';
      a.departAt=Date.parse(q.start+'T'+row.time+':00+08:00');
      const cost=q.adults*row.unit;
      if(a.departAt<=data.at)return [];
      if(row.kind==='flight'){
        a.base=row.unit;
        a.reason='票面合计 '+Q.price(cost)+'，税费与余位待确认，不计入完整预算。';
      }else{
        const count=/^(\d+)张$/.exec(row.stockNote||'');
        a.stock=count?Number(count[1]):row.stockNote==='无票'?0:null;
        a.info=row.stockNote||'余量未标明';
        if(a.stock===0)a.reason='此席别无票';
        else if((a.stock>=q.adults||row.stockNote==='有票'&&q.adults===1)&&cost<=1e9)a.total=cost;
        else a.reason=a.stock==null?'人数对应的席位余量未核实。':'可用席位不足，不计入预算。';
      }
      return [a];
    });
  }
  // Keep digits and decimal points: 1.5m and 15m are not the same specification.
  const spec=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
  const cabin=v=>({经济舱:'M',经济:'M',普通经济舱:'M',economy:'M',超级经济舱:'W',高端经济舱:'W',
    premiumeconomy:'W',商务舱:'C',公务舱:'C',business:'C',头等舱:'F',first:'F'})[spec(v)]||'';
  const sameClass=(a,b,kind)=>spec(a)===spec(b)||kind==='flight'&&!!cabin(a)&&cabin(a)===cabin(b);
  function targets(o,q){
    const party={adults:q.adults,rooms:q.rooms,ages:q.ages||[]};
    if(o.parts)return o.parts.flatMap(p=>p.targets||[]).map(t=>({...party,...t}));
    const kind=o.kind==='room'?'hotel':o.kind;
    const title=transport(kind)?o.code:kind==='ticket'?o.scenicName||q.scenic:o.property||q.hotelName||o.title;
    const variant=o.option||o.roomName||o.ticketName||o.fareClass||'';
    return [{...party,kind,title,variant,ticketLabel:o.ticketLabel||'',meal:o.room?.meal||'',from:q.from,to:q.to,start:q.start,end:q.end,origin:o.stationFrom,dest:o.stationTo,
      departureIata:o.departureIata,arrivalIata:o.arrivalIata,
      time:o.time,booking:o.booking,level:o.level}];
  }
  function agrees(t,row){
    if(!row?.booking||row.kind!==t.kind)return false;
    const leg=row.query,town=s=>norm(s).replace(/市$/u,'');
    if(leg&&(t.start!==leg.start||t.kind==='hotel'&&t.end!==leg.end||
       t.adults!=null&&leg.adults!==t.adults||
       t.kind==='hotel'&&t.rooms!=null&&leg.rooms!==t.rooms||
       t.ages&&JSON.stringify(t.ages)!==JSON.stringify(leg.ages||[])||
       t.to&&town(t.to)!==town(leg.to)||transport(t.kind)&&town(t.from)!==town(leg.from)))return false;
    if(transport(t.kind)){
      if(!t.title||norm(row.code)!==norm(t.title)||t.time&&row.time!==t.time)return false;
      if(t.variant&&!sameClass(t.variant,row.fareClass,t.kind))return false;
      if(t.kind==='rail'){
        if(t.origin&&station(row.stationFrom)!==station(t.origin))return false;
        if(t.dest&&station(row.stationTo)!==station(t.dest))return false;
      }else{
        if(!sameAirport(t.departureIata,t.origin,row.departureIata,row.stationFrom,t.from)||
           !sameAirport(t.arrivalIata,t.dest,row.arrivalIata,row.stationTo,t.to))return false;
      }
      return true;
    }
    const key=v=>{
      let name=norm(v);
      const city=norm(t.to).replace(/市$/u,'');
      if(city&&name.startsWith(city)&&name.length>city.length)name=name.slice(city.length).replace(/^市/,'');
      return name;
    };
    const title=row.scenicName||row.property||row.title;
    const names=[title,...(t.kind==='ticket'?[I.chinese(title)]:[])];
    if(!t.title||!title||!key(t.title)||!names.some(name=>key(t.title)===key(name)))return false;
    if(t.ticketLabel&&row.ticketLabel&&spec(t.ticketLabel)!==spec(row.ticketLabel))return false;
    if(t.meal&&row.room&&spec(t.meal)!==spec(row.room.meal))return false;
    // A different allocation (e.g. a student or senior ticket) is not the same product.
    if(row.level)return Boolean(t.variant)&&[row.ticketName,row.roomName,row.level!=='dated'&&row.ticketLabel].some(x=>x&&spec(t.variant)===spec(x));
    return true;
  }
  const label=t=>t.level==='dated'?(t.kind==='hotel'?'去酒店预订':'去景区预订'):t.level==='product'?'预订此票':t.level==='category'?'查看此票种':t.kind==='rail'?'车次预订':t.kind==='flight'?'航班预订':t.kind==='hotel'?(t.variant?'定位房型':'酒店详情'):(t.variant?'定位票种':'景区详情');
  const tripLine=t=>[t.kind==='hotel'?t.start+' — '+t.end:t.start,transport(t.kind)?[t.from,t.to].join(' → '):t.to,
    t.adults&&t.adults+' 成人',t.ages?.length&&t.ages.length+' 儿童',t.kind==='hotel'&&t.rooms&&t.rooms+' 间',t.variant,t.ticketLabel].filter(Boolean).join(' · ');
  let items=[],source=null,inputs=null,seq=0;
  function checkout(o,q){
    const list=targets(o,q);
    return list.length===1&&list[0].booking?jump(list[0],o):false;
  }
  function variant(o,name){
    requireThat(o?.source==='web'&&o.kind==='hotel','请在本次查询中选择酒店。');
    const value=String(name||'').trim();
    requireThat(value.length>=2&&value.length<=60&&!/[<>@:/\\?#]|\d{7}/.test(value),'请只填房型名称，不要输入链接或个人信息。');
    return jump({variant:value},o);
  }
  function jump(t,o){
    requireThat(!Q.expired(o)&&o.booking,'预订链接已过期，请重新查询。');
    requireThat(typeof Host.bookProduct==='function','请安装最新版行笺后打开商品。');
    Host.bookProduct(o.booking,o.level&&o.level!=='dated'?'':String(t.variant||'').slice(0,164),t.supplierName===true||o.level==='dated');
    return true;
  }
  function best(t,matches){
    // Same-name properties, duplicate ticket labels or divergent departures
    // must not be resolved by silently selecting the first item.
    if(!transport(t.kind)){
      const specific=matches.filter(r=>r.level);
      const set=specific.length?specific:matches;
      return set.length===1?set[0]:null;
    }
    const exact=matches.filter(r=>!t.variant||sameClass(t.variant,r.fareClass,t.kind));
    const complete=exact.filter(r=>r.total>0);
    const candidates=complete.length?complete:exact;
    // Multiple fare classes can share a platform page. Do not choose a
    // different seat or an arbitrary price to make a partial result look bookable.
    return candidates.length===1?candidates[0]:null;
  }
  function choose(slot,rows,box,i){
    slot.found=best(slot.t,rows);
    if(slot.found){box.innerHTML=ready(slot.t,slot.found,i);return true;}
    if(!rows.length)return false;
    box.innerHTML='<p class="hint">有多个相同名称或班次，无法唯一匹配。请从单项报价中核对后再选择。</p>';
    return true;
  }
  function panel(o,q,rows){
    seq++;source=o;inputs=q;
    items=targets(o,q).map(target=>{
      const t={...target,supplierName:o.source==='tn'&&!!target.variant&&target.variant.length<=60};
      const matches=rows.filter(r=>r.source==='web'&&agrees(t,r)&&!Q.expired(r)&&r.stock!==0&&(!r.channel||r.total>0));
      if(t.booking)return {t,found:t.quoted||o};
      return {t,found:best(t,matches)};
    });
    if(!items.length)return '<p class="hint">此项未返回可核对的商品编号，请重新查询单项。</p>';
    const needCity=items.some(({t})=>!t.to&&!transport(t.kind));
    const missing=items.filter(x=>!x.found).length;
    return `<div class="routeMatch">${needCity?input('bookingTown','用于核对的景区城市',city()||'',30):''}
      ${missing>1?`<section class="matchMany">
        <p>按品类向同程、去哪儿、Kiwi.com、Brek 或 JTR 核对路线、日期、规格及入住人数。分项打开，不会代你下单。</p>
        ${btn('mkMatchAll','匹配 '+missing+' 项预订详情','search','primary full')}
        <small id="matchState" role="status"></small></section>`:''}
      ${items.map(({t,found},i)=>`<section class="bookTarget"><h3>${h(t.title||shop[t.kind])}</h3><small>${h(tripLine(t))}</small>
        <div id="booking-${i}" role="status">${found?ready(t,found,i):btn('mkLocate','匹配'+shop[t.kind]+'详情','search','tint full',i)}</div>
      </section>`).join('')}</div>
      <p class="hint">${o.source==='web'||items.every(x=>x.t.booking)?'按原商品链接打开预订详情。':'点匹配会按品类向同程、去哪儿、Kiwi.com、Brek 或 JTR 核对城市、班次、日期、人数和规格。不同平台价格可能不同。'}若平台没有规格直链，在商品页查找名称；支持的浏览器底部可点「行笺核对」查看原选择。平台不一定自动选中，请核对日期、人数和退改规则。</p>`;
  }
  function ready(t,o,i){
    return `<p class="hint">${h(o.vendor)} · ${h(o.title)} · ${h(o.original||Q.price(o.unit))}${o.floor?' 起':''}${o.tag?' · '+h(o.tag):''}${t.variant&&o.fareClass&&norm(o.fareClass)!==norm(t.variant)?'（同一班次，席舱待选）':''}</p>
      ${t.variant&&!o.level&&!transport(t.kind)?`<p class="hint">仅匹配到同名${h(shop[t.kind])}，尚未核实「${h(t.variant)}」及价格。将尝试在平台页面查找名称。</p>`:''}
      ${btn('mkGoProduct',label({...o,variant:t.variant}),'external','primary full',i)}`;
  }
  async function locate(i,page=1){
    const slot=items[i],box=$('booking-'+i),token=seq;
    requireThat(slot&&box&&!Q.expired(source),'请重新核对报价。');
    const t=slot.t;
    if(!t.to&&$('bookingTown'))t.to=Regions.cityValue('bookingTown');
    requireThat(t.to&&t.title&&t.start,'请补充目的城市、日期和商品名称。');
    Regions.checkTown(t.from);Regions.checkTown(t.to);
    const q={kind:t.kind,start:t.start,end:t.end||t.start,from:t.from,to:t.to,
      adults:t.adults||inputs.adults,rooms:t.rooms||1,ages:t.ages||[],cabin:cabin(t.variant)||inputs.cabin||'M',
      keyword:t.kind==='hotel'?t.title:'',scenic:t.kind==='ticket'?t.title:'',number:transport(t.kind)?t.title:''};
    box.innerHTML='<p aria-busy="true">正在核对商品与日期…</p>';
    try{
      const valid=()=>box.isConnected&&token===seq&&!Q.expired(source);
      if(page===1&&t.kind!=='rail'&&(!q.ages.length||t.kind==='hotel')&&
         (t.kind==='flight'?!t.variant||cabin(t.variant):t.variant)){
        let exact=[];
        try{
          const product=await I.lookup(q,valid);
          if(!valid())return;
          exact=(product?.rows||[]).filter(r=>r.total>0&&agrees(t,r)&&!Q.expired(r));
        }catch(_){if(!valid())return;}
        if(choose(slot,exact,box,i))return;
      }
      if(t.kind==='ticket'&&t.variant&&page===1){
        let direct=[];
        try{direct=normalize(q,await web(q,page,'qunar')).filter(r=>agrees(t,r)&&!Q.expired(r));}catch(_){}
        if(!box.isConnected||token!==seq)return;
        if(choose(slot,direct,box,i))return;
      }
      let data=await web(q,page);
      for(let n=0;t.kind==='hotel'&&data.more&&!data.rows.length&&n<2;n++){
        if(!box.isConnected||token!==seq)return;
        data=await web(q,++page);
      }
      if(!box.isConnected||token!==seq)return;
      const matches=normalize(q,data).filter(r=>agrees(t,r)&&!Q.expired(r)&&r.stock!==0);
      if(choose(slot,matches,box,i))return;
      slot.next=page+1;
      box.innerHTML='本页无匹配商品。'+(data.more?btn('mkNextMatch','核对下一页','arrow','tint mini',i):'请查单项或修改条件。');
    }catch(e){if(box.isConnected&&token===seq)box.innerHTML=`<p class="hint">${h(e.message)}</p>`+btn('mkLocate','重新匹配','refresh','tint mini',i);}
  }
  async function matchAll(){
    const out=$('matchState'),token=seq,queue=items.filter(slot=>!slot.found);
    if(!out||!queue.length||!out.isConnected||out.dataset.busy)return;
    requireThat(source&&!Q.expired(source),'报价已过期，请重新查询。');
    const root=out.closest('.routeMatch');
    const lock=value=>root.querySelectorAll('[data-a=mkMatchAll],[data-a=mkLocate],[data-a=mkNextMatch]').forEach(b=>b.disabled=value);
    out.dataset.busy='1';lock(true);
    try{
      for(const [n,slot] of queue.entries()){
        if(seq!==token||!out.isConnected||Q.expired(source))break;
        out.textContent='正在核对 '+(n+1)+' / '+queue.length+' · '+(slot.t.title||shop[slot.t.kind]);
        try{await locate(items.indexOf(slot),slot.next||1);}
        catch(error){const box=$('booking-'+items.indexOf(slot));if(box&&seq===token)box.textContent=error.message;}
        lock(true);
      }
      if(seq!==token||!out.isConnected)return;
      const count=items.filter(i=>i.found).length;
      out.textContent=Q.expired(source)?'报价已过期，请重新查询。':'找到 '+count+' / '+items.length+' 项对应商品，请分别核对规格和平台价。';
      const action=root.querySelector('[data-a=mkMatchAll]');
      if(action){
        if(count===items.length||Q.expired(source))action.remove();
        else action.textContent='重新匹配未找到的商品';
      }
    }finally{delete out.dataset.busy;lock(false);}
  }
  function go(i){
    const item=items[i];
    requireThat($('booking-'+i)&&item?.found&&source&&!Q.expired(source),'该报价已变化，请重新匹配。');
    jump(item.t,item.found);
  }
  return {normalize,web,targets,agrees,panel,checkout,variant,label,matchAll,locate,more:i=>locate(i,items[i]?.next||1),go};
})();
if(typeof module!=='undefined')module.exports=Bookings;
