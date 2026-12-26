/* Седмичните менюта (3 и 4 рецепти): клиентът сменя всяко ястие с който и да е сет (и с еднакви), цената се преизчислява веднага.
   Данните са в BMT_I18N.menu (build.py от data/menu.json); живите цени идват от app.js (събитие bmt-live).
   Цена: сборът на продуктите → цената на отделните сетове (−5%) → още −5% за менюто.
   Същата сметка прави и bulmarket24 (Code Snippet „BulMarket Table - седмични менюта“): всеки сет × 0,95, закръглено до цент. */
(function(){
const T=window.BMT_I18N, M=T.menu; if(!M)return;
const $$=(s,r)=>(r||document).querySelectorAll(s), esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmt=c=>{const s=(c/100).toFixed(2);return (T.html_lang==='en'?s:s.replace('.',','))+' €'};
const cents=v=>Math.round(v*100), week=c=>Math.floor((c*Math.round((1-M.extra)*100)+50)/100);
try{localStorage.removeItem('bmt_week')}catch(e){} // смените вече не се помнят (старите записи се чистят)
const S=id=>M.sets[id];
const optsOf=sl=>Object.keys(M.sets).filter(id=>sl.cats.includes(S(id).cat));
const ALL=Object.keys(M.sets), pick={};
const qty=w=>+document.querySelector(`#set-${w.id} .qty span`).textContent||1;

/* менюто тръгва от нашето предложение (menu.json); изчерпан сет се сменя с наличен.
   Смените важат, докато човекът е на менюто - reset() връща предложението (в кошницата остава каквото е избрал) */
function init(){
  M.weeks.forEach(w=>{
    pick[w.id]=w.slots.map((sl,k)=>{
      const o=optsOf(sl), good=id=>id&&S(id)&&S(id).ok; // sl.cats е само за началото; човекът може да избере всичко
      return [pick[w.id]&&pick[w.id][k],w.def[k]].find(good)||o.find(good)||ALL.find(good)||o[0];
    });
  });
}
function sums(w){
  const c=pick[w.id].map(S);
  return{reg:c.reduce((a,x)=>a+cents(x.reg),0),sale:c.reduce((a,x)=>a+cents(x.sale),0),now:c.reduce((a,x)=>a+week(cents(x.sale)),0),ok:c.every(x=>x.ok)};
}
function diff(a,b){const d=week(cents(S(a).sale))-week(cents(S(b).sale));return d===0?T.week_same:(d>0?'+':'−')+fmt(Math.abs(d))}

function prices(w){
  const p=sums(w), box=document.getElementById('set-'+w.id), q=qty(w);
  [box,...$$(`[data-week="${w.id}"]`)].forEach(r=>{
    const n=r===box?q:1; // горе - за избрания брой, в картите - за едно меню
    r.querySelector('.w1').textContent=fmt(p.reg*n);r.querySelector('.w2').textContent=fmt(p.sale*n);r.querySelector('.w3').textContent=fmt(p.now*n);
    r.querySelector('.w1').title=T.week_was1;r.querySelector('.w2').title=T.week_was2;r.querySelector('.w3').title=T.week_now;
  });
  const each=box.querySelector('.each');each.hidden=q<2;each.textContent=q+' × '+fmt(p.now);
  box.querySelector('.save').textContent=T.week_save.replace('{x}',fmt((p.reg-p.now)*q));
  return p;
}
const swapBtn=(id,k)=>`<button type="button" class="btn sm swap" data-k="${k}" aria-haspopup="dialog" aria-label="${esc(T.week_swap+': '+S(id).t)}">⇄ ${esc(T.week_swap)}</button>`;
function draw(w){
  const p=prices(w), box=document.getElementById('set-'+w.id), ids=pick[w.id];
  $$(`[data-mosaic="${w.id}"]`).forEach(m=>{const big=box.contains(m);
    m.innerHTML=ids.map((id,k)=>`<i style="background-image:url('${S(id).img}')">${big?swapBtn(id,k):''}</i>`).join('')});
  const go=box.querySelector('a.order'), add=box.querySelector('.addcart');
  go.textContent=p.ok?T.order:T.out_of_stock; add.hidden=!p.ok;
  if(p.ok){go.removeAttribute('aria-disabled');go.href='#'+w.id}else{go.setAttribute('aria-disabled','true');go.removeAttribute('href')}

  box.querySelector('.slots').innerHTML=ids.map((id,k)=>{
    const x=S(id);
    return `<div class="slot"><div class="slot-n">${esc(M.cats[x.cat])}</div><div class="slot-p" style="background-image:url('${x.img}')"></div>
      <div class="slot-t"><b>${esc(x.t)}</b><small>${esc(x.fact)}</small><div class="slot-r"><span><span class="was">${fmt(cents(x.sale))}</span> <span class="p">${fmt(week(cents(x.sale)))}</span></span></div>${swapBtn(id,k)}</div></div>`;
  }).join('');
  box.querySelector('.winc').innerHTML=[...new Set(ids)].map(id=>{
    const u=document.querySelector(`#set-${CSS.escape(id)} ul.k`), n=ids.filter(i=>i===id).length;
    return `<div><b>${n>1?n+' × ':''}${esc(S(id).t)}</b><ul class="k">${u?u.innerHTML:''}</ul><a class="rec" href="#${id}" data-open="${id}">${esc(T.week_recipe)} →</a></div>`;
  }).join('');
}

/* прозорецът за смяна: всички сетове по категории, един сет може да се избере и няколко пъти */
const dlg=document.createElement('dialog');dlg.className='pick';document.body.appendChild(dlg);
let back=null;
function choose(w,k,from){
  const ids=pick[w.id], cur=ids[k];
  back=()=>{const b=document.querySelector(`#set-${w.id} ${from} .swap[data-k="${k}"]`);if(b)b.focus({preventScroll:true})};
  const opt=i=>{const x=S(i), n=ids.filter(y=>y===i).length;
    const inf=!x.ok?esc(T.out_of_stock):i===cur?'✓ '+esc(T.week_chosen):fmt(week(cents(x.sale)))+' · '+diff(i,cur);
    return `<button type="button" class="opt${i===cur?' on':''}" data-id="${i}"${x.ok?'':' disabled'}><i style="background-image:url('${x.img}')"></i><span><b>${esc(x.t)}</b><small>${inf}${n&&x.ok&&!(n===1&&i===cur)?' · '+esc(T.week_in.replace('{n}',n)):''}</small></span></button>`};
  dlg.innerHTML=`<div class="pick-h"><div><h3>${esc(T.week_pick)}</h3><p>${esc(T.week_instead.replace('{x}',S(cur).t))}</p></div><button type="button" class="pick-x" aria-label="${esc(T.week_close)}">×</button></div><div class="pick-b">`+
    Object.keys(M.cats).map(c=>{const o=ALL.filter(i=>S(i).cat===c);return o.length?`<h4>${esc(M.cats[c])}</h4><div class="opts-l">${o.map(opt).join('')}</div>`:''}).join('')+`</div>`;
  dlg.onclick=e=>{
    const o=e.target.closest('.opt');
    if(o){ids[k]=o.dataset.id;draw(w);dlg.close()}
    else if(e.target===dlg||e.target.closest('.pick-x'))dlg.close();
  };
  dlg.showModal();document.body.classList.add('noscroll');
  dlg.querySelector('.pick-b').scrollTop=0;
}
dlg.addEventListener('close',()=>{document.body.classList.remove('noscroll');if(back)back()});
const drawAll=()=>M.weeks.forEach(draw);

function reset(id){
  const w=M.weeks.find(x=>x.id===id);if(!w)return;
  delete pick[id];document.querySelector(`#set-${id} .qty span`).textContent=1;
  init();draw(w);
}
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('.tabs button[data-f],.mini[data-week],.g a.view');
  if(b)reset(b.dataset.f||b.dataset.id);
},true);
/* върнат с „Назад“ от друга страница: браузърът пази старото състояние */
window.addEventListener('pageshow',e=>{if(e.persisted)M.weeks.forEach(w=>reset(w.id))});

