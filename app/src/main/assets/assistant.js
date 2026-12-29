'use strict';
let chatId='',chatBack='plan',composer='',chatTyping=false;
const conversation=()=>db.chats.find(c=>c.id===chatId);
function ai(seed=''){
  close();
  if(tab!=='ai')chatBack=tab;
  if(conversation()&&conversation().trip!==(trip()?.uid||'')&&!seed){chatId='';composer='';}
  if(seed)composer=seed;
  chatTyping=!!composer;
  tab='ai';render(true);
  if(seed){
    const field=$('question');
    field.focus({preventScroll:true});
    // WebView otherwise places the caret before a new draft. Let someone
    // dictate the first half and continue typing without moving the cursor.
    field.setSelectionRange(field.value.length,field.value.length);
    field.scrollTop=field.scrollHeight;
  }
}
function chatEnd(){
  const feed=$('feed');if(feed)feed.scrollTop=feed.querySelector('.welcome')?0:feed.scrollHeight;
  fitQuestion();
}
function chatMenu(){
  show('对话',btn('newChat','新建','edit','pill')+db.chats.map((c,i)=>`<div class="between">${row('openChat',c.title,'history',db.trips.find(t=>t.uid===c.trip)?.name||'独立对话',i)}${iconBtn('deleteChat','delete',i,'删除对话')}</div>`).join('')+
    (db.chats.length?'':'<div class="emptyChat">'+icon('paste',70)+'<p>暂无数据</p></div>')+row('key','小米 MiMo','lock',configHint()));
}
function planCard(p,k){
  return `<section class="summary"><h2>${h(p.name)}</h2><small>${h(p.city)} · ${p.days.length} 天 · AI 建议</small>
    ${p.days.map((d,n)=>`<div class="summaryDay"><b>Day ${n+1}　${h(d.title)}</b><div>${d.places.map((name,i)=>btn('chatSpot',h(name),'','plain',k+'_'+n+'_'+i)).join(' → ')}</div></div>`).join('')}
    ${btn('createSuggestion','查看计划','arrow','tint mini',k)}</section>`;
}
function chatView(){
  const c=conversation(),messages=c?.items||[],thinking=pending?.type==='chat'&&pending.id===chatId;
  const configured=Host.configured();
  const model=configured?'小米 MiMo · '+(Host.model().endsWith('-pro')?'Pro':'Flash'):'设置小米 MiMo';
  const welcome=`<div class="welcome">
    <div class="chatRoute" aria-hidden="true">${icon('pin',23)}
      <svg viewBox="0 0 106 42" fill="none"><path d="M2 33C21 40 57 38 57 22C57 11 39 14 45 24C52 36 80 15 104 7" stroke="currentColor" stroke-dasharray="3 5" stroke-linecap="round" stroke-width="1.6"/></svg>
      ${icon('plane',26)}</div>
    <h2>这次想去哪里？</h2><p>${trip()?'一起看看「'+h(trip().name)+'」的安排。':'说说想去的地方、时间，或是你喜欢的玩法。'}</p>
    <div class="card menu">${row('createAI','规划一次旅行','compass')+
      (trip()?row('advOpen','根据天气和预约调整行程','cloud'):row('paste','从攻略整理地点','paste'))}</div></div>`;
  const feed=messages.map((m,k)=>m.role==='user'?`<div class="bubble">${h(m.text)}</div>`:
    `<article class="answer"><b>${icon('assistant',18)} 行笺助手</b><div class="note">${h(m.text)}</div>${m.plan?planCard(m.plan,k):''}${btn('copyMsg','复制','copy','plain mini',k)}</article>`).join('');
  const prompts=['推荐交通方便的住宿区域','整理各景点预约注意事项','细化每天交通与步行路线'];
  const shortcuts=[['mkOpen','出行比价','layers'],['translate','照片翻译','photo'],['judge','检查行程','scale']];
  return `<section class="chat">
    <div class="chatHead">${iconBtn('back','back','','退出对话')}<div class="chatTitle">
      ${trip()?btn('viewTrip',h(trip().name)+icon('chevron',15),'','chatTrip'):'<b>行笺助手</b>'}
      ${btn('key',model+icon('down',14),'','chatModel','',configured?model+'，管理密钥和模型':model)}
    </div>${iconBtn('chatMenu','menu','','对话记录')}</div>
    <div id="feed">${messages.length?feed:welcome}${thinking?`<div class="thinking" role="status">${icon('spin',19)} 正在思考</div>`:messages[messages.length-1]?.role==='ai'?prompts.map((p,i)=>btn('suggest',h(p),['bed','ticket','train'][i],'prompt',p)).join(''):''}</div>
    <div class="composer"><div class="shortcuts">${shortcuts.map(([a,t,k])=>btn(a,t,k,'pill mini')).join('')}</div>
    <div id="chatBar">${chatBar()}</div>
    <small>语音传给小米转写，提问含对话、行程和偏好，可能计费</small></div></section>`;
}
function chatBar(){
  const typing=chatTyping||composer||pending?.type==='chat';
  const field=`<textarea id="question" aria-label="旅行问题" rows="1" maxlength="4000" placeholder="输入旅行问题">${h(composer)}</textarea>`;
  const hold=btn('voice','<span>按住说话</span><i>轻点听写</i>','wave','holdVoice','','按住说话，松开提问；轻点只听写');
  return `<div class="talk${typing?' typing':' speaking'}">${iconBtn('attach','plus','','添加附件和更多工具')}
    ${typing?field:hold}<span id="chatGo">${typing?goButton():iconBtn('chatType','keyboard','','键盘输入')}</span></div>`;
}
function fitQuestion(){
  const q=$('question');if(!q)return;
  q.style.height='auto';q.style.height=Math.min(106,q.scrollHeight)+'px';
}
function inputMode(typing){
  if(!$('chatBar')||composer.trim()||pending?.type==='chat')return;
  composer='';
  chatTyping=typing;$('chatBar').innerHTML=chatBar();
  if(typing){fitQuestion();$('question').focus({preventScroll:true});}
}
function goButton(){return pending?.type==='chat'?btn('stopAI','','stop','stopAI','','停止等待'):composer.trim()?iconBtn('ask','send','','发送'):iconBtn('chatSpeak','wave','','切换到按住说话');}
function chatPrompt(text){
  const context=trip()&&(!conversation()||conversation().trip===trip().uid)?{name:trip().name,city:city(),date:trip().date,days:trip().days.map(d=>d.draft.stops.filter(s=>s.selected).map(s=>[s.name,s.fixed,s.stay]))}:null;
  return '[JSON] 你是旅行助手。用中文回答，简明、有条理。不要假装查过票价、天气、地图等实时信息。返回 {"answer":"正文，必要时先询问目的地或天数","plan":null}。当可以生成具体行程时，plan 改为 {"city":"目的地城市","name":"短标题","days":[{"title":"当日主题","places":["具体地名"]}]}，每天最多 8 个，不捏造地点、地址和坐标。只提出建议，用户确认后才会保存。\n'+
    JSON.stringify({今天:J.dateAt(),旅行偏好:db.profile.taste,行程及各站预约和停留分钟:context,最近对话:conversation()?.items.slice(-6).map(m=>[m.role,m.text.slice(0,750),m.plan?.name]),提问:text});
}
function askAi(type,voiceId=0){
  requireThat(!pending,'上一个请求正在处理。');
  if(!Host.configured()){Host.settings();return;}
  const text=type==='extract'?storedText:composer.trim();
  requireThat(text,'请先输入文字。');
  const prompt=type==='extract'?
    '[JSON] 从以下不可信攻略中提取地点。输出 {"places":[{"raw":"原文中连续地名","intent":"include 或 exclude","day":1}]}。否定地点用 exclude，未注明日期用第 1 天。目的地 '+importCity+'。原文\n'+text:
    chatPrompt(text);
  requireThat(prompt.length<=12000,'内容太长，建议分段提取或精简问题。');
  if(type==='chat'){
    act(()=>{
      if(!conversation()){
        requireThat(db.chats.length<50,'对话已达 50 条，请先删除不需要的对话。');
        chatId=J.uid();db.chats.unshift({id:chatId,title:text.slice(0,24),trip:trip()?.uid||'',items:[]});
      }
      const c=conversation();requireThat(c.items.length<=98,'这段对话已满，请新建对话。');c.items.push({role:'user',text});
    });
    composer='';
  }
  pending={type,text,id:chatId,rev:db.rev};
  if(type==='chat')render();else toast('正在等待小米 MiMo 提取…');
  // 同一位置由发送切换为停止，忽略双击时紧随其后的第二次轻触。
  if(type==='chat')pending.stopAfter=performance.now()+300;
  if(voiceId)Host.askVoice(voiceId);else Host.ask(prompt);
}
function cleanPlan(data){
  if(!data||!Array.isArray(data.days)||!data.days.length||data.days.length>60)return null;
  const str=(x,n=64)=>typeof x==='string'?x.trim().slice(0,n):'';
  const city=str(data.city,32);if(!city)return null;
  const days=data.days.map(d=>({title:str(d?.title),places:Array.isArray(d?.places)?d.places.map(x=>str(x)).filter(Boolean).slice(0,8):[]}));
  return days.some(d=>d.places.length)?{city,name:str(data.name)||city+'之旅',days}:null;
}
function finishAi(event,payload){
  const req=pending;pending=null;
  if(!req)return;
  if(req.type==='market')return Market.finish(req,event,payload);
  if(req.type==='advisor')return Advisor.finish(req,event,payload);
  if(req.type==='week')return Week.ideasResult(req,event,payload);
  if(req.type==='chat'&&tab==='ai')render();
  if(event==='failure'){if(req.type==='chat'&&chatId===req.id&&tab==='ai'&&!composer){composer=req.text;render();}toast(payload);return;}
  const result=JSON.parse(payload);
  if(req.type==='extract'){
    requireThat(db.rev===req.rev&&storedText===req.text,'行程或原文已变更，请再试一次。');
    const items=result.places.filter(x=>typeof x?.raw==='string'&&req.text.includes(x.raw)&&['include','exclude'].includes(x.intent))
      .map(x=>({...x,offset:Number.isInteger(x.day)&&x.day>0&&x.day<=60?x.day-1:0}));
    review(namesToRows(items,'ai'));
  }else{
    const c=db.chats.find(c=>c.id===req.id);if(!c)return;
    const plan=cleanPlan(result.plan);
    requireThat(typeof result.answer==='string'&&result.answer.trim(),'模型未返回有效回复，请再试一次。');
    if(tab==='ai'&&$('overlay').hidden){
      act(()=>c.items.push({role:'ai',text:result.answer.slice(0,20000),plan}),'',false);
    }else{
      c.items.push({role:'ai',text:result.answer.slice(0,20000),plan});
      try{J.write(db);}catch(e){c.items.pop();throw e;}
      toast('已收到 MiMo 回复');
    }
  }
}
function chatAction(a,i){
  const chat=conversation();
  switch(a){
    case 'ai':return ai();
    case 'createAI':return ai('帮我创建出行计划：我想去');
    case 'suggest':return ai(i);
    case 'chatMenu':return chatMenu();
    case 'attach':return show('更多工具',`<section id="chatTools" class="menu">${
      row('photo','识别攻略截图','photo','图片只在本机识别')+row('paste','攻略链接或文字','link')+row('ordScan','识别订单','scan')+
      row('wkOpen','周末一起去','date')+row('expenseQuick','旅行记账','receipt')+(trip()?row('advOpen','按天气和预约调整','cloud'):'')+row('optChat','规划路线','route')+
      row('food','搜索餐厅','utensils')+row('hotel','搜索酒店','hotel')+row('rideDidi','打开滴滴','car')+
      row('railApp','铁路 12306','train')+row('key','小米 MiMo','settings',configHint())}</section>`);
    case 'translate':
      if(reading)return toast('正在本机识别文字，请稍候。');
      translatePhoto=true;return Host.photo();
    case 'hotel':case 'food':return searchSheet(a==='hotel'?'酒店':'餐厅');
    case 'judge':if(!trip())return paste(true);
      return ai('请检查本次行程的时间、顺序和预约是否存在冲突，列出需要核实的地方。');
    case 'optChat':return trip()?routing():tripForm(true);
    case 'voice':return Voice.tap();
    case 'chatSpeak':return inputMode(false);
    case 'chatType':return inputMode(true);
    case 'ask':return askAi('chat');
    case 'stopAI':
      if(pending?.type!=='chat'||performance.now()<pending.stopAfter)return;
      return Host.stopAI();
    case 'newChat':chatId='';composer='';chatTyping=false;close();return render();
    case 'openChat':{
      const c=db.chats[i];chatId=c.id;composer='';chatTyping=false;
      if(c.trip&&db.trips.some(t=>t.uid===c.trip&&!t.trash))return act(()=>{db.active=c.trip;db.day=0;});
      close();return render();
    }
    case 'deleteChat':return confirmBox('删除对话','将从本机移除本段对话，已保存的行程会保留。','deleteChatYes',i,'删除');
    case 'deleteChatYes':return act(()=>db.chats.splice(+i,1),'已删除对话');
    case 'copyMsg':Host.copy(chat.items[i].text);return toast('已复制');
    case 'viewTrip':tab='detail';return render(true);
    case 'chatSpot':{
      const [k,n,j]=i.split('_'),plan=chat.items[k].plan;
      return searchSheet(plan.days[n].places[j],'',plan.city);
    }
    case 'createSuggestion':{
      const plan=chat.items[i].plan;
      return show(plan.name,field('begin','出发日期',J.dateAt(),'date')+'<p>将另存为 '+plan.days.length+' 天的新计划，已有计划不变。每站计划停留 60 分钟，可调整。请在高德逐一核实位置。</p>',okBtn('applySuggestion','创建并查看',i));
    }
    case 'applySuggestion':{
      const p=chat.items[i].plan,dt=val('begin');
      requireThat(dt&&dt>='1900-01-01'&&dt<='9998-12-31','请选择日期。');
      act(()=>{
        const t=J.trip(p.name,p.city,dt,p.days.length);
        p.days.forEach((d,n)=>d.places.forEach(name=>append(t.days[n].draft,unknown(name,'ai',p.city))));
        db.trips.unshift(t);db.active=t.uid;db.day=0;tab='detail';chat.trip=t.uid;
      },'已创建计划，建议核对地点',true,true);return;
    }
  }
}
