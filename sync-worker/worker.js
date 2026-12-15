/**
 * 文献雷达 · 跨设备同步服务（Cloudflare Worker + KV）
 *
 * 这个 Worker 只做一件事：按「同步码」存取一段密文，供同一人的多台设备同步。
 * 页面端已经用同步码派生 AES-GCM 密钥把同步包加密，服务端拿到的 blob 是密文，
 * 看不了你收藏了什么（同步码本身就是解密钥匙，丢了码等于丢了这份数据）。
 *
 * 接口（全部带 CORS，页面是 GitHub Pages 的跨域请求）：
 *   GET    /v1/s/<code>            -> 200 { v, blob, updatedAt }   还没有数据时 404 { error:"empty" }
 *   PUT    /v1/s/<code>            <- { baseV, blob }
 *                                    baseV 与服务器当前版本一致 -> 200 { v, updatedAt }
 *                                    baseV 不一致 -> 409 { v, blob, updatedAt }（客户端合并后重试）
 *   DELETE /v1/s/<code>            -> 清空这个同步码下的数据
 *   OPTIONS 任意路径               -> CORS 预检
 *
 * 部署（当前线上用的方式）：Cloudflare Pages 项目 `litradar-sync-cn`，
 *       把本文件作为 `_worker.js` 直接上传（manifest 为 `{}`），
 *       在项目 Settings 里绑定 KV 命名空间，变量名 SYNC。
 *       地址为 https://litradar-sync-cn.pages.dev ，页面已内置为默认服务地址。
 *       也可以部署成普通 Worker（workers.dev），但国内网络常被屏蔽。
 */

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,PUT,DELETE,OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400"
};

function json(obj, status){
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ "content-type": "application/json; charset=utf-8" }, CORS)
  });
}

/* 同步码：8~64 位的字母数字（客户端用大写 base32 分组，如 K7M2-QP4X-...） */
const CODE_RE = /^[A-Za-z0-9_-]{8,64}$/;
/* 密文上限：正常同步包 30~80KB，留足余量又不至于被人塞爆 KV */
const MAX_BLOB = 400 * 1024;

export default {
  async fetch(req, env){
    if(req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    const url = new URL(req.url);
    const m = /^\/v1\/s\/([^\/]+)$/.exec(url.pathname);
    if(!m) return json({ error: "not_found" }, 404);

    const code = decodeURIComponent(m[1]);
    if(!CODE_RE.test(code)) return json({ error: "bad_code" }, 400);
    if(!env || !env.SYNC) return json({ error: "kv_not_bound" }, 500);

    const key = "s:" + code;

    if(req.method === "GET"){
      const raw = await env.SYNC.get(key);
      if(!raw) return json({ error: "empty" }, 404);
      return new Response(raw, {
        status: 200,
        headers: Object.assign({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, CORS)
      });
    }

    if(req.method === "PUT"){
      let body = null;
      try { body = await req.json(); } catch(e){ return json({ error: "bad_json" }, 400); }
      if(!body || typeof body.blob !== "string" || !body.blob) return json({ error: "no_blob" }, 400);
      if(body.blob.length > MAX_BLOB) return json({ error: "too_large" }, 413);
      const baseV = body.baseV === undefined ? 0 : Number(body.baseV);
      if(!Number.isFinite(baseV) || baseV < 0) return json({ error: "bad_baseV" }, 400);

      const curRaw = await env.SYNC.get(key);
      let cur = null;
      if(curRaw){ try { cur = JSON.parse(curRaw); } catch(e){ cur = null; } }
      const curV = cur && Number.isFinite(cur.v) ? cur.v : 0;
      if(baseV !== curV){
        /* 有人先写了：把最新的还给客户端，让它合并后重试 */
        return json({ v: curV, blob: cur ? cur.blob : null, updatedAt: cur ? cur.updatedAt : 0 }, 409);
      }
      const rec = { v: curV + 1, blob: body.blob, updatedAt: Date.now() };
      await env.SYNC.put(key, JSON.stringify(rec));
      return json({ v: rec.v, updatedAt: rec.updatedAt }, 200);
    }

    if(req.method === "DELETE"){
      await env.SYNC.delete(key);
      return json({ ok: true }, 200);
    }

    return json({ error: "method_not_allowed" }, 405);
  }
};
