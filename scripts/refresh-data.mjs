#!/usr/bin/env node
/**
 * 生成 data/latest.json —— 由 GitHub Actions 每天跑一次。
 *
 * 为什么要有这个文件：原来每个人打开页面都要各自去 Crossref 抓一遍，
 * 手机网络差的时候要等十几秒，还会撞 429。改成「服务器每天抓一次、页面直接读」：
 *   · 打开就是最新的，不用等
 *   · 大家的条目一致，不再各抓各的
 *   · 只有想看实时结果时才需要点刷新
 *
 * 只用 Node 20+ 自带的 fetch，没有依赖。
 */
import fs from "node:fs/promises";
import path from "node:path";

const WINDOW_DAYS = 7;      // 只发布最近 7 天，控制文件体积
const MAX_ITEMS = 600;      // 上限
const MAX_ABS = 600;        // 摘要截断，控制体积
const OUT = path.join(process.cwd(), "data", "latest.json");
const UA = "literature-radar/1.0 (https://github.com/newnewhappy/condensed-matter-literature-radar)";

/* 与页面 CATALOG 保持一致的期刊 ISSN */
const JOURNALS = [
  { name: "PRL", issns: ["0031-9007", "1079-7114"] },
  { name: "PRB", issns: ["2469-9950", "2469-9969"] },
  { name: "PRX", issns: ["2160-3308"] },
  { name: "PRMaterials", issns: ["2475-9953"] },
  { name: "PRApplied", issns: ["2331-7019"] },
  { name: "PRResearch", issns: ["2643-1564"] },
  { name: "PRA", issns: ["2469-9926", "2469-9934"] },
  { name: "APL", issns: ["0003-6951", "1077-3118"] },
  { name: "JAP", issns: ["0021-8979", "1089-7550"] },
  { name: "JMMM", issns: ["0304-8853"] },
  { name: "Nat. Phys.", issns: ["1745-2473", "1745-2481"] },
  { name: "Nat. Mater.", issns: ["1476-1122", "1476-4660"] },
  { name: "Nat. Nanotech.", issns: ["1748-3387", "1748-3395"] },
  { name: "Nat. Electron.", issns: ["2520-1131"] },
  { name: "Nat. Commun.", issns: ["2041-1723"] },
  { name: "npj Spintronics", issns: ["2948-2119"] },
  { name: "Nano Lett.", issns: ["1530-6984", "1530-6992"] }
];
const ARXIV = { name: "arXiv", issns: ["2331-8422"] };

const dayStart = days => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
};

async function jget(url, label){
  for(let attempt = 0; attempt < 3; attempt++){
    try{
      const r = await fetch(url, { headers: { "User-Agent": UA, "Accept": "application/json" } });
      if(r.status === 429 || r.status >= 500){
        await new Promise(s => setTimeout(s, 2500 * (attempt + 1)));
        continue;
      }
      if(!r.ok) throw new Error(label + " HTTP " + r.status);
      return await r.json();
    }catch(e){
      if(attempt === 2) throw e;
      await new Promise(s => setTimeout(s, 2000));
    }
  }
  throw new Error(label + " 重试后仍失败");
}

