'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const A = require('../app/src/main/assets/atlas.js');
const P = require('../app/src/main/assets/planner.js');
const cities = new Set(A.catalog.map(p => p.city));

test('离线候选词表按城市隔离，支持市后缀，不与苏州词表重复', () => {
  assert.ok(cities.size >= 65);
  assert.ok(A.catalog.length >= 700);
  assert.equal(A.catalog.length, new Set(A.catalog.map(p => p.id)).size);
  assert.deepEqual(A.match('苏州市'), []);
  assert.deepEqual(A.match(''), []);
  assert.deepEqual(A.match('__proto__'), []);
  assert.deepEqual(A.extract('北京故宫、天安门广场', '未录入'), []);
  assert.deepEqual(A.extract('灵隐寺', '上海'), []);
  for (const city of cities) {
    const group = A.match(city);
    assert.ok(group.length >= 6, city);
    assert.ok(group.every(p => p.city === city));
    assert.deepEqual(A.match(' ' + city + '市 '), group);
  }
});

test('所有地点及别名能回查，默认时段与停留不能冒充真实数据', () => {
  for (const p of A.catalog) {
    assert.match(p.id, /^u_[a-z0-9_]+$/);
    assert.equal(p.source, 'reference');
    assert.ok(!('lat' in p) && !('lng' in p));
    assert.deepEqual([p.open, p.close, p.fixed, p.stay, p.priority], ['00:00', '23:59', null, 60, 3]);
    for (const name of [p.name, ...p.aliases]) {
      const hits = A.extract(name, p.city);
      assert.equal(hits.length, 1, p.city + name);
      assert.equal(hits[0].raw, name);
      assert.ok(hits[0].ids.includes(p.id));
      assert.equal(hits[0].intent, 'include');
    }
  }
});

test('最长别名优先，合并重复、保留歧义与排除项', () => {
  const hits = A.extract('上午去北京故宫，故宫也去，长城这次不去，下午去颐和园。', '北京市');
  assert.deepEqual(hits.map(h => [h.raw, h.ids.length, h.intent]), [
    ['北京故宫', 1, 'include'], ['长城', 2, 'exclude'], ['颐和园', 1, 'include']
  ]);
  const sh = A.extract('上博、上海博物馆东馆、上博东馆、外滩', '上海');
  assert.deepEqual(sh.map(h => [h.raw, h.ids.length]), [['上博', 2], ['上海博物馆东馆', 1], ['外滩', 1]]);
  assert.deepEqual(A.extract('去西湖不去雷峰塔，避雷断桥、灵隐寺，但去宋城', '杭州').map(h => h.intent),
    ['include', 'exclude', 'exclude', 'exclude', 'include']);
});

function runtime() {
  let file = '';
  const sandbox = {window: {}, Planner:P, Blob, Host:{
    load: () => file,
    store: raw => {file = raw; return true;}
  }};
  const source = name => fs.readFileSync(require.resolve('../app/src/main/assets/' + name + '.js'), 'utf8');
  vm.runInNewContext(source('atlas'), sandbox);
  const atlas = sandbox.window.Atlas;
  const journal = vm.runInNewContext(source('store') + '\nJournal;', sandbox);
  return {atlas,journal};
}

test('首次打开行程与收藏为空，未录入交通时不凭空补充默认用时', () => {
  const {atlas,journal} = runtime();
  const state = journal.read();
  assert.equal(state.active, '');
  assert.equal(state.trips.length, 0);
  assert.equal(state.favorites.length, 0);
  const draft = journal.day().draft;
  assert.equal(draft.mode, 'walking');
  assert.equal(draft.keepOrder, true);
  assert.equal(draft.origin, '');
  assert.equal(draft.destination, '');
  assert.deepEqual(Object.keys(draft.legs), []);
  assert.deepEqual(Object.keys(draft.routes), []);
  draft.stops = atlas.match('成都').slice(0, 2).map(p => ({...p, selected:true}));
  assert.equal(journal.planOf(draft).ok, false);
  assert.equal(journal.planOf({...draft,defaultMinutes:20}).ok,false);
  draft.stops[1].selected = false;
  assert.equal(journal.planOf(draft).travelTotal, 0);
});

test('候选行程可混合手填与高德分段，重载后保留版本且不污染词表', () => {
  const {atlas,journal} = runtime();
  const stops = atlas.match('成都市').slice(0, 3).map(p => ({...p, selected: true}));
  const [a,b,c] = stops.map(s => s.id);
  const first = a+'>'+b, second = b+'>'+c;
  const legs = {[first]:18,[second]:22};
  const routes = {[first]:{minutes:18,distance:1365,at:1806700000000}};
  const plan = P.plan({stops, start:'09:00', end:'17:00', legs, routes, keepOrder:true});
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.timeline.map(p=>p.source), ['endpoint','amap','manual']);
  assert.equal(plan.travelTotal, 40);
  assert.equal(plan.returnAt, '12:40');
  stops[0].stay = 25;
  assert.equal(atlas.match('成都')[0].stay, 60);
  const state = journal.initial();
  const trip = journal.trip('成都一日游', '成都', '2027-04-10');
  state.trips.push(trip);
  state.active = trip.uid;
  const day = trip.days[0];
  Object.assign(day.draft, {stops,legs,routes});
  journal.save(day, 0);
  assert.throws(() => journal.save(day, 0), /版本/);
  journal.write(state);
  const restored = journal.read();
  assert.equal(restored.trips[0].days[0].history[0].plan.returnAt, '12:05');
  assert.equal(restored.trips[0].days[0].draft.stops[0].stay, 25);
  assert.equal(restored.trips[0].days[0].draft.routes[first].distance, 1365);
  // 外部备份不应直接信任预先写入的行程结果。
  day.history[0].plan.returnAt = '23:59';
  const imported = journal.parse(JSON.stringify(state), true);
  assert.equal(imported.trips[0].days[0].history[0].plan.returnAt, '12:05');
  day.draft.legs[first] = 25;
  day.dirty = true;
  assert.throws(() => journal.parse(JSON.stringify(state), true), /格式/);
  delete day.draft.routes[first];
  journal.save(day, 1);
  assert.equal(journal.latest(day).plan.timeline[1].source,'manual');
  assert.equal(journal.latest(day).plan.returnAt,'12:12');
  assert.equal(day.history[0].data.legs[first],18);
});

test('地点入库校验高德 POI 编号和坐标，不给本地词表添加未经核实的坐标', () => {
  const {atlas,journal} = runtime();
  const state = journal.initial();
  const candidate = atlas.match('北京')[0];
  state.favorites.push({...candidate});
  journal.write(state);
  assert.equal(journal.read().favorites[0].lat,undefined);
  const place = {...candidate, source:'amap', id:'u_amap_test'};
  state.favorites.push(place);
  assert.throws(() => journal.write(state), /格式/);
  Object.assign(place, {poi:'test',lng:116.4,lat:99});
  assert.throws(() => journal.write(state), /格式/);
  place.lat = 39.9;
  journal.write(state);
  const saved = journal.read().favorites;
  assert.equal(saved[1].source, 'amap');
  assert.equal(saved[1].poi, 'test');
  assert.equal(saved[0].lng, undefined);
  assert.equal(candidate.lat, undefined);
});
