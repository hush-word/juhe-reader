"""数据抓取层：把所有信源统一成同一种结构"""
import asyncio
import hashlib
import re
import time
from datetime import datetime, timezone

import json
import feedparser
import httpx
from bs4 import BeautifulSoup

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
      "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36")

TIMEOUT = httpx.Timeout(20.0, connect=10.0)


def item(source, title, url, ts=None, desc="", image=None, hot=None, tag="", src_key="", content=""):
    """统一条目结构"""
    if ts is None:
        ts = int(time.time())
    return {
        "id": hashlib.md5(f"{source}|{title}".encode()).hexdigest()[:16],
        "source": source,
        "source_key": src_key or source,
        "title": (title or "").strip(),
        "url": url or "",
        "ts": int(ts),
        "desc": (desc or "").strip()[:300],
        "image": image or "",
        "hot": hot or "",
        "tag": tag,
        "content": content or "",
    }


# ─────────────────────────────────────────────
# 1. AI HOT
# ─────────────────────────────────────────────
async def fetch_aihot(client):
    out = []
    try:
        r = await client.get(
            "https://aihot.news/api/v1/agent/latest?limit=10",
            headers={"User-Agent": "aihot-skill/2.0.0 (+https://aihot.news/)"},
        )
        r.raise_for_status()
        text = r.text
        # 解析 markdown：N. [标题](url)\n   来源 · 发布于 时间 · 分类\n   摘要：xxx
        blocks = re.split(r"\n(?=\d+\.\s*\[)", text)
        for b in blocks:
            m = re.match(r"\d+\.\s*\[([^\]]+)\]\(([^)]+)\)", b.strip())
            if not m:
                continue
            title, url = m.group(1), m.group(2)
            desc = ""
            dm = re.search(r"摘要[：:]\s*([\s\S]+?)(?:\n\s*推荐理由|\n\s*$|$)", b)
            if dm:
                desc = re.sub(r"\s+", " ", dm.group(1)).strip()
            meta = re.search(r"\n\s{2,}(.+?)·\s*发布于\s*(.+?)·\s*(.+?)\n", b)
            src = meta.group(1).strip() if meta else "AIHOT"
            out.append(item("AI HOT", title, url, desc=desc,
                            tag="AI", src_key="aihot"))
    except Exception as e:
        print("[aihot]", e)
    return out


# ─────────────────────────────────────────────
# 2. X 趋势（getdaytrends）
# ─────────────────────────────────────────────
async def fetch_xtrends(client):
    out = []
    try:
        r = await client.get("https://getdaytrends.com/united-states/",
                             headers={"User-Agent": UA})
        r.raise_for_status()
        html = r.text
        rows = re.findall(
            r'class="pos">(\d+)</th>\s*<td class="main">'
            r'<a class="string" href="([^"]+)">([^<]+)</a>'
            r'(?:<div class="desc"><span class="small text-muted">([^<]*)</span>)?',
            html,
        )
        for rank, url, name, vol in rows[:30]:
            name = name.strip()
            out.append(item(
                "X 趋势", f"#{name}", "https://getdaytrends.com" + url,
                desc=vol or "", hot=f"#{rank} {vol}".strip(),
                tag="X", src_key="x"),
            )
    except Exception as e:
        print("[xtrends]", e)
    return out


# ─────────────────────────────────────────────
# 3. 热榜（newsnow API）
# ─────────────────────────────────────────────
NEWSNOW = "https://newsnow.busiyi.world/api/s?id="
PLATFORMS = [
    ("weibo", "微博热搜", "#ff453a"),
    ("zhihu", "知乎热榜", "#0a84ff"),
    ("bilibili-hot-search", "B站热搜", "#ff9f0a"),
    ("douyin", "抖音热点", "#ff375f"),
    ("toutiao", "今日头条", "#ff453a"),
    ("github-trending-today", "GitHub 趋势", "#8e8e93"),
]


async def fetch_hot(client, pid, label):
    out = []
    try:
        r = await client.get(NEWSNOW + pid, headers={"User-Agent": UA})
        r.raise_for_status()
        data = r.json()
        for i, it in enumerate(data.get("items", [])[:30], 1):
            out.append(item(
                label, it.get("title", ""), it.get("url", ""),
                ts=int(data.get("updatedTime", time.time() * 1000)) // 1000,
                hot=f"#{i}", tag="热榜", src_key=pid,
            ))
    except Exception as e:
        print(f"[hot:{pid}]", e)
    return out


# ─────────────────────────────────────────────
# 4. RSS
# ─────────────────────────────────────────────
RSS_FEEDS = [
    ("https://www.ruanyifeng.com/blog/atom.xml", "阮一峰", "博客"),
]


