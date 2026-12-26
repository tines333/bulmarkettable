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
const units={}; // product_id → цена за един сет
Object.values((T.menu||{sets:{}}).sets).forEach(x=>units[x.pid]={regular:x.reg,sale:x.sale});
/* цената до броя е за избрания брой: 2 сета = цената за 2 */
function paint(buy){
  const s=buy.querySelector('[data-sale]'),r=buy.querySelector('[data-reg]'),u=s&&units[s.dataset.sale];if(!u)return;
  const q=+buy.querySelector('.qty span').textContent||1,sum=v=>fmt(Math.round(v*100)*q/100);
  s.textContent=sum(u.sale);if(r)r.textContent=sum(u.regular);
  const e=buy.querySelector('.each');if(e){e.hidden=q<2;e.textContent=q+' × '+fmt(u.sale)}
}
const stock={}; // product_id → наличен ли е сетът
fetch('https://bulmarket24.nl/wp-json/bmt/v1/sets').then(r=>r.json()).then(L=>{
  Object.entries(L||{}).forEach(([pid,c])=>{
    stock[pid]=c.in_stock;units[pid]=c;
    $$(`[data-reg="${pid}"]`).forEach(e=>e.textContent=fmt(c.regular));
    $$(`[data-sale="${pid}"]`).forEach(e=>e.textContent=fmt(c.sale));
    $$(`a.order[data-pid="${pid}"]`).forEach(a=>{
      if(!c.in_stock){a.setAttribute('aria-disabled','true');a.removeAttribute('href');a.textContent=T.out_of_stock}
      else if(a.getAttribute('aria-disabled')){a.removeAttribute('aria-disabled');a.textContent=T.order;a.href=`${T.shop_base}?add-to-cart=${pid}&quantity=${qtyOf(a)}`}
    });
    $$(`button.addcart[data-pid="${pid}"]`).forEach(b=>b.hidden=!c.in_stock);
  });
  $$('.set .buy').forEach(paint);
  document.dispatchEvent(new CustomEvent('bmt-live',{detail:L||{}})); // седмичните менюта (week.js)
  suggest();
}).catch(()=>{});

/* ---------- сетът, който се показва горе, и колонката „Още сетове“ вдясно ---------- */
let filter='all', current=($('.set.on')||{id:'set-'}).id.slice(4);
let feelNow=null, rainNow=false, touched=!!location.hash; // touched: човекът сам е избрал сет – не му го сменяме

/* Период с традиционни ястия (site/data/seasons.json): дати ММ-ДД или дни спрямо православния Великден. Проба: ?d=2027-03-20 */
const NOW=/^\d{4}-\d\d-\d\d$/.test(Q.get('d')||'')?new Date(Q.get('d')+'T12:00'):new Date();
function season(d){
  const y=d.getFullYear(),day=new Date(y,d.getMonth(),d.getDate()).getTime();
  const D=(19*(y%19)+15)%30,E=(2*(y%4)+4*(y%7)-D+34)%7,n=D+E+114; // юлиански Великден + 13 дни
  const eas=k=>new Date(y,Math.floor(n/31)-1,n%31+1+13+k).getTime(), md=x=>new Date(y,+x.slice(0,2)-1,+x.slice(3)).getTime();
  return (T.seasons||[]).find(s=>day>=(s.from?md(s.from):eas(s.easter_from))&&day<=(s.to?md(s.to):eas(s.easter_to)))||null;
}
const SEASON=season(NOW), inSeason=id=>SEASON?SEASON.sets.indexOf(id):-1;
if(SEASON)$$('.set').forEach(s=>{if(inSeason(s.id.slice(4))>=0)s.querySelector('.kicker').textContent=SEASON.label});

