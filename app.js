/* 聚合阅读 · 前端 */

const S = {
  items: [],
  sources: [],
  route: 'jingxuan',
  article: null,
  prev: 'jingxuan',
  filter: '',
  q: '',
  lastRefresh: 0,
};

const HOT_KEYS = ['weibo', 'zhihu', 'bilibili-hot-search', 'douyin', 'toutiao', 'github-trending-today'];
const SRC_LABEL = {
  'aihot': 'AI HOT', 'x': 'X 趋势',
  'weibo': '微博热搜', 'zhihu': '知乎热榜',
  'bilibili-hot-search': 'B站排行', 'douyin': '抖音热点',
  'toutiao': '今日头条', 'github-trending-today': 'GitHub 趋势',
};

/* ── 工具 ── */
const $ = (s) => document.querySelector(s);
const esc = (s) => (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* 双语标题：有 title_zh 时中文主、英文副 */
function tt(x) {
  const zh = (x.title_zh || '').trim();
  const en = (x.title || '').trim();
  if (zh && zh !== en) return esc(zh) + '<span class="bi-en">' + esc(en) + '</span>';
  return esc(en);
}

function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const y = new Date(now); y.setDate(y.getDate() - 1);
  const isYest = d.toDateString() === y.toDateString();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (sameDay) return `${hh}:${mm}`;
  if (isYest) return `昨天 ${hh}:${mm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function groupBy(arr, fn) {
  return arr.reduce((m, x) => { (m[fn(x)] = m[fn(x)] || []).push(x); return m; }, {});
}

/* ── 数据 ── */
async function load() {
  try {
    const [f, s] = await Promise.all([
      fetch('./api/feed?limit=300').then(r => r.json()),
      fetch('./api/sources').then(r => r.json()),
    ]);
    S.items = f.items || [];
    S.sources = s.sources || [];
    S.lastRefresh = s.last_refresh || 0;
    renderSidebar();
    render();
    renderMeta();
  } catch (e) {
    $('#content').innerHTML = `<div class="empty">加载失败：${esc(e.message)}</div>`;
  }
}

function renderMeta() {
  const d = new Date();
  const wd = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
  const ds = `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${wd}`;
  $('#dateTop').textContent = ds;
  const total = S.sources.reduce((n, x) => n + x.n, 0);
  $('#issueTop').textContent = `今日第 ${total} 期`;
  $('#footLeft').textContent = `${S.sources.length} 个信源 · ${total} 条 · ${fmtTime(S.lastRefresh) || '—'} 更新`;
}

/* ── 侧栏 ── */
function renderSidebar() {
  const byKey = {};
  S.sources.forEach(s => byKey[s.source_key] = s);
  const cnt = (k) => byKey[k] ? byKey[k].n : '';

  const groups = [
    ['今日', [
      ['jingxuan', '精选', ''],
      ['quanbu', '全部', S.items.length],
      ['ribao', '日报', ''],
    ]],
    ['热点', [
      ['rebang', '今日热榜', ''],
      ['x', 'X 趋势', cnt('x')],
      ['weibo', '微博热搜', cnt('weibo')],
      ['zhihu', '知乎热榜', cnt('zhihu')],
      ['bilibili-hot-search', 'B站排行', cnt('bilibili-hot-search')],
      ['github-trending-today', 'GitHub 趋势', cnt('github-trending-today')],
    ]],
    ['订阅', [
      ['follow', '公众号 / Follow', ''],
      ['aihot', 'AI HOT', cnt('aihot')],
      ['media', '媒体', ''],
    ]],
    ['我的', [
      ['fav', '收藏', ''],
    ]],
  ];

  let h = '';
  for (const [label, items] of groups) {
    h += `<div class="nav-group"><div class="nav-label">${label}</div>`;
    for (const [route, name, count] of items) {
      const on = S.route === route ? ' on' : '';
      h += `<a class="nav-item${on}" data-route="${route}">
              <span>${name}</span>${count !== '' ? `<span class="nav-count">${count}</span>` : ''}
            </a>`;
    }
    h += `</div>`;
  }
  h += `<div class="side-foot">${fmtTime(S.lastRefresh) || '—'} 同步 · 每 10 分钟</div>`;
  $('#sidebar').innerHTML = h;
  $('#sidebar').querySelectorAll('.nav-item').forEach(el => {
    el.onclick = () => go(el.dataset.route);
  });
  document.querySelectorAll('.mobile-tabbar .tab').forEach(el => {
    el.classList.toggle('on', el.dataset.route === S.route);
  });
}

/* ── 路由 ── */
function go(route) {
  S.route = route;
  renderSidebar();
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function filtered() {
  let arr = S.items;
  if (S.q) {
    const q = S.q.toLowerCase();
    arr = arr.filter(x =>
      (x.title || '').toLowerCase().includes(q) || (x.title_zh || '').toLowerCase().includes(q) ||
      (x.source || '').toLowerCase().includes(q));
  }
  return arr;
}

/* ── 渲染 ── */
function render() {
  const el = $('#content');
  if (S.route === 'article') { renderArticle(el); return; }
  const arr = filtered();
  switch (S.route) {
    case 'jingxuan': renderJingxuan(el, arr); break;
    case 'quanbu': renderList(el, arr, '全部信息流'); break;
    case 'ribao': renderDaily(el, arr); break;
    case 'rebang': renderRank(el, arr); break;
    case 'follow': renderFollow(el, arr); break;
    case 'aihot': renderList(el, arr.filter(x => x.source_key === 'aihot'), 'AI HOT'); break;
    case 'x': renderRank1(el, arr.filter(x => x.source_key === 'x'), 'X 趋势'); break;
    case 'weibo': renderRank1(el, arr.filter(x => x.source_key === 'weibo'), '微博热搜'); break;
    case 'zhihu': renderRank1(el, arr.filter(x => x.source_key === 'zhihu'), '知乎热榜'); break;
    case 'bilibili-hot-search': renderRank1(el, arr.filter(x => x.source_key === 'bilibili-hot-search'), 'B站排行'); break;
    case 'github-trending-today': renderRank1(el, arr.filter(x => x.source_key === 'github-trending-today'), 'GitHub 趋势'); break;
    case 'media': renderList(el, arr.filter(x => ['阮一峰', '华尔街见闻', '澎湃', '纽约时报', '端传媒', '廖雪峰'].some(k => (x.source || '').includes(k))), '媒体 / 博客'); break;
    case 'fav': renderFav(el); break;
    default: renderJingxuan(el, arr); break;
  }
  el.querySelectorAll('[data-article]').forEach(node => {
    node.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openArticle(node.dataset.article);
    });
  });
}

/* ── 站内文章详情 ── */
async function openArticle(id) {
  if (S.route !== 'article') S.prev = S.route;
  S.route = 'article';
  S.article = null;
  renderSidebar();
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
  try {
    S.article = await fetch('./api/article?id=' + encodeURIComponent(id)).then(r => r.json());
  } catch (e) {
    S.article = { error: e.message };
  }
  if (S.route === 'article') render();
}

function renderArticle(el) {
  if (!S.article) { el.innerHTML = `<div class="loading">读取正文…</div>`; return; }
  const a = S.article;
  if (a.error) { el.innerHTML = `<div class="empty">读取失败：${esc(a.error)}</div>`; return; }
  let h = `<div class="article-page">`;
  h += `<div class="article-bar"><button class="btn-back" data-back="1">← 返回</button><span class="kicker">${esc(a.source)} · ${fmtTime(a.ts)}</span></div>`;
  h += `<h1 class="article-title cjk">${tt(a)}</h1>`;
  if (a.desc) h += `<p class="article-lead cjk">${esc(a.desc)}</p>`;
  if (a.image) h += `<div class="article-hero"><img src="${esc(a.image)}" alt="" referrerpolicy="no-referrer"></div>`;
  if (a.content) {
    h += `<div class="article-body">${a.content}</div>`;
  } else {
    h += `<div class="article-nobody"><p>正文暂未抓到。</p><p><a href="${esc(a.url)}" target="_blank" rel="noopener">打开原文 →</a></p></div>`;
  }
  h += `<div class="article-foot"><a href="${esc(a.url)}" target="_blank" rel="noopener">原文链接 ↗</a></div>`;
  h += `</div>`;
  el.innerHTML = h;
  // 文章内图片走本站代理（绕开图片防盗链）
  el.querySelectorAll('.article-body img').forEach(img => {
    const s = img.getAttribute('src') || '';
    if (/^https?:\/\//.test(s) && !s.includes('/api/img?')) {
      img.setAttribute('src', './api/img?u=' + encodeURIComponent(s));
    }
  });
  const bk = el.querySelector('[data-back]');
  if (bk) bk.onclick = () => go(S.prev || 'jingxuan');
}

/* 精选：主副栏 */
function renderJingxuan(el, arr) {
  if (!arr.length) return el.innerHTML = `<div class="empty">暂无内容</div>`;
  let pool = arr.filter(x => !HOT_KEYS.includes(x.source_key) && x.source_key !== 'x');
  if (!pool.length) pool = arr;

  const lead = pool.find(x => x.image) || pool[0];
  const rest = pool.filter(x => x.id !== lead.id);
  const photoCards = rest.filter(x => x.image).slice(0, 4);
  const used = new Set([lead.id, ...photoCards.map(x => x.id)]);
  const textList = rest.filter(x => !used.has(x.id)).slice(0, 8);

  let h = `<div class="page-head"><span class="kicker">今日精选 · ${pool.length} 条</span></div>`;

  /* ── 头条（大图）── */
  h += `<article class="hero" data-article="${esc(lead.id)}">`;
  h += `<div class="hero-meta"><span class="kicker">${esc(lead.source)} · ${fmtTime(lead.ts)}</span></div>`;
  h += `<h1 class="hero-title cjk">${tt(lead)}</h1>`;
  if (lead.desc) h += `<p class="hero-desc cjk">${esc(lead.desc)}</p>`;
  if (lead.image) h += `<figure class="hero-figure"><img src="${esc(lead.image)}" alt="" referrerpolicy="no-referrer"></figure>`;
  h += `</article>`;

  /* ── 图文卡片 2×2 ── */
  if (photoCards.length) {
    h += `<div class="photo-grid">`;
    photoCards.forEach(x => {
      h += `<article class="photo-card" data-article="${esc(x.id)}">
        <figure class="photo-card-fig"><img src="${esc(x.image)}" alt="" loading="lazy" referrerpolicy="no-referrer"></figure>
        <span class="kicker">${esc(x.source)} · ${fmtTime(x.ts)}</span>
        <h3 class="photo-card-title cjk">${tt(x)}</h3>
        ${x.desc ? `<p class="photo-card-desc cjk">${esc(x.desc)}</p>` : ''}
      </article>`;
    });
    h += `</div>`;
  }

  /* ── 更多列表 ── */
  if (textList.length) {
    h += `<div class="more-list"><div class="more-head"><span class="kicker">更多</span></div>`;
    textList.forEach(x => {
      h += `<div class="more-row" data-article="${esc(x.id)}">
        <span class="more-src">${esc(x.source)}</span>
        <span class="more-title cjk">${tt(x)}</span>
        <span class="more-time">${fmtTime(x.ts)}</span>
      </div>`;
    });
    h += `</div>`;
  }

  el.innerHTML = h;
}

/* 列表 */
function renderList(el, arr, title) {
  let h = `<div class="page-head"><span class="kicker">${title} · ${arr.length} 条</span></div>`;
  if (!arr.length) return el.innerHTML = h + `<div class="empty">暂无内容</div>`;
  arr.forEach(x => {
    const inner = `<span class="list-time">${fmtTime(x.ts)}</span>
      <span class="list-src">${esc(x.source)}</span>
      <span class="list-title cjk">${x.image ? `<img class="list-thumb" src="${esc(x.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}${tt(x)}</span>`;
    const isHot = HOT_KEYS.includes(x.source_key) || x.source_key === 'x';
    if (isHot) h += `<a class="list-row" href="${esc(x.url)}" target="_blank" rel="noopener">${inner}</a>`;
    else h += `<div class="list-row" data-article="${esc(x.id)}">${inner}</div>`;
  });
  el.innerHTML = h;
}

