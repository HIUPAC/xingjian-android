'use strict';
// node --test tests/ui.cjs
// PLAYWRIGHT_CORE 可指定 playwright-core 模块目录，CHROMIUM_PATH 可指定 Chromium 可执行文件。
// 模拟 Android Host 与移动视口。每个用例只访问本地 index.html，禁用网络并隔离存储。
const {before, after, test} = require('node:test');
const assert = require('node:assert/strict');
const useLocalWebView = require('./webview.js');
const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
let browser;
before(async () => {
  browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM_PATH || undefined});
});
after(async () => { if (browser) await browser.close(); });

// 与 MainActivity.Bridge 对齐。localStorage 只用于在测试上下文模拟 Android 设备文件。
// 不生成密钥，不调用地图、系统分享或模型服务。
function installMock(initiallyConfigured) {
  const key = 'mock-journeys';
  let revision = 0;
  const mock = window.mockAndroid = {
    settingsOpened: 0, rejectedWrites: 0, prompts: [], imports: 0, stops: 0,
    configure(value) {
      localStorage.setItem('mock-configured', String(value));
      window.nativeResult('config', '');
    }
  };
  window.Host = {
    billPick(mode){mock.billPick=mode;},billPreview(id,index,ai){mock.viewBill=[id,index,ai];},
    billForget(id){mock.forgotBill=id;},
    portrait(){return mock.portrait||'';},pickPortrait(){mock.picked=true;},
    setPortrait(defaults){mock.portrait=defaults?'':mock.preview;return true;},forgetPreview(){mock.preview='';},
    bookProduct(handle,variant){mock.product={handle,variant};},
    pricePhoto(){mock.gotPrice=true;},orderPhotos(){mock.photos=true;},checkout(url){mock.checkout=url;},
    alertState(){return JSON.stringify({api:35,clockOK:true,weatherOK:true,allowed:true,zone:'Asia/Shanghai',history:[],upcoming:[],leave:30,reserve:15,count:0,...mock.notices});},
    alertAction(action,s){mock.lastNotice=action;if(action==='save'){mock.notices=JSON.parse(s);window.nativeResult('alertsSaved','');}},
    localWeather(city){return mock.wx&&mock.wx.city===city?JSON.stringify(mock.wx):'';},
    appearance(){return Number(localStorage.getItem('appearance'))||0;},saveAppearance(x){localStorage.setItem('appearance',x);},
    hasMap(){return !!mock.enabled;},theme(){},mapSettings(){mock.mapSetup=true;},
    request(id,body){mock.rpc={id,...JSON.parse(body)};(mock.calls||=[]).push(mock.rpc);},
    marketState(){return mock.connected?'on':'off';},
    marketStateOf(service){return mock.connected===true||mock.connected===service?'on':'off';},
    marketConnect(step,service){mock.connection={step,service};},
    budgetConsent(n){mock.priceConsent=n;},analyzePrices(n,raw){mock.budget={n,items:JSON.parse(raw)};},
    locateArea(id){mock.areaOnly=id;},stopArea(id){mock.areaStopped=id;},
    position(id,follow){mock.locating={id,follow};},stopPosition(){mock.positionStopped=true;},
    navigate(from,to,mode){mock.nav={from,to,mode};},copy(text){mock.copied=text;},photo(){mock.photo=true;},
    hasMicrophoneAccess(){return mock.mic!==false;}, microphone(){mock.permission=true;},
    voiceStart(id){mock.voice=id;mock.voiceStarts=(mock.voiceStarts||0)+1;},
    voiceTap(id){mock.tap=id;this.voiceStart(id);},
    voiceFinish(id,mode,template){(mock.finishes||=[]).push({id,mode,template});},
    voiceDrop(id){(mock.drops||=[]).push(id);},
    askVoice(id){(mock.questions||=[]).push(id);},
    stopAI(){mock.stops++;window.nativeResult('failure','已停止');},
    load() {
      const raw = localStorage.getItem(key) || '';
      revision = raw ? JSON.parse(raw).rev : 0;
      return raw;
    },
    store(raw) {
      const previous = localStorage.getItem(key);
      if (new Blob([raw]).size > 4194304 || JSON.parse(raw).rev !== revision + 1 ||
          (previous ? JSON.parse(previous).rev : 0) !== revision) {
        mock.rejectedWrites++;
        return false;
      }
      localStorage.setItem(key, raw);
      revision++;
      return true;
    },
    configured() {
      const saved = localStorage.getItem('mock-configured');
      return saved === null ? initiallyConfigured : saved === 'true';
    },
    model: () => 'MiMo / offline mock',
    ask(prompt) { mock.prompts.push(prompt); },
    settings() { mock.settingsOpened++; },
    browseMap(query){mock.map=query;},map(query) { mock.map = query; },
    share(text) { mock.shared = text; },
    calendar(...args){mock.calendar=args;},calendarFile(...args){mock.ics=args;},travelSite(code){mock.site=code;},
    exportJson(raw) { mock.exported = raw; },
    importJson() {
      mock.imports++;
      const raw = mock.nextImport;
      mock.nextImport = null;
      if (typeof raw === 'string') setTimeout(() => window.nativeResult('import', raw), 0);
    }
  };
}
function regression(name, body, {configured = false, width = 390, height = 844} = {}) {
  test(name, async () => {
    const context = await browser.newContext({
      viewport: {width, height}, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
      offline: true, locale: 'zh-CN', timezoneId: 'Asia/Shanghai'
    });
    const errors = [];
    try {
      await context.addInitScript(installMock, configured);
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      page.on('pageerror', err => errors.push(err.message));
      await useLocalWebView(page, msg=>errors.push(msg));
      const $ = selector => page.locator(selector);
      async function click(a, i) {
        if (['mkQuery','mkWeb','mkJoint','mkMix'].includes(a)) {
          const channels = $('#main .otherChannels:not([open]) > summary');
          if (await channels.isVisible()) await channels.tap();
        }
        const scope = await $('#overlay').isVisible() ? '#sheet ' : '#shell ';
        const target = $(scope + '[data-a="' + a + '"]' +
          (i === undefined ? '' : '[data-i="' + i + '"]') + ':visible').first();
        await target.tap();
      }
      const fill = async (id, value) => {
        if (id==='question' && !await $('#question').count()) await click('chatType');
        return $('#' + id).fill(String(value));
      };
      async function text(selector, pattern) {
        const target = $(selector).first();
        await target.waitFor({state:'visible'});
        assert.match(await target.innerText(), pattern);
      }
      const openTrip = async (city, name, count = 1) => {
        await click('new');
        await fill('city', city);
        await fill('name', name);
        await fill('count', count);
        await fill('date', '2027-04-16');
        await click('saveTrip');
        await text('#main .coverTitle', new RegExp(name));
      };
      const setEnd = async value => {
        await click('params');
        await fill('end', value);
        await click('saveParams');
      };
      await text('.landing',/下一站，去哪儿/);
      await body({page, $, click, fill, text, openTrip, setEnd});
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  });
}


regression('首次空库、收藏夹、个人资料与窄屏',async({page,$,click,fill,text})=>{
  assert.equal(await page.evaluate(()=>JSON.parse(Host.load()).trips.length),0);
  await click('tab','mine');await click('account');await fill('nickname','旅行者甲');await click('saveProfile');
  await text('.account',/旅行者甲/);await click('favs');await text('#sheet',/还没有收藏/);await click('close');
  await click('tab','explore');await text('.explorer',/配置/);await click('mapKey');
  assert.ok(await page.evaluate(()=>mockAndroid.mapSetup));
  await click('search');await fill('query','交通大学');await click('lookup');
  assert.ok((await page.evaluate(()=>mockAndroid.map)).includes('交通大学'));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
},{width:320,height:640});
regression('OCR 结果按日导入，重复启动、手填时间、正式版本与导出',async({page,click,fill,text})=>{
  await click('paste');await click('photo');
  await page.evaluate(()=>{nativeResult('reading','');nativeResult('ocr','南京旅行\n01.01 周五\n总统府 → 老门东\n01.02 周六\n明孝陵 → 美龄宫');});
  await click('extract');await text('#sheet',/美龄宫/);await click('merge');await text('.days',/第 2 天/);
  await click('preview');await text('#sheet',/尚无站间用时/);await click('close');
  await click('legs');await fill('duration',17);await click('saveLeg');await click('close');
  await click('preview');await text('#sheet',/17 分钟/);await click('commit');
  await click('share');await click('send');assert.match(await page.evaluate(()=>mockAndroid.shared),/老门东/);
  await click('close');await page.reload(); await click('switch');await text('.timeline',/总统府/);
  await click('day',1);await text('.planCard',/明孝陵/);
  await click('back');await click('tab','mine');await click('settings');await click('export');await click('exportYes');
  await page.evaluate(()=>mockAndroid.nextImport=mockAndroid.exported);
  await click('restore');await text('#sheet',/行程副本/);await click('mergeBackup');await text('.coverTitle',/导入/);
});
regression('搜索选点、路线、地图请求与高德导航桥',async({page,click,fill,text,openTrip})=>{
  const send=data=>page.evaluate(data=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data})),data);
  await openTrip('北京','京城',2);await page.evaluate(()=>mockAndroid.enabled=true);
  for(let j=0;j<2;j++){
    await click('add');await fill('query','地点'+j);await click('lookup');
    assert.equal(await page.evaluate(()=>mockAndroid.rpc.op),'search');
    await send({places:[{id:'id'+j,name:'地点'+j,city:'北京',lat:39+j,lng:116,address:'测试地址'}]});
    await click('choose');
    await text('.planCard',new RegExp('地点'+j));
    assert.equal(await page.locator('#overlay').isVisible(),false);
  }
  await click('routing');await click('routeMode','driving');await click('legInfo',0);
  assert.equal(await page.evaluate(()=>mockAndroid.rpc.mode),'driving');
  await send({duration:601,distance:3450,path:[[116,39],[116,40]],steps:['指引']});
  await text('#sheet',/11 分钟/);assert.equal(await page.evaluate(()=>mockAndroid.rpc.op),'map');
  await click('navigate');assert.equal(await page.evaluate(()=>mockAndroid.nav.mode),'driving');
  await click('routing');await click('routes');await send({duration:600,distance:3200,path:[],steps:[]});
  await text('#sheet',/10 分钟 · 高德/);await click('commit');await text('.timeline',/10 分钟/);
});
regression('外部分享为草稿，只有点击解析才请求正文，拒绝 HTML 执行',async({page,click,$,text})=>{
  await page.evaluate(()=>nativeResult('guide','分享 https://example.org/a 旅行'));
  assert.ok(!await page.evaluate(()=>mockAndroid.rpc));await click('readLink');
  assert.equal(await page.evaluate(()=>mockAndroid.rpc.url),'https://example.org/a');
  await page.evaluate(()=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{text:'南京 <script>throw 42</script> 明孝陵'}})));
  await click('extract');await text('#sheet',/明孝陵/);assert.equal(await $('#sheet script').count(),0);
});
regression('MiMo 多轮对话直接发送，创建旅行计划仍需用户确认',async({page,$,click,fill,text})=>{
  await click('ai');await text('.welcome',/想去哪里/);await click('chatMenu');await text('#sheet',/暂无数据/);await click('newChat');
  await text('.composer small',/小米.*计费/);
  await fill('question','请做北京两天行程');
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  await click('ask');await text('.thinking',/正在思考/);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),1);
  assert.equal(await $('#overlay').isVisible(),false);
  await page.evaluate(()=>nativeResult('reply',JSON.stringify({answer:'行程建议',plan:{name:'京城',city:'北京',days:[{title:'一天',places:['地名一']},{title:'两天',places:['地名二']}]}})));
  await text('.answer',/地名二/);await click('createSuggestion');await text('#sheet',/另存为/);
  assert.equal(await page.evaluate(()=>JSON.parse(Host.load()).trips.length),0);
  await click('applySuggestion');
  await text('.coverTitle',/京城/);await click('tripTools');await click('ai');await text('.answer',/行程建议/);await click('suggest');
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),1);
  await click('ask');
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),2);
},{configured:true});
regression('发送后 300 毫秒内的第二次轻触不会误停，保护期满可正常停止',async({page,$,click,fill,text})=>{
  await page.clock.install({time:new Date('2027-05-01T09:00:00Z')});
  await page.clock.pauseAt(new Date('2027-05-01T09:01:00Z'));
  await click('ai');await fill('question','附近有公园吗？');
  await click('ask');
  await page.clock.runFor(150);
  await click('stopAI');
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),1);
  assert.equal(await page.evaluate(()=>mockAndroid.stops),0);
  await text('.thinking',/正在思考/);
  await page.clock.runFor(150);
  await click('stopAI');
  assert.equal(await page.evaluate(()=>mockAndroid.stops),1);
  assert.equal(await $('.thinking').count(),0);
  assert.equal(await $('#question').inputValue(),'附近有公园吗？');
},{configured:true});
regression('分享、截图和文件只生成导入草稿，点击 MiMo 提取后才发送，确认地点后才保存',async({page,click,$,text})=>{
  await page.evaluate(()=>nativeResult('guide','分享 南京总统府 https://example.org/article'));
  await text('.extractActions small',/发给小米.*计费/);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  await click('extract');await text('#sheet',/总统府/);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  await page.evaluate(()=>nativeResult('article','南京老门东'));
  await text('#sheet',/智能解析/);
  await page.evaluate(()=>{nativeResult('reading','');nativeResult('ocr','南京明孝陵和美龄宫');});
  assert.equal(await $('#guide').inputValue(),'南京明孝陵和美龄宫');
  await page.evaluate(()=>document.querySelector('[data-a=aiImport]').click());
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  await click('aiImport');
  const prompts=await page.evaluate(()=>mockAndroid.prompts);
  assert.equal(prompts.length,1);
  assert.match(prompts[0],/南京明孝陵和美龄宫/);
  assert.doesNotMatch(prompts[0],/example\.org|老门东|旅行偏好/);
  await click('aiImport');
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),1);
  await page.evaluate(()=>nativeResult('reply',JSON.stringify({places:[{raw:'明孝陵',intent:'include'},{raw:'美龄宫',intent:'exclude'}]})));
  await text('#sheet',/确认地点/);
  assert.equal(await page.evaluate(()=>JSON.parse(Host.load()).trips.length),0);
  await click('merge');await text('.planCard',/明孝陵/);
  assert.doesNotMatch(await $('.planCard').innerText(),/美龄宫/);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),1);
},{configured:true,width:320,height:640});
regression('快捷提问、语音和照片翻译仅填入输入框，用户点击后发送编辑后的文字',async({page,click,$,fill,text})=>{
  await click('createAI');
  assert.match(await $('#question').inputValue(),/帮我创建/);
  await fill('question','');await click('chatSpeak');await click('voice');
  assert.ok(await page.evaluate(()=>mockAndroid.voice));
  await page.evaluate(()=>nativeResult('voice',mockAndroid.voice+'|listening|'));
  await text('#voiceLine',/正在听写/);
  await $('[data-record=done]').tap();
  assert.equal(await page.evaluate(()=>mockAndroid.finishes.at(-1).mode),'done');
  await page.evaluate(()=>nativeResult('voice',mockAndroid.voice+'|draft|一段语音草稿'));
  assert.equal(await $('#question').inputValue(),'一段语音草稿');
  await click('translate');
  assert.ok(await page.evaluate(()=>mockAndroid.photo));
  await page.evaluate(()=>{nativeResult('reading','');nativeResult('ocr','Arrival 14:00');});
  assert.match(await $('#question').inputValue(),/翻译[\s\S]*Arrival 14:00/);
  await fill('question','请只翻译 Arrival');
  await page.evaluate(()=>document.querySelector('[data-a=ask]').click());
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  await click('ask');await text('.thinking',/正在思考/);
  const prompts=await page.evaluate(()=>mockAndroid.prompts);
  assert.equal(prompts.length,1);
  assert.match(prompts[0],/请只翻译 Arrival/);
  assert.doesNotMatch(prompts[0],/语音草稿|14:00/);
},{configured:true,width:320,height:480});
// Use Chrome's touch input, not DOM-dispatched events, to exercise real capture and release.
async function pressVoice(page){
  const button=page.locator('.holdVoice');
  await button.waitFor({state:'visible'});
  const box=await button.boundingBox();
  const session=await page.context().newCDPSession(page);
  const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2);
  const touch=(type,delta=0,dy=0)=>session.send('Input.dispatchTouchEvent',{type,
    touchPoints:type==='touchMove'||type==='touchStart'?[{x:x+delta,y:y+dy}]:[]});
  await touch('touchStart');
  const id=await page.evaluate(()=>mockAndroid.voice);
  await page.evaluate(id=>nativeResult('voice',id+'|listening|'),id);
  return {id,async move(dx,dy=0){
      await touch('touchMove',dx,dy);
      // Pointer moves are coalesced per frame; wait for the WebView to paint
      // the selection instead of sampling the preceding position.
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    },
    async finish(cancel=false){await touch(cancel?'touchCancel':'touchEnd');await session.detach();}};
}
regression('语音 · 进助手不启动麦克风，按住时录音失败不因松手重启',async({page,click,$,text})=>{
  await click('ai');await page.waitForTimeout(360);
  await text('.chatModel',/小米 MiMo/);
  assert.equal(await page.evaluate(()=>mockAndroid.voiceStarts),undefined);
  assert.equal(await page.evaluate(()=>mockAndroid.permission),undefined);
  const press=await pressVoice(page);
  await page.evaluate(id=>nativeResult('voice',id+'|error|麦克风被占用'),press.id);
  await press.finish();
  await text('#toast',/麦克风被占用/);
  assert.equal(await $('#voicePanel').count(),0);
  assert.equal(await page.evaluate(()=>mockAndroid.voiceStarts),1);
  assert.equal(await page.evaluate(()=>mockAndroid.finishes),undefined);
  await click('chatType');await $('#question').fill('保留文字');
  assert.equal(await $('.holdVoice').count(),0);
  await page.evaluate(id=>nativeResult('voice',id+'|ask|旧内容'),press.id);
  assert.equal(await $('#question').inputValue(),'保留文字');
  assert.equal(await page.evaluate(()=>mockAndroid.questions),undefined);
},{configured:true});
regression('语音 · 横屏大字也能辨认两个滑动区，抬手前可以改主意',async({page,click,$,text})=>{
  await click('ai');await page.waitForTimeout(350);
  await page.evaluate(()=>document.documentElement.style.fontSize='22px');
  await page.emulateMedia({reducedMotion:'reduce'});
  const press=await pressVoice(page);await press.move(-110,-28);
  await text('#voiceLine',/松开取消/);
  await press.move(110,-28);await text('#voiceLine',/转文字/);
  await page.evaluate(id=>nativeResult('voiceLevel',id+'|55980|42'),press.id);
  assert.ok(await page.evaluate(()=>{
    const rect=q=>document.querySelector(q).getBoundingClientRect();
    const left=rect('.voiceLeft'),right=rect('.voiceRight');
    return rect('.voiceTime').top>=0&&rect('#voiceDetail').bottom<Math.min(left.top,right.top)
        &&left.right<right.left&&Math.max(left.bottom,right.bottom)<innerHeight
        &&document.documentElement.scrollWidth===innerWidth;
  }));
  await press.move(0,0);await text('#voiceLine',/松开发送/);
  await press.move(-110,-10);await press.finish();
  assert.equal(await $('#voicePanel').count(),0);
  assert.equal(await page.evaluate(()=>mockAndroid.finishes),undefined);
},{configured:true,width:640,height:300});
regression('语音 · 中间松手只提问一次，长响应不借用普通发送权限',async({page,click,$,text})=>{
  await click('ai');
  await $('.holdVoice').evaluate(e=>e.getAnimations().forEach(a=>a.finish()));
  await page.waitForTimeout(330);
  const press=await pressVoice(page);
  await text('#voiceLine',/松开发送/);
  await page.evaluate(id=>nativeResult('voiceLevel',id+'|3010|95'),press.id);
  await text('#voiceClock',/00:03/);
  assert.notEqual(await $('#voiceMeter i').nth(17).evaluate(e=>e.style.transform),'');
  await page.waitForTimeout(385);
  await press.finish();
  await text('#voiceLine',/正在转写/);
  const done=await page.evaluate(()=>mockAndroid.finishes);
  assert.equal(done.length,1);
  assert.equal(done[0].mode,'ask');
  assert.match(done[0].template,/"提问":""}$/);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  await page.evaluate(id=>{
    nativeResult('voice',(id+1)+'|ask|其他录音');
    nativeResult('voice',id+'|ask|去杭州 | <script>throw 1</script>');
    nativeResult('voice',id+'|ask|重复到达');
  },press.id);
  await text('.bubble',/杭州 \| <script>/);
  assert.equal(await $('.bubble script').count(),0);
  assert.deepEqual(await page.evaluate(()=>mockAndroid.questions),[press.id]);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  await page.evaluate(()=>nativeResult('failure','连接失败'));
  assert.match(await $('#question').inputValue(),/杭州/);
  assert.equal(await $('#voicePanel').count(),0);
},{configured:true});
regression('语音 · 转写期间偏好改变时降级成草稿，不发送变化后的上下文',async({page,click,$,text})=>{
  await click('ai');await page.waitForTimeout(350);
  const p=await pressVoice(page);await page.waitForTimeout(390);await p.finish();
  await text('#voiceLine',/正在转写/);
  await page.evaluate(id=>{
    db.profile.taste='无障碍路线';
    nativeResult('voice',id+'|ask|博物馆周末怎么安排？');
  },p.id);
  assert.equal(await $('#question').inputValue(),'博物馆周末怎么安排？');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.drops),[p.id]);
  assert.equal(await page.evaluate(()=>mockAndroid.questions),undefined);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  await text('#toast',/草稿/);
},{configured:true});
regression('语音 · 左滑丢弃、右滑只听写、取消手势与返回都不误发',async({page,click,$,text,fill})=>{
  await click('ai');await page.waitForTimeout(330);
  const a=await pressVoice(page);await a.move(-76,-45);await text('#voiceLine',/松开取消/);
  await a.finish();
  await page.evaluate(id=>nativeResult('voice',id+'|ask|滞后文字'),a.id);
  assert.deepEqual(await page.evaluate(()=>mockAndroid.drops),[a.id]);
  assert.equal(await page.evaluate(()=>mockAndroid.finishes),undefined);
  const b=await pressVoice(page);await b.finish(true);
  assert.equal(await $('#voicePanel').count(),0);
  const c=await pressVoice(page);await page.evaluate(()=>appBack());await c.finish();
  assert.equal(await $('#voicePanel').count(),0);
  assert.deepEqual(await page.evaluate(()=>mockAndroid.drops),[a.id,b.id,c.id]);
  const d=await pressVoice(page);await d.move(78,-41);await text('#voiceLine',/松开转文字/);
  await d.finish();
  assert.deepEqual(await page.evaluate(()=>mockAndroid.finishes),[{id:d.id,mode:'edit',template:''}]);
  await page.evaluate(id=>nativeResult('voice',id+'|draft|杭州|两天'),d.id);
  assert.equal(await $('#question').inputValue(),'杭州|两天');
  await page.keyboard.insertText('，周末');
  assert.equal(await $('#question').inputValue(),'杭州|两天，周末');
  assert.equal(await page.evaluate(()=>mockAndroid.questions),undefined);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  await $('#question').tap();
  await fill('question','杭州三天');await click('ask');
  const prompts=await page.evaluate(()=>mockAndroid.prompts);
  assert.equal(prompts.length,1);
  assert.match(prompts[0],/杭州三天/);
  assert.doesNotMatch(prompts[0],/滞后文字|两天/);
},{configured:true,width:320,height:640});
regression('语音 · 点按听写不会吃到松手点击，超时、后台与回调乱序不发出',async({page,click,$,text})=>{
  await click('ai');await click('voice');
  const id=await page.evaluate(()=>mockAndroid.voice);
  await page.evaluate(id=>{
    nativeResult('voice',id+'|listening|');
    nativeResult('voiceLevel',id+'|55000|30');
  },id);
  await text('#voiceDetail',/剩余 5 秒/);
  await page.evaluate(id=>nativeResult('voice',id+'|limit|'),id);
  await text('#voiceLine',/录满/);
  assert.deepEqual(await page.evaluate(()=>mockAndroid.finishes.map(x=>x.mode)),['tap']);
  await $('[data-record=done]').tap();await text('#voiceLine',/正在转写/);
  await $('[data-record=cancel]').tap();
  await page.evaluate(id=>nativeResult('voice',id+'|draft|未确认的文字'),id);
  assert.equal(await $('#question').count(),0);
  await click('voice');
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  assert.equal(await $('#voicePanel').count(),0);
  await click('voice');
  await page.evaluate(()=>nativeResult('voice',mockAndroid.voice+'|error|没听到声音'));
  await text('#toast',/没听到声音/);
  assert.equal(await page.evaluate(()=>mockAndroid.questions),undefined);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  await click('chatType');await $('#question').fill('我在编辑');
  await page.evaluate(()=>nativeResult('voice',mockAndroid.voice+'|draft|过期回调'));
  assert.equal(await $('#question').inputValue(),'我在编辑');
},{configured:true,width:320,height:480});
regression('语音 · 缺少密钥或权限只做准备，脚本不能触发录音',async({page,click,$,text})=>{
  await click('ai');await text('.chatModel',/设置小米/);
  await $('.holdVoice').evaluate(el=>{
    el.dispatchEvent(new PointerEvent('pointerdown',{isPrimary:true,bubbles:true}));
    el.click();
  });
  assert.equal(await page.evaluate(()=>mockAndroid.settingsOpened),0);
  await click('voice');assert.equal(await page.evaluate(()=>mockAndroid.settingsOpened),1);
  await page.evaluate(()=>{mockAndroid.mic=false;mockAndroid.configure(true);});
  await click('voice');assert.equal(await page.evaluate(()=>mockAndroid.permission),true);
  await page.evaluate(()=>{mockAndroid.mic=true;nativeResult('microphone','已授权');});
  assert.equal(await page.evaluate(()=>mockAndroid.voiceStarts),undefined);
  assert.equal(await $('#voicePanel').count(),0);
  await $('.holdVoice').focus();await page.keyboard.press('Enter');
  assert.ok(await page.evaluate(()=>mockAndroid.tap));
  await page.keyboard.press('Escape');
  assert.equal(await $('#voicePanel').count(),0);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
});

