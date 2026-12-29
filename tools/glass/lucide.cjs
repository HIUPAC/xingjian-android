'use strict';
// Build-time extraction from https://github.com/lucide-icons/lucide.
// Keep the official 24x24 geometry. Normalise the elementary shapes to the
// same stroke-only path for React, local HTML and Android VectorDrawable.
const fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'node_modules/lucide-static');
const nodes=JSON.parse(fs.readFileSync(path.join(dir,'icon-nodes.json'),'utf8'));
const packageInfo=JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'));
const names={
  layers:'layers',swap:'arrow-left-right',locate:'navigation',walk:'person-walking',
  wave:'audio-lines',refresh:'refresh-cw',volume:'volume-2',mute:'volume-x',stop:'square',
  scan:'scan-text',ticket:'ticket',plane:'plane',bed:'bed-double',train:'train-front',
  coin:'coins',external:'external-link',cloud:'cloud-sun',book:'book-open-text',
  leaf:'leaf',bell:'bell',menu:'menu',back:'chevron-left',person:'user-round',mic:'mic',
  send:'arrow-up',minus:'minus',more:'ellipsis',photo:'image',link:'link-horizontal',copy:'copy',
  target:'locate-fixed',scale:'scale',route:'route',map:'map',pin:'map-pin',bag:'luggage',
  settings:'sliders-horizontal',plus:'plus',x:'x',chevron:'chevron-right',down:'chevron-down',
  up:'chevron-up',edit:'square-pen',clock:'clock',date:'calendar-days',paste:'clipboard-paste',
  spark:'sparkles',heart:'heart',check:'check',home:'house',history:'clock-arrow-left',list:'list',
  share:'share',download:'download',delete:'trash',arrow:'arrow-right',search:'search',
  lock:'lock-keyhole',flag:'flag',folder:'folder-open',type:'type',car:'car-front',
  compass:'compass',assistant:'message-circle-more',orders:'tickets',mine:'circle-user-round',
  spin:'loader-circle',loading:'loader',alert:'triangle-exclamation-point',people:'users-round',
  receipt:'receipt-text',money:'wallet',focus:'scan-search',hotel:'hotel',arrowUpRight:'arrow-up-right',
  timer:'alarm-clock',mountain:'mountain-snow',rain:'cloud-rain',calendar:'calendar-check',
  filter:'list-filter',shield:'shield-check',wifi:'wifi',wifiOff:'wifi-off',info:'info',tag:'tag',
  moon:'moon',globe:'globe',power:'plug',note:'notebook-pen',hand:'hand',trainLine:'train-track',
  verified:'badge-check',folderHeart:'folder-heart',imagePlus:'image-plus',bedSingle:'bed-single',
  close:'circle-x',hotelBell:'concierge-bell',key:'key-round',price:'chart-no-axes-column',
  calendarClock:'calendar-clock',utensils:'utensils',planeRise:'plane-takeoff',planeLand:'plane-landing',
  historyList:'list-checks',arrowBack:'arrow-left',start:'circle-dot',powerOn:'unplug',
  arrowDown:'arrow-down',qr:'qr-code',door:'door-open',landmark:'landmark',mapPin:'map-pin-check',
  paragraph:'text-align-start',currency:'banknote',snow:'snowflake',message:'messages-square',
  camera:'camera',fileText:'file-text',table:'table-properties',invoice:'file-spreadsheet',eraser:'eraser',
  cardPay:'credit-card',basket:'shopping-bag',drama:'drama',receiptPlus:'receipt-cent',
  mail:'mail',bellRing:'bell-ring',dot:'dot',sun:'sun',backpack:'backpack',folderPlus:'folder-plus',keyboard:'keyboard',
};
const num=n=>+Number(n).toFixed(5);
function shape([tag,a]){
  // A <=1 radius dot is already filled by the 2 unit round stroke.
  if((a.fill&&!(tag==='circle'&&+a.r<=1&&a.fill==='currentColor'))||a.stroke||a.transform)throw Error('Unexpected style: '+tag);
  if(tag==='path')return a.d.startsWith('m')?'M0 0'+a.d:a.d;
  const x=+a.x,y=+a.y,w=+a.width,h=+a.height;
  if(tag==='line')return `M${a.x1} ${a.y1}L${a.x2} ${a.y2}`;
  if(tag==='circle'||tag==='ellipse'){
    const r=+(a.r||a.rx),s=+(a.r||a.ry);
    const arc=`a${r} ${s} 0 1 0 `;
    return `M${num(+a.cx+r)} ${a.cy}${arc}${num(-r*2)} 0${arc}${num(r*2)} 0Z`;
  }
  if(tag==='rect'){
    const r=Math.min(+(a.rx||a.ry||0),w/2),s=Math.min(+(a.ry||a.rx||0),h/2);
    if(!r||!s)return `M${x} ${y}h${w}v${h}h-${w}Z`;
    const arc=`a${r} ${s} 0 0 1 `;
    return `M${x+r} ${y}H${num(x+w-r)}${arc}${r} ${s}V${num(y+h-s)}${arc}-${r} ${s}H${x+r}${arc}-${r} -${s}V${y+s}${arc}${r} -${s}Z`;
  }
  if(tag==='polyline'||tag==='polygon')return 'M'+a.points+(tag==='polygon'?'Z':'');
  throw Error('Unexpected node: '+tag);
}
const paths={};
for(const [key,name]of Object.entries(names)){
  if(!nodes[name])throw Error('Missing Lucide icon '+name);
  const d=nodes[name].map(shape).join('');
  if(/[^a-zA-Z0-9 .,\-]/.test(d)||d.includes('NaN'))throw Error('Invalid path: '+name);
  paths[key]=d;
}
const render=String.raw`
const icon=(name,size=21)=>{
  if(!Object.hasOwn(LucideD,name))name='info';
  const spinner=name==='spin'||name==='loading';
  return '<svg class="ico" data-lucide="'+LucideName[name]+'" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"'+(spinner?' data-glass-spin=""':'')+'><path d="'+LucideD[name]+'"/></svg>';
};
`.replace('Object.hasOwn(LucideD,name)','Object.prototype.hasOwnProperty.call(LucideD,name)');
const js=`'use strict';\n// Generated by tools/glass/lucide.cjs. Lucide ${packageInfo.version} · ISC / MIT · glass-notices.txt\nconst LucideName=Object.freeze(${JSON.stringify(names,null,2)});\nconst LucideD=Object.freeze(${JSON.stringify(paths,null,2)});\n${render}`;
fs.writeFileSync(path.join(__dirname,'../../app/src/main/assets/icons.js'),js);
for(const key of ['back','x','external','search','refresh','copy','bellRing']){
  const xml=`<?xml version="1.0" encoding="utf-8"?>
<!-- Lucide ${names[key]} v${packageInfo.version} · ISC/MIT · see assets/glass-notices.txt -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="20dp" android:height="20dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="@android:color/transparent" android:strokeColor="#FF1D1D1D"
        android:strokeWidth="2" android:strokeLineCap="round" android:strokeLineJoin="round"
        android:pathData="${paths[key]}"/>
</vector>
`;
  fs.writeFileSync(path.join(__dirname,'../../app/src/main/res/drawable/lucide_'+key.toLowerCase()+'.xml'),xml);
}
module.exports={paths,names};
