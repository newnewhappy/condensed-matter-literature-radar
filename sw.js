const CACHE_NAME = "litRadar-v1";
const assets = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", event=>{
  event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(assets)));
})
self.addEventListener("activate", event=>{
  event.waitUntil(caches.keys().then(names=>Promise.all(names.filter(n=>n!==CACHE_NAME).map(k=>caches.delete(k)))));
})
self.addEventListener("fetch", event=>{
  const url = new URL(event.request.url);
  if(url.hostname === "api.crossref.org" || url.hostname === "api.openalex.org"){
    event.respondWith(fetch(event.request));
  }else{
    event.respondWith(caches.match(event.request).then(r=>r||fetch(event.request)));
  }
})