regression('无密钥与保存冲突时保护原记录',async({page,click,fill,text,openTrip})=>{
  await openTrip('杭州','周末');await click('tripTools');await click('ai');await fill('question','推荐去哪里');await click('ask');
  assert.equal(await page.evaluate(()=>mockAndroid.settingsOpened),1);await click('back');
  await page.evaluate(()=>localStorage.setItem('mock-journeys',JSON.stringify({...JSON.parse(Host.load()),rev:60})));
  await click('moreDay');await text('#toast',/无法写入/);assert.equal(await page.evaluate(()=>trip().days.length),1);
});
regression('长截图疑似错字需确认，日期分组且不导入界面标题',async({page,click,$,text})=>{
  await page.evaluate(()=>nativeResult('ocr','南京暧冬三日游> 三\n01.01 周五\n郑蒲港站→南京南站一新街口酒店入住一总统府\n一老门东一南京夫子庙\n01.02 周六\n明孝陵景区一美龄官一中山陵景区一南京音乐台\n01.03 周日\n南京博物院一古鸡鸣寺一玄武湖公园一南京南站\n→郑蒲港站'));
  await click('extract');await text('#sheet',/可能是「美龄宫」/);
  assert.equal(await $('.review').filter({hasText:'美龄官'}).locator('input').isChecked(),false);
  assert.equal(await $('.review').filter({hasText:'暧冬'}).count(),0);
  await click('merge');await text('.planCard',/南京南站/);
  await click('day',2);await text('.planCard',/南京南站/);
});

regression('周末出游 · 从本机识别到比较、建行程、日历、分账与订单',async({page,$,click,fill,text})=>{
  const read=()=>page.evaluate(()=>JSON.parse(Host.load()));
  await click('wkOpen');await click('wkPerson',0);await fill('wkBudget','300');await fill('wkTaste','自然');await click('wkSaveMember');
  await click('wkPerson','');await fill('wkName','小林');await fill('wkBudget','200');await click('wkSaveMember');
  await text('.wkPage',/小林/);
  await click('wkOption');await fill('wkCity','南京');await click('wkPhoto');
  await page.evaluate(()=>{nativeResult('reading','');nativeResult('ocr','南京博物院 → 玄武湖公园');});
  assert.match(await $('#wkRaw').inputValue(),/博物院/);
  await click('wkDetect');await $('#wkPick0').check();await click('wkTake');
  assert.match(await $('#wkList').inputValue(),/博物院|玄武湖/);
  await fill('wkList','南京博物院\n玄武湖公园\n夫子庙');await click('wkSaveOption');
  await click('wkPrices',0);
  for(const [i,v] of ['80','20','0','180'].entries())await fill('wkCost'+i,v);
  await click('wkSavePrices');await click('wkCompare');await text('.wkPage',/2 个出游方案/);
  await text('.wkPage',/1 人超预算/);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await click('wkSendOption',0);
  assert.doesNotMatch(await $('#wkShared').inputValue(),/小林|自然/);
  await click('close');assert.equal(await page.evaluate(()=>mockAndroid.shared),undefined);
  await click('wkReview',0);assert.equal((await read()).trips.length,0);await click('wkCommit');
  const t=(await read()).trips[0];
  assert.equal(t.budget,40000);assert.equal(t.members.length,2);assert.equal(t.expenses.length,0);
  assert.equal(t.days[0].draft.stops[0].name,'玄武湖公园');
  await click('tripTools');await click('wkCalendar');assert.equal(await page.evaluate(()=>mockAndroid.calendar),undefined);
  await fill('wkDescription','只写这一句');await click('wkCalendarOK');
  const data=await page.evaluate(()=>mockAndroid.calendar);assert.equal(data[1],t.date);assert.equal(data[4],'只写这一句');
  assert.equal(await page.evaluate(()=>mockAndroid.ics),undefined);await click('wkCalendarFile');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.ics),data);
  await click('close');await click('tripTools');await click('ldMoney');await click('ldExpense');
  await fill('ldName','午餐');await fill('ldAmount','50.01');await $('#ldPayer').selectOption({index:1});
  await click('ldSaveExpense');await text('#main',/25\.00/);
  await click('ldOrders');await click('ldOrder');await fill('ldName','周末出发');await click('ldSaveOrder');
  const id=(await read()).trips[0].orders[0].id;await click('ldOrder',id);await click('ldCancel');
  assert.equal((await read()).trips[0].orders[0].status,'pending');
  await click('ldCancelYes');await page.reload();
  const after=(await read()).trips[0];assert.equal(after.orders[0].status,'cancelled');assert.equal(after.expenses[0].cents,5001);
  assert.deepEqual(await page.evaluate(()=>mockAndroid.prompts),[]);
},{width:350,height:740});

regression('周末出游 · 只提交核对过的条件，AI 返回先复核，外部查询不传行程',async({page,$,click,fill,text})=>{
  await click('wkOpen');await click('wkPerson',0);await fill('wkName','不要发送这个名字');await fill('wkTaste','艺术');await click('wkSaveMember');
  await click('wkRecommend');assert.doesNotMatch(await $('#wkAsk').inputValue(),/不要发送这个名字/);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  await fill('wkAsk','周末看展');await click('wkAskOK');
  const [msg]=await page.evaluate(()=>mockAndroid.prompts);assert.match(msg,/周末看展/);assert.doesNotMatch(msg,/不要发送这个名字|艺术/);
  await page.evaluate(()=>nativeResult('reply',JSON.stringify({ideas:[{city:'南京',places:['南京博物院'],reason:'适合看展'}]})));
  await text('#sheet',/适合看展/);assert.equal(await page.evaluate(()=>JSON.parse(Host.load()).outing.options.length),0);
  await $('#wkAi0').check();await click('wkKeepAI');await text('.wkPage',/南京博物院/);
  await click('wkSites');await click('wkSite','rail');assert.equal(await page.evaluate(()=>mockAndroid.site),'rail');
},{configured:true,width:320,height:715});

regression('临时变更 · 先预览、改草稿、单独确认分享和撤销',async({page,click,fill,text})=>{
  const start=()=>page.evaluate(()=>JSON.parse(Host.load()).trips[0].days[0].draft.start);
  await click('wkOpen');await click('wkOption');await fill('wkCity','南京');await fill('wkList','南京博物院');
  await click('wkSaveOption');await click('wkCompare');await click('wkReview',0);await click('wkCommit');
  await click('tripTools');await click('chgOpen');await fill('chgDelay','45');await click('chgAnalyze');await click('chgReview',0);
  assert.equal(await start(),'09:00');await click('chgApply');await text('#sheet',/草稿已更新/);
  assert.equal(await start(),'09:45');await click('chgShare');assert.equal(await page.evaluate(()=>mockAndroid.shared),undefined);
  await fill('wkShared','晚点集合');await click('wkShareOK');assert.equal(await page.evaluate(()=>mockAndroid.shared),'晚点集合');
  await click('close');await click('tripTools');await click('chgOpen');await click('chgUndoAsk');await click('chgUndo');assert.equal(await start(),'09:00');
});

regression('未填写城市的聊天可选地点，排除否定地点，原文不写入周末备份',async({page,$,click,fill,text})=>{
  await click('wkOpen');await click('wkOption');await fill('wkRaw','群聊原文-私密：南京博物院、玄武湖公园，不去夫子庙');
  await click('wkDetect');await text('#sheet',/南京博物院/);assert.doesNotMatch(await $('#sheet').innerText(),/夫子庙/);
  await $('#wkPick0').check();await click('wkTake');assert.equal(await $('#wkCity').inputValue(),'南京');
  await click('wkSaveOption');assert.doesNotMatch(await page.evaluate(()=>Host.load()),/群聊原文-私密/);
});

regression('日期冲突禁止建行程，选择共同日期后允许比较，重启保留周末草案',async({page,click,fill,text})=>{
  await click('wkOpen');await click('wkDates');await fill('wkFrom','2027-04-10');await fill('wkTo','2027-04-11');await click('wkDatesOK');
  await click('wkPerson',0);await fill('wkStart','2027-04-11');await click('wkSaveMember');
  await click('wkPerson','');await fill('wkName','小乐');await fill('wkEnd','2027-04-10');await click('wkSaveMember');
  await click('wkCompare');await text('#toast',/没有共同空档/);
  await page.reload();await click('wkOpen');await text('.wkPage',/没有共同空档/);
  await click('wkPerson',1);await fill('wkEnd','2027-04-11');await click('wkSaveMember');
  await text('.wkPage',/04\/11 · 1 天/);
  await click('wkOption');await fill('wkCity','上海');await fill('wkList','外滩');await click('wkSaveOption');
  await click('wkCompare');await text('.wkPage',/人均待查/);
});

