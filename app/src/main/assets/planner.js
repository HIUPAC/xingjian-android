/* 本地时间窗排程。仅使用已查询或手动录入的有向路段。 */
(function (root, create) {
  'use strict';
  const api = create();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.Planner = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';
  const catalog = [["garden","拙政园",["苏州拙政园"]],["museum","苏州博物馆本馆",["苏博","苏州博物馆","苏博本馆","苏博（本馆）","苏博(本馆)","苏州博物馆（本馆）","苏州博物馆(本馆)","苏博老馆"]],["pingjiang","平江路",["平江路历史街区","平江历史街区","平江老街"]],["shantang","山塘街",["七里山塘","七里山塘街","山塘古街"]],["west","苏州博物馆西馆",["苏博","苏州博物馆","苏博西馆","苏博（西馆）","苏博(西馆)","苏州博物馆（西馆）","苏州博物馆(西馆)"]],["jinji","金鸡湖",["金鸡湖景区","金鸡湖畔"]],["lion","狮子林",["苏州狮子林"]],["liuyuan","留园",["苏州留园"]],["hanshan","寒山寺",["苏州寒山寺"]],["tiger","虎丘山",["虎丘山风景名胜区","虎丘景区","虎丘塔","虎丘"]],["wangshi","网师园",["苏州网师园"]],["canglang","沧浪亭",["苏州沧浪亭"]],["ouyuan","耦园",["苏州耦园"]],["panmen","盘门",["盘门景区","盘门三景"]],["guanqian","观前街",["观前街步行街"]],["beisi","北寺塔",["报恩寺塔"]],["orient","东方之门",["大秋裤"]],["moon","月光码头",["苏州月光码头"]],["tongli","同里古镇",["同里古镇景区","同里"]],["zhouzhuang","周庄古镇",["周庄古镇景区","周庄"]]].map(([id,name,aliases])=>
    Object.freeze({id,name,city:'苏州',address:'',aliases,open:'00:00',close:'23:59',stay:60,priority:3,source:'reference'}));
  Object.freeze(catalog);
  const byId = new Map(catalog.map(p => [p.id, p]));
  const names = new Map();
  for (const p of catalog) {
    for (const alias of [p.name, ...p.aliases]) {
      if (!names.has(alias)) names.set(alias, []);
      names.get(alias).push(p.id);
    }
  }
  const byLength = Array.from(names.keys()).sort((a, b) => b.length - a.length);
  const tokens = new RegExp(byLength.map(s => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')).join('|'), 'g');
  const negative = /不(?:想|打算|准备|计划|会|要|再|能|方便)?(?:去|逛|参观|看|打卡|安排|推荐|考虑|游览)|放弃|跳过|略过|避雷|别去|先不|不感兴趣|下次再|没时间去|取消/;

  // 基于原文匹配，歧义保留候选，冲突时保守地标为排除，交由用户复核。
  function extract(text, city = '苏州') {
    if (typeof text !== 'string' || !/^(?:江苏省?)?苏州(?:市)?$/.test(String(city).trim())) return [];
    const found = new Map();
    for (const clause of text.split(/[，,。！!；;?？\r\n]|但(?:是)?|不过|然后|接着|改去|而是/)) {
      tokens.lastIndex = 0;
      let hit, prev = 0, excludeList = false;
      while ((hit = tokens.exec(clause))) {
        const raw = hit[0], ids = names.get(raw), key = ids.join(',');
        if (raw === '虎丘' && clause.charAt(tokens.lastIndex) === '区') continue;
        const before = clause.slice(prev, hit.index);
        const after = clause.slice(tokens.lastIndex, tokens.lastIndex + 15);
        const excludeBefore = negative.test(before) || (excludeList && /^[\s、和与及或]+$/.test(before));
        const suffix = after.replace(/^(?:这次|此次|今天|今日|暂时|先|就|也|还是|我|都|\s)*/, '');
        // “去拙政园不去平江路”中的“不去”修饰后一个词。
        const tail = negative.exec(suffix);
        const appliesHere = tail && tail.index === 0 &&
          !byLength.some(word => suffix.slice(tail[0].length).trimStart().startsWith(word));
        const exclude = excludeBefore || appliesHere;
        if (!found.has(key) || exclude) found.set(key, {raw, ids: ids.slice(), intent: exclude ? 'exclude' : 'include'});
        excludeList = excludeBefore;
        prev = tokens.lastIndex;
      }
    }
    return Array.from(found.values());
  }

  const minutes = s => typeof s === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)
    ? 60 * Number(s.slice(0, 2)) + Number(s.slice(3)) : NaN;
  const time = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
  const validInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
  const invalid = error => ({ok: false, error, status: 400});
  const conflict = error => ({ok: false, error, status: 409});

  function plan(input) {
    if (!input || typeof input !== 'object') return invalid('请先填写行程。');
    const {stops, origin = '', destination = '', mode = 'walking',
      legs = {}, keepOrder = false} = input;
    const start = minutes(input.start), end = minutes(input.end);
    if (!(start < end)) return invalid('请填写当天出发和返回时间，最晚返程应晚于出发。');
    if (!Array.isArray(stops) || !stops.length) return invalid('请至少确认一个地点。');
    if (stops.length > 8) return invalid('每天最多规划 8 个地点，请取消部分勾选或分天安排。');
    if (!['walking','driving','transit','bicycling'].includes(mode)) return invalid('请选择交通方式。');
    if (typeof keepOrder !== 'boolean') return invalid('请选择是否保留顺序。');
    if (!legs || typeof legs !== 'object' || Array.isArray(legs)) return invalid('请检查分段交通信息。');
    const list = [], seen = new Set();
    let required = 0;
    for (const stop of stops) {
      const id = stop && stop.id;
      if (typeof id !== 'string' || (!byId.has(id) && !/^u_[A-Za-z0-9_-]+$/.test(id))) {
        return invalid('存在未知地点，请重新选择或手动添加。');
      }
      if (seen.has(id)) return invalid('地点重复，请为每个地点只保留一条记录。');
      seen.add(id);
      const p = {priority: 3, fixed: null, ...byId.get(id), ...stop};
      if (typeof p.name !== 'string' || !p.name.trim()) return invalid('请填写地点名称。');
      if (!validInt(p.stay, 1, 1439)) return invalid(p.name + '的停留时长应为 1 到 1439 分钟的整数。');
      if (!validInt(p.priority, 1, 5)) return invalid(p.name + '的优先级应为 1 到 5 的整数。');
      const open = minutes(p.open), close = minutes(p.close);
      if (!(open < close)) return invalid('请核对' + p.name + '的开放时段，闭馆时间应晚于开门时间。');
      const fixed = p.fixed === null || p.fixed === '' ? null : minutes(p.fixed);
      if (Number.isNaN(fixed)) return invalid('请核对' + p.name + '的预约时间，格式为 HH:MM。');
      if (fixed !== null) required |= 1 << list.length;
      list.push({id, name: p.name, stay: p.stay, priority: p.priority, open, close, fixed});
    }
    if (!origin && !destination && list.length>1 && !list.some(a=>list.some(b=>a!==b && legs[a.id+'>'+b.id]!=null)))
      return invalid('尚无站间用时。请先从高德获取路线，或在分段用时中录入实际时间。');
    const n = list.length, size = 1 << n;
    const full = size - 1;
    // 节点 n 在行端代表起点，在列端代表终点。显式 null 永远不能回退到估算值。
    const paths = Array.from({length: n + 1}, () => []);
    const missing = [];
    // 先检查出发路段，使缺失信息按出发、站间、返程的顺序呈现。
    for (const i of [n, ...list.keys()]) {
      for (let j = 0; j <= n; ++j) {
        if (i === j) continue;
        const a = i === n ? 'origin' : list[i].id, b = j === n ? 'destination' : list[j].id;
        const key = a + '>' + b;
        let travel = null, source = null;
        if (Object.prototype.hasOwnProperty.call(legs, key)) {
          travel = legs[key];
          if (travel !== null && !validInt(travel, 0, 1439)) return invalid('分段交通应为 0 到 1439 分钟的整数，未知请标为缺失。');
          source = input.routes?.[key]?.minutes === travel ? 'amap' : 'manual';
        } else if ((i === n && !origin) || (j === n && !destination)) {
          // Omitting an endpoint means the day begins/ends at a visit itself.
          travel=0;
          source='endpoint';
        }
        if (travel === null) {
          missing.push({from: i, to: j, label: (i === n ? origin : list[i].name) + ' → ' + (j === n ? destination : list[j].name)});
        } else {
          paths[i][j] = {travel, source};
        }
      }
    }

    // 枚举至多 8 站的所有可行前缀。继续记录超时返回方案，仅用于给出精确的调整建议。
    const earliest = new Array(size).fill(Infinity);
    const order = [];
    let best = null;
    function better(score, travel, back) {
      if (!best || score !== best.score) return !best || score > best.score;
      if (travel !== best.travel) return travel < best.travel;
      if (back !== best.back) return back < best.back;
      for (let k = 0; k < Math.min(order.length, best.order.length); ++k) {
        const a = list[order[k]].id, b = list[best.order[k]].id;
        if (a !== b) return a < b;
      }
      return order.length < best.order.length;
    }
    function visit(mask, prev, clock, score, travel) {
      const home = paths[prev][n];
      if (home && (mask & required) === required) {
        const back = clock + home.travel, total = travel + home.travel;
        earliest[mask] = Math.min(earliest[mask], back);
        if (back <= end && better(score, total, back)) {
          best = {mask, score, travel: total, back, order: order.slice()};
        }
      }
      const first = keepOrder && prev !== n ? prev + 1 : 0;
      for (let i = first; i < n; ++i) {
        const bit = 1 << i, leg = paths[prev][i];
        if ((mask & bit) || !leg) continue;
        const p = list[i], arrival = clock + leg.travel;
        const begin = p.fixed === null ? Math.max(arrival, p.open) : p.fixed;
        const leave = begin + p.stay;
        if (begin < arrival || begin < p.open || leave > p.close) continue;
        order.push(i);
        visit(mask | bit, i, leave, score + p.priority, travel + leg.travel);
        order.pop();
      }
    }
    visit(0, n, start, 0, 0);

    function soonest(want) {
      let value = Infinity;
      for (let mask = 1; mask <= full; ++mask) {
        if ((mask & want) === want) value = Math.min(value, earliest[mask]);
      }
      return value;
    }
    function delay(back) {
      if (back >= 1440) return '最早也要次日返回，请提前出发或缩短停留。';
      return '最早 ' + time(back) + ' 返回，请将返程延后至少 ' + (back - end) + ' 分钟或缩短停留。';
    }
    function missingHint(index) {
      const edge = missing.find(m => m.from === index || m.to === index);
      return edge ? '缺少“' + edge.label + '”的交通时间，请核对并补录。' : '';
    }
    if (!best) {
      const appointments = list.filter(p => p.fixed !== null);
      const heading = required ? '预约冲突（' + appointments.map(p => time(p.fixed) + ' ' + p.name).join('、') + '）。' : '当前条件下没有可行路线。';
      const first = soonest(required);
      if (Number.isFinite(first)) return conflict(heading + delay(first));
      const closed = appointments.find(p => p.fixed < p.open || p.fixed + p.stay > p.close);
      if (closed) return conflict(heading + closed.name + '的预约及停留超出开放时段，请核对时间。');
      const missingRequired = missing.find(m => !required || (required & ((1 << m.from) | (1 << m.to))));
      if (missingRequired) return conflict(heading + '缺少“' + missingRequired.label + '”的交通时间，请核对并补录。');
      return conflict(heading + (keepOrder ? '可尝试取消固定顺序，' : '请核对开放时段，') + '提前出发、调整预约或缩短停留。');
    }
    const skipped = [], timeline = [];
    for (let i = 0; i < n; ++i) {
      const bit = 1 << i;
      if (best.mask & bit) continue;
      const p = list[i], back = soonest(best.mask | bit);
      let reason;
      if (p.open + p.stay > p.close) reason = '开放时段不足，请将停留缩短至 ' + (p.close - p.open) + ' 分钟以内。';
      else if (Number.isFinite(back)) reason = '保留当前各站并加入此处，' + delay(back);
      else if (keepOrder && missing.some(edge=>edge.from===i-1&&edge.to===i||edge.to===i+1&&edge.from===i)) reason='缺少相邻站点的正向交通时间，请查询高德或手动填写。';
      else if (soonest(bit) <= end) reason = '与已选站点无法兼顾，可提高优先级或减少其他站点。';
      else reason = missingHint(i) || '无法兼顾开放时段' + (required ? '和预约' : '') + '，请调整顺序或缩短停留。';
      skipped.push({id: p.id, reason});
    }
    let prev = n, clock = start, waitTotal = 0, stayTotal = 0;
    for (const i of best.order) {
      const leg = paths[prev][i], p = list[i], arrive = clock + leg.travel;
      const begin = p.fixed === null ? Math.max(arrive, p.open) : p.fixed;
      clock = begin + p.stay;
      timeline.push({id: p.id, arrive: time(arrive), start: time(begin), leave: time(clock),
        travel: leg.travel, wait: begin - arrive, source: leg.source});
      waitTotal += begin - arrive;
      stayTotal += p.stay;
      prev = i;
    }
    const home = paths[prev][n];
    return {
      ok: true, timeline, returnAt: time(best.back), returnTravel: home.travel, returnSource: home.source,
      travelTotal: best.travel, waitTotal, stayTotal, skipped
    };
  }
  return Object.freeze({catalog, extract, plan});
});
