'use strict';
// Physical features and city centres only. Coordinates stay on the phone.
// The camera uses wrapped Mercator coordinates (degrees, north positive).
const TravelMap=(()=>{
  const atlas=typeof TrailCities!=='undefined'?TrailCities:require('./trailcities.js');
  const earth=typeof TrailEarth!=='undefined'?TrailEarth:require('./trailearth.js');
  const book=typeof Passport!=='undefined'?Passport:require('./passport.js');
  const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),wrap=x=>((x+180)%360+360)%360-180;
  const north=y=>Math.asinh(Math.tan(clamp(y,-84,84)*Math.PI/180))*180/Math.PI;
  const latitude=v=>Math.atan(Math.sinh(v*Math.PI/180))*180/Math.PI;
  const primary=new Map(),aliases=new Map();
  const districts=typeof Regions!=='undefined'?Regions:require('./regions.js');
  function prepare(){
    if(primary.size)return;
    const add=(s,r)=>{
      const k=book.key(s);if(!k)return;
      if(!aliases.has(k)||aliases.get(k)===r)aliases.set(k,r);
      else aliases.set(k,null);
    };
    for(const r of atlas){
      const k=book.key(r[0]);if(!primary.has(k))primary.set(k,r);
      for(const s of r[3].split('|'))add(s,r);
    }
    for(const [key,value] of [['NYC','纽约'],['New York','纽约'],['New York City','纽约'],['Hong Kong','香港'],['Macau','澳门'],
      ['Xian','西安'],["Xi'an",'西安'],['Xi’an','西安'],['Macao','澳门'],['香港特别行政区','香港'],['澳门特别行政区','澳门'],['吉隆坡市','吉隆坡']]){
      const found=primary.get(book.key(value));if(found)aliases.set(book.key(key),found);
    }
  }
  function lookup(name){
    prepare();
    const k=book.key(name);
    if(primary.has(k))return primary.get(k);
    if(aliases.get(k))return aliases.get(k);
    if(/[\u3400-\u9fff]/.test(k)){
      const label=book.key(districts.townName(name));
      if(label)return primary.get(label)||aliases.get(label)||null;
    }
    return null;
  }
  const canonical=name=>book.key(lookup(name)?.[0]||name);
  function point(group){
    const row=book.pin(group.anchor)?['',group.anchor[0]/10,group.anchor[1]/10]:lookup(group.name);
    return row?{name:group.name,key:group.key,x:row[1],y:north(row[2])}:null;
  }
  function fit(points,w,h,pad=38){
    if(!points.length)return {x:108,y:north(32),s:Math.min(w/49,h/35)};
    const xs=points.map(p=>p.x).sort((x,y)=>x-y),ys=points.map(p=>p.y);
    let gap=0,left=0;
    for(let i=0;i<xs.length;i++){
      const d=(xs[i+1]??xs[0]+360)-xs[i];
      if(d>gap){gap=d;left=xs[i+1]??xs[0];}
    }
    const dx=360-gap,top=Math.max(...ys),bottom=Math.min(...ys);
    const s=Math.min(Math.max(1,w-2*pad)/Math.max(dx,.35),Math.max(1,h-2*pad)/Math.max(top-bottom,.35),w/(points.length>1?1.6:18));
    return {x:wrap(left+dx/2),y:(top+bottom)/2,s};
  }
  function project(p,view,w,h){
    return [w/2+wrap(p.x-view.x)*view.s,h/2+(view.y-p.y)*view.s];
  }
  // Cache projected latitudes lazily. Repainting a zoom gesture shouldn't repeat
  // trigonometry for every river bend or every reference label.
  const projected=new WeakMap();
  let refs;
  function latitudes(ps){
    let saved=projected.get(ps);
    if(!saved){
      saved=new Float64Array(ps.length/2);
      for(let n=0;n<ps.length;n+=2)saved[n/2]=north(ps[n+1]/1000);
      projected.set(ps,saved);
    }
    return saved;
  }
  // Keep native paths close to the actual viewport. Merely clipping the final
  // canvas still leaves continent-sized paths for Android's renderer to tessellate.
  // Intersect each contour with the four half-planes; discarding outside vertices
  // would erase the land when the entire screen is inland.
  function trimRing(p,axis,bound,less){
    if(p.length<6)return [];
    const out=[];
    let x=p[p.length-2],y=p[p.length-1],u=axis?y:x,inside=less?u<=bound:u>=bound;
    for(let i=0;i<p.length;i+=2){
      const a=p[i],b=p[i+1],v=axis?b:a,keep=less?v<=bound:v>=bound;
      if(inside!==keep){
        const t=(bound-u)/(v-u);
        if(axis)out.push(x+(a-x)*t,bound);
        else out.push(bound,y+(b-y)*t);
      }
      if(keep)out.push(a,b);
      x=a;y=b;u=v;inside=keep;
    }
    return out;
  }
  function shape(path,p,w,h,pad,closed){
    const l=-pad,r=w+pad,t=-pad,b=h+pad;
    if(closed){
      p=trimRing(trimRing(p,0,l,false),0,r,true);
      p=trimRing(trimRing(p,1,t,false),1,b,true);
      if(p.length<6)return;
      path.moveTo(p[0],p[1]);
      for(let i=2;i<p.length;i+=2)path.lineTo(p[i],p[i+1]);
      path.closePath();
      return;
    }
    // Open rivers must not acquire closing edges when they leave and re-enter.
    let connected=false;
    for(let i=2;i<p.length;i+=2){
      const x=p[i-2],y=p[i-1],dx=p[i]-x,dy=p[i+1]-y;
      let a=0,z=1;
      if(dx){a=Math.max(a,((dx>0?l:r)-x)/dx);z=Math.min(z,((dx>0?r:l)-x)/dx);}
      else if(x<l||x>r){connected=false;continue;}
      if(dy){a=Math.max(a,((dy>0?t:b)-y)/dy);z=Math.min(z,((dy>0?b:t)-y)/dy);}
      else if(y<t||y>b){connected=false;continue;}
      if(a>=z){connected=false;continue;}
      if(!connected||a>0)path.moveTo(x+a*dx,y+a*dy);
      path.lineTo(x+z*dx,y+z*dy);
      connected=z===1;
    }
  }
  let tile;
  function paper(c,scale,dx,dy){
    // Paint the dotted paper in ONE operation. A clip around thousands of
    // fillRects can replay the full coastline for every dot on older WebViews.
    if(typeof DOMMatrix==='undefined'||!c.createPattern)return '#fff';
    if(!tile){
      tile=document.createElement('canvas');tile.width=tile.height=12;
      const pen=tile.getContext('2d');
      pen.fillStyle='#fff';pen.fillRect(0,0,12,12);
      pen.fillStyle='#e4e4e4';pen.fillRect(0,0,2,2);
    }
    const pattern=c.createPattern(tile,'repeat'),pitch=6*scale;
    if(!pattern?.setTransform)return '#fff';
    pattern.setTransform(new DOMMatrix([scale/2,0,0,scale/2,dx%pitch,dy%pitch]));
    return pattern;
  }
  function backdrop(c,w,h,cam,points=[],scale=1){
    const {s,x,y}=cam;
    const xx=dx=>w/2+(dx-x)*s,yy=dy=>h/2+(y-north(dy))*s;
    const land=new Path2D(),water=new Path2D(),line=new Path2D();
    const minY=latitude(y-h/(2*s)),maxY=latitude(y+h/(2*s));
    for(const [src,target,closed] of [[earth.land,land,true],[earth.lakes,water,true],[earth.rivers,line,false]]){
      for(const [x0,y0,x1,y1,ps] of src){
        if(y0>maxY*1000||y1<minY*1000||Math.max(x1-x0,y1-y0)*s<650)continue;
        for(const dx of [-360,0,360]){
          if(xx(x0/1000+dx)>w+2||xx(x1/1000+dx)<-2)continue;
          const band=latitudes(ps),p=[];
          let prevX,prevY;
          for(let n=0;n<ps.length;n+=2){
            const u=xx(ps[n]/1000+dx),v=h/2+(y-band[n/2])*s;
            if(n>0&&Math.abs(u-prevX)+Math.abs(v-prevY)<.65)continue;
            p.push(u,v);
            prevX=u;prevY=v;
          }
          shape(target,p,w,h,8*scale,closed);
        }
      }
    }
    c.save();c.beginPath();c.rect(0,0,w,h);c.clip();
    c.fillStyle='#e7e7e7';c.fillRect(0,0,w,h);
    c.fillStyle=paper(c,scale,xx(0),yy(0));c.fill(land);
    c.fillStyle='#e7e7e7';c.fill(water);
    c.lineWidth=.72*scale;c.strokeStyle='rgba(0,0,0,.23)';c.stroke(land);
    c.strokeStyle='rgba(0,0,0,.16)';c.lineWidth=clamp(s/(27*scale),.75,2.5)*scale;c.stroke(line);
    // A few reference labels are not badges. Only the entries in the journal get ink pins.
    const busy=points.map(p=>project(p,cam,w,h));
    if(scale===1){
      c.textAlign='center';c.textBaseline='middle';c.font='11px sans-serif';c.fillStyle='rgba(0,0,0,.5)';
      const prominent=new Set(['北京','天津','南京','上海','大连','广州','香港','台北','西安','济南','武汉','重庆','成都','昆明','长沙','杭州','福州','青岛','银川','哈尔滨','乌鲁木齐','深圳','郑州','西宁','拉萨','海口','伦敦','纽约','东京','新加坡','巴黎','首尔','悉尼','开罗','曼谷','多伦多']);
      const labels=[];
      refs??=atlas.filter(r=>r[0].length<=8).map(r=>({name:r[0],x:r[1],y:north(r[2]),major:prominent.has(r[0])}));
      for(const r of refs){
        if((!r.major&&s<12)||Math.abs(r.y-y)*s>h/2)continue;
        const [u,v]=project(r,cam,w,h);
        if(u<21||u>w-30||v<14||v>h-16||busy.some(([i,j])=>Math.abs(u-i)<56&&Math.abs(v-j)<54))continue;
        labels.push([r.major?0:1,u,v,r.name]);
      }
      const printed=[];
      for(const [,u,v,t] of labels.sort((a,b)=>a[0]-b[0])){
        if(printed.some(([i,j])=>Math.abs(u-i)<68&&Math.abs(v-j)<42))continue;
        c.fillText(t,u,v,60);printed.push([u,v]);if(printed.length>=24)break;
      }
    }
    c.restore();
  }
  function clusters(points,cam,w,h){
    const out=[];
    for(const p of points){
      const [x,y]=project(p,cam,w,h);
      if(x<0||y<0||x>w||y>h)continue;
      const target=out.find(g=>Math.abs(g.x-x)<71&&Math.abs(g.y-y)<53);
      if(target)target.items.push(p);else out.push({x,y,items:[p]});
    }
    return out;
  }
  const cameraAt=(cam,from,to,w,h,ratio=1)=>{
    const s=clamp(cam.s*ratio,w/370,Math.max(w,h)*6);
    return {x:wrap(cam.x+(from.x-w/2)/cam.s-(to.x-w/2)/s),
      y:clamp(cam.y-(from.y-h/2)/cam.s+(to.y-h/2)/s,-north(84),north(84)),s};
  };
  function attach(root,points,prior,onChange,picking=false){
    const canvas=root.querySelector('canvas'),markers=root.querySelector('.trailMarkers');
    const fingers=new Map();
    let w,h,cam=prior,frame=0,waiting=false,dead=false,markup='',selected=false;
    const draw=()=>{
      frame=0;
      if(dead||!root.isConnected||w<1||h<1)return;
      const c=canvas.getContext('2d');
      c.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
      backdrop(c,w,h,cam,points);
      const groups=picking?[]:clusters(points,cam,w,h);
      // Keep zoom controls off the city's hit target, especially on narrow screens.
      const occupied=groups.some(g=>g.x>w-87&&g.y>h-184),above=groups.some(g=>g.x>w-87&&g.y<165);
      if(!waiting){
        root.classList.toggle('controlNorth',occupied&&!above);
        root.classList.toggle('controlWest',occupied&&above&&!groups.some(g=>g.x<87&&g.y>h-184));
      }
      const html=groups.map(g=>{
        const p=g.items[0],n=g.items.length;
        const title=n===1?'打开'+p.name+'的城市记忆':'查看相近的 '+n+' 座城市';
        return btn(n===1?'postView':'trailGroup',`<i>${n>1?n:''}</i><span>${hText(n===1?p.name:p.name+' 等')}</span>`,
          '','trailMark'+(n>1?' packed':''),p.key,title);
      }).join('');
      if(html!==markup){markers.innerHTML=html;markup=html;}
      // Position through style properties (inline style attributes are disallowed by CSP).
      const nodes=markers.querySelectorAll('button');
      if(nodes.length)groups.forEach((g,n)=>{
        nodes[n].style.left=clamp(g.x,34,w-34)+'px';
        nodes[n].style.top=clamp(g.y,18,h-48)+'px';
      });
      onChange({...cam},[Math.round(cam.x*10),Math.round(latitude(cam.y)*10)],selected);
    };
    function hText(value){return String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
    const paints=()=>{if(!frame&&!dead)frame=requestAnimationFrame(draw);};
    const size=()=>{
      const a=root.clientWidth,b=root.clientHeight;
      if(a<1||b<1||dead||a===w&&b===h)return;
      w=a;h=b;
      const ratio=Math.min(2,devicePixelRatio||1);
      canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
      if(!cam)cam=fit(points,w,h,Math.min(64,w*.18));
      paints();
    };
    const observer=new ResizeObserver(size);observer.observe(root);size();
    const centre=()=>({x:w/2,y:h/2});
    const frameOf=()=>{
      const [a,b]=[...fingers.values()];
      return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(b.x-a.x,b.y-a.y)}:a;
    };
    function pointOf(e){const r=root.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
    root.onpointerdown=e=>{
      if(e.target.closest('button')||fingers.size>=2||!cam)return;
      root.setPointerCapture(e.pointerId);fingers.set(e.pointerId,pointOf(e));
      waiting=true;root.classList.add('isPanning');
    };
    root.onpointermove=e=>{
      if(!fingers.has(e.pointerId))return;
      const first=frameOf();fingers.set(e.pointerId,pointOf(e));const now=frameOf();
      if(now.x!==first.x||now.y!==first.y)selected=true;
      cam=cameraAt(cam,first,now,w,h,first.d&&now.d?now.d/first.d:1);
      paints();
    };
    root.onpointercancel=root.onlostpointercapture=root.onpointerup=e=>{
      fingers.delete(e.pointerId);waiting=fingers.size>0;
      if(!waiting){root.classList.remove('isPanning');paints();}
    };
    root.onwheel=e=>{
      if(!cam||waiting)return;
      e.preventDefault();const target=pointOf(e);
      cam=cameraAt(cam,target,target,w,h,e.deltaY>0 ? .67 : 1.5);paints();
    };
    return {
      destroy(){dead=true;cancelAnimationFrame(frame);observer.disconnect();},
      zoom(ratio){if(!cam)return;cam=ratio?cameraAt(cam,centre(),centre(),w,h,ratio):fit(points,w,h,Math.min(64,w*.18));paints();},
      focus(lng,lat){selected=true;cam={x:lng,y:north(lat),s:w/6};paints();},
      frame(keys){
        const chosen=points.filter(p=>keys.has(p.key));
        if(!chosen.length)return;
        cam=fit(chosen,w,h,Math.min(65,w*.19));paints();
      },
      near(key){
        const group=clusters(points,cam,w,h).find(t=>t.items[0].key===key);if(!group)return [];
        return group.items;
      },
    };
  }
  return {point,canonical,lookup,fit,project,north,latitude,backdrop,clusters,cameraAt,attach};
})();
if(typeof module!=='undefined')module.exports=TravelMap;