regression('批量识别、自动关联、跳过重复、票面与订单中心分开、备份不含隐私原文',async({page,click,fill,text,openTrip,$})=>{
  await openTrip('南京','周末去南京',3);
  await click('ordScan');assert.equal(await page.evaluate(()=>mockAndroid.photos),true);
  const values=[
    {text:'铁路12306\n已出票\n南京南站 → 苏州站\nG1234\n出发 2027-04-16 08:30\n乘车人：隐私姓名\n实付：¥39.50'},
    {text:'携程\n南京古城酒店\n入住 2027-04-16 15:00\n离店 04月18日 12:00\n订单总额：¥399.00\n待支付'},
    {text:'铁路12306\n已出票\n南京南站 → 苏州站\nG1234\n出发 2027-04-16 08:30'},
    {error:'仅在此处展示的单图错误'}
  ];
  await page.evaluate(v=>nativeResult('ticketBatch',JSON.stringify(v)),values);
  await text('#sheet',/已自动匹配/);assert.equal(await $('#oc2_keep').isChecked(),false);
  assert.equal(await page.evaluate(()=>trip().orders?.length||0),0);
  await text('#oc0_row summary',/票面实付.*39/);
  await click('ordSave');await text('#toast',/已关联 2 笔订单/);await text('#main',/古城酒店/);await text('#main',/39\.50/);
  const db=await page.evaluate(()=>JSON.parse(Host.load()));
  assert.equal(db.trips[0].orders.length,2);assert.doesNotMatch(JSON.stringify(db),/隐私姓名|乘车人|单图错误/);
  const order=db.trips[0].orders[1];assert.equal(order.endDate,'2027-04-18');
  await click('fareMenu');await text('#sheet',/已登记价格/);await text('#sheet',/票面实付.*39/);
  await click('close');
  const arg=db.active+':'+order.id;await click('ordOpen',arg);
  await click('fareOrder');await text('#sheet',/399\.00/);
  assert.equal(await page.evaluate(()=>mockAndroid.site),undefined);
  await click('fareGo','ctripOrders');assert.equal(await page.evaluate(()=>mockAndroid.site),'ctripOrders');
  await click('farePaste');await fill('checkoutUrl','https://m.ctrip.com.invalid/pay');await click('fareCheckout');
  assert.equal(await page.evaluate(()=>mockAndroid.checkout),undefined);
  await fill('checkoutUrl','https://kyfw.12306.cn/otn/view/train_order.html');await click('fareCheckout');
  assert.ok(await page.evaluate(()=>mockAndroid.checkout.includes('12306.cn')));
  assert.equal(await page.evaluate(()=>trip().orders[1].status),'pending');
  assert.doesNotMatch(await page.evaluate(()=>Host.load()),/train_order\.html/);
  await click('ordOpen',arg);await fill('ldEndTime','11:00');await click('ldSaveOrder');
  assert.equal(await page.evaluate(()=>trip().orders[1].endTime),'11:00');
  await click('tab','plan');await click('switch');await text('.dayTickets',/G1234/);
  await click('day',2);await text('.dayTickets',/退房/);await text('.dayTickets',/11:00/);
});
regression('首次无行程，通过订单文字新建，拒绝重复，提醒设置、通知深链与无图情况',async({page,click,fill,text,$})=>{
  const sample='航班号：MU5200\n待支付\n北京首都国际机场 → 杭州萧山国际机场\n起飞日期 2027年04月17日\n起飞 09:10 到达 11:20\n应付款 590元';
  await click('tab','orders');await click('ordText');await fill('ordRaw',sample);await click('ordParse');
  await text('#sheet',/关联行程/);await fill('oc0_city','杭州');await click('ordSave');
  await text('#main',/票面应付/);
  const {uid,id}=await page.evaluate(()=>({uid:trip().uid,id:trip().orders[0].id}));
  await click('ordText');await fill('ordRaw',sample);await click('ordParse');assert.equal(await $('#oc0_keep').isChecked(),false);
  await $('#oc0_keep').check();await click('ordSave');await text('#toast',/已登记/);await click('close');
  await click('ntSettings');await $('#nt_depart').check();await $('#nt_booking').check();await $('#nt_leave').selectOption('60');
  await page.evaluate(()=>{mockAndroid.notices={exact:true};nativeResult('alertsChanged','');});
  await text('#sheet',/可使用精确闹钟/);assert.equal(await $('#nt_depart').isChecked(),true);
  assert.equal(await $('#nt_booking').isChecked(),true);
  await click('ntSave');assert.equal(await page.evaluate(()=>mockAndroid.notices.leave),60);
  await click('tab','plan');await click('inbox');await text('#main',/出发.*预约/);
  await page.evaluate(e=>nativeResult('openReminder',JSON.stringify(e)),{trip:uid,date:'2027-04-17',type:'depart',order:id});
  assert.equal(await $('#ldName').inputValue(),'MU5200');await click('close');
  assert.equal(await page.evaluate(()=>trip().orders.length),1);
  await page.evaluate(()=>nativeResult('ticketBatch',JSON.stringify([{error:'无法识别该图'}])));await text('#sheet',/无法识别该图/);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
},{width:320,height:650});
regression('调整助手只发送最少信息，模型不可直接改草稿、跳转或交易',async({page,click,fill,text,openTrip,$})=>{
  await openTrip('南京','秘密旅行名');
  await page.evaluate(()=>{
    const d=J.dateAt(null,1);
    act(()=>{
      trip().date=d;
      trip().orders=[{kind:'flight',status:'confirmed',id:'air',name:'隐私航班',date:d,time:'10:20',cents:98765,note:'秘密备注',remind:''}];
      draft().stops=[{...unknown('玄武湖公园','manual'),city:'南京',stay:120,selected:true,note:'私人记录'}];
      db.profile.taste='私人偏好';
    });
    mockAndroid.wx={city:'南京',reportTime:new Date(Date.now()+8*3600e3).toISOString().slice(0,19).replace('T',' '),days:[{date:d,dayTemp:'11',nightTemp:'3',dayWeather:'大雨',nightWeather:'阴',dayPower:'4'}]};
  });
  await click('advOpen');await text('#sheet',/大雨/);await text('#sheet',/10:20/);
  assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  const old=await page.evaluate(()=>Host.load());
  await click('advAsk');
  const prompt=await page.evaluate(()=>mockAndroid.prompts[0]);assert.match(prompt,/大雨/);assert.match(prompt,/10:20/);
  assert.doesNotMatch(prompt,/98765|隐私|秘密|私人/);
  await page.evaluate(()=>nativeResult('reply',JSON.stringify({pick:999,why:'<b>原计划有风险</b>',steps:['核对天气'],checks:['核对时间']})));
  await text('#sheet',/原计划有风险/);assert.equal(await $('#sheet [data-a=chgReview]').count(),0);
  assert.equal(await page.evaluate(()=>Host.load()),old);
  await click('close');await click('advOpen');await click('advAsk');
  await page.evaluate(()=>{
    const opt=JSON.parse(mockAndroid.prompts.at(-1).split('\n').at(-1)).本机比较.find(o=>o.可以确认);
    nativeResult('reply',JSON.stringify({pick:opt?.序号,why:'核对天气，灵活安排'}));
  });
  await click('chgReview');assert.equal(await page.evaluate(()=>Host.load()),old);
  await click('chgApply');assert.notEqual(await page.evaluate(()=>Host.load()),old);
  assert.equal(await page.evaluate(()=>trip().orders[0].name),'隐私航班');
  assert.equal(await page.evaluate(()=>mockAndroid.site),undefined);
  await click('chgUndoAsk');await click('chgUndo');assert.equal(await page.evaluate(()=>draft().stops[0].stay),120);
},{configured:true});
regression('高德人均价格和地图入口有明确来源，缺价不显示数字',async({page,click,fill,text,$})=>{
  await page.evaluate(()=>mockAndroid.enabled=true);await click('tab','explore');await click('search');await fill('query','酒店');await click('lookup');
  await page.evaluate(()=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,ok:true,data:{places:[
    {id:'hotel',name:'酒店一',city:'南京',lat:32,lng:118,address:'地址一',average:18800},
    {id:'hotel2',name:'酒店二',city:'南京',lat:32,lng:118,address:'地址二'}]}})));
  await text('#sheet',/高德人均参考.*188/);
  assert.equal(await $('[data-a=inspect]').count(),2);
  await click('inspect','0');await text('#sheet',/不是房价/);
});
regression('周末候选可核对截图报价、分项相加，保存前不改预算，不建订单或发出请求',async({page,click,fill,text,$})=>{
  await click('wkOpen');await click('wkOption');await fill('wkCity','南京');await fill('wkList','南京博物院');
  await click('wkSaveOption');await click('wkPrices',0);
  const before=await page.evaluate(()=>Host.load());
  await click('fareScan');assert.ok(await page.evaluate(()=>mockAndroid.gotPrice));
  await page.evaluate(()=>{
    nativeResult('priceReading','');nativeResult('priceText','二等座 ¥60.00\n一等座 ¥92.50\n酒店私密备注\n入住人：某某\n优惠券50元');
  });
  await text('#sheet',/二等座/);assert.doesNotMatch(await $('#sheet').innerText(),/入住人|私密备注/);
  await click('fareFill');await text('#toast',/先选择/);
  assert.equal(await $('#priceField').inputValue(),'');
  await $('#pricePick').selectOption('6000');
  await click('fareFill');await text('#toast',/先选择/);
  assert.equal(await $('#wkCost0').inputValue(),'');
  await $('#priceField').selectOption('0');
  await $('#pricePick').selectOption('6000');await click('fareFill','');
  await $('#pricePick').selectOption('9250');await click('fareFill','add');
  assert.equal(await $('#wkCost0').inputValue(),'152.50');assert.equal(await page.evaluate(()=>Host.load()),before);
  await click('wkSavePrices');assert.deepEqual(await page.evaluate(()=>db.outing.options[0].prices),[15250,null,null,null]);
  assert.equal(await page.evaluate(()=>db.trips.length),0);assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
  await click('wkCompare');await text('#main',/152\.50/);
  assert.doesNotMatch(await page.evaluate(()=>Host.load()),/某某|私密|二等座/);
},{width:320,height:650});
regression('查价页关闭时丢弃延迟返回的报价，不送到攻略和对话',async({page,click,text,$})=>{
  await click('tab','orders');await click('fareMenu');await click('fareScan');
  await page.evaluate(()=>nativeResult('priceText','酒店\n保密ABC\n大床房 ¥222/晚'));
  await text('#priceResults',/大床房.*222\.00\/晚/);assert.doesNotMatch(await $('#sheet').innerText(),/保密/);
  await click('fareScan');await click('close');
  await page.evaluate(()=>nativeResult('priceText','另一个酒店\n¥300'));
  assert.equal(await $('#overlay').isVisible(),false);assert.equal(await page.evaluate(()=>mockAndroid.prompts.length),0);
});
regression('接驳余量和在途冲突进入试排，模型不能放行冲突候选，预报更新后忽略过期建议', async({page,click,text,openTrip,$})=>{
  await openTrip('南京','返程衔接');
  await page.evaluate(()=>{
    const d=J.dateAt(null,1);
    act(()=>{
      trip().date=d;
      const basic={kind:'train',name:'车次内容',status:'confirmed',id:'rail',date:d,time:'11:00',endTime:'12:30',cents:null,note:'',remind:''};
      trip().orders=[basic,{...basic,id:'spot',kind:'ticket',name:'另一处场馆',time:'11:30',endTime:'12:00'}];
      draft().stops=[{...unknown('玄武湖公园','manual'),city:'南京',stay:90,selected:true}];
    });
    mockAndroid.wx={city:'南京',reportTime:new Date(Date.now()+8*3600e3).toISOString().slice(0,19).replace('T',' '),days:[{date:d,dayTemp:'18',nightTemp:'7',dayWeather:'雨',nightWeather:'阴'}]};
  });
  const before=await page.evaluate(()=>Host.load());
  await click('advOpen');await text('#sheet',/在途时段/);await $('#advMargin').selectOption('90');
  await text('#sheet',/无法留出所选 90 分钟/);
  const choices=await page.evaluate(()=>Advisor.choices(Advisor.context(90)).list);
  assert.ok(choices.some(x=>x.conflict&&!x.changeable));
  assert.ok(choices.some(x=>x.q.end==='09:30'));
  await click('chgCompare');await text('#sheet',/订单冲突/);await click('chgEdit');assert.equal(await $('#advMargin').inputValue(),'90');
  await click('advAsk');
  const prompt=await page.evaluate(()=>mockAndroid.prompts.at(-1));
  assert.match(prompt,/用户预留接驳分钟":90/);assert.doesNotMatch(prompt,/车次内容|另一处场馆/);
  await page.evaluate(()=>{mockAndroid.wx.days[0].dayWeather='多云';nativeResult('reply',JSON.stringify({pick:1,why:'旧预报建议'}));});
  await text('#toast',/过期分析/);await text('#sheet',/多云/);
  assert.doesNotMatch(await $('#sheet').innerText(),/旧预报建议/);assert.equal(before,await page.evaluate(()=>Host.load()));
},{configured:true,width:340,height:689});
regression('同一订单的改时、出票和取消截图需逐次核对，保留本机 ID、备注和账本，无平台操作',async({page,click,text,openTrip,$,fill})=>{
  await openTrip('南京','订单变更',2);
  const scan=async list=>page.evaluate(xs=>nativeResult('ticketBatch',JSON.stringify(xs.map(text=>({text})))),list);
  const subject='铁路12306\n南京南站 → 苏州站\nG1234\n出发 2027-04-16 ';
  const issued=subject+'09:20\n已出票\n实付 68元',cancel=subject+'09:20\n已取消\n实付 0元';
  await scan([subject+'08:30\n待支付\n应付 70元']);await click('ordSave');
  const id=await page.evaluate(()=>{
    const t=trip(),o=t.orders[0];o.note='手动备注';o.remind='2027-04-15';
    t.expenses.push({name:'车票',day:0,orderId:o.id,cents:6500});J.write(db);
    return o.id;
  });
  const prior=await page.evaluate(()=>Host.load());
  await scan([issued]);await text('#sheet',/核对变更/);await text('.orderDiff',/09:20/);
  assert.equal(await $('#oc0_keep').isChecked(),false);
  await click('ordSave');assert.equal(await page.evaluate(()=>Host.load()),prior);
  await $('#oc0_keep').check();await click('ordSave');await text('#toast',/更新 1 笔/);
  const o=await page.evaluate(()=>trip().orders[0]);
  assert.equal(o.id,id);assert.equal(o.status,'confirmed');assert.equal(o.cents,6800);assert.equal(o.time,'09:20');
  assert.equal(o.remind,'2027-04-15');assert.equal(o.note,'手动备注');
  await scan([cancel,cancel]);await text('.orderDiff',/取消/);
  await $('#oc0_keep').check();await $('#oc1_keep').check();await click('ordSave');
  await text('#toast',/只选择最新/);assert.equal(await page.evaluate(()=>trip().orders[0].status),'confirmed');
  await $('#oc1_keep').uncheck();await click('ordSave');
  const state=await page.evaluate(()=>({orders:trip().orders,spent:trip().expenses[0],day:Orders.listForDay(trip(),'2027-04-16'),host:mockAndroid.site}));
  assert.equal(state.orders.length,1);assert.equal(state.orders[0].status,'cancelled');assert.equal(state.orders[0].cents,6800);
  assert.equal(state.spent.cents,6500);assert.equal(state.spent.orderId,id);assert.equal(state.day.length,0);
  assert.equal(state.host,undefined);
},{width:320,height:675});
regression('可以拒绝合并同日同名订单，手改价格默认登记为手填价',async({page,click,openTrip,fill,$})=>{
  await openTrip('南京','门票核价');
  const scan=s=>page.evaluate(time=>Orders.readBatch([{text:'南京博物院门票\n预约 2027-04-16 '+time+'\n预约成功\n实付 ¥90'}]),s);
  await scan('09:00');await click('ordSave');
  await scan('15:00');await click('ordSeparate');await $('#oc0_keep').check();
  await fill('oc0_cost','45.00');assert.equal(await $('#oc0_amountKind').inputValue(),'manual');
  await click('ordSave');
  const info=await page.evaluate(()=>trip().orders.map(o=>[o.time,o.cents,o.amountKind]));
  assert.deepEqual(info,[['09:00',9000,'paid'],['15:00',4500,'manual']]);
});
regression('小屏首屏、底栏和新对话不溢出，首次打开看得到整枚图标',async({page,click,$})=>{
  const fits=async()=>assert.ok(await page.evaluate(()=>{
    const root=document.documentElement,nav=document.querySelector('nav').getBoundingClientRect();
    return root.scrollWidth===root.clientWidth&&nav.bottom<=root.clientHeight+1;
  }));
  await fits();await click('tab','orders');await fits();await click('tab','mine');await fits();
  await click('tab','plan');await click('ai');
  assert.ok(await page.evaluate(()=>{
    const feed=document.getElementById('feed'),icons=[...feed.querySelectorAll('.chatRoute svg[data-lucide]')];
    const frame=feed.getBoundingClientRect(),control=document.querySelector('.holdVoice');
    return feed.scrollTop===0&&icons.length===2&&icons.every(icon=>{
      const rect=icon.getBoundingClientRect();
      return rect.height>0&&rect.top>=frame.top&&rect.bottom<=frame.bottom;
    })&&control.scrollWidth<=control.clientWidth+1&&control.getBoundingClientRect().bottom<=innerHeight;
  }));
},{width:320,height:645});
regression('系统分享报价单图：选目的地、折算份数并保存，原文及个人信息不入库、不建订单',async({page,click,fill,text,$})=>{
  await click('wkOpen');await click('wkOption');await fill('wkCity','南京');await click('wkSaveOption');
  await click('wkOption');await fill('wkCity','杭州');await click('wkSaveOption');
  const prior=await page.evaluate(()=>Host.load());
  await page.evaluate(()=>{
    nativeResult('priceShared','');nativeResult('priceReading','');
    nativeResult('priceText','未脱敏资料ABC\n入住人：不要保存\n双床房 ￥300.01\n订单号：H000\n原价¥500');
  });
  await text('#priceResults',/双床房.*300\.01/);assert.doesNotMatch(await $('#sheet').innerText(),/未脱敏资料|不要保存|订单号|500/);
  await click('fareUse');await text('#toast',/请选择|请先选择/);
  await $('#priceDestination').selectOption('1');await click('fareUse');await text('#title',/杭州/);
  await $('#pricePick').selectOption('30001');await $('#priceField').selectOption('3');
  await click('wkSavePrices');await text('#toast',/请先点.*填入参考价/);
  assert.equal(await page.evaluate(()=>Host.load()),prior);
  await $('#quoteMath summary').tap();await fill('quoteQty',2);await fill('quoteSplit',0);await click('fareFill','');
  await text('#toast',/99/);assert.equal(await $('#wkCost3').inputValue(),'');
  await fill('quoteSplit',3);await text('#quoteCalc',/200\.01/);
  assert.ok(await page.evaluate(()=>document.querySelector('#sheet .scroll').scrollWidth<=document.querySelector('#sheet .scroll').clientWidth+1));
  await click('fareFill','');assert.equal(await $('#wkCost3').inputValue(),'200.01');
  assert.equal(await page.evaluate(()=>Host.load()),prior);await click('wkSavePrices');
  const w=await page.evaluate(()=>JSON.parse(Host.load()));
  assert.deepEqual(w.outing.options[1].prices,[null,null,null,20001]);
  assert.deepEqual(w.outing.options[0].prices,[null,null,null,null]);
  assert.equal(w.trips.length,0);assert.doesNotMatch(JSON.stringify(w),/未脱敏资料|双床房|入住人|不要保存|H000/);
  assert.deepEqual(await page.evaluate(()=>[mockAndroid.prompts.length,!!mockAndroid.rpc,!!mockAndroid.site,!!mockAndroid.checkout]),[0,false,false,false]);
},{width:320,height:660});
regression('条件变化提示复核，不发旧值；确认后才重新显示全员开销，过期金额不影响新草稿',async({page,click,fill,text,$})=>{
  await click('wkOpen');await click('wkOption');await fill('wkCity','南京');await click('wkSaveOption');
  await click('wkPrices',0);await fill('wkCost0','128.50');await fill('wkCost1','0');await click('wkSavePrices');
  await click('wkPerson',0);await fill('wkBudget','100');await click('wkSaveMember');await text('#main',/修改参考花费/);
  await click('wkPerson','');await fill('wkName','李');await click('wkSaveMember');
  await text('#main',/复核参考价/);await page.reload();await click('wkOpen');await click('wkCompare');
  await text('#main',/旧价格暂不参与/);assert.doesNotMatch(await $('#main').innerText(),/128\.5|超预算 /);
  await click('wkSendOption',0);assert.doesNotMatch(await $('#wkShared').inputValue(),/128\.5/);await click('close');
  await click('wkPrices',0);assert.equal(await $('#wkCost0').inputValue(),'128.5');await click('wkSavePrices');
  await $('.wkBill summary').first().tap();await text('.wkBill',/128\.50 × 2 人/);await text('.wkBill',/¥257/);
  await text('#main',/1 人超预算/);await click('wkEdit');await click('wkDates');await fill('wkOrigin','成都');await click('wkDatesOK');
  await click('wkCompare');await click('wkReview',0);await click('wkCommit');
  assert.doesNotMatch(await page.evaluate(()=>trip().notes),/128\.5|¥257/);
  assert.match(await page.evaluate(()=>trip().notes),/待查/);
},{width:320,height:690});
regression('核对已有票价可带入计划但不把订单状态、原始信息或结果送入账本和支付页面',async({page,click,text,$,fill,openTrip})=>{
  await openTrip('南京','双日游',2);
  await page.evaluate(()=>{act(()=>{trip().orders=[{kind:'train',name:'私人班次',status:'pending',amountKind:'due',id:'r1',date:trip().date,time:'11:00',endTime:'12:30',cents:12650,note:'未出行私密字段',remind:''}];});});
  await click('back');await click('wkOpen');await click('wkOption');await fill('wkCity','南京');await click('wkSaveOption');
  await click('wkSites');await click('fareOrder','r1');await text('#sheet',/票面应付/);
  await $('#priceDestination').selectOption('0');await click('fareUse');
  assert.doesNotMatch(await $('#sheet').innerText(),/私人班次|未出行私密字段/);
  await $('#pricePick').selectOption('12650');await $('#priceField').selectOption('0');await click('fareFill','');
  assert.equal(await $('#wkCost0').inputValue(),'126.50');
  await page.evaluate(()=>{nativeResult('priceShared','');nativeResult('priceReading','');nativeResult('priceText','二等座 ¥148');});
  assert.equal(await $('#wkCost0').inputValue(),'126.50');await $('#pricePick').selectOption('14800');await $('#priceField').selectOption('0');
  await click('fareFill','add');await click('wkSavePrices');
  assert.equal(await page.evaluate(()=>db.outing.options[0].prices[0]),27450);
  assert.deepEqual(await page.evaluate(()=>[trip().expenses.length,trip().orders[0].status,!!mockAndroid.site,!!mockAndroid.checkout]),[0,'pending',false,false]);
});
regression('报价识别进行中不能误保存，识别取消不会误删未提交的价格',async({page,click,fill,text,$})=>{
  await click('wkOpen');await click('wkOption');await fill('wkCity','芜湖');await click('wkSaveOption');
  await click('wkPrices',0);await fill('wkCost1','55.25');await click('fareScan');
  await page.evaluate(()=>nativeResult('priceReading',''));await text('#priceResults',/正在本机/);
  await click('wkSavePrices');await text('#toast',/正在识别/);
  assert.equal(await page.evaluate(()=>db.outing.options[0].prices[1]),null);
  await page.evaluate(()=>nativeResult('priceCancel','未识别到报价'));
  assert.equal(await $('#wkCost1').inputValue(),'55.25');await click('wkSavePrices');
  assert.equal(await page.evaluate(()=>db.outing.options[0].prices[1]),5525);
});

// Exercise trusted Android-style touch input, including transfer of implicit
// pointer capture from a child icon to its enclosing navigation bar.
async function liquidDrag(page,from,to,options={}){
  const cdp=await page.context().newCDPSession(page);
  try{
    const [x,y,d]=await page.evaluate(([a,b])=>{
      const buttons=[...document.querySelectorAll('#nav .navBtn')].map(b=>b.getBoundingClientRect());
      return [buttons[a].x+buttons[a].width/2,buttons[a].y+15,buttons[b].x+buttons[b].width/2];
    },[from,to]);
    const dispatch=(type,t)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchStart'||type==='touchMove'?[{x:x+(d-x)*t,y,id:1}]:[]});
    await dispatch('touchStart',0);
    for(let i=1;i<=10;i++){
      await dispatch('touchMove',i/10);
      if(i===6&&options.mid)await options.mid(x,d);
    }
    await dispatch(options.cancel?'touchCancel':'touchEnd',1);
  }finally{await cdp.detach();}
}
const lensPosition=page=>page.evaluate(()=>{
  const b=document.querySelector('#nav .glassLens').getBoundingClientRect(),a=document.querySelector('#nav [aria-current]')?.getBoundingClientRect();
  return {x:b.x+b.width/2,center:a&&a.x+a.width/2,width:b.width,pressed:document.querySelector('#nav').classList.contains('pressed'),page:document.body.dataset.page};
});
regression('液态导航：横向跟手、跨页只切换一次、未松手不请求地图',async({page,$,click})=>{
  await page.evaluate(()=>{
    window.tabChanges=[];
    new MutationObserver(()=>tabChanges.push(document.body.dataset.page)).observe(document.body,{attributes:true,attributeFilter:['data-page']});
  });
  const initial=await lensPosition(page);
  assert.ok(Math.abs(initial.x-initial.center)<1);
  await liquidDrag(page,0,4,{mid:async(x,d)=>{
    const lens=await lensPosition(page);
    assert.equal(lens.page,'plan');assert.equal(lens.pressed,true);
    assert.ok(lens.x>x+10&&lens.x<d-20);
  }});
  await $('body[data-page="mine"]').waitFor();
  await page.waitForTimeout(600);
  const out=await lensPosition(page);
  assert.ok(!out.pressed&&Math.abs(out.x-out.center)<1);
  assert.deepEqual(await page.evaluate(()=>tabChanges),['mine']);
  assert.equal(await page.evaluate(()=>!!mockAndroid.rpc),false);
  await liquidDrag(page,4,1,{cancel:true});
  await page.waitForTimeout(500);
  // The kit also relaxes the distortion after the horizontal spring lands.
  await page.waitForFunction(()=>{
    const a=document.querySelector('#nav .glassLens').getBoundingClientRect();
    const b=document.querySelector('#nav [aria-current]').getBoundingClientRect();
    return Math.abs(a.x+a.width/2-b.x-b.width/2)<.85;
  },null,{timeout:1000});
  const cancel=await lensPosition(page);
  assert.equal(cancel.page,'mine');assert.ok(Math.abs(cancel.x-cancel.center)<1);
  await click('tab','orders');
  assert.equal((await lensPosition(page)).page,'orders');
  await liquidDrag(page,3,2);
  await $('body[data-page="ai"]').waitFor();
  await page.evaluate(()=>window.appBack());
  assert.equal((await lensPosition(page)).page,'orders');
});
regression('液态导航：减少动态效果、键盘焦点、缩放与窄屏',async({page,$,click})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await $('button.navBtn.on').focus();await page.keyboard.press('End');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.i),'mine');
  await page.keyboard.press('Enter');
  assert.equal((await lensPosition(page)).page,'mine');
  await liquidDrag(page,4,0);
  const out=await lensPosition(page);
  assert.equal(out.page,'plan');assert.ok(Math.abs(out.x-out.center)<1&&!out.pressed);
  await page.evaluate(()=>document.documentElement.style.setProperty('font-size','200%','important'));
  await page.waitForFunction(()=>document.body.hasAttribute('data-big'));
  await click('tab','orders');
  assert.ok(await page.evaluate(()=>Array.from(document.querySelectorAll('#nav button')).every(b=>b.clientHeight>=44&&b.clientWidth>=44&&b.scrollWidth<=b.clientWidth+1)));
  assert.equal(await page.evaluate(()=>document.getAnimations().filter(x=>x.playState==='running'&&x.effect.getTiming().duration>2).length),0);
  await page.setViewportSize({width:420,height:771});
  await page.waitForTimeout(200);
  const after=await lensPosition(page);
  assert.ok(after.width>out.width&&Math.abs(after.x-after.center)<1);
},{width:320,height:720});