/* 日报：编号 */
function renderDaily(el, arr) {
  const a = arr.filter(x => x.source_key === 'aihot-daily').slice(0, 10);
  const use = a.length ? a : arr.slice(0, 10);
  let h = `<div class="page-head"><span class="kicker">AI 日报 · 今日 ${use.length} 条</span></div>`;
  use.forEach((x, i) => {
    h += `<div class="daily-item" data-article="${esc(x.id)}">
      <div class="daily-num">${i + 1}</div>
      <div>
        <h3 class="daily-title cjk">${tt(x)}</h3>
        ${x.desc ? `<p class="daily-desc cjk">${esc(x.desc)}</p>` : ''}
      </div>
    </div>`;
  });
  el.innerHTML = h;
}

/* 热榜：三栏 */
function renderRank(el, arr) {
  const cols = HOT_KEYS.concat(['x']).map(k => [k, arr.filter(x => x.source_key === k)]);
  let h = `<div class="page-head"><span class="kicker">今日热榜 · ${cols.filter(c => c[1].length).length} 个平台</span></div>`;
  h += `<div class="rank-grid">`;
  let n = 0;
  cols.forEach(([k, list]) => {
    if (!list.length) return;
    n++;
    h += `<div class="rank-col"><div class="rank-head"><span>${SRC_LABEL[k] || k}</span><span class="nav-count">Top ${Math.min(list.length, 10)}</span></div>`;
    list.slice(0, 10).forEach((x, i) => {
      h += `<a class="rank-row" href="${esc(x.url)}" target="_blank" rel="noopener">
        <span class="rank-no${i < 3 ? ' top' : ''}">${i + 1}</span>
        <span class="rank-title cjk">${tt(x)}</span>
        <span class="rank-heat">${esc(x.hot || '')}</span>
      </a>`;
    });
    h += `</div>`;
  });
  if (!n) h += `<div class="empty">暂无热榜数据</div>`;
  h += `</div>`;
  el.innerHTML = h;
}

