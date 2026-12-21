(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.TimerCore=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const GRACE=15000;
  function stateOf(timer,now){
    if(timer.state==='idle')return {status:'idle',left:timer.duration_seconds*1000,visible:false,progress:1};
    const total=(timer.cycle_seconds||timer.duration_seconds)*1000;
    if(timer.state==='paused'){
      const left=Math.max(0,Number(timer.paused_ms)||0);
      return {status:'paused',left,visible:left>0,progress:Math.min(1,left/total)};
    }
    const end=Date.parse(timer.end_at);
    if(!Number.isFinite(end))return {status:'idle',left:0,visible:false,progress:0};
    const left=Math.max(0,end-now);
    return {status:left>0?'running':now<end+GRACE?'finished':'expired',left,visible:now<end+GRACE,progress:Math.min(1,left/total)};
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
    const r={...row};
    const current=stateOf(r,now);
    if(action==='restart'){
      r.state='running';r.cycle_seconds=r.duration_seconds;r.end_at=new Date(now+r.duration_seconds*1000).toISOString();r.paused_ms=null;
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
      r.name=p.name;r.duration_seconds=p.duration;r.broadcast=p.broadcast;if(p.notifyStart!==undefined)r.notify_start=p.notifyStart;if(p.notifyOffsets!==undefined)r.notify_offsets=normalizeOffsets(p.notifyOffsets,p.duration);
      if(r.state==='idle')r.cycle_seconds=p.duration;
    }else if(action==='broadcast')r.broadcast=p.broadcast;
    else throw Error('Geçersiz işlem.');
    r.updated_at=new Date(now).toISOString();r.version=(r.version||0)+1;
    return r;
  }
  return {GRACE,DELTAS,adjustRemaining,normalizeOffsets,milestoneLabel,stateOf,format,parseDuration,splitDuration,order,level,applyAction};
});
