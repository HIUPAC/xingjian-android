'use strict';
// node --test tests/planner.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const P = require('../app/src/main/assets/planner.js');
const confirmed = text => P.extract(text, '苏州')
  .filter(hit => hit.ids.length === 1 && hit.intent === 'include')
  .map(hit => ({id: hit.ids[0]}));
const ids = list => list.map(p => p.id);
// 模板 A–D 的时间与预约仅在本测试中显式填写，客户端词表不预置实际车程或预约。
const hours = {start:'09:00', end:'17:00'};
const hotel = {origin:'酒店', destination:'酒店'};
const manualStops = {
  garden: {stay:60, priority:4},
  museum: {stay:90, fixed:'10:30', priority:5},
  pingjiang: {stay:60},
  shantang: {stay:45, priority:2}
};
const fixture = {
  ...hours, ...hotel,
  stops: confirmed('上午逛拙政园，去苏州博物馆本馆。下午去平江路和山塘街，平江路。')
    .map(({id}) => ({id, ...manualStops[id]})),
  legs: {'origin>garden':15,'garden>museum':10,'museum>pingjiang':15,
    'pingjiang>shantang':25,'shantang>destination':20,'museum>destination':22,
    'pingjiang>destination':26,'museum>shantang':29}
};
const custom = (id, changes = {}) => ({
  id: 'u_' + id, name: id, open: '08:00', close: '17:00', stay: 30, priority: 3, fixed: null, ...changes
});
const route = (stops, options = {}) => P.plan({...hours, stops, ...options});
const roundTrip = (stops, legs = {}, options = {}) => route(stops, {...hotel, legs, ...options});

test('A · 原文去重，四站逐项与模板核对', () => {
  const result = P.plan(fixture);
  assert.equal(result.ok, true);
  assert.deepEqual(ids(fixture.stops), ['garden', 'museum', 'pingjiang', 'shantang']);
  assert.deepEqual(result.timeline.map(p => [p.id, p.arrive, p.start, p.leave, p.travel, p.wait]), [
    ['garden', '09:15', '09:15', '10:15', 15, 0],
    ['museum', '10:25', '10:30', '12:00', 10, 5],
    ['pingjiang', '12:15', '12:15', '13:15', 15, 0],
    ['shantang', '13:40', '13:40', '14:25', 25, 0]
  ]);
  assert.deepEqual([result.travelTotal, result.waitTotal, result.stayTotal, result.returnTravel, result.returnAt],
    [85, 5, 255, 20, '14:45']);
  assert.deepEqual(result.skipped, []);
  assert.ok(result.timeline.every(p => p.source === 'manual'));
  assert.equal(result.returnSource, 'manual');
});

test('B · 歧义保留两个分馆，唯一的自动选择是平江路', () => {
  const text = '苏博、平江路、平江路';
  assert.deepEqual(P.extract(text), [
    {raw: '苏博', ids: ['museum', 'west'], intent: 'include'},
    {raw: '平江路', ids: ['pingjiang'], intent: 'include'}
  ]);
  assert.deepEqual(ids(confirmed(text)), ['pingjiang']);
});

test('C · 提前返程保留预约与未排入原因，冲突时不产生新行程', () => {
  const early = P.plan({...fixture, end: '13:00'});
  assert.deepEqual(ids(early.timeline), ['garden', 'museum']);
  assert.equal(early.returnAt, '12:22');
  assert.deepEqual(ids(early.skipped), ['pingjiang', 'shantang']);
  assert.ok(early.skipped.every(p => p.reason.includes('延后')));
  const impossible = P.plan({...fixture, end: '12:00'});
  assert.equal(impossible.ok, false);
  assert.match(impossible.error, /预约冲突.*12:22/);
  assert.equal(impossible.timeline, undefined);
  assert.equal(P.plan(fixture).returnAt, '14:45');
});

test('D · 无效输入返回本地 400 及解释', () => {
  for (const stops of [[], [{id: 'garden'}, {id: 'garden'}], [{id: 'garden', stay: -1}], [{id: 'unknown'}],
    [{id: '__proto__'}], [{id: 'u_1'}], [null], [{id: 'museum', fixed: '25:00'}], [{id: 'museum', priority: 9}],
    [{id: 'museum', open: '12:00', close: '09:00'}], P.catalog.slice(0, 9)]) {
    const result = route(stops);
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
    assert.ok(result.error);
    assert.equal(result.timeline, undefined);
  }
  for (const options of [{start: '9:75'}, {start:'17:00'}, {end:'08:59'}, {keepOrder: 'false'}, {legs: []},
    {mode: 'mixed'}, {mode:'walk'}, {mode:'car'}, {mode:'fly'}, {legs: {'garden>museum': -1}}, {legs: {'origin>garden': 1.5}}]) {
    const result = P.plan({...fixture, ...options});
    assert.equal(result.status, 400);
    assert.ok(result.error);
    assert.equal(result.timeline, undefined);
  }
});

