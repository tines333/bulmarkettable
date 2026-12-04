(function(){
const T=window.BMT_I18N, $=s=>document.querySelector(s), $$=s=>document.querySelectorAll(s);
const DEFAULT={lat:51.44,lon:5.48};
const Q=new URLSearchParams(location.search);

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
    $$(`button.addcart[data-pid="${pid}"]`).forEach(b=>b.hidden=!c.in_stock);
  });
}).catch(()=>{});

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
  if(window.BMTSky)BMTSky.set(k);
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
/* ?f=single / week3 / week4 - идва от табовете на „Ако не ви се готви“ */
const f0=Q.get('f'),fb=f0&&document.querySelector(`.tabs button[data-f="${f0}"]`);
if(fb)fb.click();
})();
