'use strict';
// The bridge never sends camera filenames, URIs, positions or precise times.
// Per-photo metadata stays aligned with photos[] across ZIP re-keying.
const Reel=(()=>{
  const P=typeof module!=='undefined'?require('./passport.js'):Passport;
  const themes=['','山野','水岸','建筑','街巷','美食','花木','动物','在路上','演出','户外'];
  const parts=['','上午','午间','傍晚','夜里'];
  const prompt=[
    '那天有什么小事，现在还记得？','从山路上望出去，你最先看见了什么？','当时的水面是什么颜色？',
    '你为什么在这座建筑前停下来？','拐过街角，有什么意外的发现？','这一口，让你想起了谁？',
    '那天的风，带着什么气味？','拍下它之前，发生了什么？','路上哪一个瞬间，让你觉得出发真好？',
    '如果能再听一遍现场，你会选哪一段？','这一天，走到哪里最舍不得离开？',
  ];
  const tag=e=>Array.from(new Set((e.frames||[]).map(f=>themes[f?.[0]]).filter(Boolean)));
  const caption=e=>{
    const first=e.frames?.find(f=>f&&f[0]);
    return prompt[first?.[0]||0];
  };
  function collections(entries){
    const totals=Array(themes.length).fill(0);
    for(const entry of entries)for(const frame of entry.frames||[])if(frame?.[0])totals[frame[0]]++;
    return totals.map((count,i)=>({count,name:themes[i]})).filter(t=>t.count).sort((a,b)=>b.count-a.count);
  }
  // Deterministic on-device recall over visible labels, dates, broad times and user notes.
  // A day is not a hit if the requested theme and time belong to two different frames.
  // Ordinary place / diary queries still use the stamp grid; no model prompt is sent.
  function search(entries,raw,today){
    let q=String(raw||'').normalize('NFKC').trim().toLowerCase();
    if(!q)return null;
    let year=0,month=0,day=0,season=0,theme=0,part=0;
    q=q.replace(/(19\d\d|20\d\d)[-./](1[0-2]|0?[1-9])(?:[-./](3[01]|[12]\d|0?[1-9]))?(?!\d)/,(_,y,m,d)=>{
      year=+y;month=+m;day=+d||0;return ' ';
    });
    if(!year)q=q.replace(/(19\d\d|20\d\d)年?|今年|去年|前年/, (match,y)=>{
      year=y?+y:+today.slice(0,4)-['今年','去年','前年'].indexOf(match);return ' ';
    });
    if(!month)q=q.replace(/(1[0-2]|0?[1-9]|十一|十二|[一二三四五六七八九十])月/,(_,m)=>{
      month=+m||'一二三四五六七八九十'.indexOf(m)+1||(m==='十一'?11:12);return ' ';
    });
    if(!day&&month)q=q.replace(/(3[01]|[12]\d|0?[1-9])(?:日|号)/,(_,d)=>{day=+d;return ' ';});
    q=q.replace(/([春夏秋冬])(?:天|季)/,(_,v)=>{season='春夏秋冬'.indexOf(v)+1;return ' ';});
    const matches=names=>names.findIndex(t=>t&&q.includes(t));
    const t=matches(themes),p=matches(parts);
    if(t>0){theme=t;q=q.replace(themes[t],' ');}
    if(p>0){part=p;q=q.replace(parts[p],' ');}
    else q=q.replace(/早上|清晨|中午|晚上|夜晚|深夜/,v=>{
      part=['早上','清晨'].includes(v)?1:v==='中午'?2:4;return ' ';
    });
    if(!year&&!month&&!season&&!theme&&!part)return null;
    const rest=q.replace(/(^|\s)的|的(?=\s|$)/g,' ').trim().split(/\s+/u).filter(Boolean);
    const rows=[];
    for(const entry of entries){
      const m=+entry.date.slice(5,7);
      if(year&&+entry.date.slice(0,4)!==year||month&&month!==m||day&&day!==+entry.date.slice(8)||
         season&&Math.floor(m%12/3)!==season%4)continue;
      const text=[entry.city,entry.text,entry.mood,entry.date].join(' ').normalize('NFKC').toLowerCase();
      if(!rest.every(word=>text.includes(word)||P.key(entry.city)===P.key(word)))continue;
      const photos=entry.photos.filter((_,i)=>{
        const frame=entry.frames?.[i];
        return (!theme||frame?.[0]===theme)&&(!part||frame?.[2]===part);
      });
      if(!photos.length)continue;
      rows.push({id:entry.id,city:entry.city,date:entry.date,photos});
    }
    return rows.sort((a,b)=>b.date.localeCompare(a.date));
  }
  // Only the actual matches can appear on a thematic postcard. Do not pass the
  // query, place names or diary text to the renderer, including in a fallback title.
  function story(entries,hits){
    const wanted=new Set((hits||[]).flatMap(g=>g.photos));
    if(!wanted.size)return null;
    const items=[],common=new Set();
    let count=0;
    for(const e of entries){
      const photos=[],frames=[];
      e.photos.forEach((id,i)=>{
        if(!wanted.has(id))return;
        const f=e.frames?.[i]||null;
        common.add(f?.[0]||0);count++;photos.push(id);frames.push(f);
      });
      if(photos.length)items.push({city:e.city,date:e.date,photos,frames});
    }
    if(!count)return null;
    const name=common.size===1&&themes[common.values().next().value]||'旅行片段';
    const picks=ranked({items}).map(({id,date})=>({id,date}));
    return {name,picks};
  }
  function ranked(g){
    const items=[];
    for(const e of g.items)e.photos.forEach((id,i)=>{
      const [theme=0,score=0,part=0]=e.frames?.[i]||[];
      items.push({id,theme,score,part,date:e.date,cover:e.cover===id,city:P.key(e.city)});
    });
    // Pick a strong frame, then trade a little sharpness for a different day,
    // scene or time of day. No pairwise distance matrix. Always respect a pinned cover.
    const order=[],dates=new Set(),labels=new Set(),times=new Set(),cities=new Set();
    while(items.length&&order.length<3){
      let best=-1,at=0;
      for(let i=0;i<items.length;i++){
        const p=items[i];
        const score=(p.cover?500:0)+p.score+(p.theme?8:0)+
          (order.length&&!cities.has(p.city)?32:0)+(order.length&&!dates.has(p.date)?24:0)+(p.theme&&!labels.has(p.theme)?17:0)+
          (p.part&&!times.has(p.part)?5:0);
        if(score>best){at=i;best=score;}
      }
      const p=items.splice(at,1)[0];
      order.push(p);cities.add(p.city);dates.add(p.date);if(p.theme)labels.add(p.theme);times.add(p.part);
    }
    return order.concat(items);
  }
  function plan(db,rows,today,canonical=P.key){
    if(!Array.isArray(rows)||rows.length>P.MAX_PHOTOS)throw Error('相册结果太大，请缩小日期范围。');
    const occupied=new Set(),names=new Map(),visits=new Set(),out=[];
    let transfers=0,repeats=0,size=0;
    for(const e of db.passport||[]){
      const k=canonical(e.city);
      names.set(k,P.city(e.city));visits.add(k+'|'+e.date);
      for(const p of e.photos)occupied.add(p);
    }
    for(const row of rows){
      if(!row||!P.dateOK(row.date)||row.date>today||typeof row.city!=='string'||
        !P.key(row.city)||row.city.length>32||/[\x00-\x1f\x7f]/.test(row.city)||
        !Array.isArray(row.shots)||typeof row.stay!=='boolean'||
        (row.stationEdge!==undefined&&typeof row.stationEdge!=='boolean'))throw Error('有一组照片缺少有效的日期或城市。');
      const k=canonical(row.city),name=names.get(k)||P.city(row.city),shots=[];
      const transfer=P.connection(db.trips,row.city,row.date,canonical);
      for(const p of row.shots){
        if(++size>P.MAX_PHOTOS||!Array.isArray(p)||p.length!==4||!P.photo(p[0])||!P.frame(p.slice(1)))
          throw Error('照片信息不完整，请重新整理。');
        if(occupied.has(p[0])){repeats++;continue;}
        occupied.add(p[0]);
        if(transfer){transfers++;continue;}
        shots.push(p);
      }
      if(!shots.length)continue;
      const stationEdge=row.stationEdge===true;
      const certain=!stationEdge&&(row.stay||visits.has(k+'|'+row.date));
      names.set(k,name);
      out.push({city:name,date:row.date,shots,certain,stationEdge});
    }
    out.sort((a,b)=>Number(b.certain)-Number(a.certain)||b.date.localeCompare(a.date));
    return {groups:out,transfers,repeats};
  }

  function merge(db,groups,uid,canonical=P.key){
    const before=db.passport||[],entries=before.slice(),oldIds=new Set(),byDay=new Map(),names=new Map();
    const slotsAt=new Map(),anchors=new Map(),photoIds=new Set(),edited=new Map(),created=[],next=new Map(),cities=new Set();
    let added=0,fresh=0,skipped=0;
    const index=(e,k,n)=>{
      const id=k+'|'+e.date;
      if(!byDay.has(id))byDay.set(id,[]);
      byDay.get(id).push(n);
    };
    before.forEach((e,n)=>{
      const k=canonical(e.city);
      oldIds.add(e.id);names.set(k,P.city(e.city));index(e,k,n);
      if(e.anchor&&!anchors.has(k))anchors.set(k,e.anchor);
      for(const p of e.photos)photoIds.add(p);
    });
    for(const g of groups){
      const k=canonical(g.city);
      const name=names.get(k)||P.city(g.city);
      const matches=(db.trips||[]).filter(t=>!t.trash&&canonical(t.city)===k&&t.date<=g.date&&
        P.since(t.date,g.date)<t.days.length);
      const trip=matches.length===1?matches[0].uid:'';
      let at=-1;
      for(const p of g.shots){
        if(photoIds.has(p[0]))continue;
        if(photoIds.size>=P.MAX_PHOTOS){skipped++;continue;}
        if(at<0||entries[at].photos.length>=9){
          const key=k+'|'+g.date,slots=byDay.get(key)||[];
          let cursor=slotsAt.get(key)||0;
          while(cursor<slots.length&&entries[slots[cursor]].photos.length>=9)cursor++;
          slotsAt.set(key,cursor);at=slots[cursor]??-1;
          if(at===-1){
            if(entries.length>=3000){skipped++;continue;}
            const e={id:uid(),city:name,date:g.date,text:'',mood:'',trip,photos:[],frames:[]};
            if(anchors.has(k))e.anchor=anchors.get(k).slice();
            entries.push(e);created.push(e);at=entries.length-1;index(e,k,at);
          }else if(oldIds.has(entries[at].id)&&!edited.has(entries[at].id)){
            const prior=entries[at];
            edited.set(prior.id,prior);
            entries[at]={...prior,photos:prior.photos.slice(),frames:prior.frames?.slice()||prior.photos.map(()=>null)};
            if(!entries[at].trip&&trip)entries[at].trip=trip;
          }
        }
        const e=entries[at];
        if(!names.has(k)){names.set(k,name);fresh++;}
        if(!next.has(e.id))e.mediaTag=uid();
        e.photos.push(p[0]);e.frames.push(p.slice(1));photoIds.add(p[0]);
        next.set(e.id,e);cities.add(k);added++;
      }
    }
    const updated=created.concat(entries.slice(0,before.length));
    P.validate(updated);
    return {entries:updated,cities:cities.size,fresh,added,skipped,
      undo:{edited,next:new Map(Array.from(next,([id,e])=>[id,JSON.stringify(e)]))}};
  }
  // Only reverse the entries touched by this run. Never overwrite a later edit,
  // another trip, or a new GPS receipt which arrived in the meantime.
  function undo(entries,changes){
    let current=entries.slice();
    for(const {edited,next} of changes.slice().reverse()){
      let matched=0;
      const out=[];
      for(const e of current){
        if(!next.has(e.id)){out.push(e);continue;}
        if(JSON.stringify(e)!==next.get(e.id))throw Error('记忆已改动，无法整批撤回。');
        if(edited.has(e.id))out.push(edited.get(e.id));
        matched++;
      }
      if(matched!==next.size)throw Error('记忆已有变化，请在城市页核对。');
      current=out;
    }
    P.validate(current);
    return current;
  }
  return {themes,parts,tag,caption,ranked,collections,search,story,plan,merge,undo};
})();
if(typeof module!=='undefined')module.exports=Reel;