test('离线词典采用最长匹配，保留排除意图并按城市隔离', () => {
  assert.deepEqual(P.extract('苏博想去，金鸡湖这次不去'), [
    {raw: '苏博', ids: ['museum','west'], intent: 'include'},
    {raw: '金鸡湖', ids: ['jinji'], intent: 'exclude'}
  ]);
  assert.deepEqual(ids(confirmed('苏州博物馆（本馆），虎丘区的苏博(西馆)，苏州博物馆西馆')), ['museum', 'west']);
  assert.deepEqual(ids(confirmed('想去拙政园不去平江路，避雷金鸡湖、山塘街，但去留园。')), ['garden', 'liuyuan']);
  assert.deepEqual(ids(confirmed('平江路，平江老街这次不去')), []);
  assert.deepEqual(P.extract('拙政园', '上海'), []);
  assert.deepEqual(P.extract('七里山塘街', '苏州市')[0].ids, ['shantang']);
  for (const p of P.catalog) assert.deepEqual(P.extract(p.name, p.city)[0].ids, [p.id]);
});

test('苏州词表只有候选名称，不预设位置、开放时段、预约和交通', () => {
  for (const p of P.catalog) {
    assert.equal(p.source, 'reference');
    assert.ok(p.fixed == null && p.lat == null && p.lng == null);
    assert.deepEqual([p.open, p.close, p.address], ['00:00','23:59','']);
  }
  const stops = [{id:'garden'}, {id:'museum'}];
  for (const options of [{}, {defaultMinutes:20}, {legs:{'garden>museum':null}}, {routes:{'garden>museum':{minutes:10}}}]) {
    const missing = route(stops, options);
    assert.equal(missing.ok, false);
    assert.match(missing.error, /站间用时|交通时间/);
  }
  assert.equal(roundTrip(stops).ok, false);
  const museum = route([{id:'museum'}]);
  assert.equal(museum.timeline[0].start, '09:00');
  assert.equal(museum.returnAt, '10:00');
});

test('空起终点表示直接从首站开始、在末站结束，不给站间补时间', () => {
  const stops = [custom('a'), custom('b')];
  const legs = {'u_a>u_b':7};
  const direct = route(stops, {legs});
  assert.deepEqual(direct.timeline.map(p => [p.travel,p.source]), [[0,'endpoint'],[7,'manual']]);
  assert.deepEqual([direct.returnSource,direct.returnTravel,direct.returnAt], ['endpoint',0,'10:07']);
  const fromStation = route(stops, {origin:'车站', legs:{...legs, 'origin>u_a':13}});
  assert.equal(fromStation.returnAt, '10:20');
  assert.equal(fromStation.returnSource, 'endpoint');
  const toStation = route(stops, {destination:'车站', legs:{...legs, 'u_b>destination':18}});
  assert.equal(toStation.returnAt, '10:25');
  assert.equal(toStation.returnSource, 'manual');
});

test('指定起终点时缺失交通不可按 0 分钟处理，手动设置的 0 分钟有效', () => {
  const stops = [custom('a')];
  assert.match(roundTrip(stops).error, /酒店 → a/);
  const partial = roundTrip(stops, {'origin>u_a':15});
  assert.match(partial.error, /a → 酒店/);
  const blocked = roundTrip(stops, {'origin>u_a':15, 'u_a>destination': null});
  assert.equal(blocked.ok, false);
  const exact = roundTrip(stops, {'origin>u_a': 0, 'u_a>destination': 0});
  assert.equal(exact.returnAt, '09:30');
  assert.equal(exact.returnSource, 'manual');
  assert.equal(exact.timeline[0].source, 'manual');
  const partialRoute = roundTrip([{id:'garden'}, custom('b')], {'origin>garden':12, 'garden>destination':20});
  assert.deepEqual(ids(partialRoute.timeline), ['garden']);
  assert.match(partialRoute.skipped[0].reason, /交通时间/);
});

