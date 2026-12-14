# 凝聚态文献雷达 · Literature Radar

一个可离线使用的 PWA：按关键词与期刊抓取凝聚态物理最新文献（数据源 Crossref / OpenAlex），支持收藏、隐藏和分享。

## 在线使用

https://newnewhappy.github.io/condensed-matter-literature-radar/

## 安装到手机 / 桌面

- **安卓 Chrome / Edge**：打开上方网址 → 地址栏右侧「安装」图标 → 安装。
- **iPhone Safari**：打开上方网址 → 分享按钮 → 「添加到主屏幕」。
- **桌面 Chrome / Edge**：地址栏右侧安装图标。

安装后断网也能打开界面（Service Worker 缓存），文献请求需要联网。

## 文件

| 文件 | 说明 |
| --- | --- |
| index.html | 单页应用全部逻辑 |
| manifest.json | PWA 清单（名称、图标、启动路径） |
| sw.js | Service Worker 离线缓存 |
| icon-192.png / icon-512.png | 应用图标 |

## 部署

仓库 Settings → Pages → Source: Deploy from a branch → Branch: main / / (root) → Save。