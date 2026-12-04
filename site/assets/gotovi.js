/* „Ако не ви се готви“: живи цени/наличност от bulmarket24 (Store API), снимки, бройка, групи.
   Кошницата е общата (assets/cart.js): бутоните .addcart и .opencart. */
(function(){
const T=window.BMT_I18N, $$=s=>document.querySelectorAll(s);
const fmt=v=>{const s=(+v).toFixed(2);return (T.html_lang==='en'?s:s.replace('.',','))+' €'};

/* цени и наличност - черновите (още непубликувани) Store API не ги връща -> остават скрити */
const cards=[...$$('.gt[data-pid]')].filter(c=>c.dataset.pid);
const ids=cards.map(c=>c.dataset.pid).join(',');
if(ids)fetch('https://bulmarket24.nl/wp-json/wc/store/v1/products?per_page=100&include='+ids).then(r=>r.json()).then(L=>{
  const by={};(L||[]).forEach(p=>by[p.id]=p);
  cards.forEach(c=>{
    const p=by[c.dataset.pid];
    c.hidden=!p;
    if(!p)return;
    const d=Math.pow(10,p.prices.currency_minor_unit||2), now=p.prices.price/d, reg=p.prices.regular_price/d;
    c.querySelector('.prices').innerHTML=(reg>now?`<span class="was">${fmt(reg)}</span>`:'')+`<span class="price">${fmt(now)}</span>`;
    const ok=p.is_in_stock!==false&&p.is_purchasable!==false;
    c.querySelector('.addcart').hidden=!ok;
    c.querySelector('.oos').hidden=ok;
    const m=c.querySelector('.more-shop');if(m&&p.permalink)m.href=p.permalink;
  });
  secs();
}).catch(()=>{});

/* снимките: малките сменят голямата */
$$('.gt-th button').forEach(b=>b.addEventListener('click',()=>{
  const c=b.closest('.gt');
  c.querySelector('.gt-main').src=b.dataset.src;
  c.querySelectorAll('.gt-th button').forEach(x=>x.classList.toggle('on',x===b));
}));

/* бройка */
$$('.gt .qty').forEach(q=>{
  const n=q.querySelector('span');
  q.addEventListener('click',e=>{const b=e.target.closest('button');if(b)n.textContent=Math.max(1,Math.min(20,(+n.textContent)+(+b.dataset.d)))});
});

/* групи: Всички / Ястия с месо / Постни … */
let grp='all';
function secs(){
  $$('.gsec').forEach(s=>{
    const any=[...s.querySelectorAll('.gt')].some(c=>!c.hidden);
    s.hidden=!any||(grp!=='all'&&s.dataset.grp!==grp);
  });
  $$('.gchips button').forEach(b=>{
    const s=document.querySelector(`.gsec[data-grp="${b.dataset.g}"]`);
    b.hidden=b.dataset.g!=='all'&&!(s&&[...s.querySelectorAll('.gt')].some(c=>!c.hidden));
  });
}
$$('.gchips button').forEach(b=>b.addEventListener('click',()=>{
  grp=b.dataset.g;
  $$('.gchips button').forEach(x=>x.classList.toggle('on',x===b));
  secs();
}));
secs();
})();