const tidy = s => String(s || "")
  .replace(/<[^>]*>/g, " ")
  .replace(/&nbsp;/g, " ")
  .replace(/&amp;/g, "&")
  /* arXiv 标题里常带 LaTeX：{\em Ab Initio}、K$_3$Fe$_2$Se$_4$ */
  .replace(/\{\\[a-zA-Z]+\s+/g, " ")
  .replace(/\\[a-zA-Z]+\s*/g, " ")
  .replace(/[$^{}]/g, "")
  .replace(/_(\d)/g, "$1")
  .replace(/\s+/g, " ")
  .trim();

const fmtAuthors = list => {
  const names = list.filter(Boolean);
  if(names.length <= 3) return names.join(", ");
  return names.slice(0, 3).join(", ") + " 等 " + names.length + " 人";
};

function invertToText(inv){
  if(!inv) return "";
  const words = [];
  Object.keys(inv).forEach(w => { (inv[w] || []).forEach(p => { words[p] = w; }); });
  return words.filter(Boolean).join(" ").trim();
}

function crossrefItem(it){
  const doi = String(it.DOI || "").toLowerCase();
  const pick = [it["published-online"], it.published, it.issued, it.created]
    .map(d => d && d["date-parts"] && d["date-parts"][0])
    .find(p => p && p.length && p[0]);
  let parts = pick || [];
  const today = new Date().toISOString().slice(0, 7);
  /* Elsevier 一类出版社把「期号日期」提前登记成 2027-01，
     未来日期会把排序带偏，这种情况退回 Crossref 的入库时间 created */
  const asMonth = parts.length ? String(parts[0]) + "-" + String(parts[1] || 1).padStart(2, "0") : "";
  if(asMonth && asMonth > today && it.created && it.created["date-parts"] && it.created["date-parts"][0]){
    parts = it.created["date-parts"][0];
  }
  const date = parts.filter(x => x != null).map((v, i) => i === 0 ? String(v) : String(v).padStart(2, "0")).join("-");
  return {
    key: doi,
    doi,
    src: "crossref",
    title: tidy((it.title || [])[0]) || "(无标题)",
    authors: fmtAuthors((it.author || []).map(a => a.family || a.name || "")),
    journal: tidy((it["container-title"] || [])[0] || ""),
    issn: String((it.ISSN && it.ISSN[0]) || "").toLowerCase(),
    date
  };
}

function openAlexItem(w){
  const doi = String(w.doi || "").replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").toLowerCase();
  const src = (w.primary_location && w.primary_location.source) || {};
  const oaId = w.id ? String(w.id).split("/").pop() : "";
  const abs = invertToText(w.abstract_inverted_index);
  return {
    key: doi || oaId,
    doi,
    oaId,
    src: "openalex",
    title: tidy(w.title) || "(无标题)",
    authors: fmtAuthors((w.authorships || []).map(a => a.author && a.author.display_name)),
    journal: tidy(src.display_name || "arXiv"),
    issn: String((src.issn && src.issn[0]) || (src.display_name === "arXiv" ? "2331-8422" : "")).toLowerCase(),
    date: w.publication_date || "",
    ...(abs ? { abstract: abs.slice(0, MAX_ABS) } : {})
  };
}

/* arXiv 官方 API（export.arxiv.org）返回 Atom；Node 没有 CORS 限制可直接抓。
   之前走 OpenAlex + primary_topic.subfield.id:3104 会漏文章（还只取 120 条）。 */
function decodeXml(s){
  return String(s || "")
    .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => { try{ return String.fromCodePoint(parseInt(h, 16)); }catch(e){ return m; } })
    .replace(/&#(\d+);/g, (m, d) => { try{ return String.fromCodePoint(+d); }catch(e){ return m; } })
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
function tagText(block, tag){
  const t = tag.replace(":", "\\:");
  const m = new RegExp("<" + t + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + t + ">").exec(block);
  return m ? decodeXml(m[1]).replace(/\s+/g, " ").trim() : "";
}
function parseArxivFeed(xml){
  const totalM = /<opensearch:totalResults[^>]*>(\d+)</.exec(xml);
  const items = [];
  String(xml).split(/<entry(?:\s[^>]*)?>/).slice(1).forEach(block=>{
    const idM = /\/abs\/([^\/?#]+)/.exec(tagText(block, "id"));
    if(!idM) return;
    const authors = [];
    const re = /<author>\s*<name>([\s\S]*?)<\/name>\s*<\/author>/g;
    let mm;
    while((mm = re.exec(block))) authors.push(decodeXml(mm[1]).replace(/\s+/g, " ").trim());
    const id = idM[1].replace(/v\d+$/i, "");
    const doi = tagText(block, "arxiv:doi").toLowerCase() || ("10.48550/arxiv." + id);
    const abs = tidy(tagText(block, "summary"));
    items.push({
      key: doi,
      doi: doi,
      src: "arxiv",
      title: tidy(tagText(block, "title")) || "(无标题)",
      authors: fmtAuthors(authors),
      journal: "arXiv",
      issn: "2331-8422",
      date: tagText(block, "published").slice(0, 10),
      ...(abs ? { abstract: abs.slice(0, MAX_ABS) } : {})
    });
  });
  return { total: totalM ? parseInt(totalM[1], 10) : items.length, items };
}
async function fetchArxivApi(from){
  const compact = String(from || "").replace(/-/g, "");
  const now = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const q = "cat:cond-mat.* AND submittedDate:[" + compact + "0000 TO " + now + "2359]";
  const all = [];
  let start = 0, total = Infinity;
  for(let page = 0; page < 3; page++){
    const url = "https://export.arxiv.org/api/query?search_query=" + encodeURIComponent(q) +
      "&start=" + start + "&max_results=200&sortBy=submittedDate&sortOrder=descending";
    let r = null;
    for(let attempt = 0; attempt < 4; attempt++){
      try{ r = await fetch(url, { headers: { "User-Agent": UA, "Accept": "application/atom+xml" } }); }
      catch(e){ r = null; }
      if(r && r.ok) break;
      if(r && r.status !== 429 && r.status < 500) throw new Error("arXiv API HTTP " + r.status);
      r = null;
      await new Promise(s => setTimeout(s, 3000 * (attempt + 1)));
    }
    if(!r) throw new Error("arXiv API 重试后仍失败");
    const parsed = parseArxivFeed(await r.text());
    all.push(...parsed.items);
    total = parsed.total;
    start += parsed.items.length;
    if(!parsed.items.length || start >= total) break;
    await new Promise(s => setTimeout(s, 3000));
  }
  return all;
}

async function main(){
  const from = dayStart(WINDOW_DAYS);
  const issns = JOURNALS.flatMap(j => j.issns);
  const filter = "from-pub-date:" + from + (issns.length ? "," + issns.map(i => "issn:" + i).join(",") : "");
  const crUrl = "https://api.crossref.org/works?filter=" + encodeURIComponent(filter) +
    "&rows=1000&sort=published&order=desc" +
    "&select=DOI,title,author,container-title,published,published-online,issued,created,abstract,ISSN";

  console.log("Crossref …", from, issns.length, "ISSNs");
  const cr = await jget(crUrl, "Crossref");
  const items = ((cr.message && cr.message.items) || []).map(crossrefItem).filter(x => x && x.key);
  console.log("  ", items.length, "条，total", cr.message && cr.message["total-results"]);

  /* 摘要：OpenAlex 按 ISSN 批量补，比 Crossref 覆盖高得多 */
  try{
    const absMap = {};
    for(const page of [1, 2]){
      const url = "https://api.openalex.org/works?filter=" +
        encodeURIComponent("primary_location.source.issn:" + issns.join("|") + ",from_publication_date:" + from) +
        "&per-page=200&page=" + page + "&select=doi,abstract_inverted_index";
      const d = await jget(url, "OpenAlex 摘要");
      ((d && d.results) || []).forEach(w=>{
        const doi = String(w.doi || "").replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").toLowerCase();
        const txt = invertToText(w.abstract_inverted_index);
        if(doi && txt) absMap[doi] = txt.slice(0, MAX_ABS);
      });
      if(!d || !d.results || d.results.length < 200) break;
    }
    let n = 0;
    items.forEach(it=>{ if(!it.abstract && absMap[it.doi]){ it.abstract = absMap[it.doi]; n++; } });
    console.log("   摘要补到", n, "条");
  }catch(e){
    console.warn("  OpenAlex 摘要失败，跳过：", e.message);
  }

  /* arXiv：走官方 API（cond-mat.*，按提交日期），不再用 OpenAlex 的 topic 过滤（会漏） */
  try{
    const arx = await fetchArxivApi(from);
    items.push(...arx);
    console.log("   arXiv", arx.length, "条");
  }catch(e){
    console.warn("  arXiv 失败，跳过：", e.message);
  }

  /* 去重：DOI 优先，其次归一化标题 + 第一作者姓 */
  const normTitle = t => String(t || "").toLowerCase().replace(/[^0-9a-z\u4e00-\u9fff]+/g, " ").trim().slice(0, 90);
  const firstSurname = it => {
    const words = String(it.authors || "").split(/[,;、]/)[0].trim().toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? words[words.length - 1].replace(/\.$/, "") : "";
  };
  const byKey = new Map(), byTitle = new Map(), out = [];
  for(const it of items){
    const tk = normTitle(it.title);
    const cand = byKey.get(it.doi || it.key) || (tk.length >= 24 ? byTitle.get(tk + "|" + firstSurname(it)) : null);
    if(cand){
      if(!cand.abstract && it.abstract) cand.abstract = it.abstract;
      if(!cand.doi && it.doi) cand.doi = it.doi;
      continue;
    }
    out.push(it);
    byKey.set(it.doi || it.key, it);
    if(tk.length >= 24) byTitle.set(tk + "|" + firstSurname(it), it);
  }

  out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  /* 名额分配：arXiv 单独留 100 个位置，否则会被期刊条目挤掉 */
  const arxivOnly = out.filter(it => it.src === "openalex" || it.src === "arxiv");
  const rest = out.filter(it => it.src !== "openalex" && it.src !== "arxiv");
  const keepArxiv = arxivOnly.slice(0, 200);
  const final = [...keepArxiv, ...rest.slice(0, Math.max(0, MAX_ITEMS - keepArxiv.length))]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, MAX_ITEMS);
  const payload = {
    generatedAt: new Date().toISOString(),
    windowDays: WINDOW_DAYS,
    from,
    total: final.length,
    withAbstract: final.filter(it => it.abstract).length,
    items: final
  };
  await fs.mkdir(path.dirname(OUT), { recursive: true });
  const json = JSON.stringify(payload);
  await fs.writeFile(OUT, json + "\n", "utf8");
  console.log("写入", OUT, (json.length / 1024).toFixed(0) + "KB", final.length, "条，其中有摘要", payload.withAbstract, "条");
}

main().catch(e=>{ console.error(e); process.exit(1); });