async def fetch_rss(client, url, label, tag):
    out = []
    try:
        r = await client.get(url, headers={"User-Agent": UA})
        r.raise_for_status()
        feed = feedparser.parse(r.content)
        for e in feed.entries[:20]:
            ts = time.time()
            if getattr(e, "published_parsed", None):
                ts = time.mktime(e.published_parsed)
            desc = re.sub(r"<[^>]+>", "", getattr(e, "summary", ""))[:200]
            c = e.get("content")
            full = c[0].get("value", "") if isinstance(c, list) and c else (getattr(e, "summary", "") or "")
            out.append(item(label, e.title, e.link, ts=ts, desc=desc,
                            tag=tag, src_key=label, content=full[:300000]))
    except Exception as e:
        print(f"[rss:{label}]", e)
    return out



# ─────────────────────────────────────────────
# 5. 微信公众号（wechat2rss / bestblogs）
# ─────────────────────────────────────────────
WECHAT_FEEDS = [
    ("数字生命卡兹克", "https://wechat2rss.bestblogs.dev/feed/ff621c3e98d6ae6fceb3397e57441ffc6ea3c17f.xml"),
    ("量子位", "https://wechat2rss.xlab.app/feed/7131b577c61365cb47e81000738c10d872685908.xml"),
    ("看理想", "https://wechat2rss.bestblogs.dev/feed/8e89bd4921808bd78b1a6a1310c1f333588aea32.xml"),
    ("单读", "https://wechat2rss.bestblogs.dev/feed/62c32960749b3c7ec9e2619525df1f2f009aaa86.xml"),
    ("理想国imaginist", "https://wechat2rss.bestblogs.dev/feed/cecf220bb3ee02e582839f1f70df4160a8485ecf.xml"),
    ("甲子光年", "https://wechat2rss.bestblogs.dev/feed/1c4008936645d5c17239d99bba91522cf2bdfa26.xml"),
    ("快刀青衣", "https://wechat2rss.bestblogs.dev/feed/b528adeff7b27026e7a69163ad77f262d99b33a4.xml"),
]

async def fetch_wechat(client, name, url):
    """微信公众号：带封面图（content 第一张 img）"""
    out = []
    try:
        r = await client.get(url, headers={"User-Agent": UA}, timeout=25)
        r.raise_for_status()
        feed = feedparser.parse(r.content)
        for e in feed.entries[:10]:
            ts = time.time()
            if getattr(e, "published_parsed", None):
                ts = time.mktime(e.published_parsed)
            raw = getattr(e, "summary", "") or ""
            desc = re.sub(r"<[^>]+>", "", raw).strip()[:200]
            img = ""
            c = e.get("content")
            full = c[0].get("value", "") if isinstance(c, list) and c else ""
            m = re.search(r'<img[^>]+src="([^"]+)"', full)
            if m:
                img = m.group(1).replace("&amp;", "&")
            out.append(item(name, e.title, e.link, ts=ts, desc=desc,
                            image=img, tag="公众号", src_key="wx-" + name,
                            content=full[:300000]))
    except Exception as ex:
        print(f"[wechat:{name}]", ex)
    return out


# ─────────────────────────────────────────────
# 6. 澎湃新闻（官方 API）
# ─────────────────────────────────────────────
async def fetch_thepaper(client):
    out = []
    try:
        r = await client.post(
            "https://api.thepaper.cn/contentapi/nodeCont/getByChannelId",
            headers={"User-Agent": UA, "Content-Type": "application/json"},
            json={"channelId": "25951", "pageNum": 1, "pageSize": 15},
            timeout=25,
        )
        r.raise_for_status()
        for x in (r.json().get("data", {}).get("list") or []):
            cid = x.get("contId")
            if not cid:
                continue
            ts = int(x.get("pubTimeLong") or time.time() * 1000) // 1000
            out.append(item(
                "澎湃新闻", x.get("name", ""),
                f"https://www.thepaper.cn/newsDetail_forward_{cid}",
                ts=ts, desc="", image=x.get("pic") or "",
                tag="媒体", src_key="thepaper",
            ))
    except Exception as e:
        print("[thepaper]", e)
    return out


# ─────────────────────────────────────────────
# 7. 华尔街见闻（官方 API）
# ─────────────────────────────────────────────
async def fetch_wscn(client):
    out = []
    try:
        r = await client.get(
            "https://api-one-wscn.awtmt.com/apiv1/content/information-flow"
            "?channel=global&accept=article&limit=15",
            headers={"User-Agent": UA}, timeout=25)
        r.raise_for_status()
        for it in (r.json().get("data", {}).get("items") or []):
            res = it.get("resource") or it
            title = res.get("title") or ""
            uri = res.get("uri") or ""
            if not title or not uri:
                continue
            img = res.get("image") or {}
            img_uri = img.get("uri") if isinstance(img, dict) else ""
            out.append(item(
                "华尔街见闻", title, uri,
                ts=int(res.get("display_time") or time.time()),
                desc=res.get("content_short") or "",
                image=img_uri or "", tag="财经", src_key="wscn"))
    except Exception as e:
        print("[wscn]", e)
    return out