/* 单平台排行榜 */
function renderRank1(el, arr, title) {
  let h = `<div class="page-head"><span class="kicker">${title} · ${arr.length} 条</span></div>`;
  if (!arr.length) return el.innerHTML = h + `<div class="empty">暂无数据</div>`;
  h += `<div class="rank-col" style="max-width:720px">`;
  arr.slice(0, 30).forEach((x, i) => {
    h += `<a class="rank-row" href="${esc(x.url)}" target="_blank" rel="noopener">
      <span class="rank-no${i < 3 ? ' top' : ''}">${i + 1}</span>
      <span class="rank-title cjk">${tt(x)}</span>
      <span class="rank-heat">${esc(x.hot || '')}</span>
    </a>`;
  });
  h += `</div>`;
  el.innerHTML = h;
}

/* Follow */
function renderFollow(el, arr) {
  const feeds = arr.filter(x => !HOT_KEYS.includes(x.source_key) && x.source_key !== 'x' && x.source_key !== 'aihot' && x.source_key !== 'aihot-daily');
  let h = `<div class="page-head"><span class="kicker">Follow · ${feeds.length} 条</span></div>`;
  if (!feeds.length) return el.innerHTML = h + `<div class="empty">公众号接入中，稍后上线</div>`;
  const li = Math.max(0, feeds.findIndex(x => x.image));
  const lead = feeds[li];
  const rest = [];
  const cnt = {};
  for (const x of feeds) {
    if (x === lead) continue;
    cnt[x.source] = (cnt[x.source] || 0) + 1;
    if (cnt[x.source] > 2) continue;
    rest.push(x);
    if (rest.length >= 8) break;
  }
  h += `<div class="follow-lead"><div>
    <span class="kicker">${esc(lead.source)} · ${fmtTime(lead.ts)}</span>
    <h2 class="follow-title cjk" data-article="${esc(lead.id)}">${tt(lead)}</h2>
    ${lead.image ? `<div class="follow-lead-img"><img src="${esc(lead.image)}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>` : ''}

const S = {
  items: [],
  sources: [],
  route: 'jingxuan',
  article: null,
  prev: 'jingxuan',
  filter: '',
  q: '',
  lastRefresh: 0,
};

const HOT_KEYS = ['weibo', 'zhihu', 'bilibili-hot-search', 'douyin', 'toutiao', 'github-trending-today'];
const SRC_LABEL = {
  'aihot': 'AI HOT', 'x': 'X 趋势',
  'weibo': '微博热搜', 'zhihu': '知乎热榜',
  'bilibili-hot-search': 'B站排行', 'douyin': '抖音热点',
  'toutiao': '今日头条', 'github-trending-today': 'GitHub 趋势',
};

/* ── 工具 ── */
const $ = (s) => document.querySelector(s);
const esc = (s) => (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* 双语标题：有 title_zh 时中文主、英文副 */
function tt(x) {
  const zh = (x.title_zh || '').trim();
  const en = (x.title || '').trim();
  if (zh && zh !== en) return esc(zh) + '<span class="bi-en">' + esc(en) + '</span>';
  return esc(en);
}

function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const y = new Date(now); y.setDate(y.getDate() - 1);
  const isYest = d.toDateString() === y.toDateString();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (sameDay) return `${hh}:${mm}`;
  if (isYest) return `昨天 ${hh}:${mm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function groupBy(arr, fn) {
  return arr.reduce((m, x) => { (m[fn(x)] = m[fn(x)] || []).push(x); return m; }, {});
}

/* ── 数据 ── */
async function load() {
  try {
    const [f, s] = await Promise.all([
      fetch('./api/feed?limit=300').then(r => r.json()),
      fetch('./api/sources').then(r => r.json()),
    ]);
    S.items = f.items || [];
    S.sources = s.sources || [];
    S.lastRefresh = s.last_refresh || 0;
    renderSidebar();
    render();
    renderMeta();
  } catch (e) {
    $('#content').innerHTML = `<div class="empty">加载失败：${esc(e.message)}</div>`;
  }
}

function renderMeta() {
  const d = new Date();
  const wd = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
  const ds = `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${wd}`;
  $('#dateTop').textContent = ds;
  const total = S.sources.reduce((n, x) => n + x.n, 0);
  $('#issueTop').textContent = `今日第 ${total} 期`;
  $('#footLeft').textContent = `${S.sources.length} 个信源 · ${total} 条 · ${fmtTime(S.lastRefresh) || '—'} 更新`;
}

/* ── 侧栏 ── */
function renderSidebar() {
  const byKey = {};
  S.sources.forEach(s => byKey[s.source_key] = s);
  const cnt = (k) => byKey[k] ? byKey[k].n : '';

  const groups = [
    ['今日', [
      ['jingxuan', '精选', ''],
      ['quanbu', '全部', S.items.length],
      ['ribao', '日报', ''],
    ]],
    ['热点', [
      ['rebang', '今日热榜', ''],
      ['x', 'X 趋势', cnt('x')],
      ['weibo', '微博热搜', cnt('weibo')],
      ['zhihu', '知乎热榜', cnt('zhihu')],
      ['bilibili-hot-search', 'B站排行', cnt('bilibili-hot-search')],
      ['github-trending-today', 'GitHub 趋势', cnt('github-trending-today')],
    ]],
    ['订阅', [
      ['follow', '公众号 / Follow', ''],
      ['aihot', 'AI HOT', cnt('aihot')],
      ['media', '媒体', ''],
    ]],
    ['我的', [
      ['fav', '收藏', ''],
    ]],
  ];

  let h = '';
  for (const [label, items] of groups) {
    h += `<div class="nav-group"><div class="nav-label">${label}</div>`;
    for (const [route, name, count] of items) {
      const on = S.route === route ? ' on' : '';
      h += `<a class="nav-item${on}" data-route="${route}">
              <span>${name}</span>${count !== '' ? `<span class="nav-count">${count}</span>` : ''}
            </a>`;
    }
    h += `</div>`;
  }
  h += `<div class="side-foot">${fmtTime(S.lastRefresh) || '—'} 同步 · 每 10 分钟</div>`;
  $('#sidebar').innerHTML = h;
  $('#sidebar').querySelectorAll('.nav-item').forEach(el => {
    el.onclick = () => go(el.dataset.route);
  });
  document.querySelectorAll('.mobile-tabbar .tab').forEach(el => {
    el.classList.toggle('on', el.dataset.route === S.route);
  });
}

/* ── 路由 ── */
function go(route) {
  S.route = route;
  renderSidebar();
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function filtered() {
  let arr = S.items;
  if (S.q) {
    const q = S.q.toLowerCase();
    arr = arr.filter(x =>
      (x.title || '').toLowerCase().includes(q) || (x.title_zh || '').toLowerCase().includes(q) ||
      (x.source || '').toLowerCase().includes(q));
  }
  return arr;
}

/* ── 渲染 ── */
function render() {
  const el = $('#content');
  if (S.route === 'article') { renderArticle(el); return; }
  const arr = filtered();
  switch (S.route) {
    case 'jingxuan': renderJingxuan(el, arr); break;
    case 'quanbu': renderList(el, arr, '全部信息流'); break;
    case 'ribao': renderDaily(el, arr); break;
    case 'rebang': renderRank(el, arr); break;
    case 'follow': renderFollow(el, arr); break;
    case 'aihot': renderList(el, arr.filter(x => x.source_key === 'aihot'), 'AI HOT'); break;
    case 'x': renderRank1(el, arr.filter(x => x.source_key === 'x'), 'X 趋势'); break;
    case 'weibo': renderRank1(el, arr.filter(x => x.source_key === 'weibo'), '微博热搜'); break;
    case 'zhihu': renderRank1(el, arr.filter(x => x.source_key === 'zhihu'), '知乎热榜'); break;
    case 'bilibili-hot-search': renderRank1(el, arr.filter(x => x.source_key === 'bilibili-hot-search'), 'B站排行'); break;
    case 'github-trending-today': renderRank1(el, arr.filter(x => x.source_key === 'github-trending-today'), 'GitHub 趋势'); break;
    case 'media': renderList(el, arr.filter(x => ['阮一峰', '华尔街见闻', '澎湃', '纽约时报', '端传媒', '廖雪峰'].some(k => (x.source || '').includes(k))), '媒体 / 博客'); break;
    case 'fav': renderFav(el); break;
    default: renderJingxuan(el, arr); break;
  }
  el.querySelectorAll('[data-article]').forEach(node => {
    node.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openArticle(node.dataset.article);
    });
  });
}

/* ── 站内文章详情 ── */
async function openArticle(id) {
  if (S.route !== 'article') S.prev = S.route;
  S.route = 'article';
  S.article = null;
  renderSidebar();
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
  try {
    S.article = await fetch('./api/article?id=' + encodeURIComponent(id)).then(r => r.json());
  } catch (e) {
    S.article = { error: e.message };
  }
  if (S.route === 'article') render();
}

function renderArticle(el) {
  if (!S.article) { el.innerHTML = `<div class="loading">读取正文…</div>`; return; }
  const a = S.article;
  if (a.error) { el.innerHTML = `<div class="empty">读取失败：${esc(a.error)}</div>`; return; }
  let h = `<div class="article-page">`;
  h += `<div class="article-bar"><button class="btn-back" data-back="1">← 返回</button><span class="kicker">${esc(a.source)} · ${fmtTime(a.ts)}</span></div>`;
  h += `<h1 class="article-title cjk">${tt(a)}</h1>`;
  if (a.desc) h += `<p class="article-lead cjk">${esc(a.desc)}</p>`;
  if (a.image) h += `<div class="article-hero"><img src="${esc(a.image)}" alt="" referrerpolicy="no-referrer"></div>`;
  if (a.content) {
    h += `<div class="article-body">${a.content}</div>`;
  } else {
    h += `<div class="article-nobody"><p>正文暂未抓到。</p><p><a href="${esc(a.url)}" target="_blank" rel="noopener">打开原文 →</a></p></div>`;
  }
  h += `<div class="article-foot"><a href="${esc(a.url)}" target="_blank" rel="noopener">原文链接 ↗</a></div>`;
  h += `</div>`;
  el.innerHTML = h;
  // 文章内图片走本站代理（绕开图片防盗链）
  el.querySelectorAll('.article-body img').forEach(img => {
    const s = img.getAttribute('src') || '';
    if (/^https?:\/\//.test(s) && !s.includes('/api/img?')) {
      img.setAttribute('src', './api/img?u=' + encodeURIComponent(s));
    }
  });
  const bk = el.querySelector('[data-back]');
  if (bk) bk.onclick = () => go(S.prev || 'jingxuan');
}

/* 精选：主副栏 */
function renderJingxuan(el, arr) {
  if (!arr.length) return el.innerHTML = `<div class="empty">暂无内容</div>`;
  let pool = arr.filter(x => !HOT_KEYS.includes(x.source_key) && x.source_key !== 'x');
  if (!pool.length) pool = arr;

  const lead = pool.find(x => x.image) || pool[0];
  const rest = pool.filter(x => x.id !== lead.id);
  const photoCards = rest.filter(x => x.image).slice(0, 4);
  const used = new Set([lead.id, ...photoCards.map(x => x.id)]);
  const textList = rest.filter(x => !used.has(x.id)).slice(0, 8);

  let h = `<div class="page-head"><span class="kicker">今日精选 · ${pool.length} 条</span></div>`;

  /* ── 头条（大图）── */
  h += `<article class="hero" data-article="${esc(lead.id)}">`;
  h += `<div class="hero-meta"><span class="kicker">${esc(lead.source)} · ${fmtTime(lead.ts)}</span></div>`;
  h += `<h1 class="hero-title cjk">${tt(lead)}</h1>`;
  if (lead.desc) h += `<p class="hero-desc cjk">${esc(lead.desc)}</p>`;
  if (lead.image) h += `<figure class="hero-figure"><img src="${esc(lead.image)}" alt="" referrerpolicy="no-referrer"></figure>`;
  h += `</article>`;

  /* ── 图文卡片 2×2 ── */
  if (photoCards.length) {
    h += `<div class="photo-grid">`;
    photoCards.forEach(x => {
      h += `<article class="photo-card" data-article="${esc(x.id)}">
        <figure class="photo-card-fig"><img src="${esc(x.image)}" alt="" loading="lazy" referrerpolicy="no-referrer"></figure>
        <span class="kicker">${esc(x.source)} · ${fmtTime(x.ts)}</span>
        <h3 class="photo-card-title cjk">${tt(x)}</h3>
        ${x.desc ? `<p class="photo-card-desc cjk">${esc(x.desc)}</p>` : ''}
      </article>`;
    });
    h += `</div>`;
  }

  /* ── 更多列表 ── */
  if (textList.length) {
    h += `<div class="more-list"><div class="more-head"><span class="kicker">更多</span></div>`;
    textList.forEach(x => {
      h += `<div class="more-row" data-article="${esc(x.id)}">
        <span class="more-src">${esc(x.source)}</span>
        <span class="more-title cjk">${tt(x)}</span>
        <span class="more-time">${fmtTime(x.ts)}</span>
      </div>`;
    });
    h += `</div>`;
  }

  el.innerHTML = h;
}

/* 列表 */
function renderList(el, arr, title) {
  let h = `<div class="page-head"><span class="kicker">${title} · ${arr.length} 条</span></div>`;
  if (!arr.length) return el.innerHTML = h + `<div class="empty">暂无内容</div>`;
  arr.forEach(x => {
    const inner = `<span class="list-time">${fmtTime(x.ts)}</span>
      <span class="list-src">${esc(x.source)}</span>
      <span class="list-title cjk">${x.image ? `<img class="list-thumb" src="${esc(x.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}${tt(x)}</span>`;
    const isHot = HOT_KEYS.includes(x.source_key) || x.source_key === 'x';
    if (isHot) h += `<a class="list-row" href="${esc(x.url)}" target="_blank" rel="noopener">${inner}</a>`;
    else h += `<div class="list-row" data-article="${esc(x.id)}">${inner}</div>`;
  });
  el.innerHTML = h;
}

