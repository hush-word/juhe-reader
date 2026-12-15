"""聚合阅读 · 后端服务"""
import asyncio
import json
import hashlib
import re as _re
import sqlite3
import time
import httpx
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Query, Response
from fastapi.responses import FileResponse, JSONResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles

from . import sources
from . import translate

DATA = Path("/opt/reader/data/reader.db")
STATIC = Path("/opt/reader/static")
REFRESH_SECONDS = 600  # 10 分钟

def _deepseek_cfg():
    """从 octop.db 读 DeepSeek 的 api_key / base_url"""
    try:
        c = sqlite3.connect("/root/.octop/octop.db", timeout=5)
        r = c.execute("SELECT api_key, base_url FROM providers WHERE enabled=1 AND name LIKE '%DeepSeek%' LIMIT 1").fetchone()
        c.close()
        if r and r[0]:
            return r[0], (r[1] or "https://api.deepseek.com/v1")
    except Exception as e:
        print("[deepseek cfg]", e)
    return "", ""


async def run_translate():
    key, base = _deepseek_cfg()
    if not key:
        return 0
    try:
        n = await translate.translate_pending(str(DATA), base, key)
        if n:
            print(f"[translate] +{n}")
        return n
    except Exception as e:
        print("[translate err]", e)
        return 0


_state = {"last_refresh": 0, "count": 0, "running": False}


def db():
    conn = sqlite3.connect(DATA, timeout=10)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    DATA.parent.mkdir(parents=True, exist_ok=True)
    with db() as c:
        c.execute("""CREATE TABLE IF NOT EXISTS items(
            id TEXT PRIMARY KEY, source TEXT, source_key TEXT,
            title TEXT, url TEXT, ts INTEGER, desc TEXT,
            image TEXT, hot TEXT, tag TEXT)""")
        c.execute("CREATE INDEX IF NOT EXISTS idx_ts ON items(ts DESC)")
        c.execute("CREATE INDEX IF NOT EXISTS idx_src ON items(source_key)")
        try:
            c.execute("ALTER TABLE items ADD COLUMN title_zh TEXT DEFAULT ''")
        except Exception:
            pass
        try:
            c.execute("ALTER TABLE items ADD COLUMN content TEXT DEFAULT ''")
        except Exception:
            pass
        c.execute("""CREATE TABLE IF NOT EXISTS meta(
            k TEXT PRIMARY KEY, v TEXT)""")


def save(items):
    if not items:
        return 0
    norm = []
    for x in items:
        d = dict(x)
        d.setdefault("content", "")
        norm.append(d)
    with db() as c:
        c.executemany(
            """INSERT INTO items
               (id,source,source_key,title,url,ts,desc,image,hot,tag,content)
               VALUES(:id,:source,:source_key,:title,:url,:ts,:desc,:image,:hot,:tag,:content)
               ON CONFLICT(id) DO UPDATE SET
                 source=excluded.source, source_key=excluded.source_key,
                 title=excluded.title, url=excluded.url, ts=excluded.ts,
                 desc=excluded.desc, image=excluded.image, hot=excluded.hot, tag=excluded.tag,
                 content=CASE WHEN excluded.content<>'' THEN excluded.content ELSE items.content END""",
            norm)
        n = len(items)
        c.execute("INSERT OR REPLACE INTO meta(k,v) VALUES('last_refresh',?)",
                  (str(int(time.time())),))
    return n


async def refresh_loop():
    while True:
        if not _state["running"]:
            _state["running"] = True
            try:
                items = await sources.fetch_all()
                n = save(items)
                _state["count"] = n
                _state["last_refresh"] = int(time.time())
                print(f"[refresh] +{n} items")
                asyncio.create_task(run_translate())
            except Exception as e:
                print("[refresh error]", e)
            finally:
                _state["running"] = False
        await asyncio.sleep(REFRESH_SECONDS)


@asynccontextmanager
async def lifespan(app):
    init_db()
    task = asyncio.create_task(refresh_loop())
    yield
    task.cancel()


app = FastAPI(lifespan=lifespan)