const isWeek=t=>/^week\d$/.test(t), inFilter=t=>isWeek(filter)?isWeek(t):filter==='all'?!isWeek(t):t===filter;
const setOf=id=>document.getElementById('set-'+id);
const inStock=id=>{const a=setOf(id)&&setOf(id).querySelector('a.order');if(!a)return false;const v=stock[a.dataset.pid];return v===undefined?!a.getAttribute('aria-disabled'):v};
const fits=id=>feelNow&&(setOf(id).dataset.weather||'').split(' ').some(w=>w===feelNow||(rainNow&&w==='rain'));
/* първо сетовете за периода, после наличните, после тези за времето; накрая досегашният ред */
function ranked(ids){
  const key=(id,i)=>{if(!setOf(id))return[2,0,0,i];const s=inSeason(id);return[s>=0?0:1,inStock(id)?0:1,fits(id)?0:1,s>=0?s:i]};
  return ids.map((id,i)=>[id,key(id,i)]).sort((a,b)=>{for(let k=0;k<4;k++)if(a[1][k]!==b[1][k])return a[1][k]-b[1][k];return 0}).map(x=>x[0]);
}
const RAIL=[...$$('.mini')].map(m=>m.dataset.id);
function suggest(){
  const box=$('.minis');
  ranked(RAIL).forEach(id=>box.appendChild(box.querySelector(`.mini[data-id="${id}"]`)));
  if(!touched){
    const ids=ranked([...$$('.set')].filter(s=>isWeek(filter)?s.dataset.type===filter:inFilter(s.dataset.type)).map(s=>s.id.slice(4)));
    const id=ids.find(inStock)||ids[0];
    if(id)showSet(id);
  }
  updRail();
}
function updRail(){
  let n=0;
  $$('.mini').forEach(m=>{
    // при „Всички“ под трите сета стои и седмичното меню (без в постите - десертите не са постни)
    if(filter==='all'&&isWeek(m.dataset.type)){m.hidden=!(m.dataset.id==='week3'&&current!=='week3'&&(!SEASON||SEASON.week));return}
    const ok=m.dataset.id!==current&&inFilter(m.dataset.type)&&n<3;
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
  feelNow=feel;rainNow=k==='rain'||k==='storm';suggest();
  if(window.BMTSky)BMTSky.set(k);
}
/* Времето е за мястото на посетителя: сървърът го намира по IP (/api/where, в собствена база), иначе Айндховен.
   С „Точното ми място“ човекът може да разреши GPS – тогава координатите отиват само към прогнозата. */
const loadWx=p=>fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto`)
.then(r=>r.json()).then(applyWeather).catch(()=>{$('#wxNow').textContent=T.wx_error});
let gps=false;
function useGps(){
  navigator.geolocation.getCurrentPosition(g=>{
    gps=true;$('#wxCity').textContent=T.wx_here;$('#wxGps').hidden=true;
    loadWx({lat:g.coords.latitude.toFixed(2),lon:g.coords.longitude.toFixed(2)});
  },()=>{$('#wxGps').hidden=true},{maximumAge:18e5,timeout:1e4});
}
const ctl=new AbortController();setTimeout(()=>ctl.abort(),2500);
fetch('/api/where?lang='+T.html_lang,{signal:ctl.signal}).then(r=>r.json()).catch(()=>({})).then(p=>{
  if(gps)return;
  if(p.lat!=null){$('#wxCity').textContent=p.city||T.wx_here;loadWx(p)}else loadWx(DEFAULT);
});
if(navigator.geolocation){
  $('#wxGps').hidden=false;$('#wxGps').addEventListener('click',useGps);
  if(navigator.permissions)navigator.permissions.query({name:'geolocation'}).then(s=>{if(s.state==='granted')useGps()}).catch(()=>{});
}

$$('.qty').forEach(q=>{
  const n=q.querySelector('span'),a=q.closest('.buy').querySelector('a.order');
  const upd=v=>{n.textContent=v;paint(q.closest('.buy'));if(a.dataset.pid&&!a.getAttribute('aria-disabled'))a.href=`${T.shop_base}?add-to-cart=${a.dataset.pid}&quantity=${v}`};
  q.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;upd(Math.max(1,Math.min(20,(+n.textContent)+(+b.dataset.d))))});
});

/* двата реда филтри (над сета и над всички сетове) вървят заедно */
$$('.tabs button').forEach(b=>b.addEventListener('click',()=>{
  filter=b.dataset.f;
  $$('.tabs button').forEach(x=>x.classList.toggle('on',x.dataset.f===filter));
  $$('.g').forEach(g=>g.style.display=(filter==='all'||g.dataset.type===filter)?'':'none');
  const cur=document.getElementById('set-'+current);
  if(cur&&(filter==='all'?isWeek(cur.dataset.type):cur.dataset.type!==filter)){
    const ids=ranked([...$$('.set')].filter(s=>isWeek(filter)?s.dataset.type===filter:inFilter(s.dataset.type)).map(s=>s.id.slice(4)));
    if(ids.length){showSet(ids.find(inStock)||ids[0]);return}
  }
  updRail();
}));

const open=(e,id)=>{e.preventDefault();touched=true;history.replaceState(null,'','#'+id);showSet(id,true)};
$$('.g a.view').forEach(a=>a.addEventListener('click',e=>open(e,a.dataset.id)));
document.addEventListener('bmt-open',e=>{touched=true;history.replaceState(null,'','#'+e.detail);showSet(e.detail,true)}); // „Виж рецептата“ в менюто
$$('.mini').forEach(a=>a.addEventListener('click',e=>open(e,a.dataset.id)));
if(location.hash&&setOf(location.hash.slice(1)))showSet(location.hash.slice(1));
else touched=false;
suggest();
/* ?f=<категория> / week3 / week4 - идва от табовете на „Ако не ви се готви“ */
const f0=Q.get('f'),fb=f0&&document.querySelector(`.tabs button[data-f="${f0}"]`);
if(fb)fb.click();
})();