regression('字体与动效：本地字形加载、混排、仿宋手记、简洁模式和偏好持久化',async({page,$,click,openTrip})=>{
  const families=await page.evaluate(()=>[...document.fonts].filter(f=>f.status==='loaded').map(x=>x.family));
  assert.ok(families.includes('XJBrush')&&families.includes('XJSerif'));
  await click('tab','mine');await click('settings');await click('typeSettings');
  assert.equal(await $('.typeExample').count(),5);
  await page.evaluate(()=>document.fonts.ready.then(()=>true));
  assert.ok(await page.evaluate(()=>document.fonts.check('400 18px XJFang','旅行手记')));
  await $('.typeExample[data-type="sans"]').tap();
  await $('#typeStill').check();await $('#typeSolid').check();await click('typeSave');
  await page.reload();await $('.landing').waitFor();
  const s=await page.evaluate(()=>[document.documentElement.dataset.type,Appearance.matches,getComputedStyle(document.querySelector('#nav')).backdropFilter]);
  assert.deepEqual(s,['sans',true,'none']);
  await click('tab','mine');await click('settings');await click('typeSettings');
  await $('.typeExample[data-type="mix"]').tap();await click('typeSave');await click('back');await click('tab','plan');
  await openTrip('杭州','旅行手记');
  await click('bag');await click('bagTab','memo');
  assert.match(await $('#memo').evaluate(el=>getComputedStyle(el).fontFamily),/XJFang/);
  assert.ok(await $('#memo').evaluate(el=>el.clientWidth<=window.innerWidth));
},{width:344,height:781});

regression('系统文字放大但布局单位不变时，日期和城市仍使用全宽，互换按钮在两地之间',async({page,click})=>{
  await click('mkOpen','bundle');
  // WebView textZoom enlarges measured line boxes, not the CSS rem track widths.
  await page.evaluate(()=>document.querySelectorAll('#typeProbe,.market input[type=date]').forEach(el=>el.style.setProperty('font-size','32px','important')));
  await page.waitForFunction(()=>document.body.hasAttribute('data-big'));
  const span=await page.evaluate(()=>{
    const box=id=>document.getElementById(id).getBoundingClientRect();
    const swap=document.querySelector('[data-a=mkSwap]').getBoundingClientRect();
    const start=box('mkStart'),end=box('mkEnd'),from=box('mkFrom'),to=box('mkTo');
    return start.width>300&&end.width>300&&start.bottom<end.top&&from.width>300&&
      from.bottom<swap.top&&swap.bottom<to.top&&Math.abs((swap.x+swap.width/2)-innerWidth/2)<5;
  });
  assert.ok(span);
},{width:400,height:802});

async function supplier(page,body,opts={}){
  await page.evaluate(({body,opts})=>{
    const req=mockAndroid.rpc;
    if(!req||req.op!=='quote')throw Error('尚未触发查价');
    nativeResult('response',JSON.stringify({id:req.id,data:{body,at:Date.now(),...opts}}));
  },{body,opts});
}
const rpcOf=page=>page.evaluate(()=>mockAndroid.rpc);
const railFixture=date=>({data:[{trainNum:'G12',departureTime:date+' 13:00',arrivalTime:date+' 15:32',
  departStationName:'甲西',destStationName:'乙东',duration:'2时32分',price:{edzPrice:'55.5',ydzPrice:'120',swzPrice:'2xx'},
  seatAvailable:{edzNum:5,ydzNum:3}}]});

regression('途牛授权：仅手机主动连接，分服务使用授权，页面、脚本、切换品类均不代用户提交',async({page,$,click,text})=>{
  await click('mkOpen','rail');
  await click('mkQuery');
  await text('#mkAccountBox',/手机浏览器/);
  await page.evaluate(()=>document.querySelector('[data-a=mkAuth][data-i=login]').click());
  assert.equal(await page.evaluate(()=>mockAndroid.connection),undefined);
  await click('mkAuth','login');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.connection),{step:'login',service:'train'});
  await page.evaluate(()=>{mockAndroid.connected='train';nativeResult('marketAuth','已连接');});
  await text('.linkState',/已连接/);
  await click('mkKind','flight');await text('.linkState',/连接途牛/);
  await click('mkQuery');await click('mkAuth','login');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.connection),{step:'login',service:'flight'});
  assert.equal(await rpcOf(page),undefined);
  assert.equal(await page.evaluate(()=>mockAndroid.checkout),undefined);
  await click('back');await click('tab','mine');await page.locator('#rideOptions > summary').tap();await click('rideDidi');
  assert.equal(await page.evaluate(()=>mockAndroid.site),'didi');
  await click('railApp');assert.equal(await page.evaluate(()=>mockAndroid.site),'rail');
  assert.equal(await page.evaluate(()=>mockAndroid.locating),undefined);
});
regression('查车票：站点、席别、余量、全员预算、所选差额、12306 与渠道跳转，禁止自动下单',async({page,$,click,fill,text})=>{
  await page.evaluate(()=>mockAndroid.connected=true);
  await click('mkOpen','rail');
  await fill('mkFrom','甲城');await fill('mkTo','乙城');await fill('mkAdults','2');await page.locator('.mkAi > summary').tap();await fill('mkLimit','200');
  await click('mkQuery');const first=await rpcOf(page);assert.equal(first.kind,'rail');assert.equal(first.adults,2);
  await supplier(page,railFixture(first.start));
  await text('.mkRec',/¥111/);
  // 报价是平面内容，不给承载信息的整块面板叠加玻璃。
  assert.deepEqual(await $('.mkRec').evaluate(el=>[getComputedStyle(el).backgroundImage,getComputedStyle(el).backgroundColor]),['none','rgb(255, 255, 255)']);
  await text('.mkList',/预算还剩 ¥89/);await text('.mkList',/超预算 ¥40/);
  assert.equal(await $('.mkList .mkQuote').count(),2);
  await click('mkPick','Q1');await click('mkPick','Q2');await click('mkCompare');
  await text('.mkCompare',/多 ¥129/);await click('mkBook','Q1');
  await text('#sheet',/匹配车次详情/);
  assert.equal(await page.evaluate(()=>mockAndroid.site),undefined);
  await click('railApp');assert.equal(await page.evaluate(()=>mockAndroid.site),'rail');
  assert.equal(await $('#sheet [data-i=tnRail]').count(),0);
  await click('mkLocate');const match=await rpcOf(page);
  assert.equal(match.op,'webFares');assert.equal(match.number,'G12');
  await page.evaluate(()=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{rows:[],at:Date.now()}})));
  await text('#booking-0',/无匹配/);assert.equal(await page.evaluate(()=>mockAndroid.product),undefined);
  await click('close');await click('mkClass','Q1');
  const detail=await rpcOf(page);assert.equal(detail.kind,'seat');assert.equal(detail.stationFrom,'甲西');
  await supplier(page,{data:{trainInfo:{...railFixture(first.start).data[0],departsDate:first.start,departTime:'13:00',arriveTime:'15:32'},
    seatInfo:[{seatName:'二等座',price:65,leftNumber:1}]}});
  await text('.mkList',/余票不足/);assert.equal(await $('.mkRec').count(),0);
  await click('mkReturn');await text('.mkList',/甲西/);
  assert.equal(await page.evaluate(()=>mockAndroid.checkout),undefined);
  assert.ok(await page.evaluate(()=>!Host.load().includes('甲西')&&!mockAndroid.prompts.length));
},{width:360,height:790});
regression('酒店与门票：单项起价不计预算，酒店下钻，同条件对比起价，票种可带到指定日组合',async({page,$,click,fill,text})=>{
  await page.evaluate(()=>mockAndroid.connected=true);await click('mkOpen','hotel');
  await fill('mkTo','甲城');await click('mkQuery');
  await supplier(page,{hotels:[{hotelId:1,hotelName:'东馆',lowestPrice:120},{hotelId:2,hotelName:'西馆',lowestPrice:135}]});
  await text('.mkList',/¥120起/);assert.equal(await $('.mkRec').count(),0);
  await click('mkPick','Q1');await click('mkPick','Q2');await click('mkCompare');await text('.mkCompare',/起价相差 ¥15/);await click('close');
  await click('mkRoom','Q1');assert.equal((await rpcOf(page)).hotelId,'1');
  await supplier(page,{hotelId:1,hotelName:'东馆',roomTypes:[{roomTypeName:'双床房',maxOccupancy:2,ratePlans:[{rmbPrices:'188',count:2}]}]});
  await text('.mkRec',/¥188/);await click('back');await click('mkEdit');await click('mkKind','ticket');
  await fill('mkSpot','甲园');await click('mkQuery');const first=await rpcOf(page);
  await supplier(page,{tickets:[{resName:'入园',startPrice:'19.9',departsDate:first.start}]});
  await text('.mkList',/¥19.90起/);assert.equal(await $('.mkRec').count(),0);
  await click('mkBundle');assert.equal(await $('#mkSpot').inputValue(),'甲园');
  assert.equal(await $('#mkVisit').inputValue(),first.start);
  assert.equal(await $('.segments [aria-pressed=true]').innerText(),'住游');
},{width:320,height:740});
regression('航班报价：舱位与退改、缺税不参与、重查与迟到回包隔离',async({page,click,fill,text})=>{
  await page.evaluate(()=>mockAndroid.connected=true);
  await click('mkOpen','flight');await fill('mkFrom','甲');await fill('mkTo','乙');await click('mkQuery');
  const {start}=await rpcOf(page);
  const f={flightNumber:'AA888',departureTime:start+' 12:16',arrivalTime:start+' 14:20',basePrice:'303',totalTax:'50',remainingSeats:'8'};
  await supplier(page,{data:[f,{...f,flightNumber:'AA123',totalTax:'--'}]});
  await text('.mkRec',/¥353/);await text('.mkList',/税费缺失/);
  await click('mkClass','Q1');assert.equal((await rpcOf(page)).kind,'cabin');
  await supplier(page,{flightInfo:[f],cabinInfo:[{basePrice:'360',totalTax:'48',remainingSeats:3,refundChangeRule:'起飞前可改签'}]});
  await text('.mkRec',/¥408/);await text('.mkList',/起飞前可改签/);
  await click('mkReturn');await click('mkRefresh');await click('mkEdit');await supplier(page,{data:[f]});
  await text('.marketIntro',/查国内航班/);
});
regression('组合比价：真实接口条件、去标识化 MiMo 选择、不同往返方案与预算对比',async({page,$,click,fill,text})=>{
  await page.evaluate(()=>mockAndroid.connected=true);await click('mkOpen','bundle');
  await fill('mkFrom','甲城');await fill('mkTo','乙城');await fill('mkAdults','2');
  await page.locator('.mkAi > summary').tap();await fill('mkLimit','600');await $('#mkAi').check();await click('mkQuery');
  const price=totalAmount=>({currency:'CNY',totalAmount});
  const result=(resources,total)=>({success:true,data:{resources,priceInfo:{...price(total),scope:'SELECTED_RESOURCES',verificationStatus:'ESTIMATED'}}});
  const a=await rpcOf(page);assert.equal(a.route,'rail');
  assert.ok(!('budget' in a||'preference' in a||'useAI' in a));
  const stay={resourceType:'HOTEL',priceInfo:price(240),hotel:{hotelName:'测试旅馆',stay:{checkInDate:a.start,checkOutDate:a.end,roomCount:1}}};
  const ride=(departDate,trainNo)=>({resourceType:'TRAIN',train:{departDate,trainNo,departureTime:'13:00'},priceInfo:price(110)});
  await supplier(page,result([stay,ride(a.start,'G12'),ride(a.end,'G13')],460));
  await page.waitForFunction(()=>mockAndroid.rpc.route==='flight');
  await supplier(page,result([stay,{resourceType:'FLIGHT',flight:{outboundItems:[{flightNo:'AA1',departureTime:a.start+' 10:15'}],
    returnItems:[{flightNo:'AA2',departureTime:a.end+' 12:33'}]},priceInfo:price(320)}],560));
  await page.waitForFunction(()=>!!mockAndroid.budget);
  const {priceConsent,budget,calls}=await page.evaluate(()=>mockAndroid);
  assert.equal(calls.length,2);assert.ok(priceConsent>0&&budget.n===priceConsent);
  assert.doesNotMatch(JSON.stringify(budget.items),/甲城|乙城|测试旅馆|G12|AA1/);
  assert.deepEqual(budget.items.choices.map(r=>r.total),[46000,56000]);
  await page.evaluate(()=>nativeResult('reply',JSON.stringify({pick:'Q2',alternatives:['Q1'],focus:'time',total:1})));
  await text('.mkRec',/MiMo 推荐/);await text('.mkRec',/¥560/);await text('.mkRec',/¥460/);
  await text('.mkBreak',/机票\s*¥320/);await text('.mkBreak',/酒店\s*¥240/);
  await text('.mkRec',/剩余 ¥40/);
  await click('mkBest');await text('.mkCompare',/多 ¥100/);await click('close');
  await click('mkRefresh');const newer=await rpcOf(page);
  assert.equal(newer.route,'rail');assert.equal(await page.evaluate(()=>mockAndroid.priceConsent),0);
  await supplier(page,{data:{}});await page.waitForFunction(()=>mockAndroid.rpc.route==='flight');await supplier(page,{data:{}});
  await text('#main',/暂无可比报价/);assert.equal(await page.evaluate(()=>mockAndroid.calls.length),4);
  assert.ok(await page.evaluate(()=>!Host.load().includes('测试旅馆')));
},{configured:true});
regression('定位与引导：只点开始才申请，暂停清理、外部高德和滴滴互不转交位置',async({page,click,text})=>{
  await page.evaluate(()=>{mockAndroid.enabled=true;});
  await click('tab','explore');await click('wayHere');
  assert.equal(await page.evaluate(()=>mockAndroid.locating),undefined);
  await click('wayStart');assert.equal(await page.evaluate(()=>mockAndroid.locating.follow),false);
  await page.evaluate(()=>nativeResult('wayError',JSON.stringify({id:mockAndroid.locating.id,reason:'未允许定位'})));
  await text('.wayWarning',/未允许定位/);await click('back');
  await page.evaluate(()=>inspect({source:'amap',name:'终点',id:'tmp',city:'城',lng:117.001,lat:30.001}));
  await click('wayTo');await text('.wayTerms',/切到后台/);
  await click('wayStart');assert.ok(await page.evaluate(()=>mockAndroid.locating.follow));
  await page.evaluate(()=>nativeResult('wayLocation',JSON.stringify({id:mockAndroid.locating.id,precise:true,lng:117,lat:30,accuracy:12,area:{address:'临时地址',source:'高德 MCP'}})));
  assert.equal((await rpcOf(page)).guiding,true);
  await page.evaluate(()=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{path:[[117,30],[117,30.001],[117.001,30.001]],
    turns:[{end:1,instruction:'第一段'},{end:2,instruction:'第二段'}],distance:212,duration:185}})));
  await text('.liveTurn',/第一段/);await text('.wayAddress',/临时地址/);
  await click('wayExternal');assert.deepEqual(await page.evaluate(()=>mockAndroid.nav),{from:'',to:'117.001,30.001,终点',mode:'walking'});
  await page.evaluate(()=>nativeResult('wayPaused',JSON.stringify({id:mockAndroid.locating.id,reason:'已暂停定位'})));
  await text('.wayWarning',/暂停/);await click('rideDidi');assert.equal(await page.evaluate(()=>mockAndroid.site),'didi');
  await click('wayLeave');assert.ok(await page.evaluate(()=>mockAndroid.positionStopped&&!Host.load().includes('临时地址')));
});
regression('查价超过十分钟：关闭失效明细、清空选择和建议，不会自动扣查询额度',async({page,$,click,fill,text})=>{
  await page.clock.install({time:new Date('2027-05-01T09:00:00Z')});
  await page.evaluate(()=>mockAndroid.connected=true);
  await click('mkOpen','rail');await fill('mkFrom','甲');await fill('mkTo','乙');await click('mkQuery');
  const first=await rpcOf(page);
  await supplier(page,railFixture(first.start));
  await click('mkPick','Q1');await click('mkCompare');
  await text('#sheet',/报价明细/);
  await page.clock.fastForward(601000);
  await page.waitForFunction(()=>document.getElementById('overlay').hidden);
  assert.equal(await $('.mkTray,.mkRec,[data-a=mkBook]').count(),0);
  await text('.mkList',/报价已过期/);
  assert.equal(await page.evaluate(()=>mockAndroid.calls.length),1);
});
regression('地图地点清单可展开收起、按十处分组，不隐藏余下的行程地标',async({page,click,text,$})=>{
  await page.evaluate(()=>{
    mockAndroid.enabled=true;
    mapTab(Array.from({length:15},(_,i)=>({name:'地标'+i,lng:115+i*.005,lat:31,source:'amap'})),true);
  });
  assert.equal((await rpcOf(page)).markers.length,10);
  assert.equal(await $('.mapItems').isVisible(),false);
  await click('expandMap');await text('.mapItems',/地标9/);
  await click('mapGroup',1);assert.equal((await rpcOf(page)).markers.length,5);
  await click('expandMap');await text('.mapItems',/地标14/);
  await page.evaluate(()=>window.appBack());
  assert.equal(await $('.mapItems').isVisible(),false);
  assert.equal(await $('.mapToggle').getAttribute('aria-expanded'),'false');
  assert.equal(await page.evaluate(()=>mockAndroid.calls.length),2);
},{width:360,height:780});
regression('周末双城组合：相同日期与人数，两城费用按真实返回分别核算，复制只含所选目的地',async({page,$,click,text,fill})=>{
  await page.evaluate(()=>mockAndroid.connected=true);
  await click('wkOpen');
  for(const name of ['南京','杭州']){await click('wkOption');await fill('wkCity',name);await click('wkSaveOption');}
  await click('mkRivals');await text('.marketSubmit',/4 次/);
  await click('mkRoute','rail');
  await text('.marketSubmit',/2 次/);
  await fill('mkFrom','上海');await fill('mkAdults','2');
  await fill('mkSpot','甲园');await click('mkQuery');await text('#mkIssue',/都填写景区/);
  assert.equal(await rpcOf(page),undefined);
  await fill('mkSpot','');await click('mkQuery');
  const first=await rpcOf(page);
  assert.equal(first.to,'南京');assert.equal(first.adults,2);
  assert.doesNotMatch(JSON.stringify(first),/杭州|other|预算/);
  const price=totalAmount=>({currency:'CNY',totalAmount});
  const report=(r,amount)=>({data:{resources:[
      {resourceType:'HOTEL',priceInfo:price(amount),hotel:{cityName:r.to,hotelName:r.to+'旅馆',stay:{checkInDate:r.start,checkOutDate:r.end,roomCount:1}}},
      ...[r.start,r.end].map((departDate,i)=>({resourceType:'TRAIN',train:{trainNo:'G1'+i,departDate},priceInfo:price(50)}))
    ],priceInfo:{...price(amount+100),scope:'SELECTED_RESOURCES',verificationStatus:'ESTIMATED'}}});
  await supplier(page,report(first,200));await page.waitForFunction(()=>mockAndroid.rpc.to==='杭州');
  const second=await rpcOf(page);
  assert.equal(second.start,first.start);assert.equal(second.end,first.end);assert.equal(second.adults,first.adults);
  assert.doesNotMatch(JSON.stringify(second),/南京/);
  await supplier(page,report(second,180));
  await text('.mkRec',/杭州/);await text('.mkRec',/¥280/);
  await click('mkBest');await text('.mkCompare',/多 ¥20/);await click('mkBook','Q2');
  assert.doesNotMatch(await $('#sheet').innerText(),/南京/);
  await click('mkCopy','Q2');
  const chosen=await page.evaluate(()=>mockAndroid.copied);assert.match(chosen,/杭州/);assert.doesNotMatch(chosen,/南京/);
  assert.equal(await page.evaluate(()=>mockAndroid.calls.length),2);
  assert.equal(await page.evaluate(()=>mockAndroid.checkout),undefined);
},{width:348,height:740});

