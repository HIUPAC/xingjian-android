'use strict';
// Entries come from an explicit visit, a qualified dwell receipt or a dated photo group.
// A planned date, ticket, one location sample or a route never creates an entry.
// Grouping is derived, so revisits, edits and backdated memories keep one stamp per city.
const Passport=(()=>{
  const MAX_PHOTOS=6000;
  const frame=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isInteger)&&
    p[0]>=0&&p[0]<=10&&p[1]>=0&&p[1]<=100&&p[2]>=1&&p[2]<=4;
  const moods=['雀跃','松弛','惊喜','感动','想念','疲惫','五味杂陈'];
  const key=name=>String(name||'').normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,'').replace(/^(.{2,})市$/u,'$1');
  const city=name=>String(name||'').trim().replace(/\s+/gu,' ').replace(/^(.{2,})市$/u,'$1');
  const dateOK=iso=>typeof iso==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(iso)&&iso>='1900-01-01'&&iso<='9999-12-31'&&
    !Number.isNaN(Date.parse(iso+'T00:00:00Z'))&&new Date(iso+'T00:00:00Z').toISOString().slice(0,10)===iso;
  function since(start,end){
    return Math.max(0,Math.round((Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/86400000));
  }
  const photo=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
  const validId=id=>typeof id==='string'&&/^[\w-]{1,80}$/.test(id);
  // Only a user-placed map centre, quantized to one tenth of a degree. No sensor fixes.
  const pin=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isInteger)&&Math.abs(p[0])<=1800&&Math.abs(p[1])<=840;
  function validate(list){
    const unique=new Set(),pictures=new Set();
    const check=ok=>{if(!ok)throw Error('城市邮册格式有误，请检查记录或备份。');};
    check(Array.isArray(list));
    if(list.length>3000)throw Error('邮册已达 3000 条，请先导出备份后再整理。');
    for(const e of list){
      check(e&&validId(e.id)&&!unique.has(e.id)&&typeof e.city==='string'&&key(e.city)&&e.city.length<=32&&!/[\u0000-\u001f\u007f]/.test(e.city));
      unique.add(e.id);
      check(dateOK(e.date)&&typeof e.text==='string'&&e.text.length<=2000&&(e.mood===''||moods.includes(e.mood)));
      check(Array.isArray(e.photos)&&e.photos.length<=9&&(e.trip===undefined||e.trip===''||validId(e.trip)));
      check(e.frames===undefined||Array.isArray(e.frames)&&e.frames.length===e.photos.length&&
        e.frames.every(f=>f===null||frame(f)));
      check(e.automatic===undefined||typeof e.automatic==='boolean');
      check(e.anchor===undefined||pin(e.anchor));
      check(e.mediaTag===undefined||validId(e.mediaTag));
      check(e.original===undefined||validId(e.original));
      for(const id of e.photos){check(photo(id)&&!pictures.has(id));pictures.add(id);}
      check(e.cover===undefined||e.photos.includes(e.cover));
      check(e.illustrated===undefined||typeof e.illustrated==='boolean');
    }
    if(pictures.size>MAX_PHOTOS)throw Error('邮册最多保留 '+MAX_PHOTOS+' 张照片，请先做含照片的备份。');
  }
  function groups(list=[]){
    const map=new Map();
    for(const e of list){
      const k=key(e.city);
      if(!map.has(k))map.set(k,{key:k,name:city(e.city),items:[],count:0});
      const g=map.get(k);
      g.items.push(e);g.count+=e.photos.length;
    }
    return Array.from(map.values(),g=>{
      g.items.sort((x,y)=>y.date.localeCompare(x.date));
      g.anchor=g.items.find(e=>pin(e.anchor))?.anchor;
      g.first=g.items[g.items.length-1].date;
      g.last=g.items[0].date;
      g.dates=new Set(g.items.map(e=>e.date)).size;
      let best=-1,photo='';
      for(const e of g.items)e.photos.forEach((id,i)=>{
        const f=e.frames?.[i],score=f?f[1]+(f[0]?8:0):0;
        if(score>best){best=score;photo=id;}
      });
      g.cover=g.items.some(e=>e.illustrated)?'':g.items.find(e=>e.cover)?.cover||photo;
      return g;
    }).sort((x,y)=>y.last.localeCompare(x.last));
  }
  function recall(list,today){
    const past=list.filter(e=>e.date<today&&(e.text||e.mood||e.photos.length));
    const anniversary=past.find(e=>e.date.slice(5)===today.slice(5));
    if(anniversary)return {item:anniversary,label:(+today.slice(0,4)-Number(anniversary.date.slice(0,4)))+' 年前的今天'};
    if(!past.length)return null;
    // Pick a different actual page each local day, without sending content anywhere.
    const item=past[since('1970-01-01',today)%past.length];
    return {item,label:since(item.date,today)+' 天前'};
  }
  function portable(list=[]){
    return list.map(({id,city,date,mood,text,trip,automatic,anchor})=>({
      id,city,date,mood,text,trip:trip||'',photos:[],...(automatic?{automatic:true}:{}),...(pin(anchor)?{anchor}:{}),
    }));
  }
  function merge(to,source,remap,newId){
    const ids=new Map(to.map(e=>[e.id,e])),related=new Map();
    for(const e of to)if(e.original){
      if(!related.has(e.original))related.set(e.original,[]);
      related.get(e.original).push(e);
    }
    const adds=[];
    for(const e of source){
      const old=ids.get(e.id),origin=e.original||e.id;
      const matches=[old,...(related.get(origin)||[])].filter(x=>x&&
        ['city','date','text','mood'].every(k=>x[k]===e[k]));
      // ZIP import remaps file IDs. A stable, opaque tag distinguishes a replacement
      // of one photo by another from importing the same photo set again.
      // Text and photo imports of the same trip can arrive in either order.
      if(pin(e.anchor))for(const x of matches)if(!x.anchor)x.anchor=e.anchor.slice();
      if(matches.some(x=>!e.photos.length||(x.mediaTag===e.mediaTag&&x.photos.length===e.photos.length)))continue;
      const empty=matches.find(x=>!x.photos.length);
      if(empty&&e.photos.length){
        empty.photos=e.photos.slice();
        if(e.mediaTag)empty.mediaTag=e.mediaTag;
        if(e.frames)empty.frames=e.frames.map(p=>p&&p.slice());
        if(e.automatic)empty.automatic=true;
        if(e.cover)empty.cover=e.cover;
        if(e.illustrated)empty.illustrated=true;
        continue;
      }
      const item={...e,trip:remap.get(e.trip)||''};
      if(old){item.id=newId();item.original=origin;}
      ids.set(item.id,item);adds.push(item);
    }
    to.unshift(...adds);validate(to);
  }
  // An order is never proof of a visit. A short, confirmed, onward connection can
  // only veto an otherwise eligible stop (e.g. a shuttle between different terminals).
  function connection(trips,cityName,date,canonical=key){
    const label=key(cityName);
    const direct=name=>key(name).replace(/(?:高铁|火车)?站$|航站楼$|[tＴ]\d+$/iu,'');
    const here=name=>{
      const k=direct(name);
      if(!k)return false;
      if(k===label)return true;
      if(/[\u3400-\u9fff]/.test(label)&&k.startsWith(label)&&
        /^(?:市)?(?:[\u3400-\u9fff]{0,8}(?:机场|港|车站)|东|西|南|北|东北|西北|东南|西南|虹桥|朝阳|城|高铁)?$/.test(k.slice(label.length)))return true;
      // A shared Latin city name or alias can also match exactly, not by substring.
      return /^[a-z .'-]+$/i.test(k)&&canonical(k)===canonical(label);
    };
    const mins=(d,time)=>dateOK(d)&&/^\d\d:\d\d$/.test(time)?
      Date.parse(d+'T'+time+':00Z')/60000:NaN;
    const start=mins(date,'00:00'),end=start+1440;
    const routes=[],valid=o=>o.status==='confirmed'||o.status==='used';
    for(const t of trips||[]){
      if(t.trash||!t.orders?.length)continue;
      const incoming=[],outgoing=[];
      for(const o of t.orders){
        if(!valid(o))continue;
        if(o.kind==='stay'||o.kind==='ticket'){
          if(o.date<=date&&(o.endDate||o.date)>=date&&here(o.city||t.city))return false;
          continue;
        }
        if(!['train','flight','ride'].includes(o.kind)||!o.from||!o.to)continue;
        const a=mins(o.endDate||o.date,o.endTime),b=mins(o.date,o.time);
        if(a>=start-360&&a<end&&here(o.to)&&!here(o.from))incoming.push([a,direct(o.from)]);
        if(b>=start&&b<end+360&&here(o.from)&&!here(o.to))outgoing.push([b,direct(o.to)]);
      }
      if(incoming.length&&outgoing.length)routes.push([incoming,outgoing]);
    }
    // Don't suppress a same-day trip out and back, or combine unrelated trips.
    return routes.some(([arr,dep])=>arr.some(([a,from])=>dep.some(([b,to])=>
      b>a&&b-a<=360&&from&&to&&from!==to&&
      !(/^[\u3400-\u9fff]{2}/.test(from)&&from.slice(0,2)===to.slice(0,2)))));
  }
  function receive(db,queue,today,canonical=key){
    // Stage, don't mutate an existing journal until the full batch validates.
    const entries=(db.passport||[]).slice(),done=[],added=[],skipped=[];
    const seen=new Set(entries.map(e=>canonical(e.city)));
    const used=new Set(entries.map(e=>e.id));
    for(const item of Array.isArray(queue)?queue.slice(0,128):[]){
      if(!item||typeof item.id!=='string'||!/^auto_[a-f0-9]{32}$/.test(item.id)||
         !dateOK(item.date)||item.date>today||typeof item.city!=='string'||!key(item.city)||
         item.city.length>32||/[\u0000-\u001f\u007f]/.test(item.city))continue;
      const k=canonical(item.city);
      if(used.has(item.id)||seen.has(k)){done.push(item.id);continue;}
      if(connection(db.trips,item.city,item.date,canonical)){skipped.push(item.city);done.push(item.id);continue;}
      if(entries.length>=3000)continue;
      const candidates=(db.trips||[]).filter(t=>!t.trash&&canonical(t.city)===k&&t.date<=item.date&&since(t.date,item.date)<t.days.length);
      const record={id:item.id,city:city(item.city),date:item.date,mood:'',text:'',photos:[],automatic:true,
        trip:candidates.length===1?candidates[0].uid:''};
      entries.unshift(record);added.push(record);done.push(item.id);used.add(item.id);seen.add(k);
    }
    if(added.length)validate(entries);
    return {entries,added,done,skipped};
  }
  return {MAX_PHOTOS,frame,key,city,photo,validate,groups,recall,portable,merge,since,dateOK,moods,receive,pin,connection};
})();
if(typeof module!=='undefined')module.exports=Passport;
