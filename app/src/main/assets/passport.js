'use strict';
// A visit is an explicit journal entry, not a planned date, an order or a GPS inference.
// Grouping is derived, so revisits, edits and backdated memories keep one stamp per city.
const Passport=(()=>{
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
      check(e.mediaTag===undefined||validId(e.mediaTag));
      check(e.original===undefined||validId(e.original));
      for(const id of e.photos){check(photo(id)&&!pictures.has(id));pictures.add(id);}
      check(e.cover===undefined||e.photos.includes(e.cover));
      check(e.illustrated===undefined||typeof e.illustrated==='boolean');
    }
    if(pictures.size>600)throw Error('邮册最多保留 600 张照片，请先做含照片的备份。');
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
      g.first=g.items[g.items.length-1].date;
      g.last=g.items[0].date;
      g.dates=new Set(g.items.map(e=>e.date)).size;
      g.cover=g.items.some(e=>e.illustrated)?'':g.items.find(e=>e.cover)?.cover||g.items.find(e=>e.photos.length)?.photos[0]||'';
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
    return list.map(({id,city,date,mood,text,trip})=>({id,city,date,mood,text,trip:trip||'',photos:[]}));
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
      if(matches.some(x=>!e.photos.length||(x.mediaTag===e.mediaTag&&x.photos.length===e.photos.length)))continue;
      const empty=matches.find(x=>!x.photos.length);
      if(empty&&e.photos.length){
        empty.photos=e.photos.slice();
        if(e.mediaTag)empty.mediaTag=e.mediaTag;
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
  return {key,city,photo,validate,groups,recall,portable,merge,since,dateOK,moods};
})();
if(typeof module!=='undefined')module.exports=Passport;