regression('头像仅本机存储：选择、取消、保存、使用系统头像',async({page,$,click,fill,text})=>{
  await click('tab','mine');await click('account');await click('facePick');
  assert.equal(await page.evaluate(()=>mockAndroid.picked),true);
  const select=()=>page.evaluate(()=>nativeResult('facePreview',mockAndroid.preview='data:image/jpeg;base64,/9j/4AAQSkZJRg=='));
  await select();assert.equal(await $('#currentFace img').count(),1);
  await click('close');assert.equal(await $('.account img').count(),0);
  await click('account');await select();await click('saveProfile');
  assert.equal(await $('.account img').count(),1);
  assert.ok(!/jpe?g|base64/.test(await page.evaluate(()=>Host.load())));
  await click('account');await click('faceDefault');await click('saveProfile');
  assert.equal(await $('.account .defaultFace').count(),1);
  assert.equal(await page.evaluate(()=>mockAndroid.rpc),undefined);
},{width:320,height:680});

regression('地址省市区县：重名候选、级联选择、用户主动发起高德核对',async({page,$,click,fill,text})=>{
  await click('new');await fill('city','鼓楼区');
  await text('.placeHits',/南京市/);await text('.placeHits',/徐州市/);
  assert.equal(await page.evaluate(()=>mockAndroid.rpc),undefined);
  await click('locChoose','city');
  assert.equal(await $('#areaP').inputValue(),'');assert.ok(await $('#useArea').isDisabled());
  await $('#areaP').selectOption('330000');await $('#areaC').selectOption('330100');await $('#areaD').selectOption('330106');
  await text('#areaCurrent',/杭州市.*西湖区/);await $('#useArea').tap();
  assert.equal(await $('#city').inputValue(),'杭州');await click('saveTrip');
  await text('.planTitle',/西湖区/);
  await click('rename');await click('locChoose','city');
  assert.equal(await $('#areaD').inputValue(),'330106');
  await fill('areaText','南京市鼓楼区');await text('#areaCurrent',/江苏省.*南京市.*鼓楼区/);
  await page.evaluate(()=>{mockAndroid.enabled=true;});await fill('areaText','杭州市西湖区北山街');
  assert.equal(await $('#areaD').inputValue(),'330106');
  await $('#areaCheck').tap();const rpc=await rpcOf(page);
  assert.equal(rpc.op,'geocode');assert.equal(rpc.address,'杭州市西湖区北山街');
  await page.evaluate(()=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{matches:[]}})));
  await text('#areaNet',/没有找到/);await page.keyboard.press('Escape');await text('#title',/行程信息/);
},{width:360,height:760});

regression('一次手机授权：主动连接全部，切换品类不重复弹授权，不自动查价',async({page,click,text})=>{
  await click('mkOpen','hotel');await click('mkAccount');await text('#mkAccountBox',/一次授权/);
  await page.evaluate(()=>document.querySelector('[data-a=mkAuth][data-i=all]').click());
  assert.equal(await page.evaluate(()=>mockAndroid.connection),undefined);
  await click('mkAuth','all');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.connection),{step:'all',service:'hotel'});
  await page.evaluate(()=>{Host.marketStateOf=k=>k==='hotel'?'on':'renew';mockAndroid.connected=true;nativeResult('marketAuth','');});
  for(const k of ['flight','rail','ticket','bundle']){await click('mkKind',k);await text('.linkState',/待验权/);}
  assert.equal(await rpcOf(page),undefined);
});

regression('手动报价可单独比价、修改和删除，不联网也能核对多人多间金额',async({page,$,click,fill,text})=>{
  await click('mkOpen','hotel');await click('mkRate');await fill('entryTo','南京');await fill('entryName','甲酒店');
  await fill('entryVariant','双床房');await fill('entryVendor','门店');await fill('entryPax','3');await fill('entryRooms','2');
  await fill('entryPrice','350.50');await $('#entryFull').check();await text('#entryCost',/¥701/);
  await click('mkSaveRate');await text('.mkList',/手动/);await text('.mkRec',/¥701/);
  assert.equal(await rpcOf(page),undefined);
  const book=await page.evaluate(()=>JSON.parse(Host.load()).rateBook);assert.equal(book[0].cents,35050);
  await click('mkEdit');await click('mkRateHistory');await click('mkRateEdit',book[0].id);
  await fill('entryPrice','380');await click('mkSaveRate');await text('.mkRec',/¥760/);
  await click('mkEdit');await click('mkRateHistory');await click('mkRateEdit');await click('mkErase');await click('mkEraseYes');
  assert.deepEqual(await page.evaluate(()=>JSON.parse(Host.load()).rateBook),[]);
},{width:360,height:800});

regression('网页车次查价：无途牛授权也可读，商品能力只在点按后送回 Android',async({page,$,click,fill,text})=>{
  await click('mkOpen','rail');await fill('mkFrom','北京');await fill('mkTo','上海');await fill('mkNumber','g501');
  await click('mkWeb');const query=await rpcOf(page);assert.equal(query.number,'G501');assert.equal(query.op,'webFares');
  assert.equal(await page.evaluate(()=>mockAndroid.connection),undefined);
  const id='12121212-1234-5678-1234-123456789012';
  await page.evaluate(id=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{at:Date.now(),
    rows:[{kind:'rail',title:'G501 · 二等座',code:'G501',fareClass:'二等座',time:'06:42',until:'11:27',unit:66700,
    stockNote:'有票',stationFrom:'北京南',stationTo:'上海',route:'北京南 → 上海',booking:id}]}})),id);
  await text('.mkList',/同程公开页/);await text('.mkList',/G501/);
  assert.equal(await page.evaluate(()=>mockAndroid.product),undefined);
  await click('mkBook','Q1');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.product),{handle:id,variant:'二等座'});
  assert.equal(await page.evaluate(()=>mockAndroid.site),undefined);
  assert.ok(!JSON.stringify(await page.evaluate(()=>Host.load())).includes(id));
});

regression('不点候选也能解析唯一县区，查询只传所属城市，不把街道发给供应商',async({page,$,click,fill,text})=>{
  await click('new');await fill('city','江苏南京鼓楼区中山路');await click('saveTrip');
  await text('.planTitle',/鼓楼区/);await click('rename');assert.equal(await $('#city').inputValue(),'南京');
  await click('locChoose','city');assert.equal(await $('#areaD').inputValue(),'320106');
  await fill('areaText','朝阳区');assert.ok(await $('#useArea').isDisabled());
  await fill('areaText','310115');await text('#areaCurrent',/上海市.*浦东新区/);await $('#useArea').tap();assert.equal(await $('#city').inputValue(),'上海');
  await click('saveTrip');await click('back');await click('mkOpen','rail');
  await fill('mkFrom','江苏省南京市建邺区');await fill('mkTo','浙江省杭州市西湖区北山街');
  await click('mkWeb');const q=await rpcOf(page);
  assert.equal(q.from,'南京');assert.equal(q.to,'杭州');assert.doesNotMatch(JSON.stringify(q),/建邺区|西湖区|北山街/);
});

regression('门票双源：单项未锁日期不进预算，筛选后只打开指定票种',async({page,$,click,fill,text})=>{
  await click('mkOpen','ticket');await fill('mkTo','南京');await fill('mkSpot','牛首山');
  await click('mkWeb');const tc=await rpcOf(page);assert.equal(tc.provider,'web');
  const prefix='12451212-1234-5678-1234-12345678901';
  await page.evaluate(()=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{at:Date.now(),rows:[],more:true}})));
  await page.waitForFunction(()=>mockAndroid.rpc.provider==='qunar');
  assert.equal((await rpcOf(page)).scenic,'牛首山');
  await page.evaluate(prefix=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{at:Date.now(),rows:
    ['成人票','年卡','老人票','学生票'].map((item,i)=>({kind:'ticket',vendor:'去哪儿',level:i===0?'product':'category',
      unit:8000,title:'牛首山文化旅游区 · '+item,ticketName:item,scenicName:'牛首山文化旅游区',booking:prefix+i}))}})),prefix);
  await text('.mkList',/去哪儿公开页/);await text('.mkList',/未计入预算/);
  await click('mkFacet','adult');assert.equal(await $('.mkList .mkQuote').count(),1);await text('.mkList',/成人票/);
  await click('mkFacet','all');
  await fill('mkLocalFilter','老人票');
  assert.equal(await $('.mkList .mkQuote').count(),1);
  assert.equal(await page.evaluate(()=>mockAndroid.product),undefined);
  await click('mkBook');assert.deepEqual(await page.evaluate(()=>mockAndroid.product),{handle:prefix+2,variant:''});
  assert.equal(await page.evaluate(()=>mockAndroid.site),undefined);
  await fill('mkLocalFilter','成人票');await click('mkBook');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.product),{handle:prefix+0,variant:''});
  await click('mkPage');assert.equal((await rpcOf(page)).page,2);assert.equal((await rpcOf(page)).provider,'web');
});
regression('酒店按名称连续查阅，最多三页，不误入不匹配的商品',async({page,$,click,fill,text})=>{
  await click('mkOpen','hotel');await fill('mkTo','南京');await fill('mkKey','金陵饭店');await click('mkWeb');
  for(let i=1;i<=3;i++){
    await page.waitForFunction(i=>mockAndroid.rpc.page===i,i);
    assert.equal((await rpcOf(page)).provider,'web');
    await page.evaluate(()=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{at:Date.now(),rows:[],more:true}})));
  }
  await text('.mkEmpty',/暂无可比报价/);
  assert.equal((await rpcOf(page)).page,3);
  assert.equal(await page.evaluate(()=>mockAndroid.product),undefined);
  await click('mkPage');assert.equal((await rpcOf(page)).page,4);
});

regression('从同程按同名查途牛房型：库存、面积、餐食和退改均可核对，只带商品引用和房型去平台',async({page,$,click,fill,text})=>{
  await page.evaluate(()=>mockAndroid.connected=true);
  await click('mkOpen','hotel');await fill('mkTo','南京');await click('mkWeb');
  const id='12121212-1234-5678-1234-123456789013';
  await page.evaluate(id=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{at:Date.now(),rows:[
    {kind:'hotel',title:'南京甲馆',unit:16900,booking:id}]}})),id);
  await click('mkHotelRates');const first=await rpcOf(page);
  assert.equal(first.keyword,'南京甲馆');assert.equal(first.kind,'hotel');
  await supplier(page,{hotels:[{hotelName:'乙馆',hotelId:13,lowestPrice:160},{hotelName:'甲馆',hotelId:8,lowestPrice:150}]});
  await page.waitForFunction(()=>mockAndroid.rpc.kind==='room');
  const req=await rpcOf(page);assert.equal(req.hotelId,'8');assert.equal(req.start,first.start);assert.equal(req.end,first.end);
  await supplier(page,{hotelName:'甲馆',hotelId:8,roomTypes:[{roomTypeName:'朝阳双床房',maxOccupancy:2,bedType:'双床',roomSize:28,
    ratePlans:[{ratePlanName:'双早',mealText:'含两份早餐',cancelDesc:'入住前一日可退',count:3,rmbPrices:'199'}]}]});
  await text('.mkList',/双床房/);await click('mkBook');
  await text('.mkFacts',/28 ㎡/);await text('.mkFacts',/两份早餐/);await text('.mkFacts',/一日可退/);
  await text('.bookTarget',/仅匹配到同名酒店/);assert.equal(await page.evaluate(()=>mockAndroid.product),undefined);
  await click('mkGoProduct');assert.deepEqual(await page.evaluate(()=>mockAndroid.product),{handle:id,variant:'朝阳双床房'});
  await click('close');await click('mkReturn');await text('.mkList',/南京甲馆/);
},{width:360,height:780});

regression('联查分页来源独立，翻页不丢已选，只有高铁、城际和动车进入限定预算',async({page,$,click,fill,text})=>{
  await page.evaluate(()=>mockAndroid.connected=true);
  await click('mkOpen','rail');await fill('mkFrom','甲城');await fill('mkTo','乙城');await $('#mkFast').check();
  await click('mkJoint');const q=await rpcOf(page);assert.equal(q.fast,true);
  const train=railFixture(q.start).data[0];
  await supplier(page,{data:[train,{...train,trainNum:'K208',price:{edzPrice:6}}]},{more:true});
  await page.waitForFunction(()=>mockAndroid.rpc.op==='webFares');
  assert.equal((await rpcOf(page)).fast,true);
  await page.evaluate(()=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{at:Date.now(),rows:[],more:false}})));
  await text('.mkList',/G12/);assert.doesNotMatch(await $('.mkList').innerText(),/K208/);
  await click('mkPick','Q1');await click('mkPage','tn');assert.equal((await rpcOf(page)).page,2);
  assert.equal((await rpcOf(page)).op,'quote');
  await supplier(page,{data:[{...train,trainNum:'D15'}]});await text('.mkList',/D15/);
  await text('.mkTray',/1\/3/);assert.equal(await $('[data-a=mkPage]').count(),0);
});

regression('仅经济舱与未税票面比较：可比价差但不能当作已含税预算',async({page,$,click,fill,text})=>{
  await click('mkOpen','flight');await fill('mkFrom','北京');await fill('mkTo','上海');await $('#mkCnyCabin').selectOption('M');
  await click('mkWeb');assert.equal((await rpcOf(page)).economy,true);
  await page.evaluate(()=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{at:Date.now(),rows:
    ['经济舱','公务舱','经济舱'].map((fareClass,i)=>({kind:'flight',title:'航班 '+i,code:'CA132'+i,fareClass,time:'18:00',unit:32400+i*1000,
      stationFrom:'首都 T2',stationTo:'浦东 T1',booking:'12451212-1234-5678-1234-12345678901'+i}))}})));
  await text('.mkList',/航班 0/);assert.equal(await $('.mkQuote').count(),2);assert.equal(await $('.mkRec').count(),0);
  await click('mkPick','Q1');await click('mkPick','Q2');await click('mkCompare');
  await text('.mkCompare',/每人票面价差/);await text('.mkCompare',/多 ¥20/);await text('.mkCompare',/未含税费/);
});

regression('我的报价按历史条件回看和重算，断网不触发查价',async({page,$,click,fill,text})=>{
  await click('tab','mine');await click('mkNotebook');await click('mkRecords','rail');
  await fill('entryFrom','上海');await fill('entryTo','南京');await fill('entryName','G1044');
  await fill('entryVariant','二等座');await fill('entryVendor','柜台');await fill('entryPax','2');
  await fill('entryPrice','122');await $('#entryFull').check();await click('mkSaveRate');await text('.mkRec',/¥244/);
  await click('back');await click('back');await click('mkNotebook');await click('mkRecords','rail');
  await text('#sheet',/G1044/);await click('mkRateList');await text('.mkRec',/¥244/);
  assert.equal(await rpcOf(page),undefined);
},{width:320,height:690});

regression('网页组合免登录：未锁房型起价不冒充总价；两项各自直接打开选中详情',async({page,$,click,fill,text})=>{
  await click('mkOpen','bundle');await click('mkRoute','rail');
  await fill('mkFrom','上海');await fill('mkTo','南京');await $('#mkRt').uncheck();
  await click('mkMix');
  const first=await rpcOf(page);
  assert.equal(first.op,'webFares');assert.equal(first.kind,'rail');assert.equal(first.to,'南京');
  const prefix='12451212-1234-5678-1234-12345678901';
  await page.evaluate(prefix=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{at:Date.now(),rows:[
    {kind:'rail',title:'G1044 · 二等座',time:'17:24',code:'G1044',stationFrom:'上海虹桥',stationTo:'南京南',stockNote:'有票',
      fareClass:'二等座',duration:'1h25m',unit:12200,booking:prefix+4}]}})),prefix);
  await page.waitForFunction(()=>mockAndroid.rpc.kind==='hotel');
  const stay=await rpcOf(page);assert.equal(stay.op,'webFares');assert.ok(stay.end>stay.start);
  await page.evaluate(prefix=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{at:Date.now(),rows:[
    {kind:'hotel',title:'酒店',unit:29900,booking:prefix+7}]}})),prefix);
  await text('.mkQuote',/已核部分 ¥122/);await text('.mkQuote',/¥299起/);
  assert.equal(await $('.mkRec').count(),0);await click('mkBook');
  await text('.routeMatch',/G1044/);await click('mkGoProduct','0');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.product),{handle:prefix+4,variant:'二等座'});
  await click('mkGoProduct','1');assert.deepEqual(await page.evaluate(()=>mockAndroid.product),{handle:prefix+7,variant:''});
  assert.equal(await page.evaluate(()=>mockAndroid.checkout),undefined);
  assert.equal(await page.evaluate(()=>mockAndroid.connection),undefined);
},{width:360,height:790});

