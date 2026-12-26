const C='spieleabend-2.8.0';
const FILES=['./','index.html','doko.html','dog.html','skyjo.html','flip7.html','everdell.html','dominion.html','backup.js','doppelkopf-regeln.pdf','manifest.webmanifest','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))));self.clients.claim()});
// Netz zuerst, am HTTP-Cache vorbei: so kommt jede neue Version beim nächsten Öffnen mit Internet an.
// Ohne Internet liefert der Cache die zuletzt geladene Fassung.
self.addEventListener('fetch',e=>{
  const req=e.request;if(req.method!=='GET')return;
  const same=new URL(req.url).origin===location.origin;
  const net=same?fetch(req.url,{cache:'no-store',credentials:'same-origin'}):fetch(req);
  e.respondWith(net.then(r=>{if(r.ok||r.type==='opaque'){const cp=r.clone();caches.open(C).then(c=>c.put(req,cp))}return r})
    .catch(()=>caches.match(req,{ignoreSearch:true}).then(r=>r||(req.mode==='navigate'?caches.match('index.html'):undefined))));
});
