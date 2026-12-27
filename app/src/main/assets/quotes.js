'use strict';
// Integer-fen calculations. An absent field, a redaction, a range and a price
// floor are all different from zero. Only scoped totals enter a budget.
const Quotes=(()=>{
  const kinds={rail:'火车票',seat:'同车次席别',flight:'机票',cabin:'同航班舱位',hotel:'酒店',room:'酒店房型',ticket:'景区门票',bundle:'组合方案'};
  const seat={edz:'二等座',ydz:'一等座',swz:'商务座',tdz:'特等座',yz:'硬座',rz:'软座',
    yw:'硬卧',rw:'软卧',gjrw:'高级软卧',dw:'动卧',ydw:'一等卧',edw:'二等卧',wz:'无座'};
  const text=v=>['number','string'].includes(typeof v)?String(v).trim().slice(0,240):'';
  const array=a=>Array.isArray(a)?a.filter(x=>x&&typeof x==='object'):[];
  const line=(...a)=>a.map(text).filter(Boolean).join(' · ');
  const span=(from,to)=>from&&to?from+' → '+to:from||to||'';
  const day=(s,n)=>new Date(Date.parse(s+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
  const shanghai=(now=Date.now())=>new Date(now+8*3600000).toISOString().slice(0,16).replace('T',' ');
  const cleanDate=s=>text(s).replaceAll('/','-').slice(0,10);
  const okDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&day(s,0)===s;
  const timeOf=t=>(text(t).match(/(?:^|\s|T)([0-1]?\d|2[0-3]):([0-5]\d)(?=:|$|\s)/)||[]).slice(1).map(v=>v.padStart(2,'0')).join(':');
  const timed=(v,at)=>{const s=cleanDate(v);return !/^\d{4}-/.test(s)||s===at;};
  const duration=v=>{
    const s=text(v).replace(/\s+/g,'');
    if(/^\d{1,4}$/.test(s))return +s;
    const r=s.match(/^(?:(\d{1,3})(?:小时|时|h|:))?(?:(\d{1,3})(?:分钟?|m)?)?$/i);
    return r&&s?(+r[1]||0)*60+(+r[2]||0):null;
  };
  const natural=x=>/^\d{1,5}$/.test(text(x))?Number(x):null;
  const cents=(v,zero=false)=>{
    const s=text(v).replace(/^[¥￥]\s*/,'').replace(/\s*元$/,'');
    if(!/^(?:\d{1,8}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/.test(s))return null;
    const [w,p='']=s.replaceAll(',','').split('.'),n=Number(w)*100+Number(p.padEnd(2,'0'));
    return Number.isSafeInteger(n)&&(n>0||zero)&&n<=1e9?n:null;
  };
  const price=n=>Number.isSafeInteger(n)&&n>=0?'¥'+(n/100).toFixed(2).replace(/\.00$/,'').replace(/(\d)(?=(\d{3})+(?:\.|$))/g,'$1,'):'待核价';
  // An aged quote can still be read, never copied, recommended or budgeted.
  const until=o=>Number.isSafeInteger(o?.at)?Math.min(o.at+(o.manual||o.manualOnly?86400000:600000),o.departAt>0?o.departAt:Infinity,o.validUntil||Infinity):0;
  const expired=(o,now=Date.now())=>now>=until(o)||!o||now<o.at-30000;
  const city=s=>text(s).replace(/\s/g,'').replace(/市$/,'');
  const differs=(a,b)=>!!(city(a)&&city(b)&&city(a)!==city(b));
  const fareLabels=Object.values(seat).concat(['超级经济舱','高端经济舱','经济舱','公务舱','商务舱','头等舱']);
  // Never send freeform supplier text to a model: use a closed vocabulary.
  const fareLabel=v=>fareLabels.find(k=>text(v)===k||text(v).startsWith(k+' ·'))||'';
  function split(o){
    if(!o?.parts?.length||o.total==null||o.parts.some(p=>p.amount==null))return [];
    const groups=new Map();
    for(const p of o.parts)groups.set(p.kind,(groups.get(p.kind)||0)+p.amount);
    if([...groups.values()].reduce((a,b)=>a+b,0)!==o.total)return [];
    return [...groups].map(([kind,amount])=>({kind,amount}));
  }
  const validate=(q,today=shanghai().slice(0,10))=>{
    const trip=q.kind==='bundle',moving=['rail','flight','seat','cabin'].includes(q.kind)||(trip&&q.route!=='stay');
    const range=trip||['hotel','room'].includes(q.kind);
    if(!Object.prototype.hasOwnProperty.call(kinds,q.kind))return '请选择查价类型。';
    if(moving&&!q.from)return '请输入出发城市。';
    if(!q.to&&q.kind!=='ticket')return '请输入目的城市。';
    if(moving&&q.from===q.to)return '请填写不同的出发和目的城市。';
    if(q.kind==='ticket'&&!q.scenic)return '请填写景点全名，建议包含所在城市。';
    if(!okDate(q.start)||q.start<today||q.start>day(today,365))return '请选择今天起一年内的日期。';
    if(range&&(!okDate(q.end)||q.end<q.start||q.end>day(q.start,30)))return '结束日期不能早于开始日期，最多 30 晚。';
    if(range&&!trip&&q.end===q.start)return '离店日期应晚于入住日期。';
    if(!Number.isInteger(q.adults)||q.adults<1||q.adults>9)return '成人数请填写 1 至 9。';
    if(!Array.isArray(q.ages)||q.ages.length>5||q.ages.some(a=>!Number.isInteger(a)||a<0||a>17)||q.ages.length+q.adults>9)return '请按周岁填写儿童年龄，最多 5 名儿童、共 9 人。';
    if(q.ages.length&&!range)return '交通单项按成人票计价，带儿童请使用组合查询。';
    if(range&&(!Number.isInteger(q.rooms)||q.rooms<1||q.rooms>q.adults))return '每间房至少安排一位成人。';
    if(trip){
      if(!['rail','flight','both','stay','airRail'].includes(q.route))return '请选择出行方式。';
      if(q.fixedHotel&&!q.keyword)return '已限定酒店，请输入酒店全名。';
      if(q.roomRef){
        const pin=q.roomPin;
        if(!pin||q.source!=='tn'||q.pair||!q.hotel||q.rooms!==1||q.breakfast||q.keyword||
          pin.to!==q.to||pin.start!==q.start||pin.end!==q.end||pin.adults!==q.adults||pin.ages!==q.ages.join(','))
          return '限定房型需要相同的城市、日期、人数及一间房。可解除限定后更改。';
        if(expired(pin))return '房价已过期，请重查房型或解除限定。';
      }
      if(q.outNo||q.backNo){
        const format=q.route==='rail'?(q.fast?/^[GCD]\d{1,5}$/:/^[A-Z]?\d{1,5}$/):/^[A-Z0-9]{2}\d{3,4}[A-Z]?$/;
        if(q.pair||!['rail','flight'].includes(q.route))return '指定班次仅支持单一城市和一种交通方式。';
        if(q.outNo&&!format.test(q.outNo)||q.backNo&&(!q.rt||!format.test(q.backNo)))return '请核对班次号与所选交通方式。';
        if(q.route==='flight'&&q.backNo&&!q.outNo)return '指定返程航班时，请同时填去程航班号。';
      }
      if(q.route==='airRail'&&(!q.rt||q.start===q.end))return '空铁联程需选择去程日之后的返程日期。';
      if(['flight','both','airRail'].includes(q.route)&&q.ages.some(a=>a<2))return '含机票的方案不支持未满 2 周岁的婴儿，请选择火车。';
      if(+moving+Number(q.route==='airRail')+Number(q.hotel&&q.end>q.start)+Number(!!q.scenic)<2)return '组合查价需要至少两类资源，请增加景点、住宿或交通。';
      if(q.scenic&&(!Number.isInteger(q.visit)||q.visit<1||day(q.start,q.visit-1)>q.end))return '入园日期应在本次出行内。';
    }
    return '';
  };
  // Expand only the combinations the traveller selected. Alternative cities
  // share identical dates, headcounts, resources and return constraints.
  function cases(q){
    if(q.kind!=='bundle')return [q];
    const plans=[q];
    if(q.pair){
      if(!q.other||!differs(q.to,q.other))throw Error('请填入不同的第二座城市。');
      if(Boolean(q.scenic)!==Boolean(q.otherScenic))throw Error('请为两座城市都填写景区，或都不填写。');
      plans.push({...q,to:q.other,scenic:q.otherScenic,keyword:q.otherKeyword});
    }
    const routes=q.route==='both'?['rail','flight']:[q.route];
    return routes.flatMap(route=>plans.map(plan=>({...plan,route,variant:q.pair?plan.to:''})));
  }
  function transport(q,row,kind,total,stock){
    const rail=kind==='rail',depart=text(row.departureTime),arrive=text(row.arrivalTime);
    const time=timeOf(depart),until=timeOf(arrive),code=text(rail?row.trainNum:row.flightNumber);
    if(!code||!time||!timed(depart,q.start))return null;
    if(differs(row.departureCityName,q.from)||differs(row.arrivalCityName,q.to))return null;
    const minutes=duration(rail?row.duration:row.totalDuration||row.flyTime);
    const origin=rail?row.departStationName:line(row.departureAirport,row.departureTerminal);
    const dest=rail?row.destStationName:line(row.arrivalAirport,row.arrivalTerminal);
    const route=span(origin||q.from,dest||q.to);
    const stockNote=stock==null?'余量未标明':stock===0?'售罄':stock>=99?'有票':'余 '+stock+' 张';
    const plus=okDate(cleanDate(arrive))?Math.round((Date.parse(cleanDate(arrive))-Date.parse(q.start))/86400000):0;
    const valid=stock!==null&&stock>=q.adults;
    if(plus<0||plus===0&&until&&until<time&&okDate(cleanDate(arrive)))return null;
    return {kind,code,route,time,stationFrom:rail?text(origin):text(row.departureAirport),stationTo:rail?text(dest):text(row.arrivalAirport),
      departureIata:text(row.departureAirportCode),arrivalIata:text(row.arrivalAirportCode),until:until+(plus>0?' +'+plus:''),
      minutes,stock,stockNote,total:valid&&total!=null&&total*q.adults<=1e9?total*q.adults:null,
      reason:stock===null?'余量不明，未计入预算':!valid?'余票不足，未计入预算':''};
  }
  function rail(q,body){
    const out=[];
    for(const row of array(body.data)){
      for(const [k,name] of Object.entries(seat)){
        const unit=cents(row.price?.[k+'Price']);if(unit==null)continue;
        const stock=natural(row.seatAvailable?.[k+'Num']);
        const a=transport(q,row,'rail',unit,stock);if(!a)continue;
        out.push({...a,title:line(a.code,name),fareClass:name,unit,tag:'每位成人',sub:line(a.route,({direct:'直达',stop:'经停'})[row.trainType]||row.trainType),info:a.stockNote});
      }
    }
    return out;
  }
  function seats(q,body){
    const t=body.trainInfo;
    if(!t||text(t.trainNum)!==q.code||cleanDate(t.departsDate)!==q.start||
       text(t.departStationName)!==q.stationFrom||text(t.destStationName)!==q.stationTo)return [];
    const base={...t,departureTime:t.departTime,arrivalTime:t.arriveDate&&timeOf(t.arriveTime)?
      cleanDate(t.arriveDate)+' '+timeOf(t.arriveTime):t.arriveTime};
    return array(body.seatInfo).flatMap(s=>{
      const unit=cents(s.price),name=text(s.seatName);
      const a=transport(q,base,'rail',unit,natural(s.leftNumber));
      if(!unit||!name||!a)return [];
      if(/停售|候补|售完|未开售|停运|不可售|无票/.test(line(s.seatStatus,t.saleStatus))){
        a.total=null;a.reason='该席别当前不可售，未计入预算';
      }
      return [{...a,title:line(a.code,name),fareClass:name,unit,tag:'每位成人',sub:line(a.route,t.trainTypeName),
        info:line(a.stockNote,s.seatStatus,t.saleStatus)}];
    });
  }
  function cabins(q,body){
    const legs=array(body.flightInfo);
    if(legs.length!==1||text(legs[0].flightNumber)!==q.code||!timed(legs[0].departureTime,q.start))return [];
    return flight(q,{data:array(body.cabinInfo).map(c=>({...c,...legs[0],
      cabinClass:line(c.cabinClass,c.cabinClassCodes),basePrice:c.basePrice,totalTax:c.totalTax,remainingSeats:c.remainingSeats}))});
  }
  function flight(q,body){
    const out=[];
    for(const row of array(body.data)){
      const base=cents(row.basePrice),tax=cents(row.totalTax,true);
      if(base==null)continue;
      const unit=base+(tax??0),stock=natural(row.remainingSeats);
      const a=transport(q,row,'flight',tax==null?null:unit,stock);if(!a)continue;
      out.push({...a,base,tax,title:line(a.code,row.airlineCompany,row.cabinClass),fareClass:text(row.cabinClass),
        unit,tag:tax==null?'每人未含税':'每人含税',sub:line(a.route,row.type),
        info:line(a.stockNote,'票面 '+price(base),tax==null?'税费待核对':'税费 '+price(tax),row.refundChangeRule,row.baggageInfo,row.mealCode,row.buyCondition),
        reason:tax==null?'税费缺失，未计入预算':a.reason});
    }
    return out;
  }
  function hotels(body){
    return array(body.hotels).flatMap(row=>{
      const name=text(row.hotelName),unit=cents(row.lowestPrice);
      if(!name||unit==null)return [];
      return [{kind:'hotel',title:name,unit,tag:'平台起价',floor:true,total:null,hotelId:text(row.hotelId),
        sub:line(row.starName,row.business,row.address),info:line(row.roomName,row.meal,row.refund),
        reason:'查房型可核对库存和退改。多晚、多间请查组合总价。'}];
    });
  }
  function rooms(q,body){
    if(text(body.hotelId)&&text(body.hotelId)!==text(q.hotelId))return [];
    const short=day(q.start,1)===q.end&&q.rooms===1,out=[];
    for(const r of array(body.roomTypes))for(const p of array(r.ratePlans)){
      const unit=cents(p.rmbPrices);
      if(!unit||!r.roomTypeName)continue;
      const count=natural(p.count),cap=natural(r.maxOccupancy);
      const reason=!short?'房型报价未标明整段总额，请使用组合查价':count===null||cap===null?'入住上限或房量待确认':
        count<1?'已售罄':cap<q.adults+q.ages.length?'入住人数超出房型上限':'';
      out.push({kind:'room',title:line(r.roomTypeName,p.ratePlanName),property:text(body.hotelName||q.hotelName),roomName:text(r.roomTypeName),unit,total:reason?null:unit,
        sub:line(body.hotelName||q.hotelName,r.bedType,cap==null?'':'最多 '+cap+' 人'),
        roomRef:/^[a-f0-9-]{36}$/.test(p.roomRef)?p.roomRef:'',
        room:{bed:text(r.bedType),capacity:cap,size:natural(r.roomSize),floor:text(r.floor),meal:text(p.mealText),cancel:text(p.cancelDesc),plan:text(p.ratePlanName)},
        info:line(p.mealText,p.cancelDesc,count!=null?'余 '+count+' 间':''),stock:count,
        tag:short?'1 间 1 晚':'平台房型报价',reason});
    }
    return out;
  }
  function tickets(q,body){
    return array(body.tickets).flatMap(row=>{
      const name=text(row.resName||row.ticketTypeName),unit=cents(row.startPrice);
      const first=cleanDate(row.startDate),last=cleanDate(row.endDate),date=cleanDate(row.departsDate);
      if(!name||unit==null||(first&&!okDate(first))||(last&&!okDate(last))||(okDate(first)&&q.start<first)||(okDate(last)&&q.start>last))return [];
      return [{kind:'ticket',title:name,scenicName:text(body.scenic_name||q.scenic),ticketName:name,sub:line(body.scenic_name||q.scenic,row.ticketTypeName),unit,floor:true,
        tag:'可售期起价',total:null,info:line(okDate(date)?'起价日期 '+date:'',okDate(first)&&okDate(last)?span(first,last):''),
        reason:'非指定日实价。用组合查询获取当日票价，起价不计入预算。'}];
    });
  }
  function bundle(q,body){
    const data=body.data,resources=array(data?.resources),info=data?.priceInfo;
    if(!resources.length||!info||info.currency!=='CNY'||info.scope!=='SELECTED_RESOURCES'||
        !['ESTIMATED','RECHECKED'].includes(info.verificationStatus))return [];
    const unit=cents(info.totalAmount);if(!unit)return [];
    const mixed=q.route==='airRail';
    const want={rail:mixed?1:q.route==='rail'?(q.rt?2:1):0,flight:mixed||q.route==='flight'?1:0,
      hotel:q.hotel&&q.start<q.end?1:0,ticket:q.scenic?1:0};
    const missing=[],notes=[],parts=[],features=new Set(),people=q.adults+q.ages.length;
    const feature=v=>{if(v)features.add(v);};
    const checkCount=(label,p)=>{
      if(p?.quantity!=null&&natural(p.quantity)!==people)notes.push(label+'数量待核对');
      for(const [type,count] of [['adultPrice',q.adults],['childPrice',q.ages.length]]){
        if(p?.[type]?.quantity!=null&&natural(p[type].quantity)!==count)notes.push(label+'人数待核对');
      }
    };
    const trainDates=mixed?[q.end]:[q.start,...(q.rt?[q.end]:[])];
    for(const x of resources){
      const key=({HOTEL:'hotel',FLIGHT:'flight',TRAIN:'rail',TICKET:'ticket'})[x.resourceType];
      if(!key||!want[key])return [];
      --want[key];
      const p=x.priceInfo;
      if(p?.currency&&p.currency!=='CNY')return [];
      if(p&&(p.currency!=='CNY'||cents(p.totalAmount,true)==null)||!p&&key==='hotel')notes.push(kinds[key]+'金额待核对');
      const amount=p?.currency==='CNY'?cents(p.totalAmount,true):null;
      let title=text(x.resourceName),detail='',minutes=null,time='',date='',targets=[];
      if(key==='hotel'){
        const a=x.hotel||{},stay=a.stay||{},room=a.room||{};
        const cancel={FREE_CANCELLATION:'可免费取消',REFUNDABLE:'可退',NON_REFUNDABLE:'不可退'}[room.ratePlan?.cancellationPolicy];
        title=text(a.hotelName)||title;
        if(q.roomRef&&(title!==q.roomPin?.name||text(room.roomTypeName)!==q.roomPin?.type||
          text(room.ratePlan?.ratePlanName)&&text(room.ratePlan.ratePlanName)!==q.roomPin?.plan))return [];
        targets=[{kind:'hotel',title,variant:text(room.roomTypeName),to:q.to,start:q.start,end:q.end}];
        if(!title||stay.checkInDate!==q.start||stay.checkOutDate!==q.end||natural(stay.roomCount)!==q.rooms)
          notes.push('入住日期或房间数未匹配');
        if(differs(a.cityName,q.to))notes.push('酒店城市待核对');
        if(q.keyword&&q.fixedHotel&&text(a.hotelName).replace(/\s/g,'')!==q.keyword.replace(/\s/g,''))return [];
        if(q.roomTerm&&!text(room.roomTypeName).includes(q.roomTerm))return [];
        const capacity=natural(room.maxOccupancy),nights=(Date.parse(q.end)-Date.parse(q.start))/86400000;
        if(stay.nights!=null&&natural(stay.nights)!==nights)notes.push('入住晚数待核对');
        if(capacity!=null&&capacity*q.rooms<people)notes.push('房间入住上限不足');
        const counts=room.ratePlan?.breakfastCountsPerNight;
        const meal=Array.isArray(counts)&&counts.length===nights&&counts.every(v=>natural(v)>0);
        if(q.breakfast&&!meal)notes.push('早餐份数待核对');
        if(meal)feature('含早餐');
        if(cancel)feature(cancel);
        detail=line(a.cityName,room.roomTypeName,room.bedType,cancel,meal?'每日含早':'',
          stay.nights?stay.nights+' 晚':'',stay.roomCount?stay.roomCount+' 间':'');
      }else if(key==='ticket'){
        const a=x.ticket||{},expected=day(q.start,q.visit-1);
        title=line(a.scenicName,a.ticketResourceName)||title;
        targets=[{kind:'ticket',title:text(a.scenicName),variant:text(a.ticketResourceName||a.personTypeName),
          to:q.to,start:cleanDate(a.useDate)||expected}];
        if(a.useDate!==expected||!a.scenicName||!text(a.scenicName).replace(/\s/g,'').includes(q.scenic.replace(/\s/g,'')))notes.push('景点或入园日期待核对');
        if(a.personTypeName&&a.personTypeName!==(q.ages.length?'UNLIMITED':'ADULT'))notes.push('票种待核对');
        if(p?.quantity!=null&&natural(p.quantity)!==people)notes.push('门票数量待核对');
        // childPrice can be informational, not necessarily an actual allocation.
        if(a.personTypeName==='ADULT'&&p?.adultPrice?.quantity!=null&&natural(p.adultPrice.quantity)!==q.adults)notes.push('入园人数待核对');
        detail=line(a.useDate,a.enterTypeName,p?.quantity?p.quantity+' 张':'',p?.unitAmount!=null&&cents(p.unitAmount,true)!=null?'单张 '+price(cents(p.unitAmount,true)):'',a.cancelText);
      }else if(key==='rail'){
        const a=x.train||{};
        title=line(a.trainNo,a.seatName)||title;
        const dt=cleanDate(a.departDate||a.departureTime),ix=trainDates.indexOf(dt);
        if(ix<0)notes.push('火车出发日期待核对');else trainDates.splice(ix,1);
        date=dt;checkCount('车票',p);
        const returning=q.rt&&dt===q.end&&(q.end!==q.start||a.departureCityName===q.to);
        const required=returning?q.backNo:q.outNo;
        if(required&&required!==text(a.trainNo))return [];
        targets=[{kind:'rail',title:text(a.trainNo),variant:text(a.seatName),start:dt,
          from:text(a.departureCityName)||(returning?q.to:q.from),to:text(a.arrivalCityName)||(returning?q.from:q.to),
          origin:text(a.departureStation||a.departureStationName),dest:text(a.arrivalStation||a.arrivalStationName),
          time:timeOf(a.departureTime||a.departTime)}];
        if(!timed(a.departureTime||a.departTime,dt))notes.push('车次日期冲突');
        if(natural(a.remainingCount)!=null&&natural(a.remainingCount)<people)notes.push('余票不足');
        if(q.start!==q.end){
          const back=q.rt&&dt===q.end;
          if(differs(a.departureCityName,back?q.to:q.from)||differs(a.arrivalCityName,back?q.from:q.to))notes.push('火车方向待核对');
        }
        feature(fareLabel(a.seatName));
        minutes=duration(a.duration);time=timeOf(a.departureTime||a.departTime);
        detail=line(a.departDate,span(a.departureStation||a.departureStationName,a.arrivalStation||a.arrivalStationName),span(time,timeOf(a.arrivalTime||a.arriveTime)));
      }else{
        const a=x.flight||{},out=array(a.outboundItems).length?array(a.outboundItems):array(a.flightItems),back=array(a.returnItems);
        const onFlight=(leg,no)=>!no||leg.length===1&&[text(leg[0].flightNo),text(leg[0].codeShare)].includes(no);
        if(!onFlight(out,q.outNo)||!onFlight(back,q.backNo))return [];
        const legs=out.concat(back);
        targets=legs.map(l=>({kind:'flight',title:text(l.flightNo),start:cleanDate(l.departureDate||l.departureTime)||
          (back.includes(l)?q.end:q.start),time:timeOf(l.departureTime),variant:text(l.cabinName),
          origin:text(l.departureAirport||l.departureAirportName),dest:text(l.arrivalAirport||l.arrivalAirportName),
          departureIata:text(l.departureAirportCode),arrivalIata:text(l.arrivalAirportCode),
          from:text(l.departureCityName)||(back.includes(l)?q.to:q.from),to:text(l.arrivalCityName)||(back.includes(l)?q.from:q.to)}));
        date=q.start;checkCount('机票',p);
        for(const leg of legs)feature(fareLabel(leg.cabinName));
        if(!out.length||Boolean(q.rt&&!mixed)!==Boolean(back.length))notes.push('航段待核对');
        for(const [legsOfDay,d] of [[out,q.start],[back,q.end]]){
          if(!legsOfDay.length)continue;
          const leg=legsOfDay[0],dt=cleanDate(leg.departureDate||leg.departureTime);
          if(dt!==d||!timed(leg.departureTime,d))notes.push('航班日期与查询不符');
          const inbound=legsOfDay===back;
          if(differs(leg.departureCityName,inbound?q.to:q.from)||
            differs(legsOfDay[legsOfDay.length-1].arrivalCityName,inbound?q.from:q.to))notes.push('航班方向待核对');
        }
        title=legs.map(l=>text(l.flightNo)).filter(Boolean).join(' / ')||title;
        time=timeOf(out[0]?.departureTime);
        if(out.length===1&&back.length<=1&&legs.every(l=>duration(l.duration)>0))minutes=legs.reduce((n,l)=>n+duration(l.duration),0);
        detail=legs.map(l=>line(l.departureTime,span(l.departureAirportName||l.departureAirportCode,l.arrivalAirportName||l.arrivalAirportCode),l.cabinName)).join('；');
        const groups=[[p?.adultPrice,q.adults],[p?.childPrice,q.ages.length]].filter(([,n])=>n>0);
        if(groups.every(([row,n])=>row&&natural(row.quantity)===n&&cents(row.taxAmount,true)!=null&&cents(row.fareAmount,true)!=null&&
          cents(row.taxAmount,true)+cents(row.fareAmount,true)===cents(row.unitAmount,true))&&
          groups.reduce((sum,[row,n])=>sum+cents(row.unitAmount,true)*n,0)===amount)
          detail=line(detail,'含税 · 税费共 '+price(groups.reduce((sum,[row,n])=>sum+cents(row.taxAmount,true)*n,0)));
        else detail=line(detail,'税费以平台核价为准');
      }
      if(!title)notes.push(kinds[key]+'名称待核对');
      parts.push({kind:key,title:title||kinds[key],detail,amount,minutes,time,date,targets});
    }
    // Partial packages must not silently drop a deliberately pinned choice.
    if(q.roomRef&&want.hotel>0||(q.outNo||q.backNo)&&want[q.route]>0)return [];
    for(const k in want)if(want[k]>0)missing.push(kinds[k]);
    const travel=parts.filter(p=>p.kind==='flight'||p.kind==='rail');
    // The supplier does not promise outbound-first ordering.
    const times=travel.filter(p=>p.date===q.start&&p.time).map(p=>p.time).sort();
    const minutes=travel.length&&travel.every(p=>p.minutes>0)?travel.reduce((n,l)=>n+l.minutes,0):null;
    if(missing.length)notes.unshift('未包含'+missing.join('、'));
    const sum=parts.every(p=>p.amount!=null)?parts.reduce((n,p)=>n+p.amount,0):null;
    if(sum!==null&&sum!==unit)notes.push('明细与小计不符');
    const reason=Array.from(new Set(notes)).join('，');
    return [{kind:'bundle',title:line(q.route==='stay'?'住游':mixed?'去程飞机 · 返程火车':q.route==='rail'?'火车出行':'飞机出行',q.variant||''),
      unit,tag:line(info.verificationStatus==='RECHECKED'?'平台已核价':'平台预估',missing.length?'部分资源':'整组小计'),
      sub:line(q.route!=='stay'?(q.rt?'往返':'单程'):'',q.adults+q.ages.length+' 人',parts.length+' 项'),
      total:reason?null:unit,reason,parts,minutes,time:times[0]||'',destination:q.to,routeType:q.route,features:[...features]}];
  }
  function parse(q,response){
    const b=response?.body,at=response?.at;
    if(!b||!Number.isSafeInteger(at)||b.success===false||b.successCode===false)return [];
    const src=b.data&&!Array.isArray(b.data)&&q.kind!=='bundle'&&!b.hotels&&!b.tickets&&!b.roomTypes?b.data:b;
    const rows=q.kind==='seat'?seats(q,src):q.kind==='cabin'?cabins(q,src):
      q.kind==='rail'?rail(q,src):q.kind==='flight'?flight(q,src):q.kind==='room'?rooms(q,src):
      q.kind==='hotel'?hotels(src):q.kind==='ticket'?tickets(q,src):q.kind==='bundle'?bundle(q,b):[];
    return rows.map(r=>{
      if(r.time&&q.start+' '+r.time<=shanghai(at)){r.total=null;r.reason='出发时间已过';}
      return {...r,at,departAt:r.time?Date.parse(q.start+'T'+r.time+':00+08:00'):null};
    });
  }
  function ordered(rows,sort='price'){
    const key=r=>sort==='time'?r.time||'99:99':sort==='speed'?r.minutes||999999:r.total??r.unit;
    return rows.slice().sort((a,b)=>Number(a.total==null)-Number(b.total==null)||
      (key(a)<key(b)?-1:key(a)>key(b)?1:0)||a.unit-b.unit);
  }
  const aiCandidates=rows=>{
    const live=rows.filter(r=>r.total!=null&&!expired(r));
    const cheap=ordered(live),fast=ordered(live,'speed'),early=ordered(live,'time');
    // Keep price leaders, different schedules and different seat/cabin classes,
    // even if the first page is made up entirely of the same cheapest fare.
    const fares=new Map();
    for(const o of cheap){
      const f=fareLabel(o.fareClass);
      if(f&&!fares.has(f))fares.set(f,o);
    }
    return [...new Set([...cheap.slice(0,4),...fast.slice(0,3),...early.slice(0,2),
      ...fares.values(),...fast.slice(0,6),...early.slice(0,6),...cheap])].slice(0,12);
  };
  function brief(q,rows){
    return {start:q.start,end:['bundle','hotel','room'].includes(q.kind)?q.end:q.start,count:q.adults+q.ages.length,
      preference:q.preference,budget:q.budget||0,choices:aiCandidates(rows).map(r=>({id:r.id,kind:r.kind,total:r.total,
        minutes:r.minutes,time:r.time,features:r.features||[fareLabel(r.fareClass)].filter(Boolean),parts:r.parts?.map(p=>({kind:p.kind,amount:p.amount}))||[{kind:r.kind,amount:r.total}]}))};
  }
  function model(json,input){
    const ids=input.choices.map(x=>x.id);
    if(!ids.includes(json?.pick))throw Error('MiMo 未选中有效报价，请按价格或用时比较。');
    const alternatives=Array.isArray(json.alternatives)?json.alternatives:[];
    return {pick:json.pick,alternatives:[...new Set(alternatives.filter(a=>a!==json.pick&&ids.includes(a)))].slice(0,2),
      focus:({time:'时间',comfort:'舒适度',balance:'综合条件',cost:'支出'})[json.focus]||'综合条件'};
  }
  return {kinds,okDate,validate,cases,parse,cents,price,until,expired,split,ordered,day,shanghai,brief,model,duration};
})();
if(typeof module!=='undefined')module.exports=Quotes;
