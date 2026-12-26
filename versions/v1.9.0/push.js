(function(){
'use strict';
const $=id=>document.getElementById(id);
if(document.body.dataset.overlay==='true')return;
const demo=new URLSearchParams(location.search).get('demo')==='1';
const storageKey='mecay-timer-push-device-v1';
const iOS=/iPad|iPhone|iPod/.test(navigator.userAgent)||(/Mac/.test(navigator.platform)&&navigator.maxTouchPoints>1);
const standalone=()=>navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
let api=null,reg=null,subscription=null,publicKey=null,registered=false,pending=false,installEvent=null,setupError='',keyMismatch=false;
function readDevice(){
  try{const d=JSON.parse(localStorage.getItem(storageKey)||'null');return d&&/^[a-f0-9]{64}$/.test(d.secret)&&typeof d.id==='string'?d:null}catch{return null}
}
function device(){
  let d=readDevice();
  if(!d){d={id:crypto.randomUUID(),secret:Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')};localStorage.setItem(storageKey,JSON.stringify(d))}
  return d;
}
function base64ToUint8(s){
  const b64=s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4);
  return Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
}
function message(text,isError=false){$('push-message').textContent=text||'';$('push-message').classList.toggle('form-error',isError)}
function supported(){return 'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window&&window.isSecureContext}
async function rpc(name,args){if(!api)throw Error('Sunucu bağlantısı hazır değil.');const r=await api.rpc(name,args||{});if(r.error)throw Error(r.error.message);return r.data}
function update(){
  if(!$('push-dialog'))return;
  const permission='Notification' in window?Notification.permission:'unsupported';
  const iosInstall=iOS&&!standalone();
  const ready=!demo&&!iosInstall&&supported()&&!!publicKey&&!!reg;
  $('push-install').hidden=standalone()||(!installEvent&&!iOS);
  $('push-install').textContent=iOS?'iPhone’a ekleme adımları':'Ana ekrana ekle';
  $('push-enable').hidden=registered;
  $('push-enable').disabled=pending||!ready||permission==='denied'||keyMismatch;
  $('push-disable').hidden=!subscription&&!registered;
  $('push-disable').disabled=pending||!api;
  $('push-test').disabled=pending||!registered;
  $('push-test').hidden=!registered;
  $('notification-button').classList.toggle('notification-on',registered);
  $('push-state').textContent=demo?'Demo':registered?'Açık':permission==='denied'?'Engellendi':'Kapalı';
  $('push-state').className='state-pill '+(registered?'enabled':'');
  if(demo)message('Demo bildirim göndermez. Gerçek Supabase bağlantısını kullan.');
  else if(iosInstall)message('iPhone / iPad: Safari paylaş menüsünden Ana Ekrana Ekle, ardından uygulama ikonundan aç. iOS/iPadOS 16.4 veya üzeri gerekir.');
  else if(!supported())message('Bu tarayıcı Web Push desteklemiyor. Güncel Safari (ana ekran uygulaması) veya Chrome kullan.',true);
  else if(permission==='denied')message('Bildirim izni kapalı. Cihazın uygulama/bildirim ayarlarından izin ver.',true);
  else if(setupError)message(setupError,true);
  else if(!publicKey)message('Sunucu bildirim kurulumu henüz tamamlanmamış.');
  else if(!reg)message('Uygulama bildirim servisi hazırlanıyor…');
  else if(!registered&&!pending)message('İzin verdiğinde bu cihaz, her sayacın seçili bildirimlerini uygulama kapalıyken de alabilir.');
  else if(registered&&!pending)message('Bu cihaz bildirimlere abone. Test bildirimi ile kontrol edebilirsin.');
}
async function refreshKey(){
  if(!api||demo)return;
  try{
    const key=await rpc('lt_push_public_key');
    publicKey=typeof key==='string'&&/^[A-Za-z0-9_-]{87}$/.test(key)?key:null;
    setupError='';
    if(!publicKey)registered=false;
  }catch{publicKey=null;setupError='Bildirim SQL / sunucu kurulumu henüz hazır değil.'}
  update();
}
async function registerDevice(sub){
  const d=device(),json=sub.toJSON();
  if(!json.keys?.p256dh||!json.keys?.auth)throw Error('Tarayıcı abonelik anahtarları eksik.');
  await rpc('lt_push_register',{p_id:d.id,p_secret:d.secret,p_endpoint:sub.endpoint,
    p_p256dh:json.keys.p256dh.replace(/=+$/,''),p_auth:json.keys.auth.replace(/=+$/,'')});
  registered=true;
}
async function restore(){
  if(!reg||!publicKey||!supported()||demo)return;
  try{
    subscription=await reg.pushManager.getSubscription();
    const d=readDevice();
    keyMismatch=false;
    if(subscription?.options?.applicationServerKey){
      const actual=new Uint8Array(subscription.options.applicationServerKey),expected=base64ToUint8(publicKey);
      keyMismatch=actual.length!==expected.length||actual.some((v,i)=>v!==expected[i]);
    }
    if(keyMismatch){registered=false;setupError='Bildirim anahtarı değişti. Önce bildirimleri kapatıp tekrar aç.'}
    else if(subscription&&d&&Notification.permission==='granted'){
      await registerDevice(subscription);setupError='';
    }else registered=false;
  }catch(e){registered=false;setupError='Abonelik doğrulanamadı. Bildirimi kapatıp yeniden açmayı dene.'}
  update();
}
async function enable(){
  if(pending||demo||!reg||!publicKey||!api||keyMismatch)return;
  pending=true;setupError='';update();
  try{
    // Start subscribe in the original button gesture; iOS requires direct user interaction.
    const hadSubscription=!!subscription;
    subscription=subscription||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:base64ToUint8(publicKey)});
    try{await registerDevice(subscription)}
    catch(e){if(!hadSubscription){await subscription.unsubscribe().catch(()=>{});subscription=null}throw e}
    message('Bildirimler açıldı.');
  }catch(e){
    registered=false;setupError=e.name==='NotAllowedError'?'Bildirim izni verilmedi.':(e.message||'Bildirimler açılamadı.');
  }finally{pending=false;update()}
}
async function disable(){
  if(pending||!api)return;
  pending=true;update();
  try{
    const d=readDevice();
    if(d)await rpc('lt_push_remove',{p_id:d.id,p_secret:d.secret});
    if(subscription)await subscription.unsubscribe();
    localStorage.removeItem(storageKey);subscription=null;registered=false;setupError='';keyMismatch=false;
  }catch(e){setupError='Kapatma işlemi tamamlanamadı: '+e.message}
  finally{pending=false;update()}
}
async function test(){
  if(!registered||pending)return;
  const d=readDevice();if(!d)return;
  pending=true;update();
  try{await rpc('lt_push_test',{p_id:d.id,p_secret:d.secret});message('Test isteği sıraya alındı. Bildirimi birkaç saniye içinde kontrol et.')}
  catch(e){message(e.message,true)}
  finally{pending=false;$('push-test').disabled=!registered;$('push-disable').disabled=false}
}
window.MecayPush={
  async attach(client){api=client;await refreshKey();await restore()},
  async refresh(){await refreshKey();await restore()}
};
$('notification-button').addEventListener('click',()=>{
  $('push-dialog').showModal();update();
  if(api&&!demo)window.MecayPush.refresh();
});
$('push-enable').onclick=enable;$('push-disable').onclick=disable;$('push-test').onclick=test;
$('push-install').onclick=async()=>{
  if(installEvent){const e=installEvent;installEvent=null;await e.prompt();await e.userChoice;update()}
  else message('Safari → Paylaş → Ana Ekrana Ekle → Ekle. Daha sonra ana ekrandaki Mecay Timer ikonundan aç.');
};
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;update()});
window.addEventListener('appinstalled',()=>{installEvent=null;update()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&api&&!demo)window.MecayPush.refresh()});
if('serviceWorker' in navigator&&window.isSecureContext&&!demo){
  navigator.serviceWorker.register('../../sw.js',{scope:'../../'})
    .then(()=>navigator.serviceWorker.ready)
    .then(async r=>{reg=r;subscription='pushManager' in r?await r.pushManager.getSubscription():null;update();await restore()})
    .catch(()=>{setupError='Servis çalışanı kurulamadı. HTTPS ve dosya yollarını kontrol et.';update()});
}
update();
})();