/* 日报：编号 */
function renderDaily(el, arr) {
  const a = arr.filter(x => x.source_key === 'aihot-daily').slice(0, 10);
  const use = a.length ? a : arr.slice(0, 10);
  let h = `<div class="page-head"><span class="kicker">AI 日报 · 今日 ${use.length} 条</span></div>`;
  use.forEach((x, i) => {
    h += `<div class="daily-item" data-article="${esc(x.id)}">
      <div class="daily-num">${i + 1}</div>
      <div>
        <h3 class="daily-title cjk">${tt(x)}</h3>
        ${x.desc ? `<p class="daily-desc cjk">${esc(x.desc)}</p>` : ''}
      </div>
    </div>`;
  });
  el.innerHTML = h;
}

/* 热榜：三栏 */
function renderRank(el, arr) {
  const cols = HOT_KEYS.concat(['x']).map(k => [k, arr.filter(x => x.source_key === k)]);
  let h = `<div class="page-head"><span class="kicker">今日热榜 · ${cols.filter(c => c[1].length).length} 个平台</span></div>`;
  h += `<div class="rank-grid">`;
  let n = 0;
  cols.forEach(([k, list]) => {
    if (!list.length) return;
    n++;
    h += `<div class="rank-col"><div class="rank-head"><span>${SRC_LABEL[k] || k}</span><span class="nav-count">Top ${Math.min(list.length, 10)}</span></div>`;
    list.slice(0, 10).forEach((x, i) => {
      h += `<a class="rank-row" href="${esc(x.url)}" target="_blank" rel="noopener">
        <span class="rank-no${i < 3 ? ' top' : ''}">${i + 1}</span>
        <span class="rank-title cjk">${tt(x)}</span>
        <span class="rank-heat">${esc(x.hot || '')}</span>
      </a>`;
    });
    h += `</div>`;
  });
  if (!n) h += `<div class="empty">暂无热榜数据</div>`;
  h += `</div>`;
  el.innerHTML = h;
}