regression('酒店页面可在无途牛权限时查找房型；手填文字不能变成启动地址',async({page,$,click,fill,text})=>{
  await click('mkOpen','hotel');await fill('mkTo','南京');await click('mkWeb');
  const handle='12222222-1234-5678-1234-123456789011';
  await page.evaluate(booking=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{at:Date.now(),rows:[
    {kind:'hotel',title:'酒店名称',unit:10000,booking}]}})),handle);
  await click('mkSeekRoom');await text('#sheet',/在这家酒店/);
  await fill('mkLookRoom','https://example.invalid/');await click('mkFindRoom');
  assert.equal(await page.evaluate(()=>mockAndroid.product),undefined);
  await fill('mkLookRoom','大床房');await click('mkFindRoom');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.product),{handle,variant:'大床房'});
},{width:320,height:705});

regression('仅将所选房型的内存引用用于组合核价，日期变化须重新选择',async({page,$,click,fill,text})=>{
  await page.evaluate(()=>mockAndroid.connected=true);
  await click('mkOpen','hotel');await fill('mkTo','南京');await click('mkQuery');
  const first=await rpcOf(page);
  await supplier(page,{hotels:[{hotelName:'甲馆',hotelId:8,lowestPrice:150}]});
  await click('mkRoom');
  const roomRef='12222222-1234-5678-1234-123456789012';
  await supplier(page,{hotelName:'甲馆',hotelId:8,roomTypes:[{roomTypeName:'朝阳双床房',maxOccupancy:2,bedType:'双床',roomSize:28,
    ratePlans:[{ratePlanName:'双早',mealText:'含两份早餐',count:3,rmbPrices:'199',roomRef}]}]});
  await click('mkWith');await text('.roomPin',/朝阳双床房/);
  assert.equal(await $('[data-a=mkMix]').count(),0);
  await fill('mkFrom','上海');await fill('mkAdults','2');await click('mkQuery');
  await text('#mkIssue',/限定房型/);assert.equal((await rpcOf(page)).kind,'room');
  await fill('mkAdults','1');await click('mkQuery');
  const q=await rpcOf(page);assert.equal(q.kind,'bundle');assert.equal(q.roomRef,roomRef);
  assert.equal(q.to,first.to);assert.equal(q.start,first.start);assert.equal(q.end,first.end);
  assert(!JSON.stringify(q).includes('双早'));
},{width:360,height:790});

regression('从网页车次保留往返号查组合，不会把限定条件套到其他城市',async({page,$,click,fill,text})=>{
  await page.evaluate(()=>mockAndroid.connected=true);
  await click('mkOpen','rail');await fill('mkFrom','上海');await fill('mkTo','南京');await click('mkWeb');
  const first=await rpcOf(page);
  await page.evaluate(()=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{at:Date.now(),rows:[
    {kind:'rail',title:'G1044',code:'G1044',unit:12200,time:'17:24',stockNote:'有票',booking:'12222222-1234-5678-1234-123456789013'}]}})));
  await click('mkWith');assert.equal(await $('#mkOutNo').inputValue(),'G1044');
  assert.equal(await $('#mkFrom').inputValue(),first.from);assert.equal(await $('#mkTo').inputValue(),first.to);
  await click('mkPair');assert.equal(await $('#mkOther').count(),0);
  await $('#mkRt').check();await fill('mkBackNo','D12');await click('mkQuery');
  const q=await rpcOf(page);assert.equal(q.kind,'bundle');
  assert.equal(q.route,'rail');assert.equal(q.outNo,'G1044');assert.equal(q.backNo,'D12');assert.equal(q.rt,true);
},{width:360,height:790});

regression('选中组合后一键匹配准确日期与班次，未确认不离开应用，失败项不自动替换',async({page,$,click,fill,text})=>{
  await page.evaluate(()=>mockAndroid.connected=true);
  await click('mkOpen','bundle');await click('mkRoute','rail');await fill('mkFrom','上海');await fill('mkTo','南京');
  await click('mkQuery');
  const a=await rpcOf(page),price=n=>({currency:'CNY',totalAmount:n});
  const hotel={resourceType:'HOTEL',priceInfo:price(240),hotel:{hotelName:'甲馆',stay:{checkInDate:a.start,checkOutDate:a.end,roomCount:1}}};
  const ride=(departDate,trainNo)=>({resourceType:'TRAIN',train:{departDate,trainNo,departureTime:'13:00'},priceInfo:price(110)});
  await supplier(page,{success:true,data:{resources:[hotel,ride(a.start,'G12'),ride(a.end,'G13')],priceInfo:{...price(460),scope:'SELECTED_RESOURCES',verificationStatus:'ESTIMATED'}}});
  await click('mkBook');assert.equal(await page.evaluate(()=>mockAndroid.calls.length),1);
  await click('mkMatchAll');
  const ref='11112222-1234-5678-1234-12345678901';
  const response=(i,kind,detail)=>page.evaluate(([booking,kind,row])=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{at:Date.now(),rows:[
    {kind,unit:11000,title:'甲馆',booking,...row}]}})),[ref+i,kind,detail]);
  assert.equal((await rpcOf(page)).keyword,'甲馆');
  await response(1,'hotel',{title:'另一馆'});
  await page.waitForFunction(()=>mockAndroid.rpc.number==='G12');
  assert.equal((await rpcOf(page)).start,a.start);
  await response(2,'rail',{title:'G12',code:'G12',time:'13:00',fareClass:'二等座',stockNote:'有票'});
  await page.waitForFunction(()=>mockAndroid.rpc.number==='G13');
  const back=await rpcOf(page);assert.equal(back.start,a.end);assert.equal(back.from,'南京');assert.equal(back.to,'上海');
  await response(3,'rail',{title:'G13',code:'G13',time:'13:01',fareClass:'二等座',stockNote:'有票'});
  await page.waitForFunction(()=>document.querySelector('#matchState').textContent.includes('找到'));
  await text('#matchState',/找到 1 \/ 3/);assert.equal(await $('[data-a="mkGoProduct"]').count(),1);
  assert.equal(await page.evaluate(()=>mockAndroid.product),undefined);
  await click('mkGoProduct');assert.equal(await page.evaluate(()=>mockAndroid.product.handle),ref+2);
});

regression('单次区县定位：确认前不改城市、不传街道；拒绝、改字、关窗都不会被迟到结果覆盖',async({page,$,click,fill,text})=>{
  await click('new');await fill('city','杭州');await click('locChoose','city');
  assert.equal(await page.evaluate(()=>mockAndroid.areaOnly),undefined);
  await $('#areaHere').tap();await text('#areaNet',/配置高德/);
  await page.evaluate(()=>{mockAndroid.enabled=true;});
  await $('#areaHere').tap();
  let id=await page.evaluate(()=>mockAndroid.areaOnly);
  assert.ok(id>0);assert.equal(await page.evaluate(()=>mockAndroid.locating),undefined);
  const send=(id,fields={})=>page.evaluate(({id,fields})=>nativeResult('areaLocation',JSON.stringify({
    id,accuracy:35,fine:true,province:'上海市',city:'上海市',district:'闵行区',adcode:'310112',...fields
  })),{id,fields});
  await send(id,{reason:'未允许定位'});
  await text('#areaNet',/未允许定位/);assert.equal(await $('#areaText').inputValue(),'杭州');
  await $('#areaHere').tap();
  id=await page.evaluate(()=>mockAndroid.areaOnly);
  await fill('areaText','南京鼓楼区');await send(id);
  assert.equal(await page.evaluate(()=>mockAndroid.areaStopped),id);
  assert.equal(await $('#areaD').inputValue(),'320106');
  await $('#areaHere').tap();id=await page.evaluate(()=>mockAndroid.areaOnly);
  await page.keyboard.press('Escape');await send(id);assert.equal(await $('#city').inputValue(),'杭州');
  await click('locChoose','city');await $('#areaHere').tap();
  const other=await page.evaluate(()=>mockAndroid.areaOnly);
  await send(id);assert.equal(await $('#areaText').inputValue(),'杭州');
  await send(other,{fine:false,accuracy:1200});await text('#areaNet',/大致位置.*1200/);
  assert.equal(await $('#areaD').inputValue(),'310112');
  assert.equal(await $('#city').inputValue(),'杭州');
  await $('#useArea').tap();assert.equal(await $('#city').inputValue(),'上海');
  await text('.placePath',/上海市.*闵行区/);
  assert.equal(await page.evaluate(()=>mockAndroid.rpc),undefined);
},{configured:true,width:340,height:730});

regression('真实区划名称仅匹配一致的地区，模糊区名或变更后的旧区码不会误选',async({page})=>{
  const rows=await page.evaluate(()=>[
    {district:'鼓楼区'},
    {city:'杭州市',province:'江苏省',district:'鼓楼区',adcode:'320106'},
    {city:'南京市',province:'江苏省',district:'鼓楼区',adcode:'330106'},
    {city:'上海',province:'上海市',district:'闵行区'},
    {city:'重庆市',district:'酉阳土家族苗族自治县'},
    {province:'江苏省',city:'南京'},
    {province:'江苏省'}
  ].map(x=>Regions.localArea(x)?.id||null));
  assert.deepEqual(rows,[null,null,'320106','310112','500242','320100',null]);
});

regression('光学按钮的扩展画布不能改变安卓视口，导航始终完整悬浮',async({page,openTrip,click,$})=>{
  await openTrip('南京','周末南京');await click('back');
  await $('#top .topCreate').waitFor({state:'visible'});
  await page.waitForTimeout(350);
  // Reproduce the lens' measured 27px overscan even on headless machines
  // where WebGL/SwiftShader is deliberately not used for the app's UI.
  const rect=await page.evaluate(async()=>{
    const el=document.querySelector('#top .topCreate');
    el.dataset.glassHost='';el.dataset.glassReady='';
    const edge=document.createElement('canvas');edge.setAttribute('aria-hidden','true');
    Object.assign(edge.style,{position:'absolute',right:'-27px',top:'0',width:'160px',height:'50px'});
    el.append(edge);
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const bar=document.querySelector('#nav').getBoundingClientRect();
    return [innerWidth,innerHeight,document.documentElement.scrollWidth,bar.bottom,bar.left,bar.right];
  });
  assert.deepEqual(rect.slice(0,3),[400,778,400]);
  assert.ok(rect[3]<=766&&rect[4]>10&&Math.abs(rect[4]+rect[5]-400)<1);
},{width:400,height:778});

regression('账单识别：拍照、本机核对和手动 AI 分支隔离，未确认前不入库',async({page,click,$,text,openTrip,fill})=>{
  await openTrip('南京','账本照片',3);
  await click('bag');await click('bagTab','money');
  await click('cbPick','camera');
  assert.equal(await page.evaluate(()=>mockAndroid.billPick),'camera');
  const scan=()=>page.evaluate(()=>{
    nativeResult('billStart','72');
    nativeResult('billBatch',JSON.stringify({id:72,pages:[{preview:true,text:'支付宝\n晚餐\n-95.30\n支付时间：2027-04-17 11:58:09\n交易成功\n订单号 1234567890123456789'}]}));
  });
  await scan();
  assert.equal(await $('#cbAmount').inputValue(),'95.30');
  assert.equal(await $('#cbDay').inputValue(),'1');
  await click('cbLook');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.viewBill),[72,0,false]);
  assert.equal(await page.evaluate(()=>JSON.parse(Host.load()).trips[0].expenses.length),0);
  await click('cbVision');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.viewBill),[72,0,true]);
  await page.evaluate(()=>{
    nativeResult('billThinking','0');
    nativeResult('billVision',JSON.stringify({id:72,index:0,text:JSON.stringify({bill:true,source:'alipay',name:'午间用餐',amount:'95.80',date:'2027-04-17',currency:'CNY',direction:'expense'})}));
  });
  await text('#sheet',/识别金额不同/);
  assert.equal(await $('#cbAmount').inputValue(),'');
  await fill('cbAmount','95.80');await click('cbApply');await text('#toast',/勾选确认/);
  await $('#cbChecked').check();await click('cbApply');
  await text('#main',/95.80/);
  const state=await page.evaluate(()=>[Host.load(),mockAndroid.forgotBill,mockAndroid.prompts]);
  const record=JSON.parse(state[0]).trips[0].expenses[0];
  assert.deepEqual([record.cents,record.day,record.via,record.source,record.name],[9580,1,'vision','alipay','午间用餐']);
  assert.doesNotMatch(state[0],/123456789|data:image|账单详情|交易成功/);
  assert.equal(state[1],72);assert.deepEqual(state[2],[]);
  await scan();await click('close');
  await page.evaluate(()=>nativeResult('billBatch',JSON.stringify({id:72,pages:[]})));
  assert.ok(!await $('#overlay').isVisible());
},{configured:true,width:365,height:779});
regression('账单识别：微信表格按日期筛选，收入、退款、重复与跨行程金额不会批量计入',async({page,click,$,text,openTrip})=>{
  await openTrip('杭州','同行',2);await click('bag');await click('bagTab','money');
  await click('cbPick','files');await click('cbPick','table');
  assert.equal(await page.evaluate(()=>mockAndroid.billPick),'table');
  await page.evaluate(()=>{
    nativeResult('billStart','33');
    const row=['wechat','2027-04-16 08:00','早餐铺','豆花','餐饮','支出','5.50','支付成功'];
    const seen=(n,v)=>{const r=row.slice();r[n]=v;return r;};
    nativeResult('billBatch',JSON.stringify({id:33,rows:[row,row,seen(5,'收入'),seen(7,'已全额退款'),seen(1,'2026-01-10'),seen(6,'36.10')]}));
  });
  await text('#sheet',/已拦下 2/);await click('cbScope','all');await text('#sheet',/疑似重复/);
  await click('cbPagePick');await text('#sheet',/已选 2 笔/);
  await click('cbSave');await text('#main',/41.60/);
  const entries=await page.evaluate(()=>JSON.parse(Host.load()).trips[0].expenses);
  assert.deepEqual(entries.map(x=>[x.cents,x.via]),[[550,'table'],[3610,'table']]);
  await page.reload();await text('.landing',/同行/);
  assert.equal(await page.evaluate(()=>JSON.parse(Host.load()).trips[0].expenses.length),2);
});
regression('账单识别：自定义模板保留分类与字段名，不复制备注或字段值',async({page,click,$,text,openTrip,fill})=>{
  await openTrip('成都','周末',2);await click('bag');await click('bagTab','money');
  await click('cbDIY');await click('ldExpense');
  await fill('ldName','租用相机');await fill('ldAmount','85.02');await fill('cbCategory','器材');
  await $('.cbDetails summary').tap();
  await fill('cbKey','租期');await fill('cbValue','二天');await fill('cbNote','周日到柜台归还');
  await $('#cbTemplate').check();await click('ldSaveExpense');await text('#main',/二天/);
  await click('cbDIY');await click('cbUse',0);
  assert.equal(await $('#ldName').inputValue(),'租用相机');
  assert.equal(await $('#cbKey').inputValue(),'租期');
  assert.equal(await $('#cbCategory').inputValue(),'器材');
  assert.equal(await $('#cbValue').inputValue(),'');
  assert.equal(await $('#cbNote').inputValue(),'');
  await click('close');
  await click('cbPick','paste');await fill('cbText','微信支付\n午餐\n-¥16.00\n交易时间 2027年04月17日 12:00');
  await click('cbParse');await click('cbApply');await text('#main',/101.02/);
  const cash=await page.evaluate(()=>JSON.parse(Host.load()));
  assert.equal(cash.trips[0].expenses[1].source,'wechat');
  assert.equal(cash.trips[0].expenses[1].day,1);
  assert.doesNotMatch(JSON.stringify(cash.billTemplates),/周日|二天/);
},{width:330,height:712});

// 城市邮册只在真实按键路径下使用 Android 文件桥。这里的示例照片只存在于测试路由。
const journal=page=>page.evaluate(()=>JSON.parse(Host.load()).passport||[]);
const daysAway=(page,n)=>page.evaluate(n=>J.dateAt(J.dateAt(),n),n);
const fitsScreen=async(page)=>assert.ok(await page.evaluate(()=>{
  const root=document.documentElement,modal=document.querySelector('#sheet .scroll');
  return root.scrollWidth<=innerWidth+1&&(!modal||modal.scrollWidth<=modal.clientWidth+1);
}));
async function pictureBridge(page){
  const path=require('node:path');
  await page.route('**/memory/*',route=>route.fulfill({
    path:path.resolve(__dirname,'../app/src/main/assets/',route.request().url().includes('aaaaa')?'coast.png':'camp.png')
  }));
  await page.evaluate(()=>{
    Host.pickPostPhotos=(job,count)=>mockAndroid.photoPick={job,count};
    Host.releasePostPhotos=job=>(mockAndroid.released||=[]).push(job);
    Host.savePostcard=png=>mockAndroid.png=png;
    Host.exportPortable=()=>mockAndroid.portable=true;
    window.photosReady=keys=>nativeResult('postPhotos',mockAndroid.photoPick.job+'|ok|'+keys.join(','));
  });
}
regression('邮册 · 旧库不虚构足迹，计划不盖章；行程当天一键到访、写记忆、重新进入只收一枚',async({page,$,click,fill,text})=>{
  assert.deepEqual(await journal(page),[]);
  await click('new');await fill('city','南京');await fill('date',await daysAway(page,2));await click('saveTrip');
  assert.equal(await $('[data-a=postArrive]').count(),0);
  await click('rename');await fill('date',await daysAway(page,0));await click('saveTrip');
  assert.deepEqual(await journal(page),[]);
  await page.evaluate(()=>document.querySelector('[data-a=postArrive]').click());
  assert.deepEqual(await journal(page),[]);
  await click('postArrive');await text('.postCity h1',/^南京$/);
  let entries=await journal(page);
  assert.equal(entries.length,1);
  assert.equal(entries[0].trip,await page.evaluate(()=>db.active));
  await click('postWrite');await fill('postText','第一次看见城门。');await click('postMood','感动');await click('postCommit');
  entries=await journal(page);assert.equal(entries.length,1);assert.equal(entries[0].mood,'感动');
  await text('.postEntry',/第一次看见/);
  await click('back');await text('.coverTitle',/南京/);
  await click('back');await click('postArrive');assert.equal((await journal(page)).length,1);
  await page.reload();await click('tab','mine');await click('postView');await text('.postEntry',/第一次看见/);
  assert.deepEqual(await page.evaluate(()=>[mockAndroid.prompts,mockAndroid.calls,!!mockAndroid.locating]),[[],undefined,false]);
  await fitsScreen(page);
},{width:320,height:608});

