'use strict';
// A local travel book. Layout first, then send just one page when native code is ready.
// No route, chat, identifiers, coordinates, original EXIF data or unselected images.
const Souvenir=(()=>{
  const W=1240,H=1754,PER_VOLUME=120,LEFT=94,RIGHT=W-LEFT;
  let run=null,reading=null;
  function canvas(){
    const page=document.createElement('canvas');page.width=W;page.height=H;
    return page;
  }
  const font=(c,size,weight=500,serif=false)=>{c.font=weight+' '+size+'px '+(serif?'XJSerif,serif':'sans-serif');};
  function say(c,s,x,y,size,max=RIGHT-LEFT,weight=500,serif=false,align='left'){
    c.textAlign=align;font(c,size,weight,serif);c.fillText(s,x,y,max);
  }
  function line(c,x,y,d=RIGHT-LEFT){
    c.fillRect(x,y,d,1.6);
  }
  function photo(id){
    return new Promise((ok,fail)=>{
      if(!Passport.photo(id))return fail(Error('图片信息不完整'));
      const img=new Image();
      img.onload=()=>ok(img);
      img.onerror=()=>fail(Error('照片无法读取，请补回照片或取消勾选「包含照片」。'));
      img.src='memory/'+id+'.jpg';
    });
  }
  async function stamp(c,g,x,y,w,angle,allow){
    const image=allow&&g.cover?await photo(g.cover):null;
    const paper=document.createElement('canvas');
    Postage.draw(paper,{name:g.name,first:g.first,image},2);
    c.save();c.translate(x,y);c.rotate(angle);
    c.shadowColor='rgba(0,0,0,.17)';c.shadowBlur=18;c.shadowOffsetY=9;
    c.drawImage(paper,-w/2,-w*.58,w,w*1.16);c.restore();
    paper.width=1;paper.height=1;
  }
  function atlas(c,groups,x,y,w,h){
    const points=groups.map(TravelMap.point).filter(Boolean);
    if(!points.length)return;
    c.save();c.translate(x,y);
    const cam=TravelMap.fit(points,w,h-42,70);
    TravelMap.backdrop(c,w,h,cam,points,2.4);
    const projected=points.map(p=>[...TravelMap.project(p,cam,w,h-42),p.name]);
    for(const [px,py] of projected){
      c.fillStyle='#000';c.strokeStyle='#fff';c.lineWidth=4;
      c.beginPath();c.arc(px,py,14,0,2*Math.PI);c.fill();c.stroke();
    }
    c.fillStyle='#000';c.strokeStyle='#fff';c.lineWidth=6;c.lineJoin='round';
    font(c,24,610);c.textAlign='center';
    const labels=[];
    for(const [px,py,name] of projected.slice(0,80)){
      const half=Math.min(94,c.measureText(name).width/2)+6;
      const target=[[px,py-34],[px,py+34],[px+half+17,py],[px-half-17,py]].find(([u,v])=>
        u>half&&u<w-half&&v>20&&v<h-80&&
        !projected.some(([i,j])=>Math.abs(i-u)<half+14&&Math.abs(v-j)<31)&&
        !labels.some(([i,j,t])=>Math.abs(i-u)<half+t&&Math.abs(v-j)<35));
      if(!target)continue;
      const [u,v]=target;
      c.strokeText(name,u,v+8,188);c.fillText(name,u,v+8,188);
      labels.push([u,v,half]);
    }
    c.strokeStyle='#0003';c.lineWidth=2;c.strokeRect(0,0,w,h);
    c.restore();
  }
  const date=d=>d.replaceAll('-',' . ');
  async function front(c,job){
    const gs=job.groups,start=gs.reduce((d,g)=>d<g.first?d:g.first,gs[0].first),end=gs[0].last;
    const count=gs.reduce((n,g)=>n+g.items.length,0);
    const mapped=gs.filter(TravelMap.point).length;
    say(c,'行 笺     /     C I T Y   P O S T',LEFT,112,25,570,650);
    say(c,job.volume||'旅行纪念册',RIGHT,112,26,390,600,false,'right');
    line(c,LEFT,143);
    const title=job.title;
    const units=Array.from(title);
    const two=units.length>14;
    const mid=two?Math.ceil(units.length/2):units.length;
    say(c,units.slice(0,mid).join(''),LEFT,two?274:315,96,RIGHT-LEFT,660,true);
    if(two)say(c,units.slice(mid).join(''),LEFT,382,96,RIGHT-LEFT,660,true);
    const up=two?466:410;
    say(c,job.author,LEFT,up,38,590,600,true);
    say(c,date(start)+(start!==end?'  —  '+date(end):''),RIGHT,up,27,455,530,false,'right');
    if(mapped)atlas(c,gs,LEFT,537,RIGHT-LEFT,503);
    else{
      c.save();c.font='670 96px serif';c.fillStyle='#0001';
      c.fillText('C I T Y   P O S T',LEFT,680,RIGHT-LEFT);c.restore();
    }
    const row=gs.length===1?[620]:gs.length===2?[410,830]:[270,620,970];
    for(let i=row.length-1;i>=0;i--){
      await stamp(c,gs[i],row[i],mapped?1198:1000,row.length===1?425:370,(i===0?-.105:i===1 ? .06 : .13),job.photos);
    }
    say(c,gs.length+' 座城市     ·     '+count+' 条记忆'+(job.photos?'     ·     '+gs.reduce((n,g)=>n+g.count,0)+' 张照片':''),W/2,1550,34,1030,580,true,'center');
    line(c,LEFT,1612);
    say(c,mapped?'城市示意  /  Natural Earth  ·  GeoNames (CC BY 4.0)':'城市邮册',LEFT,1663,22,760);
    say(c,'01   /   '+job.total,RIGHT,1663,24,230,650,false,'right');
  }
  // Retain explicit blank lines and break wide graphemes without clipping a long diary.
  function linesFor(){
    const c=document.createElement('canvas').getContext('2d'),widths=new Map();
    font(c,35,450,true);
    const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'grapheme'}):null;
    return s=>{
      const rows=[];
      for(const p of s.replace(/\r\n?/g,'\n').split('\n')){
        let str='',len=0;
        for(const token of segmenter?segmenter.segment(p):p){
          const ch=segmenter?token.segment:token;
          if(!widths.has(ch))widths.set(ch,c.measureText(ch).width);
          const next=widths.get(ch);
          if(str&&len+next>RIGHT-LEFT-8){
            // Keep a closing punctuation mark with its neighbour. Prefer a word
            // boundary for Latin text, without dropping spaces in the diary.
            let split=str.length;
            if(/^[，。！？：；、”’）」』】….,!?:;)]/u.test(ch)||/[（「『【‘“(]$/u.test(str)){
              const last=Array.from(str).at(-1);
              if(last&&last.length<str.length)split-=last.length;
            }else if(/[a-z0-9]$/i.test(str)&&/^[a-z0-9]/i.test(ch)){
              const word=str.match(/[a-z0-9'-]{1,25}$/i)?.[0];
              if(word&&word.length<str.length&&/\s/.test(str[str.length-word.length-1]))split-=word.length;
            }
            rows.push(str.slice(0,split));str=str.slice(split);len=str?c.measureText(str).width:0;
          }
          str+=ch;len+=next;
        }
        rows.push(str);
      }
      return rows;
    };
  }
  function paginate(groups,notes,photos){
    const pages=[],wrap=linesFor();
    for(const g of groups){
      let p,y;
      function start(first){
        p={g,first,blocks:[]};pages.push(p);y=first?507:253;
      }
      start(true);
      for(const item of [...g.items].reverse()){
        const rows=notes&&item.text?wrap(item.text):[],pics=photos?item.photos:[];
        const label=(continued=false)=>{
          p.blocks.push({kind:'day',y,text:date(item.date)+(notes&&item.mood?'    /    '+item.mood:'')+(continued?'    ·    续':'')});
          y+=85;
        };
        if(y+85+(rows.length?60:pics.length?364:0)>1575)start(false);
        label();
        for(const text of rows){
          if(y+58>1575){start(false);label(true);}
          p.blocks.push({kind:'text',y,text});y+=58;
        }
        if(rows.length)y+=22;
        const columns=pics.length===4?2:3;
        for(let i=0;i<pics.length;i+=columns){
          const ids=pics.slice(i,i+columns);
          const min=ids.length===1?358:ids.length===2?338:296;
          if(y+min>1575){start(false);label(true);}
          const height=Math.min(1575-y,ids.length===1?710:ids.length===2?440:331);
          p.blocks.push({kind:'pics',y,ids,height});y+=height+24;
        }
        y+=36;
      }
    }
    return pages;
  }
  async function leaf(c,job,page,n){
    const g=page.g;
    say(c,job.title,LEFT,104,26,730,550,true);
    say(c,'行 笺    /    城市记忆',RIGHT,104,23,318,600,false,'right');
    line(c,LEFT,134);
    const stampOnly=page.first&&page.blocks.length<=4&&page.blocks.every(b=>b.kind==='day');
    // Treat a short diary like a postcard instead of leaving most of a page
    // empty. Long text and photo layouts still use the flowing arrangement.
    const postcard=page.first&&!stampOnly&&page.blocks.length<=5&&
      page.blocks[0]?.kind==='day'&&page.blocks.slice(1).every(b=>b.kind==='text');
    if(postcard){
      say(c,g.name,W/2,326,96,RIGHT-LEFT,670,true,'center');
      await stamp(c,g,W/2,745,529,-.052,job.photos);
      say(c,page.blocks[0].text,W/2,1193,32,RIGHT-LEFT,620,true,'center');
      const rows=page.blocks.slice(1);
      rows.forEach((b,i)=>say(c,b.text,W/2,1310+i*65,rows.length===1?42:36,RIGHT-LEFT,450,true,'center'));
    }else if(stampOnly){
      say(c,g.name,W/2,342,94,1006,680,true,'center');
      say(c,'初次到访   '+date(g.first),W/2,427,30,1020,540,false,'center');
      await stamp(c,g,W/2,880,603,-.048,job.photos);
    }else if(page.first){
      say(c,g.name,LEFT,305,91,719,660,true);
      say(c,'初次到访    '+date(g.first),LEFT,394,29,715,460);
      await stamp(c,g,985,309,254,.073,job.photos);
    }else say(c,g.name+'   /   续',LEFT,208,43,1006,600,true);
    if(!postcard)for(const b of page.blocks){
      if(b.kind==='day'){
        if(stampOnly){
          const i=page.blocks.indexOf(b);
          if(page.blocks.length>1||b.text.includes('/'))say(c,b.text,W/2,1330+i*62,32,1020,560,true,'center');
          continue;
        }
        c.fillRect(LEFT,b.y+9,6,31);
        say(c,b.text,LEFT+24,b.y+37,32,1020,680);
      }else if(b.kind==='text')say(c,b.text,LEFT,b.y+35,35,RIGHT-LEFT,450,true);
      else{
        const width=(RIGHT-LEFT+18)/b.ids.length-18;
        for(let i=0;i<b.ids.length;i++){
          const img=await photo(b.ids[i]),fit=Math.min(width/img.naturalWidth,b.height/img.naturalHeight);
          const w=img.naturalWidth*fit,h=img.naturalHeight*fit;
          c.drawImage(img,LEFT+(width+18)*i+(width-w)/2,b.y+(b.height-h)/2,w,h);
        }
      }
    }
    line(c,LEFT,1612);
    say(c,job.author,LEFT,1663,25,800,520,true);
    say(c,String(n+1).padStart(2,'0')+'   /   '+job.total,RIGHT,1663,24,230,650,false,'right');
  }
  // The glass layer attaches its own element to the button. Keep it in place
  // when switching modes instead of serializing and re-inserting generated HTML.
  const proofButton=()=>btn('memoProof','<span class="proofLabel">预览</span>','book','light grow');
  function open(city=''){
    run=null;reading=null;
    const gs=Passport.groups(db.passport);
    requireThat(gs.length,'先收集一座城市，再制作纪念册。');
    const selected=gs.find(g=>g.key===city);
    const label=selected?selected.name+'记忆':'一路收集的风景';
    const name=db.profile.name==='旅行者'?'':db.profile.name;
    show('制作纪念册',`<section id="memoForm">
      <p>一份可以打印的 PDF。封面是你的足迹地图和城市邮票，每座城市都有独立的内页。</p>
      ${field('memoTitle','封面标题',label,'text','maxlength="32"')}
      ${field('memoBy','署名（选填）',name,'text','maxlength="32" placeholder="想把这段旅程送给谁？"')}
      ${select('memoScope','收录范围',[['','全部城市 · '+gs.length+' 座'],...gs.map(g=>[g.key,g.name])],city)}
      ${checkbox('memoNotes','包含日记和心情',true)}
      ${checkbox('memoPhotos','包含照片（含邮票封面）',true)}
      <small>文件未加密，仅保存到你选择的位置。取消勾选照片后，邮票也改用插画。未标注的城市仍有内页。</small></section>`,
      proofButton()+okBtn('memoSave','保存 PDF'));
  }
  function submit(preview=false){
    const key=val('memoScope');
    const data=Passport.groups(db.passport).filter(g=>!key||g.key===key);
    const title=val('memoTitle')||'旅行纪念册',author=val('memoBy');
    requireThat(data.length&&(preview||Host.beginMemo),'当前无法保存，请更新客户端后再试。');
    const photos=$('memoPhotos').checked,notes=$('memoNotes').checked;
    const pages=paginate(data,notes,photos);
    run={title,author,photos,pages,part:null,token:'',volume:'',total:pages.length+1,at:0};
    if(pages.length>PER_VOLUME){
      let opts=[];
      for(let i=0;i<pages.length;i+=PER_VOLUME){
        const p=pages.slice(i,i+PER_VOLUME);
        opts.push([i,'第 '+(opts.length+1)+' 册 · '+p[0].g.name+' 至 '+p[p.length-1].g.name+' / '+p.length+' 页']);
      }
      show('分册保存',`<div id="memoChoose"><p>内页共 ${pages.length} 页。每次最多生成 120 页内页，请逐册保存。</p>${select('memoVolume','选择一册',opts,0)}</div>`,
        proofButton()+okBtn('memoVolumeSave','保存这一册'));
    }else if(preview)proof(0);
    else pick(0);
  }
  function selectPart(b,start){
    b.part=b.pages.slice(start,start+PER_VOLUME);
    b.groups=[...new Set(b.part.map(p=>p.g))];b.total=b.part.length+1;
    if(b.pages.length>PER_VOLUME)b.volume='第 '+(start/PER_VOLUME+1)+' 册';
  }
  // Preview is optional. No URI is requested, no pages leave the WebView and
  // no file is created. The live form stays mounted to preserve every choice.
  function proof(start){
    if(!run||run.pending||reading)return;
    selectPart(run,start);
    const form=$('memoForm')||$('memoChoose'),body=form.parentElement;
    const box=document.createElement('section');box.id='memoReader';
    const button=document.querySelector('#sheet [data-a=memoProof]');
    reading={start,form,box,button,scroll:body.scrollTop,page:0,busy:false,
      title:$('title').textContent};
    form.hidden=true;button.dataset.a='memoRevise';button.querySelector('.proofLabel').textContent='继续编辑';
    $('title').textContent='纪念册预览'+(run.volume?' · '+run.volume:'');
    box.innerHTML=`<div id="memoPaper"></div><div class="proofNav">
      ${iconBtn('memoTurn','back','-1','上一页')}<span id="memoNumber" role="status"></span>
      ${iconBtn('memoTurn','chevron','1','下一页')}</div>`;
    body.append(box);body.scrollTop=0;
    let down=null;
    const paper=$('memoPaper');
    paper.onpointerdown=e=>{
      if(!e.isPrimary){down=null;return;}
      down=[e.clientX,e.clientY];paper.setPointerCapture(e.pointerId);
    };
    paper.onpointercancel=()=>{down=null;};
    paper.onpointerup=e=>{
      if(!down||!e.isPrimary)return;
      const dx=e.clientX-down[0],dy=e.clientY-down[1];down=null;
      if(Math.abs(dx)>Math.max(38,Math.abs(dy)*1.5))turn(dx<0?1:-1);
    };
    turn(0);
  }
  function revise(){
    if(!reading)return;
    const {box,button,form,title,scroll}=reading;
    reading=null;
    box.remove();form.hidden=false;$('title').textContent=title;
    button.dataset.a='memoProof';button.querySelector('.proofLabel').textContent='预览';
    form.parentElement.scrollTop=scroll;
    if(form.id==='memoForm')run=null;
  }
  async function turn(delta){
    const r=reading,b=run;
    if(!r||!b||r.busy||b.pending)return;
    const n=r.page+delta;
    if(n<0||n>=b.total)return;
    r.busy=true;
    const paper=$('memoPaper'),tag=$('memoNumber');
    const [prev,next]=r.box.querySelectorAll('[data-a=memoTurn]');
    prev.disabled=next.disabled=true;
    tag.textContent='正在排版…';
    try{
      const page=document.createElement('canvas');page.width=W/2;page.height=H/2;
      await drawPage(page,b,n);
      if(r!==reading||b!==run||!paper.isConnected)return;
      r.page=n;paper.replaceChildren(page);
      tag.textContent=(n?'第 '+(n+1)+' 页':'封面')+'  /  共 '+b.total+' 页';
      page.setAttribute('role','img');
      page.setAttribute('aria-label',n?b.part[n-1].g.name+' · '+tag.textContent:b.title+' · 封面');
    }catch(err){
      if(r===reading){revise();toast(err.message||'暂时无法预览。');}
    }finally{
      r.busy=false;prev.disabled=n===0;next.disabled=n===b.total-1;
    }
  }
  function pick(start){
    const b=run;
    if(!b||b.pending)return;
    requireThat(Host.beginMemo,'请在安卓客户端内保存。');
    b.pending=true;
    const button=document.querySelector('#sheet [data-a=memoSave],#sheet [data-a=memoVolumeSave]');
    if(button)button.disabled=true;
    // A platform may reject a stale gesture before opening the picker.
    setTimeout(()=>{if(run===b&&!b.choosing&&!b.token){b.pending=false;if(button)button.disabled=false;}},5600);
    selectPart(b,start);
    Host.beginMemo('行笺-'+b.title+(b.volume?'-'+b.volume:''),b.total);
  }
  function intercept(){
    if(!run)return false;
    if(reading){revise();return true;}
    if($('memoRunning')){
      if(run.writing){toast('正在写入文件，请稍候。');return true;}
      if(run.token)Host.memoCancel(run.token);
      run=null;toast('已取消制作');
      return false;
    }
    run=null;return false;
  }
  function event(s){
    const [step,token,index]=String(s).split('|'),b=run;
    if(!b){if(step==='page'&&token)Host.memoCancel(token);return;}
    if(b.token&&b.token!==token)return;
    if(step==='choose'){b.choosing=true;return;}
    if(step==='page'){
      reading=null;b.token=token;
      if(!index||+index!==b.at||b.at>=b.total){Host.memoCancel(token);return;}
      b.at++;
      if(!$('memoRunning'))show('制作纪念册','<div id="memoRunning"><b role="status"></b><progress></progress><p>照片和文字只在本机排版，请保持此页面打开。</p></div>',btn('close','取消制作','','light full'));
      $('memoRunning').querySelector('b').textContent='正在生成第 '+b.at+' / '+b.total+' 页';
      const progress=$('memoRunning').querySelector('progress');
      progress.max=b.total;progress.value=b.at-1;
      paint(b,+index);return;
    }
    if(step==='writing'){
      b.writing=true;
      if($('memoRunning')){
        $('memoRunning').querySelector('b').textContent='正在写入文件…';
        $('memoRunning').querySelector('progress').value=b.total;
      }
      return;
    }
    const rendering=!!$('memoRunning');
    const button=document.querySelector('#sheet [data-a=memoSave],#sheet [data-a=memoVolumeSave]');
    if(button)button.disabled=false;
    b.pending=b.choosing=false;
    run=(!rendering&&(reading||$('memoChoose')))?b:null;
    if(rendering)close();
    if(step==='done')toast('已保存 '+b.total+' 页的旅行纪念册');
    else if(step==='timeout')toast('等待时间太长，制作已取消，请重新保存。');
    else if(step!=='cancel')toast('未能保存纪念册，请检查剩余空间或更换保存位置。');
  }
  async function drawPage(page,b,n){
    const c=page.getContext('2d');c.scale(page.width/W,page.height/H);
    c.fillStyle='#fff';c.fillRect(0,0,W,H);c.fillStyle='#000';
    if(!n)await front(c,b);else await leaf(c,b,b.part[n-1],n);
  }
  async function paint(b,n){
    let page;
    try{
      page=canvas();
      await drawPage(page,b,n);
      if(run!==b)return;
      const encoded=page.toDataURL('image/jpeg',.91);
      if(!encoded.startsWith('data:image/jpeg;base64,'))throw Error('设备无法生成图片，请重试。');
      Host.memoPage(b.token,n,encoded.slice(encoded.indexOf(',')+1));
    }catch(err){
      if(run===b){Host.memoCancel(b.token);run=null;close();toast(err.message||'页面制作失败，请重试。');}
    }finally{if(page){page.width=1;page.height=1;}}
  }
  function action(a,i){
    if(a==='memoOpen'||a==='memoCity')return open(i);
    if(a==='memoProof')return $('memoChoose')?proof(num('memoVolume')):submit(true);
    if(a==='memoTurn')return turn(Number(i));
    if(a==='memoRevise')return revise();
    if(reading&&(a==='memoSave'||a==='memoVolumeSave'))return pick(reading.start);
    if(a==='memoSave'&&!run?.pending)return submit();
    if(a==='memoVolumeSave')return pick(num('memoVolume'));
  }
  return {action,event,intercept};
})();
