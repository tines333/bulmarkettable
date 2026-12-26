/* Кошницата = количката в bulmarket24 (WooCommerce Store API с Cart-Token).
   Token-ът се пази в localStorage; при отиване към bulmarket24 се подава като ?bmt_cart=…
   (Code Snippet #17 там прави количката обща), а bulmarket24 го връща в линковете към тук. */
(function(){
const T=window.BMT_I18N, $=s=>document.querySelector(s), $$=s=>document.querySelectorAll(s);
const API='https://bulmarket24.nl/wp-json/wc/store/v1', KEY='bmt_ct';
let tok=localStorage.getItem(KEY)||'', cart=null;

const uid=t=>{try{return JSON.parse(atob(t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).user_id}catch(e){return ''}};
const save=t=>{if(t){tok=t;localStorage.setItem(KEY,t)}};
const dec=s=>{const x=document.createElement('textarea');x.innerHTML=s||'';return x.value};
const money=(minor,cu)=>{const s=(minor/Math.pow(10,cu)).toFixed(2);return (T.html_lang==='en'?s:s.replace('.',','))+' €'};
const shopUrl=(path)=>T.shop_base+(path||'')+(tok&&cart&&cart.items_count?'?bmt_cart='+encodeURIComponent(tok):'');

async function api(path,method,body,useTok){
  const own=useTok===undefined, t=own?tok:useTok, h={'Content-Type':'application/json'};
  if(t)h['Cart-Token']=t;
  const r=await fetch(API+path,{method:method||'GET',headers:h,body:body?JSON.stringify(body):undefined});
  if(own)save(r.headers.get('Cart-Token'));
  const d=await r.json();
  if(!r.ok)throw d;
  return d;
}
/* Store API пази количката само ако пишем с вече даден token - затова първо GET */
async function ready(){if(!tok)await api('/cart')}
async function load(){cart=await api('/cart');render();return cart}
async function add(pid,qty,week){await ready();cart=await api('/cart/add-item','POST',{id:+pid,quantity:qty,...(week?{bmt_week:week}:{})});render();return cart}
/* седмично меню: bmt_week = „week3:<id>-<id>-<id>“ - по него bulmarket24 дава още 5% (Code Snippet „седмични менюта“).
   Ако някой от сетовете не влезе, добавените дотук се махат. */
async function addWeek(week,pids,qty){
  const was={};((cart&&cart.items)||[]).forEach(i=>was[i.key]=i.quantity);
  try{for(const p of new Set(pids))await add(p,qty*pids.filter(x=>x===p).length,week)} // еднаквите сетове влизат на един ред
  catch(e){for(const i of (cart&&cart.items)||[])if(weekOf(i)===week&&i.quantity!==(was[i.key]||0))await setQty(i.key,was[i.key]||0).catch(()=>{});throw e}
}
const weekOf=i=>((i.item_data||[]).find(d=>(d.name||d.key)==='bmt_week')||{}).value||'';
const weekOn=i=>(i.item_data||[]).some(d=>(d.name||d.key)==='bmt_week_on');
async function setQty(key,qty){cart=await api(qty>0?'/cart/update-item':'/cart/remove-item','POST',qty>0?{key,quantity:qty}:{key});render()}

/* ---------- чекмеджето ---------- */
const box=document.createElement('div');
box.className='cart-wrap';box.hidden=true;
box.innerHTML=`<div class="cart-bg"></div><aside class="cart" role="dialog" aria-label="${T.cart_title}">
  <div class="cart-h"><h3>${T.cart_title}</h3><button class="cart-x" type="button" aria-label="×">×</button></div>
  <div class="cart-list"></div>
  <div class="cart-f">
    <div class="cart-tot"><span>${T.cart_total}</span><b></b></div>
    <a class="btn wine cart-go">${T.cart_order}</a>
    <button class="btn cart-back" type="button">${T.cart_back_bmt}</button>
    <a class="cart-shop">${T.cart_back_shop}</a>
    <p class="cart-note">${T.cart_sync}</p>
  </div></aside>`;
document.body.appendChild(box);
const list=box.querySelector('.cart-list');
const open=()=>{box.hidden=false;document.body.classList.add('noscroll');load().catch(()=>{list.innerHTML=`<p class="cart-msg">${T.cart_error}</p>`})};
const close=()=>{box.hidden=true;document.body.classList.remove('noscroll')};
box.querySelector('.cart-bg').onclick=close;box.querySelector('.cart-x').onclick=close;box.querySelector('.cart-back').onclick=close;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!box.hidden)close()});
$$('.cartbtn,.opencart').forEach(b=>b.addEventListener('click',open));

