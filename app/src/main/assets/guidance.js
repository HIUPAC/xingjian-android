
'use strict';
// Geometry is used only to project an actual high-resolution Amap path and a
// converted Android fix. A missing polyline is never replaced by a straight line.
const WalkGeometry=(()=>{
  const rad=Math.PI/180,meters=6371008.8*rad;
  const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85;
  function xy([x,y],zoom){
    const n=256*2**zoom;
    return [(x+180)/360*n,(1-Math.asinh(Math.tan(y*rad))/Math.PI)/2*n];
  }
  function screen(point,map){
    const a=xy(point,map.zoom),b=xy([map.lng,map.lat],map.zoom);
    return [a[0]-b[0]+map.width/2,a[1]-b[1]+map.height/2];
  }
  // Keep the map under the user's fingers fixed when pan and pinch happen
  // together. Both anchors are expressed in the provider's raster pixels.
  function reframe(m,start,end,zoom){
    const n=256*2**zoom,factor=2**(zoom-m.zoom);
    const [cx,cy]=xy([m.lng,m.lat],zoom);
    const x=cx+(start[0]-m.width/2)*factor-end[0]+m.width/2;
    const y=cy+(start[1]-m.height/2)*factor-end[1]+m.height/2;
    return {lng:Math.max(-179.999,Math.min(179.999,360*x/n-180)),
      lat:Math.max(-82,Math.min(82,Math.atan(Math.sinh(Math.PI*(1-2*y/n)))/rad)),zoom};
  }
  function extent(points,width,height){
    let l=180,r=-180,t=85,b=-85;
    for(const [x,y] of points){l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}
    const m={width,height,zoom:17,lng:(l+r)/2,lat:(t+b)/2};
    while(m.zoom>2){
      const a=screen([l,b],m),c=screen([r,t],m);
      if(a[0]>50&&a[1]>50&&c[0]<width-50&&c[1]<height-50)break;
      m.zoom--;
    }
    return m;
  }
  function gap(a,b){return meters*Math.hypot((a[0]-b[0])*Math.cos((a[1]+b[1])*.5*rad),a[1]-b[1]);}
  function prepare(path,turns){
    if(!Array.isArray(path)||path.length<2||path.length>10000||!path.every(valid)||!Array.isArray(turns)||!turns.length)return null;
    const lens=[0];
    for(let i=1;i<path.length;i++)lens.push(lens[i-1]+gap(path[i-1],path[i]));
    const total=lens[lens.length-1];
    if(total<1||turns.some((t,i)=>!Number.isInteger(t?.end)||t.end<0||t.end>=path.length||(i&&t.end<turns[i-1].end))||
        turns[turns.length-1].end!==path.length-1||!turns.some(t=>t.instruction))return null;
    return {path,turns,lens,total};
  }
  function project(geo,fix,history){
    if(!geo||!valid(fix))return null;
    const [x,y]=fix,cos=Math.cos(y*rad),{path,lens,turns,total}=geo;
    let best=null;
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i],u=(b[0]-a[0])*cos,v=b[1]-a[1],dx=(x-a[0])*cos,dy=y-a[1];
      const t=Math.max(0,Math.min(1,(u*dx+v*dy)/(u*u+v*v||1)));
      const deviation=Math.hypot(dx-t*u,dy-t*v)*meters;
      const along=lens[i-1]+t*(lens[i]-lens[i-1]);
      // Prefer the previous branch only when two paths nearly overlap.
      const score=deviation+(Number.isFinite(history)?Math.min(12,Math.abs(along-history)*.04):0);
      if(!best||score<best.score)best={along,score,deviation};
    }
    let index=turns.findIndex(turn=>lens[turn.end]>best.along+2&&turn.instruction);
    if(index<0)index=turns.length-1;
    return {...best,index,next:Math.max(0,lens[turns[index].end]-best.along),remaining:total-best.along};
  }
  return {prepare,project,gap,screen,extent,valid,reframe};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=WalkGeometry;

