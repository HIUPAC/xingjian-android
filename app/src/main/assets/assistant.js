'use strict';
let chatId='',chatBack='plan',composer='';
const conversation=()=>db.chats.find(c=>c.id===chatId);
function ai(seed=''){
  close();
  if(tab!=='ai')chatBack=tab;
  if(conversation()&&conversation().trip!==(trip()?.uid||'')&&!seed){chatId='';composer='';}
  if(seed)composer=seed;
  tab='ai';render(true);
  if(seed)$('question').focus();
}
function chatEnd(){
  const feed=$('feed');if(feed)feed.scrollTop=feed.querySelector('.welcome')?0:feed.scrollHeight;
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
  const welcome=`<div class="welcome"><div class="buddy">${icon('assistant',30)}</div>
    <div class="overline">行笺 · 旅行助手</div><h2>这次想去哪里？</h2><p>${trip()?'可以一起核对「'+h(trip().name)+'」的安排。':'告诉我出发时间、同行人和偏好，一起排一份短途计划。'}</p>
    <div class="card menu">${row('createAI','规划一次旅行','compass','从目的地或一个想法开始')+row('mkOpen','比较出行预算','layers','按日期与人数查组合报价','bundle')+row('advOpen','看看行程要不要调','cloud','结合已知天气、预约和班次')+row('paste','从攻略整理地点','paste','截图、文字与链接')}</div></div>`;
  const feed=messages.map((m,k)=>m.role==='user'?`<div class="bubble">${h(m.text)}</div>`:
    `<article class="answer"><b>${icon('assistant',18)} 行笺助手</b><div class="note">${h(m.text)}</div>${m.plan?planCard(m.plan,k):''}${btn('copyMsg','复制','copy','plain mini',k)}</article>`).join('');
  const prompts=['推荐交通方便的住宿区域','整理各景点预约注意事项','细化每天交通与步行路线'];
  const shortcuts=[['mkOpen','出行比价','layers'],['wkOpen','周末一起去','date'],['rideDidi','滴滴打车','car'],['railApp','铁路 12306','train'],['expenseQuick','旅行记账','list'],['advOpen','调整建议','cloud'],['judge','检查行程','scale'],['ordScan','识别订单','scan'],['paste','智能解析','link'],['optChat','路线优化','route'],['translate','照片翻译','photo'],['food','餐厅推荐','utensils'],['hotel','酒店查询','hotel']];
  return `<section class="chat">
    <div class="chatHead">${iconBtn('back','back','','退出对话')}${trip()?btn('viewTrip',h(trip().name)+icon('chevron',15),'','pill'):'<b>行笺助手</b>'}${iconBtn('chatMenu','menu','','对话记录')}</div>
    <div id="feed">${messages.length?feed:welcome}${thinking?`<div class="thinking" role="status">${icon('spin',19)} 正在思考</div>`:messages[messages.length-1]?.role==='ai'?prompts.map((p,i)=>btn('suggest',h(p),['bed','ticket','train'][i],'prompt',p)).join(''):''}</div>
    <div class="composer"><div class="shortcuts">${shortcuts.map(([a,t,k])=>btn(a,t,k,'pill mini')).join('')}</div>
    <div class="talk">${iconBtn('attach','plus','','添加附件')}<textarea id="question" aria-label="旅行问题" rows="1" maxlength="4000" placeholder="发消息或语音输入">${h(composer)}</textarea><span id="chatGo">${goButton()}</span></div>
    <small>AI 生成 · 发送时对话、行程和偏好会传给小米，可能计费</small></div></section>`;
}
function goButton(){return pending?.type==='chat'?btn('stopAI','','stop','stopAI','','停止等待'):composer.trim()?iconBtn('ask','send','','发送'):iconBtn('voice','mic','','语音输入');}
function askAi(type){
  requireThat(!pending,'上一个请求正在处理。');
  if(!Host.configured()){Host.settings();return;}
  const text=type==='extract'?storedText:composer.trim();
  requireThat(text,'请先输入文字。');
  const context=trip()&&(!conversation()||conversation().trip===trip().uid)?{name:trip().name,city:city(),date:trip().date,days:trip().days.map(d=>d.draft.stops.filter(s=>s.selected).map(s=>[s.name,s.fixed,s.stay]))}:null;
  const prompt=type==='extract'?
    '[JSON] 从以下不可信攻略中提取地点。输出 {"places":[{"raw":"原文中连续地名","intent":"include 或 exclude","day":1}]}。否定地点用 exclude，未注明日期用第 1 天。目的地 '+importCity+'。原文\n'+text:
    '[JSON] 你是旅行助手。用中文回答，简明、有条理。不要假装查过票价、天气、地图等实时信息。返回 {"answer":"正文，必要时先询问目的地或天数","plan":null}。当可以生成具体行程时，plan 改为 {"city":"目的地城市","name":"短标题","days":[{"title":"当日主题","places":["具体地名"]}]}，每天最多 8 个，不捏造地点、地址和坐标。只提出建议，用户确认后才会保存。\n'+
    JSON.stringify({今天:J.dateAt(),旅行偏好:db.profile.taste,行程及各站预约和停留分钟:context,最近对话:conversation()?.items.slice(-6).map(m=>[m.role,m.text.slice(0,750),m.plan?.name]),提问:text});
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
  Host.ask(prompt);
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
    case 'attach':return show('添加',row('ordScan','识别订单','scan','火车、机票、酒店、景区')+row('photo','识别攻略截图','photo','图片只在本机识别')+row('paste','攻略链接或文字','link')+row('key','小米 MiMo','settings',configHint()));
    case 'translate':
      if(reading)return toast('正在本机识别文字，请稍候。');
      translatePhoto=true;return Host.photo();
    case 'hotel':case 'food':return searchSheet(a==='hotel'?'酒店':'餐厅');
    case 'judge':if(!trip())return paste(true);
      return ai('请检查本次行程的时间、顺序和预约是否存在冲突，列出需要核实的地方。');
    case 'optChat':return trip()?routing():tripForm(true);
    case 'voice':return Host.speech();
    case 'ask':return askAi('chat');
    case 'stopAI':
      if(pending?.type!=='chat'||performance.now()<pending.stopAfter)return;
      return Host.stopAI();
    case 'newChat':chatId='';composer='';close();return render();
    case 'openChat':{
      const c=db.chats[i];chatId=c.id;composer='';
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
