(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.TimerCore=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const GRACE=15000;
  const DAY=86400000;
  function dailyEnd(anchor,now,hold){
    return anchor+Math.max(0,Math.floor((now-anchor-hold)/DAY)+1)*DAY;
  }
  function stateOf(timer,now){
    if(timer.state==='idle')return {status:'idle',left:timer.duration_seconds*1000,visible:false,progress:1};
    const total=(timer.cycle_seconds||timer.duration_seconds)*1000;
    if(timer.state==='paused'){
      const left=Math.max(0,Number(timer.paused_ms)||0);
      return {status:'paused',left,visible:left>0,progress:Math.min(1,left/total)};
    }
    const anchor=Date.parse(timer.daily_repeat?(timer.daily_anchor||timer.end_at):timer.end_at);
    if(!Number.isFinite(anchor))return {status:'idle',left:0,visible:false,progress:0};
    const grace=finishHold(timer)*1000;
    const end=timer.daily_repeat?dailyEnd(anchor,now,grace):anchor;
    const left=Math.max(0,end-now);
    const cycle=timer.daily_repeat?Math.min(end===anchor?(timer.daily_first_cycle_seconds||total/1000)*1000:DAY,(displayLead(timer)||86400)*1000):total;
    return {status:left>0?'running':now<end+grace?'finished':'expired',left,end,visible:now<end+grace,progress:Math.min(1,left/cycle)};
  }
  function finishHold(row){
    const value=row.finish_hold_seconds;
    return Number.isInteger(value)&&value>=0&&value<=300?value:GRACE/1000;
  }
  function batchTargets(value,now){
    const times=value.trim().split(/[\s,;]+/).filter(Boolean);
    if(!times.length||times.length>24)throw Error('1–24 bitiş saati gir.');
    const date=turkeyDate(now);
    const tomorrow=turkeyDate(now+86400000);
    const targets=times.map(time=>{
      if(!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time))throw Error('Saatleri 19:00 21:00 23:00 gibi gir.');
      const [h,m,s='00']=time.split(':');
      const iso=date+'T'+h+':'+m+':'+s+'+03:00';
      const day=Date.parse(iso)>now?date:tomorrow;
      return {...clockTarget(day,time,now),day,label:h+':'+m+(s==='00'?'':':'+s)};
    });
    if(new Set(targets.map(t=>t.target)).size!==targets.length)throw Error('Aynı bitiş saati birden fazla girilemez.');
    return targets.sort((a,b)=>a.target-b.target);
  }
  function displayLead(row){
    const seconds=Number(row.display_lead_seconds);
    return Number.isInteger(seconds)&&seconds>=1&&seconds<=86400?seconds:null;
  }
  function upcoming(row,state){
    const lead=displayLead(row);
    return state.visible&&lead!==null&&state.left>lead*1000;
  }
  function listOrder(raw){
    return {
      mode:raw?.mode==='manual'?'manual':'auto',
      ids:Array.isArray(raw?.ids)?[...new Set(raw.ids.filter(id=>typeof id==='string'))]:[],
      revision:Number.isSafeInteger(raw?.revision)&&raw.revision>=0?raw.revision:0
    };
  }
  function visibleSince(row,state){
    const created=Date.parse(row.created_at)||0;
    const started=Date.parse(row.started_at)||created;
    const lead=displayLead(row);
    if(lead===null)return started;
    const end=state.status==='paused'?started+(row.cycle_seconds||row.duration_seconds)*1000:(state.end??Date.parse(row.end_at));
    return Number.isFinite(end)?Math.max(started,end-lead*1000):started;
  }
  function sortEntries(entries,ordering){
    const ranks=new Map(ordering.ids.map((id,index)=>[id,index]));
    return [...entries].sort((a,b)=>{
      if(ordering.mode==='manual'){
        return (ranks.get(a.row.id)??Infinity)-(ranks.get(b.row.id)??Infinity)||visibleSince(a.row,a.state)-visibleSince(b.row,b.state)||a.index-b.index;
      }
      return a.state.left-b.state.left||a.index-b.index;
    });
  }
  function displayEntries(rows,now,ordering){
    const entries=rows.map((row,index)=>({row,index,state:stateOf(row,now)}));
    return sortEntries(entries.filter(o=>o.state.visible&&!upcoming(o.row,o.state)),ordering);
  }
  const cleanColor=value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value.toLowerCase():null;
  const FRAMES=Object.freeze({
    standard:'İnce',bold:'Kalın',double:'Çift çizgi',glow:'Parıltı',
    bronze:'Bronz',emerald:'Zümrüt',galaxy:'Galaksi',prism:'Prizma',diamond:'Elmas',
    aurora:'Kuzey Işıkları',comet:'Kuyruklu Yıldız',circuit:'Devre',ocean:'Gelgit',eclipse:'Tutulma',ember:'Kor',
    rgb:'RGB Akış',radar:'Radar','neon-corners':'Neon Köşeler',hologram:'Hologram'
  });
  const cleanFrame=value=>Object.prototype.hasOwnProperty.call(FRAMES,value)?value:'standard';
  function applyLook(element,row,level){
    // The last-ten-seconds and finished states use the built-in alert theme.
    // Render-only override: preserve the user's saved colors and frame.
    const alert=level==='urgent'||level==='done';
    const text=alert?'':cleanColor(row.text_color)||'';
    const line=alert?'':cleanColor(row.frame_color)||'';
    const frame=alert?'standard':cleanFrame(row.frame_style);
    const signature=[text,line,frame].join('|');
    if(element._mecayLook===signature)return;
    element._mecayLook=signature;
    element.setAttribute('data-frame',frame);
    element.setAttribute('data-custom-text',text?'yes':'no');
    element.setAttribute('data-custom-frame',line?'yes':'no');
    element.style.setProperty('--custom-text',text);
    element.style.setProperty('--custom-frame',line);
  }
  function format(ms){
    const n=Math.max(0,Math.ceil(ms/1000));
    const s=String(n%60).padStart(2,'0'),m=Math.floor(n/60)%60,h=Math.floor(n/3600);
    return h?h+':'+String(m).padStart(2,'0')+':'+s:Math.floor(n/60)+':'+s;
  }
  function parseDuration(h,m,s){
    if([h,m,s].some(x=>!/^\d+$/.test(String(x))))return null;
    h=Number(h);m=Number(m);s=Number(s);
    const total=h*3600+m*60+s;
    return h>=0&&h<=24&&m>=0&&m<=59&&s>=0&&s<=59&&total>=1&&total<=86400?total:null;
  }
  // Türkiye saati (UTC+03:00). The date is explicit; never silently roll to tomorrow.
  function turkeyDate(now){return new Date(now+3*3600000).toISOString().slice(0,10)}
  function clockTarget(date,time,now){
    const d=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date)), t=/^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(String(time));
    if(!d||!t||!Number.isFinite(now))throw Error('Bitiş tarihi ve saati seç.');
    const year=Number(d[1]),month=Number(d[2]),day=Number(d[3]),hour=Number(t[1]),minute=Number(t[2]),second=Number(t[3]||0);
    if(year<2000||month<1||month>12||day<1||day>31||hour>23||minute>59||second>59)throw Error('Geçerli bir tarih ve saat seç.');
    const wall=Date.UTC(year,month-1,day,hour,minute,second);
    const check=new Date(wall);
    if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day)throw Error('Geçerli bir tarih seç.');
    const target=wall-3*3600000,delta=target-now;
    if(delta<=0)throw Error('Bitiş saati geçmiş. Yeni bir saat veya yarının tarihini seç.');
    if(delta>86400000)throw Error('Bitiş saati gelecek 24 saat içinde olmalı.');
    return {target,iso:new Date(target).toISOString(),duration:Math.ceil(delta/1000),remaining:delta};
  }
  function exactDuration(target,now){
    const end=typeof target==='number'?target:Date.parse(target),delta=end-now;
    if(!Number.isFinite(end)||!Number.isFinite(now)||delta<=0||delta>86400000)throw Error('Gelecek 24 saat içinde yeni bir bitiş saati seç.');
    return {end,duration:Math.ceil(delta/1000)};
  }
  function ringProgress(value){
    const p=Number.isFinite(value)?Math.max(0,Math.min(1,value)):0;
    const circumference=2*Math.PI*34;
    return {dash:(p*circumference).toFixed(6)+' '+circumference.toFixed(6),opacity:p>0?'1':'0'};
  }
  // Static SVG markup; dynamic values are assigned through CSS numeric properties.
  const RING_SVG='<svg class="obs-arc" viewBox="0 0 76 76" aria-hidden="true" focusable="false"><circle class="obs-arc-track" cx="38" cy="38" r="34"/><circle class="obs-arc-fill" cx="38" cy="38" r="34" transform="rotate(-90 38 38)"/></svg>';
  function setRing(ring,value){
    const data=ringProgress(value);
    const key=data.dash+'|'+data.opacity;
    if(ring._mecayRingKey===key)return;
    ring._mecayRingKey=key;
    ring.style.setProperty('--ring-filled',data.dash);
    ring.style.setProperty('--ring-opacity',data.opacity);
  }
  function splitDuration(seconds){return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]}
  function order(timers){return [...timers].sort((a,b)=>a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id))}
  function level(s){return s.status==='finished'?'done':s.status==='running'&&s.left<=10000?'urgent':s.status==='running'&&s.left<=30000?'warn':s.status==='paused'?'paused':'normal'}
  const DELTAS=Object.freeze([-60,-10,-1,1,10,60]);
  function adjustRemaining(left,delta){
    if(!DELTAS.includes(delta)||!Number.isFinite(left)||left<=0)throw Error('Geçersiz süre düzeltmesi.');
    return Math.min(86400000,Math.max(1000,left+delta*1000));
  }
  function normalizeOffsets(values,duration){
    if (!Array.isArray(values)||values.length>20||values.some(x=>!Number.isInteger(x)||x<0||x>duration))throw Error('Bildirim zamanları süre içinde olmalı (en fazla 20).');
    return [...new Set(values)].sort((a,b)=>b-a);
  }
  function milestoneLabel(sec){return sec===0?'Bitiş':format(sec*1000)+' kala'}
  function applyAction(row,action,now,p={}){
    if(row.daily_repeat&&!['edit','broadcast'].includes(action))throw Error('Düzenli sayaç, kayıtlı saatinde otomatik çalışır.');
    const r={...row};
    const current=stateOf(r,now);
    if(action==='restart'){
      if(r.timer_mode==='clock'){
        const target=exactDuration(p.targetAt,now);
        normalizeOffsets(r.notify_offsets||[],target.duration);
        r.duration_seconds=target.duration;r.cycle_seconds=target.duration;r.end_at=new Date(target.end).toISOString();
      }else{r.cycle_seconds=r.duration_seconds;r.end_at=new Date(now+r.duration_seconds*1000).toISOString();}
      r.state='running';r.paused_ms=null;
    }else if(action==='pause'){
      if(current.status!=='running')throw Error('Sayaç çalışmıyor.');
      r.state='paused';r.paused_ms=Math.ceil(current.left);r.end_at=null;
    }else if(action==='resume'){
      if(current.status!=='paused')throw Error('Sayaç duraklatılmamış.');
      r.state='running';r.end_at=new Date(now+r.paused_ms).toISOString();r.paused_ms=null;
    }else if(action==='reset'){
      r.state='idle';r.end_at=null;r.paused_ms=null;r.cycle_seconds=r.duration_seconds;
    }else if(action==='adjust'){
      if(!['running','paused'].includes(current.status))throw Error('Yalnızca aktif sayaç düzeltilebilir.');
      const adjusted=adjustRemaining(current.left,p.delta);
      if(r.state==='running')r.end_at=new Date(now+adjusted).toISOString();
      else r.paused_ms=Math.ceil(adjusted);
    }else if(action==='undo_adjust'){
      if(!p.previous||p.previous.version+1!==r.version||p.expires<now)throw Error('Geri alma süresi doldu veya sayaç değişti.');
      r.end_at=p.previous.end_at;r.paused_ms=p.previous.paused_ms;
    }else if(action==='edit'){
      r.name=p.name;r.timer_mode=p.mode||r.timer_mode||'duration';
      if(r.timer_mode!=='clock')r.duration_seconds=p.duration;
      if(p.presentation)Object.assign(r,p.presentation);
      r.broadcast=p.broadcast;if(p.notifyStart!==undefined)r.notify_start=p.notifyStart;
      if(p.notifyOffsets!==undefined)r.notify_offsets=normalizeOffsets(p.notifyOffsets,r.timer_mode==='clock'&&r.state==='idle'?86400:r.duration_seconds);
      if(r.state==='idle')r.cycle_seconds=p.duration;
    }else if(action==='broadcast')r.broadcast=p.broadcast;
    else throw Error('Geçersiz işlem.');
    r.updated_at=new Date(now).toISOString();r.version=(r.version||0)+1;
    return r;
  }
  return {GRACE,DAY,FRAMES,DELTAS,finishHold,batchTargets,displayLead,upcoming,listOrder,sortEntries,displayEntries,cleanColor,cleanFrame,applyLook,turkeyDate,clockTarget,exactDuration,ringProgress,RING_SVG,setRing,adjustRemaining,normalizeOffsets,milestoneLabel,stateOf,format,parseDuration,splitDuration,order,level,applyAction};
});
