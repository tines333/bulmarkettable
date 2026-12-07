/* Сиси - консултантът (server.py /api/agent/chat → Claude). Показва се само ако сървърът има ключ (/api/agent). */
(function(){
const T=window.BMT_I18N, $=s=>document.querySelector(s), $$=s=>document.querySelectorAll(s);
const PHONE='+31 6 24157820', KEY='bmt_agent_'+T.html_lang;
let msgs=[];
try{msgs=JSON.parse(sessionStorage.getItem(KEY)||'[]')}catch(e){}
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
/* линкове и телефон да се натискат */
const fmt=s=>esc(s).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g,'<a href="$1">$1</a>')
  .replace(/(\+31[\d\s]{9,13}\d)/g,m=>`<a href="tel:${m.replace(/\s/g,'')}">${m}</a>`).replace(/\n/g,'<br>');

const box=document.createElement('div');
box.className='chat';box.hidden=true;box.setAttribute('role','dialog');box.setAttribute('aria-label',T.agent_title);
box.innerHTML=`<div class="chat-h"><img src="/assets/img/sisi-face.webp" alt="" width="40" height="40"><div><b>${T.agent_title}</b><small>${T.agent_sub}</small></div>
  <button class="chat-x" type="button" aria-label="${T.agent_close}">×</button></div>
  <div class="chat-log" aria-live="polite"></div>
  <form class="chat-f"><textarea rows="1" maxlength="1000" placeholder="${T.agent_ph}" aria-label="${T.agent_ph}"></textarea><button class="btn" type="submit">${T.agent_send}</button></form>`;
document.body.appendChild(box);
const log=box.querySelector('.chat-log'), form=box.querySelector('form'), ta=box.querySelector('textarea'), send=form.querySelector('button');

function bubble(role,text,cls){
  const d=document.createElement('div');d.className='msg '+(role==='user'?'me':'her')+(cls?' '+cls:'');
  d.innerHTML=role==='user'?esc(text).replace(/\n/g,'<br>'):fmt(text);
  log.appendChild(d);log.scrollTop=log.scrollHeight;return d;
}
function draw(){log.innerHTML='';bubble('assistant',T.agent_greet);msgs.forEach(m=>bubble(m.role,m.content))}
const save=()=>sessionStorage.setItem(KEY,JSON.stringify(msgs.slice(-20)));
function open(){box.hidden=false;document.body.classList.add('chat-on');if(!log.children.length)draw();setTimeout(()=>ta.focus(),50)}
function close(){box.hidden=true;document.body.classList.remove('chat-on')}
box.querySelector('.chat-x').onclick=close;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!box.hidden)close()});

form.addEventListener('submit',async e=>{
  e.preventDefault();
  const q=ta.value.trim();if(!q||send.disabled)return;
  ta.value='';ta.style.height='';
  msgs.push({role:'user',content:q});save();bubble('user',q);
  const wait=bubble('assistant','…','typing');send.disabled=true;
  try{
    const r=await fetch('/api/agent/chat',{method:'POST',headers:{'Content-Type':'application/json','X-BMT':'1'},body:JSON.stringify({lang:T.html_lang,messages:msgs})});
    const d=await r.json();
    if(!r.ok||!d.reply)throw d;
    msgs.push({role:'assistant',content:d.reply});save();
    wait.remove();bubble('assistant',d.reply);
  }catch(err){
    wait.remove();bubble('assistant',T.agent_err.replace('{phone}',PHONE));
    msgs.pop();save();
  }
  send.disabled=false;ta.focus();
});
ta.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();form.requestSubmit()}});
ta.addEventListener('input',()=>{ta.style.height='';ta.style.height=Math.min(ta.scrollHeight,120)+'px'});

fetch('/api/agent').then(r=>r.json()).then(d=>{
  if(!d.on)return;
  $$('.sisi,.sisi-fab').forEach(b=>{b.hidden=false;b.addEventListener('click',open)});
  /* кръгчето долу вдясно - само когато голямата Сиси в колонката не се вижда (и на телефон) */
  const big=$('.sisi'),fab=$('.sisi-fab');
  if(big&&fab&&'IntersectionObserver' in window)new IntersectionObserver(([en])=>fab.classList.toggle('away',en.isIntersecting&&getComputedStyle(big).display!=='none')).observe(big);
  if(msgs.length&&sessionStorage.getItem(KEY+'_open'))open();
}).catch(()=>{});
window.addEventListener('pagehide',()=>sessionStorage.setItem(KEY+'_open',box.hidden?'':'1'));
})();
