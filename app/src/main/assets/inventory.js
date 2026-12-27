'use strict';
// A catalogue entry is NOT a quote. The anonymous supplier must confirm the
// day and return a second, scoped reference. This file never sees a URL.
const Inventory=(()=>{
  const Q=typeof Quotes==='object'?Quotes:require('./quotes.js');
  const source={flight:'kiwi',ticket:'jtr',hotel:'brek'};
  const brand={kiwi:'Kiwi.com',jtr:'JTR',pilot:'Pilot',brek:'Brek'};
  const normalize=s=>String(s||'').trim().toLowerCase().replace(/[\s.·，,（）()【】'-]/g,'');
  const route=q=>q.kind==='hotel'&&q.hotelSource==='pilot'?'pilot':source[q.kind];
  const usd=cents=>'US$'+(cents/100).toFixed(2).replace(/\.00$/,'');
  const code=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
  const amount=v=>Number.isSafeInteger(v)&&v>0&&v<=1e9;
  // Proper-name equivalents only. Never generate a result from this table.
  const towns={
    北京:'Beijing',上海:'Shanghai',南京:'Nanjing',成都:'Chengdu',杭州:'Hangzhou',广州:'Guangzhou',深圳:'Shenzhen',
    厦门:'Xiamen',重庆:'Chongqing',西安:"Xi'an",武汉:'Wuhan',哈尔滨:'Harbin',三亚:'Sanya',昆明:'Kunming',桂林:'Guilin',
    青岛:'Qingdao',苏州:'Suzhou',西宁:'Xining',长沙:'Changsha',宁波:'Ningbo',九寨沟:'Jiuzhaigou',张家界:'Zhangjiajie',
    长白山:'Changbaishan',香港:'Hong Kong',澳门:'Macau',香港特别行政区:'Hong Kong',澳门特别行政区:'Macau',
    台北:'Taipei',新加坡:'Singapore',东京:'Tokyo',大阪:'Osaka',京都:'Kyoto',曼谷:'Bangkok',首尔:'Seoul',迪拜:'Dubai',
    伦敦:'London',巴黎:'Paris',纽约:'New York',吉隆坡:'Kuala Lumpur',普吉岛:'Phuket',清迈:'Chiang Mai'
  };
  const translations={
    'shanghaitower':['上海中心大厦','上海中心','上海之巅观光厅','上海中心大厦观光厅'],
    'orientalpearltower':['东方明珠广播电视塔','东方明珠','东方明珠塔'],
    'shanghaizoo':['上海动物园'],'shanghaiwildanimalpark':['上海野生动物园'],
    'shanghaihuangpurivernightcruise':['上海黄浦江夜游','黄浦江夜游'],
    'shanghaimaglevtrain':['上海磁悬浮列车','上海磁悬浮'],
    'jinmaotowerobservationdeck':['金茂大厦观光厅','金茂大厦88层观光厅'],
    'shanghaihappyvalley':['上海欢乐谷'],'shanghaiparadoxmuseum':['上海悖论博物馆'],
    'shanghaicitysightseeingbus':['上海都市观光巴士'],
    'shanghaidisneyland':['上海迪士尼乐园'],'hongkongdisneyland':['香港迪士尼乐园'],
    'thepalacemuseum':['故宫博物院'],'beijingforbiddencity':['北京故宫','紫禁城'],
    'universalbeijingresort':['北京环球度假区'],'beijinguniversalstudios':['北京环球影城'],
    'singaporezoo':['新加坡动物园'],'universalstudiossingapore':['新加坡环球影城']
  };
  function english(to,typed=''){
    const label=String(to||'').trim().replace(/市$/u,'');
    return String(typed||'').trim()||towns[label]||(/^[a-z][a-z.' -]{1,49}$/i.test(label)?label:'');
  }
  const pois=v=>translations[normalize(v).replace(/tickets?$/,'')]||[];
  const chinese=v=>pois(v)[0]||'';
  function translated(s){
    return String(s||'').replace('118th Floor Observation Deck Ticket','118 层观光厅门票')
      .replace('126th Floor Damper Interpretation','126 层阻尼器讲解').replace('119th Floor Café Afternoon Tea','119 层咖啡厅下午茶')
      .replace('Soft Drink','软饮').replace(/Group of (\d+)/g,'$1 人组').replace(/^Admission Ticket$/i,'入园票')
      .replace(/^Over (\d+) and under (\d+)$/i,'超过 $1 岁、未满 $2 岁').replace(/^1 package = (\d+) people$/i,'每份 $1 人');
  }
  function exact(q,row){
    const desired=q.kind==='hotel'?q.keyword:q.scenic;
    if(!desired)return false;
    const city=normalize(q.to).replace(/市$/u,'');
    const local=v=>{
      const key=normalize(v);
      return city&&key.startsWith(city)&&key.length>city.length+1?key.slice(city.length).replace(/^市/,''):key;
    };
    const target=local(desired);
    return !!target&&[row.title,...(q.kind==='ticket'?pois(row.title):[])].some(v=>local(v)===target);
  }
  function choose(q,items){
    const matches=items.filter(x=>exact(q,x));
    return matches.length===1?matches[0]:null;
  }
  function params(q,ref=''){
    const kind=q.kind,provider=route(q);
    if(!provider)throw Error('请选择机票、酒店或门票。');
    const input={op:'webFares',kind,provider,to:q.to,adults:q.adults,start:q.start,ages:q.ages||[]};
    if(ref){
      if(!code(ref)||kind==='flight')throw Error('请重新选择商品。');
      input.ref=ref;
    }
    if(kind==='flight')Object.assign(input,{from:q.from,number:q.number||'',cabin:q.economy?'M':q.cabin||'M'});
    if(kind==='ticket')input.cityEnglish=english(q.to,q.cityEnglish);
    if(kind==='hotel')Object.assign(input,{keyword:q.keyword||'',end:q.end,rooms:q.rooms,page:q.hotelPage||1,preferPublic:q.preferPublic!==false});
    return input;
  }
  function decode(q,data){
    const provider=route(q);
    if(!provider||provider!==data?.provider||!Number.isSafeInteger(data.at)||!Array.isArray(data.rows))return [];
    const list=[];
    for(const r of data.rows){
      const overseas=provider==='brek';
      if(!r||!code(r.booking)||r.vendor!==brand[provider]||!r.title||r.kind!==q.kind||r.currency!==(overseas?'USD':'CNY')||
        r.adults!==q.adults||r.start!==q.start||!overseas&&(!amount(r.unit)||q.ages?.length))continue;
      if(r.total!==null&&!amount(r.total))continue;
      const a={...r,at:data.at,source:'web',channel:provider,query:{start:q.start,end:q.end,from:q.from,to:q.to,adults:q.adults,ages:q.ages||[],rooms:q.rooms}};
      if(q.kind==='flight'){
        const cabin={M:'经济舱',W:'超级经济舱',C:'商务舱',F:'头等舱'}[q.economy?'M':q.cabin||'M'];
        const at=Date.parse(q.start+'T'+r.time+':00+08:00');
        if(!r.partyPrice||r.total!==r.unit||!r.code||(q.number&&r.code!==q.number)||!cabin||r.fareClass!==cabin||
          !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(r.time)||r.departAt!==at||at<=data.at)continue;
        a.tag='全员含税总价';a.sub=r.route;
        a.info=[r.info,'平台总价含强制税费，税额未单列。托运、选座等另计。'].filter(Boolean).join(' · ');
      }else if(q.kind==='ticket'){
        if(!r.ticketName||!r.scenicName||r.level!=='dated'||!r.ticketLabel)continue;
        if(r.total!==null&&(r.pack?r.ticketLabel!==q.adults+' 人套票'||r.total!==r.unit:
            r.ticketLabel!=='成人票'||r.total!==r.unit*q.adults))continue;
        a.tag=r.pack?'每份 · '+q.adults+' 人':'每张 · '+r.ticketLabel;
        a.title=translated(r.ticketName)+' · '+r.ticketLabel;
        a.sub=[chinese(r.scenicName)||r.scenicName,q.start].join(' · ');
        a.info=[translated(r.info),translated(r.ticketName)!==r.ticketName?r.ticketName:''].filter(Boolean).join(' · ');
      }else{
        if(!r.hotelName||!r.room||r.end!==q.end||r.rooms!==q.rooms||r.level!=='dated'||
          !Number.isInteger(r.nights)||r.nights<1||r.nights>30||Q.day(q.start,r.nights)!==q.end)continue;
        a.property=r.hotelName;a.roomName=r.room;
        a.tag=q.rooms+' 间 · '+r.nights+' 晚总价';
        if(overseas){
          if(!amount(r.foreign)||r.taxIncluded!==true||JSON.stringify(r.ages)!==JSON.stringify(q.ages||[]))continue;
          if(r.total!=null&&(!amount(r.unit)||r.unit!==r.total||!Q.okDate(r.exchangeDay)||!(Number(r.exchangeRate)>0)))continue;
          // The public benchmark and wholesale rate have different access
          // conditions. Never compare one amount and hand off the other.
          const publicRate=amount(r.publicTotal)?r.publicTotal:null;
          const wholesaleRate=amount(r.wholesaleTotal)?r.wholesaleTotal:null;
          if(wholesaleRate!=null){
            if(r.wholesale===true&&(r.foreign!==wholesaleRate||q.preferPublic!==false&&r.total!=null))continue;
            if(r.wholesale!==true&&(r.foreign!==publicRate||q.preferPublic===false))continue;
          }
          a.original=usd(r.foreign);a.indicative=r.total!=null;
          a.rates={public:publicRate?usd(publicRate):'',wholesale:wholesaleRate?usd(wholesaleRate):r.wholesale?a.original:''};
          a.rateLabel=r.wholesale?'批发价':publicRate?'公开价':'';
          a.room={beds:r.beds,meal:r.meal,cancel:r.detail||r.policy,capacity:r.max>0?r.max:null};
          a.tag=[a.rateLabel,'含税',a.tag].filter(Boolean).join(' · ');
          a.features=[r.meal,r.policy?.startsWith('可退')?'可退':r.policy==='不可退款'?'不可退':'',a.rateLabel,'外币折算'].filter(Boolean);
          a.rateNote=r.wholesale?'批发价需在平台登录后核对。':'公开价为 Brek 提供的同房型对比价，批发价可能需登录。';
          a.extras=r.reason&&r.atProperty&&!/^(?:\$|USD\s*)0(?:\.00)?$/.test(r.atProperty)?'到店支付 '+r.atProperty:'';
          a.fxNote=r.unit?'欧洲央行 '+r.exchangeDay+' 参考汇率 · 1 美元 ≈ '+r.exchangeRate+' 元':'';
          a.info=[r.info,r.wholesale&&a.rates.public?'同房型公开价 '+a.rates.public+'（整段含税）':'',a.rateNote,a.extras,a.fxNote].filter(Boolean).join(' · ');
        }else{
          if(r.rooms!==1||r.total!==r.unit)continue;
          a.room={plan:r.info};
        }
        a.sub=[a.property,q.start+' — '+q.end].join(' · ');
      }
      list.push(a);
    }
    return list;
  }
  async function lookup(q,active=()=>true,send=request,ref='',auto=true){
    if(!active())return null;
    const raw=await send(params(q,ref));
    if(!active())return null;
    let options=[];
    if(!ref&&raw?.provider===route(q)&&Number.isSafeInteger(raw?.at)&&Array.isArray(raw.choices)){
      options=raw.choices.filter(x=>code(x.ref)&&x.title&&typeof x.title==='string')
        .map(x=>({title:x.title,sub:x.sub||'',ref:x.ref,at:raw.at,provider:raw.provider}));
      const one=auto&&choose(q,options);
      if(one&&active()){
        const follow=await lookup(q,active,send,one.ref,false);
        return follow&&{...follow,options,selected:one};
      }
    }
    return {rows:decode(q,raw),options,more:raw?.more===true};
  }
  function itemize(q,row,data){
    if(!row?.roomRef||q.rooms!==1||data?.rooms!==1||data.start!==q.start||data.end!==q.end||
       !Number.isSafeInteger(data.at)||Q.expired(data)||!Number.isInteger(data.stock)||data.stock<1||
       !Array.isArray(data.days)||data.days.length<2||data.days.length>5||Q.day(q.start,data.days.length)!==q.end)return null;
    let sum=0;
    for(const [i,x] of data.days.entries()){
      if(!x||!amount(x.amount)||x.day!==Q.day(q.start,i))return null;
      sum+=x.amount;
    }
    if(!amount(sum)||sum!==data.total)return null;
    const text=data.days.map(x=>x.day.slice(5)+' '+Q.price(x.amount)).join('　');
    return {...row,stock:data.stock,at:Math.min(row.at,data.at),unit:sum,total:sum,reason:'',partial:false,
      tag:'逐晚合计 · '+data.days.length+' 晚',nightly:data.days,
      info:[row.room?.meal,row.room?.cancel,text,'逐晚同价计划复核，不是平台连住锁价。'].filter(Boolean).join(' · ')};
  }
  return {itemize,brand,source,route,english,chinese,translated,exact,choose,params,decode,lookup};
})();
if(typeof module!=='undefined')module.exports=Inventory;
