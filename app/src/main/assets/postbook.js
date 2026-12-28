'use strict';

const Postbook=(()=>{
  const list=()=>db.passport||[], today=()=>J.dateAt(), key=Passport.key;
  const group=k=>Passport.groups(list()).find(g=>g.key===k);
  const get=id=>list().find(e=>e.id===id);
  const path=(id,small=true)=>Passport.photo(id)?'memory/'+id+(small?'-s':'')+'.jpg':'';
  const dateLabel=d=>d.replace(/^(\d{4})-0?(\d+)-0?(\d+)$/,'$1 年 $2 月 $3 日');
  const when=d=>d===today()?'今天':dateLabel(d);
  const thumb=(id,n=1,small=true)=>`<img alt="旅行照片 ${n}" loading="lazy" src="${path(id,small)}">`;
  const paper=(g=null,large=false)=>`<canvas width="300" height="348" data-post="${h(g?.key||'')}" class="postPrint${large?' big':''}" role="img" aria-label="${g?h(g.name+' · 首次到访 '+g.first+' 的城市邮票'):'帆船邮票插画'}"></canvas>`;
  let albumFrom='mine',albumScroll=0,current='',origin='mine',returnY=0,viaBook=false,bookY=0,query='',limit=20,pageAt=0;
  const PAGE_SIZE=12;
  let editor=null,viewer=null,fresh='',watch=null;
  function groups(){return Passport.groups(list());}
  function paint(){
    watch?.disconnect();
    const nodes=document.querySelectorAll('canvas[data-post]');
    if(!nodes.length)return;
    const index=new Map(groups().map(g=>[g.key,g]));
    const draw=canvas=>{
      const g=index.get(canvas.dataset.post);
      const big=canvas.classList.contains('big'),scale=big?4:1.55;
      if(!canvas.isConnected)return;
      Postage.draw(canvas,g||{},scale);
      if(g?.cover){
        const img=new Image();
        img.onload=()=>{
          if(!canvas.isConnected)return;
          Postage.draw(canvas,{...g,image:img},scale);
          canvas.dataset.ready='1';
        };
        img.onerror=()=>{if(canvas.isConnected)canvas.dataset.ready='missing';};
        img.src=path(g.cover,!big);
      }else canvas.dataset.ready='1';
    };
    if('IntersectionObserver' in window)watch=new IntersectionObserver(entries=>{
      for(const e of entries)if(e.isIntersecting){watch?.unobserve(e.target);draw(e.target);}
    },{rootMargin:'160px'});
    nodes.forEach(c=>watch&&!c.classList.contains('big')?watch.observe(c):draw(c));
    if(fresh&&tab==='postCity'){
      const node=document.querySelector('.postHero .postPrint');
      if(node&&!Appearance.matches)node.animate([
        {transform:'scale(1.25) rotate(9deg)',opacity:0},
        {transform:'scale(.96) rotate(-5deg)',opacity:1,offset:.57},
        {transform:'scale(1) rotate(-3deg)',opacity:1}
      ],{duration:550,easing:'cubic-bezier(.25,.72,.32,1)'});
      fresh='';
    }
  }
  function tile(g){
    return `<button type="button" class="postTile" data-a="postView" data-i="${h(g.key)}">${paper(g)}
      <span>${h(g.name)}</span><small>${g.items.length} 条记忆${g.count?' · '+g.count+' 张照片':''}</small></button>`;
  }
  function feature(){
    const gs=groups(),recent=gs.slice(0,3);
    if(!gs.length)return `<button data-a="postNew" class="postInvite" type="button">
       <span><b>城市邮册</b><small>为去过的城市，<br>留一枚自己的邮票。</small>
       <strong>${icon('plus',16)} 收集第一枚</strong></span>
       <span class="postPaperArt" aria-hidden="true">${paper()}</span></button>`;
    const r=Passport.recall(list(),today());
    return `<section class="postShelf">
      <div class="between"><button class="postLink" data-a="postAlbum"><b>城市邮册</b><small>${gs.length} 座城市</small>${icon('chevron',16)}</button>${btn('postNew','记录','plus','postBlack mini','','记录到访城市')}</div>
      <div class="postRail count${recent.length}">${recent.map(g=>`<button type="button" class="postMini" data-a="postView" data-i="${h(g.key)}" aria-label="打开${h(g.name)}的记忆">${paper(g)}</button>`).join('')}</div>
      ${r?`<button data-a="postRecall" class="postRecall" data-i="${r.item.id}">
        <span><small>${h(r.label)} · ${h(r.item.city)}${r.item.mood?' · '+h(r.item.mood):''}</small>
        <b>${h(r.item.text||'翻一翻那天的照片与记忆')}</b></span>${icon('arrow',17)}</button>`:''}
    </section>`;
  }
  function albumGrid(){
    const q=key(query),hits=Reel.search(list(),query,today());
    if(hits?.length){
      const count=hits.reduce((n,g)=>n+g.photos.length,0),cities=new Set(hits.map(g=>key(g.city)));
      return `<div class="postMatches">
        <div class="postHighlights"><p>${count} 张照片　·　${cities.size} 座城市</p>
          ${btn('postStory','制作明信片','mail','plain mini')}</div>
        ${hits.slice(0,limit).map(g=>`<button class="postMatch" data-a="postRecall" data-i="${g.id}">
          <span>${g.photos.slice(0,3).map((id,n)=>thumb(id,n+1)).join('')}</span>
          <span><b>${h(g.city)}</b><small>${g.date.replaceAll('-','.')} · ${g.photos.length} 张</small></span>${icon('chevron',16)}</button>`).join('')}
        ${hits.length>limit?btn('postMore','查看更多日期','down','plain full'):''}</div>`;
    }
    const gs=groups().filter(g=>!q||g.key.includes(q)||g.items.some(i=>(i.text+i.mood+Reel.tag(i).join(' ')).toLowerCase().includes(query.toLowerCase().trim())));
    return gs.length?`<div class="postGrid">${gs.slice(0,limit).map(tile).join('')}</div>${gs.length>limit?btn('postMore','查看更多城市','down','plain full'):''}`:
      `<p class="postQuiet">${q?'没有找到相关记忆。':'在这里收集去过的城市。'}</p>`;
  }
  function album(){
    const gs=groups(),themes=Reel.collections(list());
    return `<section class="postPage postAlbum">
      <h1>走过 ${gs.length} 座城市</h1>
      <p>${list().length} 条记忆　·　${gs.reduce((n,g)=>n+g.count,0)} 张照片</p>
      <div class="trailTools">${btn('trailOpen','足迹地图','globe','plain')+(gs.length?btn('memoOpen','制作纪念册','book','plain'):'')}</div>
      ${Lens.entry()}
      ${gs.length>4||query||themes.length||list().some(e=>e.frames?.some(Boolean))?`<label class="postSearch">${icon('search',18)}<input id="postFilter" type="search" aria-label="搜索城市、文字或画面主题" maxlength="48" value="${h(query)}" placeholder="${themes.length?'城市、日记或“去年春天的'+h(themes[0].name)+'”':'搜索城市、日期或日记'}"></label>`:''}
      ${themes.length?`<div class="postThemes" aria-label="按画面主题找照片">${themes.map(t=>`<button data-a="postTheme" data-i="${t.name}" aria-pressed="${query===t.name}">${t.name} · ${t.count}</button>`).join('')}</div>`:''}
      <div id="postResults">${albumGrid()}</div>
      ${gs.length?'':feature()}
    </section>`;
  }
  function entry(e,showPrompt){
    const link=db.trips.find(t=>t.uid===e.trip&&!t.trash);
    return `<article class="postEntry" id="memory_${e.id}">
      <div class="between"><div class="postWhen"><time datetime="${e.date}">${when(e.date)}</time>${e.automatic?'<span>自动到访</span>':''}${e.mood?`<span>${h(e.mood)}</span>`:''}</div>${btn('postEdit','编辑','edit','plain mini',e.id,'编辑 '+e.date+' 的记忆')}</div>
      ${e.text?`<p>${h(e.text)}</p>`:(!e.photos.length&&!e.mood&&showPrompt?`<button class="postContinue" data-a="postEdit" data-i="${e.id}">${icon('imagePlus',17)} 添加照片或写几句</button>`:'')}
      ${e.photos.length?`<div class="postPhotos n${e.photos.length}">${e.photos.map((p,n)=>`<button class="postPhoto" data-a="postSee" data-i="${e.id}:${n}">${thumb(p,n+1,e.photos.length>1)}</button>`).join('')}</div>`:''}
      ${e.frames?.some(Boolean)?`<div class="postClues">${Reel.tag(e).length?`<small>${Reel.tag(e).join('　·　')}</small>`:''}${!e.text?btn('postEdit',h(Reel.caption(e)),'note','postAsk',e.id):''}</div>`:''}
      ${link?`<button class="postRelated" data-a="switch" data-i="${link.uid}">${icon('book',15)} ${h(link.name)} ${icon('chevron',13)}</button>`:''}
    </article>`;
  }
  // A search hit can be thousands of memories back. Render the page containing
  // the target, never every photo between the newest entry and the match.
  function pages(items){
    pageAt=Math.max(0,Math.min(pageAt,Math.floor((items.length-1)/PAGE_SIZE)));
    if(items.length<=PAGE_SIZE)return '';
    const n=Math.ceil(items.length/PAGE_SIZE);
    const ranges=Array.from({length:n},(_,page)=>{
      const start=page*PAGE_SIZE,top=items[start].date,last=items[Math.min(items.length,start+PAGE_SIZE)-1].date;
      const label=(top===last?top:top+' – '+last).replaceAll('-','.');
      return `<option value="${page}" ${page===pageAt?'selected':''}>${page+1} / ${n}　${label}</option>`;
    });
    return `<label class="postPages">
      <select id="postJump" aria-label="按日期翻阅城市记忆">${ranges.join('')}</select>${icon('down',15)}
    </label>`;
  }
  function changePage(n){
    if(tab!=='postCity'||!Number.isInteger(n))return;
    pageAt=n;render();
    document.querySelector('.postRule')?.scrollIntoView({block:'start'});
  }
  document.addEventListener('change',e=>{if(e.target.id==='postJump')changePage(+e.target.value);});
  function cityPage(){
    const g=group(current);if(!g)return album();
    const days=Passport.since(g.first,today());
    const first=g.dates>1?`从第一次到访算起，已经过去 ${days} 天。`:days===0?'今天，收到了这座城市的邮票。':days===1?'昨天，第一次在这里留下记忆。':`第一次在这里留下记忆，是 ${days} 天前。`;
    return `<section class="postPage postCity">
      <div class="postHero">${paper(g,true)}</div>
      <h1>${h(g.name)}</h1><p>${first}</p>
      <div class="postCompose">${btn('postWrite','写日记','note','primary')+btn('postPhoto','加照片','imagePlus','light')}</div>
      ${g.count?btn('letterOpen','制作旅行明信片','mail','plain letterLink',g.key):''}
      <div class="postRule"><b>${g.items.length} 条记忆</b><small>${g.count} 张照片</small></div>
      ${pages(g.items)}
      ${g.items.slice(pageAt*PAGE_SIZE,(pageAt+1)*PAGE_SIZE).map(e=>entry(e,g.items.length>1)).join('')}
      ${g.items.length>PAGE_SIZE?`<div class="postFlip">
        ${pageAt?btn('postNewer','较新的记忆','up','plain grow'):''}
        ${(pageAt+1)*PAGE_SIZE<g.items.length?btn('postEarlier','更早的记忆','down','plain grow'):''}
      </div>`:''}
      ${btn('memoCity','制作这座城市的纪念册','book','light full cityFolio',g.key)}
    </section>`;
  }
  function launchAlbum(){
    if(!['postAlbum','postCity'].includes(tab)){albumFrom=tab;albumScroll=scrollY;}
    query='';limit=20;tab='postAlbum';render(true);
  }
  function visit(k,anchor=null){
    const g=group(k);if(!g)return;
    if(tab!=='postCity'){
      viaBook=tab==='postAlbum';
      if(viaBook)bookY=scrollY;
      else {origin=tab;returnY=scrollY;}
    }
    current=k;pageAt=anchor?Math.max(0,Math.floor(g.items.findIndex(e=>e.id===anchor)/PAGE_SIZE)):0;
    tab='postCity';render(true);
    if(anchor)requestAnimationFrame(()=>$('memory_'+anchor)?.scrollIntoView({block:'center'}));
  }
  function back(){
    if(tab==='postCity'&&viaBook){tab='postAlbum';render(true);scrollTo(0,bookY);return true;}
    if(tab==='postAlbum'){origin=albumFrom;returnY=albumScroll;}
    tab=origin==='detail'&&!trip()?'plan':origin;render(true);scrollTo(0,returnY);return true;
  }
  function persist(change){
    const prev=J.copy(db.passport||[]);
    try {db.passport??=[];change(db.passport);J.write(db);}
    catch(error){db.passport=prev;throw error;}
  }
  function tripMatch(t){
    return list().find(e=>e.trip===t.uid&&(key(e.city)===key(t.city)||TravelMap.canonical(e.city)===TravelMap.canonical(t.city)));
  }
  function tripLink(t,cls=''){
    const exists=tripMatch(t),end=J.dateAt(t.date,t.days.length-1),past=end<today();
    if(!exists&&t.date>today())return '';
    if(!exists&&!past&&Footprints.state().on)
      return btn('trailOpen','<span>自动记录足迹中</span>','locate','postCheckin '+cls);
    return `<button class="postCheckin ${cls}" data-a="postArrive" data-i="${t.uid}">${icon(exists?'book':'pin',18)}
      <span>${exists?'翻看城市记忆':past?'补记这趟旅行':'我到了，盖邮票'}</span>${icon('chevron',15)}</button>`;
  }
  function arrive(id){
    const t=db.trips.find(t=>t.uid===id&&!t.trash);
    requireThat(t&&t.date<=today(),'还没出发，到达后再盖邮票吧。');
    const k=key(t.city);
    const saved=tripMatch(t);
    if(saved)return visit(key(saved.city));
    if(J.dateAt(t.date,t.days.length-1)<today())return form({name:t.city,trip:t.uid,date:t.date});
    const old=group(k);
    const last=old?.items.find(e=>e.date===today()&&!e.trip);
    persist(items=>{
      if(last)last.trip=t.uid;
      else items.unshift({id:J.uid(),city:Passport.city(t.city),date:today(),text:'',mood:'',trip:t.uid,photos:[]});
    });
    fresh=k;visit(k);
    if(old)toast('又见面了，'+t.city+'。');
  }
  const prompts=['想记住哪一刻？','今天听到的，最喜欢的一句话是…','有没有一种味道，会让你想起这里？','下次来，还想回到哪里？'];
  function form({name='',date=today(),trip='',record=null}={}){
    const e=record||{id:J.uid(),city:Passport.city(name),date,mood:'',text:'',photos:[],trip};
    editor={entry:J.copy(e),editing:!!record,job:J.uid(),busy:false,dirty:false};
    const options=[],known=new Set();
    for(const t of db.trips){
      if(t.trash||t.date>today())continue;
      for(const c of [t.city,...t.days.flatMap(d=>d.draft.stops.filter(s=>s.selected).map(s=>s.city))]){
        if(c&&key(c)&&!known.has(key(c))&&options.length<5){options.push({c:Passport.city(c),t});known.add(key(c));}
      }
      if(options.length===5)break;
    }
    editor.options=options;
    const suggest=!e.city&&options.length?`<div class="postChoices">${options.map(({c},n)=>btn('postChoose',h(c),'','light mini',n)).join('')}</div>`:'';
    const title=record?'编辑记忆':name?'记录 · '+e.city:'收集城市邮票';
    show(title,`<div id="postForm">
      <div class="postFields">${input('postCity','城市',e.city,32)}${field('postDate','到访日期',e.date,'date','min="1900-01-01" max="'+today()+'"')}</div>
      ${suggest}
      <label class="postWriting"><textarea id="postText" aria-label="这一刻的记忆" rows="4" maxlength="2000" placeholder="${e.frames?.some(Boolean)?h(Reel.caption(e)):prompts[Postage.hash(e.city+e.date)%prompts.length]}">${h(e.text)}</textarea></label>
      <div id="postPictures" class="postPictures"></div>
      <div class="postMood" role="group" aria-label="那时的心情，可不选">${Passport.moods.map(m=>`<button type="button" data-a="postMood" aria-pressed="${e.mood===m}" data-i="${m}">${m}</button>`).join('')}</div>
      <p class="hint">只填城市和日期也能保存。照片仅存本机。</p>
      </div>`,
      `<div id="postSubmit">${record?btn('postDelete','删除','delete','plain mini',e.id):''}${okBtn('postCommit',record?'保存修改':name&&group(key(name))?'保存记忆':'保存并盖邮票')}</div>
      <div id="postExit" hidden></div>`);
    drawPictures();
    $('postCity').placeholder='去过哪里';
  }
  function drawPictures(){
    if(!editor||!$('postPictures'))return;
    const pics=editor.entry.photos;
    $('postPictures').innerHTML=pics.map((id,n)=>`<div>${thumb(id,n+1)}${iconBtn('postDrop','x',n,'移除第 '+(n+1)+' 张照片')}</div>`).join('')+
      (editor.busy?'<span role="status">读取中…</span>':pics.length<9?btn('postPick',pics.length?pics.length+' / 9':'选照片','imagePlus','postPicker'):'');
    $('postPictures').classList.toggle('hasPhotos',!!pics.length);
    $('postSubmit').querySelector('[data-a=postCommit]').disabled=editor.busy;
  }
  function pick(){
    requireThat(Host.pickPostPhotos,'请在更新后的安卓应用中添加照片。');
    if(!editor||editor.busy||editor.entry.photos.length>=9)return;
    Host.pickPostPhotos(editor.job,9-editor.entry.photos.length);
  }
  function received(raw){
    const [job,status,keys='']=raw.split('|');
    if(!editor||editor.job!==job||!$('postPictures')){Host.releasePostPhotos?.(job);return;}
    editor.busy=status==='reading';
    if(status==='ok'||status==='part'){
      const incoming=keys.split(',').filter(Passport.photo);
      editor.entry.photos=Array.from(new Set(editor.entry.photos.concat(incoming))).slice(0,9);
      if(editor.entry.frames)while(editor.entry.frames.length<editor.entry.photos.length)editor.entry.frames.push(null);
      editor.dirty=true;
    }
    drawPictures();
    const hint={busy:'请先完成上次选图。',limit:'每条记忆最多 9 张，请减少所选照片。',error:'照片无法读取，请检查本机空间并选择 16 MB 以内的图片。',part:'部分照片未能读取，请检查所选图片。'};
    if(hint[status])toast(hint[status]);
  }
  function finish(){
    if(editor)Host.releasePostPhotos?.(editor.job);
    editor=null;viewer=null;
  }
  function question(remove=false){
    if(!editor||!$('postExit'))return false;
    const panel=$('postExit');
    if(!remove&&!panel.hidden){panel.hidden=true;$('postSubmit').hidden=false;return true;}
    if(!remove&&!editor.dirty)return false;
    const e=editor.entry;
    const msg=remove?(group(key(e.city))?.items.length===1?'这是最后一条记忆，删除后该城市邮票也会移除。':'删除这条记忆和附带的本机照片？'):'放弃还没保存的内容？';
    panel.innerHTML=`<p>${msg}</p>${btn('postKeep','继续编辑','','light grow')+btn(remove?'postErase':'postDiscard',remove?'确认删除':'放弃','','danger grow')}`;
    panel.hidden=false;$('postSubmit').hidden=true;
    return true;
  }
  function save(){
    requireThat(editor&&!editor.busy,'请稍候，照片正在处理。');
    const name=Passport.city(Regions.cityValue('postCity')),date=val('postDate');
    requireThat(name&&name.length<=32&&key(name),'请填写到访城市。');
    requireThat(Passport.dateOK(date)&&date<=today(),'请选择真实到访的日期，不能晚于今天。');
    const e={...editor.entry,city:name,date,text:val('postText')};
    const k=key(name),g=group(k);
    // Editing an automatically matched note must not lose a differently spelt
    // trip (e.g. 上海 and Shanghai). Still never guess between multiple trips.
    const canonical=TravelMap.canonical(name);
    const candidates=db.trips.filter(t=>!t.trash&&TravelMap.canonical(t.city)===canonical&&
      t.date<=date&&J.dateAt(t.date,t.days.length-1)>=date);
    const t=candidates.find(t=>t.uid===e.trip)||(candidates.length===1?candidates[0]:null);
    e.trip=t?.uid||'';
    if(!e.photos.includes(e.cover)||key(editor.entry.city)!==k)delete e.cover;
    const old=get(e.id);
    if(key(editor.entry.city)!==k){delete e.illustrated;delete e.anchor;delete e.automatic;}
    if(!e.anchor&&g?.anchor)e.anchor=g.anchor.slice();
    if(e.date!==editor.entry.date)delete e.automatic;
    if(!e.frames?.some(Boolean))delete e.frames;
    if(!e.photos.length)delete e.mediaTag;
    else if(!old||!e.mediaTag||e.photos.join()!==old.photos.join())e.mediaTag=J.uid();
    if(!old&&!e.mood&&!e.text&&!e.photos.length&&g?.items.some(x=>x.date===date)){
      close();visit(k);toast('这一天已经盖过邮票，可以继续添加记忆。');return;
    }
    persist(items=>{
      if(editor.editing){
        requireThat(old,'这条记忆已有变化，请重新打开。');
        items[items.indexOf(old)]=e;
      }else items.unshift(e);
    });
    close();
    if(!g)fresh=k;
    visit(k,g&&g.items[0]?.date>date?e.id:null);
    if(g)toast('记忆已保存在本机');
  }
  function erase(){
    if(!editor?.editing||!get(editor.entry.id))return;
    const id=editor.entry.id;
    persist(items=>items.splice(items.findIndex(e=>e.id===id),1));
    close();
    if(group(current))render(true);
    else if(viaBook||origin==='trail')back();
    else if(list().length){albumFrom=origin;albumScroll=returnY;tab='postAlbum';query='';render(true);}
    else back();
    toast('已删除记忆，不会影响手机相册');
  }
  function see(id,n){
    const e=get(id);if(!e||!e.photos[n])return;
    viewer={id,n};
    const tag=e.frames?.[n];
    const topic=tag?btn('postTopic','画面主题 · '+(Reel.themes[tag[0]]||'未标注')+icon('chevron',14),'tag','plain mini'):'';
    const image=e.photos[n],cover=group(key(e.city))?.cover===image;
    show(e.city+' · '+(n+1)+' / '+e.photos.length,`<div class="postFull">${thumb(image,n+1,false)}<small>${dateLabel(e.date)}</small>${topic}</div>`,
      (n>0?iconBtn('postPrev','back','','上一张'):'')+(cover?btn('postUncover','改用插画','mountain','light grow'):btn('postCover','设为票面','imagePlus','primary grow'))+
      (n+1<e.photos.length?iconBtn('postNext','chevron','','下一张'):''));
  }
  function topic(value){
    const e=get(viewer.id),n=viewer.n,f=e?.frames?.[n];
    requireThat(f,'请重新打开这张照片。');
    if(value===undefined){
      show('更正画面主题',`<p>主题只用来分类、选图和提示日记，不会改变到访城市。</p><div class="postChoices">${Reel.themes.map((v,i)=>btn('postLabel',v||'不标注',i===f[0]?'check':'',i===f[0]?'primary mini':'light mini',i)).join('')}</div>`);
      return;
    }
    const code=Number(value);
    requireThat(Number.isInteger(code)&&code>=0&&code<Reel.themes.length,'请选择画面主题。');
    if(code!==f[0]){
      persist(()=>{f[0]=code;e.mediaTag=J.uid();});
      render();
    }
    see(e.id,n);
  }
  function setCover(use){
    const e=get(viewer.id);
    persist(()=>{
      const g=group(key(e.city));
      for(const rec of g.items){delete rec.cover;delete rec.illustrated;}
      if(use)e.cover=e.photos[viewer.n];else e.illustrated=true;
      e.mediaTag=J.uid();
    });
    close();render(true);toast(use?'邮票已换上这张照片':'已换回城市插画');
  }
  function exportStamp(){
    const canvas=document.querySelector('.postHero canvas');
    requireThat(Host.savePostcard&&canvas,'请在安卓应用中保存邮票。');
    requireThat(canvas.dataset.ready,'正在载入照片，请稍后再试。');
    Host.savePostcard(canvas.toDataURL('image/png').split(',')[1]);
  }
  function action(a,i){
    switch(a){
      case 'postAlbum':return launchAlbum();
      case 'postView':return visit(i);
      case 'postNew':return form();
      case 'postHere':{
        const name=Passport.city(i);
        if(tab==='guide')Guidance.leave();
        if(!name)return form();
        const k=key(name);
        if(!group(k)?.items.some(e=>e.date===today())){
          const t=trip();
          const tid=t&&key(t.city)===k&&t.date<=today()&&J.dateAt(t.date,t.days.length-1)>=today()?t.uid:'';
          persist(items=>items.unshift({id:J.uid(),city:name,trip:tid,photos:[],date:today(),text:'',mood:''}));fresh=k;
        }
        return visit(k);
      }
      case 'postArrive':return arrive(i);
      case 'postRecall':if(get(i))return visit(key(get(i).city),i);return;
      case 'postEdit':if(get(i))return form({record:get(i)});return;
      case 'postChoose':{
        const {c,t}=editor.options[Number(i)];
        $('postCity').value=c;Regions.clear($('postCity'));
        $('postDate').value=J.dateAt(t.date,t.days.length-1)<today()?t.date:today();
        editor.entry.trip=t.uid;editor.dirty=true;return;
      }
      case 'postWrite':case 'postPhoto':
        {const g=group(current);
        const blank=g.items.find(e=>e.date===g.last&&!e.text&&!e.mood&&!e.photos.length)||
          g.items.find(e=>e.date===g.last&&e.frames?.some(Boolean)&&(a==='postPhoto'?e.photos.length<9:!e.text));
        // Writing later about an old visit does not imply we are there today.
        form({name:g.name,date:g.last,record:blank});}
        if(a==='postPhoto')return pick();
        $('postText').focus();return;
      case 'postDrop':editor.entry.photos.splice(+i,1);editor.entry.frames?.splice(+i,1);editor.dirty=true;return drawPictures();
      case 'postMood':
        editor.entry.mood=editor.entry.mood===i?'':i;editor.dirty=true;
        document.querySelectorAll('.postMood button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.i===editor.entry.mood)));return;
      case 'postPick':return pick();
      case 'postCommit':return save();
      case 'postDelete':return question(true);
      case 'postKeep':return question();
      case 'postDiscard':return close();
      case 'postErase':return erase();
      case 'postSee':{const [id,n]=i.split(':');return see(id,+n);}
      case 'postPrev':return see(viewer.id,viewer.n-1);
      case 'postNext':return see(viewer.id,viewer.n+1);
      case 'postTopic':return topic();
      case 'postLabel':return topic(i);
      case 'postCover':case 'postUncover':return setCover(a==='postCover');
      case 'postDownload':return exportStamp();
      case 'postStory':
        return PostShare.recap(Reel.story(list(),Reel.search(list(),query,today())));
      case 'postTheme':
        $('postFilter').value=query===i?'':i;
        $('postFilter').dispatchEvent(new Event('input',{bubbles:true}));return;
      case 'postMore':limit+=20;$('postResults').innerHTML=albumGrid();paint();return;
      case 'postEarlier':return changePage(pageAt+1);
      case 'postNewer':return changePage(pageAt-1);
    }
  }
  document.addEventListener('input',e=>{
    if(editor&&e.target.closest('#postForm'))editor.dirty=true;
    if(e.target.id==='postFilter'&&$('postResults')){
      query=e.target.value;limit=20;
      document.querySelectorAll('[data-a=postTheme]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.i===query)));
      $('postResults').innerHTML=albumGrid();paint();
    }
  });
  return {paper,feature,album,cityPage,back,tripLink,action,paint,received,finish,question};
})();
