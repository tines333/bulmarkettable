/* BulMarket Table – „живо небе“: облаци, слънце, луна и звезди, дъжд, гръмотевици, сняг и мъгла.
   Рисува се на <canvas> в зелената лента (по цялата страница – само с ?fx=page).
   Никога под текст: местата с текст, карти и снимки се изрязват с мек ръб (маска), а облаците и
   слънцето се слагат само там, където се побират изцяло. Проба: ?wx=rain|storm|snow|clear|partly|cloudy|fog|night,
   само в лентата: ?fx=band */
(function(){
const Q=new URLSearchParams(location.search);
const PAGE=Q.get('fx')==='page'; // по цялата страница – само за проба (?fx=page); по подразбиране само в лентата
const CALM=matchMedia('(prefers-reduced-motion: reduce)').matches;
const DPR=Math.min(2,window.devicePixelRatio||1);
const R=(a,b)=>a+Math.random()*(b-a);
const TAU=Math.PI*2;

/* ---------- заети места ---------- */
function textRects(root){
  const out=[],rg=document.createRange();
  const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.nodeValue.trim()?1:2});
  while(w.nextNode()){
    const p=w.currentNode.parentElement;
    if(!p||p.closest('canvas,script,style,[hidden]'))continue;
    rg.selectNodeContents(w.currentNode);
    for(const r of rg.getClientRects())if(r.width&&r.height)out.push(r);
  }
  return out;
}
function boxRects(root,sel){const o=[];root.querySelectorAll(sel).forEach(e=>{const r=e.getBoundingClientRect();if(r.width&&r.height)o.push(r)});return o}

/* ---------- облак: всеки е различен (меки кълбета, светъл връх, по-тъмна и плоска основа) ---------- */
function cloudSprite(w,h,tone){
  const c=document.createElement('canvas');c.width=Math.ceil(w*DPR);c.height=Math.ceil(h*DPR);
  const g=c.getContext('2d');g.scale(DPR,DPR);
  const base=h*R(.66,.74),n=22+(w/8|0);
  const light=tone==='light';
  for(let i=0;i<n;i++){
    const t=Math.pow(Math.random(),.9),x=w*(.1+.8*t),edge=1-Math.abs(t-.5)*2;
    const r=h*(.12+.22*edge*Math.random()+.07*Math.random()+.05);
    const y=base-r*R(.25,1.05)*(.45+edge*.75);
    const gr=g.createRadialGradient(x-r*.3,y-r*.4,r*.05,x,y,r);
    if(light){gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.55,'rgba(250,251,252,.85)');gr.addColorStop(.8,'rgba(244,247,249,.4)');gr.addColorStop(1,'rgba(240,244,246,0)')}
    else{gr.addColorStop(0,'rgba(255,255,255,.95)');gr.addColorStop(.45,'rgba(232,236,240,.6)');gr.addColorStop(1,'rgba(214,221,228,0)')}
    g.fillStyle=gr;g.beginPath();g.arc(x,y,r,0,TAU);g.fill();
  }
  // сянка отдолу
  g.globalCompositeOperation='source-atop';
  const sh=g.createLinearGradient(0,base-h*.55,0,base+h*.05);
  sh.addColorStop(0,'rgba(255,255,255,0)');
  sh.addColorStop(.65,light?'rgba(150,165,175,.16)':'rgba(120,135,150,.3)');
  sh.addColorStop(1,light?'rgba(120,138,148,.3)':'rgba(95,110,125,.5)');
  g.fillStyle=sh;g.fillRect(0,0,w,h);
  // мека плоска основа
  g.globalCompositeOperation='destination-out';
  const fb=g.createLinearGradient(0,base-h*.04,0,base+h*.16);
  fb.addColorStop(0,'rgba(0,0,0,0)');fb.addColorStop(1,'rgba(0,0,0,1)');
  g.fillStyle=fb;g.fillRect(0,base-h*.04,w,h);
  return c;
}
function moonSprite(r){ // сърп с мек ръб и леки „морета“
  const S=Math.ceil(r*2*DPR),c=document.createElement('canvas');c.width=c.height=S;
  const g=c.getContext('2d');g.scale(DPR,DPR);
  let gr=g.createRadialGradient(r*.7,r*.7,0,r,r,r);gr.addColorStop(0,'rgba(255,252,238,1)');gr.addColorStop(1,'rgba(226,226,206,.95)');
  g.fillStyle=gr;g.beginPath();g.arc(r,r,r,0,TAU);g.fill();
  g.fillStyle='rgba(190,190,170,.25)';for(const [a,b,q] of [[.7,.8,.22],[1.05,1.25,.16],[.85,1.3,.1]]){g.beginPath();g.arc(r*a,r*b,r*q,0,TAU);g.fill()}
  g.globalCompositeOperation='destination-out';
  gr=g.createRadialGradient(r*1.5,r*.8,r*.7,r*1.5,r*.8,r*1.02);gr.addColorStop(0,'rgba(0,0,0,1)');gr.addColorStop(1,'rgba(0,0,0,0)');
  g.fillStyle=gr;g.beginPath();g.arc(r*1.5,r*.8,r*1.02,0,TAU);g.fill();
  return c;
}
function dotSprite(rgb){
  const c=document.createElement('canvas');c.width=c.height=32;
  const g=c.getContext('2d'),gr=g.createRadialGradient(16,16,0,16,16,16);
  gr.addColorStop(0,`rgba(${rgb},1)`);gr.addColorStop(.4,`rgba(${rgb},.75)`);gr.addColorStop(1,`rgba(${rgb},0)`);
  g.fillStyle=gr;g.fillRect(0,0,32,32);return c;
}
function fogSprite(rgb){
  const c=document.createElement('canvas');c.width=256;c.height=96;
  const g=c.getContext('2d');g.scale(1,96/256);
  const gr=g.createRadialGradient(128,128,0,128,128,128);
  gr.addColorStop(0,`rgba(${rgb},.9)`);gr.addColorStop(.5,`rgba(${rgb},.4)`);gr.addColorStop(1,`rgba(${rgb},0)`);
  g.fillStyle=gr;g.fillRect(0,0,256,256);return c;
}

