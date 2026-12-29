'use strict';
// Only ids, time, level and the final text cross the bridge. A tap is always
// dictation. Only a trusted, centred release can prepare a one-shot question.
const Voice=(()=>{
  let active=null,serial=0,released=false,pressTarget=null;
  const bars=35;
  function available(){
    return !active&&tab==='ai'&&!pending&&!composer&&$('overlay').hidden&&!document.hidden;
  }
  function panel(){
    const layer=document.createElement('div');
    layer.id='voicePanel';
    layer.setAttribute('role','dialog');
    layer.setAttribute('aria-modal','true');
    layer.setAttribute('aria-labelledby','voiceLine');
    layer.tabIndex=-1;
    layer.innerHTML=`<div class="voiceStage">
      <div class="voiceTime"><span aria-hidden="true"></span><time id="voiceClock">00:00</time></div>
      <div class="voiceBubble" aria-hidden="true">
        <div id="voiceMeter">${'<i></i>'.repeat(bars)}</div>
        <div class="voiceGlyph">${icon('x',32)}</div>
        <div class="voiceWait">${icon('spin',28)}</div>
      </div>
      <div class="voiceText" role="status" aria-live="polite" aria-atomic="true">
        <strong id="voiceLine"></strong><span id="voiceDetail"></span>
      </div>
    </div>
    <div class="voiceDeck">
      <div class="voiceWings" aria-hidden="true">
        <div class="voiceLeft">${icon('x',20)}<span>取消</span></div>
        <div class="voiceRight">${icon('paragraph',20)}<span>转文字</span></div>
      </div>
      <div class="voiceArc"><div class="voiceMic">${icon('mic',25)}</div></div>
      <div class="voiceChoices"><button type="button" data-record="cancel">取消</button>
        <button type="button" data-record="done">${icon('check',19)}完成听写</button></div>
    </div>`;
    return layer;
  }
  function describe(s){
    const busy=s.phase==='sending',tap=s.phase==='tap';
    const action=s.action;
    s.layer.dataset.phase=s.phase;
    const exit=s.layer.querySelector('[data-record=cancel]');
    if(busy&&exit.textContent!=='停止等待')exit.textContent='停止等待';
    s.layer.dataset.action=action;
    let line,detail;
    if(busy){
      line='正在转写';
      detail=s.template?'小米 MiMo 转写后将直接提问':'小米 MiMo 只转为文字，不会提问';
    }else if(action==='cancel'){
      line='松开取消';detail='录音将被丢弃，不会上传';
    }else if(!s.started){
      line='正在打开麦克风';detail='请稍候';
    }else if(tap){
      line=s.limit?'已录满 60 秒':'正在听写';
      detail='完成后由小米转写，编辑后再发送';
    }else if(action==='edit'){
      line='松开转文字';detail='小米转写后可编辑，不会直接提问';
    }else{
      line='松开发送';detail='左滑取消，右滑转文字';
    }
    if(!busy&&action!=='cancel'&&s.started&&s.seconds>=50){
      detail=s.limit?'录音已停止，'+(tap?'请完成听写或取消':'松开确认或左滑取消'):'剩余 '+(60-s.seconds)+' 秒 · '+detail;
    }
    if($('voiceLine').textContent!==line)$('voiceLine').textContent=line;
    if($('voiceDetail').textContent!==detail)$('voiceDetail').textContent=detail;
  }
  function begin(e){
    const control=document.querySelector('.holdVoice');
    if(!control||!available())return;
    $('toast').hidden=true;
    const s=active={id:++serial,layer:panel(),control,chat:chatId,trip:trip()?.uid,started:false,
      seconds:0,template:'',action:e?'ask':'edit',phase:e?'hold':'tap',history:[],limit:false};
    if(e){
      s.pointer=e.pointerId;s.x=e.clientX;s.y=e.clientY;s.when=e.timeStamp;
      try{control.setPointerCapture(s.pointer);}catch{active=null;return;}
    }
    document.body.append(s.layer);
    s.meter=Array.from($('voiceMeter').children);
    describe(s);
    if(!e)focusPanel(s);
    s.timeout=setTimeout(()=>{if(active===s&&!s.started){cancel();toast('未能启动麦克风，请重试或改用键盘。');}},5500);
    try{if(e)Host.voiceStart(s.id);else Host.voiceTap(s.id);}
    catch{cancel();toast('未能开始录音，请检查麦克风权限。');}
  }
  function focusPanel(s){
    s.layer.focus({preventScroll:true});
    $('shell').setAttribute('inert','');
  }
  function tap(){
    if(active)return;
    if(pending)return toast('请等待上一次请求结束。');
    if(!available())return;
    if(!Host.configured())return Host.settings();
    if(!Host.hasMicrophoneAccess())return Host.microphone();
    begin(null); // keyboard / accessibility click
  }
  function down(e){
    if(!e.isTrusted)return;
    if(e.isPrimary){
      released=false;
      pressTarget=e.target.closest('.holdVoice');
    }
    if(active&&active.phase==='hold'&&active.pointer!==e.pointerId){cancel();return;}
    if(e.button!==0||!e.isPrimary||!e.target.closest('.holdVoice')||!available())return;
    if(!Host.configured()||!Host.hasMicrophoneAccess())return; // a click handles setup only
    // The hardware can reject capture before pointerup. Do not reinterpret
    // the compatibility click from the same press as a second attempt.
    released=true;
    e.preventDefault();
    begin(e);
  }
  function actionAt(s,e){
    const dx=e.clientX-s.x,dy=e.clientY-s.y;
    const zones=s.layer.querySelector('.voiceWings').getBoundingClientRect();
    const edge=Math.min(60,Math.max(36,zones.width*.15));
    if(dx<=-edge||e.clientX<=8)return 'cancel';
    if(dx>=edge||e.clientX>=innerWidth-8)return 'edit';
    // Allow sliding upwards into a wing when holding near an edge.
    if(dy < -24 && e.clientY<=zones.bottom){
      if(e.clientX<innerWidth*.43)return 'cancel';
      if(e.clientX>innerWidth*.57)return 'edit';
    }
    if(e.clientY<zones.top-42||dy>95)return 'cancel';
    return 'ask';
  }
  function move(e){
    const s=active;
    if(!s||s.phase!=='hold'||e.pointerId!==s.pointer||!e.isTrusted)return;
    const next=actionAt(s,e);
    if(s.action!==next){s.action=next;describe(s);}
  }
  function submit(s,mode){
    if(active!==s||s.phase==='sending')return;
    if(mode==='ask'){
      s.template=chatPrompt('');
      if(s.template.length>12000){mode='edit';s.template='';}
    }
    s.phase='sending';
    describe(s);focusPanel(s);
    clearTimeout(s.timeout);
    s.timeout=setTimeout(()=>{if(active===s){cancel();toast('转写超时，已停止等待。');}},65000);
    try{Host.voiceFinish(s.id,mode,s.template);}
    catch{cancel();toast('语音没有发出，请重新录制。');}
  }
  function release(e){
    const s=active;
    if(!s||s.phase!=='hold'||s.pointer!==e.pointerId||!e.isTrusted)return;
    e.preventDefault();
    released=true;
    if(e.type!=='pointerup')return cancel();
    move(e);
    if(s.action==='cancel')return cancel();
    if(e.timeStamp-s.when<340&&s.action==='ask'){
      s.phase='tap';s.action='edit';describe(s);focusPanel(s);
      try{Host.voiceFinish(s.id,'tap','');}catch{cancel();}
      return;
    }
    submit(s,s.action);
  }
  function reset(s){
    active=null;
    clearTimeout(s.timeout);
    if(s.pointer!=null&&s.control.hasPointerCapture(s.pointer))s.control.releasePointerCapture(s.pointer);
    const returnFocus=s.layer.contains(document.activeElement);
    s.layer.remove();
    if($('overlay').hidden){
      $('shell').removeAttribute('inert');
      if(returnFocus&&s.control.isConnected)s.control.focus({preventScroll:true});
    }
  }
  function cancel(){
    if(!active)return false;
    const s=active;
    if(s.phase==='hold')released=true;
    reset(s);Host.voiceDrop(s.id);
    return true;
  }
  function level(s,ms,peak){
    if(s.phase==='sending'||!Number.isFinite(ms)||ms<0||ms>60000||!Number.isFinite(peak))return;
    const sec=Math.floor(ms/1000);
    if(s.seconds!==sec){
      s.seconds=sec;
      $('voiceClock').textContent=sec===60?'01:00':'00:'+String(sec).padStart(2,'0');
      if(sec>=50)describe(s);
    }
    if(Appearance.matches&&ms-(s.lastPeak||0)<200)return;
    s.lastPeak=ms;
    const samples=s.history;samples.unshift(Math.max(0,Math.min(100,peak))/100);
    if(samples.length>bars)samples.pop();
    const mid=(bars-1)/2;
    s.meter.forEach((el,i)=>{
      const v=samples[Math.abs(i-mid)*2-(i<mid?1:0)]||0;
      const taper=1-.73*Math.pow(Math.abs(i-mid)/mid,1.45);
      el.style.transform='scaleY('+(.085+.915*taper*v).toFixed(3)+')';
    });
  }
  function receive(event,payload){
    const s=active;
    if(!s||typeof payload!=='string')return;
    const first=payload.indexOf('|'),second=payload.indexOf('|',first+1);
    if(first<1||second<0||payload.slice(0,first)!==String(s.id))return;
    const kind=payload.slice(first+1,second),text=payload.slice(second+1);
    if(event==='voiceLevel')return level(s,Number(kind),Number(text));
    if(kind==='listening'||kind==='limit'){
      if(s.phase==='sending')return;
      s.started=true;
      if(kind==='limit'){s.limit=true;s.seconds=60;$('voiceClock').textContent='01:00';}
      return describe(s);
    }
    if(kind==='error'||kind==='cancel'){reset(s);if(kind==='error')toast(text);return;}
    if(s.phase!=='sending'||!['ask','draft'].includes(kind))return;
    if(document.hidden||tab!=='ai'||!$('overlay').hidden||chatId!==s.chat||s.trip!==trip()?.uid||composer||pending)return cancel();
    if(!text.trim()||text.length>4000){cancel();return toast('没有收到有效文字，请重新说一次。');}
    reset(s);
    if(kind==='ask'&&s.template&&s.template===chatPrompt('')&&Host.configured()){
      composer=text;
      try{return askAi('chat',s.id);}
      catch(err){Host.voiceDrop(s.id);ai(text);return toast(err.message||'未发出，文字已保留。');}
    }
    Host.voiceDrop(s.id);
    ai(text);
    if(s.template)toast('对话条件或字数有变化，已改为草稿。');
  }
  document.addEventListener('pointerdown',down,true);
  window.addEventListener('pointermove',move,true);
  for(const type of ['pointerup','pointercancel','lostpointercapture'])window.addEventListener(type,release,true);
  document.addEventListener('contextmenu',e=>{if(active||e.target.closest('.holdVoice'))e.preventDefault();});
  document.addEventListener('click',e=>{
    // Android may re-target the compatibility click to a newly revealed
    // Done button (or to the chat underneath after a cancel). It isn't a new tap.
    // The glass navigation can change pages at pointerup. Do not open the
    // mic or a permission dialog from a tap that actually started on 问 AI.
    const button=e.target.closest('.holdVoice');
    if((released||button&&button!==pressTarget)&&e.isTrusted&&e.detail>0){
      released=false;e.preventDefault();e.stopImmediatePropagation();return;
    }
    const s=active,control=e.target.closest('[data-record]');
    if(!s||!e.isTrusted||!control||!s.layer.contains(control))return;
    e.preventDefault();e.stopPropagation();
    if(control.dataset.record==='cancel')cancel();
    else if(s.phase==='tap')submit(s,'done');
  },true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});
  window.addEventListener('pagehide',cancel);
  window.addEventListener('blur',cancel);
  return {tap,cancel,receive};
})();
