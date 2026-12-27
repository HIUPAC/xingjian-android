'use strict';
// The stock GlassTabBar handles pointer tracking, optics, hit tests and motion
// on GPU WebViews. The CSS path uses the same official motion curves for
// reduced-transparency mode, slow/software WebViews and context loss.
const LiquidTabs=(()=>{
  const host=document.getElementById('nav');
  const items=[['plan','行程','book'],['explore','地图','map'],['ai','问 AI','assistant'],['orders','订单','orders'],['mine','我的','mine']];
  const props=items.map(([k,name,v])=>[k,name,LucideD[v],LucideName[v]]);
  let selected=0,wasKit=false,finger=null,suppress=0,motion=null,slots=[],rootX=0,rootY=0;
  let lens,buttons=[],raf=0,last=0;
  function clean(){
    if(raf)cancelAnimationFrame(raf);
    raf=last=0;motion=null;finger=null;suppress=0;
    host.classList.remove('pressed','gliding');host.style.removeProperty('--shine');host.style.translate=host.style.scale='';
  }
  function mount(){
    host.innerHTML='<i aria-hidden="true" class="glassLens"></i>'+items.map(([k,label,name])=>
      `<button type="button" class="navBtn ${k==='ai'?'navAI':''}" data-a="${k==='ai'?'ai':'tab'}" data-i="${k==='ai'?'':k}">${icon(name,24)}<span>${label}</span></button>`).join('');
    lens=host.firstElementChild;buttons=Array.from(host.querySelectorAll('button'));
  }
  function paint(ix){
    host.classList.remove('gliding');
    if(!lens||!slots[ix])return;
    const {x,w}=slots[ix];
    lens.style.width=w+'px';lens.style.left=(x-w/2)+'px';lens.style.transform='';
    host.style.translate=host.style.scale='';
    buttons.forEach(b=>{b.style.removeProperty('--lift');b.classList.remove('overInk');});
  }
  function measure(){
    if(wasKit||host.hidden||!buttons.length)return;
    const r=host.getBoundingClientRect();
    rootX=r.left+host.clientLeft;rootY=r.top+host.clientTop;
    slots=buttons.map(b=>({x:b.offsetLeft+b.offsetWidth/2,w:b.offsetWidth+2}));
    const bounds={w:host.clientWidth,h:host.clientHeight,slots};
    if(!motion)motion=JourneyGlass.createTabBarMotion(bounds,selected);
    else motion.layout(bounds);
    if(!finger){motion.rest(selected);paint(selected);}
  }
  function frame(time){
    raf=0;
    if(host.hidden||wasKit||!motion)return;
    if(Appearance.matches){paint(selected);return;}
    const f=motion.step(last?Math.max(.001,Math.min(.09,(time-last)/1000)):.016);
    const {lens:l,bar:b}=f;
    if(!f.moving){last=0;paint(selected);return;}
    last=time;
    host.classList.add('gliding');
    lens.style.width=l.w+'px';lens.style.left=(l.x-l.w/2)+'px';
    lens.style.transform='scaleY('+((1+l.grow/Math.max(44,host.clientHeight-10))*l.sy)+')';
    host.style.translate=b.x+'px '+b.y+'px';host.style.scale=b.sx+' '+b.sy;
    for(const [i,el] of buttons.entries()){
      const distance=Math.abs(slots[i].x-l.x)/slots[i].w;
      el.classList.toggle('overInk',distance*slots[i].w<l.w/2);
      el.style.setProperty('--lift',String(Math.max(0,1-distance)*f.size));
    }
    raf=requestAnimationFrame(frame);
  }
  function wake(){
    if(Appearance.matches)paint(motion?.over??selected);
    else if(!raf)raf=requestAnimationFrame(frame);
  }
  function update(name){
    if(host.hidden){clean();return;}
    const i=items.findIndex(x=>x[0]===name);
    if(i<0)return;
    const old=selected;selected=i;
    const kit=JourneyGlass.navigation(host,props,name);
    if(kit!==wasKit){clean();wasKit=kit;}
    host.classList.toggle('optical',kit);
    if(kit)return;
    if(!lens?.isConnected)mount();
    for(const [j,b] of buttons.entries()){
      b.classList.toggle('on',j===i);
      if(j===i)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
    }
    if(!motion)measure();
    else if(old!==i){
      motion.select(i);if(Appearance.matches)motion.rest(i);
      wake();
    }
  }
  function glint(e){
    if(Appearance.matches)return;
    const box=host.getBoundingClientRect();
    const x=Math.min(1,Math.max(0,(e.clientX-box.left)/Math.max(box.width,1)));
    host.style.setProperty('--shine',Math.round(x*100)+'%');
  }
  const local=e=>({x:e.clientX-rootX,y:e.clientY-rootY});
  host.addEventListener('pointerdown',e=>{
    if(!e.isTrusted||e.button||!e.isPrimary||finger||host.hidden||!e.target.closest('.navBtn'))return;
    suppress=0;glint(e);
    if(!wasKit){
      if(!motion)measure();
      const box=host.getBoundingClientRect();
      rootX=box.left+box.width/2-host.clientWidth/2;rootY=box.top+box.height/2-host.clientHeight/2;
      if(!motion?.press(local(e)))return;
      wake();
    }
    finger={id:e.pointerId,x:e.clientX,y:e.clientY,drag:false};
    host.classList.add('pressed');
  },true);
  window.addEventListener('pointermove',e=>{
    if(!finger||e.pointerId!==finger.id||!e.isTrusted)return;
    glint(e);if(wasKit)return;
    if(!finger.drag){
      const delta=Math.abs(e.clientX-finger.x);
      if(delta<5||delta<Math.abs(e.clientY-finger.y))return;
      finger.drag=true;
      try{host.setPointerCapture(e.pointerId);}catch{}
    }
    motion?.move(local(e));wake();
  });
  function release(e,cancel){
    if(!finger||e&&e.pointerId!==finger.id)return;
    const didDrag=finger.drag;
    finger=null;host.classList.remove('pressed');
    if(wasKit||!motion)return;
    if(e&&e.type!=='lostpointercapture'&&host.hasPointerCapture(e.pointerId))host.releasePointerCapture(e.pointerId);
    const target=motion.release(!cancel&&didDrag);
    if(!cancel&&didDrag&&e?.isTrusted){
      suppress=performance.now()+480;
      if(target!==selected)buttons[target].click();
    }
    if(!wasKit&&motion)wake();
  }
  window.addEventListener('pointerup',e=>release(e,false));
  window.addEventListener('pointercancel',e=>release(e,true));
  host.addEventListener('lostpointercapture',e=>{if(e.target===host)release(e,true);});
  window.addEventListener('blur',()=>release(null,true));
  host.addEventListener('click',e=>{
    if(e.isTrusted&&e.detail&&performance.now()<suppress){e.preventDefault();e.stopImmediatePropagation();}
  },true);
  host.addEventListener('keydown',e=>{
    if(!['Home','End','ArrowLeft','ArrowRight'].includes(e.key))return;
    const all=Array.from(host.querySelectorAll('.navBtn')),ix=all.indexOf(e.target.closest('button'));
    if(ix<0)return;
    e.stopPropagation();e.preventDefault();
    all[e.key==='Home'?0:e.key==='End'?all.length-1:(ix+(e.key==='ArrowLeft'?-1:1)+all.length)%all.length].focus();
  },true);
  if(typeof ResizeObserver==='function')new ResizeObserver(measure).observe(host);
  else window.addEventListener('resize',measure);
  const changed=()=>requestAnimationFrame(()=>{
    const current=host.contains(document.activeElement)?document.activeElement.dataset.i:null;
    update(items[selected][0]);JourneyGlass.sync();
    if(current!=null)host.querySelector('[data-i="'+current+'"]')?.focus({preventScroll:true});
  });
  for(const q of ['(prefers-reduced-motion: reduce)','(prefers-reduced-transparency: reduce)'])matchMedia(q).addEventListener?.('change',changed);
  window.addEventListener('glassfallback',changed);
  return {update};
})();