/* 单平台排行榜 */
function renderRank1(el, arr, title) {
  let h = `<div class="page-head"><span class="kicker">${title} · ${arr.length} 条</span></div>`;
  if (!arr.length) return el.innerHTML = h + `<div class="empty">暂无数据</div>`;
  h += `<div class="rank-col" style="max-width:720px">`;
  arr.slice(0, 30).forEach((x, i) => {
    h += `<a class="rank-row" href="${esc(x.url)}" target="_blank" rel="noopener">
      <span class="rank-no${i < 3 ? ' top' : ''}">${i + 1}</span>
      <span class="rank-title cjk">${tt(x)}</span>
      <span class="rank-heat">${esc(x.hot || '')}</span>
    </a>`;
  });
  h += `</div>`;
  el.innerHTML = h;
}

/* Follow */
function renderFollow(el, arr) {
  const feeds = arr.filter(x => !HOT_KEYS.includes(x.source_key) && x.source_key !== 'x' && x.source_key !== 'aihot' && x.source_key !== 'aihot-daily');
  let h = `<div class="page-head"><span class="kicker">Follow · ${feeds.length} 条</span></div>`;
  if (!feeds.length) return el.innerHTML = h + `<div class="empty">公众号接入中，稍后上线</div>`;
  const li = Math.max(0, feeds.findIndex(x => x.image));
  const lead = feeds[li];
  const rest = [];
  const cnt = {};
  for (const x of feeds) {
    if (x === lead) continue;
    cnt[x.source] = (cnt[x.source] || 0) + 1;
    if (cnt[x.source] > 2) continue;
    rest.push(x);
    if (rest.length >= 8) break;
  }
  h += `<div class="follow-lead"><div>
    <span class="kicker">${esc(lead.source)} · ${fmtTime(lead.ts)}</span>
    <h2 class="follow-title cjk" data-article="${esc(lead.id)}">${tt(lead)}</h2>
    ${lead.image ? `<div class="follow-lead-img"><img src="${esc(lead.image)}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>` : ''}
    ${lead.desc ? `<p class="lead-desc cjk" style="margin-top:16px">${esc(lead.desc)}</p>` : ''}
  </div><div>`;
  rest.forEach(x => {
    h += `<div class="follow-list-item" data-article="${esc(x.id)}">
      ${x.image ? `<img class="follow-mini-thumb" src="${esc(x.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <div style="min-width:0">
        <span class="kicker">${esc(x.source)}</span>
        <h3 class="follow-mini-title cjk">${tt(x)}</h3>
      </div>
    </div>`;
  });
  h += `</div></div>`;
  el.innerHTML = h;
}

