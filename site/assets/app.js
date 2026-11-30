(function(){
const T=window.BMT_I18N, $=s=>document.querySelector(s), $$=s=>document.querySelectorAll(s);
const DEFAULT={lat:51.44,lon:5.48};
const Q=new URLSearchParams(location.search);
const PAGE_FX=Q.get('fx')==='page';   // проба: времето и по празните места на цялата страница
const CALM=matchMedia('(prefers-reduced-motion: reduce)').matches;

function wxKey(c,day){
  if(c===0)return[day?'☀️':'🌙',day?'clear':'night'];
  if(c<=2)return[day?'🌤':'☁️','partly'];
  if(c===3)return['☁️','cloudy'];
  if(c<=48)return['🌫','fog'];
  if(c<=67||(c>=80&&c<=82))return['🌧','rain'];
  if(c<=77||c===85||c===86)return['🌨','snow'];
  return['⛈','storm'];
}
function feelOf(t){return t<10?'cold':t<18?'cool':'warm'}

/* ---------- живи цени на сетовете от bulmarket24 (сборът на продуктите и −5%) ---------- */
const fmt=v=>{const s=(+v).toFixed(2);return (T.html_lang==='en'?s:s.replace('.',','))+' €'};
const qtyOf=a=>+((a.closest('.buy')||document).querySelector('.qty span')||{textContent:1}).textContent||1;
fetch('https://bulmarket24.nl/wp-json/bmt/v1/sets').then(r=>r.json()).then(L=>{
  Object.entries(L||{}).forEach(([pid,c])=>{
    $$(`[data-reg="${pid}"]`).forEach(e=>e.textContent=fmt(c.regular));
    $$(`[data-sale="${pid}"]`).forEach(e=>e.textContent=fmt(c.sale));
    $$(`a.order[data-pid="${pid}"]`).forEach(a=>{
      if(!c.in_stock){a.setAttribute('aria-disabled','true');a.removeAttribute('href');a.textContent=T.out_of_stock}
      else if(a.getAttribute('aria-disabled')){a.removeAttribute('aria-disabled');a.textContent=T.order;a.href=`${T.shop_base}?add-to-cart=${pid}&quantity=${qtyOf(a)}`}
    });
  });
}).catch(()=>{});

/* ---------- времето: облачета / капки / снежинки / слънце – само на празно място, не под текст ---------- */
const CLOUD='<svg viewBox="0 0 64 40"><g><circle cx="20" cy="26" r="12"/><circle cx="34" cy="18" r="15"/><circle cx="48" cy="26" r="11"/><rect x="20" y="24" width="28" height="14" rx="2"/></g></svg>';
let WX=null;

function textRects(root){
  const out=[],rg=document.createRange();
  const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.nodeValue.trim()?1:2});
  while(w.nextNode()){
    const p=w.currentNode.parentElement;
    if(!p||p.closest('.wxfx,.pagefx,script,style,[hidden]'))continue;
    rg.selectNodeContents(w.currentNode);
    for(const r of rg.getClientRects())if(r.width&&r.height)out.push(r);
  }
  return out;
}
function boxRects(root,sel){const out=[];root.querySelectorAll(sel).forEach(el=>{const r=el.getBoundingClientRect();if(r.width&&r.height)out.push(r)});return out}

