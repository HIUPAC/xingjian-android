'use strict';
const Journal = (() => {
  const FORMAT='xingjian-2';
  const copy=x=>JSON.parse(JSON.stringify(x));
  let seq=0;
  const uid=()=>Date.now().toString(36)+'_'+(++seq)+'_'+Math.random().toString(36).slice(2,9);
  const pad=n=>String(n).padStart(2,'0');
  function dateAt(date,offset=0) {
    const d=date ? new Date(date+'T12:00:00') : new Date();
    d.setDate(d.getDate()+offset);
    return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  }
  function day() {
    return {draft:{start:'09:00',end:'17:00',origin:'',destination:'',mode:'walking',
      keepOrder:true,routes:{},legs:{},stops:[]},history:[],dirty:true};
  }
  function trip(name,city,date,count=1) {
    return {uid:uid(),name,city,date,days:Array.from({length:count},day),tasks:[],
      expenses:[],budget:0,notes:'',trash:false};
  }
  const planOf=d=>Planner.plan({...d,stops:d.stops.filter(s=>s.selected)});
  const latest=d=>d.history[d.history.length-1];
  function save(d,version) {
    if ((latest(d)?.v||0)!==version) throw Error('已保存版本有变化，请重新预览。');
    const p=planOf(d.draft);
    if(!p.ok) throw Error(p.error);
    d.history.push({v:version+1,ts:Date.now(),data:copy(d.draft),plan:p});
    d.history=d.history.slice(-12);
    d.dirty=false;
  }
  function initial() {
    return {format:FORMAT,rev:0,active:'',day:0,trips:[],favorites:[],chats:[],profile:{name:'旅行者',taste:''}};
  }
  function migrate(x) {
    // v1 的内置地点只有名称可以沿用。手工录入的时间、单向路段和笔记留在原处。
    const clean=s=>{
      if (s.source==='sample') Object.assign(s,{source:'reference',address:'',open:'00:00',close:'23:59',fixed:null});
      delete s.lat;delete s.lng;
    };
    const draft=q=>{
      q.mode=q.mode==='car'?'driving':'walking';
      q.routes={};delete q.defaultMinutes;
      if(q.origin==='酒店'&&!Object.keys(q.legs).some(k=>k.startsWith('origin>')))q.origin='';
      if(q.destination==='酒店'&&!Object.keys(q.legs).some(k=>k.endsWith('>destination')))q.destination='';
      q.stops.forEach(clean);
    };
    x.favorites.forEach(clean);
    for(const t of x.trips){
      if(t.sample){t.trash=true;delete t.sample;}
      for(const d of t.days){
        draft(d.draft);
        for(const h of d.history){draft(h.data);h.plan=null;}
        d.dirty=true;
      }
    }
    if(!x.trips.some(t=>t.uid===x.active&&!t.trash)){
      x.active=x.trips.find(t=>!t.trash)?.uid||'';x.day=0;
    }
    return {...initial(),...x,format:FORMAT};
  }
  const assert=ok=>{if(!ok)throw Error('内容不完整或格式不符，请使用行笺导出的 JSON 备份。');};
  const str=(s,n=120)=>assert(typeof s==='string'&&s.length<=n);
  const num=(v,min=0,max=1e9)=>assert(Number.isSafeInteger(v)&&v>=min&&v<=max);
  const arr=(x,n)=>assert(Array.isArray(x)&&x.length<=n);
  const id=x=>assert(typeof x==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(x));
  function place(s){
    id(s.id); str(s.name,64); str(s.city,32); str(s.address,160); str(s.note||'',500);
    assert(s.name.trim()&&(/^(u_[a-zA-Z0-9_-]+)$/.test(s.id)||Planner.catalog.some(p=>p.id===s.id&&p.name===s.name)));
    assert(['amap','reference','manual','ai'].includes(s.source));
    if(s.lat!=null||s.lng!=null) assert(Number.isFinite(s.lat)&&Math.abs(s.lat)<=90&&Number.isFinite(s.lng)&&Math.abs(s.lng)<=180);
    if(s.average!==undefined)num(s.average,1);
    if(s.source==='amap'){str(s.poi,80);assert(s.lat!=null&&s.lng!=null);}
    if(s.aliases) {arr(s.aliases,32);s.aliases.forEach(x=>str(x));}
    num(s.stay,1,1439);num(s.priority,1,5);
    for(const x of [s.open,s.close,s.fixed||'00:00'])assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(x));
    assert(s.open<s.close);
  }
  function validateDraft(d) {
    if(d.scheduled!==undefined)assert(typeof d.scheduled==='boolean');
    str(d.start,5);str(d.end,5);str(d.origin,64);str(d.destination,64);
    assert(d.start<d.end && typeof d.keepOrder==='boolean' && ['walking','driving','transit','bicycling'].includes(d.mode));
    for(const x of [d.start,d.end])assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(x));
    for (const k of ['originPlace','destinationPlace']) if(d[k]) place(d[k]);
    assert(d.routes && typeof d.routes==='object'&&!Array.isArray(d.routes));
    for(const [key,r] of Object.entries(d.routes)){
      num(r.minutes,0,1439);num(r.distance,0,100000000);num(r.at,1,Number.MAX_SAFE_INTEGER);
      for(const k of ['fare','taxi','tolls'])if(r[k]!==undefined)num(r[k],1);
      assert(d.legs[key]===r.minutes);
    }
    arr(d.stops,120);
    assert(new Set(d.stops.map(s=>s.id)).size===d.stops.length);
    for(const s of d.stops){place(s);assert(typeof s.selected==='boolean');}
    assert(d.legs&&typeof d.legs==='object'&&!Array.isArray(d.legs));
    for (const [key,n] of Object.entries(d.legs)) {
      assert(/^[a-zA-Z0-9_-]{1,80}>[a-zA-Z0-9_-]{1,80}$/.test(key));
      if(n!==null) num(n,0,1439);
    }
  }
  function parse(raw,external=false,archive=false) {
    assert(typeof raw==='string'&&raw.length<=4194304);
    let x=JSON.parse(raw,(k,v)=>{
      assert(!['__proto__','prototype','constructor'].includes(k));return v;
    });
    if(x.format==='xingjian-1')x=migrate(x);
    if(x.passport!==undefined){
      Passport.validate(x.passport);
      // An arbitrary JSON file must never point at pictures already on this phone.
      if(external&&!archive)x.passport=Passport.portable(x.passport);
    }
    if(x.outing!==undefined)Week.validate(x.outing);
    if(x.rateBook!==undefined)Rates.validate(x.rateBook);
    if(x.billTemplates!==undefined)Cashbook.validateTemplates(x.billTemplates);
    str(x.profile.name,32);str(x.profile.taste,300);
    if(x.profile.origin!=null)str(x.profile.origin,30);if(x.profile.region!=null)str(x.profile.region,110);
    arr(x.chats,50);
    for(const c of x.chats){
      id(c.id);str(c.title,64);if(c.trip)id(c.trip);
      arr(c.items,100);
      for(const m of c.items){
        assert(['user','ai'].includes(m.role));str(m.text,20000);
        if(m.plan){str(m.plan.city,32);str(m.plan.name,64);arr(m.plan.days,60);
          for(const day of m.plan.days){str(day.title,64);arr(day.places,30);day.places.forEach(p=>str(p,64));}
        }
      }
    }
    assert(x.format===FORMAT);num(x.rev,0,Number.MAX_SAFE_INTEGER);if(x.active!=='')id(x.active);num(x.day,0,59);
    arr(x.trips,200);arr(x.favorites,800);x.favorites.forEach(place);
    assert(new Set(x.trips.map(t=>t.uid)).size===x.trips.length);
    const active=x.trips.find(t=>t.uid===x.active);
    assert(active?!active.trash&&active.days.length>x.day:x.active===''&&!x.trips.some(t=>!t.trash));
    let cost=0;
    for(const t of x.trips) {
      id(t.uid);str(t.name,64);str(t.city,32);if(t.region!=null)str(t.region,110);str(t.notes,5000);num(t.budget);
      assert(/^\d{4}-\d\d-\d\d$/.test(t.date)&&dateAt(t.date)===t.date);
      arr(t.days,60);assert(t.days.length>0);arr(t.expenses,3000);arr(t.tasks,500);
      for(const e of t.expenses){str(e.name);num(e.cents,1);num(e.day,0,t.days.length-1);
        if(['category','source','paid','note','key','value','via'].some(k=>e[k]!==undefined))assert(Cashbook.valid(e));
      }
      if(t.members!==undefined||t.orders!==undefined||t.expenses.some(e=>e.payer!==undefined||e.participants!==undefined||e.orderId!==undefined))Ledger.validate(t);
      for(const task of t.tasks){str(task.name);assert(typeof task.done==='boolean');}
      for(const d of t.days) {
        validateDraft(d.draft);arr(d.history,12);
        let version=0;
        for(const h of d.history){
          num(h.v,version+1);version=h.v;num(h.ts,1,Number.MAX_SAFE_INTEGER);validateDraft(h.data);
          if(external&&h.plan!==null){
            cost+=h.data.stops.filter(s=>s.selected).length===8?30:1;
            assert(cost<4500);
            h.plan=planOf(h.data);assert(h.plan.ok);
          }
        }
        if(!d.dirty) assert(d.history.length&&JSON.stringify(d.draft)===JSON.stringify(latest(d).data));
      }
    }
    return x;
  }
  function read() {
    const raw=Host.load();
    return raw?parse(raw):initial();
  }
  function write(x) {
    const raw=JSON.stringify({...x,rev:x.rev+1});
    parse(raw);
    if (new Blob([raw]).size>4194304) throw Error('本机行程已达 4 MB，请备份后清理回收站。');
    if(!Host.store(raw)) throw Error('无法写入，请检查可用空间或重新打开应用。');
    x.rev++;
  }
  return {copy,uid,dateAt,day,trip,planOf,latest,save,initial,parse,read,write};
})();
