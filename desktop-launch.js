/* Stand-alone desktop entry point. Does not use the main app or admin session. */
(() => {
  'use strict';
  const openUrl='mecaytimer://show';
  const windows=/Windows NT/i.test(navigator.userAgent)&&!/Mobile|Android|iPhone|iPad/i.test(navigator.userAgent);
  const screenWide=window.matchMedia('(min-width: 761px)');
  const desktop=!/Mobile|Android|iPhone|iPad/i.test(navigator.userAgent);
  const isDemo=new URLSearchParams(location.search).has('demo');
  const el=(tag,cls,txt)=>{const node=document.createElement(tag);node.className=cls;if(txt)node.textContent=txt;return node;};
  const target=document.querySelector('.hero > div:first-child');
  if(target&&desktop){
    const holder=el('div','mecay-desktop-entry');
    const primary=el('a','btn outline mecay-desktop-open','Oyun üstünde göster');
    primary.href=windows&&!isDemo?openUrl:'desktop.html'+(isDemo?'?demo=1':'');
    primary.title='Mecay Timer Desktop';
    const setup=el('a','mecay-desktop-help','Kurulum / Ayarlar');
    setup.href='desktop.html'+(isDemo?'?demo=1':'');
    if(windows&&!isDemo){
      const download=el('a','btn ghost mecay-desktop-download','Windows için indir');
      download.href='desktop/Mecay_Timer_Desktop_v1.5.zip';download.setAttribute('download','');
      holder.append(primary,download,setup);
    }else holder.append(primary,setup);target.append(holder);
  }
  const launch=document.getElementById('desktop-native-launch');
  if(launch&&(!windows||isDemo)){launch.hidden=true;}
  const preview=document.querySelector(".desktop-preview iframe");
  if(preview)preview.src="game-overlay.html?mini=1"+(isDemo?"&demo=1":"");
  if(isDemo){
    const previewLink=document.getElementById("desktop-preview-link");
    if(previewLink)previewLink.href="game-overlay.html?mini=1&demo=1";
  }
  const mini=document.getElementById('desktop-mini');
  const note=document.getElementById('desktop-mini-note');
  if(!mini)return;
  const supported='documentPictureInPicture' in window&&screenWide.matches;
  if(!supported){
    mini.hidden=true;
    if(note)note.textContent='Mini pencere için masaüstü Chrome/Edge ve desteklenen bir sürüm gerekir.';
    return;
  }
  mini.hidden=false;
  mini.addEventListener('click',async()=>{
    try{
      const pip=await window.documentPictureInPicture.requestWindow({width:400,height:300});
      const doc=pip.document;
      doc.documentElement.lang='tr';doc.title='Mecay Timer';
      doc.body.style.cssText='margin:0;background:#111114;overflow:hidden;height:100vh';
      const frame=doc.createElement('iframe');
      frame.src=new URL('game-overlay.html?mini=1'+(isDemo?'&demo=1':''),location.href).href;
      frame.title='Mecay Timer oyun üstü sayaçlar';
      frame.style.cssText='border:0;width:100%;height:100%;display:block';
      doc.body.append(frame);
      if(note)note.textContent='Mini pencere açık. Bu sekmeyi kapatmayın.';
      pip.addEventListener('pagehide',()=>{if(note)note.textContent='Mini pencere kapatıldı.';},{once:true});
    }catch(e){if(note)note.textContent='Mini pencere açılamadı. Windows uygulamasını veya normal önizlemeyi kullanın.';}
  });
})();