/* layer – слоят, box – правоъгълникът му; obs – заетите места (текст, карти, снимки) */
function layFx(layer,box,obs,k,o){
  const W=box.width,H=box.height,P=o.pad;
  const O=obs.map(r=>({x1:r.left-box.left-P,y1:r.top-box.top-P,x2:r.right-box.left+P,y2:r.bottom-box.top+P}))
             .filter(r=>r.x2>0&&r.y2>0&&r.x1<W&&r.y1<H);
  const placed=[];
  const hit=(x1,y1,x2,y2,L)=>L.some(r=>x1<r.x2&&x2>r.x1&&y1<r.y2&&y2>r.y1);
  const spot=(w,h,y0,y1)=>{
    for(let i=0;i<500;i++){
      const x=Math.random()*Math.max(1,W-w),y=y0+Math.random()*Math.max(0,y1-y0);
      if(!hit(x,y,x+w,y+h,O)&&!hit(x-12,y-12,x+w+12,y+h+12,placed)){placed.push({x1:x,y1:y,x2:x+w,y2:y+h});return[x,y]}
    }
    return null;
  };
  let h='';
  const sun=o.sky&&(k==='clear'||k==='partly'),moon=o.sky&&k==='night';
  if(sun||moon){
    for(const s of moon?[70,56,44]:[170,140,115,90,70]){
      const p=spot(s,s,-s*.35,H-s*.65);
      if(p){h+=`<div class="${moon?'moon':'sun'}" style="left:${p[0]|0}px;top:${p[1]|0}px;width:${s}px;height:${s}px"></div>`;break}
    }
  }
  const many=['cloudy','fog','rain','snow','storm'].includes(k);
  const nCl=k==='partly'?2:many?o.clouds:0;
  for(let i=0;i<nCl;i++){
    for(const w of [150+Math.random()*60,130,110,90,70]){
      const ch=w*.625,p=spot(w,ch,-ch*.3,H-ch*.7);
      if(p){h+=`<div class="cl" style="left:${p[0]|0}px;top:${p[1]|0}px;width:${w|0}px;animation-duration:${60+Math.random()*50|0}s;animation-delay:-${i*7}s">${CLOUD}</div>`;break}
    }
  }
  const snow=k==='snow',rain=k==='rain'||k==='storm';
  if((rain||snow)&&!CALM){
    const freeAt=x=>{
      const cut=O.filter(r=>x+3>r.x1&&x-8<r.x2).map(r=>[r.y1,r.y2]).sort((a,b)=>a[0]-b[0]);
      const segs=[];let y=-10;
      for(const [a,b] of cut){if(a>y)segs.push([y,a]);y=Math.max(y,b)}
      if(H>y)segs.push([y,H]);
      return segs.filter(s=>s[1]-s[0]>=40);
    };
    // колко празно място има → толкова капки (иначе се струпват в малките празни ъгълчета)
    let free=0;for(let i=0;i<80;i++)free+=freeAt((i+.5)*W/80).reduce((t,s)=>t+s[1]-s[0],0);
    const want=Math.min(o.maxDrops,Math.round(free*W/80/(snow?o.snowArea:o.rainArea)));
    let n=0;
    for(let t=0;t<want*8&&n<want;t++){
      const x=Math.random()*W;
      const ok=freeAt(x);
      if(!ok.length)continue;
      const [s0,s1]=ok[Math.random()*ok.length|0];
      const d=s1-s0-(snow?6:16),dur=snow?Math.max(4,d/30):Math.max(.45,d/300);
      h+=`<i style="left:${x.toFixed(1)}px;top:${s0|0}px;--d:${d|0}px;animation-duration:${(dur*(.85+Math.random()*.3)).toFixed(2)}s;animation-delay:-${(Math.random()*dur).toFixed(2)}s"></i>`;
      n++;
    }
  }
  layer.className=layer.className.split(' ')[0]+(snow?' snow':rain?' rain':'');
  layer.innerHTML=h;
}

function drawFx(){
  if(!WX)return;
  const wx=$('.wx'),band=$('.wxfx');
  if(wx&&band){
    const box=wx.getBoundingClientRect();
    layFx(band,box,[...textRects(wx),...boxRects(wx,'.fc>div')],WX,{pad:20,sky:true,clouds:5,maxDrops:90,rainArea:1000,snowArea:1600});
  }
  let pl=$('.pagefx');
  if(PAGE_FX){
    if(!pl){pl=document.createElement('div');pl.className='pagefx';pl.setAttribute('aria-hidden','true');document.body.prepend(pl)}
    const foot=$('footer'),bottom=(foot?foot.getBoundingClientRect().bottom:document.body.getBoundingClientRect().bottom)+scrollY;
    pl.style.height=bottom+'px';
    const box=pl.getBoundingClientRect();
    const obs=[...textRects(document.body),...boxRects(document.body,'.wx,.ph,.box,.g,.mini,.btn,.qty,.tabs button,img')];
    layFx(pl,box,obs,WX,{pad:22,sky:false,clouds:Math.min(10,Math.round(box.width*box.height/220000)),maxDrops:220,rainArea:9000,snowArea:14000});
  }else if(pl)pl.remove();
}
let fxT=0;const redraw=()=>{clearTimeout(fxT);fxT=setTimeout(drawFx,200)};
addEventListener('resize',redraw);
if(document.fonts)document.fonts.ready.then(redraw);
if(window.ResizeObserver)new ResizeObserver(redraw).observe($('main')||document.body);