# ─────────────────────────────────────────────
# 8. 廖雪峰博客（search-index.js 静态索引）
# ─────────────────────────────────────────────
async def fetch_liaoxuefeng(client):
    out = []
    try:
        r = await client.get(
            "https://liaoxuefeng.com/static/search-index.js",
            headers={"User-Agent": UA}, timeout=30)
        r.raise_for_status()
        text = r.text
        mu = re.search(r'=\s*(\[\s*"[^\]]*?"\s*\])\s*;\s*const titles', text)
        mt = re.search(r'const titles\s*=\s*(\[\s*"[^\]]*?"\s*\])', text)
        if not mu or not mt:
            return out
        urls = json.loads(mu.group(1))
        titles = json.loads(mt.group(1))
        from datetime import datetime
        for i, u in enumerate(urls):
            if "/blogs/all/" not in u:
                continue
            m = re.search(r'/(\d{4}-\d{2}-\d{2})-', u)
            if not m:
                continue
            try:
                ts = int(datetime.strptime(m.group(1), "%Y-%m-%d").timestamp())
            except Exception:
                ts = int(time.time())
            title = titles[i] if i < len(titles) else ""
            if not title:
                continue
            out.append(item("廖雪峰", title,
                            "https://liaoxuefeng.com" + u,
                            ts=ts, desc="", tag="博客",
                            src_key="liaoxuefeng"))
    except Exception as e:
        print("[liaoxuefeng]", e)
    return out


# ─────────────────────────────────────────────
# 9. AI HOT 日报（每日 08:00 发布）
# ─────────────────────────────────────────────
async def fetch_aihot_daily(client):
    out = []
    try:
        r = await client.get(
            "https://aihot.news/api/v1/agent/daily",
            headers={"User-Agent": "aihot-skill/2.0.0 (+https://aihot.news/)"},
            timeout=25)
        r.raise_for_status()
        text = r.text
        lines = text.splitlines()
        tag = ""
        ts_now = int(time.time())
        for i, ln in enumerate(lines):
            mt = re.match(r'^【(.+?)】', ln.strip())
            if mt:
                tag = mt.group(1)
                continue
            m = re.match(r'^\d+\.\s*\[([^\]]+)\]\(([^)]+)\)(?:\s*·\s*(.+))?', ln.strip())
            if not m:
                m = re.match(r'^-\s*(?:\d{2}-\d{2}\s+\d{2}:\d{2}\s*·\s*)?\[([^\]]+)\]\(([^)]+)\)(?:\s*·\s*(.+))?', ln.strip())
            if not m:
                continue
            title, url, srcmeta = m.group(1), m.group(2), (m.group(3) or "").strip()
            desc = ""
            if i + 1 < len(lines):
                nxt = lines[i + 1]
                if nxt.startswith("   ") and not nxt.strip().startswith("-"):
                    desc = nxt.strip()
            out.append(item(
                "AI HOT 日报", title, url,
                ts=ts_now - i,  # 保持顺序
                desc=desc, tag=tag or "日报",
                src_key="aihot-daily"))
    except Exception as e:
        print("[aihot-daily]", e)
    return out


# ─────────────────────────────────────────────
# 10. 网易号（导筒 / 凹凸镜DOC / 新世相）
# ─────────────────────────────────────────────
NETEASE_MEDIA = [
    ("导筒", "T1523236186353"),
    ("凹凸镜DOC", "T1491616598986"),
    ("新世相", "T1473224203054"),
]

async def fetch_netease(client, name, media_id):
    out = []
    try:
        r = await client.get(
            f"https://www.163.com/dy/media/{media_id}.html",
            headers={"User-Agent": UA}, timeout=25)
        r.raise_for_status()
        soup = BeautifulSoup(r.text, "html.parser")
        from datetime import datetime
        for li in soup.select("li.js-item"):
            a = li.select_one("a.title")
            sp = li.select_one(".time")
            if not a or not sp:
                continue
            title = a.get_text(strip=True)
            url = (a.get("href") or "").split("?")[0]
            if not title or not url:
                continue
            try:
                ts = int(datetime.strptime(sp.get_text(strip=True), "%Y-%m-%d %H:%M").timestamp())
            except Exception:
                ts = int(time.time())
            img = ""
            im = li.select_one("a.img img")
            if im:
                img = im.get("src") or im.get("_src") or im.get("data-src") or ""
                if img.startswith("//"):
                    img = "https:" + img
            out.append(item(name, title, url, ts=ts, desc="", image=img,
                            tag="媒体", src_key="ne-" + name))
    except Exception as e:
        print(f"[netease:{name}]", e)
    return out


