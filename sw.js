const CACHE='is-assistant-v3';
const ASSETS=['.','index.html','app.js','engine.js','data.js','manifest.json',
'vendor/tesseract.min.js','vendor/worker.min.js','vendor/tesseract-core-lstm.wasm.js',
'vendor/tesseract-core-simd-lstm.wasm.js','vendor/eng.traineddata.gz.b64'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url);
  if(url.pathname.endsWith('/vendor/eng.traineddata.gz')){
    e.respondWith((async()=>{
      const cache=await caches.open(CACHE);
      let r=await cache.match('vendor/eng.traineddata.gz.b64');
      if(!r) r=await fetch('vendor/eng.traineddata.gz.b64');
      const b64=await r.text();
      const bin=atob(b64.trim());
      const bytes=new Uint8Array(bin.length);
      for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
      return new Response(bytes.buffer,{headers:{'Content-Type':'application/gzip'}});
    })());
    return;
  }
  e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request)));
});
