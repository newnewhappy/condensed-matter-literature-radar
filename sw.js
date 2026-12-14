const CACHE_NAME = "litRadar-v18";
const assets = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png", "./icon-180.png"];

self.addEventListener("install", event=>{
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(assets)));
});

self.addEventListener("activate", event=>{
  event.waitUntil(
    caches.keys()
      .then(names=>Promise.all(names.filter(n=>n!==CACHE_NAME).map(k=>caches.delete(k))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener("fetch", event=>{
  const req = event.request;
  if(req.method !== "GET") return;
  const url = new URL(req.url);

  // 数据接口与原文链接：直连网络，不缓存（return 表示交给浏览器默认处理）
  if(url.hostname === "api.crossref.org" || url.hostname === "api.openalex.org" || url.hostname === "doi.org"){
    return;
  }

  // 每日数据文件：永远走网络，避免读到旧的一份
  if(url.pathname.indexOf("/data/") >= 0) return;

  const isDoc = req.mode === "navigate" || /\.(html|js|json)$/i.test(url.pathname) || url.pathname.endsWith("/");

  // 页面本体：网络优先，失败回退缓存 —— 这样更新完刷新即可生效
  if(isDoc){
    event.respondWith(
      fetch(req).then(res=>{
        const copy = res.clone();
        caches.open(CACHE_NAME).then(c=>c.put(req, copy)).catch(()=>{});
        return res;
      }).catch(()=>caches.match(req).then(r=>r || caches.match("./index.html")))
    );
    return;
  }

  // 图标等静态资源：缓存优先
  event.respondWith(caches.match(req).then(r=>r || fetch(req)));
});