regression('邮册 · 小屏补记、日期、未保存退出保护、同城合并、照片以外的信息不会执行或发给 AI',async({page,$,click,fill,text})=>{
  await click('tab','mine');await click('postNew');await fitsScreen(page);
  await click('postCommit');await text('#toast',/城市/);
  await fill('postCity','南京市');
  await fill('postDate',await daysAway(page,1));await click('postCommit');await text('#toast',/不能晚于今天/);
  assert.equal((await journal(page)).length,0);
  await fill('postDate','2024-02-29');await fill('postText','<b>古城</b> 私人一瞬');await click('postMood','惊喜');
  await page.evaluate(()=>appBack());await text('#postExit',/放弃/);await click('postKeep');
  assert.ok(await $('#postSubmit').isVisible());assert.equal(await $('#postText').inputValue(),'<b>古城</b> 私人一瞬');
  await click('postCommit');await text('.postCity h1',/^南京$/);
  assert.equal(await $('.postEntry p b').count(),0);await text('.postEntry p',/<b>古城/);
  await click('postWrite');assert.equal(await $('#postDate').inputValue(),'2024-02-29');
  await fill('postText','不要保存');await click('close');await click('postDiscard');
  assert.equal((await journal(page)).length,1);await click('back');
  await click('postNew');await fill('postCity','南京');await fill('postText','又回来了');await click('postCommit');
  await text('.postCity',/2 条记忆/);assert.equal(await $('.postEntry').count(),2);
  await click('back');await text('.postShelf',/1 座城市/);await text('.postRecall',/私人一瞬/);
  await click('postRecall');await text('.postCity',/古城/);await fitsScreen(page);
  await click('back');await click('postAlbum');await click('postView');await click('back');await text('.postAlbum h1',/1 座城市/);
  await click('back');await click('ai');await fill('question','如何安排行程？');await click('ask');
  const prompts=await page.evaluate(()=>mockAndroid.prompts);
  assert.equal(prompts.length,1);assert.doesNotMatch(prompts[0],/古城|私人一瞬|又回来了/);
},{configured:true,width:320,height:590});

regression('邮册 · 选择照片、移除、换票面、导出 PNG、备份和安全删除',async({page,$,click,fill,text})=>{
  await pictureBridge(page);
  const a='a'.repeat(32),b='b'.repeat(32);
  await click('tab','mine');await click('postNew');await fill('postCity','苏州');await click('postPick');
  assert.equal(await page.evaluate(()=>mockAndroid.photoPick.count),9);
  await page.evaluate(()=>nativeResult('postPhotos',mockAndroid.photoPick.job+'|reading'));
  assert.equal(await $('[data-a=postCommit]').isDisabled(),true);
  await page.evaluate(([a,b])=>photosReady([a,b,'../bad',a]),[a,b]);
  assert.equal(await $('#postPictures img').count(),2);await fitsScreen(page);
  await click('postCommit');await text('.postRule',/2 张照片/);
  await page.waitForSelector('.postHero canvas[data-ready="1"]');
  const first=await page.evaluate(()=>document.querySelector('.postHero canvas').toDataURL().slice(-2048));
  await click('postSee');await click('postNext');await click('postCover');
  await page.waitForSelector('.postHero canvas[data-ready="1"]');
  assert.equal((await journal(page))[0].cover,b);
  assert.notEqual(await page.evaluate(()=>document.querySelector('.postHero canvas').toDataURL().slice(-2048)),first);
  await click('postDownload');
  const bytes=Buffer.from(await page.evaluate(()=>mockAndroid.png),'base64');
  assert.equal(bytes.subarray(1,4).toString(),'PNG');
  assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[1200,1392]);
  await click('postSee');await click('postNext');await click('postUncover');
  assert.ok((await journal(page))[0].illustrated);
  await click('postEdit');await click('postDrop',1);await click('postCommit');
  assert.deepEqual((await journal(page))[0].photos,[a]);
  await click('back');await click('settings');await click('export');await text('#sheet',/1 张照片/);await click('exportYes');
  const raw=await page.evaluate(()=>mockAndroid.exported);
  assert.doesNotMatch(raw,/a{32}|b{32}|mediaTag|illustrated/);
  await click('export');await click('portableYes');assert.ok(await page.evaluate(()=>mockAndroid.portable));
  await click('back');await click('postView');await click('postEdit');await click('postDelete');await text('#postExit',/最后一条/);
  await click('postErase');await text('.postInvite',/第一枚/);assert.deepEqual(await journal(page),[]);
  assert.equal(await page.evaluate(()=>mockAndroid.shared||mockAndroid.prompts.length),0);
},{width:360,height:752});

regression('邮册 · 取消选图回调不串页；旧 JSON 只能补文字，ZIP 预览确认前不会写入',async({page,click,fill,text})=>{
  await pictureBridge(page);
  await click('tab','mine');await click('postNew');await fill('postCity','杭州');await click('postPick');
  const job=await page.evaluate(()=>mockAndroid.photoPick.job);
  await click('close');await click('postDiscard');await click('postNew');
  await page.evaluate(()=>photosReady(['a'.repeat(32)]));
  assert.ok(await page.evaluate(job=>mockAndroid.released.includes(job),job));
  assert.equal(await page.locator('#postPictures img').count(),0);
  await click('close');await click('settings');
  const raw=await page.evaluate(()=>{
    const file=J.initial();file.passport=[{id:'restore',city:'杭州',date:'2020-01-01',mood:'',text:'断桥',trip:'',photos:['a'.repeat(32)]}];
    return JSON.stringify(file);
  });
  await page.evaluate(raw=>nativeResult('import',raw),raw);await text('#sheet',/0 张照片/);await click('mergeBackup');
  assert.deepEqual((await journal(page))[0].photos,[]);
  const restore=()=>page.evaluate(raw=>nativeResult('postArchive','e'.repeat(32)+'|'+raw),raw);
  await restore();await text('#sheet',/1 张照片/);assert.deepEqual((await journal(page))[0].photos,[]);
  await click('close');assert.ok(await page.evaluate(()=>mockAndroid.released.includes('e'.repeat(32))));
  await restore();await click('mergeBackup');
  assert.deepEqual((await journal(page))[0].photos,['a'.repeat(32)]);
  await restore();await click('mergeBackup');assert.equal((await journal(page)).length,1);
  assert.equal(await page.evaluate(()=>mockAndroid.rejectedWrites),0);
});

regression('邮册 · 过往行程先确认日期；变更行程或进入回收站不丢失记忆，查询按城市和正文筛选',async({page,$,click,fill,text})=>{
  await click('new');await fill('city','西安');await fill('date','2024-03-20');await click('saveTrip');
  await click('postArrive');assert.equal(await $('#postDate').inputValue(),'2024-03-20');
  assert.equal((await journal(page)).length,0);await click('postCommit');
  await click('back');await click('back');
  await page.evaluate(()=>act(()=>{
    db.trips[0].trash=true;db.active='';db.day=0;
    for(const [n,city] of ['南京','成都','上海','武汉','长沙'].entries()){
      db.passport.push({id:J.uid(),date:'2023-05-01',city,text:n?'':'玄武湖',mood:'',photos:[],trip:''});
    }
  }));
  await click('tab','mine');await click('postAlbum');await text('.postAlbum',/6 座城市/);
  await fill('postFilter','玄武湖');assert.equal(await $('.postTile').count(),1);await text('.postTile',/南京/);
  await fill('postFilter','西安市');await click('postView');await text('.postCity h1',/^西安$/);
  assert.equal(await $('.postRelated').count(),0);
  await click('postWrite');await fill('postText','原地保留');await page.evaluate(()=>{Host.store=()=>false;});
  await click('postCommit');await text('#toast',/无法写入/);
  assert.equal(await $('#postText').inputValue(),'原地保留');assert.equal((await journal(page))[0].text,'');
  await fitsScreen(page);
});

regression('精简操作 · 一步添加并可调整排序，默认隐藏排序键与次要工具，重开直接定位今天',async({page,$,click,fill,text})=>{
  await click('new');await fill('city','南京');await fill('date',await daysAway(page,-1));await fill('count','3');await click('saveTrip');
  await click('back');await click('switch');assert.equal(await page.evaluate(()=>db.day),1);
  await fill('quickStop','紫金山');await $('#quickStop').press('Enter');
  await fill('quickStop','玄武湖');await click('quickAdd');
  await text('.dayStops',/玄武湖/);assert.equal(await $('.dayStops [data-a=up]').count(),0);
  await fill('quickStop','玄武湖');await click('quickAdd');await text('#toast',/已经有/);
  assert.equal(await $('.dayStops .candidate').count(),2);
  await click('reorder');await click('up',1);assert.match(await $('.dayStops .candidate').first().innerText(),/玄武湖/);
  await click('reorder');assert.equal(await $('.dayStops [data-a=down]').count(),0);
  await fill('quickStop','紫金山、夫子庙 → 老门东、老门东');await click('quickAdd');
  assert.equal(await $('.dayStops .candidate').count(),4);
  assert.deepEqual(await page.evaluate(()=>draft().stops.map(s=>s.name)),['玄武湖','紫金山','夫子庙','老门东']);
  await fill('quickStop','一、二、三、四、五、六、七、八、九');await click('quickAdd');
  await text('#toast',/最多加 8/);assert.equal(await $('.dayStops .candidate').count(),4);
  assert.equal(await $('[data-a=wkCalendar]').count(),0);await click('tripTools');await text('#sheet',/添加到日历/);
  await click('close');await fitsScreen(page);
  assert.equal(await page.evaluate(()=>mockAndroid.calls),undefined);
},{width:320,height:600});

regression('邮册 · 步行结束不自动留下足迹，点击到访才记城市，不保留目的地、地址和经纬度',async({page,$,click,text})=>{
  await page.evaluate(()=>{mockAndroid.enabled=true;});
  await click('tab','explore');
  await page.evaluate(()=>inspect({source:'amap',name:'私密目的地',id:'test',city:'杭州市',lng:120.1708,lat:30.2608}));
  await click('wayTo');await click('wayStart');
  const send=pos=>page.evaluate(p=>nativeResult('wayLocation',JSON.stringify({
    id:mockAndroid.locating.id,precise:true,lng:p[0],lat:p[1],accuracy:10,area:{address:'私密路名',source:'高德 MCP'}
  })),pos);
  await send([120.1701,30.2601]);
  await page.evaluate(()=>nativeResult('response',JSON.stringify({id:mockAndroid.rpc.id,data:{
    path:[[120.1701,30.2601],[120.1701,30.2608],[120.1708,30.2608]],
    turns:[{end:1,instruction:'直行'},{end:2,instruction:'转弯'}],distance:145,duration:120}})));
  await text('.liveTurn',/直行/);assert.equal(await $('[data-a=postHere]').count(),0);
  await send([120.1708,30.2608]);await text('[data-a=postHere]',/杭州/);
  assert.deepEqual(await journal(page),[]);await click('postHere');
  await text('.postCity h1',/^杭州$/);
  assert.equal((await journal(page)).length,1);
  assert.doesNotMatch(await page.evaluate(()=>Host.load()),/私密|120\.17|30\.26/);
  await click('back');await text('.explorer',/杭州|地图|搜索|收藏|城市|地点/);
});


// The bridge below exists only in the test browser. It never grants real permissions.
async function visitBridge(page){
  await page.evaluate(()=>{
    const s=mockAndroid.visits={pending:[],on:false,log:[]};
    Host.trailState=()=>JSON.stringify(s);
    Host.trailStart=(hours,exclude)=>s.log.push(['start',hours,exclude]);
    Host.trailStop=()=>{s.on=false;s.log.push(['stop']);};
    Host.trailAck=ids=>{
      const ack=JSON.parse(ids);s.log.push(['ack',...ack]);s.pending=s.pending.filter(v=>!ack.includes(v.id));return true;
    };
    window.sampleVisit=(city,n)=>s.pending.push({city,date:J.dateAt(),id:'auto_'+String(n).padStart(32,'0')});
    window.signalVisit=()=>nativeResult('trailChanged','');
  });
}
regression('足迹 · 未选时长和授权不启动，拒绝可回退，写入成功才确认领取；不重复、不发送定位',async({page,$,click,text,fill})=>{
  await visitBridge(page);
  await click('tab','mine');await click('trailOpen');
  await text('.trailIntro',/从第一座城市开始/);await fitsScreen(page);
  assert.equal(await $('.trailMark').count(),0);
  await click('trailControl');await text('#trailSetup',/不上传定位/);
  await page.evaluate(()=>document.querySelector('[data-a=trailStart]').click());
  await fill('trailExclude','没有这样的城市');await click('trailStart');await text('#trailIssue',/没有匹配/);
  assert.deepEqual(await page.evaluate(()=>mockAndroid.visits.log),[]);
  await fill('trailExclude','江苏省南京市');await $('#trailDuration').selectOption('24');await click('trailStart');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.visits.log),[['start',24,'南京']]);
  await page.evaluate(()=>nativeResult('trailError','未获得精确位置'));
  await text('#trailIssue',/未获得/);await click('close');assert.deepEqual(await journal(page),[]);
  await click('trailControl');await click('trailStart');
  await page.evaluate(()=>{mockAndroid.visits.on=true;signalVisit();});
  await text('#trailStatus',/已开启/);
  assert.equal(await $('#overlay').isVisible(),false);
  await page.evaluate(()=>{
    sampleVisit('上海',1);const save=Host.store;
    Host.store=()=>false;signalVisit();Host.store=save;
  });
  assert.deepEqual(await journal(page),[]);assert.equal(await page.evaluate(()=>mockAndroid.visits.pending.length),1);
  await page.evaluate(()=>{signalVisit();sampleVisit('上海市',2);signalVisit();});
  const entries=await journal(page);
  assert.equal(entries.length,1);
  assert.equal(entries[0].automatic,true);
  assert.deepEqual(Object.keys(entries[0]).sort(),['automatic','city','date','id','mood','photos','text','trip']);
  assert.deepEqual(await page.evaluate(()=>mockAndroid.visits.pending),[]);
  assert.deepEqual(await page.evaluate(()=>mockAndroid.prompts),[]);
  await text('.trailIntro',/点亮了 1 座城市/);
  await $('.trailMark').tap();await text('.postEntry',/自动到访/);
  await click('postWrite');await fill('postText','小路的尽头有一排梧桐。');await click('postCommit');
  await text('.postEntry',/梧桐/);await click('back');await click('trailControl');await click('trailStop');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.visits.log.at(-1)),['stop']);
  await page.reload();await click('tab','mine');await click('trailOpen');
  assert.equal(await $('.trailItem').count(),1);await text('.trailItem',/梧桐|上海/);
},{width:320,height:680});
regression('足迹 · 通知只查看正在运行的记录，不能启动定位或覆盖正在撰写的记忆',async({page,$,click,fill,text})=>{
  await visitBridge(page);
  const hint=()=>page.evaluate(()=>nativeResult('trailNotice',''));
  await hint();assert.equal(await $('#overlay').isVisible(),false);
  await page.evaluate(()=>{mockAndroid.visits.on=true;signalVisit();});
  await hint();await text('#trailSetup',/正在记录/);await click('close');
  await click('tab','mine');await click('postNew');await fill('postText','与朋友一起去看海');
  await hint();assert.equal(await $('#postText').inputValue(),'与朋友一起去看海');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.visits.log),[]);
});
regression('足迹 · 城市别名匹配行程，补写自动记忆后仍关联原行程',async({page,click,fill,text})=>{
  await visitBridge(page);
  await click('new');await fill('city','Shanghai');await fill('date',await daysAway(page,0));await click('saveTrip');
  await page.evaluate(()=>{mockAndroid.visits.on=true;sampleVisit('上海',1);signalVisit();});
  await text('.postCheckin',/翻看城市记忆/);
  await click('postArrive');await click('postWrite');await fill('postText','沿江吹风。');await click('postCommit');
  const [entry]=await journal(page);assert.equal(entry.city,'上海');
  assert.equal(entry.automatic,true);assert.equal(entry.trip,await page.evaluate(()=>db.active));
});
regression('足迹 · 在设置里启动后立即更新，输入时异步到访不丢草稿，收起面板后自动点亮',async({page,$,click,text,fill})=>{
  await visitBridge(page);
  await click('tab','mine');await click('settings');await click('trailControl');await click('trailStart');
  await page.evaluate(()=>{mockAndroid.visits.on=true;signalVisit();});
  await text('[data-a=trailControl]',/已开启/);
  await click('back');await click('trailOpen');await click('trailControl');
  await page.evaluate(()=>{sampleVisit('南京',1);signalVisit();});
  await text('#trailSetup',/正在记录/);await click('close');
  await text('.trailIntro',/点亮了 1 座城市/);
  await click('postNew');await fill('postCity','杭州');await fill('postText','只写给自己的信');
  await page.evaluate(()=>{sampleVisit('苏州',2);signalVisit();});
  assert.equal(await $('#postText').inputValue(),'只写给自己的信');
  await click('postCommit');
  assert.deepEqual((await journal(page)).map(x=>x.city).sort(),['南京','杭州','苏州'].sort());
});
regression('足迹 · 真实手势缩放、聚合选择，地图 → 城市 → 地图 → 邮册 → 我的依次返回',async({page,$,click,text})=>{
  await visitBridge(page);
  await page.evaluate(()=>{['南京','苏州','杭州','上海','大理'].forEach(sampleVisit);signalVisit();});
  await click('tab','mine');await click('postAlbum');await click('trailOpen');
  await text('.trailIntro',/点亮了 5/);
  const cluster=$('.trailMark.packed').first();await cluster.tap();await text('#sheet',/座城市/);
  await click('trailFocus');
  await page.waitForFunction(()=>document.querySelectorAll('.trailMark').length>=3);
  await click('trailZoom','0');await cluster.tap();await click('trailVisit','南京');
  await text('.postCity h1',/南京/);
  await click('back');await text('.trailList',/去过的城市/);
  await click('back');await text('.postAlbum',/走过 5/);
  await click('back');await text('.profile',/旅行足迹/);
  await click('tab','explore');await click('trailOpen');await text('.trailIntro',/点亮了 5/);
  await click('back');await text('.explorer',/收藏地图/);
});
regression('足迹 · 未知城市不猜位置，手动标注只保存粗略中心，不调用定位，移除标注后回到未标状态',async({page,$,click,fill,text})=>{
  await click('tab','mine');await click('postNew');await fill('postCity','小镇甲乙丙');await click('postCommit');
  await click('back');await click('trailOpen');await text('.trailList',/没有匹配/);
  assert.equal(await $('.trailMark').count(),0);
  await click('trailPlace');await page.waitForFunction(()=>document.querySelector('[data-a=trailSave]').disabled);
  await fill('trailCity','苏州市姑苏区');await click('trailJump');
  await click('trailSave');await text('.trailIntro',/点亮了 1 座/);
  const first=(await journal(page))[0];assert.deepEqual(first.anchor,[1206,313]);
  await $('.trailMark').tap();await text('.postCity h1',/小镇甲乙丙/);
  await click('back');await click('trailPlace');
  const map=await $('#trailPane').boundingBox();
  await page.mouse.move(map.x+30,map.y+30);await page.mouse.down();
  await page.mouse.move(map.x+85,map.y+30,{steps:8});await page.mouse.up();
  await click('trailSave');assert.notDeepEqual((await journal(page))[0].anchor,first.anchor);
  await click('trailPlace');await click('trailUnpin');await text('.trailList',/没有匹配/);
  assert.equal('anchor' in (await journal(page))[0],false);
  await fitsScreen(page);
},{width:340,height:710});