test('交通按方向覆盖，保留顺序时只在原顺序中删减', () => {
  const stops = [custom('a'), custom('b')];
  const legs = {'origin>u_a':10,'origin>u_b':10,'u_a>destination':10,'u_b>destination':10,'u_a>u_b':50,'u_b>u_a':3};
  const fast = roundTrip(stops, legs);
  assert.deepEqual(ids(fast.timeline), ['u_b', 'u_a']);
  assert.equal(fast.travelTotal, 23);
  assert.deepEqual(fast.timeline.map(p => p.source), ['manual', 'manual']);
  const ordered = roundTrip(stops, legs, {keepOrder:true});
  assert.deepEqual(ids(ordered.timeline), ['u_a', 'u_b']);
  assert.equal(ordered.travelTotal, 70);
  const absent = roundTrip(stops, {...legs, 'u_a>u_b': null});
  assert.deepEqual(ids(absent.timeline), ['u_b', 'u_a']);
});

test('四种交通方式识别高德路段和手填路段，修改过的分钟不再标记为高德', () => {
  const stops = [custom('a'), custom('b')];
  const legs = {'origin>u_a':4, 'u_a>u_b':12, 'u_b>destination':14};
  const routes = {
    'u_a>u_b':{minutes:12, distance:930, at:123456},
    'u_b>destination':{minutes:14, distance:1150, at:123456}
  };
  for (const mode of ['walking','driving','bicycling','transit']) {
    const result = roundTrip(stops, legs, {mode, routes});
    assert.equal(result.travelTotal, 30);
    assert.deepEqual(result.timeline.map(p => p.source), ['manual','amap']);
    assert.equal(result.returnSource, 'amap');
  }
  const override = roundTrip(stops, {...legs, 'u_a>u_b':20}, {routes});
  assert.equal(override.travelTotal, 38);
  assert.equal(override.timeline[1].source, 'manual');
});

test('允许恰好闭馆和恰好返回，预约迟到一分钟或不在开放时段则失败', () => {
  const opts = {...hotel, legs:{'origin>u_a':15, 'u_a>destination':15}, end: '10:45'};
  const visit = custom('a', {open: '10:00', close: '10:30', fixed: '10:00'});
  const success = route([visit], opts);
  assert.equal(success.returnAt, '10:45');
  assert.equal(success.waitTotal, 45);
  assert.equal(route([visit], {...opts, start: '09:46'}).ok, false);
  assert.equal(route([visit], {...opts, end: '10:44'}).ok, false);
  assert.equal(route([{...visit, open: '10:01'}], opts).ok, false);
  assert.equal(route([{...visit, stay: 31}], opts).ok, false);
  assert.equal(route([{...visit, fixed: null}], opts).waitTotal, 45);
});

test('未解除预约的地点必须同时保留，取消预约不污染地点词典', () => {
  const museum = {id:'museum', fixed:'10:30', stay:90}, garden = {id:'garden', fixed:'11:30'};
  const opts = {legs:{'museum>garden':10, 'garden>museum':12}};
  const clash = route([museum, garden], opts);
  assert.equal(clash.ok, false);
  assert.match(clash.error, /预约冲突/);
  const released = route([{...museum, fixed:null}, garden], opts);
  assert.equal(released.timeline.length, 2);
  assert.equal(museum.fixed, '10:30');
  assert.ok(P.catalog.find(p => p.id === 'museum').fixed == null);
});

test('依次按总优先级、交通、返回时间和 ID 决定路线', () => {
  const a = custom('a'), b = custom('b');
  const legs = {'origin>u_a':10, 'origin>u_b':10, 'u_a>destination':10, 'u_b>destination':10,
    'u_a>u_b':10, 'u_b>u_a':10};
  const choose = (x, y, overrides) => ids(roundTrip([y, x], {...legs, ...overrides}, {end:'10:00'}).timeline);
  assert.deepEqual(choose(a, {...b, priority:4}, {'origin>u_b':15}), ['u_b']);
  assert.deepEqual(choose(a, b, {'origin>u_b':5}), ['u_b']);
  assert.deepEqual(choose({...a, open:'09:15'}, b), ['u_b']);
  assert.deepEqual(choose(a, b), ['u_a']);
  const all = Array.from('hgfedcba').map(name => custom(name));
  const matrix = {};
  for (const from of all) for (const to of all) if (from !== to) matrix[from.id+'>'+to.id] = 10;
  assert.deepEqual(ids(route(all, {legs:matrix}).timeline), ids(all).sort());
});

test('WebView 环境无需模块加载器、网络及存储即可计算', () => {
  const js = fs.readFileSync(require.resolve('../app/src/main/assets/planner.js'), 'utf8');
  const sandbox = {window:{}};
  vm.runInNewContext(js, sandbox);
  assert.equal(sandbox.window.Planner.plan(fixture).returnAt, '14:45');
});
