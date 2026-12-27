'use strict';
// Search per product with a single user action. A refusal on one scoped
// resource never triggers another browser prompt, a checkout or a retry loop.
const LiveSearch=(()=>{
  const Q=typeof Quotes==='object'?Quotes:require('./quotes.js');
  const I=typeof Inventory==='object'?Inventory:require('./inventory.js');
  const B=typeof Bookings==='object'?Bookings:require('./bookings.js');
  const caption={hotel:'按日期查房型',ticket:'查当天票种',flight:'查含税价格',rail:'查车次和余票'};
  const independent={hotel:'Brek',ticket:'JTR',flight:'Kiwi.com',rail:'同程'};
  const join=(...a)=>a.filter(Boolean).join(' · ');
  function more(q,connected){
    const tn=connected&&q.kind!=='ticket'&&q.source!=='independent';
    return {
      rail:tn?'先查途牛，没有可比席位时查同程。':'用同程公开车次页核对席别和余量。',
      flight:(tn?'途牛与 ':'')+'Kiwi.com 按日期、人数和舱等查询国内直飞。只合计含税价格。',
      ticket:'向 JTR 发送城市、入园日和成人数。先找相同景区，再查当天票种。没有同名景区时由你选择。',
      hotel:(tn?'先查途牛。无结果时用 ':'免登录查 ')+
          'Brek 核对房型，按美元含税总价展示。发送城市、酒店、入住日期、房间与人数，含填写的儿童年龄。'
    }[q.kind];
  }
  function directory(data){
    const b=data?.body?.data?.hotels?data.body.data:data?.body;
    const rows=Array.isArray(b?.hotels)?b.hotels:[];
    if(!Number.isSafeInteger(data?.at)||b?.success===false||b?.successCode===false)return [];
    const seen=new Set(),list=[];
    for(const row of rows){
      if(!row||!row.hotelName||!/^[1-9]\d{0,17}$/.test(String(row.hotelId))||seen.has(String(row.hotelId)))continue;
      seen.add(String(row.hotelId));
      list.push({title:String(row.hotelName),sub:join(row.starName,row.business,row.address),at:data.at,
        hotelId:String(row.hotelId),provider:'tn'});
    }
    return list;
  }
  function applicable(q,x){
    if(!x||Q.expired(x)||x.floor||x.partial||x.total==null||x.total<=0||x.stock===0)return false;
    if(q.number&&x.code!==q.number)return false;
    if(q.kind==='rail'&&q.fast&&!/^[GCD]\d+$/.test(x.code))return false;
    if(q.kind==='flight'){
      if(x.channel!=='kiwi'&&x.tax==null)return false;
      if(!q.economy&&!q.cabin)return true;
      const wanted=q.economy?'M':q.cabin||'M';
      return ({M:/^(?:经济|普通经济|economy)/i,W:/^(?:超级经济|高端经济|premium economy)/i,C:/^(?:公务|商务|business)/i,F:/^(?:头等|first)/i})[wanted]?.test(x.fareClass||'')===true;
    }
    return true;
  }
  async function run(q,{valid=()=>true,notify=()=>{},send=request,tuniu,connected=false,choice=null}={}){
    const rows=[],errors=[],notes=[],options=[];
    let selected=null,providerPage=false,more=false;
    function add(list){
      for(const r of list)if(applicable(q,r))rows.push(r);
    }
    const primary=connected&&q.source!=='independent'&&q.kind!=='ticket';
    const room=async pick=>{
      notify('核对房型、余量和退改条件');
      const detail={...q,kind:'room',hotelId:pick.hotelId,hotelName:pick.title};
      const data=await tuniu(detail);
      if(!valid())return;
      const rates=Q.parse(detail,data).map(r=>({...r,source:'tn',vendor:'途牛',hotelIdForRate:pick.hotelId}));
      add(rates);
      const pending=rates.filter(x=>x.roomRef&&x.stock>0&&!Q.expired(x)&&!x.total);
      if(pending.length&&q.end>Q.day(q.start,1)){
        for(const r of pending)rows.push({...r,partial:true,reason:'该房型提供单价，尚未核对每晚房费，暂不计入预算。'});
        notes.push('多晚住宿不以单日价格乘晚数。可核对逐晚房费，或用指定房型查组合价。');
      }
      if(!rows.length)errors.push('途牛没有可确认金额、日期、余房和人数的同一房型。');
    };
    const eligible=q.hotelSource!=='pilot'||(q.rooms===1&&!q.ages?.length);
    if(choice&&Q.expired(choice))throw Error('商品目录已过期，请重新查价。');
    if(choice?.provider==='tn'){
      selected=choice;
      if(!primary)errors.push('途牛连接已变更，已改查免登录渠道。');
      else try{await room(choice);}catch(e){errors.push('途牛：'+e.message);}
      if(!valid())return null;
      if(rows.some(x=>x.total>0))return {rows,errors,notes,options,selected};
      // Re-check the exact hotel name, never substitute a nearby branch.
      q={...q,keyword:choice.title};
    }
    if(!choice&&primary){
      try{
        notify('途牛 · '+caption[q.kind]);
        const data=await tuniu(q);
        if(!valid())return null;
        if(q.kind==='hotel'){
          const hotels=directory(data);
          options.push(...hotels);
          const one=I.choose(q,hotels);
          if(one){selected=one;await room(one);}
          else if(!hotels.length)errors.push('途牛没有找到该店。');
          else if(q.keyword)notes.push('未唯一匹配该店，请按酒店全名和地址选择，不会替换成附近门店。');
        }else{
          add(Q.parse(q,data).map(x=>({...x,source:'tn',vendor:'途牛'})));
          if(!rows.length)notes.push(q.kind==='flight'?'途牛未给出匹配舱等的含税可售总额。':'途牛未核实所选席位。');
        }
        providerPage=Boolean(data.more);
      }catch(e){errors.push('途牛：'+e.message);}
    }
    if(!valid())return null;
    if(!choice&&q.kind==='hotel'&&!eligible&&!rows.length&&!options.length){
      errors.push('成人多间房或带儿童需要途牛。请用组合报价核对整单入住人数和费用。');
    }else if(q.kind==='rail'&&!rows.length){
      notify('同程 · 核对出发日与席别');
      try{add(B.normalize(q,await B.web(q,1,'web')));}catch(e){errors.push('同程：'+e.message);}
    }else if(q.kind!=='rail'&&eligible&&(choice||q.kind!=='hotel'||!rows.some(x=>x.total))){
      const vendor=I.brand[I.route(q)]||independent[q.kind];
      notify(vendor+' · '+caption[q.kind]);
      try{
        const r=await I.lookup(choice?.ref&&choice.lookupKey!==undefined?{...q,keyword:choice.lookupKey}:q,valid,send,choice?.ref,!options.length||!!selected);
        // A second search may resolve a previously ambiguous directory.
        // Keep both lists, but do not select a different property automatically.
        if(!valid()||!r)return null;
        add(r.rows);
        if(q.kind==='ticket'){
          for(const x of r.rows)if(x.total===null)rows.push(x);
          if(r.rows.length)notes.push('价格为所选入园日。注意票种的年龄与身高限制，最终以预订页为准。');
        }
        if(q.kind==='hotel'){
          for(const x of r.rows)if(x.foreign&&!x.total&&!Q.expired(x))rows.push(x);
          if(r.rows.some(x=>x.foreign))notes.push('Brek 提供整段美元含税价，部分价格需登录平台核对。人民币按欧洲央行参考汇率估算，不是结算价。');
        }
        options.push(...r.options.map(x=>q.kind==='hotel'?{...x,lookupKey:q.keyword||''}:x));more=!!r.more;
        if(r.selected||choice)selected=r.selected||choice;
        // A name search can return exact dated room offers without a
        // directory entry. Give the results a heading without inventing a ref.
        if(q.kind==='hotel'&&!selected&&r.rows[0]?.property)selected={title:r.rows[0].property,provider:r.rows[0].channel};
        if(!r.rows.length&&!r.options.length)errors.push(vendor+' 没有符合条件的实时报价。');
      }catch(e){if(valid())errors.push(vendor+'：'+e.message);}
    }
    if(providerPage)notes.push('仅比较途牛本页库存。可通过单独查询翻页。');
    if(!rows.length&&!errors.length&&!options.length)errors.push('暂无符合条件且可核对的整单价格。请换一天或更改规格。');
    return valid()?{rows,options,selected,errors,notes,more}:null;
  }
  return {caption,independent,more,applicable,directory,run};
})();
if(typeof module!=='undefined')module.exports=LiveSearch;
