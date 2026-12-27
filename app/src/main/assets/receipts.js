'use strict';
// Untrusted documents → draft rows. No IO, price lookups, writes, account access or payments.
// Money is expressed in fen. Missing or inconsistent fields remain missing until reviewed.
const Receipts = (() => {
  const sources = Object.freeze({
    alipay:'支付宝',wechat:'微信支付',invoice:'发票',train:'火车票',ride:'出行单',
    card:'银行卡',shop:'购物小票',meal:'餐饮单',hotel:'住宿单',ticket:'门票',custom:'自定义',other:'其他凭证'
  });
  const issues = Object.freeze({refund:'退款或红字冲销',income:'收入或收款',void:'交易关闭或已作废',
    due:'未付款或待确认',foreign:'非人民币，需另行换算',transfer:'转入或非支出',
    zero:'实付为零，无支出',uncertain:'无法确定收支方向'});
  const categories=['餐饮','交通','住宿','门票','购物','娱乐','其他'];
  const norm = x=>String(x??'').slice(0,20000).normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g,'')
    .replace(/[−–﹣]/g,'-').replace(/￥/g,'¥').replace(/[\t \u00a0]+/g,' ').trim();
  const safe = (x,n=70)=> norm(x).replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|(?:\+?\d[- ()]*){7,}|[\w.-]{16,}/gi,'')
    .replace(/(?:商户|交易|支付|业务|订单|发票|车票|凭证|证件|身份|税务|账户|参考|流水|联系)(?:单号|号|编号|代码|证|账号|方式|电话|号码|识别号|ID)\s*[:：]?\s*\S*/gi,'')
    .replace(/[<>{}\r\n]/g,' ').replace(/\s{2,}/g,' ').trim().slice(0,n);
  const compact=x=>norm(x).replace(/ +/g,'');
  const number=String.raw`(?:\d{1,3}(?:,\d{3})+|\d{1,8})(?:\.\d{1,2})?`;
  const currency=String.raw`(?:¥|RMB|CNY|人民币)`;
  const cash=String.raw`(?:[+\-]\s*)?(?:${currency}\s*)?[+\-]?\s*${number}(?:\s*(?:元|圆|CNY|RMB))?(?![\d,.:/年月日%])`;
  function fen(x){
    if((compact(x).match(/[+-]/g)||[]).length>1)return null;
    const match=compact(x).match(new RegExp('^(?:[+-])?'+currency+'?[+-]?('+number+')(?:元|圆|CNY|RMB)?$','i'));
    if(!match)return null;
    const [whole,frac='']=match[1].replace(/,/g,'').split('.');
    const v=Number(whole)*100+Number(frac.padEnd(2,'0'));
    return v>0&&v<=1e9?v:null;
  }
  function chinesePrice(x){
    const s=compact(x).replace(/[圆圓]/g,'元').replace(/貳/g,'贰').replace(/參/g,'叁').replace(/陸/g,'陆').replace(/萬/g,'万');
    const digits='零壹贰叁肆伍陆柒捌玖';
    const m=s.match(/([零壹贰叁肆伍陆柒捌玖拾佰仟万]{1,19})元(?:零?([壹贰叁肆伍陆柒捌玖])角)?(?:零?([壹贰叁肆伍陆柒捌玖])分)?(?:整|正)?/);
    if(!m)return null;
    let total=0,group=0,current=0,last=1e4;
    for(const c of m[1]){
      if(c==='万'){
        if(total||!(current+group))return null;
        total=(group+current)*1e4;last=1e4;group=0;current=0;
      }else if(digits.includes(c)){
        if(current)return null;
        current=digits.indexOf(c);
      }else {
        const unit={拾:10,佰:100,仟:1000}[c];
        if(unit>=last||(!current&&(unit!==10||group)))return null;
        group+=(current||1)*unit;current=0;last=unit;
      }
    }
    const cents=(total+group+current)*100+Math.max(0,digits.indexOf(m[2]))*10+Math.max(0,digits.indexOf(m[3]));
    return cents>0&&cents<=1e9?cents:null;
  }
  function day(s,ref=''){
    // Amounts such as -12.25 and +11.30, and a date-like fragment
    // of an order number must never default to a trip day.
    const raw=norm(s).replace(/ *(年|月|日) */g,'$1').replace(/(\d) *([./-]) *(?=\d)/g,'$1$2')
      .replace(/(?:发票|订单|交易|流水|商户|票据|证件|车票|税|跟踪)(?:号|编号|号码|代码|单号|识别号) *:? *[\w.-]+/gi,'');
    const m=raw.match(/(?:^|[^\d])((?:19|20|21)\d\d)[年./-](1[0-2]|0?[1-9])[月./-](3[01]|[12]\d|0?[1-9])(?=日|号|$|[^\d元圆¥%])/)
      ||raw.match(/(?:^|(?:时间|日期|开票日|消费日)[:\s]*)((?:19|20|21)\d\d)(0[1-9]|1[0-2])([12]\d|0[1-9]|3[01])(?=$|[ T\n])/m)
      ||raw.match(/(?:^|[^A-Za-z\d¥+/\-.])()(1[0-2]|0?[1-9])[月/-](3[01]|[12]\d|0?[1-9])(?=日|号|$|[^\d元圆¥%车座排])/);
    if(!m)return '';
    const fmt=v=>String(v).padStart(2,'0');
    const ok=date=>{const d=new Date(date+'T12:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===date};
    const md='-'+fmt(m[2])+'-'+fmt(m[3]);
    if(m[1])return ok(m[1]+md)?m[1]+md:'';
    if(!ok(ref))return '';
    const year=+ref.slice(0,4);
    return [year,year+1,year-1].map(y=>y+md).filter(ok)
      .sort((a,b)=>Math.abs(Date.parse(a)-Date.parse(ref))-Math.abs(Date.parse(b)-Date.parse(ref)))[0]||'';
  }
  function classify(s){
    if(/铁路电子客票|铁路客票|12306|火车票|高铁票|中国铁路|车厢|检票口|(?:[GCDZTKYS]\d{1,4}次?)[\s\S]{0,30}(?:站|座)/i.test(s))return 'train';
    if(/发票|价税合计|纳税人识别号|税额合计/.test(s))return 'invoice';
    if(/支付宝|花呗|余额宝|蚂蚁金服|芝麻信用/.test(s))return 'alipay';
    if(/微信|财付通|零钱通|零钱支付|商户全称|转账说明|收款方名片|商户单号/.test(s))return 'wechat';
    if(/打车|网约车|里程费|滴滴|出租车|行程单|航班|乘机|机票|车费/.test(s))return 'ride';
    if(/入住|房费|房型|酒店|民宿/.test(s))return 'hotel';
    if(/景区|门票|入园/.test(s))return 'ticket';
    if(/刷卡单|签购单|持卡人|借记卡|信用卡消费|POS机/i.test(s))return 'card';
    if(/餐饮|用餐|用膳|桌号|餐位|餐费|点餐/.test(s))return 'meal';
    if(/销售单|购物|小票|收银|找零|零售|超市|收据/.test(s))return 'shop';
    return 'other';
  }
  function category(name,source='other'){
    const x=compact(name);
    if(/餐|饮|咖啡|饭|小吃|面包|奶茶|烧烤|面馆|火锅|美食|麦当劳|肯德基|早餐|晚饭|外卖|酒吧|果汁/.test(x))return '餐饮';
    if(/公交|地铁|停[车场]|单车|租车|高速|加油|充电|[出打]租?车|机票|航空|高铁|铁路|12306|火车|滴滴|过路|交通|船票/.test(x))return '交通';
    if(/酒店|住宿|旅馆|宾馆|民宿|房费/.test(x))return '住宿';
    if(/门票|景区|游园|乐园/.test(x))return '门票';
    if(/超市|购物|便利店|商场|纪念品|特产|商店|百货|零售/.test(x))return '购物';
    if(/电影|演出|演唱会|剧院|娱乐|KTV/i.test(x))return '娱乐';
    return ({train:'交通',ride:'交通',shop:'购物',ticket:'门票',meal:'餐饮',hotel:'住宿'})[source]||'其他';
  }
  function risk(text,amount='',direction=''){
    const s=compact(text).replace(/(?:申请退款|退款规则|退款说明|退款政策|退款帮助|退款须知|退改规则|不支持退款|退款金额[:]?¥?0(?:\.0{1,2})?(?:元)?(?!\d|[.,]\d))/g,'');
    if(/(?:实际支付|实付(?:款|合计)?|实收|本次扣款|实际扣款|最终支付|付款金额|交易金额|支付金额)(?:金额)?[:=]?(?:¥|CNY|人民币)?[+-]?0(?:\.0{1,2})?元?(?!\d|[.,]\d|:|\/|[年月日])/i.test(s.replace(/\n+/g,'')))return 'zero';
    if(/退款|退回|退货|红字|红冲|红票|已退|撤销|冲正|退票|退费|退钱|返还|已冲销/.test(s)||direction==='refund')return 'refund';
    if(/失败|已取消|已关闭|交易关闭|已失效|作废|已过期|已撤销|已拒绝/.test(s)||direction==='void')return 'void';
    if(/待付款|未付|未支付|支付中|等待付款|待支付|待收款|去付款|去支付|待确认|待入账/.test(s)||direction==='due')return 'due';
    if(/(?:港币|美元|美金|欧元|日元|韩元|澳门元|新台币|英镑|泰铢|[$€₩£]|(?:USD|HKD|JPY|EUR|GBP|THB|KRW|TWD)\b)/i.test(norm(text))||direction==='foreign')return 'foreign';
    if(/^(?:收入|收|入账|income)$/.test(direction)||/收到转账|收款成功|已收钱|已收款|收款到账|已到账|对方已付款|转入成功|转账收入|收支类型:?收入/.test(s)||/\+/.test(amount))return 'income';
    if(/^(?:不计收支|中性交易|不计入收支|转入|\/|transfer)$/.test(direction)||/余额转入|转入零钱|提现成功|本次不计入收支/.test(s))return 'transfer';
    return '';
  }
  function total(text,source){
    // Prefer amounts actually paid over list prices, coupons, change and balances.
    const cleaned=text.replace(/([¥.\d]) +([.,])/g,'$1$2').replace(/([.,]) +(\d)/g,'$1$2')
      .replace(/(?<=\d) +(?=元)/g,'').replace(/[ \t]+/g,' ');
    const tight=cleaned.replace(/(?<=[\u3400-\u9fff]) (?=[\u3400-\u9fff])/g,'');
    const labeled=labels=>{
      const re=new RegExp('(?:'+labels+')(?:\\s*\\(?(?:人民币|CNY|元|含税)\\)?)?[ \\n:：=·]*('+cash+')','gi');
      const choices=[...tight.matchAll(re)].filter(m=>{
        if(/(?:单价|折扣|原价|优惠|抵扣|折让|红包|余额|减免|找零|积分|立减|税额|押金|找回|退还|退款)$/.test(tight.slice(Math.max(0,m.index-6),m.index)))return false;
        // A status label immediately followed by a timestamp is not a four-digit amount.
        return !/^[12]\d{3}$/.test(m[1])||!/^[-年]/.test(tight.slice(m.index+m[0].length));
      }).map(m=>({raw:m[1],cents:fen(m[1])})).filter(r=>r.cents!=null);
      if(new Set(choices.map(r=>r.cents)).size>1)return {raw:'',cents:null,issue:'找到多个不同合计，请核对'};
      return choices[0];
    };
    if(/发票|价税合计|小写/.test(text)){
      const small=labeled('\\(?小写\\)?|价税合计(?!\\s*[（(]?大写)|含税合计|含税金额');
      const large=chinesePrice(tight);
      if(small&&large&&small.cents!==large)return {raw:'',cents:null,issue:'大小写金额不一致'};
      if(small||large)return small||{raw:'',cents:large};
      if(source==='invoice')return {raw:'',cents:null,issue:'未找到含税合计'};
    }
    for(const labels of [
      '实际支付(?:金额)?|实付(?:款|金额|合计)?|实收(?:款|金额|合计)?|最终支付|实际扣款(?:金额)?|本次扣款(?:金额)?|实扣(?:金额)?|已支付(?:金额)?',
      '支付金额|付款金额|消费金额|交易金额|交易额|支出金额|转账金额|扣费金额|付款合计|扣款金额|支付总额|消费总额|本次消费',
      '票价(?:金额)?|车票金额|票面金额|运价|含税价|票款|订单实付',
      '支付成功|付款成功|扣款成功|成功支付|支付完成|交易成功|已付款|已支出|扫码付款|已扣款',
      '总金额|订单金额|订单总价|总计|合计金额|总价|合计|小计金额|应付金额|应收金额|金额|总额|总共|共计|花费|小写金额|合共|GRAND TOTAL|TOTAL'
    ]){
      const found=labeled(labels);if(found)return found;
    }
    const options=[];
    const add=(raw,rank)=>{const cents=fen(raw);if(cents)options.push({raw,cents,rank});};
    const lines=tight.split('\n');
    for(let i=0;i<lines.length;i++){
      const line=lines[i].trim();
      if(/余额(?!宝)|优惠|立减|减免|折扣|抵扣|红包已减|折后省|共省|已省|补贴|折让|积分|找[零回]|应找|赠送|原价|税额|单价|押金|可用额度|服务费率|待还|限额|手续费/.test(line))continue;
      if(/(?:订单号|交易单号|流水号|商户单号|卡号|账号|发票号码|二维码|联系电话|识别号|车次号|开票日期|车厢|检票口|车站|联系电话|时间[: ]+|日期[: ]+)/.test(line))continue;
      const only=line.match(new RegExp('^('+cash+')$','i'));
      if(only&&/[¥+\-元圆.]|CNY|RMB/i.test(line)){add(only[1],/^[+\-]|^¥[+\-]/.test(line)?4:/[¥元圆]/.test(line)?3:1);continue;}
      const matches=[...line.matchAll(new RegExp('(?:^|[^\\d.,:/年月日时])((?:[+\\-]\\s*)?'+currency+'\\s*[+\\-]?\\s*'+number+'(?:元|圆)?|[+\\-]?'+number+'\\s*(?:元|圆)|[+\\-]'+number+')(?![\\d,.:/%])','gi'))];
      for(const m of matches)add(m[1],/^[+\-]/.test(m[1])?4:2);
      if(!matches.length&&source==='custom'){
        const loose=line.match(new RegExp('(?:^|[ :：=，,])('+number+')$'));
        if(loose&&!/[:：]\d\d$/.test(line.replace(/^[^0-9:]+:/,' '))&&!/年|月|[日号]$/.test(line))add(loose[1],1);
      }
    }
    options.sort((a,b)=>b.rank-a.rank);
    if(options.length&&new Set(options.filter(r=>r.rank===options[0].rank).map(r=>r.cents)).size===1)return options[0];
    return {cents:null,raw:'',issue:options.length?'金额不唯一，请核对小计与实付':'未识别到明确的人民币金额'};
  }
  const noise=/^(?:小票$|购物小票$|消费$|收据$|支付宝|微信支付|支付详情|账单详情|支付凭证|交易详情|交易记录|账单记录|全部账单|电子凭证|支付方式|交易方式|商家服务|订单详情|交易时间|订单时间|创建时间|账单分类|交易类型|付款方式|交易状态|¥?[\d .,:\-+]+(?:元|圆)?$|.{0,4}发票(?:[号码代码]*)?$|付款成功|支付成功|已支付|交易成功|已付款|已完成|支付完成|交易完成|支付有优惠|退款成功|已退款|已全额退款|收款成功|当前状态|商品说明$|备注$|时间$|日期$|返回$|交易单号|商户单号|商户订单号|订单号|金额$|合计|余额|原价|折扣|优惠|税额|价税合计|收支|银行卡|收款方$|商户全称$|支出$|收入$|服务$|经营|联系|扫码付款$|转账$|商户消费$|二维码|账单服务)/;
  function nameOf(text,source){
    if(source==='train'){
      const train=text.toUpperCase().match(/(?:^|[^A-Z])([GCDKZTYSL]\d{1,4})(?!\d)/);
      if(train)return train[1]+' 火车票';
    }
    const learn=raw=>{
      const s=safe(raw).replace(/^(?:(?:商品|商家|收款方|商户|付款给|付给|扫码付款给|消费|用途|项目|名称|店名|摘要|内容|交易对方|商品说明|商户全称|服务名称|记账|事项|项目名称|销售方)(?:名称|信息)?[ :]+|\d{1,2}[/.月]\d{1,2}日? +|\d{1,2}:\d\d(?:\d\d)?\s*)/,'')
        .replace(/(?:[+\-]?\s*(?:¥\s*)?\d[\d,.]*\s*(?:元|圆)?|[\s:，,|]+)$/g,'').replace(/[ :,=|]+$/,'').trim();
      if(!s||s.length>58||!/[a-z\u3400-\u9fff]/i.test(s)||noise.test(s)||/账号|[号款]码|[大金小]写|纳税|购[方买]|密码|卡\(|尾号|收银员|开户行|税率|折扣|钱包余额|交易日期|时间[: ]|日期[: ]|[年月日:/-]\d|(?:^|\D)\d{1,2}[:-]\d{2}|\d{4}年|转入|交易[号状]|[\d¥]元|支付方式|付款方式|退款金额/.test(s))return '';
      return s;
    };
    const lines=text.split('\n').map(v=>v.replace(/^(商家|商户|商店|店铺|销售方|对方)?各称(?=[ :]|$)/,'$1名称')
      .replace(/^(?:商 户|商 家) 名 称/,'商户名称').replace(/^销 售 方 ?(?:名 称|各 称)/,'销售方名称'));
    const labels=/^(?:商户全称|商家名称|商户名称|商家简称|店铺名称|店名|收款单位|收款商户|收款方|交易对方|对方名称|消费商户|付给|付款给|供应商|销售方(?:名称)?|酒店名称|商家|酒店|店铺|商品说明|商品名称|商品|摘要|用途|项目名称|事项|内容|商户|品名|餐厅|项目|账单名|名称)[: ]*/;
    for(let i=0;i<lines.length;i++){
      if(noise.test(lines[i])&&/消费$/.test(lines[i])||!labels.test(lines[i])||/^名称/.test(lines[i])&&source==='invoice'&&!/销售方/.test(lines[i-1]||''))continue;
      const tail=lines[i].replace(labels,'')||lines[i+1]||'';
      const v=learn(tail.replace(/^(?:名称|各称)[: ]*/,'').split(/(?:付款|交易|支付)时间|支付方式|(?:实付|合计|金额|总额|总计)[:¥ ]/)[0]);if(v)return v;
    }
    if(source==='invoice'){
      const item=text.match(/\*([^*\n]{1,15})\*([^ \n¥*]{1,28})/);return item?safe(item[2]||item[1]):'';
    }
    for(const line of lines.slice(0,9)){const name=learn(line);if(name)return name;}
    return '';
  }
  function dateOf(text,ref){
    for(const tag of ['付款时间|支付时间|交易时间|交易日期|消费时间|消费日期|扣款时间|交易成功时间|支付日期|记账日期','开票日期|乘车日期|出发日期|下单时间|日期|时间']){
      const m=text.match(new RegExp('(?:'+tag+')[:\\s]*([^\\n]{4,36})'));
      if(m){const d=day(m[1],ref);if(d)return d;}
    }
    return day(text,ref);
  }
  function single(input,ref,source=''){
    const text=norm(input).split(/\n/).map(s=>s.trim()).filter(Boolean).join('\n');
    source=Object.prototype.hasOwnProperty.call(sources,source)?source:classify(compact(text));
    const cash=total(text,source);
    let issue=risk(text,cash.raw);
    if(!issue&&source==='invoice'&&/[-−]/.test(cash.raw))issue='refund';
    if(!issue&&/收钱码收款|向你转账|你已收款|收款到账|我的收入|^收入\s*$/m.test(text))issue='income';
    const name=nameOf(text,source);
    return {source,name,category:category(name,source),cents:issue==='foreign'||issue==='zero'?null:cash.cents,
      date:dateOf(text,ref),issue,warning:cash.issue||(!name?'请补充账目名称':'')};
  }

  function listed(text,source,ref){
    const lines=text.split(/\n/).map(r=>r.trim()).filter(Boolean);
    if(lines.length>900)return [];
    if(/流水号|交易单号|发票代码|价税合计|订单编号|支付时间|退款金额|^实际?付款?[: ]/m.test(text))return [];
    const group=[];
    const amount=new RegExp('(?:^|[^\\d/:.-])([+-]\\s*(?:¥\\s*)?'+number+')(?:元)?\\s*$');
    const personal=new RegExp('^(.{1,55}?)\\s*[:=,，| ]\\s*([+-]?\\s*¥?\\s*'+number+')(?:元)?\\s*$');
    let last='',md='';
    for(const line of lines){
      if(/本月支出|本月收入|[收支]入?合计|共计|合计|总计|总支出|总收入|筛选|账单详情|全部分类|全部账单|支出.*收入|优惠|原价|立减|折扣|余额|折后|折让/.test(line))continue;
      const foundDay=day(line,ref);
      if(foundDay)md=foundDay;
      const match=line.match(amount);
      const diy=source==='custom'&&line.match(personal);
      if(!diy&&!match){
        if(!foundDay&&!noise.test(line)&&!line.match(/^[\d .:/月日-]+$/))last=line;
        else if(foundDay&&group.length&&!group[group.length-1]._dated) {
          // Statement lists often put the date immediately *below* the merchant.
          group[group.length-1].date=md;group[group.length-1]._dated=true;
        }
        continue;
      }
      const raw=diy?diy[2]:match[1];
      const n=(diy?diy[1]:line.slice(0,line.indexOf(raw))).replace(/(?:\d{4}[-./年])?\d{1,2}[-./月]\d{1,2}日?|\d{1,2}:\d\d(?::\d\d)?/g,'').trim();
      const name=safe(n||last);
      if(!name||noise.test(name)||!/[a-z\u3400-\u9fff]/i.test(name))continue;
      const issue=risk([name,line].join(' '),raw);
      group.push({source,name,category:category(name,source),cents:issue==='foreign'?null:fen(raw),date:foundDay||md,
        issue,warning:'',_dated:!!foundDay});
      last='';
    }
    return group.map(({_dated,...v})=>v);
  }
  function parse(input,ref='',hint=''){
    const text=norm(input);if(!text)return [];
    const source=Object.prototype.hasOwnProperty.call(sources,hint)?hint:classify(compact(text));
    const parts=text.split(/(?:^|\n)[ \t]*-{3,} *(?:\n|$)/).filter(x=>x.trim());
    if(parts.length>1&&(source==='custom'||parts.every(x=>/\d{1,6}\.\d\d|[¥元]/.test(x))))
      return parts.slice(0,100).map(s=>single(s,ref,hint));
    if(['alipay','wechat','other','custom','card'].includes(source)){
      const group=listed(text,source,ref);
      if(group.length>1)return group;
    }
    return [single(text,ref,source)];
  }
  // Native import forwards only projected columns, never accounts, card or order IDs.
  function fromTable(rows,ref=''){
    return rows.map(entry=>{
      const [provider,stamp,merchant,product,kind,flow,amount,status]=entry;
      const memo=[product,merchant,kind,status,amount].join(' ');
      const source=Object.prototype.hasOwnProperty.call(sources,provider)?provider:classify(memo);
      const name=safe(merchant)||safe(product)||safe(kind);
      const direction=compact(flow);
      const cents=fen(amount);
      let issue=risk([status,kind,amount,flow].join(' '),norm(amount),direction);
      if(!issue&&direction&&!/^(?:支出|支|付款|借|消费|付款支出|expense)$/i.test(direction))issue='uncertain';
      if(!issue&&!direction&&source!=='custom'&&!/^[-−]/.test(norm(amount)))issue='uncertain';
      return {source,name,category:category(memo,source),cents:issue==='foreign'?null:cents,
        date:day(stamp,ref),issue,warning:cents?'':'金额未识别'};
    });
  }
  function fromVision(raw,local){
    let obj;
    try{obj=JSON.parse(String(raw).slice(0,12000).replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi,''))}
    catch{return null;}
    if(!obj||obj.bill!==true||typeof obj.name!=='string'||!['expense','income','refund','void','foreign','due','unknown'].includes(obj.direction))return null;
    const name=safe(obj.name),source=typeof obj.source==='string'&&Object.prototype.hasOwnProperty.call(sources,obj.source)?obj.source:local?.source||'other';
    const date=typeof obj.date==='string'&&/^\d{4}-\d\d-\d\d$/.test(obj.date)&&day(obj.date)===obj.date?obj.date:'';
    const cents=(obj.currency==='CNY'&&typeof obj.amount==='string'&&/^\d{1,8}(\.\d{1,2})?$/.test(obj.amount))?fen(obj.amount):null;
    const issue=local?.issue||risk(name,'',obj.direction)||(obj.currency!=='CNY'?'foreign':obj.direction==='unknown'?'uncertain':'');
    let warning='';
    if(local?.cents&&cents&&local.cents!==cents)warning='AI 与本机识别金额不同，请重新填写';
    else if(local?.date&&date&&local.date!==date)warning='日期识别不同，请核对';
    return {source,name,category:categories.includes(obj.category)?obj.category:category(name,source),
      cents:issue==='foreign'||(cents&&local?.cents&&cents!==local.cents)?null:cents,date,issue,warning,ai:true};
  }
  function duplicates(row,existing){
    const key=s=>compact(s).replace(/[^\p{L}\d]/gu,'').toLowerCase();
    return !!row.cents&&existing.some(saved=>{
      if(saved.cents!==row.cents||saved.date&&row.date&&saved.date!==row.date)return false;
      const a=key(row.name),b=key(saved.name);
      return !a||!b||a===b||Math.min(a.length,b.length)>=2&&(a.includes(b)||b.includes(a))||
        !!(row.category&&row.category!=='其他'&&row.category===saved.category);
    });
  }
  return {sources,issues,categories,category,fen,day,parse,fromTable,fromVision,duplicates};
})();
if(typeof module!=='undefined')module.exports=Receipts;

