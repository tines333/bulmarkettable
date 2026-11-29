(function(){
const T=window.BMT_I18N, $=s=>document.querySelector(s), $$=s=>document.querySelectorAll(s);
const DEFAULT={lat:51.44,lon:5.48};

function wxKey(c,day){
  if(c===0)return[day?'☀️':'🌙',day?'clear':'night'];
  if(c<=2)return[day?'🌤':'☁️','partly'];
  if(c===3)return['☁️','cloudy'];
  if(c<=48)return['🌫','fog'];
  if(c<=67||(c>=80&&c<=82))return['🌧','rain'];
  if(c<=77||c===85||c===86)return['🌨','snow'];
  return['⛈','storm'];
}
function feelOf(t,code){return t<10?'cold':t<18?'cool':'warm'}

function showSet(id,scroll){
  const el=document.getElementById('set-'+id); if(!el)return;
  $$('.set').forEach(s=>s.classList.toggle('on',s===el));
  if(scroll)el.scrollIntoView({behavior:'smooth',block:'start'});
}

function pickByWeather(feel,rain){
  const sets=[...$$('.set')];
  const m=sets.find(s=>(s.dataset.weather||'').split(' ').includes(rain?'rain':feel))||sets[0];
  if(m&&!location.hash)showSet(m.id.slice(4));
}

fetch(`https://api.open-meteo.com/v1/forecast?latitude=${DEFAULT.lat}&longitude=${DEFAULT.lon}&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Europe/Amsterdam`)
.then(r=>r.json()).then(d=>{
  const c=d.current,[ic,k]=wxKey(c.weather_code,c.is_day),t=Math.round(c.temperature_2m),feel=feelOf(t);
  $('#wxIcon').textContent=ic;
  $('#wxNow').textContent=T.wx_now.replace('{t}',t).replace('{txt}',T.wx[k]);
  $$('.feel').forEach(e=>e.textContent=T.feel[feel]);
  $('#fc').innerHTML=d.daily.time.map((x,i)=>{
    const day=i?T.days[new Date(x+'T12:00').getDay()]:T.today;
    return `<div><div>${day}</div><div class="ic">${wxKey(d.daily.weather_code[i],1)[0]}</div><div><b>${Math.round(d.daily.temperature_2m_max[i])}°</b> / ${Math.round(d.daily.temperature_2m_min[i])}°</div><div style="opacity:.75">💧${d.daily.precipitation_probability_max[i]??0}%</div></div>`;
  }).join('');
  pickByWeather(feel,k==='rain'||k==='storm');
}).catch(()=>{$('#wxNow').textContent=T.wx_error});

$$('.qty').forEach(q=>{
  const n=q.querySelector('span'),a=q.closest('.buy').querySelector('a.order');
  const upd=v=>{n.textContent=v;if(a.dataset.pid)a.href=`${T.shop_base}?add-to-cart=${a.dataset.pid}&quantity=${v}`};
  q.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;upd(Math.max(1,Math.min(20,(+n.textContent)+(+b.dataset.d))))});
});

$$('.tabs button').forEach(b=>b.addEventListener('click',()=>{
  $$('.tabs button').forEach(x=>x.classList.toggle('on',x===b));
  $$('.g').forEach(g=>g.style.display=(b.dataset.f==='all'||g.dataset.type===b.dataset.f)?'':'none');
}));

$$('.g a.view').forEach(a=>a.addEventListener('click',e=>{e.preventDefault();history.replaceState(null,'','#'+a.dataset.id);showSet(a.dataset.id,true)}));
if(location.hash)showSet(location.hash.slice(1));
})();