M.weeks.forEach(w=>{
  const box=document.getElementById('set-'+w.id);
  box.addEventListener('click',async e=>{
    const sw=e.target.closest('.swap'), rec=e.target.closest('.rec'), go=e.target.closest('a.order'), add=e.target.closest('.addcart');
    if(e.target.closest('.qty'))prices(w);
    else if(sw)choose(w,+sw.dataset.k,sw.closest('.mosaic')?'.mosaic':'.slots');
    else if(rec){e.preventDefault();document.dispatchEvent(new CustomEvent('bmt-open',{detail:rec.dataset.open}))}
    else if(go||add){
      e.preventDefault();const b=go||add;if(b.getAttribute('aria-disabled')||b.classList.contains('busy'))return;
      const pids=pick[w.id].map(i=>S(i).pid).sort((a,b)=>a-b), q=+box.querySelector('.qty span').textContent||1;
      b.classList.add('busy');
      try{await BMTCart.addWeek(w.id+':'+pids.join('-'),pids,q);if(go)BMTCart.go();else BMTCart.toast()}
      catch(err){alert(T.cart_error)}
      b.classList.remove('busy');
    }
  });
});
document.addEventListener('bmt-live',e=>{
  Object.values(M.sets).forEach(x=>{const c=e.detail[String(x.pid)];if(c){x.reg=+c.regular;x.sale=+c.sale;x.ok=!!c.in_stock}});
  init();drawAll();
});
init();drawAll();
})();
