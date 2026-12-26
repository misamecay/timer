/* Mecay Timer v2.2.0 PWA, network-first. OBS is deliberately never cached. */
const CACHE_PREFIX='mecay-timer-shell-'+encodeURIComponent(new URL(self.registration.scope).pathname)+'-';
const CACHE=CACHE_PREFIX+'v2.2.0';
const FILES=['./','./index.html','./version-choice.js?v=2.2.0','./surumler.html','./party.html','./party.css?v=2.2.0','./party.js?v=2.2.0','./v20.css?v=2.2.0','./v201.css?v=2.2.0','./style.css','./app.js?v=2.2.0','./config.js','./timer-core.js?v=2.2.0','./push.js','./v14.css','./v17.css?v=2.2.0','./v18.css?v=2.2.0','./v19.css?v=2.2.0','./overlay-appearance.css?v=2.2.0','./desktop.html','./timer-type.css?v=2.2.0','./assets/fonts/inter-timer-bold.woff','./desktop-launch.css','./desktop-launch.js?v=2.2.0','./manifest.webmanifest','./assets/icon.svg','./assets/icon-192.png','./assets/icon-512.png','./assets/icon-maskable.png','./assets/icon-badge.png'];
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(CACHE_PREFIX)&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  const req=event.request,u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==location.origin||!u.href.startsWith(self.registration.scope)||u.pathname.endsWith('/overlay.html'))return;
  // Do not cache remote API/CDN, secrets, or arbitrary files.
  const allowed=FILES.some(file=>new URL(file,self.registration.scope).pathname===u.pathname);
  if(!allowed)return;
  event.respondWith((async()=>{
    try{
      const response=await fetch(req);
      if(response.ok&&response.type!=='opaque'){const copy=response.clone();await (await caches.open(CACHE)).put(req,copy)}
      return response;
    }catch(e){
      const stored=await caches.match(req,{ignoreSearch:true});
      if(stored)return stored;
      return new Response('Bağlantı yok. Lütfen tekrar deneyin.',{status:503,headers:{'Content-Type':'text/plain;charset=utf-8'}});
    }
  })());
});
self.addEventListener('push',event=>{
  let payload={};try{payload=event.data?.json()||{}}catch{}
  const title=typeof payload.title==='string'?payload.title.slice(0,120):'Mecay Timer';
  const body=typeof payload.body==='string'?payload.body.slice(0,220):'Sayacın güncellendi.';
  const tag=typeof payload.eventId==='string'?'mecay-'+payload.eventId.slice(0,80):'mecay-notice';
  event.waitUntil(self.registration.showNotification(title,{
    body,tag,renotify:false,icon:new URL('assets/icon-192.png',self.registration.scope).href,
    badge:new URL('assets/icon-badge.png',self.registration.scope).href,
    data:{url:new URL('index.html',self.registration.scope).href}
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL('index.html',self.registration.scope).href;
  event.waitUntil((async()=>{
    const windows=await clients.matchAll({type:'window',includeUncontrolled:true});
    const open=windows.find(c=>c.url.startsWith(self.registration.scope)&&!c.url.includes('overlay.html')&&!c.url.includes('demo=1'));
    if(open)return open.focus();return clients.openWindow(target);
  })());
});
