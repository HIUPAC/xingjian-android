'use strict';
// Read only: inspect the final sRGB assets, not a reduced or edited copy.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync,readdirSync}=require('node:fs');
const {join}=require('node:path');
const {inflateSync}=require('node:zlib');
const root=join(__dirname,'../app/src/main');
function* walk(p){
  for(const x of readdirSync(p,{withFileTypes:true})){
    const n=join(p,x.name);
    if(x.isDirectory())yield* walk(n);else yield n;
  }
}
const shown=(r,g,b)=>g>r&&g>b;
test('行笺的样式、矢量、路线和原生组件不含绿色主题值',()=>{
  const wrong=[];
  for(const f of walk(root)){
    if(!/\.(?:java|css|js|xml|html|svg)$/.test(f))continue;
    const s=readFileSync(f,'utf8'),file=f.slice(root.length+1);
    for(const match of s.matchAll(/#([0-9a-f]{3,8})\b/gi)){
      let v=match[1];
      if(v.length===3||v.length===4)v=[...v].map(x=>x+x).join('');
      if(![6,8].includes(v.length))continue;
      if(f.endsWith('.xml'))v=v.slice(-6);
      if(shown(...v.match(/../g).map(x=>parseInt(x,16))))wrong.push([file,match[0]]);
    }
    for(const m of s.matchAll(/\brgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/gi)){
      if(shown(+m[1],+m[2],+m[3]))wrong.push([file,m[0]]);
    }
    // A GeoNames alias such as “Green Bay” is a place, not a CSS keyword.
    // Exempt only that full quoted data value, not code, styles or any RGB literals.
    const values=f===join(root,'assets','trailcities.js')?s.replaceAll('"Green Bay"','""'):s;
    assert.doesNotMatch(values,/\b(?:green|teal|forestgreen|limegreen|seagreen|springgreen|chartreuse|lime|olivedrab|mediumseagreen|yellowgreen)\b/i);
  }
  assert.deepEqual(wrong,[]);
});
// A 1/16 intensity margin distinguishes a deliberate hue from the near-yellow
// or near-gray compression noise in a generated source. The WebView additionally
// caps the displayed channel at max(R,B) on card surfaces, including such noise.
function photo(file){
  const input=readFileSync(file);
  const w=input.readUInt32BE(16),h=input.readUInt32BE(20);
  assert.deepEqual(Array.from(input.subarray(24,29)),[8,2,0,0,0]);
  const data=[];
  for(let i=8;i+12<=input.length;){
    const n=input.readUInt32BE(i);
    if(input.toString('ascii',i+4,i+8)==='IDAT')data.push(input.subarray(i+8,i+8+n));
    i+=n+12;
  }
  const stride=3*w+1,raw=inflateSync(Buffer.concat(data));
  assert.equal(raw.length,stride*h);
  let visibleGreen=0,nearNeutral=0,blue=0,sunset=0,other=0;
  for(let y=0;y<h;y++){
    const f=raw[y*stride];assert.ok(f<=4);
    for(let x=0;x<w*3;x++){
      const i=stride*y+x+1;
      const a=x>=3?raw[i-3]:0,b=y?raw[i-stride]:0,c=y&&x>=3?raw[i-stride-3]:0;
      const pa=Math.abs(b-c),pb=Math.abs(a-c),pc=Math.abs(a+b-2*c);
      const v=pa<=pb&&pa<=pc?a:pb<=pc?b:c;
      raw[i]+=f===4?v:f===3?(a+b)>>1:f===2?b:f===1?a:0;
      if(x%3===2){
        const r=raw[i-2],g=raw[i-1],b=raw[i];
        if(Math.max(r,g,b)-Math.min(r,g,b)<24)nearNeutral++;
        else if(g-Math.max(r,b)>16)visibleGreen++;
        else if(b>=r)blue++;
        else if(g>=b-6)sunset++;
        else other++;
      }
    }
  }
  return {w,h,visibleGreen,nearNeutral,blue,sunset,other};
}
for(const file of ['camp','postcards','coast','beacon']){
  test('生成旅行配图：'+file+' 蓝白橙主色、无明显绿色像素',t=>{
    const metrics=photo(join(root,'assets/'+file+'.png'));
    t.diagnostic(JSON.stringify(metrics));
    assert.equal(metrics.visibleGreen,0);
    assert.ok(metrics.blue>0&&metrics.sunset>0&&metrics.other<metrics.w*metrics.h*.03);
  });
}
