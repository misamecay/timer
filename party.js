(() => {
'use strict';
const $=id=>document.getElementById(id);
const config=window.MECAY_TIMER_CONFIG;
const number=new Intl.NumberFormat('tr-TR');
const format=value=>number.format(BigInt(value||0));
const sections={party:'Party üyeleri',items:'Düşen itemler',prices:'Satış fiyatları',total:'Toplam net satış',receivables:'Oyuncu alacakları'};
const features={party:true,items:true,prices:false,total:false,receivables:false};
const EMPTY={catalog:[],parties:[],drops:[],removed:[],balances:[],payments:[]};
function node(tag,text,cls){
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
function cfg(){
  if(!config?.supabaseKey||!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.supabaseUrl))throw Error('Supabase yapılandırması eksik.');
  return config;
}
async function overlay(){
  const host=$('pk-overlay');
  const token=new URLSearchParams(location.hash.slice(1)).get('party');
  if(!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(token||''))return;
  let signature='',last=performance.now(),busy=false;
  async function pull(){
    if(busy)return;
    busy=true;
    try{
      const c=cfg();
      const response=await fetch(c.supabaseUrl+'/rest/v1/rpc/lt_pk_overlay',{
        method:'POST',headers:{apikey:c.supabaseKey,'Content-Type':'application/json'},body:JSON.stringify({p_token:token}),
        signal:AbortSignal.timeout(8000),cache:'no-store'
      });
      if(!response.ok)throw Error('OBS bağlantısı kurulamadı.');
      const data=await response.json(),next=JSON.stringify(data);
      last=performance.now();
      if(next===signature)return;
      signature=next;host.replaceChildren();
      if(!data||!['players','items','prices','total','receivables'].some(key=>Object.hasOwn(data,key)))return;
      const card=node('article',null,'pk-stream');card.append(node('h1',data.name));
      function block(heading,lines){
        const section=node('section');const list=node('ul');
        for(const line of lines)list.append(node('li',line));
        section.append(node('h2',heading),list);card.append(section);
      }
      if(data.players)block(sections.party,data.players);
      if(data.items)block(sections.items,data.items.map(item=>item.name+' × '+item.count));
      if(data.prices)block(sections.prices,data.prices.map(item=>item.name+' · '+format(item.gross)+' → '+format(item.net)+' net'));
      if(Object.hasOwn(data,'total'))block(sections.total,[format(data.total)]);
      if(data.receivables)block(sections.receivables,data.receivables.map(item=>item.name+' · '+format(item.amount)));
      host.append(card);
    }catch{
      if(performance.now()-last>15000){signature='';host.replaceChildren();}
    }finally{busy=false;}
  }
  pull();setInterval(pull,2500);
}
if($('pk-overlay')){overlay();return;}

let client,account=null,overview={boxes:[],members:[]},data=EMPTY,box='',selected='',dialogAction=null;
let loadVersion=0,writing=false,loading=false;
const status=$('pk-status'),dialog=$('pk-dialog'),fields=$('pk-fields');
const activePlayers=()=>data.catalog.filter(c=>c.kind==='player'&&!c.archived);
const activeItems=()=>data.catalog.filter(c=>c.kind==='item'&&!c.archived);
const nameOf=id=>data.catalog.find(c=>c.id===id)?.name||'Oyuncu';
const listEmpty=(host,label)=>{host.replaceChildren(node('p',label,'muted'));};
function button(text,callback,cls='outline'){
  const el=node('button',text,'btn '+cls);el.type='button';el.onclick=callback;return el;
}
function labeled(text,input){
  const label=node('label',text,'field');label.append(input);return label;
}
function input(name,value='',type='text',max=80){
  const el=node('input');el.name=name;el.type=type;el.value=value;el.maxLength=max;el.required=true;return el;
}
function choice(name,options){
  const el=node('select');el.name=name;el.required=true;
  for(const [value,text] of options){const item=node('option',text);item.value=value;el.append(item);}
  return el;
}
function checks(entries,selectedValues=[],archivedAllowed=[]){
  const host=node('div',null,'pk-picker'), inputs=[];
  for(const entry of entries.filter(entry=>!entry.archived||archivedAllowed.includes(entry.id))){
    const label=node('label'), control=node('input');control.type='checkbox';control.value=entry.id;
    control.checked=selectedValues.includes(entry.id);
    inputs.push(control);label.append(control,node('span',entry.name));host.append(label);
  }
  return {host,values:()=>inputs.filter(el=>el.checked).map(el=>el.value)};
}
function show(title,elements,onSubmit,submit='Kaydet'){
  $('pk-dialog-title').textContent=title;fields.replaceChildren(...elements);
  $('pk-form-error').hidden=true;$('pk-submit').textContent=submit;$('pk-submit').hidden=!onSubmit;
  dialogAction=onSubmit;
  if(!dialog.open)dialog.showModal();
}
function alertForm(error){$('pk-form-error').textContent=error.message;$('pk-form-error').hidden=false;}
async function rpc(fn,args={}){
  const {data:answer,error}=await client.rpc(fn,args);
  if(error)throw Error(error.code==='PGRST202'?'Party Kasası için v2.1 SQL güncellemesini uygula.':error.message);
  return answer;
}
async function write(action,payload={},scope=box){
  return rpc('lt_pk_action',{p_box:scope||null,p_action:action,p_data:payload});
}
async function reload(fetchOverview=false){
  if(!account)return;
  const seq=++loadVersion;loading=true;
  try{
    if(fetchOverview){
      const next=await rpc('lt_pk_start');
      if(seq!==loadVersion)return;
      overview=next;
      box=overview.boxes.some(b=>b.id===box)?box:overview.boxes[0]?.id||'';
    }
    const next=box?await rpc('lt_pk_read',{p_box:box}):EMPTY;
    if(seq!==loadVersion)return;
    data=next;
    if(!data.parties.some(p=>p.id===selected))selected=data.parties.find(p=>!p.ended_at)?.id||'';
    render();
  }catch(error){
    if(seq===loadVersion){
      data=EMPTY;render();status.textContent=error.message;
    }
  }finally{if(seq===loadVersion)loading=false;}
}
function readCommission(value){
  const text=String(value).trim().replace(',','.');
  if(!/^\d{1,3}(?:\.\d{1,2})?$/.test(text))throw Error('Komisyon yüzdesini 0–100 arasında gir.');
  const [whole,frac='']=text.split('.');
  const bps=Number(whole)*100+Number(frac.padEnd(2,'0'));
  if(bps>10000)throw Error('Komisyon yüzdesini 0–100 arasında gir.');
  return bps;
}
function saleValues(gross,commission,players){
  if(!/^[0-9]{1,12}$/.test(gross)||BigInt(gross)<1n)throw Error('Geçerli satış fiyatı gir.');
  if(players.length===0)throw Error('En az bir hak sahibi seç.');
  const bps=readCommission(commission),price=BigInt(gross);
  const fee=(price*BigInt(bps)+5000n)/10000n,net=price-fee;
  return {fee,net,bps,share:net/BigInt(players.length),extra:net%BigInt(players.length)};
}
function editParty(party){
  const catalog=activePlayers();
  if(!catalog.length&&!party){catalogDialog('player','Önce kataloğa en az bir oyuncu ekle.');return;}
  const title=input('party-name',party?.name||'');
  const pick=checks(data.catalog.filter(c=>c.kind==='player'),party?.players,party?.players);
  const controls=party?[node('h3','Party üyeleri'),pick.host]:[labeled('Party adı',title),node('h3','Oyuncuları seç'),pick.host];
  show(party?'Party üyelerini düzenle':'Party kur',controls,async()=>{
    const players=pick.values();
    if(!players.length)throw Error('En az bir oyuncu seç.');
    if(party)await write('party_members',{id:party.id,players});
    else {const result=await write('party_create',{name:title.value,players});selected=result.id;}
  });
}
function catalogDialog(kind,message=''){
  const rows=data.catalog.filter(c=>c.kind===kind);
  const list=node('div',null,'pk-list');
  for(const entry of rows){
    const line=node('div',null,'pk-row');
    line.append(node('span',entry.name+(entry.archived?' · Arşivde':'')));
    const actions=node('div',null,'pk-actions');
    actions.append(button(entry.archived?'Geri getir / düzenle':'Düzenle',()=>catalogEdit(kind,entry)));
    if(!entry.archived)actions.append(button('Kaldır',()=>show('Katalogdan kaldır',[
      node('p',entry.name+' seçim listelerinden kalkar. Geçmiş kayıtlarda adı ve alacağı korunur.')
    ],()=>write('catalog_archive',{id:entry.id}),'Kaldır'),'ghost'));
    line.append(actions);list.append(line);
  }
  if(!rows.length)listEmpty(list,'Bu katalog henüz boş.');
  show(kind==='player'?'Oyuncu kataloğu':'İtem kataloğu',[
    ...(message?[node('p',message,'muted')]:[]),button(kind==='player'?'Oyuncu ekle':'İtem ekle',()=>catalogEdit(kind,null),'gold'),list
  ],null);
}
function catalogEdit(kind,entry){
  const field=input('catalog-name',entry?.name||'');
  show(entry?'Katalog kaydını düzenle':kind==='player'?'Oyuncu ekle':'İtem ekle',
    [labeled(kind==='player'?'Oyuncu adı':'İtem adı',field)],()=>write('catalog_save',{id:entry?.id??null,kind,name:field.value}));
}
function addDrop(party){
  if(!activeItems().length){catalogDialog('item','Önce kataloğa bir item ekle.');return;}
  const pick=choice('drop-item',activeItems().map(item=>[item.id,item.name]));
  show('Düşen itemi ekle',[labeled('İtem',pick),node('p','Hak sahipleri · '+party.players.map(nameOf).join(', '),'muted')],
    ()=>write('drop',{id:party.id,item:pick.value}),'Düşüşü kaydet');
}
function sell(drop){
  const price=input('price',drop.gross??drop.ask_price??'','text',12);price.inputMode='numeric';
  const commission=input('commission',String((drop.commission_bps??1500)/100),'text',6);commission.inputMode='decimal';
  const rights=checks(data.catalog.filter(c=>c.kind==='player'),drop.players,drop.players);
  const preview=node('output',null,'pk-sale-preview');
  function estimate(){
    try{
      const calc=saleValues(price.value,commission.value,rights.values());
      preview.textContent='Net '+format(calc.net)+' · Oyuncu başına '+format(calc.share)+(calc.extra?' · '+format(calc.extra)+' oyuncuya 1 ek':'');
    }catch{preview.textContent='Net tutar, fiyat ve hak sahipleri girildiğinde görünür.';}
  }
  for(const el of [price,commission,rights.host])el.addEventListener('input',estimate);
  estimate();
  show('Satış · '+drop.item_name,[labeled('Satış fiyatı',price),labeled('Komisyon (%)',commission),
    node('h3','Bu itemin hak sahipleri'),rights.host,preview],()=>{
    const players=rights.values(),calc=saleValues(price.value,commission.value,players);
    return write('sell',{id:drop.id,gross:price.value,commission_bps:calc.bps,players,revision:drop.revision});
  },'Satışı kaydet');
}
function dropAction(drop,action,payload={}){
  return write(action,{id:drop.id,revision:drop.revision,...payload});
}
function listing(drop){
  const ask=input('ask-price',drop.ask_price??'','text',12);ask.inputMode='numeric';
  show('Satış ilanı · '+drop.item_name,[labeled('İstenen fiyat',ask)],()=>{
    if(!/^[0-9]{1,12}$/.test(ask.value)||BigInt(ask.value)<1n)throw Error('Geçerli bir ilan fiyatı gir.');
    return dropAction(drop,'list_drop',{ask_price:ask.value});
  },'İlan fiyatını kaydet');
}
function editDrop(drop){
  const pick=choice('item',data.catalog.filter(x=>x.kind==='item'&&(!x.archived||x.id===drop.item_id)).map(x=>[x.id,x.name]));
  pick.value=drop.item_id;
  const rights=checks(data.catalog.filter(x=>x.kind==='player'),drop.players,drop.players);
  show('Düşüşü düzenle',[labeled('İtem',pick),node('h3','Hak sahipleri'),rights.host],()=>{
    const players=rights.values();if(!players.length)throw Error('En az bir hak sahibi seç.');
    return dropAction(drop,'edit_drop',{item:pick.value,players});
  });
}
function confirmAction(title,message,action){
  show(title,[node('p',message)],action,title);
}
function dropOptions(drop){
  const ops=[];
  if(drop.transferred_at){
    ops.push(button('Aktarımı geri al',()=>confirmAction('Aktarımı geri al','Bu satıştan oluşan açık alacaklar kaldırılır. Ödenen pay varsa önce ödemeyi geri al.',
      ()=>dropAction(drop,'undo_transfer'))));
  }else if(drop.sold_at){
    ops.push(button('Satışı geri al',()=>confirmAction('Satışı geri al','İtem, varsa ilan fiyatıyla yeniden satış durumuna döner.',
      ()=>dropAction(drop,'undo_sell'))));
  }else{
    ops.push(button('Düşüşü düzenle',()=>editDrop(drop)));
    if(drop.can_undo_listing)ops.push(button('İlan değişikliğini geri al',()=>confirmAction('İlan değişikliğini geri al','Bir önceki ilan fiyatı geri gelir.',()=>dropAction(drop,'undo_listing'))));
    if(drop.ask_price)ops.push(button('İlanı kaldır',()=>confirmAction('İlanı kaldır','İtem düşüş listesinde kalır.',()=>dropAction(drop,'unlist_drop'))));
    ops.push(button('Düşüşü kaldır',()=>confirmAction('Düşüşü kaldır','Kaldırılan itemler bölümünden geri getirebilirsin.',
      ()=>dropAction(drop,'remove_drop'))));
  }
  const options=node('div',null,'pk-actions');options.append(...ops);
  show('İşlemler · '+drop.item_name,[options],null);
}
function transfer(drop){
  const net=BigInt(drop.gross)-BigInt(drop.fee);
  show('Oyunculara aktar',[node('p',drop.item_name+' · Net '+format(net)),
    node('p',drop.players.map(nameOf).join(', '),'muted')],
    ()=>write('transfer',{id:drop.id,revision:drop.revision}),'Alacaklara aktar');
}
function obs(party){
  const enabled=node('input');enabled.type='checkbox';enabled.checked=!!party.obs_token;
  const enableLabel=node('label');enableLabel.append(enabled,node('span',' OBS paylaşımı açık'));
  const flags=checks(Object.entries(sections).map(([id,name])=>({id,name})),
    Object.keys(sections).filter(k=>(party.obs||features)[k]));
  const settings=[enableLabel,flags.host];
  if(party.obs_token)settings.push(button('OBS bağlantısını kopyala',async()=>{
    const url=new URL('party-overlay.html',location.href);url.hash='party='+party.obs_token;
    try{await navigator.clipboard.writeText(url.href);status.textContent='Party OBS bağlantısı kopyalandı.';}
    catch{const field=input('obs-url',url.href);field.readOnly=true;fields.append(field);field.select();}
  }));
  show('Party OBS yayını',settings,()=>write('obs',{id:party.id,enabled:enabled.checked,
    sections:Object.fromEntries(Object.keys(sections).map(k=>[k,flags.values().includes(k)]))}));
}
function delegate(){
  const rows=node('div',null,'pk-list');
  for(const member of overview.members){
    const row=node('div',null,'pk-row');
    row.append(node('span',member.name),button(member.enabled?'Yetkiyi kaldır':'Yetki ver',()=>{
      show(member.enabled?'Ortak kasa yetkisini kaldır':'Ortak kasa yetkisi ver',[
        node('p',member.name+' · Yetki yalnızca ortak party kasası için geçerli.')
      ],()=>write('delegate',{id:member.id,enabled:!member.enabled},null),member.enabled?'Yetkiyi kaldır':'Yetki ver');
    }));rows.append(row);
  }
  if(!overview.members.length)listEmpty(rows,'Yetki verilebilecek onaylı üye yok.');
  show('Ortak kasa yetkileri',[rows],null);
}
function render(){
  const boxControl=$('pk-box');
  boxControl.replaceChildren(...overview.boxes.map(b=>{const o=node('option',b.name);o.value=b.id;return o;}));
  boxControl.value=box;
  $('pk-access').hidden=!account;
  $('pk-delegate').hidden=!overview.admin;
  $('pk-personal').hidden=!overview.can_create;
  $('pk-shared').hidden=!overview.can_shared;
  $('pk-new').hidden=!box;
  $('pk-work').hidden=!box;
  if(!box){status.textContent='Kişisel kasa açabilir veya ortak kasa yetkisi isteyebilirsin.';return;}
  status.textContent='Kasa güncel.';
  const netSales=data.drops.reduce((s,d)=>s+BigInt(d.gross||0)-BigInt(d.fee||0),0n);
  const pending=data.drops.filter(d=>d.sold_at&&!d.transferred_at).reduce((s,d)=>s+BigInt(d.gross)-BigInt(d.fee),0n);
  const dues=data.balances.reduce((s,d)=>s+BigInt(d.amount),0n);
  $('pk-metrics').replaceChildren(...[['Toplam net satış',netSales],['Aktarılacak',pending],['Açık alacak',dues]].map(([title,value])=>{
    const tile=node('div',null,'pk-metric');tile.append(node('span',title),node('strong',format(value)));return tile;
  }));
  for(const [host,rows,empty] of [
    [$('pk-active'),data.parties.filter(p=>!p.ended_at),'Aktif party yok.'],
    [$('pk-old'),data.parties.filter(p=>p.ended_at),'Geçmiş party yok.']
  ]){
    host.replaceChildren();
    for(const row of rows){
      const item=button(row.name,()=>{selected=row.id;render();});
      item.setAttribute('aria-pressed',String(row.id===selected));host.append(item);
    }
    if(!rows.length)listEmpty(host,empty);
  }
  const party=data.parties.find(p=>p.id===selected);
  const panel=$('pk-party');panel.replaceChildren();
  if(party){
    panel.append(node('h2',party.name),node('p',party.players.map(nameOf).join(' · '),'pk-copy muted'));
    if(!party.ended_at){
      const actions=node('div',null,'pk-actions pk-row');
      actions.append(button('İtem ekle',()=>addDrop(party),'gold'),button('Oyuncular',()=>editParty(party)),
        button('OBS ayarları',()=>obs(party)),button('Party’yi bitir',()=>show('Party’yi bitir',[
          node('p','Party aktif listeden kalkar. Kalan itemleri geçmiş party’den satabilirsin.')
        ],async()=>{await write('party_end',{id:party.id});selected='';},'Party’yi bitir'),'ghost'));
      panel.append(actions);
    }else{
      panel.append(button('Party’yi yeniden aç',()=>confirmAction('Party’yi yeniden aç',
        'Party aktif listeye döner. OBS paylaşımını ayrıca açabilirsin.',()=>write('party_reopen',{id:party.id}))));
    }
    const drops=data.drops.filter(d=>d.party_id===party.id);
    const partyNet=drops.reduce((s,d)=>s+BigInt(d.gross||0)-BigInt(d.fee||0),0n);
    const partyPending=drops.filter(d=>d.sold_at&&!d.transferred_at).reduce((s,d)=>s+BigInt(d.gross)-BigInt(d.fee),0n);
    panel.append(node('p','Bu party · Net '+format(partyNet)+' · Aktarılacak '+format(partyPending),'muted'));
    panel.append(node('h3','Düşen itemler'));
    for(const [index,drop] of drops.entries()){
      const row=node('div',null,'pk-row'),title=node('div'),actions=node('div',null,'pk-actions');
      const detail=drop.sold_at?'Net '+format(BigInt(drop.gross)-BigInt(drop.fee))+' · ':drop.ask_price?'İlan '+format(drop.ask_price)+' · ':'';
      title.append(node('strong',drop.item_name),node('small','#'+(drops.length-index)+' · '+detail+drop.players.map(nameOf).join(', ')));
      actions.append(node('span',drop.transferred_at?'Aktarıldı':drop.sold_at?'Satıldı':drop.ask_price?'Satışta':'Bekliyor','pk-status-chip'));
      if(!drop.transferred_at){
        if(!drop.sold_at)actions.append(button(drop.ask_price?'Fiyatı değiştir':'Satışa koy',()=>listing(drop)));
        actions.append(button(drop.sold_at?'Satışı düzenle':'Satıldı',()=>sell(drop)));
        if(drop.sold_at)actions.append(button('Oyunculara aktar',()=>transfer(drop),'gold'));
      }
      actions.append(button("İşlemler",()=>dropOptions(drop),"ghost"));
      row.append(title,actions);panel.append(row);
    }
    if(!drops.length)panel.append(node('p','Bu party’ye henüz item eklenmedi.','muted'));
    const removed=(data.removed||[]).filter(d=>d.party_id===party.id);
    if(removed.length){
      const pocket=node('details');pocket.append(node('summary','Kaldırılan itemler'));
      for(const item of removed){
        const row=node('div',null,'pk-row');row.append(node('span',item.item_name),
          button('Geri getir',()=>confirmAction('Düşüşü geri getir','İtem düşüş listesine döner.',()=>dropAction(item,'restore_drop'))));
        pocket.append(row);
      }
      panel.append(pocket);
    }
  }else panel.append(node('h2','Party işlemleri'),node('p','İşlem yapmak için aktif veya geçmiş bir party seç.','muted'));
  const balances=$('pk-balances');balances.replaceChildren();
  for(const line of data.balances){
    const row=node('div',null,'pk-row');
    row.append(node('strong',nameOf(line.player_id)+' · '+format(line.amount)),
      button('Ödeme yapıldı',()=>show('Alacağın tamamını kapat',[
        node('p',nameOf(line.player_id)+' · '+format(line.amount)+' ödendi olarak kaydedilecek.')
      ],()=>write('pay',{id:line.player_id,amount:line.amount}),'Ödeme yapıldı')));
    balances.append(row);
  }
  if(!data.balances.length)listEmpty(balances,'Açık alacak yok.');
  const payments=$('pk-payments');payments.replaceChildren();
  for(const line of data.payments){
    const row=node('div',null,'pk-row');row.append(node('span',nameOf(line.player_id)+' · '+format(line.amount)+' · '+new Date(line.paid_at).toLocaleString('tr-TR')));
    if(line.id)row.append(button('Ödemeyi geri al',()=>confirmAction('Ödemeyi geri al',
      'Ödeme kaydı iptal edilir ve tutar oyuncunun açık alacağına geri döner.',()=>write('undo_payment',{id:line.id})),'ghost'));
    payments.append(row);
  }
  if(!data.payments.length)listEmpty(payments,'Kayıtlı ödeme yok.');
}
function sessionChanged(session){
  const id=session?.user?.id||null;
  $('pk-auth').hidden=!!id;$('pk-signout').hidden=!id;
  if(id===account)return;
  account=id;loadVersion++;data=EMPTY;overview={boxes:[],members:[]};box='';selected='';
  if(dialog.open&&!writing)dialog.close();
  $('pk-access').hidden=true;$('pk-work').hidden=true;
  status.textContent=id?'Kasa yükleniyor…':'Party Kasası için hesabına giriş yap.';
  if(id)reload(true);
}
$('pk-box').onchange=e=>{box=e.target.value;selected='';data=EMPTY;render();reload();};
function openBox(shared){
  const name=input('box-name','', 'text',64);
  show(shared?'Ortak kasa aç':'Kişisel kasa aç',[labeled('Kasa adı',name),node('p',
    shared?'Bu kasayı ortak kasa yöneticileri yönetebilir.':'Bu kasayı yalnızca hesabın yönetir.','muted')],async()=>{
    const result=await write(shared?'shared_create':'personal',{name:name.value},null);box=result.id;selected='';
  },'Kasayı aç');
}
$('pk-personal').onclick=()=>openBox(false);
$('pk-shared').onclick=()=>openBox(true);
$('pk-delegate').onclick=delegate;
$('pk-new').onclick=()=>editParty(null);
$('pk-players').onclick=()=>catalogDialog('player');
$('pk-items').onclick=()=>catalogDialog('item');
$('pk-clear').onclick=()=>{
  const typed=input('reset-check','', 'text',7);
  show('Geçmiş işlemleri sıfırla',[
    node('p','Tamamlanan işlemler ve ödeme geçmişi silinir. Aktif party’ler, açık alacaklar, bekleyen itemler ve katalog korunur.'),
    labeled('Onay için SIFIRLA yaz',typed)
  ],()=>{
    if(typed.value!=='SIFIRLA')throw Error('Onay için SIFIRLA yaz.');
    return write('clear_history',{confirm:typed.value});
  },'Geçmişi sıfırla');
};
$('pk-close').onclick=()=>{if(!writing)dialog.close();};
dialog.addEventListener('cancel',event=>{if(writing)event.preventDefault();});
$('pk-form').onsubmit=async event=>{
  event.preventDefault();if(writing||!dialogAction)return;
  const id=account;writing=true;$('pk-submit').disabled=true;$('pk-form-error').hidden=true;
  status.textContent='Kaydediliyor…';
  try{await dialogAction();dialog.close();if(account===id)await reload(true);}
  catch(error){if(dialog.open)alertForm(error);}
  finally{writing=false;$('pk-submit').disabled=false;}
};
$('pk-signout').onclick=async()=>{try{await client.auth.signOut();sessionChanged(null);}catch(error){status.textContent=error.message;}};
$('pk-login').onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget,values=new FormData(form),identifier=String(values.get('identifier')).trim(),password=values.get('password');
  const submit=form.querySelector('button');submit.disabled=true;status.textContent='Giriş yapılıyor…';
  try{
    let response;
    if(identifier.includes('@'))response=await client.auth.signInWithPassword({email:identifier,password});
    else{
      const {data,error}=await client.functions.invoke('mecay-login',{body:{identifier,password}});
      if(error)throw Error('Kullanıcı adı veya şifre doğrulanamadı.');
      response=await client.auth.setSession({access_token:data.access_token,refresh_token:data.refresh_token});
    }
    if(response.error)throw response.error;
    sessionChanged(response.data.session);
  }catch(error){status.textContent=error.message;}
  finally{submit.disabled=false;form.elements.password.value='';}
};
async function init(){
  try{
    const c=cfg();
    if(!window.supabase){
      let loaded=false;
      for(const src of ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2','https://unpkg.com/@supabase/supabase-js@2']){
        await new Promise(resolve=>{
          const script=node('script');script.src=src;
          const limit=setTimeout(()=>{script.remove();resolve();},8000);
          script.onload=()=>{clearTimeout(limit);loaded=!!window.supabase;resolve();};
          script.onerror=()=>{clearTimeout(limit);resolve();};document.head.append(script);
        });
        if(loaded)break;
      }
      if(!window.supabase)throw Error('Giriş modülü yüklenemedi.');
    }
    client=window.supabase.createClient(c.supabaseUrl,c.supabaseKey,{auth:{storageKey:'mecay-timer-auth-v1'}});
    const {data}=await client.auth.getSession();
    sessionChanged(data.session);
    if(!data.session)status.textContent='Party Kasası için hesabına giriş yap.';
    client.auth.onAuthStateChange((_event,session)=>setTimeout(()=>sessionChanged(session),0));
    setInterval(()=>{if(account&&!loading&&!writing&&!dialog.open&&!document.hidden)reload(true);},6000);
  }catch(error){status.textContent=error.message;}
}
init();
})();
