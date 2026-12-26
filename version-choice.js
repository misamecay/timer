(() => {
  const url=new URL(location.href);
  const key='mecay-timer-selected-release';
  const value=url.searchParams.get('version');
  const archived=value==='1.9.0';
  let previous=archived;
  try{
    if(value==='current')localStorage.removeItem(key);
    else if(archived)localStorage.setItem(key,'1.9.0');
    previous=localStorage.getItem(key)==='1.9.0';
  }catch{}
  if(previous&&value!=='current'){
    const target=new URL('versions/v1.9.0/',url);
    url.searchParams.delete('version');
    target.search=url.search;target.hash=url.hash;
    location.replace(target.href);
  }else if(value==='current'){
    url.searchParams.delete('version');
    history.replaceState(history.state,'',url.href);
  }
})();
