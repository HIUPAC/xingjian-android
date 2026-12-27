'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const W=require('../app/src/main/assets/guidance.js');
const p=[[117,30],[117,30.001],[117.001,30.001]];
const turns=[{end:1,instruction:'第一段'},{end:2,instruction:'第二段'}];
test('步行引导：坐标正确，在地图中心投影、缩放与路线范围内',()=>{
  for(const a of [[0,86],[181,50],[null,28],[1,2,3],[NaN,101],null,'x'])assert.equal(W.valid(a),false);
  const map={width:700,height:520,zoom:17,lng:117,lat:30};
  assert.deepEqual(W.screen(p[0],map),[350,260]);
  assert.ok(W.screen(p[1],map)[1]<260&&W.screen(p[2],map)[0]>350);
  const extent=W.extent([...p,[117.04,30.07]],700,520);
  assert.ok(extent.zoom<17&&extent.zoom>=2);
  for(const pt of [...p,[117.04,30.07]]){
    const [x,y]=W.screen(pt,extent);
    assert.ok(x>50&&x<650&&y>50&&y<470);
  }
});
test('步行引导：不臆造缺失的路段、坐标或转向',()=>{
  for(const path of [null,[],[p[0]],[[1,2],[1,2]],[[1,2],['x',3]],new Array(10001).fill([117,30])])
    assert.equal(W.prepare(path,turns),null);
  for(const t of [null,[],[{end:3,instruction:'x'}],[{end:1,instruction:'x'}],[{end:2}],[{end:2},{end:1},{end:2}]])
    assert.equal(W.prepare(p,t),null);
  assert.equal(W.project(W.prepare(p,turns),null),null);
});
test('步行引导：就近匹配折线，识别拐弯、偏航、到达及路线回退',()=>{
  const g=W.prepare(p,turns);
  const a=W.project(g,p[0]),b=W.project(g,[117,30.0005]),c=W.project(g,p[1]),d=W.project(g,p[2]);
  assert.ok(g.total>205&&g.total<210&&a.remaining===g.total&&a.next>110);
  assert.ok(b.next<57&&b.next>54&&b.deviation<.1);assert.equal(b.index,0);
  assert.equal(c.index,1);assert.ok(c.remaining>95&&c.next<98);
  assert.ok(W.project(g,[117.002,30.005]).deviation>100);
  assert.equal(d.remaining,0);assert.ok(W.project(g,p[0],d.along).remaining>200);
});
test('步行引导：重复点、交叉折线不破坏行进方向',()=>{
  const fork=W.prepare([p[0],p[0],p[1],p[2],p[1],p[0]],[{end:3,instruction:'出发'},{end:5,instruction:'返回'}]);
  const a=W.project(fork,p[1],100),b=W.project(fork,p[1],fork.total-95);
  assert.equal(a.index,0);assert.equal(b.index,1);assert.ok(Number.isFinite(a.score));
});
test('地图平移和双指缩放使用同一墨卡托锚点，纵横向与极区边界可逆',()=>{
  const m={width:685,height:980,zoom:13,lng:117.001,lat:30.001};
  for(const pt of [p[0],p[1],p[2]]){
    const start=W.screen(pt,m),end=[400,193];
    for(const z of [11,13,15]){
      const next={...m,...W.reframe(m,start,end,z)};
      const [x,y]=W.screen(pt,next);
      assert.ok(Math.abs(x-end[0])<.0001&&Math.abs(y-end[1])<.0001);
    }
  }
  assert.ok(W.valid(Object.values(W.reframe(m,[1e9,1e9],[0,0],14)).slice(0,2)));
});
