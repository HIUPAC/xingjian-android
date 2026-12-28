'use strict';
// A share is one flattened card, never a link to the album, journal or source images.
const PostShare=(()=>{
  let draft=null;
  function dismiss(){draft=null;}
  const photo=id=>new Promise((resolve,reject)=>{
    const img=new Image();
    img.onload=()=>resolve(img);img.onerror=reject;img.src='memory/'+id+'.jpg';
  });
  function crop(c,img,x,y,w,h){
    const scale=Math.max(w/img.width,h/img.height),sw=w/scale,sh=h/scale;
    c.drawImage(img,(img.width-sw)/2,(img.height-sh)/2,sw,sh,x,y,w,h);
  }
  function title(c,name,y,base,width=740){
    let size=base;
    do{c.font='700 '+size+'px sans-serif';size-=4;}while(size>34&&c.measureText(name).width>width);
    c.fillText(name,63,y,width);
  }
  function stamp(c){
    c.save();c.translate(911,171);c.rotate(-.18);
    c.strokeStyle='#141414';c.lineWidth=4;
    for(const radius of [88,77]){c.beginPath();c.arc(0,0,radius,0,2*Math.PI);c.stroke();}
    c.textAlign='center';c.font='bold 33px sans-serif';c.fillText('行 笺',0,0);
    c.font='bold 17px sans-serif';c.fillText('POSTCARD',0,34);
    for(let y=-23;y<=23;y+=23){
      c.beginPath();c.moveTo(-173,y);c.bezierCurveTo(-146,y-16,-117,y+18,-87,y);c.stroke();
    }
    c.restore();
  }
  function draw(){
    const d=draft;
    if(!d?.ready||!$('letterPreview'))return;
    const canvas=$('letterPreview'),c=canvas.getContext('2d',{alpha:false});
    c.fillStyle='#fff';c.fillRect(0,0,1080,1440);
    c.fillStyle='#101010';c.strokeStyle='#101010';c.textAlign='left';
    c.font='600 26px sans-serif';c.fillText('旅  行  来  信     /     POSTCARD',66,98);
    title(c,d.name,229,102,655);stamp(c);
    c.imageSmoothingQuality='high';
    const images=d.images;
    if(images.length===1)crop(c,images[0],66,299,948,925);
    else if(images.length===2){
      crop(c,images[0],66,299,948,521);crop(c,images[1],66,838,948,386);
    }else{
      crop(c,images[0],66,299,948,545);
      crop(c,images[1],66,862,465,362);crop(c,images[2],549,862,465,362);
    }
    const note=val('letterText');
    c.font='500 42px sans-serif';
    c.fillText(note||(d.recap?'路上的片刻':'寄自 '+d.name),65,1315,946);
    c.fillRect(67,1343,946,2);
    c.font='500 24px sans-serif';
    c.fillText('城 市 记 忆    /    行 笺',66,1390);
    if($('letterDates').checked){
      const when=[...new Set(d.chosen.map(p=>p.date))].sort().map(d=>d.replaceAll('-','.'));
      c.textAlign='right';c.fillText(when.join('   /   '),1013,1390,650);
    }
    canvas.dataset.ready='yes';
  }
  async function load(){
    const d=draft;
    if(!d)return;
    const n=++d.request;
    d.ready=false;d.images=[];
    delete $('letterPreview').dataset.ready;
    $('letterError').textContent='正在制作预览…';
    const candidates=d.selection||d.picks;
    d.chosen=Array.from({length:d.single?1:Math.min(3,candidates.length)},(_,i)=>candidates[(d.at+i)%candidates.length]);
    const imgs=[];
    try{
      for(const item of d.chosen){
        imgs.push(await photo(item.id));
        if(draft!==d||d.request!==n||!$('letterPreview'))return;
      }
      d.ready=true;d.images=imgs;draw();$('letterError').textContent='';
    }catch(_){
      if(draft!==d||d.request!==n||!$('letterPreview'))return;
      d.ready=false;$('letterError').textContent='照片暂不可用，请换一张试试。';
    }
  }
  function open(key){
    const g=Passport.groups(db.passport).find(v=>v.key===key);
    requireThat(g?.count,'先为这座城市添加照片。');
    maker({name:g.name,picks:Reel.ranked(g)});
  }
  function maker(group,recap=false){
    requireThat(group?.picks.length,'没有可用的照片，请重新选择。');
    const {name,picks}=group,count=picks.length;
    draft={name,picks,recap,single:false,at:0,request:0};
    const cycle=count>3?btn('letterPick','自选照片','imagePlus','plain mini'):btn('letterNext','换照片','refresh','plain mini');
    const toolbar=count>1?`<div class="letterTools">
        ${cycle+btn('letterFormat','用单张','photo','plain mini')}</div>
        <div id="letterPicker" hidden></div>`:'';
    show('旅行明信片',`<div class="letterMaker">
      <div class="letterFrame"><canvas width="1080" height="1440" id="letterPreview" role="img" aria-label="${h(name)}明信片预览"></canvas>
      <small id="letterError" role="status"></small></div>${toolbar}
      ${field('letterText','留一句话（选填）','','text','maxlength="26" autocomplete="off" placeholder="写给同行的人，或未来的自己"')}
      ${checkbox('letterDates','印上所选照片的记忆日期',false)}
      <p>${recap?'仅使用命中照片，不附城市名、搜索词或日记。':'仅分享预览图，不附日记或坐标。'}请先检查画面隐私。</p>
      </div>`,btn('letterSave','保存图片','download','light grow')+btn('letterShare','分享这张卡片','share','primary grow'));
    load();
  }
  function picker(limit=24){
    const box=$('letterPicker'),d=draft;
    if(!box||!d)return;
    d.choosing??=d.chosen.map(p=>p.id);
    const grid=d.picks.slice(0,limit).map((p,n)=>{
      const order=d.choosing.indexOf(p.id);
      return `<button type="button" aria-pressed="${order>=0}" aria-label="第 ${n+1} 张，${p.date}" data-a="letterToggle" data-i="${n}">
        <img alt="" src="memory/${p.id}-s.jpg" loading="lazy"><b>${order>=0?order+1:''}</b></button>`;
    }).join('');
    box.innerHTML=`<p>按点选顺序排版，最多 3 张。再点一次取消。</p>
      <div class="letterGrid">${grid}</div>
      ${d.picks.length>limit?btn('letterMore','更多照片','down','plain full',limit+24):''}
      <div class="letterTools">${btn('letterAuto','恢复推荐','','plain mini')+btn('letterApply','预览所选','','primary mini')}</div>`;
    box.hidden=false;
    if(limit===24)box.scrollIntoView({block:'start'});
  }
  function action(a,i){
    if(a==='letterOpen')return open(i);
    if(!draft||!$('letterPreview'))return;
    if(a==='letterPick'){
      if(!$('letterPicker').hidden){$('letterPicker').hidden=true;draft.choosing=null;return;}
      if(!draft.ready)return toast('请等待预览生成。');
      return picker();
    }
    if(a==='letterMore')return picker(+i);
    if(a==='letterToggle'){
      const id=draft.picks[i].id,chosen=draft.choosing,n=chosen.indexOf(id);
      if(n>=0)chosen.splice(n,1);
      else if(chosen.length>=3)return toast('最多 3 张，请先取消一张。');
      else chosen.push(id);
      document.querySelectorAll('.letterGrid button').forEach(b=>{
        const order=chosen.indexOf(draft.picks[b.dataset.i].id);
        b.setAttribute('aria-pressed',String(order>=0));
        b.querySelector('b').textContent=order<0?'':order+1;
      });return;
    }
    if(a==='letterApply'||a==='letterAuto'){
      if(a==='letterApply'&&!draft.choosing.length)return toast('请至少选一张照片。');
      draft.selection=a==='letterAuto'?null:draft.choosing.map(id=>draft.picks.find(p=>p.id===id));
      draft.choosing=null;draft.at=0;draft.single=false;
      const toggle=document.querySelector('[data-a=letterFormat]');
      toggle.hidden=draft.selection?.length===1;toggle.textContent='用单张';toggle.setAttribute('aria-pressed','false');
      $('letterPicker').hidden=true;$('sheet').querySelector('.scroll').scrollTop=0;
      return load();
    }
    if(draft.choosing)return toast('请先预览所选照片，再保存或分享。');
    if(a==='letterNext'){draft.at=(draft.at+1)%draft.picks.length;return load();}
    if(a==='letterFormat'){
      draft.single=!draft.single;
      const toggle=document.querySelector('[data-a=letterFormat]');
      toggle.textContent=draft.single?'用拼图':'用单张';
      toggle.setAttribute('aria-pressed',String(draft.single));return load();
    }
    if(a!=='letterSave'&&a!=='letterShare')return;
    requireThat(draft.ready&&$('letterPreview').dataset.ready,'请等待预览生成。');
    if(a==='letterSave'){
      requireThat(Host.saveLetter,'请更新安卓应用后再保存。');
      Host.saveLetter($('letterPreview').toDataURL('image/png').split(',')[1]);
    }else{
      requireThat(Host.sharePostcard,'请更新安卓应用后再分享。');
      Host.sharePostcard($('letterPreview').toDataURL('image/jpeg',.95).split(',')[1]);
    }
  }
  document.addEventListener('input',e=>{if(e.target.id==='letterText'||e.target.id==='letterDates')draw();});
  return {action,dismiss,recap:story=>maker(story,true)};
})();
