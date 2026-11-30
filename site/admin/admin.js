/* Настройки на BulMarket Table: сетовете едно към едно като на сайта, но всичко се редактира.
   → / ← местят ред между „Какво получаваш“ и „Какво ще ти трябва“, ✕ трие, „+“ добавя, текстовете се пишат направо. */
(function(){
const app=document.getElementById('app');
const LANGS=['bg','en','nl'];
let S=null,LBL=null,cur=null,lang='bg',dirty=false,PR={},saving=false;

function el(tag,attrs,...kids){
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs||{})){
    if(v==null||v===false)continue;
    if(k.startsWith('on'))e.addEventListener(k.slice(2),v);
    else if(k==='value')e.value=v;
    else e.setAttribute(k,v===true?'':v);
  }
  for(const c of kids.flat())if(c!=null&&c!==false)e.append(c.nodeType?c:document.createTextNode(c));
  return e;
}
async function api(path,body){
  const o=body===undefined?{credentials:'same-origin'}:{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-BMT':'1'},body:JSON.stringify(body)};
  const r=await fetch(path,o);let j={};try{j=await r.json()}catch(e){}
  if(!r.ok){const e=new Error(j.error||('Грешка '+r.status));e.status=r.status;throw e}
  return j;
}
const money=v=>(v==null||isNaN(v))?'':(+v).toFixed(2).replace('.',',')+' €';
const sale=v=>Math.round(v*0.95*100+1e-6)/100;
function setDirty(v=true){dirty=v;document.body.classList.toggle('ad-dirty',v);const b=document.querySelector('.ad-save');if(b)b.disabled=!v||saving}
addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
function status(t,cls){const s=document.querySelector('.ad-status');if(s){s.textContent=t||'';s.className='ad-status '+(cls||'')}}

/* ---------- вход ---------- */
async function start(){
  let me;try{me=await api('/api/admin/me')}catch(e){app.innerHTML='<p class="ad-wait">Сървърът не отговаря.</p>';return}
  if(!me.enabled){app.replaceChildren(el('div',{class:'ad-login'},el('h1',{},'Настройки'),el('p',{},'Настройките още не са включени: в EasyPanel → bulmarkettable → Environment трябва да има ADMIN_PASSWORD (поне 8 знака).'),el('a',{class:'btn',href:'/'},'Към сайта')));return}
  if(!me.role)return loginView();
  load();
}
function loginView(msg){
  const pw=el('input',{type:'password',placeholder:'Парола',autocomplete:'current-password'});
  const err=el('div',{class:'ad-err'},msg||'');
  const go=async e=>{e.preventDefault();err.textContent='';try{await api('/api/admin/login',{password:pw.value});load()}catch(x){err.textContent=x.message;pw.select()}};
  app.replaceChildren(el('form',{class:'ad-login',onsubmit:go},el('h1',{},'⚙ Настройки'),el('p',{},'BulMarket Table – влез с паролата си.'),pw,err,el('button',{class:'btn',type:'submit'},'Влез'),
    el('p',{style:'margin:14px 0 0;text-align:center'},el('a',{href:'/',style:'color:var(--muted);font-size:13px'},'← Към сайта'))));
  pw.focus();
}

/* ---------- данни ---------- */
async function load(){
  let d;try{d=await api('/api/admin/data')}catch(e){if(e.status===401)return loginView();app.innerHTML='<p class="ad-wait">'+e.message+'</p>';return}
  S=d.sets;LBL=d.labels;
  const real=S.filter(s=>!s.placeholder);
  if(!cur||!real.some(s=>s.id===cur))cur=(real[0]||{}).id;
  setDirty(false);render();loadPrices();
}
async function loadPrices(){
  const ids=new Set();S.forEach(s=>[...(s.includes||[]),...(s.needs||[])].forEach(i=>i.pid&&ids.add(i.pid)));
  if(!ids.size)return;
  try{(await api('/api/admin/products?ids='+[...ids].join(','))).forEach(p=>PR[p.id]=p);renderSet()}catch(e){}
}
const set=()=>S.find(s=>s.id===cur);
const priceOf=i=>PR[i.pid]?PR[i.pid].price:i.price;

/* ---------- изглед ---------- */
function render(){
  const real=S.filter(s=>!s.placeholder);
  const sel=real.length>1?el('select',{onchange:e=>{cur=e.target.value;renderSet()}},real.map(s=>el('option',{value:s.id,selected:s.id===cur},s.title.bg))):null;
  const langs=el('div',{class:'ad-langs'},LANGS.map(l=>el('button',{class:l===lang?'on':'',onclick:()=>{lang=l;render()}},l.toUpperCase())));
  const hist=el('button',{class:'ad-b',onclick:history_},'↶ Предишни версии');
  const bar=el('div',{class:'ad-bar'},el('div',{class:'wrap'},
    el('h1',{},'⚙ Настройки'),sel,langs,
    el('button',{class:'ad-b ad-save',disabled:!dirty,onclick:save},'Запази'),
    el('button',{class:'ad-b',onclick:()=>{if(!dirty||confirm('Да откажа ли незапазените промени?'))load()}},'Откажи'),
    hist,el('a',{class:'ad-b',href:'/',target:'_blank'},'Виж сайта ↗'),
    el('button',{class:'ad-b',onclick:async()=>{if(dirty&&!confirm('Има незапазени промени. Изход?'))return;await api('/api/admin/logout',{});setDirty(false);loginView()}},'Изход'),
    el('div',{class:'ad-status'})));
  const help=el('p',{class:'ad-help'},el('b',{},'Пиши само на български'),' - при „Запази“ английският и нидерландският се превеждат сами. ',el('b',{},'→'),' мести продукт в „Какво ще ти трябва“, ',el('b',{},'←'),' го връща в „Какво получаваш“, ',el('b',{},'✕'),' трие ред. EN / NL горе са само за проверка или ръчна поправка на превода.');
  app.replaceChildren(bar,help,el('main',{class:'wrap',id:'ed'}));
  renderSet();
}
function inp(obj,key,attrs){return el('input',{...attrs,value:obj[key]??'',oninput:e=>{obj[key]=e.target.value;setDirty()}})}
function tx(obj,key,attrs){const t=el('textarea',{...attrs,oninput:e=>{obj[key]=e.target.value;setDirty();fit(e.target)}});t.value=obj[key]??'';requestAnimationFrame(()=>fit(t));return t}
function fit(t){t.style.height='auto';t.style.height=(t.scrollHeight+4)+'px'}
const ph=(o)=>lang==='bg'?'':(o&&o.bg?o.bg+'  (няма превод)':'');

function renderSet(){
  const box=document.getElementById('ed');if(!box)return;
  const s=set();if(!s){box.replaceChildren(el('p',{class:'ad-wait'},'Няма сетове.'));return}
  const L=LBL[lang];
  const full=Math.round((s.includes||[]).reduce((a,i)=>a+(+priceOf(i)||0),0)*100)/100;
  const out=(s.includes||[]).filter(i=>PR[i.pid]&&!PR[i.pid].in_stock);

  const hero=el('div',{class:'hero'},
    el('div',{class:'ph',style:s.img?`background-image:url(/${s.img})`:''},s.img?'':'снимка предстои'),
    el('div',{},
      el('div',{class:'kicker'},L.set_today.replace('{feel}','…')),
      inp(s.title,lang,{class:'e-title',placeholder:ph(s.title)}),
      tx(s.intro,lang,{class:'e-intro',placeholder:ph(s.intro)}),
      el('div',{class:'facts'},
        el('span',{},'🍽 ',inp(s,'meals',{type:'number',min:0,max:99}),' хранения × ',inp(s,'portions',{type:'number',min:0,max:99}),' порции'),
        el('span',{},'⏱ ',inp(s,'minutes',{type:'number',min:0,max:999}),' мин.')),
      el('div',{class:'buy'},el('span',{class:'prices'},el('span',{class:'was'},money(full)),el('span',{class:'price'},money(sale(full))))),
      out.length?el('p',{class:'note',style:'color:#a3261b'},'Изчерпани в магазина: '+out.map(i=>i.bg).join(', ')+' – сетът е „Временно изчерпан“.'):null,
      el('p',{class:'note'},'Цената се смята сама: сборът на продуктите в „Какво получаваш“ по текущите цени в bulmarket24, и −5%.')));

  // Какво получаваш
  const inc=el('ul',{class:'k'},(s.includes||[]).map((i,idx)=>{
    const p=PR[i.pid];
    return el('li',{class:'row'},
      inp(i,lang,{class:'nm',placeholder:ph(i)}),
      inp(i,'qty',{class:'qt',placeholder:'1 kg'}),
      el('span',{class:'pp'+(p&&!p.in_stock?' out':''),title:p?p.name:''},p&&!p.in_stock?'изчерпан':money(priceOf(i))),
      el('button',{class:'ib',title:'Премести в „'+L.needs+'“',onclick:()=>{s.needs.push(s.includes.splice(idx,1)[0]);setDirty();renderSet();flashLast('.n')}},'→'),
      el('button',{class:'ib rm',title:'Изтрий реда',onclick:()=>{s.includes.splice(idx,1);setDirty();renderSet()}},'✕'));
  }));
  const incBox=el('div',{class:'box'},el('h3',{},L.includes),inc,
    el('button',{class:'add',onclick:()=>pick(p=>{s.includes.push({pid:p.id,price:p.price,qty:'',bg:p.name,en:p.name,nl:p.name});setDirty();renderSet();flashLast('.k')})},'+ Добави продукт от магазина'));

  // Какво ще ти трябва
  const need=el('ul',{class:'n'},(s.needs||[]).map((n,idx)=>el('li',{class:'row'},
    el('button',{class:'ib',title:'Премести в „'+L.includes+'“',onclick:()=>{
      const move=()=>{s.includes.push(s.needs.splice(idx,1)[0]);setDirty();renderSet();flashLast('.k')};
      if(n.pid)return move();
      pick(p=>{n.pid=p.id;n.price=p.price;n.qty=n.qty||'';n.en=n.en||p.name;n.nl=n.nl||p.name;n.bg=p.name;move()},'Кой продукт от магазина е „'+n.bg+'“?');
    }},'←'),
    inp(n,lang,{class:'nm',placeholder:ph(n)}),
    el('button',{class:'ib rm',title:'Изтрий реда',onclick:()=>{s.needs.splice(idx,1);setDirty();renderSet()}},'✕'))));
  const needBox=el('div',{class:'box'},el('h3',{},L.needs),need,
    el('button',{class:'add',onclick:()=>{s.needs.push({bg:'',en:'',nl:''});setDirty();renderSet();const ins=document.querySelectorAll('.n input.nm');ins[ins.length-1].focus()}},'+ Добави ред'));

  // Начин на приготвяне (редът на стъпките е общ за трите езика)
  const st=s.steps[lang]||[];
  const n=Math.max(...LANGS.map(l=>(s.steps[l]||[]).length));
  LANGS.forEach(l=>{s.steps[l]=s.steps[l]||[];while(s.steps[l].length<n)s.steps[l].push('')});
  const SK=()=>Object.keys(s.steps);
  const mv=(a,b)=>{SK().forEach(l=>{const x=s.steps[l];[x[a],x[b]]=[x[b],x[a]]});setDirty();renderSet()};
  const steps=el('ol',{class:'s'},s.steps[lang].map((_,k)=>{
    const t=el('textarea',{placeholder:lang==='bg'?'':(s.steps.bg[k]?s.steps.bg[k]+'  (няма превод)':''),oninput:e=>{s.steps[lang][k]=e.target.value;setDirty();fit(e.target)}});
    t.value=s.steps[lang][k];requestAnimationFrame(()=>fit(t));
    return el('li',{class:'row'},t,el('div',{class:'tools'},
      el('button',{class:'ib',title:'Нагоре',disabled:k===0,onclick:()=>mv(k,k-1)},'↑'),
      el('button',{class:'ib',title:'Надолу',disabled:k===n-1,onclick:()=>mv(k,k+1)},'↓'),
      el('button',{class:'ib rm',title:'Изтрий стъпката (на трите езика)',onclick:()=>{if(!confirm('Да изтрия ли стъпка '+(k+1)+'? (и на трите езика)'))return;SK().forEach(l=>s.steps[l].splice(k,1));setDirty();renderSet()}},'✕')));
  }));
  const stBox=el('div',{class:'box'},el('h3',{},L.steps),steps,
    el('button',{class:'add',onclick:()=>{SK().forEach(l=>s.steps[l].push(l==='_src'?null:''));setDirty();renderSet();const t=document.querySelectorAll('.s textarea');t[t.length-1].focus()}},'+ Добави стъпка'));

  box.replaceChildren(el('section',{class:'set on ed'},hero,el('div',{class:'cols'},incBox,needBox,stBox)));
  void st;
}
function flashLast(sel){const r=document.querySelectorAll(sel+' li');const x=r[r.length-1];if(x){x.classList.add('flash');x.scrollIntoView({block:'nearest',behavior:'smooth'})}}

/* ---------- избор на продукт от bulmarket24 ---------- */
function pick(cb,title){
  const q=el('input',{placeholder:'Търси в bulmarket24 – напр. „олио“, „ориз“, „сирене“…'});
  const res=el('div',{class:'res'},el('div',{class:'empty'},'Напиши поне 2 букви.'));
  const close=()=>m.remove();
  const m=el('div',{class:'ad-modal',onclick:e=>{if(e.target===m)close()}},el('div',{class:'in'},
    el('div',{class:'hd'},el('b',{},title||'Добави продукт от магазина'),el('button',{class:'ib',onclick:close,title:'Затвори'},'✕')),q,res));
  document.body.append(m);q.focus();
  let t=0,seq=0;
  q.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
  q.addEventListener('input',()=>{clearTimeout(t);t=setTimeout(async()=>{
    const term=q.value.trim(),my=++seq;
    if(term.length<2){res.replaceChildren(el('div',{class:'empty'},'Напиши поне 2 букви.'));return}
    res.replaceChildren(el('div',{class:'empty'},'Търся…'));
    try{
      const list=await api('/api/admin/search?q='+encodeURIComponent(term));if(my!==seq)return;
      if(!list.length){res.replaceChildren(el('div',{class:'empty'},'Нищо не намерих.'));return}
      res.replaceChildren(...list.map(p=>el('div',{class:'it',onclick:()=>{PR[p.id]=p;close();cb(p)}},
        p.img?el('img',{src:p.img,alt:''}):el('div',{class:'noimg'}),el('span',{},p.name),
        el('small',{class:p.in_stock?'':'out'},p.in_stock?money(p.price):'изчерпан'))));
    }catch(e){res.replaceChildren(el('div',{class:'empty'},e.message))}
  },300)});
}

/* ---------- запис ---------- */
async function save(){
  if(saving)return;saving=true;setDirty(dirty);status('Записвам и обновявам сайта…');
  try{
    const r=await api('/api/admin/save',{sets:S});
    S=r.sets;setDirty(false);render();
    const trMsg=r.translated?' Преведени на EN и NL: '+r.translated+'.':'';
    status(r.warn?'Запазено ✓ '+r.warn:'Запазено ✓ Сайтът е обновен.'+trMsg,r.warn?'bad':'ok');
    // магазинът да преизчисли цената веднага
    fetch('https://bulmarket24.nl/wp-json/bmt/v1/sets?fresh=1').then(x=>x.json()).then(j=>{
      const s=set();const c=s&&j[String(s.product_id)];
      if(c&&!r.warn)status('Запазено ✓ Сайтът е обновен.'+trMsg+' Цена в магазина: '+money(c.sale)+' (вместо '+money(c.regular)+')'+(c.in_stock?'':' - временно изчерпан'),'ok');
    }).catch(()=>{});
  }catch(e){if(e.status===401){saving=false;return loginView('Сесията изтече – влез пак. Промените не са записани.')}status(e.message,'bad')}
  saving=false;setDirty(dirty);
}
async function history_(){
  let list;try{list=await api('/api/admin/history')}catch(e){return status(e.message,'bad')}
  if(!list.length)return status('Още няма предишни версии.','');
  const close=()=>m.remove();
  const nice=f=>{const m=f.match(/^(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)/);return m?`${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}`:f};
  const m=el('div',{class:'ad-modal',onclick:e=>{if(e.target===m)close()}},el('div',{class:'in'},
    el('div',{class:'hd'},el('b',{},'Върни предишна версия'),el('button',{class:'ib',onclick:close},'✕')),
    el('div',{class:'res'},el('div',{class:'empty'},'Всяка версия е както е било преди записа в този час.'),
      list.map(f=>el('div',{class:'it',onclick:async()=>{
        if(!confirm('Да върна ли сетовете както бяха на '+nice(f)+'?'))return;
        close();status('Връщам…');
        try{const r=await api('/api/admin/restore',{file:f});S=r.sets;setDirty(false);render();status('Върнато ✓ Сайтът е обновен.','ok')}catch(e){status(e.message,'bad')}
      }},el('span',{},nice(f)),el('small',{},f.includes('editor')?'(втора парола)':''))))));
  document.body.append(m);
}

start();
})();
