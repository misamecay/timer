(() => {
'use strict';
const $=id=>document.getElementById(id);
const config=window.MECAY_TIMER_CONFIG;
const number=new Intl.NumberFormat('tr-TR');
const format=value=>number.format(BigInt(value||0));
const sections={party:'Party üyeleri',items:'Düşen itemler',prices:'Satış fiyatları',total:'Toplam net satış',receivables:'Oyuncu alacakları'};
const features={party:true,items:true,prices:false,total:false,receivables:false};
const itemTypes=[['weapon','Silahlar'],['armor','Zırhlar'],['helmet','Kasklar'],['shield','Kalkanlar'],['necklace','Kolyeler'],['bracelet','Bilezikler'],
  ['earrings','Küpeler'],['boots','Ayakkabılar'],['other','Diğer']];
const rarities={normal:['Belirtilmedi',''],common:['Sıradan','#E8E1D1'],uncommon:['Sıra dışı','#A2E78F'],
  rare:['Nadir','#8CCBFF'],epic:['Destansı','#D3ACFF'],legendary:['Efsanevi','#FFBE7A'],unique:['Eşsiz','#FF969D']};
const priceDigits=value=>value.replace(/[^0-9]/g,'');
const priceGroups=value=>value.replace(/\B(?=(\d{3})+(?!\d))/g,'.');
const itemShareStates={waiting:'Fiyat bekliyor',expected:'Beklenen',pending:'Aktarılacak',due:'Alacak',paid:'Ödendi'};
const EMPTY={catalog:[],parties:[],drops:[],removed:[],balances:[],payments:[]};
function node(tag,text,cls){
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
function itemColor(el,value){
  if(/^#[0-9A-F]{6}$/i.test(value||''))el.style.color=value;
  return el;
}
function rarityInk(item){return rarities[item?.rarity]?.[1]||'';}
function groupedItems(host,entries,makeRow){
  for(const [kind,label] of itemTypes){
    const rows=entries.filter(item=>(item.item_type||'other')===kind);
    if(!rows.length)continue;
    const group=node('section',null,'pk-item-group');
    group.append(node('h3',label,'pk-item-group-title'),...rows.map(makeRow));host.append(group);
  }
}
function partyMoneyBar(values){
  const bar=node('div',null,'pk-party-money');
  bar.append(node('span','Beklenen '+format(values?.expected)),
    node('strong','Kazanç '+format(values?.earned)));
  return bar;
}
function dropState(drop){return drop.sold_at?'sold':drop.ask_price?'listed':'waiting';}
const stateOrder={waiting:0,listed:1,sold:2};
function counts(cards){
  const sizes={waiting:0,listed:0,sold:0};
  for(const card of cards)sizes[card.state]++;
  return sizes.waiting+' düşüş · '+sizes.listed+' satışta · '+sizes.sold+' satıldı';
}
function galleryFor(cards,scope,fetchArt){
  const gallery=node('div',null,'pk-art-grid');
  const groups={waiting:node('div',null,'pk-art-group'),listed:node('div',null,'pk-art-group'),sold:node('div',null,'pk-art-group')};
  for(const item of cards){
    const tile=node('figure',null,'pk-art-tile '+item.state);
    const icon=iconOf(item.item_id,item.image_revision,item.name);
    tile.setAttribute('aria-label',item.name+(item.state==='sold'?' · Satıldı':item.state==='listed'?' · Satışta':' · Yeni düşüş'));
    tile.append(icon,itemColor(node('figcaption',item.name),item.label_color));
    if(item.state==='sold')icon.append(node('span','✓','pk-art-sold'));
    groups[item.state].append(tile);
  }
  gallery.append(...Object.values(groups).filter(group=>group.childElementCount));
  placeArt(gallery,scope,fetchArt);
  return gallery;
}
function cfg(){
  if(!config?.supabaseKey||!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.supabaseUrl))throw Error('Supabase yapılandırması eksik.');
  return config;
}
const artCache=new Map();
function iconOf(item,revision,label){
  const tile=node('span',null,'pk-art'),img=node('img');
  img.alt='';img.decoding='async';
  tile.append(node('span','◇','pk-art-empty'),img);
  tile.title=label||'İtem';
  if(item&&revision>0){tile.dataset.item=item;tile.dataset.rev=revision;}
  return tile;
}
function validJpeg(value){
  return typeof value==='string'&&value.startsWith('/9j/')&&value.length<=32768&&/^[A-Za-z0-9+/]+={0,2}$/.test(value);
}
async function placeArt(host,scope,fetchArt){
  const targets=[...host.querySelectorAll('[data-item][data-rev]')];
  const key=el=>scope+'|'+el.dataset.item+'|'+el.dataset.rev;
  const missing=[...new Map(targets.filter(el=>!artCache.has(key(el))).map(el=>[el.dataset.item,el])).values()];
  try{
    for(let i=0;i<missing.length;i+=20){
      const part=missing.slice(i,i+20);
      const data=await fetchArt(part.map(el=>el.dataset.item));
      for(const el of part){
        const art=data?.[el.dataset.item];
        artCache.set(key(el),validJpeg(art)?art:null);
      }
    }
    for(const el of targets){
      const art=artCache.get(key(el));
      if(art){
        const img=el.querySelector('img');img.src='data:image/jpeg;base64,'+art;
        el.dataset.ready='yes';
      }
    }
  }catch{} // Keep the placeholder when a thumbnail cannot be fetched.
}
async function publicPartyRpc(fn,payload){
  const c=cfg();
  const response=await fetch(c.supabaseUrl+'/rest/v1/rpc/'+fn,{
    method:'POST',headers:{apikey:c.supabaseKey,'Content-Type':'application/json'},body:JSON.stringify(payload),
    signal:AbortSignal.timeout(8000),cache:'no-store'
  });
  if(!response.ok)throw Error('OBS bağlantısı kurulamadı.');
  return response.json();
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
      const data=await publicPartyRpc('lt_pk_assets_overlay_v24',{p_token:token}),next=JSON.stringify(data);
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
      if(data.item_cards){
        const section=node('section');
        section.append(node('h2',sections.items),node('p',counts(data.item_cards),'pk-drop-count'),
          galleryFor(data.item_cards,token,ids=>publicPartyRpc('lt_pk_images_v23',{p_token:token,p_ids:ids})));
        card.append(section);
      }else if(data.items)block(sections.items,data.items.map(item=>item.name+' × '+item.count));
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

let client,account=null,overview={boxes:[],members:[]},data=EMPTY,box='',selected='',dialogAction=null,dialogAfterSave=null;
let loadVersion=0,writing=false,loading=false,showMy=false,myPartySignature='',myPartyRead=0;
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
function moneyInput(name,value=''){
  const field=input(name,priceGroups(priceDigits(String(value))),'text',15);field.inputMode='numeric';
  let previous=field.value;
  const formatInput=()=>{
    const start=field.selectionStart??field.value.length;
    if(/[^0-9.\s]/.test(field.value)){field.value=previous;field.setSelectionRange(Math.min(start,previous.length),Math.min(start,previous.length));return;}
    const digits=priceDigits(field.value).slice(0,12);
    const count=priceDigits(field.value.slice(0,start)).length;
    field.value=priceGroups(digits);previous=field.value;
    let caret=0,seen=0;
    while(caret<field.value.length&&seen<count){if(field.value[caret]!=='.')seen++;caret++;}
    field.setSelectionRange(caret,caret);
  };
  field.addEventListener('input',event=>{if(!event.isComposing)formatInput();});
  field.addEventListener('compositionend',formatInput);
  field.addEventListener('beforeinput',event=>{
    let pos=field.selectionStart;
    if(pos!==field.selectionEnd)return;
    const backwards=event.inputType==='deleteContentBackward'&&field.value[pos-1]==='.';
    const forwards=event.inputType==='deleteContentForward'&&field.value[pos]==='.';
    if(backwards||forwards)field.setSelectionRange(backwards?pos-2:pos,backwards?pos:pos+2);
  });
  return field;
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
function show(title,elements,onSubmit,submit='Kaydet',afterSave=null){
  $('pk-dialog-title').textContent=title;fields.replaceChildren(...elements);
  $('pk-form-error').hidden=true;$('pk-submit').textContent=submit;$('pk-submit').hidden=!onSubmit;
  dialogAction=onSubmit;dialogAfterSave=afterSave;
  if(!dialog.open)dialog.showModal();
}
function alertForm(error){$('pk-form-error').textContent=error.message;$('pk-form-error').hidden=false;}
async function rpc(fn,args={}){
  const {data:answer,error}=await client.rpc(fn,args);
  if(error)throw Error(error.code==='PGRST202'?'Party Kasası SQL güncellemelerinin uygulandığını kontrol et.':error.message);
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
async function editParty(party){
  const catalog=activePlayers();
  if(!catalog.length&&!party){catalogDialog('player','Önce kataloğa en az bir oyuncu ekle.');return;}
  const scope=box,login=account;
  const title=input('party-name',party?.name||'');
  const pick=checks(data.catalog.filter(c=>c.kind==='player'),party?.players,party?.players);
  const controls=party?[node('h3','Party üyeleri'),pick.host]:[labeled('Party adı',title),node('h3','Oyuncuları seç'),pick.host];
  const accounts=node('div',null,'pk-form');
  const linksByPlayer=new Map(),choices=new Map(),selectedAccounts=new Map();
  const renderAccounts=()=>{
    accounts.replaceChildren();choices.clear();
    for(const player of pick.values()){
      const matches=linksByPlayer.get(player)||[];
      if(!matches.length)continue;
      const approved=matches.find(row=>row.approved);
      if(approved){
        accounts.append(node('small',approved.player+' · '+(approved.site_name||approved.code)+' bağlı','muted'));
        continue;
      }
      if(matches.length===1&&matches[0].user_id===login){
        accounts.append(node('small',matches[0].player+' · Kendi hesabın kaydederken bağlanır.','muted'));
        continue;
      }
      const select=node('select');
      select.append(new Option('Hesap bağlamadan ekle',''));
      for(const match of matches)select.append(new Option((match.site_name||'Site hesabı')+' · '+match.code,match.user_id));
      select.value=selectedAccounts.get(player)||'';
      select.onchange=()=>selectedAccounts.set(player,select.value);
      choices.set(player,select);
      accounts.append(labeled(matches[0].player+' · Windows için site hesabı',select));
    }
  };
  pick.host.addEventListener('change',renderAccounts);
  show(party?'Party üyelerini düzenle':'Party kur',[...controls,accounts],async()=>{
    const players=pick.values();
    if(!players.length)throw Error('En az bir oyuncu seç.');
    if(box!==scope||account!==login)throw Error('Kasa değişti. Formu yeniden aç.');
    const links=Array.from(choices).filter(([,select])=>select.value)
      .map(([player_id,select])=>({player_id,user_id:select.value}));
    if(party)await write('party_members',{id:party.id,players,links},scope);
    else {const result=await write('party_create',{name:title.value,players,links},scope);selected=result.id;}
  });
  try{
    const result=await rpc('lt_pk_links_v23',{p_box:scope});
    if(!accounts.isConnected||box!==scope||account!==login)return;
    for(const row of result.links){
      const list=linksByPlayer.get(row.player_id)||[];
      list.push(row);linksByPlayer.set(row.player_id,list);
    }
    renderAccounts();
  }catch(error){if(accounts.isConnected&&box===scope&&account===login)accounts.textContent=error.message;}
}
function catalogDialog(kind,message=''){
  const rows=data.catalog.filter(c=>c.kind===kind);
  const list=node('div',null,'pk-list');
  function catalogRow(entry){
    const line=node('div',null,'pk-row');
    const label=node('span',null,'pk-item-label');
    if(kind==='item')label.append(catalogIcon(entry));
    label.append(itemColor(node('span',entry.name+(entry.archived?' · Arşivde':'')),rarityInk(entry)));line.append(label);
    const actions=node('div',null,'pk-actions');
    actions.append(button(entry.archived?'Geri getir / düzenle':'Düzenle',()=>catalogEdit(kind,entry)));
    if(!entry.archived)actions.append(button('Kaldır',()=>show('Katalogdan kaldır',[
      node('p',entry.name+' seçim listelerinden kalkar. Geçmiş kayıtlarda adı ve alacağı korunur.')
    ],()=>write('catalog_archive',{id:entry.id}),'Kaldır'),'ghost'));
    line.append(actions);return line;
  }
  if(kind==='item')groupedItems(list,rows,catalogRow);
  else list.append(...rows.map(catalogRow));
  if(!rows.length)listEmpty(list,'Bu katalog henüz boş.');
  const actions=node('div',null,'pk-actions');
  actions.append(button(kind==='player'?'Oyuncu ekle':'İtem ekle',()=>catalogEdit(kind,null),'gold'));
  if(kind==='item')actions.append(button('Toplu item ekle',bulkItems),button('Kataloğu tamamla',reuseCatalog));
  show(kind==='player'?'Oyuncu kataloğu':'İtem kataloğu',[...(message?[node('p',message,'muted')]:[]),actions,list],null);
  if(kind==='item')loadArt(list);
}
function reuseCatalog(){
  const scope=box;
  let updated;
  show('Kataloğu tamamla',[node('p','Erişebildiğin aynı türdeki kasalardan eksik itemler, türler, nadirlikler ve görseller alınır.')],
    async()=>{updated=await rpc('lt_pk_catalog_reuse_v253',{p_box:scope});},
    'Kataloğu tamamla',
    ()=>{if(scope===box)status.textContent=updated.added+' item eklendi · '+updated.filled+' item tamamlandı.';});
}
async function packImage(file){
  if(!file||file.size>20*1024*1024)throw Error('En fazla 20 MB boyutunda bir görsel seç.');
  const url=URL.createObjectURL(file);
  try{
    const image=new Image();
    await new Promise((resolve,reject)=>{
      image.onload=resolve;image.onerror=()=>reject(Error('Görsel açılamadı. PNG, JPEG veya WebP seç.'));image.src=url;
    });
    const canvas=node('canvas');canvas.width=canvas.height=128;
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('Görsel küçültülemedi.');
    const scale=Math.min(128/image.width,128/image.height);
    const w=Math.min(128,Math.max(1,Math.round(image.width*scale))),h=Math.min(128,Math.max(1,Math.round(image.height*scale)));
    ctx.fillStyle='#18191f';ctx.fillRect(0,0,128,128);ctx.drawImage(image,(128-w)/2,(128-h)/2,w,h);
    for(const quality of [.84,.65,.45]){
      const jpeg=canvas.toDataURL('image/jpeg',quality).split(',')[1];
      if(validJpeg(jpeg))return jpeg;
    }
    throw Error('Görsel önizlemesi çok büyük.');
  }finally{URL.revokeObjectURL(url);}
}
function catalogIcon(entry){return iconOf(entry?.id,entry?.image_revision,entry?.name);}
function loadArt(host){
  const scope=box;if(scope)placeArt(host,scope,ids=>rpc('lt_pk_images_v23',{p_box:scope,p_ids:ids}));
}
function itemDraft(entry=null,initialPhoto=null,initialName=''){
  const name=input('item-name',entry?.name||initialName),type=choice('item-type',itemTypes);
  type.value=entry?.item_type||'other';
  const rarity=choice('item-rarity',Object.entries(rarities).map(([value,[text]])=>[value,text]));
  rarity.value=entry?.rarity||'normal';
  const preview=catalogIcon(entry),file=node('input'),sample=node('strong',null,'pk-color-preview'),host=node('div',null,'pk-item-draft');
  file.type='file';file.accept='image/png,image/jpeg,image/webp,image/gif';
  const metadata=node('div',null,'pk-draft-meta');
  metadata.append(labeled('İtem türü',type),labeled('Nadirlik',rarity));
  const visual=node('div',null,'pk-draft-image');visual.append(preview,labeled('İtem görseli',file));
  host.append(labeled('İtem adı',name),metadata,visual,sample);
  let remove=false,prepared=null,photo=initialPhoto;
  function update(){sample.style.color=rarities[rarity.value][1];sample.textContent=name.value||'İtem adı';}
  name.addEventListener('input',update);rarity.addEventListener('change',update);update();
  if(entry?.image_revision||initialPhoto)host.append(button('Görseli kaldır',()=>{
    remove=true;file.value='';prepared=null;photo=null;delete preview.dataset.item;
    preview.dataset.ready='no';preview.querySelector('img').removeAttribute('src');
  },'ghost'));
  function packed(selected){
    if(prepared?.file!==selected)prepared={file:selected,result:packImage(selected)};
    return prepared.result;
  }
  async function previewPhoto(){
    const selected=photo;
    if(!selected)return;
    try{
      const jpeg=await packed(selected);
      if(photo!==selected||!host.isConnected)return;
      delete preview.dataset.item;remove=false;
      preview.querySelector('img').src='data:image/jpeg;base64,'+jpeg;preview.dataset.ready='yes';
    }catch(error){if(host.isConnected&&photo===selected)alertForm(error);}
  }
  file.addEventListener('change',()=>{
    if(file.files[0]){photo=file.files[0];previewPhoto();}
  });
  return {host,previewPhoto,pristine:()=>!entry&&!photo&&!name.value.trim()&&type.value==='other'&&rarity.value==='normal',async value(){
    const payload={id:entry?.id??null,kind:'item',name:name.value.trim(),item_type:type.value,rarity:rarity.value};
    if(!payload.name)throw Error('İtem adı gir.');
    if(photo)payload.jpeg=await packed(photo);
    else if(remove)payload.jpeg='';
    return payload;
  }};
}
function catalogEdit(kind,entry,drop){
  if(kind==='player'){
    const field=input('catalog-name',entry?.name||'');
    show(entry?'Katalog kaydını düzenle':'Oyuncu ekle',[labeled('Oyuncu adı',field)],
      ()=>write('catalog_save',{id:entry?.id??null,kind,name:field.value}));
    return;
  }
  const draft=itemDraft(entry),dropNote=drop?noteField(drop.note):null;
  show(drop?'Yeni item ve düşüş':entry?'Katalog kaydını düzenle':'İtem ekle',
    [draft.host,...(dropNote?[labeled('Not (isteğe bağlı)',dropNote)]:[])],async()=>{
      const payload=await draft.value();
      if(drop){payload.party_id=drop.id;payload.note=dropNote.value;}
      return rpc('lt_pk_catalog_item_v25',{p_box:box,p_data:payload});
    },drop?'Düşüşü kaydet':'Kaydet');
  loadArt(draft.host);
}
function bulkItems(){
  const list=node('div',null,'pk-bulk-list'),drafts=[];
  const add=button('Satır ekle',()=>addDraft());
  const files=node('input');files.type='file';files.multiple=true;files.accept='image/png,image/jpeg,image/webp,image/gif';
  function addDraft(entry=null,photo=null,name=''){
    if(drafts.length>=20)return;
    const draft=itemDraft(entry,photo,name);
    const section=node('section',null,'pk-bulk-row');
    const heading=node('div',null,'pk-dialog-title');
    const caption=node('strong');heading.append(caption,button('Satırı kaldır',()=>{
      if(drafts.length===1)return;
      drafts.splice(drafts.indexOf(draft),1);section.remove();renumber();
    },'ghost'));
    draft.caption=caption;draft.section=section;drafts.push(draft);
    section.append(heading,draft.host);list.append(section);renumber();
    if(photo)draft.previewPhoto();
  }
  function renumber(){
    drafts.forEach((draft,index)=>{draft.caption.textContent=(index+1)+'. item';});
    add.disabled=drafts.length>=20;
  }
  files.addEventListener('change',()=>{
    if(writing)return;
    const selected=[...files.files];files.value='';
    if(!selected.length)return;
    const blank=drafts.filter(draft=>draft.pristine());
    if(drafts.length-blank.length+selected.length>20){alertForm(Error('Bir işlemde en fazla 20 item seç.'));return;}
    for(const draft of blank){draft.section.remove();drafts.splice(drafts.indexOf(draft),1);}
    const names=new Map(activeItems().map(item=>[item.name.normalize('NFC').toLocaleLowerCase('tr-TR'),item]));
    for(const file of selected){
      const label=file.name.replace(/\.[^.]+$/,'').trim();
      addDraft(names.get(label.normalize('NFC').toLocaleLowerCase('tr-TR')),file,label);
    }
  });
  addDraft();addDraft();
  show('Toplu item ekle',[labeled('Birden çok fotoğraf seç',files),
    node('p','Dosya adı item adı olarak gelir. Aynı adlı kayıt varsa türü ve nadirliği korunarak düzenleme için açılır.','muted'),list,add],async()=>{
    const values=[];
    for(const draft of drafts)values.push(await draft.value());
    await rpc('lt_pk_catalog_bulk_v253',{p_box:box,p_items:values});
  },'İtemleri kaydet');
}
function noteField(value=''){
  const field=node('textarea');
  field.name='note';field.rows=3;field.maxLength=500;field.value=value;
  field.className='pk-note-input';
  return field;
}
function saveDropNote(action,payload){
  return rpc('lt_pk_drop_note_v221',{p_box:box,p_action:action,p_data:payload});
}
function itemPicker(entries,chosen=entries[0]?.id){
  const host=node('fieldset',null,'pk-item-picker');
  const list=node('div',null,'pk-item-options');
  host.append(node('legend','İtem seç'),list);
  const inputs=[];
  groupedItems(list,entries,entry=>{
    const label=node('label',null,'pk-item-label');
    const radio=node('input');radio.type='radio';radio.name='drop-item';radio.value=entry.id;radio.checked=entry.id===chosen;
    inputs.push(radio);label.append(radio,catalogIcon(entry),itemColor(node('span',entry.name),rarityInk(entry)));
    return label;
  });
  loadArt(host);
  return {host,value:()=>inputs.find(control=>control.checked)?.value};
}
function addDrop(party){
  if(!activeItems().length){catalogEdit('item',null,{id:party.id,note:''});return;}
  const pick=itemPicker(activeItems());
  const note=noteField();
  show('Düşen itemi ekle',[pick.host,button('Yeni item ve görsel',()=>catalogEdit('item',null,{id:party.id,note:note.value})),labeled('Not (isteğe bağlı)',note),
    node('p','Hak sahipleri · '+party.players.map(nameOf).join(', '),'muted')],
    ()=>saveDropNote('create',{id:party.id,item:pick.value(),note:note.value}),'Düşüşü kaydet');
}
function editNote(drop){
  const note=noteField(drop.note||'');
  show('Düşüş notu · '+drop.item_name,[labeled('Not (en fazla 500 karakter)',note)],
    ()=>saveDropNote('note',{id:drop.id,revision:drop.revision,note:note.value}),'Notu kaydet');
}
function deleteNote(drop){
  confirmAction('Notu sil','Yalnızca düşüş notu silinecek.',
    ()=>saveDropNote('note',{id:drop.id,revision:drop.revision,note:''}));
}
function removeDrop(drop){
  confirmAction('Düşüşü sil','Kaldırılan itemler bölümünden geri getirebilirsin.',()=>dropAction(drop,'remove_drop'));
}
function sell(drop){
  const price=moneyInput('price',drop.gross??drop.ask_price??'');
  const commission=input('commission',String((drop.commission_bps??1500)/100),'text',6);commission.inputMode='decimal';
  const rights=checks(data.catalog.filter(c=>c.kind==='player'),drop.players,drop.players);
  const preview=node('output',null,'pk-sale-preview');
  function estimate(){
    try{
      const calc=saleValues(priceDigits(price.value),commission.value,rights.values());
      preview.textContent='Net '+format(calc.net)+' · Oyuncu başına '+format(calc.share)+(calc.extra?' · '+format(calc.extra)+' oyuncuya 1 ek':'');
    }catch{preview.textContent='Net tutar, fiyat ve hak sahipleri girildiğinde görünür.';}
  }
  for(const el of [price,commission,rights.host])el.addEventListener('input',estimate);
  estimate();
  show('Satış · '+drop.item_name,[labeled('Satış fiyatı',price),labeled('Komisyon (%)',commission),
    node('h3','Bu itemin hak sahipleri'),rights.host,preview],()=>{
    const players=rights.values(),calc=saleValues(priceDigits(price.value),commission.value,players);
    return write('sell',{id:drop.id,gross:priceDigits(price.value),commission_bps:calc.bps,players,revision:drop.revision});
  },'Satışı kaydet');
}
function dropAction(drop,action,payload={}){
  return write(action,{id:drop.id,revision:drop.revision,...payload});
}
function listing(drop){
  const ask=moneyInput('ask-price',drop.ask_price??'');
  show('Pazar · '+drop.item_name,[labeled('Pazar fiyatı',ask)],()=>{
    const digits=priceDigits(ask.value);
    if(!digits||BigInt(digits)<1n)throw Error('Geçerli bir pazar fiyatı gir.');
    return dropAction(drop,'list_drop',{ask_price:digits});
  },drop.ask_price?'Pazarı güncelle':'Pazara koy');
}
function editDrop(drop){
  const pick=itemPicker(data.catalog.filter(x=>x.kind==='item'&&(!x.archived||x.id===drop.item_id)),drop.item_id);
  const rights=checks(data.catalog.filter(x=>x.kind==='player'),drop.players,drop.players);
  show('Düşüşü düzenle',[pick.host,node('h3','Hak sahipleri'),rights.host],()=>{
    const players=rights.values();if(!players.length)throw Error('En az bir hak sahibi seç.');
    return dropAction(drop,'edit_drop',{item:pick.value(),players});
  });
}
function confirmAction(title,message,action){
  show(title,[node('p',message)],action,title);
}
async function itemShares(drop){
  try{
    const activeBox=box,activeAccount=account;
    const result=await rpc('lt_pk_item_shares_v24',{p_box:activeBox,p_drop:drop.id});
    if(activeBox!==box||activeAccount!==account||!dialog.open)return;
    const list=node('div',null,'pk-list');
    for(const share of result.shares){
      const line=node('div',null,'pk-row');line.append(node('strong',share.name),
        node('span',itemShareStates[share.state]+' · '+format(share.amount)));list.append(line);
    }
    show('Pay dökümü · '+drop.item_name,[list],null);
  }catch(error){if(dialog.open)alertForm(error);}
}
function dropOptions(drop){
  const ops=[button('Pay dökümü',()=>itemShares(drop)),button(drop.note?'Notu düzenle':'Not ekle',()=>editNote(drop))];
  if(drop.note)ops.push(button('Notu sil',()=>deleteNote(drop),'ghost'));
  if(drop.transferred_at){
    ops.push(button('Aktarımı geri al',()=>confirmAction('Aktarımı geri al','Bu satıştan oluşan açık alacaklar kaldırılır. Ödenen pay varsa önce ödemeyi geri al.',
      ()=>dropAction(drop,'undo_transfer'))));
  }else if(drop.sold_at){
    ops.push(button('Satışı geri al',()=>confirmAction('Satışı geri al','İtem, varsa ilan fiyatıyla yeniden satış durumuna döner.',
      ()=>dropAction(drop,'undo_sell'))));
  }else{
    ops.push(button('Düşüşü düzenle',()=>editDrop(drop)));
    if(drop.can_undo_listing)ops.push(button('Pazar değişikliğini geri al',()=>confirmAction('Pazar değişikliğini geri al','Bir önceki pazar fiyatı geri gelir.',()=>dropAction(drop,'undo_listing'))));
    if(drop.ask_price)ops.push(button('Pazardan kaldır',()=>confirmAction('Pazardan kaldır','İtem düşüş listesinde kalır.',()=>dropAction(drop,'unlist_drop'))));
    ops.push(button('Düşüşü sil',()=>removeDrop(drop),'danger'));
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
async function showClosingSummary(partyId,scope=box){
  const login=account;
  try{
    const report=await rpc('lt_pk_close_summary_v252',{p_box:scope,p_party:partyId});
    if(account!==login||box!==scope)return;
    const list=node('div',null,'pk-close-summary');
    for(const player of report.players){
      const card=node('article',null,'pk-close-player');
      const head=node('div',null,'pk-close-heading');
      head.append(node('h3',player.name),node('strong','Alması gereken '+format(player.unpaid)));
      const money=node('p','Alacak '+format(player.due)+' · Aktarılacak '+format(player.pending)+
        ' · Beklenen '+format(player.expected)+' · Ödenen '+format(player.paid),'pk-close-money');
      card.append(head,money);
      for(const line of player.items){
        const entry=data.catalog.find(item=>item.id===line.item_id);
        const row=node('div',null,'pk-close-item'),label=node('span',null,'pk-item-label');
        label.append(catalogIcon(entry),itemColor(node('span',line.name),rarityInk(entry)));
        row.append(label,node('span',itemShareStates[line.state]+(line.state==='waiting'?'':' · '+format(line.amount)),'pk-close-amount'));
        card.append(row);
      }
      if(!player.items.length)card.append(node('p','Bu party’de kayıtlı item payı yok.','muted'));
      list.append(card);
    }
    const info=node('p','Alması gereken = açık alacak + aktarılmamış satış payı. Beklenen, pazardaki tahmini paydır.','muted');
    show('Kapanış özeti · '+report.name,[info,list],null);
    loadArt(list);
  }catch(error){if(account===login&&box===scope)status.textContent=error.message;}
}
function obs(party){
  const enabled=node('input');enabled.type='checkbox';enabled.checked=!!party.obs_token;
  const enableLabel=node('label');enableLabel.append(enabled,node('span',' Yayına al'));
  const flags=checks(Object.entries(sections).map(([id,name])=>({id,name})),
    Object.keys(sections).filter(k=>(party.obs||features)[k]));
  const settings=[enableLabel,node('p','OBS paneli yalnızca yayın açıkken ve Senust aktif kadrodayken görünür.','muted'),flags.host];
  if(party.obs_token)settings.push(button('OBS bağlantısını kopyala',async()=>{
    const url=new URL('party-overlay.html',location.href);url.hash='party='+party.obs_token;
    try{await navigator.clipboard.writeText(url.href);status.textContent='Party OBS bağlantısı kopyalandı.';}
    catch{const field=input('obs-url',url.href);field.readOnly=true;fields.append(field);field.select();}
  }));
  show('Party OBS yayını',settings,()=>write('obs',{id:party.id,enabled:enabled.checked,
    sections:Object.fromEntries(Object.keys(sections).map(k=>[k,flags.values().includes(k)]))}));
}
async function manageBoxByUsername(){
  const scope=box,login=account;
  try{
    const result=await rpc('lt_pk_box_managers_v25',{p_box:scope});
    if(box!==scope||account!==login)return;
    const rows=node('div',null,'pk-list');
    const user=input('manager-username','','text',24);user.autocapitalize='none';
    for(const row of result.managers){
      const line=node('div',null,'pk-row');
      line.append(node('span',row.username),button('Yetkiyi kaldır',()=>confirmAction('Kasa yetkisini kaldır',
        row.username+' bu kasayı yönetme yetkisini kaybeder.',
        ()=>rpc('lt_pk_box_managers_v25',{p_box:scope,p_username:row.username,p_enabled:false})),'ghost'));
      rows.append(line);
    }
    if(!result.managers.length)listEmpty(rows,'Bu kasaya özel yönetici eklenmedi.');
    show('Kasa yöneticileri',[labeled('Site kullanıcı adı',user),rows],
      ()=>rpc('lt_pk_box_managers_v25',{p_box:scope,p_username:user.value,p_enabled:true}),'Yönetici ekle');
  }catch(error){status.textContent=error.message;}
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
async function showMyShare(){
  if(!account)return;
  const login=account;
  try{
    const result=await rpc('lt_pk_my_link_state_v253');
    if(login!==account)return;
    $('pk-my-due').textContent=format(result.due)+' alacak';
    const state=result.approved?(result.active?'Aktif party var':'Onaylı · aktif party bekleniyor'):'Kasa yöneticisi kadroda site hesabını seçmeli';
    $('pk-my-name').textContent=(result.nickname?result.nickname+' · '+state:'Oyun adı henüz bağlı değil')+' · Hesap kodu '+result.code;
    $('pk-my-edit').disabled=false;
    $('pk-my-edit').textContent=result.nickname?'Oyun nickini düzenle':'Oyun nickini bağla';
    $('pk-my-edit').onclick=()=>{
      const value=input('game-name',result.nickname||'','text',80);
      const entries=(result.shares||[]).map(row=>node('p',row.box+' · Alacak '+format(row.due)+' · Ödenen '+format(row.paid),'muted'));
      const empty=node('p','Onaylanmış kasa eşleşmesi yok. Alacak 0.','muted');
      show('Oyun nickini bağla',[labeled('Oyundaki karakter adı',value),
        node('p','Kasa yöneticisine site kullanıcı adını veya '+result.code+' hesap kodunu ilet. Yönetici kadroyu kaydederken hesabını seçebilir.','muted'),...(entries.length?entries:[empty])],async()=>{
        await rpc('lt_pk_my_link_state_v253',{p_nickname:value.value});await showMyShare();
      });
    };
  }catch(error){if(login===account){$('pk-my-due').textContent='—';$('pk-my-name').textContent=error.message;}}
}
async function manageLinks(){
  try{
    const result=await rpc('lt_pk_links_v23',{p_box:box});
    const list=node('div',null,'pk-list');
    for(const row of result.links){
      const line=node('div',null,'pk-row');
      line.append(node('span',row.player+' · '+(row.site_name||'Site hesabı')+' '+row.code));
      line.append(button(row.approved?'Bağı kaldır':'Onayla',()=>confirmAction(row.approved?'Bağı kaldır':'Eşleşmeyi onayla',
        row.player+' · '+row.code,()=>rpc('lt_pk_links_v23',{p_box:box,p_data:{player_id:row.player_id,user_id:row.user_id,enabled:!row.approved}}))));
      list.append(line);
    }
    if(!result.links.length)listEmpty(list,'Katalogla eşleşen kayıtlı oyun adı yok.');
    show('Oyun adı eşleşmeleri',[list],null);
  }catch(error){status.textContent=error.message;}
}
async function renderShares(party,host){
  try{
    const {shares:rows}=await rpc('lt_pk_party_shares_v23',{p_box:box,p_party:party.id});
    if(!host.isConnected)return;
    for(const row of rows){
      const line=node('div',null,'pk-row'),label=node('div');
      label.append(node('strong',row.name+(BigInt(row.paid)>0n&&BigInt(row.due)===0n?' ✓':'')),
        node('small','Beklenen '+format(row.expected)+' · Aktarılacak '+format(row.pending)+' · Alacak '+format(row.due)+' · Ödenen '+format(row.paid)));
      line.append(label);
      if(BigInt(row.due)>0n)line.append(button('Ödeme yapıldı',()=>confirmAction('Party ödemesini kaydet',
        row.name+' · '+format(row.due)+' · '+party.name,
        ()=>rpc('lt_pk_pay_party_v23',{p_box:box,p_party:party.id,p_data:{id:row.player_id,amount:row.due}}))));
      host.append(line);
    }
  }catch(error){if(host.isConnected)host.append(node('p',error.message,'muted'));}
}
function memberHidden(){try{return localStorage.getItem('mecay-party-hidden:'+account)==='1';}catch{return false;}}
function setMemberHidden(hidden){
  try{localStorage.setItem('mecay-party-hidden:'+account,hidden?'1':'0');}catch{}
  $('pk-member').hidden=hidden;
}
async function showMemberParty(){
  const login=account;
  if(!login)return;
  const request=++myPartyRead;
  try{
    const {parties}=await rpc('lt_pk_my_parties_v24');
    if(login!==account||request!==myPartyRead)return;
    const signature=JSON.stringify(parties),hasParty=parties.length!==0;
    $('pk-member-open').hidden=!hasParty;
    if(signature===myPartySignature)return;
    myPartySignature=signature;
    const host=$('pk-member-list');host.replaceChildren();
    for(const party of parties){
      const section=node('section',null,'pk-member-party');
      section.append(node('h3',party.name),partyMoneyBar(party.money),node('p',counts(party.cards),'pk-drop-count'),
        galleryFor(party.cards,login+'|'+party.id,ids=>rpc('lt_pk_my_party_images_v24',{p_party:party.id,p_ids:ids})));
      host.append(section);
    }
    $('pk-member').hidden=!hasParty||memberHidden();
  }catch{if(login===account&&request===myPartyRead){myPartySignature='';$('pk-member').hidden=true;$('pk-member-open').hidden=true;$('pk-member-list').replaceChildren();}}
}
function render(){
  const boxControl=$('pk-box');
  boxControl.replaceChildren(...overview.boxes.map(b=>{const o=node('option',b.name);o.value=b.id;return o;}));
  boxControl.value=box;
  $('pk-access').hidden=!account;
  $('pk-delegate').hidden=!overview.admin;
  $('pk-box-managers').hidden=!overview.boxes.find(entry=>entry.id===box)?.can_assign;
  $('pk-personal').hidden=!overview.can_create;
  $('pk-shared').hidden=!overview.can_shared;
  $('pk-new').hidden=!box;
  $('pk-links').hidden=!box;
  $('pk-work').hidden=!box;
  if(!box){status.textContent='Kişisel kasa açabilir veya ortak kasa yetkisi isteyebilirsin.';return;}
  status.textContent='Kasa güncel.';
  const netSales=data.drops.reduce((s,d)=>s+BigInt(d.gross||0)-BigInt(d.fee||0),0n);
  const pending=data.drops.filter(d=>d.sold_at&&!d.transferred_at).reduce((s,d)=>s+BigInt(d.gross)-BigInt(d.fee),0n);
  const dues=data.balances.reduce((s,d)=>s+BigInt(d.amount),0n);
  $('pk-metrics').replaceChildren(...[['Toplam net satış',netSales],['Aktarılacak',pending],['Açık alacak',dues]].map(([title,value])=>{
    const tile=node('div',null,'pk-metric');tile.append(node('span',title),node('strong',format(value)));return tile;
  }));
  const deleted=data.parties.filter(p=>p.deleted_at);
  $('pk-deleted-panel').hidden=!deleted.length;
  for(const [host,rows,empty] of [
    [$('pk-active'),data.parties.filter(p=>!p.ended_at&&!p.deleted_at),'Aktif party yok.'],
    [$('pk-old'),data.parties.filter(p=>p.ended_at&&!p.deleted_at),'Geçmiş party yok.'],
    [$('pk-deleted'),deleted,'Silinen party yok.']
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
    const deleteParty=()=>show('Party’yi sil',[
      node('p',party.name+' listeden kaldırılır. İtemler, alacaklar ve ödeme kayıtları saklanır.'),
      node('p','Silinen party’ler bölümünden geri yükleyebilirsin.','muted')
    ],async()=>{await write('party_delete',{id:party.id});selected='';},'Party’yi sil');
    if(party.deleted_at){
      const actions=node('div',null,'pk-actions');
      actions.append(button('Kapanış özeti',()=>showClosingSummary(party.id)),
        button('Geri yükle',()=>confirmAction('Party’yi geri yükle',
          'Party geçmiş listesine taşınacak.',async()=>{await write('party_restore',{id:party.id});$('pk-old-panel').open=true;}),'gold'));
      panel.append(actions);
    }else if(!party.ended_at){
      const actions=node('div',null,'pk-actions pk-row');
      actions.append(button('İtem ekle',()=>addDrop(party),'gold'),button('Oyuncular',()=>editParty(party)),
        button('OBS ayarları',()=>obs(party)),button('Party’yi bitir',()=>show('Party’yi bitir',[
          node('p','Kapanış özeti açılır. Kalan itemleri geçmiş party’den yönetebilirsin.')
        ],async()=>{await write('party_end',{id:party.id});selected=party.id;$('pk-old-panel').open=true;},'Party’yi bitir',
          ()=>showClosingSummary(party.id)),'ghost'),button('Party’yi sil',deleteParty,'danger'));
      panel.append(actions);
    }else{
      const actions=node('div',null,'pk-actions');
      actions.append(button('Kapanış özeti',()=>showClosingSummary(party.id),'gold'),
        button('Party’yi yeniden aç',()=>confirmAction('Party’yi yeniden aç',
          'Party aktif listeye döner. OBS paylaşımını ayrıca açabilirsin.',()=>write('party_reopen',{id:party.id}))),
        button('Party’yi sil',deleteParty,'danger'));
      panel.append(actions);
    }
    const originalDrops=data.drops.filter(d=>d.party_id===party.id);
    const itemNumbers=new Map(originalDrops.map((drop,index)=>[drop.id,originalDrops.length-index]));
    const drops=originalDrops.slice().sort((a,b)=>stateOrder[dropState(a)]-stateOrder[dropState(b)]);
    const partyNet=drops.reduce((s,d)=>s+BigInt(d.gross||0)-BigInt(d.fee||0),0n);
    const partyPending=drops.filter(d=>d.sold_at&&!d.transferred_at).reduce((s,d)=>s+BigInt(d.gross)-BigInt(d.fee),0n);
    panel.append(node('p','Bu party · Net '+format(partyNet)+' · Aktarılacak '+format(partyPending),'muted'));
    panel.append(node('h3','Düşen itemler'),node('p',counts(drops.map(drop=>({state:dropState(drop)}))),'pk-drop-count'));
    for(const drop of drops){
      const row=node('div',null,'pk-row'),title=node('div',null,'pk-item-label'),actions=node('div',null,'pk-actions');
      const detail=drop.sold_at?'Net '+format(BigInt(drop.gross)-BigInt(drop.fee))+' · ':drop.ask_price?'Pazar '+format(drop.ask_price)+' · ':'';
      const art=data.catalog.find(entry=>entry.id===drop.item_id);
      const label=node('div',null,'pk-item-description');
      label.append(itemColor(node('strong',drop.item_name),rarityInk(art)),node('small','#'+itemNumbers.get(drop.id)+' · '+detail+drop.players.map(nameOf).join(', ')));
      if(drop.note)label.append(node('p',drop.note,'pk-drop-note'));
      title.append(catalogIcon(art),label);
      actions.append(node('span',drop.transferred_at?'Aktarıldı':drop.sold_at?'Satıldı':drop.ask_price?'Satışta':'Bekliyor','pk-status-chip'));
      if(!party.deleted_at&&!drop.transferred_at){
        if(!drop.sold_at)actions.append(button(drop.ask_price?'Pazarı düzenle':'Pazara koy',()=>listing(drop)));
        actions.append(button(drop.sold_at?'Satışı düzenle':'Satıldı',()=>sell(drop)));
        if(drop.sold_at)actions.append(button('Oyunculara aktar',()=>transfer(drop),'gold'));
      }
      if(!party.deleted_at){
        if(!drop.sold_at)actions.append(button('Sil',()=>removeDrop(drop),'ghost'));
        actions.append(button('İşlemler',()=>dropOptions(drop),'ghost'));
      }
      row.append(title,actions);panel.append(row);
    }
    if(!drops.length)panel.append(node('p','Bu party’ye henüz item eklenmedi.','muted'));
    loadArt(panel);
    const shareList=node('div',null,'pk-list');
    panel.append(node('h3','Party payları'),node('p','Beklenen tutar satıştaki ilanlara ve %15 tahmini komisyona göre hesaplanır.','muted'),shareList);
    renderShares(party,shareList);
    const removed=(data.removed||[]).filter(d=>d.party_id===party.id);
    if(removed.length&&!party.deleted_at){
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
  $('pk-auth').hidden=!!id;$('pk-signout').hidden=!id;$('pk-my-open').hidden=!id;
  if(id===account)return;
  account=id;loadVersion++;myPartyRead++;showMy=!!id;artCache.clear();myPartySignature='';
  $('pk-member').hidden=true;$('pk-member-open').hidden=true;$('pk-member-list').replaceChildren();$('pk-mine').hidden=!id;data=EMPTY;overview={boxes:[],members:[]};box='';selected='';
  $('pk-my-due').textContent=id?'…':'0';
  $('pk-my-name').textContent='';
  $('pk-my-edit').disabled=true;
  $('pk-my-edit').onclick=null;
  if(dialog.open&&!writing)dialog.close();
  $('pk-access').hidden=true;$('pk-work').hidden=true;
  status.textContent=id?'Kasa yükleniyor…':'Party Kasası için hesabına giriş yap.';
  if(id){reload(true);showMyShare();showMemberParty();}
}
$('pk-box').onchange=e=>{box=e.target.value;selected='';data=EMPTY;render();reload();};
function openBox(shared){
  const name=input('box-name','', 'text',64);
  show(shared?'Ortak kasa aç':'Kişisel kasa aç',[labeled('Kasa adı',name),node('p',
    shared?'Bu kasayı ortak kasa yöneticileri ve kasaya atadığın üyeler yönetebilir.':'Bu kasaya kullanıcı adıyla yönetici ekleyebilirsin.','muted')],async()=>{
    const result=await write(shared?'shared_create':'personal',{name:name.value},null);box=result.id;selected='';
  },'Kasayı aç');
}
$('pk-personal').onclick=()=>openBox(false);
$('pk-shared').onclick=()=>openBox(true);
$('pk-delegate').onclick=delegate;
$('pk-box-managers').onclick=manageBoxByUsername;
$('pk-bulk-items').onclick=bulkItems;
$('pk-links').onclick=manageLinks;
$('pk-member-open').onclick=()=>setMemberHidden(!$('pk-member').hidden);
$('pk-member-close').onclick=()=>setMemberHidden(true);
$('pk-my-open').onclick=()=>{showMy=!showMy;$('pk-mine').hidden=!showMy;if(showMy)showMyShare();};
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
  const id=account,afterSave=dialogAfterSave;writing=true;$('pk-submit').disabled=true;$('pk-form-error').hidden=true;
  status.textContent='Kaydediliyor…';
  try{await dialogAction();dialog.close();if(account===id){await reload(true);if(showMy)showMyShare();showMemberParty();if(afterSave)await afterSave();}}
  catch(error){if(dialog.open)alertForm(error);}
  finally{writing=false;$('pk-submit').disabled=false;}
};
$('pk-signout').onclick=async()=>{try{await client.auth.signOut({scope:'local'});sessionChanged(null);}catch(error){status.textContent=error.message;}};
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
    setInterval(()=>{if(account&&!loading&&!writing&&!dialog.open&&!document.hidden){reload(true);if(showMy)showMyShare();showMemberParty();}},6000);
  }catch(error){status.textContent=error.message;}
}
init();
})();
