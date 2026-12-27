'use strict';
// Assemble *independent* quotes, not a platform package. Each item keeps
// the provider, validity and exact Android link of the original observation.
// Neither a "from" price, missing airport tax, nor an undated ticket ever
// contributes a cent to a comparable sum or a MiMo candidate.
const Mix=(()=>{
  const browser=typeof window!=='undefined';
  const Q=browser?Quotes:require('./quotes.js'),B=browser?Bookings:require('./bookings.js'),R=browser?Rates:require('./rates.js');
  const movement=k=>k==='rail'||k==='flight';
  const clean=s=>String(s||'').toLowerCase().replace(/[\s·（）()【】]/g,'');
  function legs(plan){
    const list=[];
    const {from,to,route,start,end,adults,rooms,scenic,keyword,fast,economy}=plan;
    const leg=(label,kind,from,to,start,end,params={})=>list.push({label,q:{kind,from,to,start,end,adults,rooms:1,ages:[],...params}});
    if(route==='airRail'){
      leg('去程','flight',from,to,start,start,{economy});
      leg('返程','rail',to,from,end,end,{fast});
    }else if(movement(route)){
      const opts=route==='rail'?{fast}:{economy};
      leg('去程',route,from,to,start,start,{...opts,number:plan.outNo||''});
      if(plan.rt)leg('返程',route,to,from,end,end,{...opts,number:plan.backNo||''});
    }
    if(plan.hotel&&end>start)leg('住宿','hotel','',to,start,end,{rooms,keyword,preferPublic:plan.preferPublic!==false});
    if(scenic){
      const visit=Q.day(start,plan.visit-1);
      leg('入园','ticket','',to,visit,visit,{scenic});
    }
    return list;
  }
  function validate(q){
    if(q.source==='dynamic'&&q.hotel&&!q.keyword)return '请填入住酒店全名，或先在酒店页选择具体房型。';
    if(q.hotel&&(q.fixedHotel||q.roomTerm))return '指定酒店或房型请使用途牛组合，避免更换所选规格。';
    if(q.roomRef)return '选定的途牛房型需要向途牛核价。请解除限定后再使用网页或手填组合。';
    if(q.ages?.length)return '手填和网页的组合仅核算成人价格，有儿童请用途牛组合。';
    if(q.hotel&&q.breakfast)return '手填和网页起价无法统一核对早餐。请取消含早筛选或用途牛组合。';
    if(['mix','dynamic'].includes(q.source)&&q.pair)return '网页组合一次核对一座城市。两地比较请用手填报价或途牛。';
    return '';
  }
  function candidates(q,rows){
    // Cheapest, shortest and earliest are independent seeds. Keep a bounded
    // selection before building the cross product (at most four legs).
    const valid=rows.filter(r=>{
      if(q.number&&r.code!==q.number)return false;
      if(Q.expired(r)||r.stock===0||r.stock!=null&&r.stock<(q.kind==='hotel'?q.rooms:q.adults))return false;
      if(q.kind==='rail'&&q.fast&&!/^[GCD]\d+$/.test(r.code))return false;
      if(q.kind==='flight'&&q.economy&&!/经济|^economy\b/i.test(r.fareClass))return false;
      if(q.kind==='ticket'){
        const label=clean(r.ticketName||r.title);
        if(/学生|长者|老年|老人|儿童|亲子|未成年|青少年|身高|港澳|外籍|残疾|军人|双人|多人|家庭|联票|年卡|导游|讲解|观光车|接驳/.test(label))return false;
        if(!r.manual&&!(r.level==='dated'&&r.total&&(r.pack||r.ticketLabel==='成人票'))&&!/成人|全票|标准票/.test(label))return false;
        if(r.manual&&clean(r.scenicName)!==clean(q.scenic))return false;
      }
      if(movement(q.kind)&&q.start===Q.shanghai().slice(0,10)&&!r.departAt)return false;
      return true;
    });
    const order=Q.ordered(valid);
    if(!movement(q.kind))return order.slice(0,3);
    const fast=Q.ordered(valid.filter(r=>r.minutes),'speed'),early=Q.ordered(valid.filter(r=>r.time),'time');
    return Array.from(new Set([...order.slice(0,4),...fast.slice(0,3),...early.slice(0,2),...early.slice(-1)]));
  }
  function assemble(plan,groups,selected){
    const moving=movement(plan.route)||plan.route==='airRail';
    const first=moving?selected[0]:null,back=first&&plan.rt?selected[1]:null;
    if(first){
      const arrival=first.departAt&&first.minutes?first.departAt+first.minutes*60000:null;
      const last=Date.parse(plan.end+'T23:59:59+08:00');
      if(arrival&&arrival>last)return null;
      if(back){
        if(back.departAt&&back.departAt<=(arrival||first.departAt||0))return null;
        if(plan.start===plan.end&&(!back.departAt||!arrival))return null;
      }
    }
    const parts=selected.map((r,i)=>{
      const {q,label}=groups[i];
      const detail=[r.manual?'手填 · '+r.vendor:r.vendor,q.start,r.original&&[r.rateLabel,r.original+(r.indicative?'（约合人民币）':''),r.wholesale?'登录后核对':''].filter(Boolean).join(' '),r.room?.meal,r.sub,r.time&&[r.time,r.until].filter(Boolean).join(' → '),
        r.total==null?r.reason:''].filter(Boolean).join(' · ');
      const targets=B.targets(r,q).map(t=>({...t,quoted:r.booking?r:null}));
      return {kind:q.kind,title:label+' · '+r.title,amount:r.total,detail,targets,
        display:r.total==null?(r.original||Q.price(r.unit))+(r.floor?'起':' / '+r.tag):''};
    });
    const known=parts.reduce((n,p)=>n+(p.amount||0),0);
    if(known>1e9)return null;
    const incomplete=parts.filter(p=>p.amount==null);
    const paid=incomplete.length===0;
    const title=plan.to+' · '+(first?[first.code,back?.code].filter(Boolean).join(' / '):'住宿与门票');
    const duration=first?.minutes&&(!back||back.minutes)?first.minutes+(back?.minutes||0):null;
    const vendor=selected.every(x=>x.manual)?'手填报价':selected.some(x=>x.manual)?'手填与网页':'网页分项';
    const signatures=selected.map(r=>r.booking||r.recordId||[r.kind,r.code,r.title,r.time,r.info,r.total]);
    return {kind:'bundle',source:'mix',vendor,title,sub:vendor+' · 分开预订',unit:paid?known:null,total:paid?known:null,
      features:[...new Set(selected.flatMap(r=>r.features||[r.fareClass]).filter(Boolean))].slice(0,8),
      indicative:selected.some(r=>r.indicative),tag:paid?'所选项合计':'未核全',partial:!paid,parts,destination:plan.to,
      info:duration?'交通用时合计 '+duration+' 分钟（不含接驳）':'',
      minutes:duration,time:first?.time||'',at:Math.max(...selected.map(r=>r.at)),
      validUntil:Math.min(...selected.map(r=>Q.until(r))),manualOnly:selected.every(x=>x.manual),
      identity:JSON.stringify(signatures),
      reason:paid?'':(known?'已核部分 '+Q.price(known)+'。':'')+incomplete.map(p=>Q.kinds[p.kind]).filter((x,i,a)=>a.indexOf(x)===i).join('、')+
        '价格或库存待核对，不参与总预算。'};
  }
  function combine(plan,groups){
    if(groups.length<2||groups.some(g=>!g.rows.length))return [];
    let choices=[[]];
    for(const group of groups)choices=choices.flatMap(a=>group.rows.map(b=>a.concat(b)));
    const all=choices.map(list=>assemble(plan,groups,list)).filter(Boolean);
    const full=all.filter(o=>o.total!=null),rows=full.length?full:all;
    const sort=plan.preference==='省时'?'speed':'price';
    const low=Q.ordered(rows,sort);
    const opts=[low[0],Q.ordered(rows)[0],Q.ordered(rows,'speed')[0],Q.ordered(rows,'time')[0],...low];
    const out=[];
    for(const row of opts){
      if(row&&!out.some(x=>x.identity===row.identity))out.push(row);
      if(out.length>=3)break;
    }
    return out;
  }
  async function lookup(q,book,stillHere,update,request=B.web,supply=null){
    const error=validate(q);if(error)throw Error(error);
    const notes=new Set(),errors=new Set(),rows=[],fetched=new Map();
    const online=q.source==='mix'||q.source==='dynamic';
    for(const plan of Q.cases(q)){
      const groups=legs(plan);
      for(const group of groups){
        if(!stillHere())return null;
        const arg=group.q,kind=arg.kind,tag=arg.to+' · '+group.label+Q.kinds[kind];
        const entries=q.source==='dynamic'?[]:book.filter(r=>R.match(r,arg)).map(R.asRow);
        if(online){
          const key=JSON.stringify(arg);
          if(!fetched.has(key)){
            update('核对'+tag+'…');
            let list=[];
            try{
              if(q.source==='dynamic'){
                const result=await supply(arg,s=>update(tag+' · '+s));
                if(!result||!stillHere())return null;
                list=result.rows.filter(x=>x.total!=null);
                for(const info of result.notes)notes.add(info);
                for(const issue of result.errors)errors.add(tag+'：'+issue);
                if(!list.length&&result.options?.length)errors.add(tag+'：未唯一匹配，请在单项中按全名和地址选择。');
              }else{
                const result=await request(arg,1,kind==='ticket'?'qunar':'web');
                list=B.normalize(arg,result);
                if(result.truncated||result.more)notes.add('仅比较本次读取的商品。更多报价请查单项。');
              }
            }catch(e){errors.add(tag+'：'+e.message);}
            if(!stillHere())return null;
            fetched.set(key,list);
          }
          entries.push(...fetched.get(key));
        }
        group.rows=candidates(arg,entries);
        if(!group.rows.length)errors.add(tag+'缺少符合条件的报价，请核对日期、人数和商品名称。');
      }
      const combos=combine(plan,groups);
      if(!combos.length&&groups.every(g=>g.rows.length))errors.add('未找到可衔接的组合，请核对去返程日期、时刻或总额。');
      rows.push(...combos);
    }
    notes.add('各项需分开预订，未核全的方案不计入预算。');
    return {rows,notes:[...notes],errors:[...errors]};
  }
  return {legs,candidates,combine,validate,lookup};
})();
if(typeof module!=='undefined')module.exports=Mix;