# ─────────────────────────────────────────────
# 汇总抓取
# ─────────────────────────────────────────────
async def fetch_all():
    async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True) as c:
        jobs = [fetch_aihot(c), fetch_xtrends(c)]
        jobs += [fetch_hot(c, pid, label) for pid, label, _ in PLATFORMS]
        jobs += [fetch_rss(c, u, l, t) for u, l, t in RSS_FEEDS]
        jobs += [fetch_wechat(c, n, u) for n, u in WECHAT_FEEDS]
        jobs += [fetch_thepaper(c)]
        jobs += [fetch_wscn(c)]
        jobs += [fetch_liaoxuefeng(c)]
        jobs += [fetch_aihot_daily(c)]
        jobs += [fetch_netease(c, n, mid) for n, mid in NETEASE_MEDIA]
        jobs += [fetch_renjian(c)]
        results = await asyncio.gather(*jobs, return_exceptions=True)

    out = []
    for r in results:
        if isinstance(r, list):
            out.extend(r)
        else:
            print("[job error]", r)
    seen, uniq = set(), []
    for it in out:
        if it["id"] in seen:
            continue
        seen.add(it["id"])
        uniq.append(it)
    uniq.sort(key=lambda x: x["ts"], reverse=True)
    return uniq

# ─────────────────────────────────────────────
# 11. 人间 theLivings（网易人间频道）
# ─────────────────────────────────────────────
async def fetch_renjian(client):
    out = []
    try:
        r = await client.get("https://renjian.163.com/", headers={"User-Agent": UA}, timeout=25)
        r.raise_for_status()
        soup = BeautifulSoup(r.text, "html.parser")
        seen = set()
        now = int(time.time())
        idx = 0
        for a in soup.find_all("a", href=re.compile(r"163\.com/renjian/article/")):
            title = a.get_text(strip=True)
            href = (a.get("href") or "").split("?")[0]
            if not title or len(title) < 6 or href in seen:
                continue
            seen.add(href)
            idx += 1
            out.append(item("人间theLivings", title, href,
                            ts=now - idx, desc="", tag="公众号",
                            src_key="renjian"))
    except Exception as e:
        print("[renjian]", e)
    return out


# ─────────────────────────────────────────────
# 文章正文抓取（站内阅读）
# ─────────────────────────────────────────────
def _absolutize(el, base_url):
    """把相对 URL（/api/img-proxy?..., //cdn...）补全成绝对地址；懒加载 img 的 src 用 data-src 兜底"""
    from urllib.parse import urljoin
    for tag in el.find_all(True):
        for attr in ("src", "href", "poster"):
            v = tag.get(attr)
            if not v:
                continue
            if v.startswith(("http://", "https://", "data:", "javascript:", "mailto:")):
                continue
            tag[attr] = urljoin(base_url or "", v)
        if tag.name == "img":
            src = tag.get("src") or ""
            if (not src) or src.startswith("data:"):
                for alt in ("data-src", "data-original", "_src"):
                    if tag.get(alt):
                        tag["src"] = urljoin(base_url or "", tag[alt])
                        break
    return el


def _extract_html(html_text, base_url=""):
    soup = BeautifulSoup(html_text, "html.parser")
    for tag in soup(["script", "style", "noscript", "iframe", "form", "nav", "footer", "header"]):
        tag.decompose()
    for sel in ("div.post_body", "#js_content", 'div[class^="cententWrap"]',
                "#gsi-blog-content", "div.news_txt", "div.rich_media_content", "article"):
        try:
            el = soup.select_one(sel)
        except Exception:
            el = None
        if el and len(el.get_text(strip=True)) > 200:
            if base_url:
                _absolutize(el, base_url)
            return str(el)
    best, blen = None, 0
    for el in soup.find_all(["div", "article", "section", "main"]):
        n = len(el.get_text(strip=True))
        if n > blen:
            best, blen = el, n
    if best is not None and blen > 200:
        if base_url:
            _absolutize(best, base_url)
        return str(best)
    return ""


async def fetch_article_content(url):
    """按 URL 抓正文（站内阅读），返回 HTML 片段"""
    if not url:
        return ""
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=True) as client:
            if "wallstreetcn.com" in url:
                m = re.search(r"/articles/(\d+)", url)
                if m:
                    r = await client.get(
                        f"https://api-one-wscn.awtmt.com/apiv1/content/articles/{m.group(1)}?extract=0",
                        headers={"User-Agent": UA}, timeout=25)
                    data = (r.json() or {}).get("data") or {}
                    content = data.get("content") or ""
                    if content:
                        return content[:300000]
            r = await client.get(url, headers={"User-Agent": UA}, timeout=25)
            r.raise_for_status()
            return _extract_html(r.text, url)[:300000]
    except Exception as e:
        print("[article]", e)
        return ""