async function bookBridge(page){
  await visitBridge(page);await pictureBridge(page);
  await page.evaluate(()=>{
    sampleVisit('南京',1);sampleVisit('苏州',2);signalVisit();
    const [a,b]=db.passport;
    a.text='第一句。'+'城边的长路和流水。'.repeat(166)+'日记末尾';
    a.mood='想念';a.photos=['a'.repeat(32)];b.text='本次没有选择的城市';J.write(db);
    const m=mockAndroid.book={};
    Host.beginMemo=(title,count)=>{
      Object.assign(m,{title,count,pages:[],texts:[],cancelled:0});
      nativeResult('memoProgress','choose');
      setTimeout(()=>nativeResult('memoProgress',m.abort?'cancel':'page|token|0'),10);
    };
    const draw=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(...args){
      if(this.canvas.width===1240&&m.texts)m.texts.push(args[0]);
      return draw.apply(this,args);
    };
    Host.memoPage=(token,n,bytes)=>{
      m.pages.push([token,n,bytes.slice(0,4),bytes.length]);
      if(!m.hold)setTimeout(()=>nativeResult('memoProgress',n+1===m.count?'done|token':'page|token|'+(n+1)),2);
    };
    Host.memoCancel=token=>{if(token==='token')m.cancelled++;};
  });
}
regression('纪念册 · 单城真实渲染、长日记分页、照片和意图隔离；关闭文字和图片时不绘制或读取',async({page,$,click,text,fill})=>{
  await bookBridge(page);await click('tab','mine');await click('trailOpen');
  await click('postView','苏州');await click('memoCity');
  assert.equal(await $('#memoScope').inputValue(),'苏州');
  await fill('memoBy','写给路上的我们');await fill('memoTitle','我的第一本小书');await click('memoSave');
  await text('#toast',/已保存 .* 页/);
  const m=await page.evaluate(()=>mockAndroid.book);
  assert.ok(m.count>=4);assert.equal(m.pages.length,m.count);
  assert.ok(m.pages.every(([t,n,start,len],i)=>t==='token'&&n===i&&start==='/9j/'&&len>5000));
  assert.match(m.texts.join(''),/日记末尾/);assert.match(m.texts.join(''),/写给路上的我们/);
  assert.doesNotMatch(m.texts.join(''),/没有选择|南京/);
  await click('memoCity');
  let pics=0;page.on('request',r=>{if(r.url().includes('/memory/'))pics++;});
  await $('#memoNotes').uncheck();await $('#memoPhotos').uncheck();await click('memoSave');
  await text('#toast',/已保存 2 页/);
  const n=await page.evaluate(()=>mockAndroid.book);
  assert.doesNotMatch(n.texts.join(''),/第一句|日记末尾|想念|没有选择|张照片/);
  assert.equal(pics,0);
  assert.deepEqual(await page.evaluate(()=>mockAndroid.prompts),[]);
});
regression('纪念册 · 不创建文件也能翻页预览，退回保留选择；取消系统选址可再次保存这一份',async({page,$,click,text,fill})=>{
  await bookBridge(page);await click('tab','mine');await click('trailOpen');await click('memoOpen');
  await fill('memoTitle','三秋');await fill('memoBy','写给未来');await $('#memoScope').selectOption('苏州');
  await $('#memoNotes').uncheck();await $('#memoPhotos').uncheck();
  const proofIcon=await $('[data-a=memoProof] > svg.ico').elementHandle();
  await click('memoProof');await text('#memoNumber',/封面.*共 2 页/);
  assert.equal(await $('#memoPaper canvas').getAttribute('aria-label'),'三秋 · 封面');
  assert.equal(await $('[data-a=memoTurn]').first().isDisabled(),true);
  await fitsScreen(page);await click('memoTurn','1');await text('#memoNumber',/第 2 页/);
  assert.match(await $('#memoPaper canvas').getAttribute('aria-label'),/苏州/);
  const pos=await $('#memoPaper').boundingBox(),x=pos.x+30,y=pos.y+40;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+118,y+12,{steps:8});await page.mouse.up();
  await text('#memoNumber',/封面/);
  assert.equal(await page.evaluate(()=>mockAndroid.book.title),undefined);
  await click('memoRevise');assert.equal(await $('#memoBy').inputValue(),'写给未来');
  assert.equal(await proofIcon.evaluate(el=>el.isConnected),true);
  await text('[data-a=memoProof]',/预览/);
  assert.equal(await $('#memoTitle').inputValue(),'三秋');assert.equal(await $('#memoScope').inputValue(),'苏州');
  assert.equal(await $('#memoNotes').isChecked(),false);assert.equal(await $('#memoPhotos').isChecked(),false);
  await click('memoProof');await text('#memoNumber',/封面/);await click('close');
  await text('#memoForm',/足迹地图/);
  await click('memoProof');await text('#memoNumber',/封面/);
  await page.evaluate(()=>mockAndroid.book.abort=true);await click('memoSave');
  await page.waitForFunction(()=>!document.querySelector('[data-a=memoSave]').disabled);
  await text('#memoNumber',/封面/);await page.evaluate(()=>mockAndroid.book.abort=false);
  await click('memoSave');await text('#toast',/已保存 2 页/);
  assert.equal(await page.evaluate(()=>mockAndroid.book.pages.length),2);
},{width:340,height:702});
regression('纪念册 · 取消系统选址或中断生成时不会继续送页，全部城市支持分册',async({page,$,click,text})=>{
  await bookBridge(page);await click('tab','mine');await click('trailOpen');await click('memoOpen');
  await page.evaluate(()=>mockAndroid.book.abort=true);await click('memoSave');
  await text('#memoForm',/足迹地图/);
  await page.waitForFunction(()=>!document.querySelector('[data-a=memoSave]').disabled);
  await page.evaluate(()=>{mockAndroid.book.abort=false;mockAndroid.book.hold=true;});
  await click('memoSave');await text('#memoRunning',/正在生成/);
  await click('close');assert.equal(await page.evaluate(()=>mockAndroid.book.cancelled),1);
  await page.evaluate(()=>{
    const today=J.dateAt();
    db.passport=Array.from({length:121},(_,i)=>({id:'entry'+i,city:'记忆'+i,date:today,mood:'',text:'',photos:[]}));
    J.write(db);render();
  });
  await click('memoOpen');await click('memoSave');await text('#memoChoose',/121 页/);
  await page.evaluate(()=>mockAndroid.book.abort=true);await click('memoVolumeSave');
  await page.waitForFunction(()=>!document.querySelector('[data-a=memoVolumeSave]').disabled);
  await page.evaluate(()=>mockAndroid.book.abort=false);
  await $('#memoVolume').selectOption('120');
  await click('memoProof');await text('#title',/第 2 册/);await text('#memoNumber',/共 2 页/);
  await click('memoRevise');assert.equal(await $('#memoVolume').inputValue(),'120');
  await page.evaluate(()=>mockAndroid.book.hold=false);await click('memoVolumeSave');
  await text('#toast',/已保存 2 页/);
  assert.match(await page.evaluate(()=>mockAndroid.book.title),/第 2 册/);
});

async function albumBridge(page) {
  await pictureBridge(page);
  await page.evaluate(()=>{
    const m=mockAndroid;
    m.scope={access:'none',gps:false};m.scans=[];m.drops=[];
    Host.rollAccess=()=>JSON.stringify(m.scope);
    Host.scanRoll=(...args)=>m.scans.push(args);
    Host.releaseRoll=id=>m.drops.push(id);
    Host.clearRoll=()=>{m.cleared=true;nativeResult('rollCleared','已清除扫描索引');};
    Host.trailSettings=()=>m.openGrant=true;
    Host.sharePostcard=jpg=>m.letter=jpg;
    Host.saveLetter=png=>m.card=png;
    window.albumReport=(p,pos=-1)=>nativeResult('roll',JSON.stringify({job:m.scans.at(pos)[0],...p}));
    window.albumDone=(pos=-1)=>albumReport({phase:'done',model:'ready',elapsed:356,
      counts:{seen:9,total:9,cache:2,inferred:4,tagged:4,duplicate:2,gps:1,hub:1,fast:1},
      groups:[
        {city:'南京',date:'2024-04-07',stay:true,shots:[['a'.repeat(32),2,90,1],['b'.repeat(32),1,60,2]]},
        {city:'苏州',date:'2024-04-08',stay:false,shots:[['c'.repeat(32),3,70,3],['d'.repeat(32),5,68,4]]}
      ]},pos);
  });
}

regression('相册回溯 · 授权后自动收录、按组核对、模型主题检索、足迹导航、明信片预览后分享',async({page,$,click,fill,text})=>{
  await albumBridge(page);
  await click('tab','mine');await click('rollOpen');await fitsScreen(page);
  await text('[data-a=rollStart]',/授权并整理/);
  assert.equal(await page.evaluate(()=>mockAndroid.scans.length),0);
  await click('rollStart');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.scans[0].slice(3)),['',true,false]);
  await page.evaluate(()=>albumReport({phase:'scanning',counts:{seen:3,total:9},kept:2}));
  await text('#rollCount',/3 \/ 9.*2 张/);
  await page.evaluate(()=>albumDone());await text('.rollWins',/新点亮 1 座/);
  assert.equal((await journal(page)).length,1);
  assert.equal(await $('[data-a=rollCommit]').isDisabled(),true);
  assert.equal(await page.evaluate(()=>mockAndroid.drops.length),0);
  await click('rollPick');
  await $('#sheet [data-pick="0"]').tap();await click('rollChoose');await fitsScreen(page);
  await text('[data-a=rollCommit]',/1 组 · 1 张/);
  await click('rollPick');
  assert.equal(await $('#sheet [data-pick]').count(),2);
  assert.equal(await $('#sheet [data-pick="0"]').isChecked(),false);
  await $('#sheet [data-pick="0"]').tap();await click('close');
  await click('rollPick');assert.equal(await $('#sheet [data-pick="0"]').isChecked(),false);
  await click('rollPickAll');await click('rollChoose');await text('[data-a=rollCommit]',/1 组 · 2 张/);
  await click('rollPick');await $('#sheet [data-pick="0"]').tap();await click('rollChoose');
  await click('rollCommit');await text('.rollWins',/收下了 3 张照片/);
  assert.equal(await page.evaluate(()=>mockAndroid.drops[0]===mockAndroid.scans[0][0]),true);
  assert.deepEqual((await journal(page)).find(e=>e.city==='苏州').photos,['d'.repeat(32)]);
  await $('#rollDetails summary').tap();await text('#rollDetails',/识别出画面主题/);
  await click('rollMap');await text('.trailIntro',/点亮了 2/);
  await click('postView','南京');await text('.postClues',/水岸.*山野/);
  await click('letterOpen');await $('#letterPreview[data-ready]').waitFor();await fitsScreen(page);
  assert.equal(await $('#letterDates').isChecked(),false);
  assert.equal(await page.evaluate(()=>!!mockAndroid.letter),false);
  await fill('letterText','六月的风');await click('letterFormat');
  await $('#letterPreview[data-ready]').waitFor();
  await click('letterNext');await $('#letterPreview[data-ready]').waitFor();
  await click('letterSave');await click('letterShare');
  const media=await page.evaluate(()=>[mockAndroid.card.slice(0,8),mockAndroid.letter.slice(0,4),mockAndroid.prompts,!!mockAndroid.locating]);
  assert.deepEqual(media,['iVBORw0K','/9j/',[],false]);
  await click('close');await click('postSee');await click('postTopic');await click('postLabel',4);
  await text('.postFull',/街巷/);await click('close');
  await click('postWrite');assert.equal(await $('.postPictures img').count(),2);
  await fill('postText','雨里走过书店');await click('postDrop',1);await click('postPick');
  await page.evaluate(()=>photosReady(['e'.repeat(32)]));await click('postCommit');
  const nj=(await journal(page)).find(e=>e.city==='南京');
  assert.deepEqual(nj.frames,[[4,90,1],null]);assert.equal(nj.text,'雨里走过书店');
  await click('back');await click('back');await click('postAlbum');await click('postTheme','街巷');
  await text('.postMatches',/1 张照片.*1 座城市/);await fill('postFilter','2024年4月 夜里 美食');
  await text('.postMatch',/苏州/);await fitsScreen(page);await click('postRecall');await text('.postCity h1',/苏州/);
  await click('back');await text('#postResults',/苏州/);
  await page.reload();assert.equal((await journal(page)).length,2);
},{width:320,height:640});

regression('相册回溯 · 车站外围独立列出，同城同日不自动混入，按组存入后仍能完整撤回',async({page,$,click,text})=>{
  await albumBridge(page);await click('tab','mine');await click('rollOpen');await click('rollStart');
  await page.evaluate(()=>albumReport({phase:'done',elapsed:400,model:'idle',counts:{seen:3,total:3},groups:[
    {city:'南京',date:'2024-04-27',stay:false,stationEdge:true,shots:[['c'.repeat(32),0,80,2]]},
    {city:'南京',date:'2024-04-27',stay:true,stationEdge:false,shots:[['a'.repeat(32),3,60,1],['b'.repeat(32),2,55,1]]}
  ]}));
  await text('.rollWins',/收下了 2 张/);await text('.rollRow',/车站附近，可能是中转/);
  assert.equal(await $('[data-roll="0"]').isChecked(),false);
  assert.equal(await $('[data-a=rollCommit]').isDisabled(),true);
  await fitsScreen(page);
  await $('#rollDetails summary').tap();await text('#rollDetails',/车站附近，需本人核对/);
  await $('[data-roll="0"]').tap();await click('rollCommit');
  const saved=await journal(page);
  assert.equal(saved.length,1);assert.equal(saved[0].photos.length,3);assert.equal(saved[0].stationEdge,undefined);
  await text('.rollWins',/新点亮 1 座/);
  await click('rollUndo');await click('rollRevert');assert.deepEqual(await journal(page),[]);
},{width:320,height:620});

regression('相册回溯 · 拒绝、有限授权、排除城市、日期、复查、撤回与清缓存',async({page,$,click,fill,text})=>{
  await albumBridge(page);await click('tab','mine');await click('trailOpen');await click('rollOpen');
  await click('rollStart');
  await page.evaluate(()=>albumReport({phase:'error',message:'没有获得权限'}));
  await text('.rollPage',/没有获得权限/);await click('rollSettings');await click('rollAgain');
  await $('#rollSmart').tap();await $('#rollReview').tap();await $('.rollDetail').first().locator('summary').tap();
  await fill('rollFrom','2024-04-01');await fill('rollTo','2024-04-11');await fill('rollOmit','上海市');
  await page.evaluate(()=>{mockAndroid.scope={access:'selected',gps:true};nativeResult('rollAccess','');});
  await text('#rollAccess',/只访问你选择的照片/);await click('rollSelect');
  assert.deepEqual(await page.evaluate(()=>mockAndroid.scans.at(-1).slice(1)),['2024-04-01','2024-04-11','上海',false,true]);
  await page.evaluate(()=>albumDone());assert.equal((await journal(page)).length,0);
  assert.equal(await $('[data-roll="0"]').isChecked(),true);
  assert.equal(await $('[data-roll="1"]').isChecked(),false);
  await click('rollAll');await click('rollCommit');assert.equal((await journal(page)).length,2);
  await click('rollUndo');await click('rollRevert');assert.deepEqual(await journal(page),[]);
  assert.equal(await $('#rollOmit').inputValue(),'上海市');
  await $('.rollDetail').last().locator('summary').tap();await click('rollReset');await click('rollClear');
  assert.equal(await page.evaluate(()=>mockAndroid.cleared&&mockAndroid.openGrant),true);
  await click('back');await text('.trailIntro',/足迹|点亮|去过|收集/);await fitsScreen(page);
});

regression('相册回溯 · 取消、迟到结果、写入失败不改足迹，继续整理时只提交一次',async({page,$,click,text})=>{
  await albumBridge(page);await click('tab','mine');await click('rollOpen');
  await page.evaluate(()=>document.querySelector('[data-a=rollStart]').click());
  assert.equal(await page.evaluate(()=>mockAndroid.scans.length),0);
  await click('rollStart');await click('back');await page.evaluate(()=>albumDone());
  assert.deepEqual(await journal(page),[]);
  await click('rollCancel');await click('rollStart');await page.evaluate(()=>albumDone(0));
  await text('.rollWaiting',/正在/);assert.deepEqual(await journal(page),[]);
  await page.evaluate(()=>{window.realStore=Host.store;Host.store=()=>false;albumDone();});
  assert.deepEqual(await journal(page),[]);await text('#toast',/尚未加入/);
  await page.evaluate(()=>Host.store=window.realStore);await click('rollCommit');
  assert.equal((await journal(page)).length,1);await click('rollUndo');await click('rollRevert');
  await click('rollStart');await click('rollStop');await page.evaluate(()=>albumDone());
  await click('close');await text('.rollWins',/2 张/);
  await page.evaluate(()=>albumDone());assert.equal((await journal(page)).length,1);
  await click('back');assert.equal(await page.evaluate(()=>mockAndroid.drops.length),3);
  await click('rollOpen');await click('rollStart');
  await page.evaluate(()=>albumReport({phase:'done',model:'idle',counts:{seen:3,total:3,cache:3,duplicate:3},elapsed:125,groups:[]}));
  await text('.rollPage',/这些照片都已收下/);await fitsScreen(page);
  assert.equal(await page.evaluate(()=>mockAndroid.drops.length),4);
});

regression('相册回溯 · 多张照片自选拼图，不自动传图，用户确认预览后再发',async({page,$,click,text})=>{
  await albumBridge(page);await click('tab','mine');await click('rollOpen');await click('rollStart');
  await page.evaluate(()=>albumReport({phase:'done',model:'off',counts:{total:10,seen:10},elapsed:205,groups:[
    {city:'南京',date:'2024-04-07',stay:true,shots:Array.from({length:10},(_,i)=>[i.toString(16).padStart(32,'a'),0,60,2])}
  ]}));
  await click('rollVisit','南京');await click('letterOpen');await $('#letterPreview[data-ready]').waitFor();
  await click('letterPick');await fitsScreen(page);
  const selected=()=>$('.letterGrid button[aria-pressed=true]').count();
  assert.equal(await selected(),3);await click('letterToggle',7);
  await text('#toast',/最多 3 张/);
  await click('letterToggle',0);await click('letterToggle',7);await click('letterShare');
  assert.equal(await page.evaluate(()=>!!mockAndroid.letter),false);
  await click('letterApply');await $('#letterPreview[data-ready]').waitFor();
  await click('letterPick');assert.equal(await $('.letterGrid [data-i="7"] b').innerText(),'3');
  await click('letterAuto');await $('#letterPreview[data-ready]').waitFor();
  await click('letterShare');assert.equal(await page.evaluate(()=>!!mockAndroid.letter),true);
  await click('close');assert.equal((await journal(page)).length,2);
});

regression('相册回溯 · 从长期记忆直达过去某天，只渲染一页，按时段跨城制卡不印手记或搜索词',async({page,$,click,fill,text})=>{
  await albumBridge(page);
  await page.evaluate(()=>{
    db.passport=Array.from({length:121},(_,i)=>({id:'oldnote'+i,city:'南京',date:J.dateAt('2024-04-07',120-i),
      mood:'',text:i===120?'天桥上的散步':'',photos:[i.toString(16).padStart(32,'0')],frames:[[i===120?4:2,83,4]]}));
    db.passport.push({id:'oldother',city:'苏州',date:'2024-04-01',mood:'',text:'天桥上的旧时光',
      photos:['c'.repeat(32)],frames:[[4,79,4]]});
    J.write(db);render();
  });
  await click('tab','mine');await click('postAlbum');await fill('postFilter','2024年4月 晚上 街巷 天桥');
  await text('.postHighlights',/2 张照片.*2 座城市/);await fitsScreen(page);
  await click('postStory');await $('#letterPreview[data-ready]').waitFor();
  assert.equal(await $('#letterPreview').getAttribute('aria-label'),'街巷明信片预览');
  assert.doesNotMatch(await $('#sheet').innerText(),/天桥|散步|旧时光|苏州|南京/);
  assert.equal(await $('#letterDates').isChecked(),false);
  assert.equal(await page.evaluate(()=>!!mockAndroid.letter),false);
  await click('close');await click('postRecall','oldnote120');
  await text('.postCity',/天桥上的散步/);await fitsScreen(page);
  assert.equal(await $('#postJump').inputValue(),'10');
  assert.equal(await $('.postEntry').count(),1);
  await click('postNewer');assert.equal(await $('.postEntry').count(),12);
  await $('#postJump').selectOption('0');await $('#memory_oldnote0').waitFor();
  await click('postEarlier');await $('#memory_oldnote12').waitFor();
  assert.equal(await $('.postEntry').count(),12);await fitsScreen(page);
  await click('back');await text('.postHighlights',/2 张照片.*2 座城市/);
  assert.deepEqual(await page.evaluate(()=>mockAndroid.prompts),[]);
});