function render(){
  const n=cart?cart.items_count:0;
  $$('.cartbtn .cnt').forEach(c=>{c.textContent=n;c.hidden=!n});
  if(!cart)return;
  const cu=cart.totals.currency_minor_unit;
  let sum=0;
  list.innerHTML=cart.items.length?cart.items.map(i=>{
    const line=+i.prices.price*i.quantity; sum+=line;
    const name=(T.set_names||{})[i.id]||dec(i.name), img=i.images&&i.images[0]?i.images[0].thumbnail:'';
    const max=(i.quantity_limits&&i.quantity_limits.maximum)||99;
    return `<div class="ci" data-key="${i.key}">
      <div class="ci-img"${img?` style="background-image:url('${img}')"`:''}></div>
      <div class="ci-b"><a class="ci-n" href="${i.permalink}">${name.replace(/</g,'&lt;')}</a>${weekOn(i)?`<small class="ci-w">⇄ ${T.week_cart}</small>`:''}
        <div class="ci-r"><span class="qty"><button data-q="${i.quantity-1}" aria-label="-">−</button><span>${i.quantity}</span><button data-q="${Math.min(max,i.quantity+1)}" aria-label="+">+</button></span>
        <b>${money(line,cu)}</b></div></div>
      <button class="ci-x" data-q="0" type="button" title="${T.remove}" aria-label="${T.remove}">×</button></div>`;
  }).join(''):`<p class="cart-msg">${T.cart_empty}</p>`;
  box.querySelector('.cart-tot b').textContent=money(sum,cu);
  box.querySelector('.cart-tot').hidden=!cart.items.length;
  const go=box.querySelector('.cart-go');
  if(cart.items.length){go.href=shopUrl('kolichka/');go.removeAttribute('aria-disabled')}else{go.removeAttribute('href');go.setAttribute('aria-disabled','true')}
  box.querySelector('.cart-shop').href=shopUrl('');
}
list.addEventListener('click',e=>{
  const b=e.target.closest('button[data-q]');if(!b)return;
  const key=b.closest('.ci').dataset.key, q=+b.dataset.q;
  list.classList.add('busy');
  setQty(key,q).catch(()=>load()).finally(()=>list.classList.remove('busy'));
});

/* ---------- бутоните на сета ---------- */
const qtyOf=el=>+((el.closest('.buy')||document).querySelector('.qty span')||{textContent:1}).textContent||1;
let toastT;
function toast(){
  let t=$('.toast');
  if(!t){t=document.createElement('div');t.className='toast';t.innerHTML=`<span>✓ ${T.added}</span><button type="button">${T.view_cart}</button>`;
    t.querySelector('button').onclick=()=>{t.classList.remove('on');open()};document.body.appendChild(t)}
  t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('on'),4000);
}
$$('button.addcart[data-pid]').forEach(b=>b.addEventListener('click',async()=>{
  b.disabled=true;
  try{await add(b.dataset.pid,qtyOf(b));toast()}catch(e){alert(T.cart_error)}
  b.disabled=false;
}));
/* „Поръчай сега“: слага сета в общата количка и отива в количката на bulmarket24;
   ако нещо се обърка - старият линк ?add-to-cart (в href) */
$$('a.order[data-pid]').forEach(a=>a.addEventListener('click',async e=>{
  if(a.getAttribute('aria-disabled'))return;
  e.preventDefault();a.classList.add('busy');
  try{await add(a.dataset.pid,qtyOf(a));location.href=shopUrl('kolichka/')}
  catch(err){location.href=a.href}
}));
/* всеки друг линк към bulmarket24 също носи количката */
document.addEventListener('click',e=>{
  const a=e.target.closest&&e.target.closest('a[href^="https://bulmarket24.nl"]');
  if(!a||a.classList.contains('order')||!tok||!cart||!cart.items_count||/[?&]bmt_cart=/.test(a.href))return;
  const h=a.getAttribute('href');
  if(/[?&]add-to-cart=/.test(h))return;
  a.href=h+(h.includes('?')?'&':'?')+'bmt_cart='+encodeURIComponent(tok);
},true);

/* ---------- token от bulmarket24 (?bmt_cart=…) ---------- */
async function init(){
  const q=new URLSearchParams(location.search), nt=q.get('bmt_cart');
  if(nt){
    q.delete('bmt_cart');
    history.replaceState(null,'',location.pathname+(q.toString()?'?'+q:'')+location.hash);
    const old=tok;
    save(nt);
    if(old&&uid(old)&&uid(old)!==uid(nt)){
      /* друга количка: това, което е било избрано тук, се добавя към нея */
      try{const oc=await api('/cart','GET',null,old);for(const i of oc.items)await api('/cart/add-item','POST',{id:i.id,quantity:i.quantity,...(weekOf(i)?{bmt_week:weekOf(i)}:{})})}catch(e){}
    }
  }
  if(tok)await load();
}
window.BMTCart={addWeek,toast,go:()=>{location.href=shopUrl('kolichka/')}};
init().catch(()=>{});
/* върнал се е от bulmarket24 в същия раздел - опресни бройката */
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&tok)load().catch(()=>{})});
window.addEventListener('pageshow',e=>{if(e.persisted&&tok)load().catch(()=>{})});
})();