/* ---------- един слой небе ---------- */
function Layer(o){
  // o: {host, fixed, tone:'light'|'soft', sky (слънце/луна/звезди), obstacles(): [{r,hard}], area(): DOMRect-like в координатите на страницата}
  const cv=document.createElement('canvas');cv.className='sky '+(o.fixed?'sky-page':'sky-band');cv.setAttribute('aria-hidden','true');
  o.host.prepend(cv);
  const g=cv.getContext('2d');
  const mask=document.createElement('canvas'),mg=mask.getContext('2d');
  const L={cv,g,W:0,H:0,obs:[],clouds:[],drops:[],flakes:[],fogs:[],stars:[],sun:null,moon:null,flash:0,nextFlash:0,k:null};

  L.resize=function(){
    if(!o.fixed)return;
    L.H=innerHeight;cv.height=L.H*DPR|0;cv.style.height=L.H+'px';mask.height=L.H;L.remask();
  };
  L.layout=function(k){
    L.k=k;
    const W=o.fixed?document.documentElement.clientWidth:o.host.clientWidth,H=o.fixed?innerHeight:o.host.clientHeight;
    L.W=W;L.H=H;cv.width=W*DPR|0;cv.height=H*DPR|0;cv.style.width=W+'px';cv.style.height=H+'px';
    mask.width=W;mask.height=H;
    // заети места в „света“ на слоя: лентата – спрямо лентата, страницата – спрямо документа
    const ox=o.fixed?-scrollX:o.host.getBoundingClientRect().left,oy=o.fixed?-scrollY:o.host.getBoundingClientRect().top;
    L.ox=ox;L.oy=oy;
    L.obs=o.obstacles().map(({r,hard})=>({x1:r.left-ox,y1:r.top-oy,x2:r.right-ox,y2:r.bottom-oy,hard}));
    const world=o.fixed?{W:document.documentElement.scrollWidth,H:o.pageH()}:{W,H};
    L.world=world;
    const P=20,O=L.obs.map(b=>({x1:b.x1-P,y1:b.y1-P,x2:b.x2+P,y2:b.y2+P}));
    const placed=[];
    const hit=(x1,y1,x2,y2,A)=>A.some(b=>x1<b.x2&&x2>b.x1&&y1<b.y2&&y2>b.y1);
    const spot=(w,h,y0,y1,x0=0,x1=world.W)=>{
      for(let i=0;i<600;i++){
        const x=x0+Math.random()*Math.max(1,x1-x0-w),y=y0+Math.random()*Math.max(0,y1-y0);
        if(!hit(x,y,x+w,y+h,O)&&!hit(x-10,y-10,x+w+10,y+h+10,placed)){placed.push({x1:x,y1:y,x2:x+w,y2:y+h});return[x,y]}
      }
      return null;
    };
    L.sun=L.moon=null;L.stars=[];L.clouds=[];L.fogs=[];
    const many=['cloudy','fog','rain','snow','storm'].includes(k);
    if(o.sky&&(k==='clear'||k==='partly')){
      for(const r of [46,38,30,24,18]){const p=spot(r*4.4,r*4.4,-r*2.2,world.H-r*2.2);if(p){L.sun={x:p[0]+r*2.2,y:p[1]+r*2.2,r};break}}
    }
    if(o.sky&&k==='night'){
      for(const r of [22,17,13]){const p=spot(r*3,r*3,-r,world.H-r*2);if(p){L.moon={x:p[0]+r*1.5,y:p[1]+r*1.5,r,img:moonSprite(r)};break}}
      for(let i=0;i<world.W*world.H/1800&&L.stars.length<140;i++){const p=spot(4,4,0,world.H-4);if(p){placed.pop();L.stars.push({x:p[0]+2,y:p[1]+2,r:R(.4,1.3),ph:R(0,TAU),sp:R(.6,2)})}}
    }
    const nCl=k==='partly'?(o.fixed?3:2):k==='clear'||k==='night'?0:many?(o.fixed?Math.min(10,Math.round(world.W*world.H/200000)):5):0;
    for(let i=0;i<nCl;i++){
      for(const w of o.fixed?[R(220,320),200,170,140,110]:[R(170,240),150,120,95,75]){
        const h=w*R(.5,.62),p=spot(w,h,-h*.25,world.H-h*.75);
        if(p){L.clouds.push({x:p[0],y:p[1],w,h,img:cloudSprite(w,h,o.tone),a:o.tone==='light'?R(.94,1):R(.55,.8)*(k==='rain'||k==='storm'?1.1:1),ph:R(0,TAU),sp:R(.03,.07)});break}
      }
    }
    if(k==='fog'){const fs=fogSprite(o.tone==='light'?'235,240,240':'170,180,185');for(let i=0;i<(o.fixed?6:4);i++)L.fogs.push({img:fs,x:R(-200,W),y:R(0,H),w:R(380,700),h:R(90,170),v:R(6,16)*(Math.random()<.5?-1:1),a:R(.18,.32)})}
    // дъжд / сняг (в координатите на екрана на слоя)
    const area=W*H;
    const rain=k==='rain'||k==='storm',snow=k==='snow';
    L.drops=[];L.flakes=[];
    if(rain&&!CALM){const n=Math.min(o.fixed?420:300,Math.round(area/(k==='storm'?(o.fixed?2600:450):(o.fixed?3800:700))));for(let i=0;i<n;i++)L.drops.push(newDrop(true))}
    if(snow){const n=Math.min(o.fixed?260:160,Math.round(area/(o.fixed?6000:1000)));for(let i=0;i<n;i++)L.flakes.push(newFlake(true))}
    L.dot=dotSprite(o.tone==='light'?'255,255,255':'150,168,184');
    L.remask();
  };
  function newDrop(any){const z=Math.random();return{x:R(-40,L.W+40),y:any?R(-30,L.H):R(-60,-20),z,len:8+z*16,sp:520+z*620,w:.5+z*.9,a:(o.tone==='light'?.18:.22)+z*.32}}
  function newFlake(any){const z=Math.random();return{x:R(0,L.W),y:any?R(-10,L.H):-10,z,r:1+z*2.6,sp:18+z*42,ph:R(0,TAU),am:R(8,26),a:.35+z*.55}}

  /* маска: изрязва текст, карти и снимки с мек ръб (за страницата – само видимото, при всяко превъртане) */
  L.remask=function(){
    const sx=o.fixed?scrollX:0,sy=o.fixed?scrollY:0;
    mg.setTransform(1,0,0,1,0,0);mg.clearRect(0,0,L.W,L.H);
    mg.fillStyle='#000';mg.shadowColor='#000';mg.shadowBlur=16;mg.shadowOffsetX=10000;
    for(const b of L.obs){
      const x1=b.x1-sx,y1=b.y1-sy,x2=b.x2-sx,y2=b.y2-sy;
      if(x2<-40||y2<-40||x1>L.W+40||y1>L.H+40)continue;
      if(b.hard){mg.save();mg.shadowBlur=0;mg.shadowOffsetX=0;mg.fillRect(x1,y1,x2-x1,y2-y1);mg.restore();continue}
      mg.fillRect(x1-12-10000,y1-12,x2-x1+24,y2-y1+24);           // мек ръб около
      mg.save();mg.shadowBlur=0;mg.shadowOffsetX=0;mg.fillRect(x1-4,y1-4,x2-x1+8,y2-y1+8);mg.restore(); // под самия текст – нищо
    }
  };

  L.frame=function(t,dt){
    const W=L.W,H=L.H,k=L.k,sx=o.fixed?scrollX:0,sy=o.fixed?scrollY:0;
    g.setTransform(DPR,0,0,DPR,0,0);g.clearRect(0,0,W,H);
    g.globalCompositeOperation='source-over';
    // звезди
    for(const s of L.stars){const a=.35+.45*Math.sin(t*s.sp+s.ph);g.globalAlpha=Math.max(0,a);g.drawImage(L.dot,s.x-sx-s.r*2,s.y-sy-s.r*2,s.r*4,s.r*4)}
    g.globalAlpha=1;
    // слънце
    if(L.sun){
      const {r}=L.sun,x=L.sun.x-sx,y=L.sun.y-sy;
      g.save();g.globalCompositeOperation='lighter';
      let gr=g.createRadialGradient(x,y,0,x,y,r*4.2);
      gr.addColorStop(0,'rgba(255,230,165,.6)');gr.addColorStop(.22,'rgba(255,208,135,.22)');gr.addColorStop(1,'rgba(255,190,110,0)');
      g.fillStyle=gr;g.beginPath();g.arc(x,y,r*4.2,0,TAU);g.fill();
      g.translate(x,y);g.rotate(t*.015);
      for(let i=0;i<14;i++){
        g.rotate(TAU/14);
        const len=r*(2.2+.5*Math.sin(t*.7+i*1.7)),lg=g.createLinearGradient(0,0,len,0);
        lg.addColorStop(0,'rgba(255,234,175,.34)');lg.addColorStop(1,'rgba(255,232,170,0)');
        g.fillStyle=lg;g.beginPath();g.moveTo(r*.6,-r*.09);g.lineTo(len,0);g.lineTo(r*.6,r*.09);g.fill();
      }
      gr=g.createRadialGradient(0,0,0,0,0,r);
      gr.addColorStop(0,'rgba(255,254,245,1)');gr.addColorStop(.55,'rgba(255,242,195,.95)');gr.addColorStop(.85,'rgba(255,222,150,.35)');gr.addColorStop(1,'rgba(255,215,140,0)');
      g.fillStyle=gr;g.beginPath();g.arc(0,0,r,0,TAU);g.fill();
      g.restore();
    }
    // луна
    if(L.moon){
      const {r}=L.moon,x=L.moon.x-sx,y=L.moon.y-sy;
      g.save();
      let gr=g.createRadialGradient(x,y,r*.8,x,y,r*3.2);gr.addColorStop(0,'rgba(240,240,220,.18)');gr.addColorStop(1,'rgba(240,240,220,0)');
      g.fillStyle=gr;g.beginPath();g.arc(x,y,r*3.2,0,TAU);g.fill();
      g.drawImage(L.moon.img,x-r,y-r,r*2,r*2);
      g.restore();
    }
    // мъгла
    for(const f of L.fogs){f.x+=f.v*dt;if(f.x>W+50)f.x=-f.w;if(f.x<-f.w-50)f.x=W;g.globalAlpha=f.a;g.drawImage(f.img,f.x,f.y-f.h/2,f.w,f.h)}
    // облаци
    for(const c of L.clouds){
      const x=c.x-sx+Math.sin(t*c.sp+c.ph)*8,y=c.y-sy;
      if(y>H||y+c.h<0)continue;
      g.globalAlpha=Math.min(1,c.a);g.drawImage(c.img,x,y,c.w,c.h);
    }
    g.globalAlpha=1;
    // дъжд
    if(L.drops.length){
      const wind=k==='storm'?.22:.12;g.lineCap='round';
      g.strokeStyle=o.tone==='light'?'rgb(225,236,240)':'rgb(110,130,150)';
      for(const d of L.drops){
        d.y+=d.sp*dt;d.x-=d.sp*wind*dt;
        if(d.y>H+20||d.x<-40){Object.assign(d,newDrop(false))}
        g.globalAlpha=d.a;g.lineWidth=d.w;g.beginPath();g.moveTo(d.x,d.y);g.lineTo(d.x+d.len*wind,d.y-d.len);g.stroke();
      }
      g.globalAlpha=1;
    }
    // сняг
    for(const f of L.flakes){
      f.y+=f.sp*dt;f.ph+=dt*(.6+f.z);
      if(f.y>H+10){Object.assign(f,newFlake(false))}
      const x=f.x+Math.sin(f.ph)*f.am;g.globalAlpha=f.a;g.drawImage(L.dot,x-f.r*2,f.y-f.r*2,f.r*4,f.r*4);
    }
    g.globalAlpha=1;
    // светкавица
    if(k==='storm'&&o.sky&&!CALM){
      if(t>L.nextFlash){L.flash=1;L.nextFlash=t+R(5,13)}
      if(L.flash>0){g.fillStyle=`rgba(235,240,255,${(.22*L.flash*(Math.random()*.4+.6)).toFixed(3)})`;g.fillRect(0,0,W,H);L.flash-=dt*3.2}
    }
    // изрязване на текста и картите
    g.globalCompositeOperation='destination-out';g.setTransform(1,0,0,1,0,0);
    g.drawImage(mask,0,0,cv.width,cv.height);
    g.globalCompositeOperation='source-over';
  };
  return L;
}

