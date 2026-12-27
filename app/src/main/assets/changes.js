'use strict';
// 周末行程临时调整。方案全部在副本上试排，只有最后确认才替换当前日草稿。
const Changes=(()=>{
  const titles={delay:'交通延误',cancel:'预约取消',weather:'天气变化'};
  const stops=q=>q.stops.filter(s=>s.selected);
  const mins=t=>+t.slice(0,2)*60 + +t.slice(3);
  const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
  const context=()=>JSON.stringify([trip()?.uid,db.day,date(db.day),city()]);
  const checkDay=()=>requireThat(day(),'请先选择行程和日期。');
  const name=(q,id)=>by(q,id)?.name||'';
  const labels=q=>stops(q).map(s=>s.name).join(' → ');
  let review, undo, forecast;

  // 只在有准确方向与用时的情况下分析原顺序。无法比较的预约不推测迟到分钟数。
  function scan(q,order=stops(q)){
    const issues=[],missing=[],missed=[];
    let at=mins(q.start),prev='origin',label=q.origin?'起点':'';
    function move(id,to){
      const n=q.legs[prev+'>'+id];
      if(n==null){
        missing.push(label+' → '+to);
        at=null;
      }else if(at!==null)at+=n;
    }
    for(const s of order){
      if(prev!=='origin'||label)move(s.id,s.name);
      if(s.fixed){
        const when=mins(s.fixed);
        if(at!==null&&at>when){
          issues.push(s.name+' 的 '+s.fixed+' 预约将迟到 '+(at-when)+' 分钟');
          missed.push(s.id);
        }
        if(when<mins(s.open)||when+s.stay>mins(s.close))issues.push(s.name+' 的预约超出开放时段');
        if(at!==null)at=Math.max(at,when);
      }
      if(at!==null){
        at=Math.max(at,mins(s.open))+s.stay;
        if(at>mins(s.close)&&!s.fixed)issues.push(s.name+' 超出开放时段 '+(at-mins(s.close))+' 分钟');
      }
      prev=s.id;label=s.name;
    }
    if(q.destination&&order.length)move('destination','终点');
    if(at!==null&&at>mins(q.end))issues.push('比最晚抵达时间晚 '+(at-mins(q.end))+' 分钟');
    return {issues,missing,missed};
  }

  function compute(q,form){
    const picks=stops(q);
    requireThat(picks.length>0&&picks.length<=8,'请先在当天勾选 1 到 8 站。');
    const base=J.planOf(q);
    // 正式路线可能经自动排序，途中变更要沿用实际站序。
    const ordered=base.ok&&!base.skipped.length?base.timeline.map(r=>by(q,r.id)):picks;
    const list=[],next=J.copy(q);
    let impact=[],anchor=-1,segment='',event='';
    const add=(title,summary,candidate,details=[])=>{
      const selected=stops(candidate);
      const p=selected.length?J.planOf(candidate):{ok:false,error:'当天没有选中的地点，可另选或保留空档。'};
      const probe=scan(candidate);
      const notes=[...details];
      if(!p.ok&&selected.length)notes.push(p.error);
      if(p.ok)for(const skipped of p.skipped)notes.push(name(candidate,skipped.id)+' 未排入。'+skipped.reason);
      if((!p.ok||p.skipped.length)&&probe.missing.length)notes.push('原顺序待核对用时 · '+probe.missing.join('、'));
      // 途中延误不能让优化器自动删除已走过的路段或当下无法跳过的受阻路段。
      const rewritesPast=anchor>=0&&p.ok&&ordered.slice(0,anchor+1).some((s,n)=>p.timeline[n]?.id!==s.id);
      if(rewritesPast){
        p.ok=false;notes.unshift('试排跳过了当前或已经过的站点，需手动调整。');
      }
      const changeable=!rewritesPast&&(!selected.length||p.ok||probe.missing.length>0);
      list.push({title,summary,q:candidate,p,notes,changeable,segment});
    };
    if(form.type==='delay'){
      const n=Number(form.delay);
      requireThat(Number.isInteger(n)&&n>=1&&n<=1439,'请输入 1 到 1439 之间的延误分钟数。');
      event='延误 '+n+' 分钟';
      if(form.leg){
        anchor=ordered.findIndex(s=>s.id===form.leg);
        requireThat(anchor>=0&&(anchor>0||q.origin),'请重新选择延误路段。');
        const prev=ordered[anchor-1],dest=ordered[anchor];
        const key=(prev?.id||'origin')+'>'+dest.id;
        requireThat(q.legs[key]!=null,'该段缺少原用时，请先核对交通。');
        requireThat(q.legs[key]+n<1440,'该段用时已跨天，请分日调整。');
        segment=(prev?.name||q.origin)+' → '+dest.name+' · '+q.legs[key]+' → '+(q.legs[key]+n)+' 分钟，改为手填';
        next.legs[key]+=n;delete next.routes[key];
        next.stops=J.copy(ordered.concat(q.stops.filter(s=>!s.selected)));
        next.keepOrder=true;
      }else{
        requireThat(mins(q.start)+n<mins(q.end),'推迟后已超过当天时段，请先调整最晚抵达时间。');
        next.start=clock(mins(q.start)+n);
        segment='出发 '+q.start+' → '+next.start;
      }
      const path=ordered.map(s=>by(next,s.id)),probe=scan(next,path);
      impact=probe.issues.concat(probe.missing.map(x=>'用时未确认 · '+x));
      add('按原时限返程','沿用停留时长，最晚 '+q.end+' 抵达',next);
      const shorter=J.copy(next),reduced=[];
      let left=n;
      // 只缩短尚未游览且没有固定预约的站点，优先压缩低优先级，最多缩短一半。
      for(const s of path.slice(Math.max(0,anchor)).filter(s=>!s.fixed).sort((a,b)=>a.priority-b.priority)){
        const cut=Math.min(left,Math.floor(s.stay/2));
        if(cut>0){
          by(shorter,s.id).stay-=cut;left-=cut;
          reduced.push(s.name+' · '+s.stay+' → '+(s.stay-cut)+' 分钟');
        }
      }
      if(reduced.length)add('缩短自由游览','共节省 '+(n-left)+' 分钟停留，保留预约时长',shorter,reduced);
      if(mins(q.end)<1439){
        const later=J.copy(next);later.end=clock(Math.min(1439,mins(q.end)+n));
        add('放宽返程时限','最晚抵达 '+q.end+' → '+later.end,later,['请先核对末班车和返程订单。']);
      }
      const rest=path.slice(Math.max(0,anchor));
      const missed=rest.filter(s=>probe.missed.includes(s.id));
      if(missed.length){
        const pause=J.copy(next);
        for(const s of missed)by(pause,s.id).fixed=null;
        add('保留地点待改约','解除已错过的预约时段',pause,
          missed.map(s=>s.name+' · 原定 '+s.fixed+'，请自行联系商家改约后再前往。'));
      }
      if(list.length<2||!list[0].p.ok){
        const future=path.slice(Math.max(0,anchor+1));
        const problem=future.find(s=>probe.missed.includes(s.id))||
          future.filter(s=>!s.fixed).sort((a,b)=>a.priority-b.priority)[0];
        if(problem){
          const paused=J.copy(next);by(paused,problem.id).selected=false;
          add('暂缓一站','暂不安排'+problem.name,paused,[problem.fixed?'预约仍保留，请自行联系商家。':'地点仍在候选清单。']);
        }else if(list.length<2){
          const early=J.copy(next);
          early.end=clock(Math.max(mins(early.start)+1,mins(early.end)-n));
          add('预留返程时间','计划提前结束，最晚 '+early.end+' 抵达',early);
        }
      }
    }else{
      requireThat(['cancel','weather'].includes(form.type),'请选择变更原因。');
      const s=by(q,form.stop);
      requireThat(s?.selected,'请选择受影响的地点。');
      event=titles[form.type]+' · '+s.name;
      if(form.type==='cancel'){
        by(next,s.id).fixed=null;
        impact.push(s.fixed?'按你提供的情况，移除 '+s.fixed+' 预约时间。':'该站未登记固定时间，按你提供的情况暂缓游览。');
      }else impact.push('按你选择的天气影响调整本站，请核对当地开放情况。');
      const drop=J.copy(next);by(drop,s.id).selected=false;
      add('跳过这一站','暂不安排'+s.name+'，保留在候选清单',drop);
      if(form.backup){
        const b=form.backup;
        requireThat(!picks.some(x=>x.id===b.id||x.poi&&x.poi===b.poi),'替换地点已在当天安排中。');
        const swap=J.copy(drop),existing=by(swap,b.id);
        requireThat(existing||swap.stops.length<120,'当天候选已满，请先移除不用的地点。');
        if(existing)swap.stops.splice(swap.stops.indexOf(existing),1);
        const chosen=J.copy(existing||b);
        if(!existing){chosen.fixed=null;chosen.note='';}
        chosen.selected=true;
        swap.stops.splice(swap.stops.findIndex(x=>x.id===s.id),0,chosen);
        add('换个去处',s.name+' → '+b.name,swap,[chosen.fixed?'保留备选站 '+chosen.fixed+' 的预约时间。':'替换站没有固定预约，出发前请核对入场要求。']);
      }
      if(form.type==='cancel'){
        if(form.newTime){
          requireThat(/^([01]\d|2[0-3]):[0-5]\d$/.test(form.newTime)&&form.newTime!==s.fixed,'请填写不同的改约时间。');
          by(next,s.id).fixed=form.newTime;
          add('改用新预约时间','将'+s.name+'改至 '+form.newTime,next,['仅修改本机记录，请确认新预约已生效。']);
        }else add('保留地点待改约','解除固定时段，先看可用空档',next,['仍须自行重新预约，试排时间不代表可以入场。']);
      }else{
        const stay=Math.max(1,Math.floor(s.stay/2));
        by(next,s.id).stay=stay;
        add('缩短受影响站点',s.name+' 停留 '+s.stay+' → '+stay+' 分钟',next,['仅在场地允许时考虑此方案。']);
      }
    }
    return {event,base,list,impact,segment};
  }

  function forecastFor(data,iso,now=Date.now()){
    const stamp=String(data?.reportTime||'');
    const when=/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d)?$/.test(stamp)?Date.parse(stamp.replace(' ','T')+'+08:00'):NaN;
    if(!Number.isFinite(when)||now-when>86400000||when-now>3600000)
      return {error:'预报时间已过期或无法核验，请检查手机时间并稍后再查。'};
    const days=Array.isArray(data.days)?data.days:[];
    const row=days.find(d=>d.date===iso);
    if(!row)return {error:iso+' 不在本次预报内。请在临近出发时重新查询。'};
    return {row};
  }
  const cached=()=>{
    const query=forecast&&forecast.key===context()&&Date.now()-forecast.at<1800000&&Date.now()>=forecast.at&&forecastFor(forecast.data,date(db.day)).row?forecast.data:null;
    const saved=typeof Reminders==='undefined'?null:Reminders.forecast(city());
    if(!saved||!forecastFor(saved,date(db.day)).row)return query;
    if(query&&(forecast.scope||query.reportTime>=saved.reportTime))return query;
    return saved;
  };
  function weatherCard(data){
    const {row:d,error}=forecastFor(data,date(db.day));
    if(!d)return '<p class="warn">'+h(error)+'</p>';
    const wind=[d.dayWind&&d.dayWind+'风',d.dayPower&&d.dayPower+'级'].filter(Boolean).join(' ');
    return `<article class="chgForecast"><div class="between"><b>${h(data.city)}</b><span>${h(d.date)}</span></div>
      <div class="chgTemps">${[['白天',d.dayWeather,d.dayTemp],['夜间',d.nightWeather,d.nightTemp]].map(([period,state,n])=>
        `<div><span>${period} · ${h(state)}</span><strong>${h(n)}°</strong></div>`).join('')}</div>
      ${wind?'<small>白天 · '+h(wind)+'</small>':''}<small>高德天气 · ${h(data.reportTime)} 发布</small></article>`;
  }
  function weather(){
    checkDay();
    const seen=new Set(),choices=[['',city()+' · 行程城市']];
    for(const s of stops(draft()))if(s.source==='amap'&&/^\d{6}$/.test(s.adcode)&&!seen.has(s.adcode)){
      seen.add(s.adcode);choices.push([s.adcode,s.name+' 所在区县']);
    }
    const last=cached();
    show('出行天气',`<section class="chg"><p>第 ${db.day+1} 天 · ${h(date(db.day))}</p>
      ${select('chgScope','查询范围',choices,last&&last===forecast?.data?forecast.scope:'')}
      <div id="chgForecast" aria-live="polite">${last?weatherCard(last):''}</div>
      ${btn('advOpen','结合天气与订单分析','spark','tint full')}
      <p class="hint">仅向高德提交所选城市或行政区编码，使用高德查询额度。远期行程可能暂无预报。</p>
      ${Host.hasMap()?'':btn('mapKey','配置高德地图','settings','tint full')}</section>`,
      btn('chgRain','调整行程')+okBtn('chgFetch',last?'更新预报':'查询高德天气'));
    $('chgScope').onchange=()=>{$('chgForecast').textContent='';};
  }
  async function fetchWeather(el){
    if(!Host.hasMap())return Host.mapSettings();
    const root=$('chgForecast'),scope=$('chgScope'),adcode=scope.value,key=context();
    if(el.disabled)return;
    el.disabled=scope.disabled=true;
    root.textContent='正在查询高德天气…';
    try{
      const data=await request({op:'weather',city:city(),adcode});
      if(!root.isConnected||key!==context())return;
      forecast={key,scope:adcode,data,at:Date.now()};
      root.innerHTML=weatherCard(data);
      el.textContent='更新预报';
    }catch(e){if(root.isConnected)root.textContent=e.message||'无法获取预报，请稍后重试。';}
    finally{el.disabled=scope.disabled=false;}
  }

  function canUndo(){
    return undo&&undo.key===context()&&undo.after===JSON.stringify(day());
  }
  function orderInfo(){
    const orders=Ledger.ordersOn(trip(),date(db.day));
    if(!orders.length)return '';
    return `<aside class="chgLocal"><b>当天有 ${orders.length} 项订单待核对</b>${orders.map(o=>`<small>${h(o.time||'时间待定')} · ${h(o.name)}</small>`).join('')}
      <small>分享不含订单详情。AI 分析只使用订单类型、状态和时刻，不改签、不退订、不付款。</small></aside>`;
  }
  const legOptions=q=>{
    const p=J.planOf(q),ordered=p.ok&&!p.skipped.length?p.timeline.map(x=>by(q,x.id)):stops(q);
    return [['','出发前 · 整体推迟'],...ordered.flatMap((s,i)=>{
      const prev=ordered[i-1],origin=prev?.name||q.origin;
      const n=q.legs[(prev?.id||'origin')+'>'+s.id];
      return origin&&n!=null?[[s.id,origin+' → '+s.name+'（原 '+n+' 分钟）']]:[];
    })];
  };
  function alternatives(q){
    const items=q.stops.filter(s=>!s.selected).map(s=>({s,source:'候选'}));
    const taken=new Set(q.stops.map(s=>s.id)),pois=new Set(q.stops.map(s=>s.poi).filter(Boolean));
    for(const s of db.favorites)if(!taken.has(s.id)&&(!s.poi||!pois.has(s.poi))){
      items.push({s,source:'收藏'});taken.add(s.id);if(s.poi)pois.add(s.poi);
    }
    return items;
  }
  function open(type='delay',form={}){
    checkDay();
    const q=draft(),picks=stops(q),last=cached();
    const undoBtn=canUndo()?btn('chgUndoAsk','撤销上次调整','history','plain mini'):'';
    if(!picks.length)return show('临时变更',`<p>第 ${db.day+1} 天还没有选中地点。请先选择当天想去的地方。</p>${undoBtn}`,btn('close','返回')+okBtn('add','添加地点'));
    const backups=alternatives(q);
    const target=form.stop||picks.find(s=>type==='cancel'&&s.fixed)?.id||picks[0].id;
    const fields=type==='delay'?
      select('chgLeg','延误路段',legOptions(q),form.leg||'')+field('chgDelay','比原计划晚多少分钟',form.delay||'','number','inputmode="numeric" min="1" max="1439" placeholder="请输入分钟数"')+
      '<p class="hint">只列出已知用时的路段。选择途中延误，将锁定站序并把该段更新为手填用时。</p>':
      select('chgStop','受影响的地点',picks.map(s=>[s.id,s.name+(s.fixed?' · '+s.fixed+' 预约':'')]),target)+
      (type==='cancel'?time('chgTime','已改约时间（选填）',form.newTime||''):'')+
      (backups.length?select('chgBackup','替换地点（选填）',[['','暂不替换'],...backups.map(({s,source})=>[s.id,source+' · '+s.name+(s.city?' · '+s.city:'')])],form.backup?.id||''):'<p class="hint">提前收藏地点或保留未勾选的候选站，便可在这里替换。</p>');
    show('临时变更',`<section class="chg" id="chgForm"><div class="between"><small>第 ${db.day+1} 天 · ${h(date(db.day))} · ${q.start}–${q.end}</small>${undoBtn}</div>
      <div class="segments">${Object.entries(titles).map(([k,v])=>btn('chgType',v,'','segment '+(type===k?'on':''),k)).join('')}</div>
      ${type==='weather'?(last?weatherCard(last):'')+btn('chgWeather',last?'查看天气详情':'查询高德天气','compass','tint full'):''}
      ${fields}${orderInfo()}</section>`,btn('close','返回')+okBtn('chgAnalyze','比较调整方案',type));
    review={key:context(),rev:db.rev,backups};
  }
  function fresh(){
    requireThat(review&&review.key===context()&&review.rev===db.rev,'行程已变化，请重新分析。');
  }
  function analyze(type){
    fresh();
    const value=id=>$(id)?val(id):'';
    const form={type,leg:value('chgLeg'),delay:value('chgDelay'),stop:value('chgStop'),
      newTime:value('chgTime'),backup:review.backups.find(x=>x.s.id===value('chgBackup'))?.s};
    const result=compute(draft(),form);
    review={...review,result,form};
    compare();
  }
  function status(choice){
    if(choice.conflict)return '订单冲突';
    if(!stops(choice.q).length)return '当天留空';
    return choice.p.ok?(choice.p.skipped.length?'部分可行':'可排入'):'待调整';
  }
  function route(choice){
    const p=choice.p;
    if(!p.ok)return '<p>'+h(p.error||choice.notes[0])+'</p>';
    return `<p>${p.timeline.length} 站 · 在途 ${p.travelTotal} 分钟 · ${p.returnAt} 抵达</p>
      <small>${p.timeline.map(r=>h(name(choice.q,r.id))).join(' → ')}</small>${p.skipped.length?'<small>未排入 · '+p.skipped.map(r=>h(name(choice.q,r.id))).join('、')+'</small>':''}`;
  }
  function compare(){
    fresh();
    const {event,base,list,impact,segment}=review.result;
    show('比较调整方案',`<section class="chg"><h3>${h(event)}</h3>
      <p>${base.ok?'调整前 · '+base.timeline.length+' 站 · '+base.returnAt+' 抵达':'原草稿 · '+h(base.error)}</p>
      ${segment?'<b>'+h(segment)+'</b>':''}
      ${impact.length?`<div class="chgAlert">${review.form.type==='delay'?'<b>按原顺序走完所选地点</b>':''}${impact.map(x=>'<small>'+h(x)+'</small>').join('')}</div>`:''}
      ${list.map((opt,i)=>`<button class="chgOption" data-a="chgReview" data-i="${i}"><span class="between"><b>${h(opt.title)}</b><em class="${opt.p.ok&&!opt.p.skipped.length&&!opt.conflict?'chgGood':''}">${status(opt)}</em></span>
        <small>${h(opt.summary)}</small>${route(opt)}<span class="chgMore">查看差异 ${icon('chevron',15)}</span></button>`).join('')}
      ${orderInfo()}<p class="hint">用已保存的分段用时试排，交通与开放状态仍需核实。未确认前不改变行程。</p></section>`,
      btn('chgEdit',review.form.type==='advice'?'返回评估':'重填情况')+okBtn('chgAsk','让 AI 分析'));
  }
  function inspect(i){
    fresh();
    const choice=review.result.list[i],{title,summary,q,p,notes,segment}=choice;
    review.pick=i;
    const detail=p.ok?p.timeline.map(r=>`<div class="chgPoint"><time>${r.start}–${r.leave}</time><b>${h(name(q,r.id))}</b></div>`).join('')+
      '<p>预计 '+p.returnAt+' 抵达 · 最晚 '+q.end+'</p>':'<p>'+h(labels(q)||'未安排地点')+'</p>';
    show(title,`<section class="chg"><small>第 ${db.day+1} 天 · ${h(date(db.day))}</small>
      <div class="chgAlert"><b>${h(summary)}</b>${segment?'<small>'+h(segment)+'</small>':''}${notes.map(x=>'<small>'+h(x)+'</small>').join('')}</div>
      <small>调整前 · 所选地点</small><p>${h(labels(draft()))}</p>
      <small>调整后 · ${status(choice)}</small>${detail}${orderInfo()}
      <p class="hint">仅更新本机草稿。原正式版本保留，不处理订单或发送消息。${!p.ok?'须核对地点和用时才能保存正式路线。':''}</p></section>`,
      btn('chgCompare','返回比较')+(choice.changeable?okBtn('chgApply','确认改草稿',i):okBtn('chgEdit','重填情况')));
  }

  // 只使用变更事件和地点名称、时间。不拼接备注、订单、成员或可识别的个人字段。
  function sharedSummary(event,choice,iso){
    const {q,p,summary}=choice;
    const places=p.ok?p.timeline.map(r=>r.start+' '+name(q,r.id)).join(' → '):labels(q)||'暂未安排';
    return [iso+' · 调整草稿',event,summary,q.start+' 出发',places,
      p.ok?'预计 '+p.returnAt+' 抵达':'用时及路线待核对',
      p.ok&&p.skipped.length?'未排入 · '+p.skipped.map(r=>name(q,r.id)).join('、'):'',
      '请确认预约、返程及开放时间。'].filter(Boolean).join('\n');
  }
  function ask(){
    fresh();
    return review.form.type==='advice'?Advisor.open(null,review.result.margin):Advisor.open(review.result);
  }
  function stage(result){
    checkDay();
    review={key:context(),rev:db.rev,result,form:{type:'advice'}};
  }
  function apply(i){
    fresh();
    const choice=review.result.list[i];
    requireThat(review.pick===i&&choice?.changeable,'请先查看可调整的方案。');
    const before=J.copy(draft()),dirty=day().dirty,key=review.key,
      text=sharedSummary(review.result.event,choice,date(db.day));
    act(()=>{day().draft=J.copy(choice.q);day().dirty=true;tab='detail';},'',true,true);
    undo={key,before,dirty,after:JSON.stringify(day()),text};
    review=null;
    show('草稿已更新',`<section class="chg"><p>本机草稿已调整。尚未通知同伴，原订单和正式行程保持不变。</p>
      ${row('chgShare','通知同伴','share','先核对分享文字，再选择接收人')}
      ${stops(choice.q).length?row(choice.p.ok?'preview':'routing',choice.p.ok?'复核并保存路线':'核对交通用时','route'):row('add','添加地点','plus')}
      ${row('chgUndoAsk','撤销本次调整','history','关闭应用或继续修改前可撤销')}</section>`,okBtn('close','完成'));
  }
  function action(a,i,el){
    checkDay();
    switch(a){
      case 'chgOpen':return open();
      case 'chgWeather':return weather();
      case 'chgFetch':return fetchWeather(el);
      case 'chgRain':return open('weather');
      case 'chgType':return open(i);
      case 'chgAnalyze':return analyze(i);
      case 'chgAsk':return ask();
      case 'chgCompare':return compare();
      case 'chgReview':return inspect(i);
      case 'chgApply':return apply(i);
      case 'chgEdit':fresh();if(review.form.type==='advice')return Advisor.open(null,review.result.margin);return open(review.form.type,review.form);
      case 'chgShare':
        requireThat(canUndo(),'行程已变化，请重新核对。');
        return Week.shareChanges(undo.text);
      case 'chgUndoAsk':
        requireThat(canUndo(),'行程已变化，无法直接撤销。');
        return confirmBox('撤销本次调整','恢复调整前的当天安排，不影响订单或已发出的消息。','chgUndo','','恢复');
      case 'chgUndo':
        requireThat(canUndo(),'行程已变化，无法直接撤销。');
        act(()=>{day().draft=J.copy(undo.before);day().dirty=undo.dirty;tab='detail';},'已恢复当天原安排');
        undo=null;review=null;return;
    }
  }
  return Object.freeze({action,compute,forecastFor,sharedSummary,cached,weatherCard,stage});
})();