@app.get("/api/feed")
def feed(source: str = "", limit: int = Query(60, le=300)):
    with db() as c:
        if source:
            rows = c.execute(
                "SELECT * FROM items WHERE source_key=? ORDER BY ts DESC LIMIT ?",
                (source, limit)).fetchall()
        else:
            rows = c.execute(
                "SELECT * FROM items ORDER BY ts DESC LIMIT ?", (limit,)).fetchall()
    return {"items": [dict(r) for r in rows]}


@app.get("/api/sources")
def list_sources():
    with db() as c:
        rows = c.execute(
            """SELECT source, source_key, COUNT(*) n, MAX(ts) latest
               FROM items GROUP BY source_key ORDER BY latest DESC""").fetchall()
    total = sum(r["n"] for r in rows)
    return {"sources": [dict(r) for r in rows], "total": total,
            "last_refresh": _state["last_refresh"]}



@app.post("/api/ingest")
async def ingest(payload: dict):
    """本地抓的条目推送过来（纽约时报 / 端传媒 等大陆网络不可达的源）"""
    items = payload.get("items") or []
    if not isinstance(items, list) or not items:
        return {"ok": False, "error": "empty"}
    clean = []
    for x in items:
        if not isinstance(x, dict):
            continue
        if not x.get("title") or not x.get("url"):
            continue
        x.setdefault("source", "外部")
        x.setdefault("source_key", "ext")
        x.setdefault("ts", int(time.time()))
        x.setdefault("desc", "")
        x.setdefault("image", "")
        x.setdefault("hot", "")
        x.setdefault("tag", "")
        x.setdefault("content", "")
        if not x.get("id"):
            import hashlib as _hl
            x["id"] = _hl.md5((x["source"] + "|" + x["title"]).encode()).hexdigest()[:16]
        clean.append(x)
    n = save(clean)
    _state["last_refresh"] = int(time.time())
    try:
        asyncio.create_task(run_translate())
    except Exception:
        pass
    return {"ok": True, "ingested": n}

@app.post("/api/refresh")
async def manual_refresh():
    items = await sources.fetch_all()
    n = save(items)
    _state["count"] = n
    _state["last_refresh"] = int(time.time())
    asyncio.create_task(run_translate())
    return {"ok": True, "added": n}


@app.get("/api/article")
async def article(id: str):
    with db() as c:
        row = c.execute("SELECT * FROM items WHERE id=?", (id,)).fetchone()
    if not row:
        return {"error": "not found"}
    d = dict(row)
    if not (d.get("content") or "").strip():
        content = await sources.fetch_article_content(d.get("url") or "")
        if content:
            with db() as c:
                c.execute("UPDATE items SET content=? WHERE id=?", (content, id))
            d["content"] = content
    return d



@app.get("/api/img")
async def img_proxy(u: str):
    """图片代理：服务器抓回图片再给浏览器（绕开防盗链 / ORIGIN 校验）"""
    if not u.startswith(("http://", "https://")):
        return JSONResponse({"error": "bad url"}, status_code=400)
    try:
        async with httpx.AsyncClient(timeout=20, follow_redirects=True) as cl:
            r = await cl.get(u, headers={"User-Agent": sources.UA})
            ct = r.headers.get("content-type", "")
            if not ct.startswith("image/"):
                r = await cl.get(u, headers={"User-Agent": sources.UA, "Referer": "https://aihot.news/"})
                ct = r.headers.get("content-type", "")
            if not ct.startswith("image/"):
                return JSONResponse({"error": "not image: " + ct}, status_code=502)
            return Response(content=r.content, media_type=ct,
                            headers={"Cache-Control": "public, max-age=86400"})
    except Exception as e:
        return JSONResponse({"error": str(e)[:100]}, status_code=502)

@app.get("/healthz")
def health():
    return {"ok": True, "items": _state["count"]}


@app.get("/")
def index():
    html = (STATIC / "index.html").read_text(encoding="utf-8")
    for fn in ("style.css", "app.js"):
        f = STATIC / fn
        if f.exists():
            h = hashlib.md5(f.read_bytes()).hexdigest()[:10]
            html = _re.sub(r'\./static/' + _re.escape(fn) + r'(\?v=[^"\']*)?',
                           f'./static/{fn}?v={h}', html)
    return HTMLResponse(html, headers={"Cache-Control": "no-store"})


app.mount("/static", StaticFiles(directory=str(STATIC)), name="static")
