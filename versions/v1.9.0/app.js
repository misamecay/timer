(function(){
'use strict';
const C=window.TimerCore, cfg=window.MECAY_TIMER_CONFIG||{}, $=id=>document.getElementById(id);
const overlay=document.body.dataset.overlay==='true';
const demo=new URLSearchParams(location.search).get('demo')==='1';
const shareQuery=new URLSearchParams((location.hash||'').slice(1)).get('share');
const shareRequested=shareQuery!==null;
const shareKey=shareQuery&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(shareQuery)?shareQuery:null;
let scope='shared',account=null,viewEpoch=0;

if(overlay)document.body.dataset.layout=new URLSearchParams(location.search).get('layout')==='vertical'?'vertical':'horizontal';
const icons={
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  timer:'<circle cx="12" cy="13" r="8"/><path d="M9 2h6M12 2v3M18 5l2-2M12 9v4l3 2"/>',
  share:'<path d="M8 12h8M14 5l7 7-7 7M12 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h7"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  logout:'<path d="M10 17l5-5-5-5M15 12H3M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  monitor:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  external:'<path d="M13 5h6v6M19 5l-8 8M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
  keyboard:'<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  play:'<path d="m8 5 12 7-12 7z"/>',
  pause:'<path d="M9 5v14M15 5v14"/>',
  restart:'<path d="M3 12a9 9 0 1 1 3 7M3 12V5M3 12h7"/>',
  reset:'<rect x="6" y="6" width="12" height="12" rx="2"/>',
  edit:'<path d="m15 5 4 4M4 20l4-1L20 7a2 2 0 0 0-3-3L5 16z"/>',
  trash:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>'
};
const icon=name=>'<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+(icons[name]||'')+'</svg></span>';
document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon).replace(/^<span[^>]*>|<\/span>$/g,''));
let rows=[],client=null,admin=false,sessionPresent=false,initial=false,online=false,realtime=false,inFlight=null,again=false,clock=null,lastSuccess=0,toastId,editing=null,deleting=null;
const busy=new Set(),lastRendered=new Map(),undoMap=new Map();
let adjustment=null,notificationOffsets=[],clockRestartRow=null;
let lastLayout='';
const demoKey='mecay-timer-demo-v1';
const demoOrderKey='mecay-timer-demo-order';
let ordering=C.listOrder(),orderDraft=[],orderRevision=0,draggedId=null;
let timerLook,batchLook;
const statuses={running:'CANLI',paused:'DURAKLATILDI',finished:'HAZIR',expired:'BİTTİ',idle:'BEKLEMEDE'};
function now(){return clock?clock.server+(performance.now()-clock.local):Date.now()}
function setClock(server,t0,t1){
  if(!Number.isFinite(server))return;
  const rtt=t1-t0;
  if(clock && rtt>2500)return;
  clock={server:server+rtt/2,local:t1,rtt};
}
function configured(){
  try{
    const u=new URL(cfg.supabaseUrl);
    if(u.protocol!=='https:'||!cfg.supabaseKey)return false;
    if(cfg.supabaseKey.startsWith('sb_secret_'))return false;
    if(cfg.supabaseKey.startsWith('eyJ')){
      const payload=JSON.parse(atob(cfg.supabaseKey.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
      if(payload.role!=='anon')return false;
    }else if(!cfg.supabaseKey.startsWith('sb_publishable_'))return false;
    return true;
  }catch{return false}
}
function connection(status,message){
  online=status==='online'||status==='demo';
  if(!overlay){
    $('connection').className='connection '+status;
    $('connection-text').textContent=message;
    $('connection').title=message;
  }
}
function errorBanner(message){if(!overlay){$('error-banner').hidden=!message;$('error-banner').textContent=message||''}}
function toast(message){if(overlay)return;clearTimeout(toastId);$('toast').textContent=message;$('toast').hidden=false;toastId=setTimeout(()=>$('toast').hidden=true,4200)}
function getUrl(file,includeDemo=true){
  const u=new URL(file,location.href);
  if(demo&&includeDemo)u.searchParams.set('demo','1');
  return u.href;
}
async function copy(value){try{await navigator.clipboard.writeText(value);toast('Bağlantı kopyalandı.')}catch{window.prompt('Bağlantıyı kopyala:',value)}}
function setAdmin(value){
  const changed=admin!==value;
  admin=value;
  if(overlay)return;
  document.querySelectorAll('.admin-only').forEach(el=>el.hidden=!admin);
  $('login').hidden=(demo?admin:sessionPresent)||(!demo&&!configured());
  $('logout').hidden=demo?!admin:!sessionPresent;
  accountUi();
  $('view-label').textContent=admin?'YÖNETİM PANELİ':'CANLI TAKİP';
  $('page-title').innerHTML=admin?'Sayaç yönetimi<span class="gold-text">.</span>':'Canlı sayaçlar<span class="gold-text">.</span>';
  $('page-description').textContent=admin?'Sayaçlarını başlat, yönet ve yayına al.':'Tüm sayaçlar tek bir ortak zamanla senkronize.';
  $('list-title').textContent='Aktif sayaçlar';
  if(changed){
    lastLayout='';
    if(!admin){for(const id of ['timer-dialog','delete-dialog','adjust-dialog','clock-restart-dialog','order-dialog'])if($(id).open)$(id).close()}
  }
}
function getDemoRows(){
  const raw=localStorage.getItem(demoKey);
  if(raw){const parsed=JSON.parse(raw);if(Array.isArray(parsed))return parsed}
  const t=Date.now();
  const r=[['Sayaç 1',300,222],['Sayaç 2',300,98]].map(([name,d,l],i)=>({
    id:crypto.randomUUID(),name,duration_seconds:d,cycle_seconds:d,state:'running',
    end_at:new Date(t+l*1000).toISOString(),paused_ms:null,broadcast:true,
    created_at:new Date(t+i).toISOString(),updated_at:new Date(t).toISOString(),version:1,notify_start:false,notify_offsets:[]
  }));
  localStorage.setItem(demoKey,JSON.stringify(r));return r;
}
function pullDemo(){
  try{rows=C.order(getDemoRows());ordering=C.listOrder(JSON.parse(localStorage.getItem(demoOrderKey)||'null'));initial=true;lastSuccess=performance.now();clock=null;connection('demo','Yerel demo');errorBanner('')}
  catch(e){connection('offline','Demo depolaması kapalı');errorBanner('Demo yerel depolamaya erişemiyor. Tarayıcı izinlerini kontrol et.')}
  render();
}
function getGroups(){
  const t=now();
  const entries=rows.map((row,index)=>({row,index,state:C.stateOf(row,t)}));
  const stale=overlay&&!demo&&performance.now()-lastSuccess>45000;
  const active=stale?[]:C.sortEntries(entries.filter(o=>o.state.visible&&!C.upcoming(o.row,o.state)&&(!overlay||o.row.broadcast)),ordering);
  const upcoming=admin?C.sortEntries(entries.filter(o=>C.upcoming(o.row,o.state)),C.listOrder()):[];
  const inactive=admin?entries.filter(o=>!o.state.visible):[];
  return {active,upcoming,inactive};
}
function canUndo(row){const u=undoMap.get(row.id);return !!u&&u.version===row.version&&u.expires>now()}
function render(){
  if(!initial)return;
  const groups=getGroups();
  const groupList=overlay?[[groups.active,$('timer-list')]]:[
    [groups.active,$('timer-list')],[groups.upcoming,$('upcoming-list')],[groups.inactive,$('inactive-list')]
  ];
  const key=(admin?'admin':'view')+'|'+groupList.map(([members])=>
    members.map(o=>o.row.id+':'+o.row.version+':'+o.state.status+':'+busy.has(o.row.id)+':'+canUndo(o.row)).join(',')).join('|');
  if(key!==lastLayout){
    lastLayout=key;lastRendered.clear();
    for(const [members,list] of groupList){
      list.replaceChildren();
      for(const o of members){
        const node=makeCard(o.row,o.state,o.index);
        list.append(node.el);lastRendered.set(o.row.id,node);
      }
    }
  }
  if(!overlay){
    $('active-count').textContent=groups.active.filter(o=>o.state.status!=='finished').length;
    $('broadcast-count').textContent=groups.active.filter(o=>o.row.broadcast).length;
    $('timer-count').textContent=groups.active.length+' sayaç';
    $('upcoming-panel').hidden=groups.upcoming.length===0;
    $('upcoming-count').textContent=groups.upcoming.length+' sayaç';
    $('inactive-panel').hidden=groups.inactive.length===0;
    $('empty').hidden=groups.active.length+groups.upcoming.length+groups.inactive.length!==0;
    $('empty-title').textContent=admin?'Henüz sayaç oluşturulmadı.':'Şu anda aktif sayaç yok.';
    $('empty-description').textContent=admin?'İlk sayacını oluşturarak geri sayımı başlat.':'Yeni bir sayaç görünür olduğunda listeye otomatik eklenir.';
    $('order-open').textContent=ordering.mode==='manual'?'Sıralama · Elle':'Sıralama · Süreye göre';
  }
  for(const [members] of groupList)for(const o of members){
    const node=lastRendered.get(o.row.id);
    updateCard(node,o.state,o.row);
    if(node?.waiting){
      const until=C.format(o.state.left-C.displayLead(o.row)*1000);
      node.waiting.textContent=o.state.status==='paused'?'Duraklatıldı · gösterim bekleniyor':until+' sonra listede';
    }
  }
  if(!overlay&&$('adjust-dialog').open)refreshAdjustPreview();
  if(!overlay&&$('timer-dialog').open&&$('timer-mode').value==='clock'&&!editing)refreshClockPreview('target-date','target-time','target-preview');
  if(!overlay&&$('clock-restart-dialog').open)refreshClockPreview('restart-date','restart-time','restart-preview');
  for(const [id,u] of undoMap)if(u.expires<=now())undoMap.delete(id);
}
function makeEl(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
function makeBtn(label,ic,cls,onClick,title){
  const b=makeEl('button','btn '+cls);
  b.type='button';b.innerHTML=icon(ic)+(label?'<span></span>':'');
  if(label)b.lastElementChild.textContent=label;
  if(title){b.title=title;b.setAttribute('aria-label',title)}
  b.addEventListener('click',onClick);return b;
}
function makeOverlayCard(row,s){
  const el=makeEl('article','timer-card obs-card');el.dataset.id=row.id;
  const dial=makeEl('div','obs-dial'),ring=makeEl('div','obs-ring'),inner=makeEl('div','obs-ring-inner');
  inner.innerHTML=icon('timer');ring.innerHTML=C.RING_SVG;ring.append(inner);dial.append(ring);
  const content=makeEl('div','obs-content'),top=makeEl('div','obs-top');
  const name=makeEl('h3','timer-name',row.name),pill=makeEl('span','obs-state',statuses[s.status]);top.append(name,pill);
  const time=makeEl('div','timer-time',C.format(s.left));time.setAttribute('aria-label','Kalan süre');
  content.append(top,time);el.append(dial,content);
  return {el,time,ring,pill};
}
function makeCard(row,s,index){
  if(overlay)return makeOverlayCard(row,s);
  const el=makeEl('article','timer-card');el.dataset.id=row.id;
  const top=makeEl('div','timer-top'),mark=makeEl('span','mark');mark.innerHTML=icon('timer');
  const name=makeEl('h3','timer-name',row.name),pill=makeEl('span','state-pill',statuses[s.status]);
  top.append(mark,name,pill);
  const time=makeEl('div','timer-time',C.format(s.left));time.setAttribute('aria-label','Kalan süre');
  const track=makeEl('div','progress-track'),bar=makeEl('div','progress-bar');track.append(bar);track.setAttribute('aria-hidden','true');
  el.append(top,time,track);
  const waiting=admin&&C.upcoming(row,s)?makeEl('p','display-waiting'):null;
  if(waiting)el.append(waiting);
  if(!overlay){
    const meta=makeEl('div','timer-meta');
    const base=row.state==='idle'?row.duration_seconds:row.cycle_seconds;
    const label=row.daily_repeat?'Her gün '+new Date(s.end).toLocaleTimeString('tr-TR',{timeZone:'Europe/Istanbul',hour:'2-digit',minute:'2-digit',second:'2-digit'})+' TSİ':null;
    meta.append(makeEl('span','',label||(row.timer_mode==='clock'?(row.end_at?'Bitiş (TSİ): '+new Date(row.end_at).toLocaleTimeString('tr-TR',{timeZone:'Europe/Istanbul',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'Saate göre'):'Tur süresi: '+C.format(base*1000))),makeEl('span','',s.status==='finished'?C.finishHold(row)+' sn boyunca görünür':s.status==='expired'?'Tur tamamlandı':s.status==='idle'?'Başlatılmaya hazır':'Kalan süre'));
    el.append(meta);
    const labels=[];
    if(row.notify_start)labels.push('Başlangıç');
    for(const sec of [...(row.notify_offsets||[])].sort((a,b)=>b-a))labels.push(C.milestoneLabel(sec));
    if(labels.length||admin){
      const notice=makeEl('div','timer-notifications'),bell=makeEl('span','icon');bell.innerHTML=icon('bell').replace(/^<span[^>]*>|<\/span>$/g,'');
      notice.append(bell,makeEl('span','',labels.length?labels.join(' · '):'Bildirim zamanı seçilmedi'));
      el.append(notice);
    }
  }
  if(admin&&!overlay){
    const actions=makeEl('div','card-actions');
    if(!row.daily_repeat){
      const primary=makeBtn(s.status==='idle'?'Başlat':'Tekrar başlat',s.status==='idle'?'play':'restart','gold primary-action',()=>startTimer(row));
      actions.append(primary);
      if(s.status==='running')actions.append(makeBtn('','pause','outline icon-btn',()=>mutate('pause',row),'Duraklat'));
      else if(s.status==='paused')actions.append(makeBtn('','play','outline icon-btn',()=>mutate('resume',row),'Devam et'));
      if(s.status!=='idle')actions.append(makeBtn('','reset','outline icon-btn',()=>mutate('reset',row),'Sıfırla'));
    }
    actions.append(makeBtn('','edit','ghost icon-btn',()=>openTimer(row),'Düzenle'),makeBtn('','trash','ghost icon-btn',()=>openDelete(row),'Sil'));
    el.append(actions);
    if(!row.daily_repeat&&['running','paused'].includes(s.status)){
      const adjust=makeEl('div','adjust-controls');
      const heading=makeEl('div','adjust-heading','Kalan süreyi düzelt');
      adjust.append(heading);
      const buttons=makeEl('div','adjust-grid');
      for(const n of [-60,-10,-1,60,10,1]){
        const b=makeEl('button','adjust-button '+(n<0?'negative':'positive'),(n>0?'+':'')+n+' sn');
        b.type='button';b.setAttribute('aria-label',(n>0?'+':'')+n+' saniye düzelt');b.onclick=()=>openAdjust(row,n);buttons.append(b);
      }
      adjust.append(buttons);el.append(adjust);
    }
    if(canUndo(row)){
      const undo=makeBtn('Son düzeltmeyi geri al','restart','outline undo-button',()=>mutate('undo_adjust',row));el.append(undo);
    }
    const bottom=makeEl('div','card-bottom'),label=makeEl('label','switch-label broadcast-label'+(row.broadcast?' on':''));
    const input=makeEl('input');input.type='checkbox';input.checked=row.broadcast;input.setAttribute('aria-label',row.name+' yayına al');
    const sw=makeEl('span','switch'),txt=makeEl('span','',row.broadcast?'Yayına açık':'Yayına kapalı');label.append(input,sw,txt);
    input.addEventListener('change',()=>{input.checked=row.broadcast;mutate('broadcast',row,{broadcast:!row.broadcast})});
    bottom.append(label);
    if(!row.daily_repeat&&index<9){const key=makeEl('div','key-badge');key.append(makeEl('kbd','',String(index+1)),makeEl('span','','Kısayol'));bottom.append(key)}
    el.append(bottom);
    if(busy.has(row.id))el.querySelectorAll('button,input').forEach(e=>e.disabled=true);
  }
  return {el,time,bar,pill,waiting};
}
function updateCard(node,s,row){
  if(!node)return;
  const val=C.format(s.left);
  if(node.time.textContent!==val)node.time.textContent=val;
  node.time.classList.toggle('long',val.length>5);
  if(node.bar)node.bar.style.width=(s.progress*100).toFixed(2)+'%';
  if(node.ring)C.setRing(node.ring,s.progress);
  const level=C.level(s);
  node.el.className='timer-card '+(node.ring?'obs-card ':'')+level+' '+s.status;
  C.applyLook(node.el,row,level);
  if(node.pill)node.pill.textContent=statuses[s.status];
}
async function loadSdk(){
  if(window.supabase&&window.supabase.createClient)return;
  const urls=['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2','https://unpkg.com/@supabase/supabase-js@2'];
  for(const src of urls){
    try{
      await new Promise((resolve,reject)=>{
        const script=document.createElement('script');script.src=src;script.async=true;
        const timeout=setTimeout(()=>{script.remove();reject(Error('SDK timeout'))},10000);
        script.onload=()=>{clearTimeout(timeout);resolve()};
        script.onerror=()=>{clearTimeout(timeout);script.remove();reject(Error('SDK yüklenemedi'))};
        document.head.append(script);
      });
      if(window.supabase&&window.supabase.createClient)return;
    }catch{}
  }
  throw Error('Supabase bağlantı kütüphanesi yüklenemedi. İnternet bağlantını kontrol et.');
}
async function pull(){
  if(demo){pullDemo();return true}
  if(!client)return false;
  if(inFlight){again=true;return inFlight}
  inFlight=(async()=>{
    const t0=performance.now(),epoch=viewEpoch;
    try{
      const abort=new AbortController();
      const timeout=setTimeout(()=>abort.abort(),8000);
      let result;
      try{result=await client.rpc('lt_snapshot_v18',{p_list:scope,p_share:shareKey}).abortSignal(abort.signal)}finally{clearTimeout(timeout)}
      if(epoch!==viewEpoch)return false;
      if(result.error)throw Error(result.error.message);
      const data=result.data;
      if(!data||!Array.isArray(data.timers))throw Error('Geçersiz sunucu yanıtı.');
      const t1=performance.now();setClock(Number(data.server_ms),t0,t1);
      if(scope==='auto')scope=data.list==='mine'?'mine':'shared';
      rows=C.order(data.timers);ordering=C.listOrder(data.list_order);lastSuccess=performance.now();initial=true;
      connection('online','Canlı bağlantı');
      if(!overlay){
        $('dashboard').hidden=false;$('setup').hidden=true;
        setAdmin(sessionPresent&&data.can_edit===true);
        errorBanner('');
      }
      render();return true;
    }catch(e){
      if(epoch!==viewEpoch)return false;
      connection('offline','Bağlantı kesildi');
      if(!overlay&&!initial)$('setup').hidden=false;
      if(!overlay)errorBanner(initial?'Bağlantı koptu. Bilinen süreler ilerlemeye devam ediyor; yeni işlemler için bağlantının gelmesini bekle.':'Sunucuya bağlanılamadı. Supabase URL, anahtar ve SQL kurulumunu kontrol et. '+e.message);
      return false;
    }finally{
      inFlight=null;
      if(again){again=false;setTimeout(pull,30)}
    }
  })();
  return inFlight;
}
async function initOverlay(){
  if(shareRequested&&!shareKey){initial=true;render();return}
  async function refresh(){
    if(inFlight)return;
    const start=performance.now(),abort=new AbortController();
    const timeout=setTimeout(()=>abort.abort(),8000);
    inFlight=true;
    try{
      const response=await fetch(cfg.supabaseUrl+'/rest/v1/rpc/lt_snapshot_v18',{
        method:'POST',headers:{apikey:cfg.supabaseKey,'Content-Type':'application/json',Accept:'application/json'},
        body:JSON.stringify({p_list:'shared',p_share:shareKey}),signal:abort.signal,redirect:'error',cache:'no-store'
      });
      if(!response.ok)throw Error('OBS bağlantısı kullanılamıyor.');
      const data=await response.json();
      if(!Array.isArray(data.timers))throw Error('Geçersiz sayaç listesi.');
      setClock(Number(data.server_ms),start,performance.now());
      rows=C.order(data.timers);ordering=C.listOrder(data.list_order);lastSuccess=performance.now();initial=true;
      render();
    }catch{}finally{clearTimeout(timeout);inFlight=null}
  }
  await refresh();setInterval(refresh,1800);
}
async function initRemote(){
  try{
    await loadSdk();
    client=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseKey,{
      auth:{persistSession:!overlay,autoRefreshToken:!overlay,detectSessionInUrl:!overlay,
        storageKey:'mecay-timer-auth-v1'}
    });
    if(!overlay){
      const {data}=await client.auth.getSession();sessionPresent=!!data.session;
      if(sessionPresent){scope='auto';await fetchAccount();}
      client.auth.onAuthStateChange((event,session)=>{
        // SDK auth kilidinin içinde başka Supabase sorgusu beklenmez.
        sessionPresent=!!session;
        setTimeout(async()=>{if(!session){account=null;switchScope('shared')}else{await fetchAccount();await pull()}},0);
      });
    }
    if(!overlay)window.MecayPush?.attach(client);
    await pull();
    client.channel('lt-timer-updates').on('postgres_changes',{event:'*',schema:'public',table:'lt_timers'},()=>pull())
      .on('postgres_changes',{event:'*',schema:'public',table:'lt_list_settings'},()=>pull())
      .subscribe(status=>{realtime=status==='SUBSCRIBED';if(realtime)pull()});
    setInterval(()=>{if(!inFlight&&(performance.now()-lastSuccess>(realtime?10000:1800)))pull()},1000);
    if(!overlay)setInterval(()=>{if(sessionPresent)fetchAccount()},12000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)pull()});
    window.addEventListener('online',pull);
  }catch(e){connection('offline','Bağlantı yok');errorBanner(e.message);if(!overlay){$('login').disabled=true;if(!initial)$('setup').hidden=false;}}
}
async function mutate(action,row,params={},errorTarget=null){
  if(!admin||overlay)return false;
  if(!online&&!demo){const msg='Bağlantı yok. İşlem gönderilemedi.';if(errorTarget){errorTarget.textContent=msg;errorTarget.hidden=false}else toast(msg);return false}
  const id=row?.id||'new',actionStarted=now();
  if(busy.has(id))return false;
  busy.add(id);render();
  try{
    if(demo){
      let curr=getDemoRows(),r=curr.find(x=>x.id===row?.id),n=Date.now();
      if(action==='create'){
        const d=params.mode==='clock'?C.exactDuration(params.targetAt,n).duration:params.duration;let newRow={id:crypto.randomUUID(),name:params.name,timer_mode:params.mode||'duration',duration_seconds:d,cycle_seconds:d,state:'idle',end_at:null,paused_ms:null,broadcast:params.broadcast,created_at:new Date(n).toISOString(),updated_at:new Date(n).toISOString(),version:1,notify_start:!!params.notifyStart,notify_offsets:params.notifyOffsets||[]};
        if(params.start||params.mode==='clock')newRow=C.applyAction(newRow,'restart',n,params);
        curr.push({...newRow,...params.presentation});
      }else{
        if(!r||r.version!==row.version)throw Error('Sayaç değişti. Tekrar deneyin.');
        if(action==='delete')curr=curr.filter(x=>x.id!==id);
        else{
          const u=undoMap.get(id);
          const args=action==='undo_adjust'?{previous:u?.previous,expires:u?.expires}:params;
          curr=curr.map(x=>x.id===id?C.applyAction(x,action,n,args):x);
        }
      }
      localStorage.setItem(demoKey,JSON.stringify(curr));pullDemo();
    }else{
      const result=await client.rpc('lt_timer_v18',{p_list:scope,p_payload:{
        action,id:row?.id??null,version:row?.version??null,name:params.name??null,duration:params.duration??null,
        broadcast:params.broadcast??null,start:params.start??false,delta:params.delta??null,
        notify_start:scope==='shared'?params.notifyStart??null:false,
        notify_offsets:scope==='shared'?params.notifyOffsets??null:[],
        mode:params.mode??null,target_at:params.targetAt??null,look:params.presentation??null
      }});
      if(result.error)throw Error(result.error.code==='PGRST202'?'Supabase güncellemesi eksik. Paketteki SQL adımlarını uygula.':result.error.message);
      const ok=await pull();
      if(!ok)toast('İşlem kaydedildi; sunucu yenilemesi bekleniyor.');
    }
    if(action==='adjust')undoMap.set(id,{version:Number(row.version)+1,previous:row,expires:actionStarted+10000});
    else if(action!=='create')undoMap.delete(id);
    const messages={adjust:'Süre düzeltildi. 10 saniye geri alınabilir.',undo_adjust:'Son düzeltme geri alındı.',create:'Sayaç oluşturuldu.',restart:'Sayaç başlatıldı.',pause:'Sayaç duraklatıldı.',resume:'Sayaç devam ediyor.',reset:'Sayaç sıfırlandı.',edit:'Ayarlar kaydedildi.',delete:'Sayaç silindi.',broadcast:params.broadcast?'Yayın gösterimi açıldı.':'Yayın gösterimi kapatıldı.'};
    toast(messages[action]||'İşlem tamamlandı.');return true;
  }catch(e){
    const msg=e.message||'İşlem tamamlanamadı.';
    if(errorTarget){errorTarget.textContent=msg;errorTarget.hidden=false}else toast(msg);
    if(!demo)await pull();
    return false;
  }finally{busy.delete(id);render()}
}
function openAdjust(row,delta){
  if(!admin||row.daily_repeat||busy.has(row.id))return;
  adjustment={row,delta};$('adjust-name').textContent=row.name;$('adjust-error').hidden=true;
  $('adjust-submit').disabled=false;$('adjust-submit').textContent=(delta>0?'+':'')+delta+' sn uygula';
  $('adjust-dialog').showModal();refreshAdjustPreview();
}
function refreshAdjustPreview(){
  if(!adjustment||!$('adjust-dialog').open)return;
  const {row,delta}=adjustment,latest=rows.find(r=>r.id===row.id);
  if(!latest||latest.version!==row.version){$('adjust-submit').disabled=true;$('adjust-error').hidden=false;$('adjust-error').textContent='Sayaç başka bir yerde değişti. Kapatıp yeniden seç.';return}
  const state=C.stateOf(latest,now());
  if(!['running','paused'].includes(state.status)){$('adjust-submit').disabled=true;$('adjust-error').hidden=false;$('adjust-error').textContent='Sayaç artık aktif değil.';return}
  const target=C.adjustRemaining(state.left,delta);
  $('adjust-before').textContent=C.format(state.left);$('adjust-after').textContent=C.format(target);
  $('adjust-description').textContent='Bu işlem yalnızca mevcut turu değiştirir. En az 1 saniye korunur; onaydan sonra 10 saniye içinde geri alınabilir.';
}
function renderOffsets(){
  const list=$('offset-list');list.replaceChildren();
  for(const n of [...notificationOffsets].sort((a,b)=>b-a)){
    const b=makeEl('button','offset-tag',C.milestoneLabel(n)+' ×');b.type='button';b.setAttribute('aria-label',C.milestoneLabel(n)+' bildirimini kaldır');
    b.onclick=()=>{notificationOffsets=notificationOffsets.filter(x=>x!==n);renderOffsets()};list.append(b);
  }
  if(!notificationOffsets.length)list.append(makeEl('span','muted','Özel geri sayım uyarısı eklenmedi.'));
  document.querySelectorAll('[data-offset]').forEach(b=>b.setAttribute('aria-pressed',String(notificationOffsets.includes(Number(b.dataset.offset)))));
}
function changeOffset(n,toggle=false){
  const err=$('offset-error');err.hidden=true;
  if(notificationOffsets.includes(n)){if(toggle)notificationOffsets=notificationOffsets.filter(x=>x!==n);renderOffsets();return}
  if(!Number.isInteger(n)||n<1||n>86400||notificationOffsets.length>=19){err.textContent='1 saniye–24 saat arasında, en fazla 19 ara uyarı ekle.';err.hidden=false;return}
  notificationOffsets.push(n);renderOffsets();
}
function fillDuration(s){const [h,m,sec]=C.splitDuration(s);$('hours').value=h;$('minutes').value=m;$('seconds').value=sec}
function refreshClockPreview(dateId,timeId,previewId){
  const target=$(previewId);
  if(!$(dateId).value||!$(timeId).value){target.textContent='Bitiş tarihi ve saatini seç.';return}
  try{const result=C.clockTarget($(dateId).value,$(timeId).value,now());target.textContent='Kalan süre: '+C.format(result.remaining)+' · '+$(dateId).value+' '+$(timeId).value+' TSİ';}
  catch(e){target.textContent=e.message;}
}
function syncTimerMode(){
  const isClock=$('timer-mode').value==='clock',newClock=isClock&&!editing;
  $('duration-fields').hidden=isClock;$('duration-presets').hidden=isClock;
  for(const id of ['hours','minutes','seconds'])$(id).disabled=isClock;
  $('timer-mode').disabled=!!editing?.daily_repeat;
  $('clock-fields').hidden=!newClock;
  $('clock-edit-hint').hidden=!isClock||!editing;
  $('clock-edit-hint').textContent=editing?.daily_repeat
    ?'Bu sayaç her gün aynı saatte otomatik çalışır.'
    :'Saate göre sayaç her başlatıldığında yeni bitiş saati seçilir.';
  for(const id of ['target-date','target-time']){$(id).disabled=!newClock;$(id).required=newClock;}
  $('start-panel').hidden=!!editing||isClock;
  if(isClock)$('start-now').checked=true;
  $('timer-submit').textContent=editing?'Kaydet':$('start-now').checked?'Oluştur ve başlat':'Sayaç oluştur';
  if(newClock)refreshClockPreview('target-date','target-time','target-preview');
}
function startTimer(row){
  if(!admin||row.daily_repeat||busy.has(row.id))return;
  if(row.timer_mode!=='clock'){mutate('restart',row);return;}
  clockRestartRow=row;
  $('clock-restart-name').textContent=row.name;
  $('restart-date').value=C.turkeyDate(now());$('restart-time').value='';
  $('clock-restart-error').hidden=true;$('clock-restart-submit').disabled=false;
  refreshClockPreview('restart-date','restart-time','restart-preview');
  $('clock-restart-dialog').showModal();$('restart-time').focus();
}
const palettes={
  gold:['#ffe2a4','#d6a244'],emerald:['#c1ffdd','#46db9b'],violet:['#e9dcff','#b690ff'],
  ice:['#cdefff','#66c8fc'],ruby:['#ffd8df','#ff748a']
};
function createLookEditor(id,nameInput){
  const host=$(id);
  host.append($('look-template').content.cloneNode(true));
  const field=name=>host.querySelector('[data-look="'+name+'"]');
  const palette=field('palette'),text=field('text'),color=field('color');
  const mode=field('mode'),warning=field('warning'),preview=field('preview');
  let textColor=null,frameColor=null,unknownStyle=null;
  const options=Object.entries(C.FRAMES).map(([style,label])=>{
    const tile=makeEl('label','frame-option'),radio=makeEl('input');
    radio.type='radio';radio.name=id+'-frame';radio.value=style;radio.setAttribute('aria-label',label);
    const card=makeEl('span','timer-card'),name=makeEl('span','timer-name','Örnek sayaç');
    const track=makeEl('span','progress-track');track.append(makeEl('span','progress-bar'));
    card.append(name,makeEl('span','timer-time','12:34'),track);
    card.setAttribute('aria-hidden','true');
    tile.append(radio,card,makeEl('span','frame-option-label',label));
    field('frames').append(tile);
    radio.addEventListener('click',()=>{unknownStyle=null;refresh()});
    return {radio,card,name};
  });
  function read(){
    return {text_color:textColor,frame_color:frameColor,frame_style:unknownStyle||host.querySelector('input[type=radio]:checked').value};
  }
  function refresh(){
    const row={...read(),id:'preview',name:$(nameInput).value.trim()||'Örnek sayaç'};
    for(const {radio,card,name} of options){
      name.textContent=row.name;
      C.applyLook(card,{...row,frame_style:radio.value});
    }
    const alert=warning.value==='urgent',obs=mode.value==='obs';
    const state={left:alert?10000:754000,status:'running',progress:alert ? .05 : .62};
    preview.className='look-preview'+(obs?' overlay-grid':'');
    let node;
    if(obs)node=makeOverlayCard(row,state);
    else{
      const el=makeEl('article','timer-card'),header=makeEl('div','timer-top'),mark=makeEl('span','mark');
      mark.innerHTML=icon('timer');header.append(mark,makeEl('h3','timer-name',row.name));
      const time=makeEl('div','timer-time'),track=makeEl('div','progress-track'),bar=makeEl('div','progress-bar');
      track.append(bar);el.append(header,time,track);
      node={el,time,bar};
    }
    updateCard(node,state,row);
    preview.replaceChildren(node.el);
  }
  function setColors(newText,newFrame){
    textColor=C.cleanColor(newText);frameColor=C.cleanColor(newFrame);
    text.value=textColor||'#fcfaf5';color.value=frameColor||'#e7b75f';
  }
  function reset(row={}){
    unknownStyle=row.frame_style&&C.cleanFrame(row.frame_style)!==row.frame_style?row.frame_style:null;
    setColors(row.text_color,row.frame_color);
    palette.value='';mode.value='mobile';warning.value='normal';
    options.find(option=>option.radio.value===C.cleanFrame(row.frame_style)).radio.checked=true;
    refresh();
  }
  palette.addEventListener('change',()=>{
    if(palette.value==='default')setColors(null,null);
    else if(palettes[palette.value])setColors(...palettes[palette.value]);
    refresh();
  });
  text.addEventListener('input',()=>{textColor=C.cleanColor(text.value);palette.value='';refresh()});
  color.addEventListener('input',()=>{frameColor=C.cleanColor(color.value);palette.value='';refresh()});
  for(const input of [mode,warning,$(nameInput)])input.addEventListener('input',refresh);
  field('reset').onclick=()=>reset();
  reset();
  return {read,reset};
}
function syncDisplay(){
  const late=$('display-mode').value==='late';
  $('display-delay').hidden=!late;
  for(const id of ['display-min','display-sec']){$(id).disabled=!late;$(id).required=late}
}
function readLead(mode,minutes,seconds){
  if($(mode).value!=='late')return null;
  const m=$(minutes).value,s=$(seconds).value,lead=Number(m)*60+Number(s);
  if(!/^\d+$/.test(m)||!/^\d+$/.test(s)||Number(s)>59||lead<1||lead>86400)
    throw Error('Gösterim süresini 1 saniye ile 24 saat arasında seç.');
  return lead;
}
function readPresentation(){
  return {...timerLook.read(),display_lead_seconds:readLead('display-mode','display-min','display-sec'),finish_hold_seconds:holdValue('finish-hold')};
}
function openOrder(){
  orderRevision=ordering.revision;
  const existing=new Set(rows.map(row=>row.id));
  const visible=C.displayEntries(rows,now(),ordering).map(o=>o.row.id);
  orderDraft=[...new Set([...(ordering.mode==='manual'?ordering.ids.filter(id=>existing.has(id)):[]),...visible])];
  $('order-mode').value=ordering.mode;
  $('order-error').hidden=true;
  renderOrder();$('order-dialog').showModal();
}
function moveOrder(from,to,focusDirection=0){
  if(from<0||to<0||to>=orderDraft.length||from===to)return;
  orderDraft.splice(to,0,orderDraft.splice(from,1)[0]);
  renderOrder();
  if(focusDirection){
    const item=$('order-items').children[to],button=item.children[focusDirection<0?2:3];
    (button.disabled?item:button).focus();
  }
}
function renderOrder(){
  const list=$('order-items'),names=new Map(rows.map(row=>[row.id,row.name]));
  $('order-manual').hidden=$('order-mode').value!=='manual';
  list.replaceChildren();
  for(const [index,id] of orderDraft.entries()){
    const item=makeEl('li','order-item');item.tabIndex=-1;item.draggable=true;
    const grip=makeEl('span','order-grip','⠿');grip.setAttribute('aria-hidden','true');
    item.append(grip,makeEl('span','order-name',names.get(id)||'Silinmiş sayaç'));
    for(const direction of [-1,1]){
      const button=makeEl('button','btn outline order-step',direction<0?'↑':'↓');button.type='button';
      button.setAttribute('aria-label',(names.get(id)||'Sayaç')+(direction<0?' yukarı taşı':' aşağı taşı'));
      button.disabled=index+direction<0||index+direction>=orderDraft.length;
      button.onclick=()=>moveOrder(index,index+direction,direction);item.append(button);
    }
    item.addEventListener('dragstart',e=>{draggedId=id;e.dataTransfer.setData('text/plain',id);e.dataTransfer.effectAllowed='move'});
    item.addEventListener('dragover',e=>{if(draggedId!==null)e.preventDefault()});
    item.addEventListener('drop',e=>{e.preventDefault();moveOrder(orderDraft.indexOf(draggedId),index);draggedId=null});
    item.addEventListener('dragend',()=>{draggedId=null});
    list.append(item);
  }
  if(!orderDraft.length)list.append(makeEl('li','muted','Şu anda sıralanacak görünür sayaç yok.'));
}
async function saveOrder(e){
  e.preventDefault();
  if(!admin||$('order-submit').disabled)return;
  const button=$('order-submit'),error=$('order-error'),mode=$('order-mode').value;
  button.disabled=true;error.hidden=true;
  try{
    const current=new Set(rows.map(row=>row.id));
    const ids=mode==='manual'?orderDraft:ordering.ids.filter(id=>current.has(id));
    if(demo){
      localStorage.setItem(demoOrderKey,JSON.stringify({mode,ids,revision:orderRevision+1}));pullDemo();
    }else{
      const result=await client.rpc('lt_order_v18',{p_list:scope,p_mode:mode,p_ids:ids,p_revision:orderRevision});
      if(result.error)throw Error(result.error.message);
      await pull();
    }
    $('order-dialog').close();toast('Sayaç sırası kaydedildi.');
  }catch(err){error.textContent=err.message;error.hidden=false}
  finally{button.disabled=false}
}
function openTimer(row=null){
  if(!admin)return;
  editing=row;$('timer-dialog-title').textContent=row?'Sayacı düzenle':'Yeni sayaç';
  $('timer-name').value=row?.name||'';fillDuration(row?.duration_seconds||300);
  $('timer-mode').value=row?.timer_mode==='clock'?'clock':'duration';$('target-date').value=C.turkeyDate(now());$('target-time').value='';
  $('timer-broadcast').checked=row?.broadcast??true;$('start-now').checked=true;
  const offs=row?.notify_offsets??[];notificationOffsets=offs.filter(n=>n>0);
  $('notify-start').checked=!!row?.notify_start;$('notify-end').checked=offs.includes(0);$('offset-error').hidden=true;renderOffsets();
  const lead=C.displayLead(row||{});
  $('display-mode').value=lead?'late':'now';$('display-min').value=lead?Math.floor(lead/60):30;
  $('display-sec').value=lead?lead%60:0;
  $('finish-hold').value=C.finishHold(row||{});
  $('timer-notifications-form').hidden=scope==='mine'||!!row?.daily_repeat;
  timerLook.reset(row||{});syncDisplay();
  $('edit-hint').hidden=!row||row.daily_repeat;syncTimerMode();
  $('timer-error').hidden=true;$('timer-submit').textContent=row?'Kaydet':'Oluştur ve başlat';
  $('timer-dialog').showModal();$('timer-name').focus();
}
function openDelete(row){
  if(!admin)return;
  deleting=row;$('delete-text').textContent='“'+row.name+'” kalıcı olarak silinecek ve bütün ekranlardan kaldırılacak.';
  $('delete-error').hidden=true;$('delete-dialog').showModal();
}
function holdValue(id){
  const input=String($(id).value);
  if(!/^\d+$/.test(input)||Number(input)>300)throw Error('Bitişte gösterim 0–300 saniye arasında olmalı.');
  return Number(input);
}
function obsUrl(layout,token){
  const u=new URL(getUrl('overlay.html'));
  u.searchParams.set('layout',layout);
  if(token)u.hash=new URLSearchParams({share:token}).toString();
  return u.href;
}
function accountUi(){
  if(overlay)return;
  const signed=!demo&&sessionPresent;
  $('account-nav').hidden=!signed;
  $('show-mine').hidden=account?.approval!=='approved';
  $('show-mine').setAttribute('aria-pressed',String(scope==='mine'));
  $('show-shared').setAttribute('aria-pressed',String(scope==='shared'));
  $('members-open').hidden=!account?.owner;
  $('membership-status').textContent=account?.approval==='blocked'?'Hesap erişimi durduruldu.':account?.approval==='pending'?'Yönetici onayı bekleniyor.':'';
  $('personal-obs').hidden=scope!=='mine'||!admin;
  $('share-create').textContent=account?.share_token?'Bağlantıyı yenile':'Bağlantı oluştur';
  for(const id of ['share-disable','own-obs-horizontal','own-obs-vertical'])$(id).hidden=!account?.share_token;
}
async function fetchAccount(){
  if(!client||!sessionPresent)return;
  const epoch=viewEpoch;
  try{
    const result=await client.rpc('lt_account_v18',{});
    if(!result.error&&sessionPresent&&epoch===viewEpoch){
      account=result.data;accountUi();
      if(scope==='mine'&&account?.approval!=='approved')switchScope('shared');
    }
  }catch{}
}
function switchScope(next){
  viewEpoch++;scope=next;
  rows=[];ordering=C.listOrder();undoMap.clear();setAdmin(false);render();
  for(const id of ['timer-dialog','batch-dialog','clock-restart-dialog','order-dialog','adjust-dialog','delete-dialog'])
    if($(id).open)$(id).close();
  pull();
}
async function sharePersonal(enable){
  if(!client||!admin||scope!=='mine')return;
  if(account?.share_token&&enable&&!window.confirm('Eski kişisel OBS bağlantıları kapanacak. Yenilensin mi?'))return;
  const result=await client.rpc('lt_share_v18',{p_enable:enable});
  if(result.error){toast(result.error.message);return;}
  await fetchAccount();
}
async function memberList(user=null,status=null,edit=null){
  const box=$('member-list'),err=$('members-error');
  const result=await client.rpc('lt_manage_members_v18',{p_user:user,p_status:status,p_edit:edit});
  if(result.error){err.textContent=result.error.message;err.hidden=false;return;}
  err.hidden=true;
  box.replaceChildren();
  for(const member of result.data){
    const row=makeEl('div','member-row');
    row.append(makeEl('strong','member-label',member.username?member.username+' · '+member.email:member.email));
    const select=makeEl('select');
    select.setAttribute('aria-label','Üyelik durumu');
    for(const [value,label] of [['pending','Bekliyor'],['approved','Onaylı'],['blocked','Engelli']]){
      const option=makeEl('option','',label);option.value=value;select.append(option);
    }
    select.value=member.approval;
    const label=makeEl('label','switch-label'),check=makeEl('input');
    check.type='checkbox';check.checked=member.shared_editor;check.disabled=select.value!=='approved';
    select.addEventListener('change',()=>{check.disabled=select.value!=='approved';if(check.disabled)check.checked=false;});
    label.append(check,makeEl('span','','Ortak listeyi düzenleyebilir'));
    const save=makeEl('button','btn outline','Kaydet');save.type='button';
    save.onclick=async()=>{save.disabled=true;try{await memberList(member.user_id,select.value,check.checked)}finally{save.disabled=false}};
    row.append(select,label,save);box.append(row);
  }
  if(!result.data.length)box.append(makeEl('p','muted','Henüz üye başvurusu yok.'));
}
function bindAccounts(){
  $('show-shared').onclick=()=>switchScope('shared');
  $('show-mine').onclick=()=>{if(account?.approval==='approved')switchScope('mine')};
  $('signup-open').onclick=()=>{$('login-dialog').close();$('signup-status').hidden=true;$('signup-dialog').showModal()};
  $('signup-form').addEventListener('submit',async e=>{
    e.preventDefault();if(!client)return;
    const button=$('signup-submit'),status=$('signup-status');if(button.disabled)return;
    button.disabled=true;
    try{
      const {error}=await client.auth.signUp({
        email:$('signup-email').value.trim(),password:$('signup-password').value,
        options:{emailRedirectTo:new URL('../../index.html',location.href).href}
      });
      status.textContent=error?error.message:'E-posta kutunu kontrol et. Giriş yaptığında yönetici onay durumunu görebilirsin.';
      if(!error)$('signup-password').value='';
    }catch(err){status.textContent=err.message}
    finally{status.hidden=false;button.disabled=false}
  });
  $('account-open').onclick=()=>{
    $('account-username').value=account?.username||'';
    $('account-error').hidden=true;$('account-dialog').showModal();
  };
  $('account-form').addEventListener('submit',async e=>{
    e.preventDefault();const button=$('account-save'),err=$('account-error');if(button.disabled)return;
    button.disabled=true;err.hidden=true;
    try{
      const result=await client.rpc('lt_account_v18',{p_username:$('account-username').value.trim()});
      if(result.error)throw Error(result.error.code==='23505'?'Bu kullanıcı adı zaten kullanılıyor.':result.error.message);
      account=result.data;accountUi();$('account-dialog').close();toast('Kullanıcı adı kaydedildi.');
    }catch(ex){err.textContent=ex.message;err.hidden=false}
    finally{button.disabled=false}
  });
  $('members-open').onclick=async()=>{
    if(!account?.owner)return;
    $('member-list').replaceChildren();$('members-error').hidden=true;$('members-dialog').showModal();
    await memberList();
  };
  $('share-create').onclick=()=>sharePersonal(true);
  $('share-disable').onclick=()=>sharePersonal(false);
  $('own-obs-horizontal').onclick=()=>{if(account?.share_token)copy(obsUrl('horizontal',account.share_token))};
  $('own-obs-vertical').onclick=()=>{if(account?.share_token)copy(obsUrl('vertical',account.share_token))};
}
function bindBatch(){
  function preview(){
    const input=$('batch-times').value;
    if(!input.trim()){$('batch-preview').textContent='';return}
    try{
      const today=C.turkeyDate(now());
      $('batch-preview').textContent=C.batchTargets(input,now()).map(t=>t.label+(t.day===today?' · Bugün':' · Yarın')+($('batch-daily').checked?' ilk bitiş · Her gün':'')).join('\n');
    }catch(e){$('batch-preview').textContent=e.message}
  }
  function syncDaily(){
    $('batch-title').textContent=$('batch-daily').checked?'Düzenli sayaç ekle':'Toplu saat ekle';
    preview();
  }
  function openBatch(daily){
    if(!admin)return;
    $('batch-daily').checked=daily;
    $('batch-error').hidden=true;syncDaily();$('batch-dialog').showModal();
  }
  $('batch-open').onclick=()=>openBatch(false);
  $('daily-open').onclick=()=>openBatch(true);
  $('batch-daily').addEventListener('change',syncDaily);
  $('batch-display').addEventListener('change',()=>{$('batch-delay').hidden=$('batch-display').value!=='late'});
  $('batch-times').addEventListener('input',preview);
  $('batch-form').addEventListener('submit',async e=>{
    e.preventDefault();const button=$('batch-submit'),error=$('batch-error');if(!admin||button.disabled)return;
    button.disabled=true;error.hidden=true;
    try{
      const time=now(),targets=C.batchTargets($('batch-times').value,time);
      const name=$('batch-name').value.trim();
      if(!name||name.length>60)throw Error('Geçerli bir sayaç adı gir.');
      const daily=$('batch-daily').checked;
      const look={...batchLook.read(),display_lead_seconds:readLead('batch-display','batch-min','batch-sec'),
        finish_hold_seconds:holdValue('batch-hold')};
      const broadcast=$('batch-broadcast').checked;
      if(demo){
        const list=getDemoRows();
        for(const t of targets){
          list.push({id:crypto.randomUUID(),name:name.slice(0,57-t.label.length)+' · '+t.label,timer_mode:'clock',
            created_at:new Date(time).toISOString(),started_at:new Date(time).toISOString(),version:1,state:'running',
            end_at:t.iso,duration_seconds:t.duration,cycle_seconds:t.duration,broadcast,daily_repeat:daily,
            ...look,notify_start:false,notify_offsets:[]});
        }
        localStorage.setItem(demoKey,JSON.stringify(list));pullDemo();
      }else{
        const result=await client.rpc('lt_batch_v19',{p_list:scope,p_payload:{name,broadcast,daily_repeat:daily,look},p_targets:targets.map(t=>t.iso)});
        if(result.error)throw Error(result.error.code==='PGRST202'?'Supabase v1.9 geçişi gerekiyor. Paketteki SQL dosyasını çalıştır.':result.error.message);
        await pull();
      }
      $('batch-times').value='';$('batch-dialog').close();toast(targets.length+(daily?' düzenli sayaç kaydedildi.':' sayaç oluşturuldu.'));
    }catch(ex){error.textContent=ex.message;error.hidden=false}
    finally{button.disabled=false}
  });
}
function bindUi(){
  bindAccounts();
  timerLook=createLookEditor('timer-look','timer-name');
  batchLook=createLookEditor('batch-look','batch-name');
  bindBatch();
  $('order-open').onclick=openOrder;
  $('order-mode').addEventListener('change',renderOrder);
  $('order-form').addEventListener('submit',saveOrder);
  $('display-mode').addEventListener('change',syncDisplay);

  const shareUrl=()=>{
    try{
      const base=new URL(cfg.siteUrl);
      if(base.protocol==='https:')return new URL('index.html',base.href.endsWith('/')?base.href:base.href+'/').href;
    }catch{}
    return getUrl('index.html',false);
  };
  $('share').addEventListener('click',()=>{
    const msg='Mecay Timer ⏱️\nCanlı sayaçları takip et. Herkes için aynı süre, tek bağlantı.\n'+shareUrl();
    window.open('https://wa.me/?text='+encodeURIComponent(msg),'_blank','noopener,noreferrer');
  });
  $('copy-obs').addEventListener('click',()=>copy(obsUrl('horizontal')));
  $('open-obs').href=obsUrl('horizontal');
  $('copy-obs-vertical').addEventListener('click',()=>copy(obsUrl('vertical')));
  $('open-obs-vertical').href=obsUrl('vertical');
  $('new-timer').onclick=()=>openTimer();$('empty-create').onclick=()=>openTimer();
  $('login').onclick=()=>{if(demo){setAdmin(true);render();return}$('login-error').hidden=true;$('login-dialog').showModal()};
  $('logout').onclick=async()=>{
    if(demo){setAdmin(false);render();return}
    if(!client)return;
    const {error}=await client.auth.signOut({scope:'local'});
    if(error){toast('Çıkış yapılamadı: '+error.message);return}
    sessionPresent=false;account=null;switchScope('shared');
  };
  $('login-form').addEventListener('submit',async e=>{
    e.preventDefault();if(!client)return;
    const btn=$('login-submit'),err=$('login-error');btn.disabled=true;err.hidden=true;
    try{
      const identifier=$('email').value.trim(),password=$('password').value;
      if(identifier.includes('@')){
        const {error}=await client.auth.signInWithPassword({email:identifier,password});
        if(error)throw Error('Giriş başarısız. Bilgilerini ve e-posta doğrulamasını kontrol et.');
      }else{
        const response=await fetch(cfg.supabaseUrl+'/functions/v1/mecay-login',{
          method:'POST',headers:{'Content-Type':'application/json',apikey:cfg.supabaseKey},
          body:JSON.stringify({identifier,password}),cache:'no-store',redirect:'error'
        });
        if(!response.ok)throw Error('Kullanıcı adıyla giriş başarısız.');
        const session=await response.json();
        const {error}=await client.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
        if(error)throw Error('Oturum açılamadı.');
      }
      sessionPresent=true;
      await fetchAccount();switchScope('auto');
      $('password').value='';$('login-dialog').close();
      toast(account?.approval==='approved'?'Giriş yapıldı.':'Hesabın yönetici onayı bekliyor.');
    }catch(e){err.textContent=e.message;err.hidden=false}
    finally{btn.disabled=false}
  });
  for(const b of document.querySelectorAll('[data-close]'))b.addEventListener('click',()=>$(b.dataset.close).close());
  for(const b of document.querySelectorAll('[data-offset]'))b.addEventListener('click',()=>changeOffset(Number(b.dataset.offset),true));
  $('add-offset').onclick=()=>{
    const m=$('offset-min').value,s=$('offset-sec').value;
    if(!/^\d+$/.test(m)||!/^\d+$/.test(s)||Number(s)>59){$('offset-error').textContent='Geçerli dakika ve saniye gir.';$('offset-error').hidden=false;return}
    changeOffset(Number(m)*60+Number(s));
  };
  $('adjust-form').addEventListener('submit',async e=>{
    e.preventDefault();if(!adjustment)return;
    const btn=$('adjust-submit'),err=$('adjust-error');if(btn.disabled)return;btn.disabled=true;err.hidden=true;
    const ok=await mutate('adjust',adjustment.row,{delta:adjustment.delta},err);
    if(ok&&$('adjust-dialog').open)$('adjust-dialog').close();else if(!ok){btn.disabled=false;refreshAdjustPreview()}
  });
  for(const b of document.querySelectorAll('[data-preset]'))b.addEventListener('click',()=>fillDuration(Number(b.dataset.preset)));
  $('start-now').onchange=syncTimerMode;
  $('timer-mode').addEventListener('change',syncTimerMode);
  for(const id of ['target-date','target-time'])$(id).addEventListener('input',()=>refreshClockPreview('target-date','target-time','target-preview'));
  for(const id of ['restart-date','restart-time'])$(id).addEventListener('input',()=>refreshClockPreview('restart-date','restart-time','restart-preview'));
  $('clock-restart-form').addEventListener('submit',async e=>{
    e.preventDefault();const btn=$('clock-restart-submit'),err=$('clock-restart-error');
    if(!clockRestartRow||btn.disabled)return;
    let target;
    try{
      target=C.clockTarget($('restart-date').value,$('restart-time').value,now());
      if((clockRestartRow.notify_offsets||[]).some(n=>n>target.duration))throw Error('Bazı bildirim süreleri yeni geri sayımdan uzun. Önce Düzenle bölümünden bu bildirimleri kaldır.');
    }catch(e){err.textContent=e.message;err.hidden=false;return;}
    btn.disabled=true;err.hidden=true;
    const ok=await mutate('restart',clockRestartRow,{targetAt:target.iso},err);
    btn.disabled=false;if(ok&&$('clock-restart-dialog').open)$('clock-restart-dialog').close();
  });
  $('timer-form').addEventListener('submit',async e=>{
    e.preventDefault();const err=$('timer-error'),btn=$('timer-submit');
    if(btn.disabled)return;
    const name=$('timer-name').value.trim(),mode=$('timer-mode').value==='clock'?'clock':'duration';
    let duration,targetAt=null,notifyOffsets,presentation;
    try{
      if(!name)throw Error('Sayaç adı gir.');
      presentation=readPresentation();
      if(mode==='clock'){
        if(editing)duration=editing.duration_seconds;
        else{const target=C.clockTarget($('target-date').value,$('target-time').value,now());duration=target.duration;targetAt=target.iso;}
      }else duration=C.parseDuration($('hours').value,$('minutes').value,$('seconds').value);
      if(!duration)throw Error('1 saniye–24 saat arasında geçerli bir süre gir.');
      const maxOffset=mode==='clock'&&editing?.state==='idle'?86400:duration;
      notifyOffsets=scope==='mine'?[]:C.normalizeOffsets([...notificationOffsets,...($('notify-end').checked?[0]:[])],maxOffset);
    }catch(e){err.textContent=e.message;err.hidden=false;return}
    btn.disabled=true;err.hidden=true;
    const ok=await mutate(editing?'edit':'create',editing,{name,duration,mode,targetAt,broadcast:$('timer-broadcast').checked,start:mode==='clock'||$('start-now').checked,notifyStart:$('notify-start').checked,notifyOffsets,presentation},err);
    btn.disabled=false;if(ok&&$('timer-dialog').open)$('timer-dialog').close();
  });
  $('delete-form').addEventListener('submit',async e=>{
    e.preventDefault();const btn=e.currentTarget.querySelector('[type=submit]');btn.disabled=true;
    const ok=await mutate('delete',deleting,{},$('delete-error'));btn.disabled=false;if(ok&&$('delete-dialog').open)$('delete-dialog').close()
  });
  document.addEventListener('keydown',e=>{
    if(!admin||!$('shortcuts-enabled').checked||e.repeat||e.ctrlKey||e.altKey||e.metaKey||document.querySelector('dialog[open]')||/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)||document.activeElement?.isContentEditable)return;
    const m=/^(Digit|Numpad)([1-9])$/.exec(e.code||'');if(!m)return;
    const r=rows[Number(m[2])-1];if(!r||r.daily_repeat)return;
    if(e.shiftKey){
      const s=C.stateOf(r,now());
      if(s.status==='running'){e.preventDefault();mutate('pause',r)}
      else if(s.status==='paused'){e.preventDefault();mutate('resume',r)}
    }else{e.preventDefault();startTimer(r)}
  });
}
if(!overlay)bindUi();
if(demo){
  if(!overlay){$('demo-banner').hidden=false;$('dashboard').hidden=false;setAdmin(true)}
  pullDemo();window.addEventListener('storage',e=>{if(e.key===demoKey||e.key===demoOrderKey)pullDemo()});
}else if(configured()&&overlay)initOverlay();
else if(configured()){if(!overlay)$('login').disabled=true;initRemote().then(()=>{if(!overlay)$('login').disabled=!client})}
else if(!overlay){$('setup').hidden=false;$('login').hidden=true;connection('offline','Kurulum gerekli')}
setInterval(render,100);
})();