/* ---------- сетът, който се показва горе, и колонката „Още сетове“ вдясно ---------- */
let filter='all', current=($('.set.on')||{id:'set-'}).id.slice(4);
function updRail(){
  let n=0;
  $$('.mini').forEach(m=>{
    const ok=m.dataset.id!==current&&(filter==='all'||m.dataset.type===filter)&&n<3;
    m.hidden=!ok; if(ok)n++;
  });
  const em=$('.rail-empty'); if(em)em.hidden=n>0;
}
function showSet(id,scroll){
  const el=document.getElementById('set-'+id); if(!el)return;
  $$('.set').forEach(s=>s.classList.toggle('on',s===el));
  current=id; updRail();
  if(scroll)($('main>.tabs')||el).scrollIntoView({behavior:'smooth',block:'start'});
}
function pickByWeather(feel,rain){
  const sets=[...$$('.set')].filter(s=>filter==='all'||s.dataset.type===filter);
  const m=sets.find(s=>(s.dataset.weather||'').split(' ').includes(rain?'rain':feel))||sets[0];
  if(m&&!location.hash)showSet(m.id.slice(4));
}

function applyWeather(d){
  const c=d.current;
  let [ic,k]=wxKey(c.weather_code,c.is_day);
  if(Q.get('wx')&&T.wx[Q.get('wx')])k=Q.get('wx'); // проба: ?wx=rain / clear / partly / cloudy / snow / night
  const t=Math.round(c.temperature_2m),feel=feelOf(t);
  $('#wxIcon').textContent=ic;
  $('#wxNow').textContent=T.wx_now.replace('{t}',t).replace('{txt}',T.wx[k]);
  $$('.feel').forEach(e=>e.textContent=T.feel[feel]);
  $('#fc').innerHTML=d.daily.time.map((x,i)=>{
    const day=i?T.days[new Date(x+'T12:00').getDay()]:T.today;
    return `<div><div>${day}</div><div class="ic">${wxKey(d.daily.weather_code[i],1)[0]}</div><div><b>${Math.round(d.daily.temperature_2m_max[i])}°</b> / ${Math.round(d.daily.temperature_2m_min[i])}°</div><div style="opacity:.75">💧${d.daily.precipitation_probability_max[i]??0}%</div></div>`;
  }).join('');
  pickByWeather(feel,k==='rain'||k==='storm');
  WX=k; drawFx();
}
fetch(`https://api.open-meteo.com/v1/forecast?latitude=${DEFAULT.lat}&longitude=${DEFAULT.lon}&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Europe/Amsterdam`)
.then(r=>r.json()).then(applyWeather).catch(()=>{$('#wxNow').textContent=T.wx_error});

$$('.qty').forEach(q=>{
  const n=q.querySelector('span'),a=q.closest('.buy').querySelector('a.order');
  const upd=v=>{n.textContent=v;if(a.dataset.pid&&!a.getAttribute('aria-disabled'))a.href=`${T.shop_base}?add-to-cart=${a.dataset.pid}&quantity=${v}`};
  q.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;upd(Math.max(1,Math.min(20,(+n.textContent)+(+b.dataset.d))))});
});

/* двата реда филтри (над сета и над всички сетове) вървят заедно */
$$('.tabs button').forEach(b=>b.addEventListener('click',()=>{
  filter=b.dataset.f;
  $$('.tabs button').forEach(x=>x.classList.toggle('on',x.dataset.f===filter));
  $$('.g').forEach(g=>g.style.display=(filter==='all'||g.dataset.type===filter)?'':'none');
  const cur=document.getElementById('set-'+current);
  if(cur&&filter!=='all'&&cur.dataset.type!==filter){
    const m=[...$$('.set')].find(s=>s.dataset.type===filter);
    if(m){showSet(m.id.slice(4));return}
  }
  updRail();
}));

const open=(e,id)=>{e.preventDefault();history.replaceState(null,'','#'+id);showSet(id,true)};
$$('.g a.view').forEach(a=>a.addEventListener('click',e=>open(e,a.dataset.id)));
$$('.mini:not(.soon)').forEach(a=>a.addEventListener('click',e=>open(e,a.dataset.id)));
$$('.mini.soon').forEach(a=>a.addEventListener('click',e=>e.preventDefault()));
if(location.hash&&document.getElementById('set-'+location.hash.slice(1)))showSet(location.hash.slice(1));
else updRail();
})();
