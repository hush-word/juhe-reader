# 聚合阅读 · juhe-reader

十二信源中文资讯聚合阅读器：把 AI HOT、微博 / 知乎 / B 站 / 抖音 / 今日头条热榜、GitHub Trending、纽约时报中文、华盛顿邮报等信源，聚合成一个报纸式的阅读版面（精选 / 全部 / 日报 / 热榜 / Follow）。

## 特性

- 五个版块：精选 / 全部 / 日报 / 热榜 / Follow
- 十二信源统一抓取（RSS + 热榜接口 + 网页解析），归一到同一种条目结构
- 图片懒加载、防盗链代理；中文标题避头尾折行
- 浅色 / 深色双主题
- 后端 FastAPI + SQLite，10 分钟自动刷新
- 前端为原生 JS / CSS 单页，无构建步骤

## 目录

| 文件 | 说明 |
| --- | --- |
| `main.py` | FastAPI 服务：接口、静态托管、定时刷新 |
| `sources.py` | 数据抓取层：各信源统一成同一种条目结构 |
| `index.html` | 前端页面骨架 |
| `style.css` | 样式（双主题、响应式） |
| `app.js` | 前端逻辑（路由、渲染、搜索、主题） |

## 数据流

```
sources.py 抓取 → 统一条目 {id, source, title, url, ts, desc, image, hot, tag, content}
        ↓
main.py (FastAPI + SQLite) → /api/items, /api/sources ...
        ↓
app.js 渲染 → 精选 / 全部 / 日报 / 热榜 / Follow
```

## 说明

`main.py` 里的 `DATA` / `STATIC` 路径是部署机的默认值（`/opt/reader/...`），本地运行时改成本机路径即可；`translate` 模块与 DeepSeek 配置按需替换。

## License

MIT