function renderFav(el) {
  const fav = JSON.parse(localStorage.getItem('fav') || '[]');
  el.innerHTML = `<div class="page-head"><span class="kicker">收藏 · ${fav.length} 条</span></div>` +
    (fav.length ? '' : `<div class="empty">还没有收藏</div>`);
}

/* ── 主题 ── */
function initTheme() {
  const saved = localStorage.getItem('theme');
  if (saved) document.documentElement.dataset.theme = saved;
  else document.documentElement.dataset.theme =
    matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  $('#btnTheme').onclick = () => {
    const cur = document.documentElement.dataset.theme;
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('theme', next);
  };
}

/* ── 事件 ── */
$('#btnRefresh').onclick = async () => {
  $('#btnRefresh').textContent = '…';
  try { await fetch('./api/refresh', { method: 'POST' }); await load(); }
  finally { $('#btnRefresh').textContent = '⟳'; }
};

let qt;
$('#q').oninput = (e) => {
  clearTimeout(qt);
  qt = setTimeout(() => { S.q = e.target.value.trim(); render(); }, 220);
};

document.querySelectorAll('.mobile-tabbar .tab').forEach(el => {
  el.onclick = (e) => { e.preventDefault(); go(el.dataset.route); };
});

/* ── 启动 ── */
initTheme();
load();
// 截图/预览模式：?static=1 不启动定时器
if (!location.search.includes('static=1')) {
  setInterval(load, 10 * 60 * 1000);
}
