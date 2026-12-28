'use strict';
// These are picker keys, not trusted geocodes. Coordinates and adcodes come only from AMap.
const Regions=(()=>{
  let index,byCode;
  const areas=()=>typeof AreaNames==='undefined'?require('./areas.js'):AreaNames;
  const simple=name=>name.replace(/(?:特别行政区|壮族自治区|回族自治区|维吾尔自治区|自治区|自治州|地区|自治县|省|市|县|区)$/u,'')||name;
  const tidy=value=>String(value||'').replace(/^[\s]*中国/u,'').replace(/[\s/\\·，,、>—-]+/gu,'');
  const keyWords=new Set(['省直辖县','自治区直辖县级行政区划']);
  function prepare(){
    if(index)return;
    index=[];byCode=new Map();
    const names=areas();
    for(const [id,name] of Object.entries(names)){
      if(id==='500200')continue;
      const k=id.endsWith('0000')?0:id.endsWith('00')?1:2;
      const province=names[id.slice(0,2)+'0000'],pid=id.slice(0,2)+'0000';
      const cid=id.startsWith('5002')?'500100':id.slice(0,4)+'00';
      const logical=k===0?'':names[cid];
      const district=k===2?name:'';
      const city=keyWords.has(logical)?district:logical;
      const parts=[...new Set([province,city,district].filter(Boolean))];
      const title=parts.join(' · '),short=parts.map(simple),full=parts.join('');
      const variants=new Set([full,short.join(''),parts.slice(-2).join(''),short.slice(-2).join(''),name,simple(name)]);
      if(k===2)variants.add(province+district);
      if(parts.length>1)for(let mask=0;mask<(1<<parts.length);mask++){
        const words=parts.map((w,i)=>mask&(1<<i)?short[i]:w);
        variants.add(words.join(''));variants.add(words.slice(-2).join(''));
      }
      const row={id,name,k,pid,cid,province,city,district,title,full,variants:[...variants].filter(Boolean)};
      byCode.set(id,row);
      if(!keyWords.has(name))index.push(row);
    }
  }
  // Exact-only lookup for the entire stamp collection. Avoid a fuzzy, full scan
  // for every custom label; ambiguous place names require a manual pin.
  let places;
  function townName(value){
    if(!places){
      prepare();places=new Map();
      for(const r of index)for(const label of r.variants){
        if(!label)continue;
        const city=r.city||r.name;
        if(!places.has(label))places.set(label,city);
        else if(places.get(label)!==city)places.set(label,'');
      }
    }
    return places.get(tidy(value))||'';
  }
  function match(value,limit=5){
    prepare();const key=tidy(value).slice(0,160);
    if(!key)return [];
    if(/^\d{6}$/.test(key))return byCode.has(key)&&!keyWords.has(byCode.get(key).name)?[{...byCode.get(key),score:600,rest:''}]:[];
    const ranked=[],seen=new Set();
    for(const r of index){
      let best=0,used='';
      for(const w of r.variants){
        let score=0;
        if(key===w)score=500+w.length;
        else if(key.length>=2&&w.length>=2&&key.startsWith(w))score=290+w.length*5;
        else if(w.startsWith(key))score=200+Math.min(20,50-w.length);
        else if(key.length>=2&&w.includes(key))score=90;
        if(score>best){best=score;used=w;}
      }
      if(!best || seen.has(r.title))continue;
      seen.add(r.title);
      const rest=key.startsWith(used)?key.slice(used.length):'';
      ranked.push({...r,rest,score:best});
    }
    // Match administrative names on a compact key. Retain punctuation
    // inside the user's building/unit number (e.g. 2-1 must not become 21).
    const result=ranked.sort((a,b)=>b.score-a.score||b.k-a.k).slice(0,limit);
    if(result.some(r=>r.rest)){
      const raw=String(value).replace(/^\s*中国/u,'');
      const offsets=[];
      for(let n=0;n<raw.length;n++)if(!/[\s/\\·，,、>—-]/u.test(raw[n]))offsets.push(n);
      for(const r of result)if(r.rest)r.suffix=raw.slice(offsets[key.length-r.rest.length]).trim();
    }
    return result;
  }
  const fullAddress=id=>['address','lookupStreet','ldFrom','ldTo'].includes(id)||/^oc\d+_(?:from|to)$/.test(id);
  const cityOnly=id=>!fullAddress(id)&&!['region','newRegion'].includes(id);
  const supported=new Set(['city','postCity','originCity','address','importCity','wkCity','wkOrigin','region','newRegion',
    'mkFrom','mkTo','mkOther','ldFrom','ldTo','fareFrom','fareTo','entryFrom','entryTo','bookingTown','lookupStreet']);
  const enabled=id=>supported.has(id)||/^oc\d+_(?:from|to|city)$/.test(id);
  const picked=new WeakMap();let picker,control,remote=[],local=[],nonce=0,positionId=0,positionTimer;
  function wrap(id,html){
    if(!enabled(id))return html;
    return `<div class="placeField"><div class="placeRow">${html}<button type="button" class="placeSelect" aria-label="按省市区县选择" title="选择省市区县" data-a="locChoose" data-i="${h(id)}">${icon('pin',18)}</button></div><div class="placePath" role="status"></div><div class="placeHits" hidden></div></div>`;
  }
  function clear(node){
    const box=node?.closest('.placeField');if(!box)return;
    box.querySelector('.placeHits').hidden=true;
    box.querySelector('.placeHits').replaceChildren();
    box.querySelector('.placePath').textContent='';
    picked.delete(node);
  }
  function mark(node,r){
    if(!r?.title||!node?.closest('.placeField'))return;
    picked.set(node,{...r,value:node.value});
    node.closest('.placeField').querySelector('.placePath').textContent=r.title+(r.level?' · 高德精度：'+r.level:'');
  }
  function selected(id){
    const node=$(id),r=picked.get(node);return r&&node.value===r.value?r:null;
  }
  // Only a unique, complete match can change a city automatically. In
  // particular, a station suffix or an ambiguous county must not disappear.
  function exact(rows,allowTail=true){
    const [top,next]=rows;
    if(!top||top.score<300||next?.score===top.score)return null;
    return top.rest&&(!allowTail||top.k!==2)?null:top;
  }
  function cityValue(id){
    const value=val(id);
    if(!enabled(id)||!cityOnly(id)||!value)return value;
    const previous=selected(id);
    if(previous)return previous.normalized||value;
    const candidates=match(value,2),head=candidates[0];
    // "江苏省南京市中山路…" may omit a district. Only strip the
    // remainder after a unique, explicit city prefix; never guess a station.
    const cityStreet=head?.score>=300&&head.score!==candidates[1]?.score&&head.rest&&
      (head.k===1||head.province?.endsWith('市'))&&tidy(value).slice(0,-head.rest.length).endsWith('市')&&
      /[路街巷道弄号村镇]/.test(head.rest);
    const row=exact(candidates)||(cityStreet?head:null);
    if(!row)return value;
    if(row.k===0&&!row.province.endsWith('市'))return value;
    if(row.k===2&&row.rest&&tidy(value).length-row.rest.length<=2)return value;
    const name=(row.city||row.district||row.province).replace(/市$/u,'');
    if(!name)return value;
    if(name!==value||row.k===2)mark($(id),{...row,normalized:name});
    return name;
  }
  // Price providers are city-level, not address-search services. If local
  // matching did not resolve a street, ask the user instead of sending it.
  function checkTown(value){
    if(!value)return;
    const rows=match(value,16),top=rows[0];
    if(rows.some(r=>r.k<=1&&r.score>=500))return;
    const shared=top?.score>=500&&top.score===rows[1]?.score;
    if(shared)throw Error('有多处名为「'+value+'」的地区，请点定位图标选择省市区县。');
    if(/(?:路|街|巷|弄|村|大道|小区|大厦|单元|栋|幢|门牌|[0-9]{3,}|[@:：\\/])/.test(value))
      throw Error('未能确定地址所属城市，请用定位图标选择地区，不要填写街道或门牌。');
  }
  function apply(node,r){
    if(!node?.isConnected)return;
    const id=node.id;
    let value;
    if(fullAddress(id))value=r.address||r.full+(r.suffix||r.rest||'');
    else if(!cityOnly(id))value=r.district||r.city||r.province;
    else value=(r.city||r.district||r.province).replace(/市$/u,'');
    if(!value||value.length>node.maxLength&&node.maxLength!==-1)return toast('这条地址太长，请精简后再使用。');
    if(id==='address'&&!r.address&&!r.rest&&node.value.trim()&&!match(node.value)[0]?.score&&!/^\d{6}$/.test(node.value)){
      const tail=node.value.trim();if((value+tail).length<=160)value+=tail;
    }
    node.value=value;
    node.dispatchEvent(new Event('input',{bubbles:true}));
    clear(node);mark(node,r);
    if(r.district&&id==='mkTo'&&$('mkKey')&&!val('mkKey')){
      $('mkKey').value=r.district;
      $('mkKey').dispatchEvent(new Event('input',{bubbles:true}));
    }
    node.dispatchEvent(new Event('change',{bubbles:true}));
    dismiss();
  }
  const hit=(r,action,i)=>btn(action,`<span class="expand"><b>${h(r.address||r.title)}</b>${r.address?`<small>${h(r.title)} · ${h(r.level||'精度未知')}</small>`:''}</span>${icon('arrow',15)}`,'pin','plain areaHit',i);
  function suggestions(node){
    const box=node.closest('.placeField');if(!box)return;
    clear(node);
    if(!node.value.trim())return;
    const list=match(node.value,5);
    const hits=box.querySelector('.placeHits');
    hits.hidden=false;
    hits.innerHTML=list.map(r=>hit(r,'locTake',r.id)).join('')+
      `<button class="plain areaMore" data-a="locChoose" data-i="${h(node.id)}" type="button">${icon('map',15)} ${list.length?'选择其他区县':'选择省市区县或核对详细地址'}</button>`;
  }
  function live(el){
    if(!el||!enabled(el.id)||!el.closest('.placeField'))return false;
    return true;
  }
  function bind(){
    document.addEventListener('input',e=>{if(e.isComposing)return;
      if(live(e.target))suggestions(e.target);
      if(e.target.id==='areaText')showMatches();
    });
    document.addEventListener('keydown',e=>{
      if(e.isComposing||e.key!=='Enter')return;
      if(e.target.id==='areaText'){
        e.preventDefault();
        const top=exact(local);
        if(top)apply(control,top);
        return;
      }
      if(!live(e.target))return;
      const top=exact(match(e.target.value,2));
      if(top){e.preventDefault();apply(e.target,top);e.target.blur();}
    });
    document.addEventListener('compositionend',e=>{if(live(e.target))suggestions(e.target);if(e.target.id==='areaText')showMatches();});
    // Android emits focusin between touch-up and the synthesized click.
    // Collapsing suggestions there moves the button out from under the tap.
    const collapseOthers=e=>document.querySelectorAll('.placeField .placeHits:not([hidden])').forEach(x=>{
      if(!x.parentNode.contains(e.target))x.hidden=true;
    });
    document.addEventListener('click',collapseOthers,true);
    document.addEventListener('input',collapseOthers);
    document.addEventListener('keyup',e=>{if(e.key==='Tab')collapseOthers(e);});
    document.addEventListener('change',e=>{
      if(!e.target.closest('#areaPicker'))return;
      if(/^area[PCD]$/.test(e.target.id)){
        stopHere();nonce++;remote=[];$('areaNet').textContent='';$('areaCheck').disabled=false;
      }
      if(e.target.id==='areaP'||e.target.id==='areaC')cascade(e.target.id==='areaP'?'':val('areaC'),'');
      else if(e.target.id==='areaD')describe();
    });
  }
  function describe(){
    const r=byCode.get(val('areaD')||val('areaC')||val('areaP'));
    $('areaCurrent').textContent=r?.title||'选择地区';
    $('useArea').disabled=!r||keyWords.has(r.name);
  }
  function cascade(cityCode='',districtCode=''){
    const p=val('areaP'),cities=[...byCode.values()].filter(r=>r.k===1&&r.pid===p);
    const options=rows=>rows.map(r=>`<option value="${r.id}">${h(r.name)}</option>`).join('');
    $('areaC').innerHTML='<option value="">选择城市</option>'+options(cities);
    $('areaC').value=cities.some(c=>c.id===cityCode)?cityCode:cities.length===1?cities[0].id:'';
    const c=val('areaC'),ds=index.filter(r=>r.k===2&&r.cid===c);
    $('areaD').innerHTML='<option value="">区县（可选）</option>'+options(ds);
    $('areaD').disabled=!ds.length;
    if(ds.some(d=>d.id===districtCode))$('areaD').value=districtCode;
    describe();
  }
  function showMatches(preselect){
    stopHere();nonce++;remote=[];
    $('areaNet').textContent='';$('areaCheck')?.removeAttribute('disabled');
    local=match(val('areaText'),10);
    const row=preselect||exact(local);
    $('areaP').value=row?.pid||'';
    cascade(row?.cid,row?.id);
    $('areaMatches').innerHTML=local.map((r,i)=>r.id===row?.id?'':hit(r,'locLocal',i)).join('');
  }
  function dismiss(){
    if(!picker)return false;
    stopHere();
    if(picker.open&&picker.close)picker.close();
    picker.remove();picker=null;control=null;nonce++;JourneyGlass.sync();
    return true;
  }
  function open(id){
    dismiss();prepare();control=$(id);if(!live(control))return;
    const q=control.value.trim(),saved=selected(id);
    const current=saved?.id?saved:saved?.title?index.find(x=>x.title===saved.title):null;
    picker=document.createElement('dialog');picker.id='areaPicker';
    picker.setAttribute('aria-labelledby','areaTitle');
    picker.innerHTML=`<div class="between sheetHead"><h2 id="areaTitle">选择地区</h2>${iconBtn('locClose','x','','关闭地区选择')}</div>
      <div class="scroll areaBody">${input('areaText','输入地区或详细地址',q,160)}
      <div class="areaCascade">${select('areaP','省 / 直辖市',[['','选择省份'],...index.filter(r=>!r.k).map(r=>[r.id,r.name])],current?.pid||'')+select('areaC','城市',[],'')+select('areaD','区 / 县',[],'')}</div>
      <div class="areaCurrent" id="areaCurrent"></div>
      <div id="areaMatches" class="areaList"></div>
      <p class="hint">本机联想不联网。${cityOnly(id)?'选区县后填入所属城市。':''}「核对地址」把输入的地址发给高德；「定位当前区县」仅本次向高德发送当前位置。</p>
      <div class="areaTools">
        <button id="areaCheck" type="button" data-a="locCheck" class="light">${icon('pin',18)}核对地址</button>
        <button id="areaHere" type="button" data-a="locHere" class="tint">${icon('locate',18)}定位当前区县</button>
      </div>
      <div id="areaNet" role="status"></div></div>
      <div class="foot"><button type="button" class="primary grow" id="useArea" data-a="locUse">使用所选地区</button></div>`;
    document.body.append(picker);
    picker.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
    picker.addEventListener('click',e=>{if(e.target===picker&&e.target.getBoundingClientRect().top>e.clientY)dismiss();});
    if(picker.showModal)picker.showModal();else picker.setAttribute('open','');
    showMatches(current);JourneyGlass.sync();
  }
  function stopHere(){
    if(!positionId)return;
    const id=positionId;positionId=0;clearTimeout(positionTimer);
    Host.stopArea?.(id);
    if($('areaHere'))$('areaHere').disabled=false;
  }
  function here(){
    if(!picker||positionId)return;
    const box=$('areaNet');
    if(!Host.hasMap()){box.textContent='请先配置高德，或用本机地区选择。';return;}
    if(typeof Host.locateArea!=='function'){box.textContent='当前版本不支持单次区县定位，请手动选择。';return;}
    const id=positionId=++nonce;
    remote=[];$('areaHere').disabled=true;$('areaCheck').disabled=false;
    box.textContent='正在获取本次位置，手动修改地区可停止定位。';
    positionTimer=setTimeout(()=>{
      if(positionId===id){stopHere();box.textContent='定位超时，请检查权限或手动选择。';}
    },112000);
    Host.locateArea(id);
  }
  // Prefer verified administrative names. Never infer a district only from a
  // short name, stale adcode or an ambiguous match in a neighbouring city.
  function localArea(a){
    prepare();
    const same=(left,right)=>!left||simple(left)===simple(right||'');
    const compatible=r=>r&&!keyWords.has(r.name)&&same(a.province,r.province)&&
      same(a.city,r.city||r.province)&&same(a.district,r.district);
    const code=byCode.get(a.adcode);
    if(compatible(code))return code;
    if(!a.district&&!a.city)return null;
    const choices=index.filter(r=>r.k===(a.district?2:1)&&compatible(r));
    return choices.length===1?choices[0]:null;
  }
  function position(raw){
    if(!picker||!positionId)return;
    let a;try{a=JSON.parse(raw);}catch{return;}
    if(a?.id!==positionId)return;
    clearTimeout(positionTimer);positionId=0;$('areaHere').disabled=false;
    const box=$('areaNet');
    if(a.reason){box.textContent=a.reason;return;}
    const row=localArea(a);
    if(!row){box.textContent='定位结果无法唯一对应本机区划，请核对省市或手动选择。';return;}
    $('areaText').value=row.full;
    showMatches(row);
    const meters=Number.isFinite(a.accuracy)&&a.accuracy>0?'约 '+Math.round(a.accuracy)+' 米':'精度未知';
    box.textContent=(a.fine&&a.accuracy<=100?'当前位置':'大致位置')+' · '+meters+'。'+
      (row.district?'请核对区县后使用。':'只识别到城市，请手动选择区县。');
    $('areaCurrent').scrollIntoView({block:'nearest'});
  }
  async function verify(){
    stopHere();
    const raw=val('areaText'),row=byCode.get(val('areaD')||val('areaC')||val('areaP'));
    const address=raw||row?.full,box=$('areaNet');
    if(!Host.hasMap()){box.textContent='请先在设置中配置高德，或使用本机地区选择。';return;}
    if(!address){box.textContent='请填写地址或选择地区。';return;}
    const task=++nonce;
    $('areaCheck').disabled=true;box.textContent='正在向高德核对…';
    try{
      const data=await request({op:'geocode',address,city:row?.city||''});
      if(task!==nonce||!box.isConnected)return;
      remote=data.matches.map(r=>({...r,title:[...new Set([r.province,r.city,r.district])].filter(Boolean).join(' · ')}));
      box.innerHTML=remote.length?remote.map((r,i)=>hit(r,'locOnline',i)).join(''):'没有找到对应地址。请补充街道、门牌或区县。';
    }catch(e){if(task===nonce)box.textContent=e.message;}
    finally{if(task===nonce&&box.isConnected){$('areaCheck').disabled=false;box.scrollIntoView({block:'nearest'});}}
  }
  function action(a,i,el){
    if(a==='locChoose')return open(i);
    if(a==='locClose')return dismiss();
    if(a==='locTake'){
      const node=el.closest('.placeField')?.querySelector('input');
      const row=node&&match(node.value,5).find(r=>r.id===i);
      if(row)return apply(node,row);
      return;
    }
    if(!picker)return;
    if(a==='locCheck')return verify();
    if(a==='locHere')return here();
    const row=a==='locLocal'?local[+i]:a==='locOnline'?remote[+i]:a==='locUse'?byCode.get(val('areaD')||val('areaC')||val('areaP')):null;
    if(row&&!keyWords.has(row.name)){
      const match=a==='locUse'?local.find(r=>r.id===row.id):null;
      apply(control,match||row);
    }
  }
  if(typeof document!=='undefined')bind();
  return {match,exact,townName,wrap,action,selected,mark,clear,dismiss,cityValue,checkTown,position,localArea};
})();
if(typeof module!=='undefined')module.exports=Regions;
