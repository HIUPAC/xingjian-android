'use strict';
let importCity='',importDate='',importDay=0,reading=false;
function paste(fresh=false){
  if(fresh){importCity=city();importDate=J.dateAt();importDay=db.day;}
  show('智能解析',`<div class="duo">${btn('photo',reading?'本机识别中…':'识别截图','photo','tint grow')+btn('readLink','解析链接','link','tint grow')}</div>
    <p class="hint">截图中的文字在本机识别。粘贴分享内容后点「解析链接」，手机将访问其中的公开网页。</p>
    <textarea id="guide" rows="6" maxlength="20000" placeholder="粘贴攻略、分享链接或地点清单，可在这里修改识别结果">${h(storedText)}</textarea>
    <div class="between">${btn('lineImport','一行一个地点','list','plain mini')}${btn('article','导入网页文件','folder','plain mini')}${btn('clearText','清空文字','','plain mini')}</div>
    ${btn('wkUseGuide','整理为周末灵感','date','plain mini')}
    <div class="pair">${input('importCity','目的地城市',importCity,32)}${trip()?select('importDay','从哪天开始',trip().days.map((d,i)=>[i,date(i)]),importDay):field('importDate','出发日期',importDate||J.dateAt(),'date')}</div>
    <p class="hint" id="importHint">${trip()?'加入「'+h(trip().name)+'」':'确认后新建计划'}。本地匹配地名，地址和分店可再用高德核对。</p>`,
    `<div class="extractActions"><small>点「MiMo 提取」会把文字和城市发给小米，可能计费。</small>
      <div class="duo">${btn('aiImport','MiMo 提取','spark','tint')+okBtn('extract','本地识别')}</div></div>`);
}
function remember(){
  if(!$('guide'))return;
  storedText=$('guide').value;
  importCity=Regions.cityValue('importCity');
  importDay=$('importDay')?num('importDay'):0;
  if($('importDate'))importDate=val('importDate');
}
function suggestCity(){
  if(importCity||!$('guide'))return;
  const key=Array.from(new Set(all.map(s=>s.city))).map(c=>[c,storedText.indexOf(c)]).filter(p=>p[1]>=0).sort((a,b)=>a[1]-b[1])[0]?.[0];
  if(key)$('importCity').value=importCity=key;
}
async function readLink(){
  remember();
  const url=storedText.match(/https?:\/\/[^\s<>"'，。、！；（）【】]+/i)?.[0].replace(/[),.;!?]+$/,'');
  requireThat(url,'请先粘贴含网址的分享内容。');
  const node=$('importHint'),text=storedText;
  node.textContent='正在读取 '+new URL(url).hostname+' …';
  try{
    const r=await request({op:'guide',url});
    if(!node.isConnected||text!==storedText)return;
    $('guide').value=storedText=r.text;
    node.textContent='已提取 '+r.text.length+' 字，请核对后识别地点。';
    suggestCity();toast('已读取网页正文');
  }catch(e){if(node.isConnected)node.textContent=e.message+' 也可导入已保存的 HTML 文件。';}
}
function unknown(name,source='manual',placeCity=city()){
  return {id:'u_'+J.uid(),city:placeCity,source,name,address:'',open:'00:00',close:'23:59',fixed:null,stay:60,priority:3};
}
function collect(text,c=importCity){
  return [...Planner.extract(text,c),...Atlas.extract(text,c)].map(a=>({...a,options:a.ids.map(id=>base.get(id))}));
}
function namesToRows(names,source){
  return names.filter(a=>a.raw.trim()&&a.raw.trim().length<=64).map(a=>{
    const name=a.raw.trim(),hit=collect(name).find(x=>x.raw===name);
    return {raw:name,intent:a.intent,offset:a.offset||0,options:hit?.options||[unknown(name,source,importCity)]};
  });
}
function localRows(text){
  const rows=[];
  let offset=0,firstDate;
  for(const line of text.replace(/[\u200b\u200c]/g,'').split(/\r?\n/)){
    const m=line.match(/^\s*(?:day\s*|d\s*|第\s*)(\d{1,2})(?:天|日|\b|\s)/i);
    const d=line.match(/^\s*(\d{1,2})[.月/-](\d{1,2})(?:日|\s|周)/);
    if(m)offset=Math.max(0,+m[1]-1);
    else if(d){
      const day=Date.UTC(2000,+d[1]-1,+d[2]);
      if(firstDate===undefined)firstDate=day;
      const diff=(day-firstDate)/86400000;if(diff>=0&&diff<60)offset=diff;
    }
    const clean=line.replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g,'$1');
    // OCR can mistake the arrow glyph for 一. Split only itinerary-like lists.
    const routeLike=/[→➜➝➡]|[-一—]>/.test(clean)||clean.split('一',3).length===3&&clean.length<=150;
    const parts=routeLike?clean.split(/(?:→|➜|➝|->|➡|一>|—>|一(?=[^一]{2}))/):[clean];
    for(const part of parts){
      const hits=collect(part);
      for(const row of hits)rows.push({...row,offset});
      if(!hits.length&&routeLike){
        const name=part.replace(/^[\s\d:：.、]+/,'').trim();
        if(name.length<2||name.length>24)continue;
        const possible=all.filter(p=>importCity.replace(/市$/,'')===p.city&&p.name.length>=3&&p.name.length===name.length&&
          [...p.name].filter((c,j)=>c!==name[j]).length===1);
        if(possible.length===1){
          rows.push({raw:name+' · 可能是「'+possible[0].name+'」',options:possible,offset,intent:'check'});
        }else{
          const station=/[\u4e00-\u9fa5A-Za-z]{2,}(?:站|机场|码头|车站|客运中心)$/.test(name);
          rows.push(...namesToRows([{raw:name,offset,intent:station?'include':'check'}],'manual'));
        }
      }
    }
  }
  return rows;
}
function review(rows){
  const seen=new Map();
  for(const r of rows){
    const key=(r.offset||0)+' '+r.options.map(x=>x.name).join('/');
    if(!seen.has(key)||r.intent==='exclude')seen.set(key,r);
  }
  importRows=Array.from(seen.values()).slice(0,120);
  if(!importRows.length){toast('没有识别出地点，请核对城市，或改用按行添加、MiMo 提取。');return;}
  show('确认地点',`<p class="hint">${seen.size>120?'仅显示前 120 组。':''}勾选要保留的地点。超出行程的日期会自动补齐，单日第 9 站起存入待选清单。每站计划停留 60 分钟，可编辑。</p>`+
    importRows.map((r,i)=>`<div class="review"><div class="between"><b>${h(r.raw)}</b><em>${r.intent==='exclude'?'原文排除':r.options.length>1?'选择分店':r.intent==='check'?'第 '+(importDay+(r.offset||0)+1)+' 天 · 请核对':'第 '+(importDay+(r.offset||0)+1)+' 天'}</em></div>
      ${r.options.map((s,j)=>`<label class="check"><input type="${r.options.length>1?'radio':'checkbox'}" name="source${i}" id="pick${i}_${j}" ${r.intent==='include'&&r.options.length===1?'checked':''}><span>${h(s.name)}</span></label>`).join('')}${r.options.length>1?btn('clearGroup','不选此组','','plain mini',i):''}</div>`).join(''),
    btn('paste','返回修改')+okBtn('merge','确认加入'));
}
function mergePlaces(){
  const list=importRows.flatMap((r,i)=>r.options.filter((s,j)=>$('pick'+i+'_'+j).checked).map(s=>({s,n:importDay+(r.offset||0)})));
  requireThat(list.length,'请先选择要保留的地点。');
  const count=Math.max(...list.map(e=>e.n))+1;
  requireThat(count<=60,'最多支持 60 天，请核对源文字中的日期。');
  act(()=>{
    if(!trip()){
      const t=J.trip(importCity+'之旅',importCity,importDate,count);
      db.trips.unshift(t);db.active=t.uid;
    }
    while(trip().days.length<count)trip().days.push(J.day());
    for(const {s,n} of list){
      const d=trip().days[n];
      if(d.draft.stops.some(p=>p.name===s.name||p.id===s.id))continue;
      append(d.draft,s);d.dirty=true;
    }
    db.day=list[0].n;tab='detail';
  },'已整理到行程，点「高德路线规划」核对位置',true,true);
  storedText='';importRows=[];
}
function importAction(a,i){
  switch(a){
    case 'paste':return paste(!importRows.length);
    case 'article':remember();return Host.guideFile();
    case 'readLink':return readLink();
    case 'clearText':storedText='';$('guide').value='';return;
    case 'photo':translatePhoto=false;remember();if(!reading)Host.photo();return;
    case 'extract':case 'lineImport':case 'aiImport':
      remember();suggestCity();
      requireThat(storedText.trim(),'请先放入要识别的内容。');
      requireThat(importCity,'请输入目的地城市。');
      requireThat(trip()||importDate&&importDate>='1900-01-01'&&importDate<='9998-12-31','请填写出发日期。');
      if(a==='aiImport')return askAi('extract');
      if(a==='extract')return review(localRows(storedText));
      return review(namesToRows(storedText.split(/\r?\n/).map(raw=>({raw,intent:'include'})),'manual'));
    case 'clearGroup':return document.querySelectorAll('input[name="source'+i+'"]').forEach(el=>el.checked=false);
    case 'merge':return mergePlaces();
    default:return chatAction(a,i);
  }
}