/* ---------- двата слоя и цикълът ---------- */
let layers=[],K=null,last=0,raf=0;
function build(){
  if(!K)return;
  const wx=document.querySelector('.wx');
  if(!layers.length){
    if(wx)layers.push(Layer({host:wx,fixed:false,tone:'light',sky:true,
      obstacles:()=>[...textRects(wx),...boxRects(wx,'.fc>div')].map(r=>({r}))}));
    if(PAGE)layers.push(Layer({host:document.body,fixed:true,tone:'soft',sky:false,
      pageH:()=>{const f=document.querySelector('footer');return (f?f.getBoundingClientRect().bottom:document.body.scrollHeight)+scrollY},
      obstacles:()=>{
        const o=[...textRects(document.body),...boxRects(document.body,'.ph,.box,.g,.mini,.btn,.qty,.tabs button,img')].map(r=>({r}));
        if(wx)o.push({r:wx.getBoundingClientRect(),hard:true});
        return o;
      }}));
  }
  layers.forEach(l=>l.layout(K));
  if(!raf)loop(performance.now());
}
function loop(now){
  const dt=Math.min(.05,(now-(last||now))/1000);last=now;
  const t=now/1000;
  layers.forEach(l=>l.frame(t,CALM?0:dt));
  raf=CALM?0:requestAnimationFrame(loop);
}
let tm=0;const rebuild=()=>{clearTimeout(tm);tm=setTimeout(build,200)};
let lastW=innerWidth;
addEventListener('resize',()=>{ // на телефон лентата с адреса мени само височината – тогава не пренареждаме
  if(Math.abs(innerWidth-lastW)<2){layers.forEach(l=>l.resize());return}
  lastW=innerWidth;rebuild();
});
if(document.fonts)document.fonts.ready.then(rebuild);
if(window.ResizeObserver)new ResizeObserver(rebuild).observe(document.querySelector('main')||document.body);
let sc=0;addEventListener('scroll',()=>{if(sc)return;sc=requestAnimationFrame(()=>{sc=0;layers.forEach(l=>{if(l.cv.classList.contains('sky-page'))l.remask()});if(CALM)loop(performance.now())})},{passive:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(raf);raf=0}else if(K&&!raf&&!CALM){last=0;loop(performance.now())}});

window.BMTSky={set(k){K=k;build()}};
})();
