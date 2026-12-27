
'use strict';
// Apply saved display choices before first render. Respect motion reduction
// requested by either Android or the local accessibility switch.
const Appearance=(()=>{
  const fonts=['mix','sans','serif','brush','fang'],labels=['行笺混排','清晰黑体','雅致宋体','手写楷体','书卷仿宋'];
  const systemReduce=matchMedia('(prefers-reduced-motion: reduce)');
  let bits=Number(Host.appearance?.())||0;
  function apply(){
    const root=document.documentElement;
    root.dataset.type=fonts[bits&7]||'mix';
    root.toggleAttribute('data-still',!!(bits&8));
    root.toggleAttribute('data-solid',!!(bits&16));
  }
  apply();
  function menu(){
    show('字体与动效',`<section class="typeMenu">
      <div role="radiogroup" aria-label="标题和手记字体">
      ${fonts.map((f,n)=>`<label class="typeExample" data-type="${f}">
        <span class="expand"><small>${labels[n]}</small><b>${n===0?'<span>下一站，</span>去哪儿？':'下一站，去哪儿？'}</b></span>
        <input type="radio" name="typeStyle" value="${n}" ${n===(bits&7)?'checked':''}></label>`).join('')}</div>
      <p class="hint">混排用宋体写标题、楷体写问候、仿宋写手记。按钮、价格、时刻和表单保持黑体。少见字使用手机字体。</p>
      ${checkbox('typeStill','减少动态效果',bits&8)}
      ${checkbox('typeSolid','不透明底栏',bits&16)}
      <p class="hint">系统已减少动态效果时，行笺会跟随系统设置。</p>
      ${row('typeLegal','字体与界面许可','type')}</section>`,okBtn('typeSave','应用到本机'));
  }
  function save(){
    bits=Number(document.querySelector('input[name="typeStyle"]:checked')?.value||0)|($('typeStill').checked?8:0)|($('typeSolid').checked?16:0);
    Host.saveAppearance?.(bits);apply();close();render();toast('已更新字体与动效');
  }
  function notices(){
    show('字体与界面许可',`<div class="fontLegal"><p>以下三种字体仅在本机加载，均为重新命名的中文字形子集。未修改原有授权条件。</p>
      <p>思源宋体系列 · Noto Serif SC<br>霞鹜文楷 · LXGW WenKai<br>朱雀仿宋 · Zhuque Fangsong<br>Lucide · Liquid Glass UI · React · UI SDK · Tailwind CSS</p>
      <pre>${h(Host.fontNotices?.()||'SIL Open Font License 1.1')}</pre></div>`,okBtn('typeSettings','返回设置'));
  }
  return {menu,save,notices,label:()=>labels[bits&7]||labels[0],get matches(){return systemReduce.matches||!!(bits&8);}};
})();
// Use the WebView's native continuous corner support when available. The fallback
// joins two mirrored cubic segments per quadrant. At a straight side the first
// and second control points are collinear with that side (zero entry curvature).
const Motion=(()=>{
  const probe=document.getElementById('typeProbe');
  function textScale(){document.body.toggleAttribute('data-big',probe.offsetHeight>20);}
  if(probe){
    textScale();
    if(typeof ResizeObserver!=='undefined')new ResizeObserver(textScale).observe(probe);
  }
  const reduced=Appearance;
  const ease='cubic-bezier(.23,1,.32,1)';
  const run=(el,frames,ms)=>!reduced.matches&&el?.animate?el.animate(frames,{duration:ms,easing:ease}):null;
  const nativeCorners=CSS.supports('corner-shape','superellipse(1.65)');
  const sizing=typeof ResizeObserver!=='undefined'?new ResizeObserver(items=>{
    for(const {target:el} of items)if(el.isConnected)curve(el);
  }):null;
  function shape(w,h,r){
    r=Math.min(r,w/2,h/2);
    const value=(v)=>Math.round(v*100)/100;
    const arc=(x,y,ux,uy,vx,vy)=>{
      const point=(a,b)=>value(x+(ux*a+vx*b)*r)+' '+value(y+(uy*a+vy*b)*r);
      return 'C'+point(.65,0)+' '+point(.32,0)+' '+point(.16,.16)+' C'+point(0,.32)+' '+point(0,.65)+' '+point(0,1);
    };
    return 'M'+r+' 0H'+(w-r)+arc(w,0,-1,0,0,1)+'V'+(h-r)+arc(w,h,0,-1,-1,0)+
      'H'+r+arc(0,h,1,0,0,-1)+'V'+r+arc(0,0,0,1,1,0)+'Z';
  }
  function curve(el){
    const r=parseFloat(getComputedStyle(el).getPropertyValue('--curve'));
    if(!r||el.clientWidth<1||el.clientHeight<1)return;
    const clip='path("'+shape(el.offsetWidth,el.offsetHeight,r)+'")';
    if(el.style.clipPath!==clip)el.style.clipPath=clip;
  }
  function curves(){
    if(nativeCorners||!sizing||!CSS.supports('clip-path','path("M0 0H1V1Z")'))return;
    sizing.disconnect();
    document.querySelectorAll('.print,.planTitle,.boarding,.wkPass,.scanBanner,.ntLead,.profileSun,.walkingMap').forEach(el=>{
      sizing.observe(el);
      curve(el);
    });
  }
  function view(){
    return [document.body.dataset.page||'',document.querySelector('.market')?.dataset.step||'',
      document.querySelector('.mkKinds [aria-pressed=true]')?.dataset.i||'',
      document.querySelector('.wkCompare')?'compare':''].join('/');
  }
  function snapshot(){
    const active=document.activeElement,focus=active?.closest('button');
    return {key:view(),selection:GlassTouch.sample(),focus:focus&&focus.matches(':focus-visible')?{a:focus.dataset.a,i:focus.dataset.i}:null};
  }
  function render(before){
    curves();JourneyGlass.sync();GlassTouch.settle(before.selection);
    const after=view(),old=before.key.split('/')[0],now=document.body.dataset.page;
    const tabSwitch=old!==now&&['plan','mine','orders','explore'].includes(now)&&['plan','mine','orders','explore'].includes(old);
    const dest=document.querySelector('.navBtn.on');
    if(old&&before.key!==after){
      const panel=document.querySelector('#main > :first-child');
      if(tabSwitch||old===now){
        const pages=['plan','explore','orders','mine'];
        const offset=pages.indexOf(now)>pages.indexOf(old)?8:-8;
        run(panel,[{opacity:.46,transform:tabSwitch?'translateX('+offset+'px)':'none'},{opacity:1,transform:'none'}],tabSwitch?256:192);
      }else{
        run(panel,[{opacity:.25,transform:'translateY(12px) scale(.987)'},{opacity:1,transform:'none'}],310);
      }
      const main=$('main');main.setAttribute('tabindex','-1');
      main.setAttribute('aria-label',($('top').hidden?'':$('top').innerText.trim())||({ai:'旅行助手',explore:'地图'})[now]||'行笺');
      if($('overlay').hidden&&before.focus&&!tabSwitch)main.focus({preventScroll:true});
    }
    if(before.focus&&(tabSwitch||before.key===after)&&$('overlay').hidden){
      const {a,i}=before.focus;
      const match=Array.from(document.querySelectorAll('#shell [data-a]')).find(el=>el.dataset.a===a&&el.dataset.i===i);
      (match||dest)?.focus({preventScroll:true});
    }
  }
  function present(initial){
    JourneyGlass.sync();
    if(initial){
      run($('overlay'),[{backgroundColor:'transparent'},{backgroundColor:'rgba(16,16,16,.32)'}],230);
      run($('sheet'),[{transform:'translateY(30px)',opacity:.3},{transform:'translateY(0)',opacity:1}],360);
    }else run($('sheet').querySelector('.scroll'),[{opacity:.35,transform:'translateX(6px)'},{opacity:1,transform:'none'}],180);
  }
  function dismiss(){
    queueMicrotask(JourneyGlass.sync);
    if(reduced.matches||!document.body.animate)return;
    const cover=document.createElement('div');
    cover.className='sheetEcho';
    cover.setAttribute('aria-hidden','true');
    const sheet=document.createElement('div');
    sheet.style.height=$('sheet').offsetHeight+'px';cover.append(sheet);
    document.body.append(cover);
    const a=run(cover,[{opacity:.64},{opacity:0}],145);
    run(sheet,[{transform:'translateY(0)'},{transform:'translateY(24px)'}],145);
    if(a)a.onfinish=a.oncancel=()=>cover.remove();else cover.remove();
  }
  function key(e){
    if(e.key!=='Tab'||$('overlay').hidden)return;
    const focusables=Array.from($('sheet').querySelectorAll('button,input,textarea,select,summary,a[href],[tabindex="0"]'))
      .filter(el=>!el.disabled&&el.tabIndex>=0&&el.getClientRects().length);
    const head=focusables[0],tail=focusables[focusables.length-1];
    if(!head)return;
    if(!focusables.includes(document.activeElement)||document.activeElement===(e.shiftKey?head:tail)){
      e.preventDefault();(e.shiftKey?tail:head).focus();
    }
  }
  return {snapshot,render,present,dismiss,key};
})();

