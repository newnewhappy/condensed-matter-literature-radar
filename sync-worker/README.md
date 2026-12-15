# 文献雷达 · 跨设备同步服务

给「同一个人的手机 + 电脑」同步收藏、已读、删除用的最小后端。  
只有一个 Cloudflare Worker + 一个 KV 命名空间，免费额度远远够用（10 万读/天、1000 写/天）。

## 它存什么

页面会把同步包（收藏/删除/已读/已知）先用**同步码派生出来的密钥做 AES-GCM 加密**，
再上传；Worker 只按同步码存取这段密文，看不到内容。同步码丢了 = 这份数据解不开。

## 部署（网页控制台，不用装任何东西）

1. 打开 <https://dash.cloudflare.com> 登录（没有账号就注册一个，免费）。
2. 左侧 **Workers & Pages** → **Create** → **Create Worker**，名字随意（例如 `litradar-sync`）→ **Deploy**。
3. 进入这个 Worker → 右上 **Edit code**，把 `worker.js` 的全部内容粘进去 → **Deploy**。
4. 回到 Worker 的 **Settings** → **Bindings** → **Add** → **KV namespace**：
   - Variable name 填 `SYNC`
   - KV namespace 选 **Create new**，名字随意（例如 `litradar-sync-kv`）
   - 保存并 Deploy。
5. 记下 Worker 的地址，类似 `https://litradar-sync.你的子域.workers.dev`。
6. 打开文献雷达页面 → 设置区「跨设备同步」→ 把地址填进「同步服务地址」→ 填/生成同步码 → 好了。
   同一个人的另一台设备填**同样的服务地址和同步码**即可。

> 如果以后把 Worker 删了重建，地址会变，页面里改一下服务地址就行；数据在新的 KV 里是空的。

## 部署（命令行 wrangler，可选）

```bash
npm i -g wrangler
wrangler login
wrangler kv namespace create SYNC      # 把返回的 id 写进 wrangler.toml
wrangler deploy
```

`wrangler.toml` 示例：

```toml
name = "litradar-sync"
main = "worker.js"
compatibility_date = "2026-12-01"

[[kv_namespaces]]
binding = "SYNC"
id = "把上面命令返回的 id 填这里"
```

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/v1/s/<code>` | 取当前数据：`200 {v, blob, updatedAt}`；没有则 `404` |
| PUT | `/v1/s/<code>` | 提交 `{baseV, blob}`；`baseV` 不等于服务器版本时返回 `409 {v, blob, updatedAt}`，客户端合并后重试 |
| DELETE | `/v1/s/<code>` | 清空这个同步码的数据 |

`code` 为 8~64 位 `[A-Za-z0-9_-]`（页面生成的是 20 位大写字母数字，带 `-` 分组，发请求前会去掉 `-`）。
`blob` 是页面加密后的字符串，上限 400KB。

## 安全边界

- 同步码等于房间号和密钥，别发到群里；泄露了就在页面换一个码（旧码的数据就留在云端，不会被新码读到）。
- 服务端不做账号体系，任何知道同步码的人都能读写该码下的密文（但解不开）。
- KV 写入按「版本」乐观锁，避免两台设备同时改互相覆盖；KV 有边缘缓存，极端并发下仍可能丢一次更新，日常使用没问题。
- 加密依赖浏览器的 WebCrypto（`crypto.subtle`），只在 HTTPS 或 localhost 下可用。
