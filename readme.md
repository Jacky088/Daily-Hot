# 🔥 每日热榜

> 一站看完天下事 · 一个页面看遍全网热点

[![Version](https://img.shields.io/badge/version-2.1.0-blue) ](./package.json)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare%20Workers-F38020?logo=cloudflare&logoColor=white) ](https://workers.cloudflare.com/)
[![EdgeOne Pages](https://img.shields.io/badge/EdgeOne%20Pages-0052FF?style=flat) ](https://edgeone.ai/pages)
[![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white) ](https://docker.com/)
[![License](https://img.shields.io/badge/license-MIT-green) ](./license)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button) ](https://deploy.workers.cloudflare.com/?url=https://github.com/Jacky088/Daily-Hot)
[![Deploy with Vercel](https://vercel.com/button) ](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FJacky088%2FDaily-Hot&project-name=daily-hot&repository-name=daily-hot)
[![Deploy with EdgeOne Pages](https://cdnstatic.tencentcs.com/edgeone/pages/deploy.svg) ](https://edgeone.ai/pages/deploy?repository-url=https%3A%2F%2Fgithub.com%2FJacky088%2FDaily-Hot)

聚合 70+ 个热门数据源，一个页面看遍全网热点。涵盖新闻资讯、科技资讯、影视娱乐、实用工具、生活信息、趣味内容和学习工具，部署即用，支持 Cloudflare Workers、Vercel、Docker 与 EdgeOne Makers 等多种部署方式。2.0.0 起接口全面升级至上游 60s API v3 契约（`/v3`，共 87 个接口），旧版 `/v2` 双轨兼容保留；2.1.0 新增分类页卡片收藏、来源健康度与聚合载荷瘦身（`listPer` + 按需展开全部）。

## 界面预览

### 宣纸朱砂 · 日间

![每日热榜 · 宣纸朱砂主题](/docs/screenshots/home-light.webp)

桌面端为三栏版式：左侧导航栏、中间内容区、右侧信息栏，在宣纸底色上以细线框、朱砂印章与留白分隔；页首 Hero 取《千里江山图》青绿山水铺满整张卡片，日月沿原轨迹随昼夜运行。窄屏下侧边栏自动收起为抽屉，右侧栏折叠隐藏。

### 玄墨朱砂 · 夜间

![每日热榜 · 玄墨朱砂主题](/docs/screenshots/home-dark.webp)

夜间主题以玄墨绢底承托青绿矿彩，日间与夜间切换时播放「一纸昼夜 · 墨染山河」水墨过渡动画。

### 必应壁纸 · 中式边框

![必应壁纸页 · 中式回纹边框](/docs/screenshots/wallpaper.webp)

必应壁纸页采用整页回纹外框与 3D 卡栈中式装裱画框，支持每日壁纸浏览与 4K 原图下载。

### 移动端

<img src="/docs/screenshots/mobile-light.webp" width="320" alt="每日热榜 · 移动端首页">

移动端自适应重排，Hero、平台筛选与榜单卡片单列铺开；旧内核 WebView 与 Via 浏览器同样保持无闪烁。

## ✨ 功能特性

### 🔥 今日热榜（聚合首页）

默认首页，把 7 个主流内容平台（社交媒体 / 问答社区 / 短视频 / 综合资讯 / 搜索引擎 / 视频社区 / 综合门户）的热榜合并成**一条可比榜单**：

- **跨平台混排** —— 各平台榜单并发拉取后打平合并，一个列表看完全网热点；任一平台失效只表现为该来源缺席，不影响整体出榜
- **聚合加载提速** —— 服务端设 2.5 秒软截止时间，到点先返回已就绪平台（慢源标灰占位，后台补齐后下次刷新自动恢复）；前端采用 SWR 策略，本地缓存（即使已过期）先展示再后台静默刷新，二次打开几乎零等待
- **首屏稳定性** —— 聚合请求带超时重试、失败回退旧缓存与细分错误提示（限流 / 超时 / 网络 / 服务异常）
- **综合热度指数与无官方热度平滑测算** —— 各平台热度口径互不相通（有的以「次」计、有的给等级值、有的如哔哩哔哩无官方热力值）。系统采用**多阶平滑指数估算与平台内排名归一化打分**，彻底消除无热度平台的断层与同值问题，榜单排序单调自洽；原始热度保留为悬停提示，可追溯
- **平台筛选** —— 「综合 / 单平台」切换为纯前端过滤，不额外请求；筛选后名次按当前所见顺序重编，不会跳号
- **来源健康度** —— 每个平台带 `status`（`ok` 就绪 / `pending` 本次未就绪 / `failed` 暂时不可用）与 `updated_at`（该来源最近一次成功更新的时间），首页筛选胶囊悬停、单平台筛选信息行与右侧九宫格均会显示「更新于 X / 本次未就绪 / 暂时不可用」
- **聚合载荷瘦身** —— `/v3/hot/aggregate` 新增 `listPer`（每个平台完整榜单 `lists` 返回条数，1–30，默认 10），首屏响应约 120 KB → 50 KB；`platforms[].count` 仍为平台全量条数，单平台筛选末尾显示「展开全部 N 条」，点击后按需请求 `listPer=30` 全量并回写缓存
- **卡片收藏** —— 分类页每张卡片（含分组卡）右上角 ☆ 可收藏，侧边栏底部「我的收藏」集中展示，存于 `localStorage`（`dh:favs:v1`），支持 `#fav` 直达
- **热搜平台九宫格** —— 右侧信息栏展示本次参与出榜的来源与数量，与筛选行双向联动
- **⚡ 全网飙升速报** —— 实时捕捉各平台热度急速飙升的焦点事件与动态排名
- **☁️ 全网热词云** —— 提取全网热搜高频关键词，支持一键点击联动过滤榜单
- **榜单缩略图** —— 有封面的条目自动展示配图，无图条目回退纯文本布局，单条高度自适应
- 前三名金银铜色块、来源徽标、紧凑数值排版

### 📰 全网热榜聚合

一个面板覆盖 70+ 个数据源，按 7 大分类组织：

| 分类        | 覆盖内容                                                                                                                    |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| 📰 新闻资讯 | 每日简报、主流社交与问答平台热搜、视频平台热门、新闻客户端与综合门户热榜、汽车资讯、历史上的今天、海外媒体头条              |
| 🚀 科技资讯 | 开发者社区热帖、技术资讯与排行、开源项目趋势、独立博客与数码社区热榜                                                        |
| 🎬 影视娱乐 | 实时票房、影视剧集周榜、流媒体热门剧集 / 电影 / 动漫（TMDB 数据源）、音乐榜单（多平台多地区）、游戏热榜与免费游戏、歌词搜索 |
| 🛠️ 实用工具 | 百科、健康计算、二维码生成、哈希加密、网页信息提取、IP 与域名查询、密码生成与检测                                           |
| 🌤️ 生活信息 | 实时天气与预报、汇率、油价、金价、万年历、农历信息、摸鱼日历                                                                |
| 🎯 趣味内容 | 段子、冷笑话、一言、节日文案、答案之书、2048 小游戏、电子木鱼、每日壁纸、JS 题目、梗百科                                    |
| 📚 学习工具 | 多引擎翻译（支持 110+ 种语言下拉选择）、每日一句英语                                                                        |

### 🧩 双轨 API（`/v3` 推荐 + `/v2` 兼容）

- **87 个 v3 接口** —— 上游 50 个（新闻、热榜、天气、日历、翻译等）+ 本地独有 37 个（热榜聚合、影视、音乐、万年历、工具类等），全部收录进 `/v3/openapi.json` 与 `/v3/docs`
- **统一的 v3 契约** —— 直接返回业务数据、`{ error: { code, message, details } }` 错误体、`limit` / `forceUpdate` 参数、`format` / `Accept` 格式协商（json / text / markdown，60s 与二维码另支持图片）、camelCase 字段
- **开箱即用的文档** —— `/v3` 接口索引、`/v3/docs` 在线调试面板（Scalar）、`/v3/openapi.json`、`/skill.md` AI 接入指南
- **v2 平滑过渡** —— `/v2/*` 保持原 `{ code, message, data }` 包装体，响应头附带 `Deprecation` / `Sunset` / `Link` 提示，计划 2027-07-01 停用；前端面板自 2.0.0 起已全部切到 `/v3`
- **安全与稳定性加固** —— 边缘缓存按格式协商结果分键（避免 JSON / Markdown 串味）、`/v3` 顶层数组与错误体正确缓存、405/404 统一返回 v3 错误体、`/v3/docs` 仅单独放行 CDN 脚本、豆瓣海报经同源 `/img` 代理透传防盗链

### 🎨 体验设计

- **🙂 统一 emoji 图标** — 菜单、卡片与各处提示里的 emoji 全部换成本地 SVG 图标，不再由系统 emoji 字体渲染，Windows / macOS / Android / iOS 上形状与大小完全一致
- **🧭 三栏式布局** — 左侧导航 / 中间内容 / 右侧信息栏；宣纸与玄墨双主题下以细线框、朱砂点缀与留白分隔区域，零毛玻璃，滚动到底时三栏底边齐平，窄屏自动重排
- **📱 全端响应式适配** — 桌面超宽屏、笔记本小窗、平板与移动端全断点自适应。天气与时钟卡片在桌面右栏、侧栏与移动端抽屉严格锁定 286:150 黄金长宽比，消除形变与留白；《千里江山图》Hero 全幅自适应不同尺寸设备
- **🌄 千里江山图 Hero 与昼夜过渡** — 页首 Hero 以《千里江山图》青绿山水真迹铺满整张卡片，左侧薄纱渐变保证文案可读，右侧日月沿原弧线运行；日夜切换播放「一纸昼夜 · 墨染山河」全屏水墨过渡
- **🌙 宣纸朱砂 / 玄墨朱砂双主题** — 日间宣纸朱砂、夜间玄墨朱砂，可跟随系统明暗或手动切换；纸纹底、回纹边框与朱砂印章统一全站视觉，高对比度符合 WCAG AA 可读性标准
- **🔍 智能检索与快捷搜源** — 顶栏搜索框支持站内高频热词筛选、常用数据源直达（60s早报、天气、油价等）与必应/谷歌全网搜索，桌面自适应双行防挤压
- **⏱️ 万年历时钟胶囊** — 秒级走时，一日进度动态铺满；点击可呼出宣纸底万年历弹窗（公历/农历/节假日/节气/调休速览）
- **🌤️ 3D 拟态天气与 7 天详细预报** — 按访客 IP 定位城市，随天气与早晚动态渲染清晨朝霞、晴空、黄昏与夜景渐变，搭配 3D 拟态天气图标；点击卡片可呼出 7 天详细预报弹窗（高低温走势条、风向风级、空气质量微胶囊、日出日落全景），移动端智能切换为原生下半屏抽屉（Bottom Sheet）
- **🛡️ 滚动条防抖与平滑交互** — 注入 `scrollbar-gutter: stable` 与单例防重入滚动锁，弹窗呼出关闭零横向缩放抖动；全生命周期微动效丝滑流畅，支持一键 ESC 或遮罩点击关闭；旧内核 WebView 与 Via 浏览器专项兼容，开关弹窗零闪烁
- **🖼️ 必应壁纸** — 每日背景，自适应清晰度，支持 4K 原图下载与往期浏览；壁纸页采用整页回纹外框与 3D 卡栈中式装裱画框
- **✨ 流动光背景** — 壁纸关闭时（默认）以大块柔光作底，光块缓慢漂移，纸面卡片透出底色
- **🗂️ 同源榜单合并** — 同站多榜合并为一张卡，卡内下拉切换
- **🏆 榜单样式** — 前三名金银铜色块、缩略图、热度高亮、可跳转来源
- **📌 数据源便签** — 分类页一键定位到对应卡片
- **🔄 单卡刷新** — 每张卡片独立刷新，或一键刷新当前视图
- **⚡ 智能加载** — 无参接口自动加载，有参接口提供输入控件
- **🎮 2048 小游戏** — 拖拽 / 滑动 / 方向键操控，最高分本地记忆，支持一键沉浸式全屏
- **🎫 决策出票机** — 「今天吃什么」做成票机交互：决策时票机运转滚动菜名，出结果吐出写着菜名的小票，食物词典覆盖 30+ 种烟火气小吃
- **🔒 安全加固与弹性防御** — 前端动态数据渲染全量经严格上下文 XSS 过滤；天气预测具备 LRU 自动缓存淘汰与防除零/NaN 异常钳制；后端深度集成 SSRF 拦截、解压炸弹防御与代理安全校验
- **🔗 友情链接** — 侧栏底部版权行入口（作者主页 / 数据来源），样式随主题自适应

## 🚀 部署

### Cloudflare Workers（推荐）

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button) ](https://deploy.workers.cloudflare.com/?url=https://github.com/Jacky088/Daily-Hot)

点击上方按钮一键导入并部署；也可以用 CLI 手动部署：

```bash
git clone https://github.com/Jacky088/Daily-Hot.git
cd Daily-Hot
pnpm install
npx wrangler deploy
```

部署完成后访问 Worker 域名即可使用。

### Vercel

[![Deploy with Vercel](https://vercel.com/button) ](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FJacky088%2FDaily-Hot&project-name=daily-hot&repository-name=daily-hot)

已内置 `vercel.json` 与 `vercel-api.ts`：入口经 esbuild 预打包为自包含的 `api/[[...path]].ts` 随源码提交（规避 Vercel 对 `.ts` 后缀导入的运行时兼容问题，部署时构建命令会按最新源码重新生成），静态资源由 Vercel CDN 直接托管 `public/` 目录，`/v3/*`、`/v2/*`、`/img`、`/health`、`/endpoints`、`/skill.md` 等接口重写到 Node.js Serverless Function，业务逻辑与 Workers / Docker 共用同一份 Oak 应用。点击上方按钮一键导入并部署，构建配置自动读取 `vercel.json`，保持默认即可，之后每次 `git push` 自动重新部署。

环境变量（见 ⚙️ 配置）在 Vercel 项目「Settings → Environment Variables」中配置，均为可选。

也可以用 CLI 手动部署：

```bash
npm install -g vercel
vercel login
vercel            # 预览环境
vercel --prod     # 生产环境
```

### EdgeOne Makers

[![Deploy with EdgeOne Pages](https://cdnstatic.tencentcs.com/edgeone/pages/deploy.svg) ](https://edgeone.ai/pages/deploy?repository-url=https%3A%2F%2Fgithub.com%2FJacky088%2FDaily-Hot)

已内置 `edgeone.json` 与 `cloud-functions/[[default]].ts`，前端面板与 API 一体部署。

**方式一：控制台导入 Git 仓库（推荐）**

点击上方按钮一键导入，或 Fork 本项目后在 [EdgeOne Makers](https://edgeone.ai/pages) 控制台「导入 Git 仓库」选择本项目。构建配置自动读取 `edgeone.json`，保持默认即可，之后每次 `git push` 自动重新部署。

**方式二：CLI 部署**

```bash
npm install -g edgeone
edgeone login
npm install --no-audit --no-fund
npx edgeone makers build --mode prod    # 产出 .edgeone/（云函数 + 前端资源）
npx edgeone makers deploy .edgeone -n daily-hot
```

> `deploy -n` 仅适用于「直接上传」项目。
> 绑定自定义域名后可长期公开访问。

### Docker

```bash
git clone https://github.com/Jacky088/Daily-Hot.git
cd Daily-Hot

# 构建镜像
docker build -t daily-hot .

# 运行容器
docker run -d \
  --restart always \
  --name daily-hot \
  -p 4399:4399 \
  daily-hot
```

访问 `http://localhost:4399` 使用面板和 API。

更新到最新版本：

```bash
git pull origin main
docker build -t daily-hot .
docker stop daily-hot && docker rm daily-hot
docker run -d \
  --restart always \
  --name daily-hot \
  -p 4399:4399 \
  daily-hot
```

### 本地开发

```bash
# Node.js (需要 v22.6+)
pnpm install
pnpm run dev          # 开发模式（--watch 热重载），端口 4399
pnpm start            # 生产模式，端口 4399

# 或直接部署到 Workers
npx wrangler deploy
```

| 命令                                | 说明                                                     |
| ----------------------------------- | -------------------------------------------------------- |
| `pnpm run dev`                      | 开发模式，文件变更自动重启                               |
| `pnpm start`                        | 生产模式                                                 |
| `pnpm run typecheck`                | TypeScript 类型检查（不产出文件）                        |
| `pnpm run verify:endpoints`         | 校验前端面板引用的接口是否都在后端注册                   |
| `pnpm run format` / `pnpm run lint` | Prettier 格式化 / 格式检查                               |
| `pnpm test`                         | 单元测试 + HTTP 冒烟（打分归一化 / 缓存 / 路由与中间件） |
| `pnpm run build:frontend`           | 构建前端压缩产物到 `public/dist/` 并校验新鲜度           |
| `pnpm run sync:version`             | 把 package.json 版本号同步进 app.js / sw.js              |

## ⚙️ 配置

所有环境变量均为**可选**，不设置也能正常运行：

| 变量名                  | 默认值          | 说明                                                                                                          |
| ----------------------- | --------------- | ------------------------------------------------------------------------------------------------------------- |
| `PORT`                  | `4399`          | 监听端口（仅 Docker / Node 模式）                                                                             |
| `HOST`                  | `0.0.0.0`       | 监听地址（仅 Docker / Node 模式）                                                                             |
| `DEBUG`                 | `false`         | 开启调试日志                                                                                                  |
| `OVERSEAS_FIRST`        | `false`         | CDN 优先级（`true` 海外优先）                                                                                 |
| `ENCODING_PARAM_NAME`   | `encoding`      | 响应格式参数名                                                                                                |
| `TMDB_API_KEY`          | 空              | 国外流媒体榜（剧集 / 电影 / 动漫）的数据源凭证，在 themoviedb.org 免费注册获取；未配置时对应卡片展示配置指引  |
| `BLACKLIST_IPS`         | `[]`            | IP 黑名单，JSON 字符串格式                                                                                    |
| `WEIBO_COOKIE`          | 内置游客 Cookie | 微博热搜接口凭证，内置值失效时注入新值                                                                        |
| `REDNOTE_SHIELD`        | 内置值          | 小红书热搜 shield 令牌，内置值失效时注入新值                                                                  |
| `REDNOTE_PLATFORM_INFO` | 内置值          | 小红书 `xy-platform-info` 头（含设备 ID），随 shield 一同更新                                                 |
| `REDNOTE_COMMON_PARAMS` | 内置值          | 小红书 `xy-common-params` 头（含设备指纹与会话），随 shield 一同更新                                          |
| `REDNOTE_UA`            | 内置值          | 小红书请求 User-Agent，一般无需修改                                                                           |
| `DEV`                   | 自动            | 开发模式，`pnpm run dev`（Node/Bun 的 `--watch`）自动置为 `1`；Deno 的 `--watch` 无法被检测到，需手动 `DEV=1` |

## 🏗️ 技术架构

```
前端面板                          后端 API
┌──────────────────┐            ┌──────────────────────┐
│  单页 HTML/CSS/JS │            │  Oak Framework (TS)   │
│  ├ 聚合首页       │            │  ├ 70+ 模块化数据源   │
│  ├ 三栏响应式布局 │  ── API ──→│  ├ 聚合与归一化排序   │
│  ├ 日夜间主题     │            │  ├ 多级缓存           │
│  ├ 必应壁纸背景   │            │  ├ 中间件链           │
│  └ 无框架依赖     │            │  └ 多运行时入口       │
└──────────────────┘            └──────────────────────┘
        │                                │
        ├─ Workers: [assets] 配置        ├─ Workers: cf-worker.ts
        ├─ Vercel: CDN 直出 public/      ├─ Vercel: vercel-api.ts（打包为 api/[[...path]].ts）
        └─ Docker: static-assets 中间件  ├─ Docker: node.ts
                                         ├─ EdgeOne: cloud-functions/[[default]].ts
                                         ├─ Deno: deno.ts
                                         └─ Bun: bun.ts
```

**技术栈：**

- **后端**：TypeScript + [Oak](https://oakserver.github.io/oak/) 框架（`/v2` 与本地独有接口）；`/v3` 由上游 [60s API](https://github.com/vikiboss/60s) 的 Hono v5 + zod-openapi 子应用桥接提供
- **前端**：纯 HTML/CSS/JS，无框架依赖
- **数据源**：聚合各大平台公开热榜与开源社区数据，涵盖社交、问答、短视频、新闻资讯、技术社区、影视音乐、游戏与实用工具等 70+ 个来源
- **部署**：Cloudflare Workers / Vercel / Docker / EdgeOne Pages / Node.js / Deno / Bun

## 🧩 API 版本

项目同时提供两套接口，双轨并行：

| 版本  | 状态                          | 说明                                                                                                                                                                                                                                                 |
| ----- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/v3` | **推荐（前端面板已使用）**    | 跟随上游 60s API v3 契约：直接返回业务数据、`{ error: { code, message } }` 错误体、`format`/`Accept` 格式协商（json/text/markdown，部分接口支持图片）、camelCase 字段。覆盖上游全部 50 个接口 + 本地独有接口（热榜聚合、影视、音乐、日历、工具等）。 |
| `/v2` | 已停止维护（2027-07-01 停用） | 兼容保留的旧版接口，响应保持 `{ code, message, data }` 包装体，响应头附带 `Deprecation` / `Sunset` / `Link` 提示；前端面板自 2.0.0 起已全部切到 `/v3`。                                                                                              |

```bash
# 接口清单与版本信息
curl "http://localhost:4399/v3"

# OpenAPI 文档 / 调试面板 / AI 接入指南
curl "http://localhost:4399/v3/openapi.json"
# 浏览器打开 http://localhost:4399/v3/docs
curl "http://localhost:4399/skill.md"

# 示例：默认 JSON / 纯文本 / Markdown / 图片
curl "http://localhost:4399/v3/60s"
curl "http://localhost:4399/v3/60s?format=text"
curl -H "Accept: text/markdown" "http://localhost:4399/v3/weibo"
curl "http://localhost:4399/v3/60s?format=image" --output 60s.png
```

> `/v3` 的上游接口实现位于 `src/v3/**`（与上游目录保持一致，可直接同步）；
> 本地独有接口通过 `src/router-v3-local.ts` 复用 `/v2` 模块处理器，并由
> `src/middlewares/v3-local-contract.ts` 转换为 v3 契约。迁移细节见 [docs/v3-upgrade-checklist.md](docs/v3-upgrade-checklist.md)，
> 上游 v2 → v3 的接口增减对比见 [docs/v3-endpoint-diff.md](docs/v3-endpoint-diff.md)。

## 📋 项目结构

```
.
├── public/
│   ├── index.html           # 前端面板（单文件 HTML）
│   ├── wallpaper.html       # 壁纸幻灯片页（今日及往期，中式回纹边框）
│   ├── app.js               # 前端逻辑（数据源注册 + 渲染器 + 聚合首页）
│   ├── emoji.js             # 统一 emoji 渲染层（emoji → 本地 SVG 图标）
│   ├── style.css            # 样式（宣纸/玄墨双主题、三栏布局与响应式断点）
│   ├── cn-frame.svg         # 中式回纹画框（9-slice SVG）
│   ├── qianli-*.webp        # 《千里江山图》Hero 与昼夜过渡远山素材
│   ├── manifest.json        # PWA 配置
│   ├── sw.js                # Service Worker
│   ├── apple-touch-icon.png # iOS 主屏图标
│   ├── dist/                # 前端生产打包构建产物（hash 指纹化与静态压缩）
│   ├── covers/              # 专题卡片封面图与资源
│   ├── emoji/               # emoji SVG 图标（由 scripts/fetch-emoji.mjs 生成）
│   └── logos/               # 数据源品牌图标
├── docs/
│   ├── screenshots/         # README 界面截图
│   ├── v3-upgrade-checklist.md # v3 升级清单（阶段明细与发布前检查）
│   └── v3-endpoint-diff.md  # 上游 v2→v3 接口增减对比
├── src/
│   ├── app.ts               # Oak 应用入口 + 中间件注册
│   ├── config.ts            # 环境变量配置
│   ├── common.ts            # 通用工具函数
│   ├── router.ts            # 路由集中注册（/v2 与本地接口）
│   ├── router-v3-local.ts   # /v3 本地独有接口路由
│   ├── v3-local-meta.ts     # /v3 本地接口元数据（OpenAPI 合并用）
│   ├── v3-local-openapi.ts  # /v3 本地接口 OpenAPI 文档合并
│   ├── cache.ts             # 缓存工具
│   ├── edge-cache.ts        # 边缘缓存（按 format 协商结果分键）
│   ├── force-update-guard.ts # 强制刷新限流
│   ├── platform-ip.ts       # 访客 IP 定位（天气）
│   ├── types/               # 无类型声明的第三方依赖补丁（whois-raw 等）
│   ├── middlewares/         # 中间件（CORS/错误处理/静态资源/v3 桥接与契约/v2 弃用提示等）
│   ├── v3/                  # 上游 60s API v3 子应用（Hono + zod-openapi，路由/服务/校验/协商/文档）
│   └── modules/             # 各数据源模块，一个文件对应一类榜单
│       ├── hot-aggregate.module.ts # 全网热榜聚合（首页数据源）
│       ├── weibo.module.ts / zhihu.module.ts / ...
│       ├── geng/            # 梗百科（打包 JSON）
│       ├── duanzi/          # 随机段子
│       ├── hitokoto/        # 一言
│       └── ...
├── test/                    # 单元测试 + HTTP 冒烟（打分归一化 / 估算算法 / 缓存防抖 / 安全韧性 / v3 契约）
├── api/
│   └── [[...path]].ts       # Vercel 函数产物（vercel-api.ts 经 esbuild 打包，随源码提交）
├── cf-worker.ts             # Cloudflare Workers 入口
├── node.ts                  # Node.js 入口
├── deno.ts                  # Deno 入口
├── bun.ts                   # Bun 入口
├── vercel-api.ts            # Vercel Serverless Functions 入口（打包为 api/[[...path]].ts 随源码提交）
├── cloud-functions/         # EdgeOne Pages 云函数
│   └── [[default]].ts       # 全栈入口（Oak 服务，统一处理 API 与健康检查）
├── edgeone.json             # EdgeOne Pages 构建配置
├── wrangler.toml            # Cloudflare Workers 配置
├── vercel.json              # Vercel 构建与路由配置
├── Dockerfile               # Docker 构建文件
└── package.json
```

## 🙏 致谢

本项目的数据聚合能力建立在以下开源项目之上：

- **[vikiboss/60s](https://github.com/vikiboss/60s)** — 提供 50+ 个 API 接口（本项目已跟随升级至 v3.0.1 契约）
- **[vikiboss/60s-static-host](https://github.com/vikiboss/60s-static-host)** — 每日新闻数据源
- **[Twemoji](https://github.com/jdecked/twemoji)** — 前端 emoji 图标（CC-BY 4.0），图标资源见 `public/emoji/`

## 🪪 License

[MIT](./license) License © 2026-PRESENT 木木
