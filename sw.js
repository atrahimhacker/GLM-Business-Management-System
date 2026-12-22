const CACHE='glm-app-v12';
const FILES=['./','./index.html','./glm-config.js','./glm-cloud.js','./manifest.webmanifest','./glm-icon-192.png','./glm-icon-512.png'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(c=>Promise.all(FILES.map(f=>c.add(f).catch(()=>{})))))});
self.addEventListener('activate',e=>{self.clients.claim();e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))))});
/* Mtandao kwanza (masasisho yanafika mara moja); bila mtandao, akiba. Library ya Supabase (CDN) pia inakumbukwa. */
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);
  const same=u.origin===location.origin, cdn=u.hostname==='cdn.jsdelivr.net';
  if(!same&&!cdn)return;
  e.respondWith(fetch(e.request).then(r=>{if(r&&r.ok){const c=r.clone();caches.open(CACHE).then(k=>k.put(e.request,c))}return r}).catch(()=>caches.match(e.request).then(r=>r||(same?caches.match('./index.html'):Response.error()))));
});
