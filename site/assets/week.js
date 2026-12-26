/* Седмичните менюта (3 и 4 рецепти): клиентът сменя всяко ястие, цената се преизчислява веднага.
   Данните са в BMT_I18N.menu (build.py от data/menu.json); живите цени идват от app.js (събитие bmt-live).
   Цена: сборът на продуктите → цената на отделните сетове (−5%) → още −5% за менюто.
   Същата сметка прави и bulmarket24 (Code Snippet „BulMarket Table - седмични менюта“): всеки сет × 0,95, закръглено до цент. */
(function(){
const T=window.BMT_I18N, M=T.menu; if(!M)return;
const $$=(s,r)=>(r||document).querySelectorAll(s), esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmt=c=>{const s=(c/100).toFixed(2);return (T.html_lang==='en'?s:s.replace('.',','))+' €'};
const cents=v=>Math.round(v*100), week=c=>Math.floor((c*Math.round((1-M.extra)*100)+50)/100);
const KEY='bmt_week';
let saved={}; try{saved=JSON.parse(localStorage.getItem(KEY))||{}}catch(e){}
const S=id=>M.sets[id];
const optsOf=sl=>Object.keys(M.sets).filter(id=>sl.cats.includes(S(id).cat));
const pick={}, opened={};

/* начално меню: последно избраното от човека, иначе това от menu.json; изчерпан сет се сменя с наличен */
function init(){
  M.weeks.forEach(w=>{
    const old=saved[w.id]||[];
    pick[w.id]=w.slots.map((sl,k)=>{
      const o=optsOf(sl), good=id=>id&&o.includes(id)&&S(id).ok;
      return [pick[w.id]&&pick[w.id][k],old[k],w.def[k]].find(good)||o.find(good)||o[0];
    });
  });
}
function sums(w){
  const c=pick[w.id].map(S);
  return{reg:c.reduce((a,x)=>a+cents(x.reg),0),sale:c.reduce((a,x)=>a+cents(x.sale),0),now:c.reduce((a,x)=>a+week(cents(x.sale)),0),ok:c.every(x=>x.ok)};
}
function diff(a,b){const d=week(cents(S(a).sale))-week(cents(S(b).sale));return d===0?T.week_same:(d>0?'+':'−')+fmt(Math.abs(d))}

function draw(w){
  const p=sums(w), box=document.getElementById('set-'+w.id);
  [box,...$$(`[data-week="${w.id}"]`)].forEach(r=>{
    r.querySelector('.w1').textContent=fmt(p.reg);r.querySelector('.w2').textContent=fmt(p.sale);r.querySelector('.w3').textContent=fmt(p.now);
    r.querySelector('.w1').title=T.week_was1;r.querySelector('.w2').title=T.week_was2;r.querySelector('.w3').title=T.week_now;
  });
  $$(`[data-mosaic="${w.id}"]`).forEach(m=>{m.innerHTML=pick[w.id].map(id=>`<i style="background-image:url('${S(id).img}')"></i>`).join('')});
  box.querySelector('.save').textContent=T.week_save.replace('{x}',fmt(p.reg-p.now));
  const go=box.querySelector('a.order'), add=box.querySelector('.addcart');
  go.textContent=p.ok?T.order:T.out_of_stock; add.hidden=!p.ok;
  if(p.ok){go.removeAttribute('aria-disabled');go.href='#'+w.id}else{go.setAttribute('aria-disabled','true');go.removeAttribute('href')}

  box.querySelector('.slots').innerHTML=w.slots.map((sl,k)=>{
    const id=pick[w.id][k], x=S(id), on=opened[w.id]===k, o=optsOf(sl);
    return `<div class="slot${on?' on':''}"><div class="slot-n">${esc(sl.name)}</div><div class="slot-p" style="background-image:url('${x.img}')"></div>
      <div class="slot-t"><b>${esc(x.t)}</b><small>${esc(x.fact)}</small><div class="slot-r"><span><span class="was">${fmt(cents(x.sale))}</span> <span class="p">${fmt(week(cents(x.sale)))}</span></span></div>
      <button type="button" class="btn sm swap" data-k="${k}" aria-expanded="${on}">⇄ ${esc(on?T.week_close:T.week_swap)}</button></div></div>`+
      (on?`<div class="opts" role="group" aria-label="${esc(T.week_pick)}"><h4>${esc(T.week_pick)}: ${esc(sl.name)}</h4><div class="opts-l">`+
        o.map(i=>`<button type="button" class="opt${i===id?' on':''}" data-k="${k}" data-id="${i}"${S(i).ok?'':' disabled'}><i style="background-image:url('${S(i).img}')"></i><span><b>${esc(S(i).t)}</b><small>${i===id?'✓ '+esc(T.week_chosen):S(i).ok?fmt(week(cents(S(i).sale)))+' · '+diff(i,id):esc(T.out_of_stock)}</small></span></button>`).join('')+
        (o.length<2?`<p>${esc(T.week_only)}</p>`:'')+`</div></div>`:'');
  }).join('');
  box.querySelector('.winc').innerHTML=pick[w.id].map(id=>{
    const u=document.querySelector(`#set-${CSS.escape(id)} ul.k`);
    return `<div><b>${esc(S(id).t)}</b><ul class="k">${u?u.innerHTML:''}</ul><a class="rec" href="#${id}" data-open="${id}">${esc(T.week_recipe)} →</a></div>`;
  }).join('');
}
const drawAll=()=>M.weeks.forEach(draw);

M.weeks.forEach(w=>{
  const box=document.getElementById('set-'+w.id);
  box.addEventListener('click',async e=>{
    const sw=e.target.closest('.swap'), op=e.target.closest('.opt'), rec=e.target.closest('.rec'), go=e.target.closest('a.order'), add=e.target.closest('.addcart');
    if(sw){const k=+sw.dataset.k;opened[w.id]=opened[w.id]===k?-1:k;draw(w);
      const n=box.querySelector(`.swap[data-k="${k}"]`);n.focus({preventScroll:true});
      const o=box.querySelector('.opts');if(o)o.scrollIntoView({behavior:'smooth',block:'nearest'})}
    else if(op){const k=+op.dataset.k;pick[w.id][k]=op.dataset.id;opened[w.id]=-1;saved[w.id]=pick[w.id];try{localStorage.setItem(KEY,JSON.stringify(saved))}catch(_){}
      draw(w);const n=box.querySelector(`.swap[data-k="${k}"]`);n.focus({preventScroll:true});n.closest('.slot').scrollIntoView({behavior:'smooth',block:'nearest'})}
    else if(rec){e.preventDefault();document.dispatchEvent(new CustomEvent('bmt-open',{detail:rec.dataset.open}))}
    else if(go||add){
      e.preventDefault();const b=go||add;if(b.getAttribute('aria-disabled')||b.classList.contains('busy'))return;
      const pids=pick[w.id].map(i=>S(i).pid), q=+box.querySelector('.qty span').textContent||1;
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
