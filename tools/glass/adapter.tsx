// An island in the existing WebView, not a server-rendered site.
// Never transport data, interpret page HTML, or create synthetic service clicks.
import { createRoot, type Root } from 'react-dom/client'
import { createPortal, flushSync } from 'react-dom'
import { controls } from './controls'
import { GlassTabBar } from './vendor/glass-tab-bar'
import { GlassLayer } from './vendor/glass-layer'
import { getGlassEngine, setGlassTempo } from './vendor/engine'
export { createTabBarMotion } from './vendor/glass-tab-bar-motion'
export { stepSpring, rubberBand, SPRINGS, PULL, GLOW } from './vendor/engine'

type Tab = [string, string, string, string]
const html=document.documentElement
const motion=matchMedia('(prefers-reduced-motion: reduce)')
const transparency=matchMedia('(prefers-reduced-transparency: reduce)')
let failed=false,navRoot:Root|null=null,glassRoot:Root|null=null,serial=0
let observed=new Set<HTMLButtonElement>()
const visible=new Set<HTMLButtonElement>()
const keys=new WeakMap<HTMLButtonElement,number>()
const supported=()=>!failed&&!motion.matches&&!transparency.matches&&
  !html.hasAttribute('data-solid')&&!html.hasAttribute('data-still')&&
  typeof ResizeObserver!=='undefined'&&typeof IntersectionObserver!=='undefined'&&
  typeof CanvasRenderingContext2D.prototype.roundRect==='function'&&CSS.supports('scale','1')
function handleLoss(){
  if(failed)return
  failed=true
  html.dataset.glass='css'
  window.dispatchEvent(new Event('glassfallback'))
}
function graphics(){
  if(!supported())return false
  try{return !!getGlassEngine()}catch{return false}
}
setGlassTempo('quick')
let previous=''
let copySelection:(id:string)=>unknown=()=>{throw Error('内容不可用')}
export function onCopy(copy:typeof copySelection){ copySelection=copy }
let navItems:{value:string,label:string,icon:JSX.Element}[]
export function navigation(host:HTMLElement,tabs:Tab[],selected:string){
  if(!graphics()){
    navRoot?.unmount()
    previous=''
    navRoot=null
    html.dataset.glass='css'
    return false
  }
  if(!navRoot){
    navItems=tabs.map(([value,label,d,name])=>({value,label,icon:d?
      <svg data-lucide={name} aria-hidden className="ico" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={d}/></svg>:
      <img className="face" alt="" src="sun.svg" draggable={false}/>}))
    host.replaceChildren()
    navRoot=createRoot(host,{onUncaughtError:handleLoss})
    html.dataset.glass='kit'
  }
  if(previous===selected)return true
  previous=selected
  // Keep a stable, controlled bar across screen changes. Only a button click
  // reaches the app's delegated action handler, never a hover or a preview.
  flushSync(()=>navRoot?.render(<GlassTabBar items={navItems} value={selected}
    surface="liquid" lens="liquid" tint={0.51} blur={14}
    optics={{tintColor:'#ffffff',bendMode:'bezel',refraction:1.75,bendDepth:.39,zoom:1.015,dispersion:.08,
      frostMix:.96,frostEdge:.55,rim:1.16,rimWidth:1.06,bevel:1.08,rimShine:.88,saturation:1.18,
      inner:.53,reflection:1.22,shadow:1.06,shadowOffset:.97,shadowSoftness:1.2,
      borderColor:'#fff',borderAlpha:.65,borderWidth:.92,outlineColor:'#000',outlineAlpha:.12,outlineWidth:.62}}
    className="appTabBar" style={{width:'100%'}} aria-label="主导航" />))
  const bar=host.querySelector<HTMLElement>('[role="tablist"]')
  if(!bar){handleLoss();return false}
  bar.querySelector('[data-glass-highlight]')?.classList.add('glassLens')
  bar.querySelectorAll<HTMLElement>('[role="tab"]').forEach((b,i)=>{
    const [key]=tabs[i]
    b.classList.add('navBtn')
    b.classList.toggle('on',key===selected)
    b.classList.toggle('navAI',key==='ai')
    b.dataset.a=key==='ai'?'ai':'tab'
    b.dataset.i=key==='ai'?'':key
    if(key===selected)b.setAttribute('aria-current','page')
    else b.removeAttribute('aria-current')
  })
  return true
}

// GlassButton's drawing layer can also live on native buttons. Keep those
// nodes intact: their original labels, focus, form behaviour and the site's
// user-activation checks must survive rendering and scrolling.
const selector=[
  '#top button','#sheet .foot button','.sheetHead button','.heroButton',
  '#areaPicker button.primary','#areaPicker button.tint','.market button.mkGo',
  'button.light','button.tint','button.primary','button.linkState','button.sq',
  '.mkFacets button','button.aiChip','button.todayBar','button.topCreate','button.mini:not(.plain)'
].join(',')
let raf=0
const update=()=>{
  if(!raf)raf=requestAnimationFrame(draw)
}
const io=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
  for(const entry of entries){
    const el=entry.target as HTMLButtonElement
    if(!observed.has(el))continue
    if(entry.isIntersecting)visible.add(el)
    else visible.delete(el)
  }
  update()
},{rootMargin:'32px'})
function draw(){
  raf=0
  const shown=graphics()?Array.from(visible).filter(el=>el.isConnected&&!el.closest('[inert]')&&el.offsetWidth>0):[]
  if(!glassRoot&&!shown.length)return
  if(!glassRoot)glassRoot=createRoot(document.createDocumentFragment(),{onUncaughtError:handleLoss})
  const portals=shown.slice(0,18).map(el=>{
    if(!keys.has(el))keys.set(el,++serial)
    const featured=el.matches('.primary,.heroButton,.mkGo:not(.light):not(.tint),.mkFacets button[aria-pressed=true]')
    const secondary=el.matches('.tint')&&!featured
    const clear=el.matches('.photoControl')||!!el.closest('.heroSky,.scanBanner,.wkBanner,.planTitle')
    el.dataset.glassHost=''
    el.dataset.material=featured?'ink':secondary?'fog':clear?'clear':'mist'
    return createPortal(<GlassLayer material={clear&&!featured?'clear':'tinted'} surface={clear&&!featured?'hybrid':'liquid'}
      pull swell disabled={el.disabled} />,el,String(keys.get(el)))
  })
  glassRoot.render(portals)
}
export function sync(){
  if(!io)return
  const scope=document.getElementById('areaPicker')||(!document.getElementById('overlay')?.hidden?document.getElementById('sheet'):document.getElementById('shell'))
  try{controls(scope,graphics(),handleLoss,copySelection)}catch{handleLoss()}
  const next=new Set<HTMLButtonElement>()
  if(supported()&&scope)scope.querySelectorAll<HTMLButtonElement>(selector).forEach(el=>{
    if(el.matches('.plain,.navBtn,.row,.shortcut,.print,.mkConditions')||el.closest('[data-no-glass],[data-part]'))return
    next.add(el)
    if(!observed.has(el))io.observe(el)
  })
  for(const el of observed)if(!next.has(el)){
    visible.delete(el);io.unobserve(el)
  }
  observed=next
  if(glassRoot)update()
}
