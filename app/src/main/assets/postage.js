'use strict';
// Original miniature prints. All geometry is local; the skyline is decorative, not a map.
const Postage=(()=>{
  const W=300,H=348;
  function hash(text){
    let v=2166136261;
    for(const ch of text)v=Math.imul(v^ch.codePointAt(0),16777619);
    return v>>>0;
  }
  const palettes=[
    ['#3675bb','#fbdbb5','#ff6744','#8197cc','#38568d','#152c55','#ed954b'],
    ['#ed805c','#ffeac9','#fff9dc','#bc8090','#894962','#442d52','#f99f58'],
    ['#344082','#f7babe','#ffcf7d','#8b76b4','#554874','#24274a','#f5896e'],
    ['#447bd0','#fdf1de','#ff823a','#7393d0','#3d60a7','#172d5d','#f78f50'],
    ['#f4bc7e','#fff2dc','#ee622c','#ca8a72','#a84e32','#412836','#ffb54d'],
    ['#14274f','#718ed2','#fff1c2','#495b98','#304077','#101c3b','#eda850']
  ];
  function theme(name){
    const scenes=[
      [/上海/,'pearl',2],[/北京/,'heaven',0],[/南京|西安|大同|开封|洛阳|平遥/,'wall',1],
      [/杭州|苏州|绍兴|无锡|扬州|嘉兴|湖州|桂林|凤凰|镇江/,'bridge',3],
      [/广州/,'waist',5],[/重庆|武汉|长沙|天津|香港|深圳|南昌/,'span',2],
      [/青岛|厦门|大连|威海|日照|泉州|三亚|珠海|烟台|舟山|深圳湾|福州|海口|宁波|秦皇岛|海边/,'light',0],
      [/成都|昆明|贵阳|丽江|景德镇|黄山|徽州|泉州|台北|京都|奈良/,'roof',4],
      [/拉萨|大理|阿坝|甘孜|西宁|乌鲁木齐|康定|香格里拉|林芝|札幌|哈尔滨/,'peak',3]
    ];
    const match=scenes.find(([pattern])=>pattern.test(name));
    const code=hash(name);
    return match?match.slice(1):[['peak','sail','roof','bridge','span','light'][code%6],(code>>>8)%palettes.length];
  }
  function brush(c){
    const fill=(col)=>{c.fillStyle=col;c.fill();};
    const path=(d,col)=>{c.fillStyle=col;c.fill(new Path2D(d));};
    const rect=(x,y,w,h,col)=>{c.fillStyle=col;c.fillRect(x,y,w,h);};
    const circle=(x,y,r,col)=>{c.beginPath();c.arc(x,y,r,0,7);fill(col);};
    const line=(x,y,a,b,col,w=1)=>{c.beginPath();c.moveTo(x,y);c.lineTo(a,b);c.lineWidth=w;c.strokeStyle=col;c.stroke();};
    const pen=(d,col,w=1)=>{c.lineWidth=w;c.strokeStyle=col;c.stroke(new Path2D(d));};
    return {fill,path,rect,circle,line,pen};
  }
  function print(c,name){
    const [scene,palette]=name?theme(name):['sail',3];
    const [sky,air,disc,far,mid,dark,amber]=palettes[palette],paper='#fff8e5';
    const {rect,circle,path,line,pen}=brush(c);
    let seed=hash(name);
    const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const gradient=(a,b,x,y)=>{const g=c.createLinearGradient(0,x,0,y);g.addColorStop(0,a);g.addColorStop(1,b);return g;};
    const night=palette===5;
    const town=['pearl','waist','span'].includes(scene);
    const sun=scene==='peak'?54:scene==='light'?68:169+Math.round(random()*26);
    rect(0,0,240,214,gradient(sky,air,0,130));
    circle(sun,55,night?18:26,disc);
    if(night)for(let i=0;i<30;i++)circle(random()*240,random()*80,.3+random()*.6,paper);
    c.save();c.globalAlpha=night?.15:.58;
    for(const [x,y,z] of [[-12,46,.69],[8,80,.83],[126,67,.52],[172,86,.93],[81,30,.4]]){
      c.save();c.translate(x,y);c.scale(z,z);
      path('M0 6Q22 3 29 2Q44 -12 54 1Q68 0 86 6Z M12 9H49V10H12Z',paper);
      c.restore();
    }
    c.restore();
    for(let i=0;i<4;i++){
      const x=(sun<100?155:42)+i*12+random()*5,y=42+random()*18,z=.45+random()*.6;
      c.save();c.translate(x,y);c.scale(z,z);
      pen('M-6 -2Q-1 -2 0 1Q3 -3 7 -3',night?paper:dark,1.1);c.restore();
    }
    for(let i=0;i<2;i++){
      let d='M-4 153';
      for(let x=-4;x<250;x+=5){
        const h=15*Math.sin(x*.042+i+seed%13*.02)+Math.sin(x*.11)*4;
        d+='L'+x+' '+(109+i*17+h-random()*6);
      }
      path(d+'V155H0Z',i?mid:far);
    }
    if(scene==='peak'||scene==='roof'||scene==='sail'){
      path('M-2 133L38 89L54 96L74 72L88 79L122 32L144 62L155 56L195 101L209 92L249 120V142H-2Z',mid);
      path('M26 103L38 89L54 96L74 72L88 79L122 32L144 62L155 56L195 101L209 92L229 112L207 99L191 111L155 72L146 74L127 54L119 78L114 69L103 94L103 70L87 88L75 82L63 103L51 103L37 96Z',paper);
      path('M122 32L144 62L155 56L183 91L155 69L147 80L132 58L138 75L122 52L114 69Z',air);
      path('M0 121L27 111L50 122L97 100L133 113L180 110L240 133V147H0Z',far);
    }
    if(town){
      for(let i=0;i<45;i++){
        const x=random()*236,y=130-random()*43,w=random()*12+4;
        rect(x,y,w,143-y,i%2?dark:mid);
        for(let j=0;j<5;j++)if(i%3)rect(x+1,y+4+j*5,w/3,.9,i%4?amber:paper);
      }
    }
    // Water and reflected light.
    rect(0,139,240,77,gradient(far,mid,139,212));
    for(let i=0;i<133;i++){
      const y=140+random()*72,x=random()*240;
      rect(x,y,random()*16+1,random()+.12,Math.abs(x-sun)<(y-117)*.42?air:(i%2?paper+'73':mid+'aa'));
    }
    function pavilion(x,y,w,levels){
      c.save();c.translate(x,y);c.scale(w/100,w/100);
      for(let k=0;k<levels;k++){
        const w=50-k*5;
        rect(-w*.68,-22,w*1.36,23,dark);
        rect(-w*.62,-17,w*1.24,14,amber);
        for(let a=-w*.57;a<w*.64;a+=w*.24)rect(a,-17,w*.115,15,dark);
        for(const a of [-.86,-.59,.56,.83])rect(a*w,-19,2.5,19,dark);
        rect(-w*.8,-3,w*1.6,3,paper);
        c.save();c.scale(w/50,1);
        path('M-55 -28Q-40 -20 -12 -35L0 -42L12 -35Q40 -20 55 -28L48 -19Q0 -13 -48 -19Z',dark);
        pen('M-53 -28Q-36 -24 -7 -39L0 -45L7 -39Q36 -24 53 -28',amber,2.2);
        for(let a=-33;a<=33;a+=5)line(a*.61,-32+Math.abs(a)*.19,a,-20,mid,1.3);
        c.restore();c.translate(0,-31);
      }
      rect(-1.5,-26,3,20,dark);circle(0,-16,3,amber);c.restore();
    }
    if(scene==='pearl'){
      for(const x of [49,69,174,211]){
        const dy=x===174?34:68+random()*22;
        rect(x,dy,13,140-dy,dark);
        for(let j=1;j<5;j++)rect(x+j*2.5,dy+2,1,137-dy,far);
      }
      path('M101 140L122 79L114 126L113 140ZM155 140L128 79L140 132V140Z',dark);
      for(const a of [119,125,131])rect(a,57,3,83,dark);
      for(const [y,r] of [[102,21],[53,13],[30,5]]){
        circle(126,y,r+1.5,dark);circle(126,y,r-1.2,disc);rect(126-r,y-1,r*2,3,dark);
        circle(126-r/3,y-r/2,r*.2,paper);
      }
      line(126,7,126,44,dark,2);
    }else if(scene==='waist'){
      c.save();c.translate(110,0);
      path('M-23 141 Q0 75 -13 40H13Q0 84 23 141Z',dark);
      for(let i=-10;i<=10;i+=4)for(let d of [-1,1])pen('M'+i+' 40 Q'+(d*4)+' 85 '+(-i*2)+' 140',i%3?amber:air,1.2);
      rect(-1,9,2,40,paper);rect(-13,35,26,7,amber);rect(-8,29,16,5,dark);c.restore();
    }else if(scene==='span'){
      for(let x of [45,156]){
        for(let y=0;y<2;y++)rect(x+y*9,54+y*4,5,90,dark);
        rect(x,60,14,4,amber);rect(x,92,14,5,dark);
      }
      pen('M-5 93Q19 95 51 59Q106 124 162 59Q203 110 253 92',paper,2.4);
      for(let i=0;i<=20;i++){const f=i/20;rect(51+111*f,60+128*f*(1-f),1.15,45-128*f*(1-f),paper);}
      rect(0,103,240,9,dark);rect(0,103,240,2,amber);
    }else if(scene==='heaven'){
      for(let i=0;i<3;i++){rect(26+i*8,136-i*7,153-16*i,7,dark);rect(26+i*8,136-i*7,153-16*i,2,paper);}
      for(let i=0;i<3;i++){
        c.save();c.translate(103,120-i*26);c.scale(1-i*.165,1);
        rect(-37,-20,74,21,'#b43a2d');
        for(let x=-34;x<35;x+=8){rect(x,-21,4,20,dark);rect(x,-12,4,1,amber);}
        path('M-57 -18Q0 -35 0 -46Q0 -35 57 -18Q0 -9 -57 -18Z',dark);
        pen('M-56 -18Q0 -10 56 -18',amber,2);
        for(let x=-45;x<=45;x+=6)line(x*.4,-29,x,-18,mid,1.2);
        c.restore();
      }
      circle(103,24,4,amber);rect(102,16,2,8,amber);
    }else if(scene==='wall'){
      pavilion(101,108,108,2);
      rect(0,108,240,39,dark);
      for(let x=0;x<241;x+=12)rect(x,102,8,10,dark);
      for(let y=115;y<144;y+=6)for(let x=(y%4)*3;x<241;x+=17)rect(x,y,14,1,mid);
      for(let x of [71,103,135]){circle(x,132,10,amber);rect(x-10,132,20,15,amber);circle(x+2,134,8,'#181124');rect(x-6,134,16,13,'#181124');}
    }else if(scene==='bridge'){
      pavilion(69,121,42,5);
      path('M-8 132Q49 110 92 134L132 140H-8Z',dark);
      path('M-4 157Q112 70 244 157L244 164H198Q126 87 54 164H-4Z',dark);
      pen('M-4 149Q112 62 244 149',paper,3);
      for(let x=0;x<=22;x++){const t=x/22;rect(x*11,147-172*t*(1-t),2,12,dark);}
      pen('M53 165Q125 224 198 165',mid,2);
    }else if(scene==='roof'){
      for(let x of [30,75,151,194,219]){
        const y=128+random()*12;rect(x-19,y-22,38,34,paper);rect(x-22,y-25,44,5,dark);
        for(let k=-2;k<=2;k++)rect(x+k*6,y-12,3,7,dark);
      }
      pavilion(111,147,98,2);
      path('M0 143Q70 151 170 147L240 145V155H0Z',dark);
    }else if(scene==='light'){
      path('M75 174L146 132L168 133L200 106L240 98V186Z',dark);
      path('M148 137L154 66H177L183 137Z',paper);
      path('M154 75L177 75L178 86H153ZM151 102H180L181 113H150Z',disc);
      rect(149,63,33,5,dark);rect(154,49,22,14,dark);rect(157,51,16,10,amber);
      path('M148 49L165 37L182 49Z',dark);rect(164,29,2,12,dark);
      for(let i=0;i<3;i++)rect(164,79+i*21,4,8,dark);
    }
    if(!town&&scene!=='wall'){
      const x=scene==='light'?56:scene==='bridge'?127:scene==='sail'?130:180,y=scene==='bridge'?192:177;
      c.save();c.translate(x,y);const z=scene==='sail'?1.25:scene==='bridge'?.36:.6;c.scale(z,z);
      path('M-22 1L24 1L17 8H-16Z',dark);line(2,-57,2,3,dark,1.5);
      path('M0 -54Q-9 -26 -23 -3H0Z',paper);path('M5 -42L23 -4H5Z',amber);c.restore();
    }
    path('M-4 174Q18 185 51 191T116 211H-4ZM240 181Q218 192 169 199L147 211H240Z',dark);
    for(let i=0;i<2300;i++){
      const x=random()*236,y=random()*211;
      rect(x,y,random()*1.35,.7,i%3?'#ffffff22':'#00000014');
    }
  }
  function draw(canvas,{name='',first='',image=null},scale=2){
    const s=Math.min(5,Math.max(1,scale));
    canvas.width=W*s;canvas.height=H*s;
    const c=canvas.getContext('2d');
    c.scale(s,s);c.lineJoin='round';c.lineCap='round';
    const {rect,pen,circle,line}=brush(c);
    c.save();c.beginPath();c.rect(18,18,264,312);
    for(let x=24;x<282;x+=12)for(let y of [18,330]){c.moveTo(x+3.6,y);c.arc(x,y,3.6,0,Math.PI*2);}
    for(let y=24;y<330;y+=12)for(let x of [18,282]){c.moveTo(x+3.6,y);c.arc(x,y,3.6,0,Math.PI*2);}
    c.clip('evenodd');
    // Intersect the perforation outline with the sheet, avoiding outside semicircles.
    c.beginPath();c.rect(18,18,264,312);c.clip();
    rect(18,18,264,312,'#fffdf6');
    c.strokeStyle='#251c1e55';c.lineWidth=.8;c.strokeRect(28,28,244,292);
    c.save();c.translate(33,33);c.beginPath();c.rect(0,0,234,210);c.clip();
    if(image?.naturalWidth){
      const iw=image.naturalWidth,ih=image.naturalHeight,z=Math.max(234/iw,210/ih);
      c.drawImage(image,(234-iw*z)/2,(210-ih*z)/2,iw*z,ih*z);
    }else print(c,name);
    const shade=c.createLinearGradient(0,0,0,55);shade.addColorStop(0,'#0004');shade.addColorStop(1,'#0000');rect(0,0,234,55,shade);
    c.fillStyle='#fff'; c.font='600 12px sans-serif';c.fillText('行 笺',10,21);
    c.textAlign='right';c.font='600 9px sans-serif';c.fillText('CITY  POST',224,20);
    c.restore();
    c.fillStyle='#1b1820';c.font='700 29px XJSerif,serif';c.fillText(name||'在路上',42,281,139);
    c.font='bold 12px sans-serif';c.fillText(first?first.replaceAll('-',' . '):'X I N G J I A N',43,305,145);
    c.restore();
    if(first){
      c.save();c.translate(235,266);c.rotate(-.23);c.globalAlpha=.84;
      const ink='#161c2b';
      for(const r of [42,38,26]){c.beginPath();c.arc(0,0,r,0,7);c.lineWidth=r===42?2.3:1;c.strokeStyle=ink;c.stroke();}
      for(let i=0;i<3;i++)pen('M31 '+(i*6-8)+'q7 -3 16 0t15 0',ink,1.5);
      c.textAlign='center';c.fillStyle=ink;c.font='bold 9px sans-serif';c.fillText('行  笺',0,-29);c.fillText('到  访',0,35);
      line(-26,-9,26,-9,ink,1.2);line(-26,9,26,9,ink,1.2);
      c.font='bold 12px monospace';c.fillText(first.slice(5).replace('-','.'),0,4);
      c.font='bold 8px monospace';c.fillText(first.slice(0,4),0,20);circle(0,-17,2.8,ink);c.restore();
    }
  }
  return {draw,theme,hash};
})();