// The delegated controls share one press driver. A pull deforms the cap,
// not the hit target of the next control. No activation or network action
// is dispatched here. The browser retains full scroll / cancel behaviour.
const GlassTouch=(()=>{
  const {stepSpring,rubberBand,PULL,GLOW,SPRINGS}=JourneyGlass;
  const rest=()=>({x:0,v:0});
  const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
  const running=new Map();
  let held=null,raf=0,previous=0;
  function clear(state){
    const {el}=state;
    for(const key of ['--press-x','--press-y','--spot','scale','translate'])el.style.removeProperty(key);
    el.removeAttribute('data-press');
    running.delete(el);
    if(held===state)held=null;
  }
  function updateLight(state,x,y){
    const {el,b}=state;
    el.style.setProperty('--press-x',clamp(x-b.left,0,b.width)+'px');
    el.style.setProperty('--press-y',clamp(y-b.top,0,b.height)+'px');
  }
  function frame(now){
    raf=0;
    const dt=previous?Math.min(.055,Math.max(.001,(now-previous)*.001)):1/60;
    for(const state of running.values()){
      const {el,b,p,x,y,tiny,wide}=state,active=held===state;
      if(!el.isConnected||Appearance.matches||el.disabled||el.hasAttribute('data-glass-ready')){clear(state);continue;}
      const down=active||(!state.cancelled&&now-state.at<74);
      const follow=active?SPRINGS.drag:{omega:16,zeta:.64};
      stepSpring(p,down?1:0,SPRINGS.press,dt);
      stepSpring(x,active?state.dx:0,follow,dt);
      stepSpring(y,active?state.dy:0,follow,dt);
      const reach=Math.hypot(x.x,y.x);
      const stretch=Math.min(.072,reach*PULL.stretch/Math.max(44,b.width)+Math.abs(x.v)*PULL.stretchPerSpeed);
      const swell=p.x*(wide?.012:tiny?.078:.036);
      el.style.scale=(1+swell+stretch).toFixed(4)+' '+(1+swell-stretch*.55).toFixed(4);
      el.style.translate=x.x.toFixed(2)+'px '+y.x.toFixed(2)+'px';
      state.light+=(Number(down)-state.light)*(1-Math.exp(-dt*(down?GLOW.riseSpeed:GLOW.fadeSpeed*2)));
      el.style.setProperty('--spot',(state.light*(wide?.19:.37)).toFixed(3));
      if(!down&&Math.abs(p.x)<.004&&Math.abs(p.v)<.06&&reach<.035&&state.light<.01)clear(state);
    }
    previous=running.size?now:0;
    if(running.size)raf=requestAnimationFrame(frame);
  }
  function begin(el,id,x,y){
    if(!el||held||Appearance.matches||el.matches('.navBtn,[data-glass-ready],:disabled,[aria-disabled="true"]'))return;
    const b=el.getBoundingClientRect();
    if(!b.height||!b.width)return;
    const tiny=b.width<PULL.smallUntil,wide=b.width>240||b.height>100||el.matches('.row,.heroCopy,.wkBanner');
    const state=running.get(el)||{el,b,tiny,wide,p:rest(),x:rest(),y:rest(),light:0};
    held=Object.assign(state,{id,startX:x,startY:y,dx:0,dy:0,cancelled:false,at:performance.now()});
    running.set(el,state);el.dataset.press='';
    updateLight(state,x,y);
    if(!raf)raf=requestAnimationFrame(frame);
  }
  const selector='button,summary,.typeExample,label.check,[role="button"]';
  document.addEventListener('pointerdown',e=>{
    if(e.isPrimary&&e.button===0&&e.isTrusted)begin(e.target.closest(selector),e.pointerId,e.clientX,e.clientY);
  },{passive:true,capture:true});
  document.addEventListener('pointermove',e=>{
    if(!held||e.pointerId!==held.id)return;
    const {tiny,wide,b}=held;
    const reach=wide?3:tiny?PULL.smallReach:Math.min(PULL.reachMax,PULL.reach+b.width*PULL.reachPerPx);
    held.dx=rubberBand(e.clientX-held.startX,reach,PULL.resistance);
    held.dy=rubberBand(e.clientY-held.startY,reach,PULL.resistance);
    updateLight(held,e.clientX,e.clientY);
  },{passive:true,capture:true});
  const end=e=>{if(held&&e.pointerId===held.id){held.cancelled=e.type==='pointercancel';held=null;}};
  window.addEventListener('pointerup',end,true);window.addEventListener('pointercancel',end,true);
  document.addEventListener('keydown',e=>{
    if(e.repeat||!['Enter',' '].includes(e.key))return;
    const el=e.target.closest(selector);
    if(el){const r=el.getBoundingClientRect();begin(el,'key',r.x+r.width/2,r.y+r.height/2);}
  },true);
  window.addEventListener('keyup',()=>{if(held?.id==='key')held=null;},true);
  window.addEventListener('blur',()=>{for(const entry of running.values())clear(entry);});
  // Match equivalent segmented controls before and after a synchronous
  // WebView render. The new active material travels, text stays legible.
  function anchors(){
    const visible=document.getElementById('overlay')?.hidden?'#main':'#sheet';
    return [...document.querySelectorAll(visible+' :is(.mkKinds,.segments,.days,.chipBar,.switchBar,.mkFacets)')]
      .map(v=>v.querySelector('[aria-pressed=true],button.on,[aria-selected=true]')).filter(Boolean);
  }
  function sample(){
    if(Appearance.matches)return [];
    return anchors().map(b=>[b.dataset.a||'',b.dataset.i||'',b.getBoundingClientRect()]);
  }
  function settle(before){
    if(!before?.length||Appearance.matches)return;
    anchors().forEach((b,i)=>{
      if(b.closest('[data-part]')||!before[i]||before[i][0]!==b.dataset.a||before[i][1]===b.dataset.i||!b.animate)return;
      const from=before[i][2],to=b.getBoundingClientRect();
      const x=from.left-to.left+(from.width-to.width)/2;
      if(!from.width||!to.width||Math.abs(x)<3||Math.abs(from.top-to.top)>6||Math.abs(x)>innerWidth)return;
      try{
        b.animate([{transform:'translateX('+x+'px) scaleX('+clamp(from.width/to.width,.6,1.4)+')',opacity:.46},
          {transform:'translateX('+(-x*.025)+'px) scale(1.04,1)',opacity:1,offset:.71},
          {transform:'none'}],{duration:330,pseudoElement:'::before',easing:'cubic-bezier(.23,1,.32,1)'});
      }catch{}
    });
  }
  return {sample,settle};
})();
