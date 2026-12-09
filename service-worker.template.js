const ROOT=self.registration.scope;
const PREFIX='underwater-studio:'+ROOT+':';
const VERSION='__VERSION__';
const CACHE=PREFIX+VERSION;
const ASSETS=/*ASSETS*/{};
const urls=Object.keys(ASSETS).map(name=>new URL(name,ROOT).href);
async function install(){
  let stage='bundle integrity';
  try{
    const entries=[];
    for(const [name,asset] of Object.entries(ASSETS)){
      const bytes=Uint8Array.from(atob(asset.body),c=>c.charCodeAt(0));
      const digest=await crypto.subtle.digest('SHA-256',bytes);
      const actual=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
      if(actual!==asset.digest)throw Error('integrity');
      entries.push([new URL(name,ROOT).href,new Response(bytes,{headers:{'Content-Type':asset.type}})]);
    }
    stage='device cache storage';
    const cache=await caches.open(CACHE);
    for(const [url,response] of entries)await cache.put(url,response);
    if(!(await verified()))throw Error('missing');
  }catch(error){
    if(error.name==='QuotaExceededError')stage='device storage full';
    await caches.delete(CACHE).catch(()=>{});
    const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const client of clients)if(client.url.startsWith(ROOT))client.postMessage({kind:'STUDIO_INSTALL_ERROR',stage});
    throw Error(stage);
  }
}
self.addEventListener('install',e=>e.waitUntil(install()));
async function verified(){const c=await caches.open(CACHE);return (await Promise.all(urls.map(url=>c.match(url)))).every(r=>r?.ok);}
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('message',e=>{
  if(e.data==='VERIFY')e.waitUntil(verified().then(ready=>e.ports[0]?.postMessage({ready,version:VERSION})).catch(()=>e.ports[0]?.postMessage({ready:false})));
  if(e.data==='APPLY_UPDATE'&&e.source?.url.startsWith(ROOT))e.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const otherOpen=windows.some(w=>w.id!==e.source.id&&w.url.startsWith(ROOT));
    if(!otherOpen)await self.skipWaiting();
    e.ports[0]?.postMessage({otherOpen});
  })());
});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
  if(u.search==='?release='+VERSION)u.search='';
  const index=new URL('index.html',ROOT).href;
  const target=e.request.mode==='navigate'&&(u.pathname===new URL(ROOT).pathname||u.pathname===new URL(index).pathname)?index:u.href;
  if(!urls.includes(target))return;
  e.respondWith(caches.open(CACHE).then(async c=>(await c.match(target))||fetch(e.request)));
});
