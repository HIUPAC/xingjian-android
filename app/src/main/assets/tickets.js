'use strict';
// 只从用户交给本机的文字提取白名单字段。既不查询订单，也不保存截图或整段 OCR。
const Tickets=(()=>{
  const kinds={train:'火车票',flight:'机票',stay:'酒店',ticket:'景区门票'};
  const two=n=>String(n).padStart(2,'0');
  const stamp=(s,n=0)=>new Date(Date.parse(s+'T00:00:00Z')+n*864e5).toISOString().slice(0,10);
  const dateOK=s=>typeof s==='string'&&/^(19\d\d|20\d\d|21\d\d)-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&stamp(s)===s;
  const timeOK=s=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
  const compact=s=>String(s||'').normalize('NFKC').toUpperCase().replace(/[\s·•,、()《》\-—「」【】]/g,'');
  const cityKey=s=>compact(s).replace(/市$/,'');
  const conflicts=/预订时间|订单时间|订单创建|创建时间|预订日期|下单|支付(?:时间|日期)|交易时间|付款时间|退票时间|退款时间|可退至|提交时间|出票(?:日期|时间)|退改|取消(?:订单|时间|政策|规则)|免费取消|退订|发票|购买(?:时间|日期)|最晚支付|有效期至|发售日期|开售|检票口关闭|开始检票|停止检票|截止办理|停止办理|值机截[止至]|预计到店|预订截止|领取时间|下单截止|取消截止|BOOKED ON|PURCHASE DATE/i;
  const privateLine=/乘车人|乘机人|旅客姓名|客人姓名|联系人|入住人|预订人|游客姓名|游客信息|证件|身份证|姓名|手机号|联系电话|客服电话|护照|取票码|核销码|凭证号|二维码|验证码|电子票号|订单[编号ID]|预订号|交易号|常旅客|票号|座位号|PASSENGER|BOOKING ID|PHONE/i;
  const startDay=/出发|出行|乘车(?:日期|时间|日)|发车|开车|乘机(?:日期|时间)|航班日期|起飞|游玩|游览|入场|使用(?:日|时|期)|参观|预约(?:日|时|场|入)|入园|入住|进园|游园|入馆|到店|乘坐日期|CHECK[\s-]?IN|DEPART(?:URE)?/i;
  const endDay=/到达|抵达|到站|落地|离店|退房|离馆|离场|出园|离开|CHECK[\s-]?OUT|ARRIV(?:E|AL)/i;
  const startTime=/出发|发车|开车|乘车时间|起飞|入场|入园|使用时间|预约时|游玩时|参观时|游览时|入住|进园|入馆|到店|CHECK[\s-]?IN|DEPART/i;
  const header=/^(?:订单详情|已出票|火车票|车票详情|订单信息|购买成功|预订成功|酒店详情|门票详情|预约成功|已预订|酒店订单|景区门票|等待出行|待出行|待使用|已确认|预订信息|待入住|已完成|预订详情|门票订单|查看详情|电子客票|电子凭证|去程|返程|航班详情|航班信息|乘车信息)$/;
  function linesOf(text){
    return String(text||'').slice(0,24000).normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'')
      .replace(/[∶︰﹕]/g,':').replace(/[\u00a0\t ]+/g,' ').replace(/\r/g,'\n').split(/\n+/)
      .map(x=>x.trim().replace(/(\d)\s*:\s*(?=\d)/g,'$1:').replace(/(\d)\s*([年月日])\s*/g,'$1$2')
        .replace(/([\u3400-\u9fff])\s(?=[\u3400-\u9fff](?:\s|$))/g,'$1'))
      .filter(Boolean).slice(0,420);
  }
  function redact(s){
    return s.replace(/[a-z0-9_.+-]+@[a-z0-9.-]+|\d[\d *-]{6,}\d|[a-z\d]*\*{2,}[a-z\d]*|[a-z\d_-]{12,}/gi,' ').trim();
  }
  function detect(lines){
    const text=lines.join('\n').toUpperCase();
    // Never join an isolated status letter to the year on a different line.
    const uniqueCodes=re=>[...new Set(Array.from(text.matchAll(re),m=>m[1].replace(/ /g,'')))];
    const trains=uniqueCodes(/(?:^|[^A-Z\d])([GDCKTZSYL] ?\d{1,4})(?![A-Z\d年])/gm);
    const flights=uniqueCodes(/(?:^|[^A-Z\d])((?:[A-Z]{2}|\d[A-Z]|[A-Z]\d) ?\d{3,4})(?![A-Z\d年])/gm);
    const rail=trains[0]||'',air=flights[0]||'';
    const hasAirport=/航班|起飞|登机|机场|乘机|机票|航空|FLIGHT|AIRPORT/.test(text);
    const hasRail=/车次|火车|高铁|动车|开车时间|乘车|列车|检票口|二等座|一等座|铁路|候补|12306|硬卧|软卧/.test(text);
    const hasHotel=/入住|离店|退房|客栈|民宿|饭店订单|房型|间夜|房间数|双床|大床房|CHECK[\s-]?(?:IN|OUT)/.test(text);
    const hasTicket=/入园|门票|游玩日期|游览日期|预约入馆|预约场次|景点订单|景区预约|参观日期|入场时间|入馆时间|参观时间|预约时段|入园凭证|票种|游玩时间|使用日期|入场日期|入馆日期/.test(text);
    const code=(text.match(/车次\s*:?\s*([0-9]{3,4})(?!\d)/)||[])[1]||rail;
    const scores={train:(hasRail?6:0)+(code?5:0),flight:(hasAirport?6:0)+(air&&(!code||hasAirport&&!hasRail)?5:0),
      stay:(hasHotel?7:0)+(/酒店|旅馆|宾馆|度假村|HOTEL/.test(text)?3:0)+(/离店|退房|CHECK[\s-]?OUT/.test(text)?3:0),
      ticket:(hasTicket?7:0)+(/公园|景区|博物|美术馆|风景区|动物园|纪念馆|乐园/.test(text)?3:0)};
    const ranking=Object.keys(scores).sort((a,b)=>scores[b]-scores[a]);
    const kind=scores[ranking[0]]>=5?ranking[0]:'';
    const multi=kind==='train'?trains.length>1:kind==='flight'&&flights.length>1;
    return {kind,code:kind==='train'?code:kind==='flight'?air:'',multi,mixed:scores[ranking[1]]>=6&&scores[ranking[0]]-scores[ranking[1]]<=3};
  }
  function getAmount(lines){
    const hits=[];
    for(let i=0;i<lines.length;i++){
      // Some glyphs in low-contrast 金额 resemble 全额 or 金颜. Only repair
      // a recognized amount caption immediately followed by a CNY denomination.
      const s=lines[i].replace(/\s/g,'').replace(/(实付|应付|已付|待支付|支付|订单|合计)(?:全额|金颜|金額)(?=[:=]?(?:¥|人民币|CNY|RMB)\d)/gi,'$1金额');
      if(/HK[D$]|USD|港币|港元|美元|日元|EUR|欧元|NT\$|[$€£]|TWD|JPY/i.test(s))continue;
      // 只接受明示的实付、应付、订单总额或票面价格，绝不拿优惠券、押金、单人价或流水号凑数。
      const m=s.match(/(实付(?:金额|款|总额|房费|票款|总价)?|实际(?:支付|付款|扣款)(?:金额)?|已付(?:款|金额)?|在线支付金额|支付金额|应付款(?:金额)?|应付(?:金额|总额|总价)?|待支付(?:金额)?|待付款(?:金额)?|票面价(?:格)?|票价|订单总(?:额|价|金额)|订单金额|订单合计|总费用|合计(?:金额|支付)?|总价|总金额|TOTALPAID|AMOUNTPAID|TOTAL)\s*[:=]?([^|]*)/i);
      if(!m)continue;
      if(/押金|订金|定金|保证金|预付金|已优惠|退费|退票费|退款金额|退款合计|每晚|人均/.test(s.slice(0,m.index+1)))continue;
      let tail=m[2]||'';
      if(/^(?:(?:人民币|CNY|RMB|¥|元|\(元\)))?$/i.test(tail))tail+=lines[i+1]?.replace(/\s/g,'')||'';
      const n=tail.match(/^(?:\(元\))?(?:人民币|CNY|RMB)?[:：]?¥?(\d{1,3}(?:,\d{3})+|\d{1,8})(?:\.(\d{1,2}))?(?![\d.:,/%年月日号时分秒天-]|折|人|份|张|晚|间|位|点|小时|分钟)/i);
      if(!n||/HKD|USD|EUR|JPY|美元|港元|日元|欧元|英镑|泰铢|韩元|[$€£]|(?:元)?\/(?:人|张|份|晚|间)/i.test(tail))continue;
      // A standalone status above a date, serial number or countdown is not a price.
      if(/^(?:待支付|待付款|已付|已付款)$/.test(m[1])&&!/[¥元.]|CNY|人民币|RMB/i.test(tail))continue;
      const cents=Number(n[1].replaceAll(',',''))*100+Number(String(n[2]||'').padEnd(2,'0'));
      if(cents<=1e9)hits.push({cents,face:/^票/.test(m[1]),due:/^(?:应付|待支|待付)/.test(m[1]),paid:/^(?:实|已|在线|支付|TOTALPAID|AMOUNTPAID)/i.test(m[1])});
    }
    const tier=h=>h.paid?3:h.due?2:h.face?0:1;
    hits.sort((a,b)=>tier(b)-tier(a));
    const best=hits[0];
    return best&&hits.some(h=>tier(h)===tier(best)&&h.cents!==best.cents)?{ambiguous:true}:best||{};
  }
  function temporal(lines,kind,notes){
    const days=[],times=[];
    const transport=kind==='train'||kind==='flight';
    let watch='',ignoreNext=false;
    for(let k=0;k<lines.length;k++){
      const line=lines[k];
      const extra=ignoreNext;ignoreNext=false;
      const explicit=startDay.test(line)||endDay.test(line);
      if(conflicts.test(line)||(/登机(?:时间|口)|办理值机|酒店政策|抢票|入住须知|下单后|订单倒计时|刷证|订单有效期/.test(line)&&!explicit)){
        ignoreNext=!/\d{1,4}[-.年\/月:]\d{1,2}/.test(line);watch='';continue;
      }
      if(extra&&!explicit){watch='';continue;}
      let m,found=false;
      const dateRe=/(^|[^\d¥])(?:(19\d\d|20\d\d|21\d\d)\s*[-.年/]\s*)?(\d{1,2})\s*([-./月])\s*(\d{1,2})(?:日|号)?(?!\d|[.元折%])/g;
      const hourRe=/(^|[^\d])([01]?\d|2[0-3])(?:点|时|:)([0-5]\d)(?:分|:\d{2})?(?!\d)/g;
      const roleAt=(m,isClock)=>{
        const start=m.index+m[1].length,seg=line.slice(0,start),prev=seg.split(/\d(?:日|号)?[\s～至\-→,]+/).pop().slice(-16);
        const after=line.slice(m.index+m[0].length).trim().slice(0,9);
        const startRe=isClock?startTime:startDay;
        if(/^(?:前|后)(?:离店|到达|退房)/.test(after))return 'end';
        if(/^(?:前|后)入住/.test(after))return 'start';
        if((isClock?/\d:\d{2}/:/\d[-.月/]\d/).test(seg)&&/[至～~—→\-]\s*$/.test(seg))return 'end';
        if(endDay.test(prev)&&!startRe.test(prev))return 'end';
        if(startRe.test(prev)&&!endDay.test(prev))return 'start';
        if(/^(?:前|后)?(?:离店|到达|到站|抵达|退房|落地)/.test(after))return 'end';
        if(/^(?:前|后)?(?:入住|开车|发车|出发|起飞|入园|入馆)/.test(after))return 'start';
        
        if(endDay.test(line)&&!startRe.test(line))return 'end';
        if(startRe.test(line)&&!endDay.test(line))return 'start';
        return watch;
      };
      // Delayed journeys sometimes contain three clocks for one leg. Match
      // the adjacent label, not an earlier departure or a later arrival.
      function stampInfo(match,isTime,prior){
        let role=roleAt(match,isTime),rank=0;
        if(!transport)return {role,rank};
        const label=line.slice(0,match.index+match[1].length)
          .split(/\d{1,2}(?::|时|点)\d{2}分?/).pop().trim().slice(-18);
        const lead=label||(watch?lines[k-1]||'':'');
        if(/实际(?:出发|发车|开车|起飞|抵达|到达|落地)|变更后|改签后|调整后|最新(?:出发|发车|起飞|开车|抵达|到达)|改至|改为|调整为|推迟(?:至|到)|延误至/.test(lead)){
          rank=3;
          if(isTime&&!startTime.test(lead)&&!endDay.test(lead)&&prior.length&&prior[prior.length-1].role)
            role=prior[prior.length-1].role;
        }else if(/预计(?:出发|发车|开车|起飞|到达|抵达|落地|到站)/.test(lead))rank=2;
        if(!role)rank=0;
        return {role,rank};
      }
      while((m=dateRe.exec(line))){
        if(!m[2]&&m[4]==='.'&&!explicit&&!/周|星期/.test(line)&&!days.some(d=>d.k===k))continue;
        const md=two(+m[3])+'-'+two(+m[5]);
        if(!dateOK((m[2]||'2000')+'-'+md))continue;
        days.push({year:m[2]||'',md,...stampInfo(m,false,days),k});found=true;
      }
      while((m=hourRe.exec(line))){
        if(!explicit&&/待付款|待支付|支付剩余|还剩|后自动|超时|剩余时间|开抢|预售提醒/.test(line))continue;
        if(/KB\/S|Wi-?Fi|4G|5G|LTE|%|倒计时|营业时间|开放时间|客服|早餐|服务时间|入住办理|起售|开售|可用时间|退票|退款|时长|历时|耗时|需提前/i.test(line))continue;
        if(transport&&!explicit&&/时\d{2}分/.test(m[0])&&
            /[\u3400-\u9fff]{2,}\s+\d{1,2}时\d{2}分\s+[\u3400-\u9fff]{2,}/.test(line))continue;
        const {role,rank}=stampInfo(m,true,times);
        if(!role&&k===0&&line.match(/^\d\d?:\d\d\s*$/)&&lines.length>2)continue;
        if(!role&&kind==='stay'&&!days.length)continue;
        times.push({value:two(+m[2])+':'+m[3],role,rank,k});found=true;
      }
      watch=found||/(?:站|机场|城市|出发地|目的地|预订成功|预约成功)/.test(line)?'':endDay.test(line)&&!startDay.test(line)?'end':startDay.test(line)&&!endDay.test(line)?'start':'';
    }
    const priority=(list,role)=>list.filter(x=>x.role===role).sort((a,b)=>b.rank-a.rank)[0];
    const pick=list=>priority(list,'start')||list.find(x=>!x.role);
    const tail=(list,first)=>priority(list,'end')||list.find(x=>!x.role&&list.indexOf(x)>list.indexOf(first));
    const day=pick(days),clock=pick(times);
    let until=tail(days,day),last=tail(times,clock);
    if([day,until,clock,last].some(row=>row?.rank))notes.push('包含预计或变更后的时间，请按最新通知核实，不能据此判断实际准点情况');
    if(!day&&days.length)notes.push('只找到结束日期，请补充开始日期');
    if(kind==='stay'&&day&&!until){
      const re=lines[day.k].match(/(?:至|~|—|-)\s*(\d{1,2})[日号]/);
      if(re&&+re[1]>+day.md.slice(3))until={year:day.year,md:day.md.slice(0,3)+two(+re[1])};
    }
    if(kind!=='stay'&&until?.role!=='end'&&until?.md!==day?.md)until=null;
    if(clock&&last&&clock.value===last.value&&!until)last=null;
    if(!clock&&!last&&times.length===1&&times[0].role==='end')last=times[0];
    if(!clock&&kind)notes.push('未读到明确开始时间，留空则不发时刻提醒');
    if(times.filter(t=>t.role==='start').length>1||days.filter(d=>d.role==='start').length>1)notes.push('有多个时段，请核对是否含多段行程');
    const overnight=lines.some(s=>/\+1天?|次日到达|次日抵达|次日落地/.test(s)&&!conflicts.test(s));
    return {day,until,clock:clock?.value||'',last:last?.value||'',overnight};
  }
  function places(lines,kind,code){
    const flight=kind==='flight',travel=flight||kind==='train';
    const clean=v=>redact(v||'').replace(/^[\s:·.，|,·「【>]+|[\s」】|]+$/g,'').trim().slice(0,64);
    const labelValue=(re,max)=>{
      for(let i=0;i<lines.length;i++){
        const m=lines[i].match(re);if(!m)continue;
        const val=clean(m[1]||lines[i+1]).split(/(?:日期|时间|[出到]发?站[:：]|到达|目的地|入住日期|预订日期|退房|航班号|车次|门票类型|订单编号|实付|电话|[|,]|(?:19|20)\d{2}[年\-/.]|\d{1,2}[:月])/)[0].trim();
        if(val&&val.length<=max&&!privateLine.test(val)&&!header.test(val)&&!conflicts.test(val))return val;
      }
      return '';
    };
    const city=labelValue(/^(?:城市|所在城市|游玩城市|入住城市|目的城市|到达城市)\s*:?\s*(.*)$/i,20);
    let from='',to='',name=code;
    if(travel){
      from=labelValue(/^(?:始发站|出发地|出发站|出发机场|起点站|上车站|发站|起飞机场|出发城市|FROM)\s*:?\s*(.*)$/i,32);
      to=labelValue(/^(?:到达站|目的地|终点站|到站|抵达站|抵达机场|落地机场|到达机场|下车站|到达城市|TO)\s*:?\s*(.*)$/i,32);
      const points=[];
      for(const raw of lines){
        if(conflicts.test(raw)||header.test(raw)||/出发站:|到达站:|到站:|机场大巴|检票|值机|接送机|候车|检索|导航|天气|联系电话/.test(raw))continue;
        // In a line containing two complete station/airport names, ML Kit
        // can read the route arrow as a Chinese numeral. Do not replace 一 in names.
        const line=raw.replace(/(机场(?:\s?T\d)?)\s*一\s*(?=[\u3400-\u9fff]{2,14}机场)/g,'$1→')
          .replace(/站\s*一\s*(?=[\u3400-\u9fff]{2,9}站)/g,'站→')
          .replace(/([\u3400-\u9fff]{2,12})\s+(?:历时|耗时)?\s*\d{1,2}(?:小时|时|h)\s*(?:\d{1,2}(?:分钟|分|m))?\s+(?=[\u3400-\u9fff]{2,12})/i,'$1 ')
          .replace(/^(行程|去程|返程|单程|起止站|路线|乘车区间|出发|到达)[: ]*/,'').replace(/(\d{1,2}:\d{2})/g,' ').replace(code||'@',' ').trim();
        const route=line.match(/^([\u3400-\u9fffA-Za-z0-9· ]{2,24}?)\s*(?:→|➜|➡|>>?|—+|-+|至|到|往|飞往|开往|✈️?)\s*([\u3400-\u9fffA-Za-z0-9· ]{2,24})$/);
        if(route&&!/\d{2,}|订单|支付|时间|日期|时长|优惠|行程详情/.test(line)){from=from||clean(route[1]);to=to||clean(route[2]);}
        const re=flight?/[\u3400-\u9fff]{2,14}机场(?:\s?T\d)?/g:/[\u3400-\u9fff]{2,9}(?:火车站|高铁站|站)(?!台|点|信息)/g;
        for(const p of line.match(re)||[])if(!/始发|到达|出发|检票|列车|验票|取票|前往|铁路|下车|到站|进站|车站/.test(p))points.push(p);
        if(!flight&&!points.length&&/^[\u3400-\u9fff]{2,8}\s+[\u3400-\u9fff]{2,8}$/.test(line)&&/东|西|南|北/.test(line))points.push(...line.split(/\s+/));
      }
      // Some train layouts put two station names (no 站 suffix) above/below
      // the code. Only accept a tight pair near a code, never an arbitrary name.
      if(!flight&&code&&points.length<2){
        const ix=lines.findIndex(l=>l.toUpperCase().replace(/ /g,'').includes(code));
        if(ix>=0){
          const bare=lines.slice(Math.max(ix-4,0),ix+5).map(l=>l
            .replace(/(?:[01]?\d|2[0-3]):[0-5]\d(?:开|到|发)?/g,'').replace(/^(?:出发站|到达站|出发|到达)\s*:?\s*/,'').trim())
            .filter(l=>/^[\u3400-\u9fff]{2,9}$/.test(l)&&!header.test(l)&&!conflicts.test(l)&&
              !/票|检|订单|状态|取消|退款|出行|座|车次|车站|车厢|列车|火车|铁路|出发|行程|乘车|服务|公告|行李|支付|优惠|候补|到达|详情|时间|须知|人员|学生|成人|儿童|行笺|预订|凭证|旅客|查询|身份证|提示|无障碍|星期|^周[一二三四五六日天]$/.test(l));
          if(bare.length===2&&bare.some(x=>/(?:东|西|南|北|站|虹桥)$/.test(x))){
            from=from||clean(bare[0]);to=to||clean(bare[1]);
          }
        }
      }
      from=from||points[0]||'';
      to=to||points.find(p=>p!==from)||'';
      name=code||[from,to].filter(Boolean).join(' → ');
    }else if(kind){
      const hotel=kind==='stay';
      name=labelValue(hotel?/^(?:酒店名称|入住酒店|预订酒店|民宿名称|酒店名|酒店\s*:|HOTEL NAME)\s*:?\s*(.*)$/i:/^(?:景点名称|景区名称|场馆名称|预约场馆|参观场馆|游玩景点|票品名称|项目名称|商品名称|景区\s*:|景点\s*:|景区名|入园地点|预约地点|景点名)\s*:?\s*(.*)$/,64);
      const part=hotel?/(?:大酒店|酒店|旅馆|旅舍|宾馆|客栈|公寓|民宿|度假村|饭店|HOTEL)(?:[（(][^()（）]{1,18}[)）])?/i:/(?:景区|景点|博物院|博物馆|公园|美术馆|大剧院|展览馆|动物园|植物园|科技馆|风景区|景区|度假区|乐园|陵园|纪念馆|海洋馆|古镇|景点|长城|寺|古城|故宫|山庄|游船|熊猫基地)/;
      if(!name)for(const raw of lines){
        if(header.test(raw)||conflicts.test(raw)||/客服电话|酒店政策|附近酒店|导航|入住须知|联系酒店|地图|前往|门票订单|预约须知|营业时间|更多景点|酒店信息|酒店详情|景区详情|景区门票|酒店订单|酒店地址/.test(raw))continue;
        const s=clean(raw.replace(/^(?:[【(\[]?(?:门票|景区|酒店|住宿|预订|成人票|预订成功|预约成功|订单详情|已确认)[】)\]：: ]+)/,''));
        const m=part.exec(s);
        if(m&&m.index+m[0].length>=3&&m.index<36&&!/[:¥]|\d{4}[-年/]|入住|预订|使用|订单|离店|预约|入园/.test(s.slice(0,m.index))){name=s.slice(0,m.index+m[0].length);break;}
        if(!hotel&&/^[\u3400-\u9fff·]{2,22}(?:成人|学生|儿童|全价)?门票/.test(s)){
          name=s.replace(/(?:成人|学生|儿童|全价)?门票.*$/,'');break;
        }
      }
    }
    return {from:clean(from),to:clean(to),city:clean(city),name:clean(name)};
  }
  function evidence(t,data,flat){
    const tag=cityKey(t.city),s=compact([data.from,data.to,data.city,data.name].join('|'));
    const city=tag.length>=2&&(s.includes(tag)||flat.includes(tag));
    const stop=t.days.some(d=>[d.draft?.origin,d.draft?.destination,...(d.draft?.stops||[]).map(p=>p.name)]
      .some(n=>{const key=compact(n);return key.length>=3&&(s.includes(key)||flat.includes(key));}));
    const destination=tag.length>=2&&cityKey(data.to).includes(tag);
    return {city,stop,destination};
  }
  function finishDates(parts,year,kind){
    let date=parts.day&&year?year+'-'+parts.day.md:'',endDate='';
    if(!dateOK(date))date='';
    if(parts.until){
      const y=parts.until.year||(date?String(Number(year)+(parts.until.md<parts.day.md?1:0)):'');
      if(y&&dateOK(y+'-'+parts.until.md))endDate=y+'-'+parts.until.md;
    }else if(parts.overnight&&date&&['train','flight'].includes(kind))endDate=stamp(date,1);
    if(endDate&&date&&endDate<date)endDate='';
    return {date,endDate};
  }
  function match(data,trips,flat='',partial=null){
    const rows=[];
    for(const t of trips){
      if(t.trash||!t.days?.length)continue;
      const last=stamp(t.date,t.days.length-1),geo=evidence(t,data,flat);
      const candidates=data.date?[data.date]:partial?.day&&!partial.day.year?
        [...new Set([t.date.slice(0,4),last.slice(0,4)])].map(y=>y+'-'+partial.day.md).filter(dateOK):[];
      for(const day of candidates){
        const inside=day>=t.date&&day<=last;
        const overlaps=!inside&&day<t.date&&data.endDate>=t.date&&stamp(day,60)>=t.date;
        if(!inside&&!overlaps)continue;
        const score=(inside?10:6)+(geo.stop?9:0)+(geo.city?6:0)+(geo.destination?2:0);
        rows.push({uid:t.uid,date:day,score,strong:geo.city||geo.stop,reason:[inside?'日期吻合':'行程重叠',geo.city?'城市吻合':'',geo.stop?'地点吻合':''].filter(Boolean).join(' · ')});
      }
    }
    rows.sort((a,b)=>b.score-a.score);
    const lead=rows[0];
    const tied=rows[1]&&lead.score-rows[1].score<3;
    if(lead?.strong&&!tied)return {uid:lead.uid,date:lead.date,reason:lead.reason};
    return {uid:'',date:data.date||'',reason:tied?'多份行程可能匹配，请选择':lead?'只有日期吻合，请选择行程':'未匹配到行程，请选择或新建'};
  }
  function parse(raw,trips=[]){
    const src=linesOf(raw),notes=[];
    const lines=src.filter((line,i)=>{
      if(privateLine.test(line))return false;
      // Stand-alone private labels in a separate OCR block may precede the value.
      const prev=src[i-1]||'';
      return !(privateLine.test(prev)&&/^(?:乘车人|乘机人|旅客姓名|联系人|姓名|预订人|入住人|游客姓名|证件号码?|订单编号|订单号|手机号|联系电话|验证码|取票码|凭证号|护照号|票号|PASSENGER|PHONE)\s*:?$/i.test(prev));
    });
    const {kind,code,mixed,multi}=detect(lines.filter(s=>!conflicts.test(s)));
    const info=places(lines,kind,code),parts=temporal(lines,kind,notes),price=getAmount(lines);
    const full=lines.join('\n');
    const status=/(?:已取消|已全额退款|已退款|已退票|退款成功|退票成功|订单关闭|交易关闭|订单取消成功|已退订|CANCELLED|REFUNDED)/i.test(full)?'cancelled':
      /(?:已使用|已核销|已离店|行程已完成|已乘车|已登机|已入住并离店)/.test(full)?'used':
      /待支付|待付款|待确认|未支付|正在出票|候补中|退票中|退款中|审核中|未出票|改签中|预订失败|预约失败/.test(full)?'pending':
      /出票成功|已出票|预订成功|预约成功|购票成功|预订已确认|已确认|已预订|待出行|待入住|待使用|预定成功|已支付|预订完成|BOOKING CONFIRMED|TICKETED/i.test(full)?'confirmed':'pending';
    if(!kind||mixed)notes.push(mixed?'同时含多种订单，请检查类型':'未确定类型，请手动选择');
    if(multi)notes.push('检测到多个班次，请裁成每张一笔后重试，或逐项核对');
    if(!info.name)notes.push('名称或班次待补充');
    if(price.ambiguous)notes.push('有多个金额，未自动填价');
    if(price.cents!=null&&!price.paid&&!price.due)notes.push(price.face?'仅为票面价格，不含可能另付的费用':'金额取自订单合计，非实付凭证');
    const amountKind=price.cents==null?'':price.paid?'paid':price.due?'due':price.face?'face':'total';
    const provider=/铁路\s*12306|12306\.CN|中国铁路|铁路客户服务中心/.test(full.toUpperCase())||kind==='train'&&/^12306$/m.test(full)&&!/携程|CTRIP/i.test(full)?'rail':/携程|CTRIP/i.test(full)?'ctrip':'';
    const data={kind,status,amountKind,provider,...info,...finishDates(parts,parts.day?.year,kind),time:parts.clock,endTime:parts.last,cents:price.cents??null};
    const flat=compact(lines.filter(s=>!conflicts.test(s)).join('|'));
    const link=match(data,trips,flat,parts);
    if(parts.day&&!parts.day.year){
      if(link.date){Object.assign(data,finishDates(parts,link.date.slice(0,4),kind));notes.push('年份来自匹配行程，请核对');}
      else notes.push('票面仅见 '+parts.day.md+'，请补全年份');
    }else if(!data.date)notes.push('出行日期待填写');
    if(data.endDate&&data.date&&stamp(data.date,60)<data.endDate){data.endDate='';notes.push('结束日期跨度较大，请手动核对');}
    if(kind==='stay'&&!data.endDate)notes.push('离店日期待核对');
    if(data.date&&data.endTime&&!data.endDate&&data.time&&data.endTime<data.time)notes.push('可能跨天，请补充到达日期');
    if(status==='cancelled'||status==='used')notes.push('这笔记录不会安排出行提醒');
    // General screenshot imports must not steal a multi-day itinerary from the guide reader.
    const orderEvidence=/出票|订单详情|订单金额|订单状态|待入住|待支付|待出行|待使用|已预订|支付金额|实付|预订成功|预约成功|退房(?:时间|日期)|登机口|检票口|车次:|航班号|电子凭证|TICKETED|BOOKING CONFIRMED/i.test(full);
    return {data,uid:kind&&!mixed&&!multi?link.uid:'',reason:multi||mixed?'存在多段或多类信息，暂不自动关联':link.reason,
      multi:!!multi,notes,confident:!!(kind&&info.name&&parts.day&&!mixed&&!multi&&orderEvidence)};
  }
  function duplicate(t,row){
    return (t.orders||[]).find(o=>o.date===row.date&&o.kind===row.kind&&
      (compact(o.name)===compact(row.name)||['flight','train'].includes(o.kind)&&
      !!compact(row.name).match(/^[A-Z\d]{2,7}$/)&&compact(o.name).startsWith(compact(row.name))&&!/\d/.test(compact(o.name)[compact(row.name).length]||''))&&
      (!o.time||!row.time||o.time===row.time)&&(!o.endDate||!row.endDate||o.endDate===row.endDate));
  }
  // A second screenshot can describe a later state of a booking. Never merge
  // on time alone, pick one of several travellers or overwrite unobserved fields.
  function revision(t,row){
    const equal=(a,b)=>String(a||'').normalize('NFKC').replace(/\s+/g,'').toUpperCase()===
      String(b||'').normalize('NFKC').replace(/\s+/g,'').toUpperCase();
    if(!row?.name||!row.date||!row.kind)return null;
    const options=(t?.orders||[]).filter(o=>o.kind===row.kind&&o.date===row.date&&equal(row.name,o.name));
    if(options.length!==1)return null;
    const old=options[0], patch={};
    if(!['pending','confirmed'].includes(old.status)||
       ['from','to','provider','city'].some(k=>old[k]&&row[k]&&!equal(old[k],row[k])))return null;
    // A cancelled/used ticket may show a refund or check-in timestamp instead of
    // the original fare/departure. Only offer the explicitly recognized status.
    if(['cancelled','used'].includes(row.status))patch.status=row.status;
    else {
      if(row.status==='confirmed'&&old.status==='pending')patch.status=row.status;
      const timing={};
      for(const k of ['time','endDate','endTime'])if(row[k]&&row[k]!==old[k])timing[k]=row[k];
      const n={...old,...timing};
      if((!n.endDate||n.endDate>=n.date)&&(!n.time||!n.endTime||n.endDate>n.date||n.endTime>=n.time)
          &&(n.kind!=='stay'||!n.endTime||n.endDate))Object.assign(patch,timing);
      const rank={paid:5,manual:4,due:3,total:2,face:1};
      if(row.cents!=null&&(old.cents==null||rank[row.amountKind]>=(rank[old.amountKind]||0))&&
          (old.cents!==row.cents||old.amountKind!==row.amountKind)){
        patch.cents=row.cents;patch.amountKind=row.amountKind;
      }
    }
    return Object.keys(patch).length?{id:old.id,patch}:null;
  }
  return {parse,match,duplicate,revision,kinds,dateOK,timeOK,stamp};
})();
if(typeof module!=='undefined')module.exports=Tickets;
