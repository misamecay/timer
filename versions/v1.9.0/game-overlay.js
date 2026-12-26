/* Read-only view: does not load the admin app, auth storage, or write RPCs. */
(() => {
  'use strict';
  const C=window.TimerCore, config=window.MECAY_TIMER_CONFIG;
  const list=document.getElementById('game-timers'), message=document.getElementById('game-status');
  const query=new URLSearchParams(location.search);
  const demo=query.has('demo'), mini=query.has('mini');
  if(mini)document.documentElement.classList.add('mini');
  let rows=[],ordering=C.listOrder(),clock=0,anchor=0,lastOk=-Infinity,busy=false,failed=false,next=0;
  const nodes=new Map();
  const icon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="14" r="7.5"/><path d="M9 2h6M12 2v4M17.5 7.5l2-2M12 10v4l3 2"/></svg>';
  const el=(tag,cls,value)=>{let n=document.createElement(tag);n.className=cls;if(value!==undefined)n.textContent=value;return n;};
  function card(row){
    const root=el('article','timer-card obs-card'),dial=el('div','obs-dial'),ring=el('div','obs-ring'),inner=el('div','obs-ring-inner'),symbol=el('span','icon');
    symbol.innerHTML=icon;inner.append(symbol);ring.innerHTML=C.RING_SVG;ring.append(inner);dial.append(ring);
    const content=el('div','obs-content'),top=el('div','obs-top'),name=el('h3','timer-name',row.name),pill=el('span','obs-state'),time=el('div','timer-time');
    time.setAttribute('aria-label','Kalan süre');top.append(name,pill);content.append(top,time);root.append(dial,content);
    return {root,ring,name,pill,time};
  }
  function now(){return clock+performance.now()-anchor;}
  function render(){
    const fresh=performance.now()-lastOk<=45000;
    const visible=fresh?C.displayEntries(rows,now(),ordering):[];
    const ids=new Set(visible.map(x=>x.row.id));
    for(const [id,n] of nodes){if(!ids.has(id)){n.root.remove();nodes.delete(id);}}
    for(const {row,state:s} of visible){
      let n=nodes.get(row.id);if(!n){n=card(row);nodes.set(row.id,n);list.append(n.root);}
      const time=C.format(s.left);
      n.name.textContent=row.name;n.pill.textContent=s.status==='finished'?'HAZIR':s.status==='paused'?'DURAKLATILDI':'CANLI';
      const level=C.level(s);
      n.root.className='timer-card obs-card '+level+' '+s.status;
      n.time.textContent=time;n.time.className='timer-time'+(time.length>5?' long':'');
      C.setRing(n.ring,s.progress);
      C.applyLook(n.root,row,level);
    }
    // Reorder only if the order changed; never recreate cards on every tick.
    const desired=visible.map(x=>nodes.get(x.row.id).root);
    if(desired.some((n,i)=>list.children[i]!==n))list.append(...desired);
    const status=!fresh?(failed?'Bağlantı yok':'Bağlanıyor…'):failed?'Yeniden bağlanıyor…':visible.length===0?'Aktif sayaç yok':'';
    message.textContent=status;message.hidden=!status;
  }
  function accepted(data,start,end){
    if(!data||!Array.isArray(data.timers)||!Number.isFinite(Number(data.server_ms)))throw Error('Geçersiz yanıt');
    rows=C.order(data.timers.filter(r=>r&&typeof r.id==='string'&&typeof r.name==='string'&&typeof r.created_at==='string'));
    if(!Number.isFinite(lastOk)||end-start<2500){clock=Number(data.server_ms)+(end-start)/2;anchor=end;}
    ordering=C.listOrder(data.list_order);
    lastOk=end;failed=false;
  }
  async function poll(){
    if(busy||performance.now()<next)return;
    busy=true;const started=performance.now();next=started+2000;
    try{
      if(demo){
        const parsed=JSON.parse(localStorage.getItem('mecay-timer-demo-v1')||'[]');
        accepted({server_ms:Date.now(),timers:Array.isArray(parsed)?parsed:[],list_order:JSON.parse(localStorage.getItem('mecay-timer-demo-order')||'null')},started,performance.now());
      }else{
        if(!config||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(config.supabaseUrl))throw Error('Yapılandırma yok');
        const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),8000);
        try{
          const r=await fetch(config.supabaseUrl+'/rest/v1/rpc/lt_snapshot',{method:'POST',headers:{apikey:config.supabaseKey,'Content-Type':'application/json',Accept:'application/json'},body:'{}',signal:abort.signal,redirect:'error',cache:'no-store'});
          if(!r.ok)throw Error('HTTP '+r.status);
          accepted(await r.json(),started,performance.now());
        }finally{clearTimeout(timeout);}
      }
    }catch(e){failed=true;next=performance.now()+5000;}
    finally{busy=false;render();}
  }
  setInterval(render,150);setInterval(poll,500);poll();
})();
