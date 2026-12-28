'use strict';
let rpc=0;
const requests=new Map();
function request(payload){
  return new Promise((resolve,reject)=>{
    const id=++rpc,raw=JSON.stringify(payload);
    if(raw.length>200000)return reject(Error('内容过大，请分段查看。'));
    const timer=setTimeout(()=>{requests.delete(id);reject(Error('请求超时，请检查网络。'));},payload.op==='quote'?115000:55000);
    requests.set(id,{resolve,reject,timer});
    Host.request(id,raw);
  });
}
function response(raw){
  const {id,data,error}=JSON.parse(raw),job=requests.get(id);
  if(!job)return;
  requests.delete(id);clearTimeout(job.timer);
  if(error)job.reject(Error(error));else job.resolve(data);
}
const located=s=>s?.source==='amap'&&Number.isFinite(s.lng)&&Number.isFinite(s.lat);
const coord=s=>[s.lng,s.lat];
const distance=m=>m>=1000?(m/1000).toFixed(1)+' 公里':m+' 米';
const wire=s=>({lat:s.lat,lng:s.lng,city:s.city,adcode:s.adcode||''});
const navPoint=s=>coord(s).concat(s.name.replace(/,/g,'，')).join(',');
let spots=[],searchCity='',target='',geo=null,mapJob=0,mapBack='plan',routeList=[],routeJob=0,addNext=null;
function mapTab(points=null,custom=false){
  if(tab!=='explore')mapBack=custom?tab:'plan';
  if(points==null)points=db.favorites.filter(located);
  geo={points,custom,group:0,fit:true};tab='explore';close();render(true);
}
// Amap's static map accepts at most 10 labelled points. Only request a
// different group when selected, instead of silently cutting off favourites.
const mapPoints=()=>geo.points.slice(geo.group*10,geo.group*10+10);
function fit(points,width,height){
  if(!points.length)return {lng:104.1,lat:35.6,zoom:4};
  const m=WalkGeometry.extent(points,width,height);
  return {lng:m.lng,lat:m.lat,zoom:Math.min(points.length>1?16:15,m.zoom)};
}
function setDrawer(expanded){
  const d=document.querySelector('.drawer');if(!d)return;
  d.classList.toggle('expanded',expanded);d.scrollTop=0;
  d.querySelectorAll('[data-a=expandMap]').forEach(b=>b.setAttribute('aria-expanded',expanded));
  d.querySelector('.grip').setAttribute('aria-label',expanded?'收起地点':'展开地点');
  d.querySelector('.mapItems').toggleAttribute('inert',!expanded);
}
function bindDrawer(){
  const grip=document.querySelector('.drawer .grip');if(!grip)return;
  let y=null,swiped=false;
  grip.onpointerdown=e=>{
    if(!e.isPrimary)return;
    y=e.clientY;swiped=false;grip.setPointerCapture(e.pointerId);
  };
  grip.onpointercancel=()=>{y=null;};
  grip.onpointerup=e=>{
    if(y==null||!e.isPrimary)return;
    if(Math.abs(y-e.clientY)>18){swiped=true;setDrawer(e.clientY<y);}
    y=null;
  };
  grip.onclick=e=>{if(swiped&&e.detail>0)e.stopPropagation();swiped=false;};
}
function explorer(){
  const locked=!Host.hasMap(),many=geo.points.length>10;
  const pageNav=many?`<div class="between mapPager">
    ${btn('mapGroup','上一组','back','light mini','-1')}
    <small>第 ${geo.group+1} / ${Math.ceil(geo.points.length/10)} 组</small>
    ${btn('mapGroup','下一组','chevron','light mini','1')}</div>`:'';
  return `<section class="explorer"><div id="canvasMap">${locked?`<div class="needKey">${icon('map',48)}<h2>用高德探索目的地</h2><p>在高德网页版查地点和路线。配置 Web 服务 Key 后，可直接把地点和用时加入行程。</p>
     ${btn('amapWeb','打开高德网页版','','primary')}${btn('mapKey','配置高德地图','','plain')}</div>`:''}</div>
    <div class="mapBar">${geo.custom?iconBtn('leaveMap','back','','返回'):btn('region',h(searchCity||'中国')+icon('down',17),'','plain')}
    ${btn('search','搜索地点、酒店或景区','search','mapSearch')}</div>
    ${locked?'':`<div class="zoom">${iconBtn('zoom','plus',1,'放大')+iconBtn('zoom','minus',-1,'缩小')+iconBtn('fit','target','','显示全部地点')+iconBtn('wayHere','locate','','我的位置与步行引导')}</div>`}
    <div class="drawer"><button data-a="expandMap" aria-label="展开地点" aria-controls="mapItems" aria-expanded="false" class="grip"></button>
      <div class="between mapCaption"><button data-a="expandMap" class="mapToggle" aria-controls="mapItems" aria-expanded="false">
      ${geo.custom?'行程地点':'收藏地图'}${geo.points.length?' · '+geo.points.length:''}${icon('up',18)}</button>
      ${geo.custom?'':btn('trailOpen','足迹','globe','mini plain','','旅行足迹地图')}${btn('rideDidi','滴滴打车','car','mini tint')}</div>
      <div class="mapItems" id="mapItems" inert>${pageNav}${mapPoints().map((s,i)=>row('pin',(i+1)+'　'+s.name,'pin',s.address,i)).join('')||row('favs','查看收藏','heart','共 '+db.favorites.length+' 个地点')}</div></div></section>`;
}
function bindMap(node,scope,points){
  const fingers=new Map();
  let first=null,pinching=false,helper=null;
  const frame=()=>{
    const [a,b]=[...fingers.values()];
    return b?{pt:[(a[0]+b[0])/2,(a[1]+b[1])/2],spread:Math.hypot(a[0]-b[0],a[1]-b[1])}:{pt:a,spread:0};
  };
  const input=e=>{
    const rect=node.getBoundingClientRect();
    fingers.set(e.pointerId,[(e.clientX-rect.left)*scope.width/rect.width,(e.clientY-rect.top)*scope.height/rect.height]);
  };
  const zoom=f=>pinching?Math.min(17,Math.max(1,scope.zoom+Math.round(Math.log2(Math.max(f.spread,1)/Math.max(first.spread,1))))):scope.zoom;
  const clear=()=>{
    fingers.clear();first=null;helper?.remove();helper=null;
  };
  node.onpointerdown=e=>{
    if(!e.isTrusted||e.button!==0||!node.querySelector('img')||fingers.size>1)return;
    input(e);node.setPointerCapture(e.pointerId);first=frame();pinching=fingers.size===2;
  };
  node.onpointercancel=clear;
  node.onpointermove=e=>{
    if(!fingers.has(e.pointerId))return;
    input(e);const f=frame(),dx=f.pt[0]-first.pt[0],dy=f.pt[1]-first.pt[1];
    if(!pinching&&Math.hypot(dx,dy)<18)return;
    if(!helper){helper=document.createElement('span');helper.className='mapGesture';node.append(helper);}
    helper.textContent=pinching?'缩放至 '+zoom(f)+' 级':(Math.abs(dx)>Math.abs(dy)?dx>0?'向西':'向东':dy>0?'向北':'向南')+'平移';
  };
  node.onpointerup=e=>{
    if(!fingers.has(e.pointerId))return;
    input(e);
    const f=frame(),z=zoom(f),start=first.pt;
    clear();
    if(z===scope.zoom&&Math.hypot(start[0]-f.pt[0],start[1]-f.pt[1])<18){
      if(pinching)return;
      // Existing marker anchors, never an invented POI at the tapped location.
      const distances=points.map(p=>{
        const [x,y]=WalkGeometry.screen(p,scope);
        return Math.hypot(x-f.pt[0],y-15-f.pt[1]);
      });
      const closest=Math.min(...distances);
      if(closest<=32)inspect(mapPoints()[distances.indexOf(closest)]);
      return;
    }
    Object.assign(geo,WalkGeometry.reframe(scope,start,f.pt,z));paintMap();
  };
}
async function paintMap(){
  bindDrawer();
  const node=$('canvasMap'),job=++mapJob;
  if(!node||!Host.hasMap())return;
  const {width:w,height:y}=node.getBoundingClientRect();
  const scale=Math.min(1.6,1024/y,1024/w);
  const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(y*scale)),markers=mapPoints().map(coord);
  if(geo.fit){Object.assign(geo,fit(markers,width,height));geo.fit=false;}
  const scope={lng:geo.lng,lat:geo.lat,zoom:geo.zoom,width,height};
  node.innerHTML='<div role="status" class="loading">正在加载高德地图…</div>';
  try{
    const r=await request({op:'map',...scope,markers});
    if(job!==mapJob||!node.isConnected)return;
    const img=new Image();img.alt='高德地图，拖动平移、双指缩放。可从下方地点列表选择标记。';img.src=r.image;
    node.replaceChildren(img);bindMap(node,scope,markers);
  }catch(e){if(job===mapJob)node.innerHTML=`<div class="needKey"><p>${h(e.message)}</p>${btn('fit','重新加载','','primary')+btn('mapKey','配置高德','','tint')}</div>`;}
}
function searchSheet(word='',id='',region=tab==='explore'?searchCity:city()||searchCity){
  target=id;spots=[];
  show(id?'核对高德地点':'搜索地点',input('region','城市（可留空）',region,32)+
    `<div class="inline"><input id="query" maxlength="80" aria-label="搜索地点" placeholder="景点、车站、餐厅或酒店" value="${h(word)}">${btn('lookup','搜索','search','primary')}</div>
    <div id="results">${Host.hasMap()?'<p class="hint">由高德地图提供地点和地址，选择前请核对城市和分店。</p>':row('mapKey','配置高德 Web 服务 Key','lock','也可在高德地图中打开搜索结果')}</div>`,
    btn('external','去高德搜 ↗','','light')+(trip()&&!id?btn('custom','手动添加','edit','tint'):btn('favs','我的收藏','heart','tint')));
}
async function lookup(){
  const keyword=val('query'),region=val('region'),node=$('results');
  requireThat(keyword,'请输入要搜索的地点。');
  if(!Host.hasMap()){Host.browseMap((region+' '+keyword).trim());return;}
  searchCity=region;
  node.innerHTML='<p class="loading">正在搜索高德地点…</p>';
  const mark=++mapJob;
  try{
    const {places}=await request({op:'search',city:region,keyword});
    if(mark!==mapJob||!node.isConnected)return;
    spots=places.map(p=>({...unknown(p.name.slice(0,64),'amap'),city:(p.city||region).slice(0,32),poi:p.id,lat:p.lat,lng:p.lng,address:p.address,adcode:p.adcode,photo:p.photo||'',...(p.average>0?{average:p.average}:{})}));
    node.innerHTML=places.length?(target?'':btn('showAll','地图查看前 10 处','map','mini tint'))+spots.map((s,j)=>`<div class="candidate">
      <span id="pic${j}" class="thumb">${icon('pin')}</span><button class="expand link" data-a="inspect" data-i="${j}"><b>${h(s.name)}</b><small>${h(s.city+' '+s.address)}</small>${s.average?'<small>高德人均参考 '+money(s.average)+'</small>':''}</button>
      ${btn('choose',target?'确认':tab==='detail'?'加到当天':'加入','','mini tint',j)}</div>`).join(''):'<p>没有搜索到地点，试试其他关键词或清空城市。</p>';
  }catch(e){if(mark===mapJob)node.innerHTML=`<p>${h(e.message)}</p>${btn('mapKey','检查高德配置','settings','mini tint')}`;}
}
function pick(s){
  if(!trip()){addNext=s;return tripForm(true,s.city||'');}
  show('你想添加至哪一天',`<p>${h(trip().name)} · ${h(s.name)}</p><div class="picker">${trip().days.map((d,i)=>`<label><input type="radio" name="when" value="${i}" ${db.day===i?'checked':''}><b>${date(i).slice(5).replace('-','.')} 周${'日一二三四五六'[new Date(date(i)+'T12:00:00').getDay()]}</b></label>`).join('')}</div>`,btn('acceptSpot','','check','primary confirmDay','','确认加入'));
  addNext=s;
  document.querySelector('.picker input:checked')?.parentElement.scrollIntoView({block:'nearest'});
}
function inspect(s){
  show(s.name,`<p>${h(s.city)}　${h(s.address)}</p>${Fares.references(s)}${located(s)?row('oneMap','在地图中显示','map')+row('wayTo','从我的位置步行前往','walk','在行笺内查看位置和逐段引导')+row('navHere','高德步行导航','route','打开高德，导航到此地点')+row('navDrive','高德驾车导航','car','从当前位置出发')+row('rideDidi','滴滴打车','external','只打开滴滴，手动确认上下车点'):row('searchName','用高德核对地点','search')}${row('mkPoint','查看景区门票','ticket','用地点名称查询途牛可售票种')}`,btn('star',db.favorites.some(f=>sameSpot(f,s))?'取消收藏':'收藏','heart','light')+okBtn('pick','加入行程'));
  addNext=s;
}
const sameSpot=(a,b)=>a.id===b.id||!!a.poi&&a.poi===b.poi;
function routeStops(q){
  const a=q.stops.filter(s=>s.selected);
  if(q.origin)a.unshift({...q.originPlace,id:'origin',name:q.origin});
  if(q.destination)a.push({...q.destinationPlace,id:'destination',name:q.destination});
  return a;
}
function routing(){
  const q=draft(),list=routeStops(q);
  const pairs=list.slice(1).map((s,k)=>[list[k],s]),all=list.every(located);
  show('高德路线规划',`<div class="segments">${Object.entries(modeNames).map(([id,title])=>btn('routeMode',title,'','segment '+(id===q.mode?'on':''),id)).join('')}</div>
    <div class="hint">核对每站位置后，按顺序获取真实路线。${Host.hasMap()?'查询会使用你的高德配额。':'请先配置高德 Web 服务 Key。'}</div>
    ${Host.hasMap()?'':btn('mapKey','配置高德','lock','tint mini')}
    ${list.map((s,k)=>{
      const edge=k?list[k-1].id+'>'+s.id:'',r=q.routes[edge];
      return (k?`<div class="routeEdge">${r?distance(r.distance)+' · '+r.minutes+' 分钟<br>'+(Fares.quotes(r)?Fares.quotes(r)+'<br>':'')+stamp(r.at):q.legs[edge]!=null?'手填 '+q.legs[edge]+' 分钟':'尚未查询'}${located(s)&&located(list[k-1])?btn('legInfo','查看路线','route','mini plain',k-1):''}</div>`:'')+row('match',s.name,'pin',located(s)?s.address||'已确认高德地点':'点击匹配高德地点',s.id);
    }).join('')||'<p>请先添加至少两个地点。</p>'}
    ${row('rideDidi','滴滴打车','car','在滴滴选择上下车点和车型')}
    <div id="progress" class="hint"></div>
    ${all&&list.length>2?row('optimize','查询其他顺序并优化','spark','最多 '+optimizationPairs(q).length+' 次请求，确认后开始'):''}
    ${btn('legs','手动录入分段用时','edit','plain mini')}`,
    btn('add','添加地点','plus','tint')+(all&&pairs.length?okBtn('routes','查询 '+pairs.length+' 段'):okBtn('resolveNext',all?'继续':'核对地点')));
}
function optimizationPairs(q){
  const list=routeStops(q);
  return list.flatMap(a=>list.filter(b=>a!==b&&a.id!=='destination'&&b.id!=='origin'&&!(a.id==='origin'&&b.id==='destination')).map(b=>[a,b]));
}
function resetLegs(q,id){
  for(const k of Object.keys(q.legs))if(!id||k.split('>').includes(id)){delete q.legs[k];delete q.routes[k];}
}
function matchPOI(s){
  const id=target;
  edit(q=>{
    resetLegs(q,id);
    if(['origin','destination'].includes(id)){
      q[id]=s.name;q[id+'Place']=s;
    }else{
      requireThat(!q.stops.some(a=>a.id!==id&&a.poi===s.poi),'该地点已在当天清单中。');
      const old=by(q,id);
      Object.assign(old,{...s,id:s.id,note:old.note,stay:old.stay,priority:old.priority,fixed:old.fixed,open:old.open,close:old.close,selected:old.selected});
    }
  },'已确认高德位置');target='';routing();
}
async function getRoutes(which){
  if(!Host.hasMap()){Host.mapSettings();return;}
  const q=draft(),list=routeStops(q),opt=which==='all',rev=db.rev;
  const pairs=opt?optimizationPairs(q):list.slice(1).map((s,i)=>[list[i],s]);
  const only=typeof which==='number',todo=only?[pairs[which]]:pairs;
  const node=$('progress'),job=++routeJob;
  if(!node)return;
  let saved=[],error='';
  for(const [from,to] of todo){
    if(!node.isConnected||routeJob!==job||db.rev!==rev)return;
    node.textContent='正在查询 '+(saved.length+1)+' / '+todo.length+' 段 · '+from.name+' → '+to.name;
    try{
      const r=await request({op:'route',mode:q.mode,from:wire(from),to:wire(to)});
      const minutes=Math.ceil(r.duration/60);
      requireThat(minutes<=1439,'跨天路段请拆分到多日行程。');
      saved.push({key:from.id+'>'+to.id,result:{minutes,distance:r.distance,at:Date.now(),fare:r.fare,taxi:r.taxi,tolls:r.tolls},r,from,to});
    }catch(e){error=from.name+' → '+to.name+'　'+e.message;break;}
    if(saved.length<todo.length)await new Promise(done=>setTimeout(done,300));
  }
  if(!node.isConnected||routeJob!==job||db.rev!==rev)return;
  if(!saved.length){node.textContent=error;return;}
  edit(d=>{
    for(const {key,result} of saved){d.legs[key]=result.minutes;d.routes[key]=result;}
    if(!error)d.keepOrder=!opt;
  },'已获取 '+saved.length+' 段高德路线');
  if(only)return showLeg(saved[0],q.mode);
  if(error){routing();$('progress').textContent=error;return;}
  previewPlan();
}
async function showLeg({result,r,from,to},mode){
  routeList=[from,to];
  show(modeNames[mode]+'路线',`<h3>${h(from.name)} → ${h(to.name)}</h3><p>${distance(r.distance)} · 约 ${result.minutes} 分钟</p>${Fares.quotes(r)?'<p class="fareNote">高德参考 · '+Fares.quotes(r)+'</p>':''}
    ${mode==='walking'?row('wayLeg','从当前位置开始步行','walk','按手机位置重新规划，到达本段终点'):''}
    <div class="duo">${btn('navLeg','高德导航到终点','route','tint grow')+btn('rideDidi','滴滴打车','car','light grow')}</div>
    <div id="legMap">正在加载高德路线图…</div>
    ${r.steps.map((v,i)=>`<p>${i+1}. ${h(v)}</p>`).join('')}`,btn('routing','返回分段')+okBtn('navigate','高德查看'));
  const node=$('legMap');
  try{
    const {lng,lat,zoom}=fit([coord(from),coord(to),...r.path],680,480);
    const path=r.path.length>1500?r.path.filter((p,i)=>i%Math.ceil(r.path.length/1500)===0||i===r.path.length-1):r.path;
    const data=await request({op:'map',lng,lat,zoom,width:680,height:480,path,markers:[coord(from),coord(to)]});
    const img=new Image();img.src=data.image;img.alt='高德路线图';node.replaceChildren(img);
    if(!path.length)node.append('该路线未返回轨迹，仅标记起终点。');
  }catch(e){node.textContent=e.message;}
}
function mapActions(a,i){
  switch(a){
    case 'mapKey':return Host.mapSettings();
    case 'getKey':return Host.amapPage(true);
    case 'amapWeb':return Host.browseMap('');
    case 'search':return searchSheet();
    case 'add':{
      const value=$('quickStop')?val('quickStop'):'';
      requireThat(quickNames(value).length<=1&&value.length<=64,'高德一次搜一个地名。多站可点「加入」一起保存。');
      searchSheet(value);
      if(value&&Host.hasMap())return lookup();
      $('query').focus();return;
    }
    case 'region':return show('搜索范围',input('newRegion','城市，留空搜索全国',searchCity,32),okBtn('setRegion','确定'));
    case 'setRegion':searchCity=val('newRegion');close();render();return searchSheet('','',searchCity);
    case 'lookup':return lookup();
    case 'external':requireThat(val('query'),'请填写地点名称');return Host.map(val('region')+' '+val('query'));
    case 'choose':{
      const point=spots[i];
      if(target)return matchPOI(point);
      if(tab==='detail'&&trip()&&point){
        requireThat(!draft().stops.some(p=>sameSpot(p,point)),'当天已经加入这个地点。');
        const full=draft().stops.filter(s=>s.selected).length>=8;
        return edit(q=>append(q,point),full?'已加入候选，勾选后再排路线':'已加入第 '+(db.day+1)+' 天');
      }
      return pick(point);
    }
    case 'inspect':return inspect(spots[i]);
    case 'favs':return show('我的收藏',db.favorites.map((s,k)=>row('fav',s.name,'heart',s.address||s.city,k)).join('')||'<p>还没有收藏地点。</p>',okBtn('search','搜索地点'));
    case 'fav':return inspect(db.favorites[i]);
    case 'star':{
      const n=db.favorites.findIndex(f=>sameSpot(f,addNext));
      act(()=>{if(n<0)db.favorites.push(J.copy(addNext));else db.favorites.splice(n,1);},n<0?'已收藏地点':'已取消收藏');
      if(tab==='explore'&&!geo.custom)mapTab();return;
    }
    case 'searchName':return searchSheet(addNext.name,'',addNext.city);
    case 'pin':return inspect(mapPoints()[i]);
    case 'rideDidi':return Host.travelSite('didi');
    case 'railApp':return Host.travelSite('rail');
    case 'navDrive':return Host.navigate('',navPoint(addNext),'driving');
    case 'navLeg':return Host.navigate('',navPoint(routeList[1]),draft().mode);
    case 'navHere':return Host.navigate('',navPoint(addNext),'walking');
    case 'oneMap':return mapTab([addNext],true);
    case 'showAll':return mapTab(spots.slice(0,10),true);
    case 'expandMap':return setDrawer(!document.querySelector('.drawer.expanded'));
    case 'mapGroup':{
      const group=geo.group+Number(i);
      requireThat(group>=0&&group*10<geo.points.length,group<0?'已经是第一组':'已经是最后一组');
      geo.group=group;geo.fit=true;return render();
    }
    case 'leaveMap':tab=mapBack;return render(true);
    case 'dayMap':{
      const points=routeStops(draft()).filter(located);
      if(!points.length)return routing();
      return mapTab(points,true);
    }
    case 'zoom':geo.zoom=Math.min(17,Math.max(1,geo.zoom+Number(i)));return paintMap();
    case 'fit':geo.fit=true;return paintMap();
    case 'pick':return pick(addNext);
    case 'acceptSpot':{
      const n=Number(document.querySelector('[name=when]:checked').value);
      requireThat(!trip().days[n].draft.stops.some(s=>sameSpot(s,addNext)),'当天已加入该地点。');
      act(()=>{db.day=n;append(draft(),addNext);day().dirty=true;tab='detail';},'已添加到第 '+(n+1)+' 天',true,true);addNext=null;return;
    }
    case 'routing':return routing();
    case 'resolveNext':{
      const s=routeStops(draft()).find(s=>!located(s));
      return s?searchSheet(s.name,s.id,city()):searchSheet();
    }
    case 'routeMode':
      if(i===draft().mode)return;
      if(Object.keys(draft().legs).length)return confirmBox('切换为'+modeNames[i],'将清除此日之前查询或手填的分段用时。已保存的历史版本仍可恢复。','changeMode',i,'切换');
    case 'changeMode':edit(q=>{q.mode=i;resetLegs(q);},'交通方式已切换，需重新查询用时');return routing();
    case 'match':{
      const s=routeStops(draft()).find(s=>s.id===i);
      return searchSheet(s.name,i,s.city||city());
    }
    case 'optimize':return confirmBox('查询所有方向','将向高德请求 '+optimizationPairs(draft()).length+' 段路线，更新对应手填用时。查询会使用你的配额。','allRoutes','','开始查询');
    case 'allRoutes':routing();return getRoutes('all');
    case 'routes':return getRoutes('ordered');
    case 'legInfo':return getRoutes(Number(i));
    case 'navigate':return Host.navigate(...routeList.map(navPoint),draft().mode);
    default:return importAction(a,i);
  }
}
