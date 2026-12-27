'use strict';
const Reminders=(()=>{
  const leads=[0,5,10,15,20,30,45,60,90,120,180].map(n=>[n,n===0?'准点':n%60?'提前 '+n+' 分钟':'提前 '+n/60+' 小时']);
  function state(){
    try{
      const s=JSON.parse(Host.alertState());
      if(Array.isArray(s.upcoming)&&Array.isArray(s.history))return s;
    }catch{}
    return {disabled:true,upcoming:[],history:[],count:0,leave:30,reserve:15};
  }
  function forecast(city){
    try{
      const x=JSON.parse(Host.localWeather(city));
      return x?.days?.length?x:null;
    }catch{return null;}
  }
  const enabled=s=>s.depart||s.booking||s.weather;
  const formatTime=ms=>{
    const d=new Date(ms),pad=x=>String(x).padStart(2,'0');
    return (d.getMonth()+1)+'月'+d.getDate()+'日 '+pad(d.getHours())+':'+pad(d.getMinutes());
  };
  const find=id=>db.trips.find(t=>t.uid===id&&!t.trash);
  function description(s){
    if(s.disabled)return '请在新版安卓应用中设置';
    if(!enabled(s))return '未开启 · 可按需选择';
    if(!s.allowed)return '待允许系统通知';
    if((s.booking||s.depart)&&!s.clockOK||s.weather&&!s.weatherOK)return '部分通知类别已关闭';
    return [s.depart?'出发':'',s.booking?'预约':'',s.weather?'天气变化':''].filter(Boolean).join(' · ')+' 已开启';
  }
  function permission(s){
    if(s.disabled)return '<p>安卓提醒服务不可用。</p>';
    if(!s.allowed)return `<div class="warn">${s.api>=33?'尚未获得通知权限。':'系统通知未开启。'}请先开启手机通知。
      ${btn(s.api>=33&&!s.asked?'ntGrant':'ntChannel','开启系统通知','bell','mini light')}</div>`;
    if(!s.weatherOK||!s.clockOK)return `<div class="warn">${!s.clockOK?'出发和预约':'天气'}通知类别已关闭。${btn('ntChannel','检查通知设置','settings','mini light')}</div>`;
    return '';
  }
  function settings(keepDraft=false){
    const s=state(), scroll=keepDraft?$('sheet').querySelector('.scroll').scrollTop:0;
    if(keepDraft) {
      // Returning from Android settings must refresh access without losing unsaved edits.
      for(const key of ['depart','booking','weather'])s[key]=$('nt_'+key).checked;
      for(const key of ['leave','reserve'])s[key]=num('nt_'+key);
    }
    const toggle=(key,title,body)=>`<label class="toggleRow"><span class="expand"><b>${title}</b><small>${body}</small></span><input type="checkbox" role="switch" id="nt_${key}" ${s[key]?'checked':''}></label>`;
    show('出行提醒',`<div class="ntConfig">
      <p class="hint">按手机时区 ${h(s.zone||'')} 安排。跨时区旅行请核对票面时间。</p>
      ${enabled(s)||s.asked?permission(s):''}
      ${toggle('depart','出发提醒','当天出发时间、火车、航班和其他交通。')}
      ${select('nt_leave','出发前多久提醒',leads,s.leave)}
      ${toggle('booking','预约提醒','指定时间的地点、门票、酒店入住退房、用餐等。另选的核对日在上午 9 点提醒。')}
      ${select('nt_reserve','预约前多久提醒',leads,s.reserve)}
      ${toggle('weather','天气变化提醒','临近出发时，约每 4 小时联网向高德查询行程城市，关注今天至未来 3 天。首次重要天气、天气转变、温差达 5°C 或白天风力升至 6 级时提醒。')}
      <p class="hint">仅检查已保存的行程城市。会消耗高德接口额度，不读取定位或发送订单，不在后台调用 AI。</p>
      <div class="ntAccess">${icon('clock',21)}<div class="expand"><b>${s.exact?'可使用精确闹钟':'系统按可用时间提醒'}</b>
      <small>${!s.exact?'如需更准时，可开启「闹钟和提醒」。':''}省电限制、强行停止和网络异常可能导致延迟或漏报。重要出行请另设闹钟。</small></div>
      ${!s.exact&&s.api>=31?btn('ntExact','去设置','','tint mini'):''}</div>
      ${s.allowed?btn('ntChannel','系统通知类别','settings','plain mini'):''}
      </div>`,s.disabled?btn('close','关闭'):btn('close','取消')+okBtn('ntSave','保存提醒'));
    if(keepDraft)$('sheet').querySelector('.scroll').scrollTop=scroll;
  }
  function view(){
    const s=state(),due=db.trips.filter(t=>!t.trash).flatMap(t=>Ledger.reminders(t).map(o=>row('orderReminder',o.name+' · '+t.name,'date',o.date+' '+o.time,t.uid)));
    const tasks=db.trips.filter(t=>!t.trash&&t.tasks.some(k=>!k.done));
    const reminders=(items,past)=>items.filter(e=>find(e.trip)).map(e=>{
      const t=find(e.trip),o=t.orders?.find(o=>o.id===e.order);
      const title=e.label+(o?' · '+o.name:'');
      const note=past?e.detail+' · '+formatTime(e.sent)+' 已发':formatTime(e.at)+' 提醒 · '+e.time+' 开始';
      return row('ntView',title,e.type==='weather'?'cloud':e.type==='booking'?'ticket':'clock',t.name+' · '+note,JSON.stringify([e.trip,e.date,e.order||'',e.type]));
    }).join('');
    const soon=reminders(s.upcoming,false),history=reminders(s.history,true);
    return `<section class="single notifications">
      <div class="card ntLead"><div class="between"><h2>${enabled(s)?'提醒已设置':'想在哪里收到提醒？'}</h2>${icon('bell',24)}</div>
      <p>${h(description(s))}</p>${btn('ntSettings',enabled(s)?'调整提醒':'设置提醒','settings','primary mini')}
      ${enabled(s)?permission(s):''}
      ${s.error?'<p class="warn">'+h(s.error)+'</p>':''}</div>
      ${s.weather?`<div class="card menu">${row('ntRefresh','天气检查','cloud',(s.status||'等待系统调度')+(s.last?' · '+formatTime(s.last):'')+' · 点击刷新状态')}</div>`:''}
      <div class="between"><h3>即将提醒 · ${Number(s.count)}</h3>${btn('ntRefresh','刷新','history','plain mini')}</div>
      <div class="card menu">${soon||'<p class="hint">暂无定时提醒。为地点填写预约时间，或在订单中补充出发时间。</p>'}
      ${s.count>32?'<small>显示最近 32 项</small>':''}
      <small>${s.count?(s.allowed&&s.clockOK?(s.effectiveExact?'精确闹钟':'系统弹性调度'):'待开启系统通知')+' · '+h(s.zone):''}</small></div>
      ${tasks.length||due.length?`<h3>行前待办</h3><div class="card menu">${due.join('')+tasks.map(t=>row('taskList',t.name,'list',t.tasks.filter(k=>!k.done).map(k=>k.name).join('、'),t.uid)).join('')}</div>`:''}
      ${history?`<div class="between"><h3>提醒记录</h3>${btn('ntClear','清空','delete','mini plain')}</div><div class="card menu">${history}</div>`:''}
      <div class="duo">${btn('ordScan','识别订单','scan','tint grow')+btn('bag','行前清单','list','light grow')}</div>
    </section>`;
  }
  function open(e){
    if(!db)return;
    const t=find(e.trip);
    if(!t){close();previous='plan';tab='inbox';render(true);return toast('提醒已过期或行程已移除。');}
    const n=t.days.findIndex((d,k)=>J.dateAt(t.date,k)===e.date);
    act(()=>{db.active=t.uid;db.day=Math.max(0,n);tab='detail';},'',true,true);
    if(e.order&&t.orders?.some(o=>o.id===e.order))return Orders.open(t.uid,e.order);
    if(n<0)return toast('行程日期已调整，请核对最新安排。');
    if(e.type==='weather')return Advisor.open();
  }
  function event(type,payload){
    if(type==='openReminder')return open(JSON.parse(payload));
    if(type==='alertsError')return toast(payload||'无法保存提醒设置。');
    if(type==='alertsChanged'&&$('nt_depart'))return settings(true);
    if(type==='alertsSaved'){close();toast('提醒设置已保存');}
    if(['inbox','settings','plan','mine','detail'].includes(tab)&&$('overlay').hidden)render();
  }
  function action(a,i){
    const call=(verb,data='')=>Host.alertAction(verb,data);
    switch(a){
      case 'ntSettings':return settings();
      case 'ntSave':return call('save',JSON.stringify({depart:$('nt_depart').checked,booking:$('nt_booking').checked,
        weather:$('nt_weather').checked,leave:num('nt_leave'),reserve:num('nt_reserve')}));
      case 'ntGrant':return call('permission');
      case 'ntChannel':return call('notifications');
      case 'ntExact':return call('exact');
      case 'ntRefresh':return render();
      case 'ntClear':return confirmBox('清空提醒记录','移除已发的提醒及通知栏记录。不会取消将来的提醒。','ntClearYes','','清空');
      case 'ntClearYes':close();return call('clear');
      case 'ntView':{const [trip,date,order,type]=JSON.parse(i);return open({trip,date,order,type});}
    }
  }
  return {state,forecast,view,action,event,description};
})();
