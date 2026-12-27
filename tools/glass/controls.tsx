// React 19 islands for the controls with local, well-defined DOM contracts.
// No innerHTML crosses the boundary; original buttons remain the non-GPU UI.
import {createRoot,type Root} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {GlassButton} from './vendor/glass-button'
import {GlassTabs} from './vendor/glass-tabs'
import {GlassInput} from './vendor/glass-input'
import {GlassActionButton} from './vendor/glass-action-button'

type Part = {host:HTMLElement, root:Root, original:HTMLElement}
type Copy = (id:string)=>unknown
const parts=new Map<string,Part>()
const restore=(p:Part)=>{
  if(p.host.isConnected){
    if(p.original instanceof HTMLInputElement)p.original.value=p.host.querySelector('input')?.value??p.original.value
    p.host.replaceWith(p.original)
  }
  p.root.unmount()
}
function icon(button:HTMLElement){
  const d=button.querySelector('svg.ico path')?.getAttribute('d')
  if(d)return <svg className="ico" aria-hidden viewBox="0 0 24 24" width="19" height="19" fill="none"
    stroke="currentColor" data-lucide={button.querySelector('svg.ico')?.getAttribute('data-lucide')||undefined} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={d}/></svg>
}
function body(el:HTMLElement){
  const action=el.dataset.a!,name=el.textContent!.trim()
  const filled=el.matches('.primary,.heroButton')
  const secondary=el.matches('.tint')
  const stamp=el.matches('.heroButton,.modeButton,.full,.scanBanner .inkPress')
  const onPicture=el.matches('.photoControl')||!!el.closest('.scanBanner')
  const material=filled?'ink':secondary?'fog':onPicture?'clear':'mist'
  const props={'data-a':action,'data-i':el.dataset.i||'','data-material':material,
    'aria-label':el.getAttribute('aria-label')||undefined,title:el.title||undefined,
    disabled:el.hasAttribute('disabled'),className:'folioPress '+el.className}
  return <GlassButton {...props} icon={icon(el)} iconPosition="start" size={stamp?'lg':'md'} tempo="quick"
    material={onPicture&&!filled?'clear':'tinted'} surface={material==='clear'?'hybrid':'liquid'}>
    {name||null}
  </GlassButton>
}
function merge(el:HTMLElement,copy:Copy){
  const id=el.dataset.i!
  let pressed=false
  return <GlassActionButton size="md" data-material="fog" material="tinted" surface="liquid"
    className="folioMerge tint mini" data-a="mkCopy" data-i={id} data-merge="" icon={icon(el)}
    onClickCapture={e=>{pressed=e.nativeEvent.isTrusted;queueMicrotask(()=>{pressed=false})}}
    onAction={()=>{
      if(!pressed)throw Error('仅允许手动复制')
      pressed=false
      return copy(id)
    }}
    pendingLabel="正在复制" successLabel="已复制" errorLabel="重试复制" resetAfter={1400}>
    复制条件
  </GlassActionButton>
}
function segment(el:HTMLElement,items:HTMLElement[]){
  const options=items.map(t=>({value:t.dataset.i!,label:t.textContent!.trim(),icon:icon(t)}))
  const value=items.find(t=>t.getAttribute('aria-pressed')==='true')?.dataset.i||null
  // The actual, trusted click changes the controlled value in the application.
  return <GlassTabs options={options} aria-label={el.dataset.segment!} value={value}
    onValueChange={()=>{}} size="lg" highlightClassName="travelingPill" surface="liquid"
    className={'folioTabs '+el.className}/>
}
function input(el:HTMLInputElement){
  return <GlassInput id={el.id} type="text" size="lg" material="tinted" surface="liquid"
    className="folioInput w-full" inputClassName="folioNative" defaultValue={el.value} maxLength={el.maxLength>0?el.maxLength:undefined}
    placeholder={el.placeholder} clearLabel="清空输入" autoComplete="off"/>
}
const selector='.mkForm input:is(#mkKey,#mkSpot,#mkNumber,#mkRoomTerm,#mkOtherKey,#mkAges),[data-segment], button[data-a]:is(#top .sq,.topCreate,.heroButton,.linkState,.photoControl,'+
  '.mkForm .tint,.marketSubmit .full,.mixOffer .full,.mkAi .full,.mkActions [data-a="mkCopy"],.landing .inkPress,.dayModes .modeButton,.scanBanner .inkPress)'
export function controls(scope:HTMLElement|null,active:boolean,failed:()=>void,copy:Copy){
  const next=active&&scope?Array.from(scope.querySelectorAll<HTMLElement>(selector))
    .filter(e=>!e.closest('[data-part]')&&(!e.id||e instanceof HTMLInputElement)&&!e.matches('[data-no-glass]')):[]
  const focus=document.activeElement
  let fallbackFocus:HTMLElement|null=null
  // Retain the last segmented track across a form render. Its lens has to
  // travel from the old choice, never to fly in from the edge of the screen.
  for(const original of next){
    const field=original instanceof HTMLInputElement
    const tabs=original.dataset.segment
    const items=tabs?Array.from(original.querySelectorAll<HTMLElement>('button')):[]
    if(tabs&&(!items.length||items.some(el=>el.dataset.i===undefined)))continue
    const key=(scope!.id||'main')+'/'+(field?'field/'+original.id:tabs?'tabs/'+tabs:original.dataset.a+'/'+original.dataset.i)
    let part=parts.get(key)
    if(part?.host.isConnected)continue
    if(field&&part){restore(part);parts.delete(key);part=undefined}
    const host=part?.host||document.createElement('span')
    host.dataset.part=field?'input':tabs?'travel':'press'
    original.replaceWith(host)
    if(!part){
      part={host,original,root:createRoot(host,{onUncaughtError:failed})}
      parts.set(key,part)
    }
    part.original=original
    const contents=field?input(original):tabs?segment(original,items):
      original.dataset.a==='mkCopy'?merge(original,copy):body(original)
    flushSync(()=>part!.root.render(contents))
    if(tabs){
      const rendered=host.querySelectorAll<HTMLElement>('button')
      if(rendered.length!==items.length){restore(part);parts.delete(key);continue}
      rendered.forEach((el,i)=>{
        const t=items[i]
        el.dataset.a=t.dataset.a
        el.dataset.i=t.dataset.i
        el.setAttribute('aria-pressed',t.getAttribute('aria-pressed')||'false')
      })
    }
    if(focus&&original.contains(focus))fallbackFocus=host.querySelector('button')
  }
  for(const [key,p]of parts)if(!active||!p.host.isConnected){
    restore(p)
    parts.delete(key)
  }
  if(fallbackFocus)fallbackFocus.focus({preventScroll:true})
}