const Guidance=(()=>{
  const W=WalkGeometry;
  let backTo='explore',targetPoint=null,fix=null,area=null,viewMap=null,route=null,track=null,progress=null,near=0;
  let serial=0,watch=0,mapSerial=0,routeSerial=0,replan=0,lastPlan=0,warn='',overview=false,walking=false;
  let mapIssue='',routeBusy=false,mapBusy=false,phase='ready',staleTimer=null,receipt=0,startedAt=0;
  const coordNow=()=>[fix.lng,fix.lat],hasDestination=()=>!!targetPoint;
  const here=()=>tab==='guide';
  const recent=()=>!!fix&&Date.now()-receipt<90000;
  const live=()=>phase==='live'||phase==='locating';
  const shortlist=()=>[...(draft()?.stops||[]),...db.favorites].filter(located)
    .filter((s,i,arr)=>arr.findIndex(a=>sameSpot(s,a))===i).slice(0,12);
  function clearUpdates(){
    clearInterval(staleTimer);staleTimer=null;
    if(watch)Host.stopPosition?.();
    watch=0;routeSerial++;mapSerial++;routeBusy=false;mapBusy=false;
  }
  function dispose(){
    clearUpdates();
    fix=area=viewMap=route=track=progress=targetPoint=null;
    warn=mapIssue='';walking=overview=false;phase='ready';receipt=startedAt=near=replan=lastPlan=0;
  }
  function leave(){
    dispose();tab=backTo;close();render(true);
  }
  function open(s=null){
    if(s)requireThat(located(s)&&W.valid(coord(s)),'请先用高德核对目的地。');
    if(!here())backTo=tab;
    close();dispose();targetPoint=s;
    renderGuide();
  }
  function renderGuide(){
    tab='guide';render(true);
  }
  function start(){
    if(!Host.hasMap())return Host.mapSettings();
    requireThat(typeof Host.position==='function','请升级到支持前台定位的安卓版本。');
    clearUpdates();
    area=fix=route=track=viewMap=progress=null;mapIssue=warn='';
    near=replan=lastPlan=receipt=0;overview=false;
    phase='locating';walking=hasDestination();
    watch=++serial;startedAt=Date.now();
    Host.position(watch,walking);
    draw();
    staleTimer=setInterval(()=>{
      if(!here()||!watch)return;
      if(phase==='locating'&&Date.now()-startedAt>115000){
        pause('定位等待超时。请检查权限和网络后重试。');return;
      }
      if(fix&&!recent())pause('位置超过 90 秒没有更新，已暂停引导。');
    },5000);
  }
  function pause(message='已暂停定位。'){
    clearUpdates();phase='paused';warn=message;draw();
  }
  function event(name,raw){
    if(!here()||!watch)return;
    let data;try{data=JSON.parse(raw);}catch{return;}
    if(data?.id!==watch)return;
    if(name!=='wayLocation')return pause(data.reason||'定位已暂停。');
    if(!W.valid([data.lng,data.lat])||!Number.isFinite(data.accuracy)||walking&&!data.precise)
      return pause('当前位置精度不足，请稍后重试。');
    const initial=!fix;fix=data;receipt=Date.now();phase='live';
    if(data.area)area=data.area;
    if(!walking){
      phase='single';clearUpdates();draw();void paint();return;
    }
    if(initial){draw();void plan();return;}
    updateWalk();
  }
  async function plan(){
    if(!here()||!walking||!watch||!recent()||routeBusy)return;
    const token=++routeSerial;
    routeBusy=true;warn='';lastPlan=Date.now();near=0;
    mapSerial++;mapBusy=false;track=progress=route=null;
    draw();
    try{
      const result=await request({op:'route',mode:'walking',guiding:true,from:wire(fix),to:wire(targetPoint)});
      if(token!==routeSerial||!here()||!watch)return;
      const poly=W.prepare(result.path,result.turns);
      if(!poly){
        if(result.distance===0&&W.gap(coordNow(),coord(targetPoint))<=30){arrived();return;}
        throw Error('高德没有返回完整步行引导，请重新规划或打开高德地图。');
      }
      track=poly;route=result;routeBusy=false;overview=false;
      updateWalk(true);
    }catch(err){
      if(token===routeSerial&&here())pause(err.message||'路线规划失败。');
    }
  }
  function arrived(){clearUpdates();phase='arrived';warn='已到达目的地附近，请核对实际入口。';draw();}
  function updateWalk(refresh=false){
    if(!here()||!watch||!walking||!track||routeBusy)return;
    progress=W.project(track,coordNow(),progress?.along);
    if(!progress)return pause('无法计算当前位置。');
    const off=progress.deviation>Math.max(60,fix.accuracy*1.6);
    near=off?near+1:0;
    if(!off&&progress.remaining<24&&W.gap(coordNow(),coord(targetPoint))<35&&fix.accuracy<=35)return arrived();
    if(off&&near>=2&&Date.now()-lastPlan>45000&&replan<2){replan++;void plan();return;}
    warn=off?'位置已偏离路线，先核对周围路标。'+(replan>=2?'请手动重新规划。':''):'';
    draw();
    if(!viewMap||refresh){void paint();return;}
    const [x,y]=W.screen(coordNow(),viewMap);
    if(!overview&&(x<100||y<85||x>viewMap.width-100||y>viewMap.height-85))void paint();
  }
  async function paint(){
    if(!fix||!here()||!recent()||mapBusy||phase==='paused')return;
    const width=700,height=520;
    const scope=overview&&track?W.extent([coordNow(),...track.path,coord(targetPoint)],width,height):
        {lng:fix.lng,lat:fix.lat,zoom:walking?17:fix.accuracy>700?12:15,width,height};
    const job=++mapSerial;
    mapBusy=true;mapIssue='';viewMap=null;draw();
    try{
      const out=await request({op:'map',...scope});
      if(job!==mapSerial||!here())return;
      if(!/^data:image\/(png|jpeg|webp);base64,/.test(out.image))throw Error('高德底图不可用。');
      viewMap={...scope,image:out.image};
    }catch(e){if(job===mapSerial)mapIssue=e.message;}
    finally{if(job===mapSerial){mapBusy=false;draw();}}
  }
  function picture(){
    if(!viewMap)return `<div class="wayMissing">${icon('map',32)}<p>${h(mapIssue|| (mapBusy?'正在加载高德底图…':routeBusy?'正在规划步行路线…':phase==='locating'?'正在获取手机位置…':'暂无底图'))}</p>${mapIssue&&phase!=='paused'?btn('wayMap','重试底图','refresh','mini tint'):''}</div>`;
    const m=viewMap;
    const px=p=>W.screen(p,m).map(v=>Number(v.toFixed(2)));
    const [cx,cy]=px(coordNow());
    const goal=targetPoint?px(coord(targetPoint)):null;
    const points=track?track.path.map(px).join(' '):'';
    // Keep the map's own attribution and scale visible at the bottom.
    return `<img src="${m.image}" alt="高德地图底图">
      <svg aria-label="实心圆为本次定位，空心图钉为目的地" role="img" viewBox="0 0 ${m.width} ${m.height}">
        <defs><clipPath id="routeViewport"><rect width="${m.width}" height="${m.height-34}"/></clipPath></defs>
        <g clip-path="url(#routeViewport)">
        ${points?`<polyline points="${points}" fill="none" stroke="white" stroke-width="16" stroke-linejoin="round"/><polyline points="${points}" fill="none" stroke="#303030" stroke-width="9" stroke-linejoin="round"/>`:''}
        ${goal?`<g transform="translate(${goal[0]-22} ${goal[1]-44}) scale(1.833)"><path d="${LucideD.pin}" stroke="#161616" fill="white" stroke-width="2" stroke-linejoin="round"/></g>`:''}
        <circle cx="${cx}" cy="${cy}" r="30" fill="#151515" opacity=".16"/>
        <circle cx="${cx}" cy="${cy}" r="14" fill="#151515" stroke="white" stroke-width="5"/>
        </g>
      </svg>`;
  }
  function step(){
    if(!route||!track||!progress||near||phase!=='live')return '';
    const {index,next,remaining}=progress,turn=track.turns[index],after=track.turns[index+1];
    return `<div class="liveTurn" role="status">${icon('walk',26)}<div><small>第 ${index+1} / ${track.turns.length} 段 · 本段还约 ${distance(Math.round(next))}</small>
       <h2>${h(turn.instruction||turn.action||'按实地路标前进')}</h2>
       <p>${after?.instruction?'接着，'+h(after.instruction):'请注意目的地入口'}</p></div></div>
       <div class="wayEta"><span>剩余约 <b>${distance(Math.round(remaining))}</b></span><span>全程 ${distance(route.distance)} · 约 ${Math.ceil(route.duration/60)} 分钟</span></div>`;
  }
  function entries(){
    const choices=shortlist();
    return `<div class="card menu">${row('rideDidi','滴滴打车','car','打开滴滴出行，不传送本次位置')+row('waySearch','搜索目的地','search','选择高德地点，开始步行引导')}${choices.map((s,i)=>row('wayPick',s.name,'pin',s.city||s.address,i)).join('')}</div>`;
  }
  function content(){
    const dest=hasDestination(),running=live(),found=!!fix;
    const grant=dest?'使用精确位置，开始步行':'定位并查看地址';
    const label=phase==='arrived'?'已到附近':phase==='paused'?'已暂停':phase==='locating'?'正在定位':running?'步行中':'本次位置';
    return `<section class="wayPage">
      <div class="wayHead"><span class="overline">${icon(dest?'walk':'locate',17)} ${dest?'步行前往':'高德定位'}</span><h1>${dest?h(targetPoint.name):'我在哪里？'}</h1>
      ${dest?`<small>${h(targetPoint.address||targetPoint.city)}</small>`:''}</div>
      ${step()}
      ${warn?`<p class="wayWarning" role="status">${h(warn)}</p>`:''}
      ${phase==='arrived'&&targetPoint?.city&&!Footprints.state().on?btn('postHere','我到了，盖一枚'+h(targetPoint.city)+'邮票','pin','primary full',targetPoint.city):''}
      ${found||running?`<div class="walkingMap">${picture()}</div>`:''}
      ${found?`<div class="wayAddress"><div class="between"><b>${label}</b><small>${h(area?.source||'高德坐标转换')} · ${fix.precise?'精度约 '+Math.max(1,fix.accuracy)+' 米':'大致位置'}</small></div>
        <p>${h(area?.address||'未能解析地址，地图显示本次定位')}</p>
        <small>${walking?'起点地址 · ':''}最近定位 ${h(new Date(receipt).toLocaleTimeString('zh-CN',{hour12:false}))}${phase==='paused'?' · 不是实时位置':''}</small></div>`:''}
      ${phase==='ready'||phase==='paused'?`<div class="panel wayTerms"><b>只在这个页面使用位置</b>
        <p>${dest?'使用手机精确位置，向高德发送位置和目的地，获取步行路线。每次最多 15 分钟或 45 次更新，偏航最多自动重算两次。':'向高德发送手机本次位置，转换坐标并解析地址。可只允许大致位置。'}</p>
        <p>高德 MCP 解析地址，暂不可用时改用高德 Web 服务。消耗地图配额。不保存位置，不发给 AI。切到后台即停止。</p></div>`:''}
      ${running?`<div class="wayButtons">${track?btn('wayScope',overview?'回到位置':'看全程','target','tint')+btn('wayPlan','重算','refresh','light'):''}${btn('wayPause',dest?'暂停':'取消','stop','primary grow')}</div>`:
         btn('wayStart',Host.hasMap()?grant:'配置高德地图','locate','primary full')}
      ${dest?`<div class="card menu">${row('wayExternal','切到高德步行导航','route','把目的地交给手机高德地图')+row('rideDidi','改乘滴滴','car','打开滴滴出行，自行确认上下车点')}</div><p class="hint">仅供步行参考，不是驾车导航。请以现场标志为准，过街时不要看手机。</p>`:entries()}
      ${track?`<details class="panel waySteps"><summary>全部步行指引</summary><ol>${track.turns.map((q,i)=>`<li class="${i===progress?.index?'current':''}">${h(q.instruction||q.action||'查看地图')}</li>`).join('')}</ol></details>`:''}
      ${dest?btn('wayLeave','结束并返回','','plain full'):''}
    </section>`;
  }
  function draw(){
    const box=$('walkGuide');
    if(!box||!here())return;
    const expanded=!!box.querySelector('details')?.open;
    const focusedKey=box.contains(document.activeElement)?document.activeElement.dataset.a:null;
    const offset=window.scrollY;
    box.innerHTML=content();
    if(expanded&&box.querySelector('details'))box.querySelector('details').open=true;
    if(focusedKey)Array.from(box.querySelectorAll('button')).find(b=>b.dataset.a===focusedKey)?.focus({preventScroll:true});
    if(offset>0)window.scrollTo(0,offset);
  }
  function action(a,i){
    switch(a){
      case 'wayHere':return open();
      case 'wayTo':return open(addNext);
      case 'wayLeg':return open(routeList[1]);
      case 'wayPick':return open(shortlist()[Number(i)]);
      case 'wayDay':return open(draft()?.stops.find(s=>s.id===i));
      case 'wayStart':return start();
      case 'wayPause':return pause();
      case 'wayPlan':return plan();
      case 'wayLeave':return leave();
      case 'wayScope':if(!mapBusy){overview=!overview;return paint();}return;
      case 'wayMap':return paint();
      case 'waySearch':{
        const region=area?.city||city()||searchCity;
        leave();return searchSheet('','',region);
      }
      case 'wayExternal':return Host.navigate('',navPoint(targetPoint),'walking');
    }
  }
  return {view:()=>`<div id="walkGuide">${content()}</div>`,event,leave,dispose,action};
})();
