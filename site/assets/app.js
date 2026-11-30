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

/* полупрозрачни облачета / дъжд / слънце в зелената лента */
const CLOUD='<svg viewBox="0 0 64 40"><g fill="#fff"><circle cx="20" cy="26" r="12"/><circle cx="34" cy="18" r="15"/><circle cx="48" cy="26" r="11"/><rect x="20" y="24" width="28" height="14" rx="2"/></g></svg>';
const CLOUD_POS=[[4,10,150,70],[22,-18,190,95],[47,30,140,80],[64,-8,210,110],[84,22,160,75]];
function wxFx(k){
  const fx=$('.wxfx'); if(!fx)return;
  const sun=k==='clear'||k==='partly', moon=k==='night';
  const many=['cloudy','fog','rain','snow','storm'].includes(k);
  const drops=k==='rain'||k==='storm'?70:k==='snow'?45:0;
  const clouds=k==='partly'?[CLOUD_POS[1],CLOUD_POS[3]]:many?CLOUD_POS:[];
  let h=sun?'<div class="sun"></div>':moon?'<div class="moon"></div>':'';
  clouds.forEach(([l,t,w,d],i)=>h+=`<div class="cl" style="left:${l}%;top:${t}px;width:${w}px;animation-duration:${d}s;animation-delay:-${i*7}s">${CLOUD}</div>`);
  for(let i=0;i<drops;i++){
    const d=k==='snow'?6+Math.random()*5:.7+Math.random()*.5;
    h+=`<i style="left:${(Math.random()*102).toFixed(1)}%;animation-duration:${d.toFixed(2)}s;animation-delay:-${(Math.random()*d).toFixed(2)}s"></i>`;
  }
  fx.className='wxfx'+(drops?(k==='snow'?' snow':' rain'):'');
  fx.innerHTML=h;
}

/* сетът, който се показва горе, и колонката „Още сетове“ вдясно */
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
  if(Q.get('wx')&&T.wx[Q.get('wx')])k=Q.get('wx'); // за проба: ?wx=rain / clear / partly / cloudy / snow / night
  const t=Math.round(c.temperature_2m),feel=feelOf(t);
  $('#wxIcon').textContent=ic;
  $('#wxNow').textContent=T.wx_now.replace('{t}',t).replace('{txt}',T.wx[k]);
  $$('.feel').forEach(e=>e.textContent=T.feel[feel]);
  $('#fc').innerHTML=d.daily.time.map((x,i)=>{
    const day=i?T.days[new Date(x+'T12:00').getDay()]:T.today;
    return `<div><div>${day}</div><div class="ic">${wxKey(d.daily.weather_code[i],1)[0]}</div><div><b>${Math.round(d.daily.temperature_2m_max[i])}°</b> / ${Math.round(d.daily.temperature_2m_min[i])}°</div><div style="opacity:.75">💧${d.daily.precipitation_probability_max[i]??0}%</div></div>`;
  }).join('');
  wxFx(k);
  pickByWeather(feel,k==='rain'||k==='storm');
}
fetch(`https://api.open-meteo.com/v1/forecast?latitude=${DEFAULT.lat}&longitude=${DEFAULT.lon}&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Europe/Amsterdam`)
.then(r=>r.json()).then(applyWeather).catch(()=>{$('#wxNow').textContent=T.wx_error});

$$('.qty').forEach(q=>{
  const n=q.querySelector('span'),a=q.closest('.buy').querySelector('a.order');
  const upd=v=>{n.textContent=v;if(a.dataset.pid)a.href=`${T.shop_base}?add-to-cart=${a.dataset.pid}&quantity=${v}`};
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
