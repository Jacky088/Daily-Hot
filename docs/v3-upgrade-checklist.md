# v3 升级清单（跟随上游 60s API v3）

> 基线：本地 fork 自 `vikiboss/60s` v2.54.0（2026-08-03），升级目标为上游 `v3.0.1` 契约。
> 方案：**双轨并行** —— 保留本地 Oak 外壳与现有 `/v2`（含前端面板），新增 `/v3`；
> `/v3` 的上游接口直接引入上游 `src/v3/**`（Hono v5 + `@hono/zod-openapi`），通过桥接层挂到 Oak 上；
> 本地独有接口复用 `/v2` 模块处理器，经契约中间件转换为 v3 响应。

## 状态总览

| 阶段     | 内容                                                     | 状态    |
| -------- | -------------------------------------------------------- | ------- |
| Phase 0  | 决策与基线（分支 `feat/v3`）                             | ✅ 完成 |
| Phase 1  | 依赖、上游 v3 代码引入、`/v3` 挂载桥接                   | ✅ 完成 |
| Phase 2  | 公共契约（裸数据、zod 校验、格式协商、错误体、文档端点） | ✅ 完成 |
| Phase 3  | 接口迁移：上游 50 个接口 + 本地独有接口适配              | ✅ 完成 |
| Phase 4  | 运行时与部署（Workers 边缘缓存、Vercel、静态资源、限流） | ✅ 完成 |
| Phase 5  | 测试与校验脚本（`test/v3.test.ts`、`verify-endpoints`）  | ✅ 完成 |
| Phase 6  | 发布收尾（版本号 2.0.0、前端切 `/v3`、本地冒烟）         | ✅ 完成 |
| Phase 7  | 本地 `/v3` 契约对齐 v3 + 清理遗留/别名接口（48→37 个）   | ✅ 完成 |
| Phase 8  | 安全与逻辑审计修复 + 补测试（全量 100 个测试通过）       | ✅ 完成 |
| Phase 9  | 本地全卡片 UI 回归 + 修复豆瓣海报 + 更新 README          | ✅ 完成 |
| Phase 10 | 2.1.0：卡片收藏 + 来源健康度 + 聚合载荷瘦身（`listPer`） | ✅ 完成 |

## 已完成明细

### 依赖与骨架

- 新增依赖：`hono@^5.0.5`、`@hono/zod-openapi@^1.6.5`、`zod@^4.6.7`（保留 Oak 与原有依赖）
- 引入上游目录：`src/v3/**`（114 个文件）、`src/api-info.ts`、`src/skill-md.json`
- 新增 `src/middlewares/v3-bridge.ts`：把 `/v3/*` 请求剥离前缀后交给 `createV3App().fetch()`，响应写回 Oak
- 新增 `src/router-v3-local.ts`：48 个本地独有接口以 `/v3` 前缀复用 `/v2` 模块处理器
- 新增 `src/middlewares/v3-local-contract.ts`：去 `{ code, message, data }` 包装、`format`/`Accept` 协商、v3 错误体
- 新增 `src/middlewares/v2-deprecation.ts`：`/v2` 响应附带 `Deprecation` / `Sunset` / `Link` / `Warning` 头
- `src/config.ts`：补充 `groupLink` / `skill` / `skillsRepo` / `docs` 与 `V2_DEPRECATION`
- `src/router.ts`：新增 `GET /skill.md`（内容随 `src/skill-md.json` 同步）
- `src/middlewares/static-assets.ts`：放行 `/v3*` 与 `/skill.md`
- `src/middlewares/rate-limit.ts`：限流覆盖 `/v3`，429 使用 v3 错误体
- `src/force-update-guard.ts`：`resolveForceUpdate` 同时识别 `force-update`（v2）与 `forceUpdate`（v3 本地接口）

### 接口迁移

- 上游 v3 接口（50 个路径）：`/v3/60s`、`/v3/60s/rss`、`/v3/ai-news`、`/v3/answer`、`/v3/awesome-js`、
  `/v3/baidu/hot`、`/v3/baidu/tv`、`/v3/baike`、`/v3/bili`、`/v3/bing`、`/v3/changya`、`/v3/dongchedi`、
  `/v3/douban/{movie,tv,tv-global,show,show-global}`、`/v3/douyin`、`/v3/duanzi`、`/v3/epic`、`/v3/exchange-rate`、
  `/v3/fabing`、`/v3/fanyi`、`/v3/fuel-price`、`/v3/gold-price`、`/v3/hacker-news/{top,new,best}`、`/v3/history`、
  `/v3/hitokoto`、`/v3/ip`、`/v3/it-news`、`/v3/it-rank/{day,week,month}`、`/v3/kfc`、`/v3/luck`、`/v3/lyric`、
  `/v3/og`、`/v3/olympics`、`/v3/qrcode`、`/v3/quark`、`/v3/static/fanyi-langs`、`/v3/static/olympics-events`、
  `/v3/tieba`、`/v3/toutiao`、`/v3/weather`、`/v3/weibo`、`/v3/whois`、`/v3/zhihu`
- 文档端点：`/v3`（版本信息与接口清单）、`/v3/openapi.json`、`/v3/docs`、`/skill.md`
- 本地独有接口（Phase 3 时 48 个，Phase 7 清理后 37 个，均可在 `/v2` 找到同路径处理器）：
  热榜/聚合（`/v3/hot/aggregate`、`/v3/hupu`、`/v3/ifeng`、`/v3/juejin`、`/v3/51cto`、`/v3/36kr`、`/v3/nodeseek`、
  `/v3/v2ex`、`/v3/lowendtalk`、`/v3/sspai`、`/v3/huxiu`、`/v3/baidu/movie`、
  `/v3/apple-music`、`/v3/qq-music`、`/v3/ncm-rank/list`、`/v3/ncm-rank/:id`、`/v3/kuan`、`/v3/github-trending`、`/v3/world-news`）、
  工具/生活（`/v3/weather/local`、`/v3/bing/history`、`/v3/hash`、`/v3/google-translate`、`/v3/daily-eng`、
  `/v3/simkl-trending`、`/v3/health`、`/v3/password`、`/v3/password/check`）、
  日历/电影/趣味（`/v3/lunar`、`/v3/lunar/calendar`、`/v3/moyu`、`/v3/maoyan/all/movie`、`/v3/maoyan/showing`、
  `/v3/maoyan/coming`、`/v3/steam`、`/v3/dad-joke`、`/v3/geng`）
- 旧路径兼容：`/v2` 全部保持原路径与包装体不变；上游改名后的路径（如 `/baidu/teleplay`→`/baidu/tv`、
  `/douban/weekly/*`→`/douban/*`、`/it-news/rank`→`/it-rank/*`、`/today-in-history`→`/history`、
  `/fanyi/langs`→`/static/fanyi-langs`、`/olympics/events`→`/static/olympics-events`、
  `/weather/realtime`+`/weather/forecast`→`/weather`）只在 `/v3` 使用新路径

### 部署适配

- `src/edge-cache.ts`：`CACHEABLE_PATHS` 增加 `/v3` 白名单；查询参数允许 `format`/`limit`/`forceUpdate`；
  `inspectCacheablePayload` 支持 v3 裸数据（顶层数组、识别 `{ error }` 错误体与聚合 `partial`）；聚合路径判定兼容 v3；
  `normalizeCacheKey` 按 `format`/`Accept` 把 `/v3` 协商结果写成规范化 `format` 参数入键（防止 markdown/JSON 串味）
- `vercel.json`：新增 `/v3`、`/v3/(.*)`、`/skill.md` 重写规则（`vercel-api.ts` / `cloud-functions` / `cf-worker.ts` 共用 `src/app.ts`，无需改动）
- `wrangler.toml` 已含 `nodejs_compat`，上游 v3 依赖的 Node 内置模块在 Workers 可用

### 测试与脚本

- 新增 `test/v3.test.ts`（Phase 8 后共 28 个用例）：挂载、OpenAPI、文档、裸数据、格式协商、406/400/404/405 错误体、本地适配、
  本地契约对齐（camelCase 字段、`text` 参数与 POST body、必填参数、`limit`、`forceUpdate`、下线路由 404）、v2 弃用头与 405 包装体
- `scripts/verify-endpoints.ts`：改为校验前端引用的 `/v3` 路径是否都在 `/v3` 路由表（上游运行时路由 + 本地独有路由）中，
  并保留本地独有 `/v3` 接口与 `/v2` 路由表的一一对应校验；Phase 7 起额外校验
  `src/v3-local-meta.ts` 元数据与 `router-v3-local.ts` 路由一一对应
- `scripts/sync-version.ts`：兼容 `CACHE_VERSION` / `CACHE_NAME` 行尾无分号的写法

### 前端切换与发版（Phase 6）

- `public/app.js`：EPS 与全部直连请求切到 `/v3`（84 处），上游改名路径同步更新
  （`/today-in-history`→`/history`、`/baidu/tieba`→`/tieba`、`/it-news/rank`→`/it-rank/day`、
  `/douban/weekly/*`→`/douban/*`、`/baidu/teleplay`→`/baidu/tv`、`/fanyi/langs`→`/static/fanyi-langs`、
  `/weather/realtime`+`/weather/forecast`→`/weather`、`/exchange-rate` 带 `base=CNY`）；
  输入参数名对齐 v3（`baike.query`、`weather.location`、`fuel-price.location`、`qrcode.format=json`）
- 新增前端适配层：`parseV3Payload`（v3 裸数据/错误体 → 旧 `{ code, message, data }`）、
  `adaptV3Data` / `adaptV3Weather`（按卡片 id 把 v3 字段映射回渲染器认识的旧字段名），渲染函数零改动
- `public/wallpaper.html`：壁纸列表改走 `/v3/bing/history`；`public/sw.js`：Service Worker 同时绕过 `/v2/` 与 `/v3/`
- 版本号 `1.15.0` → `2.0.0`（`package.json`、README 徽章），`sync:version` 同步
  `CACHE_VERSION='v2.0.0'`、`CACHE_NAME='daily-hot-v2.0.0'`，`build:frontend` 重新生成 `public/dist` 哈希资源与 `dist/index.html`
- 本地冒烟（`pnpm start`）：前端 73 个 `/v3` 路径全部命中（需参数的接口返回 400 校验错误，其余 200）；
  `/v3/steam`、`/v3/fuel-price`、`/v3/qrcode?format=gif`、`/v3/hot/aggregate`、`/v3/weather/local`、`/v3/weibo` 正常；
  适配后的 v3 响应与 `/v2` 同源字段逐一比对无缺字段；`/v2/weibo` 仍返回弃用头
- 切换过程中补齐的本地补丁：
  - `src/router-v3-local.ts`：新增 `/v3/steam`（上游 v3 无 Steam 免费游戏，复用本地模块）
  - `src/v3/services/fuel-price.ts`：桌面源 `www.qiyoujiage.com` 在部分网络超时，改为先取移动版 `m.qiyoujiage.com`、失败回退桌面版，并兼容移动版 HTML 结构与「上涨/下跌」措辞
  - `src/middlewares/v3-local-contract.ts`：本地模块抛出的异常也收敛为 v3 错误体（`{ error: { code, message } }`），不再落回 v2 包装体

### 本地 `/v3` 契约对齐与遗留接口清理（Phase 7）

- 文档收录：新增 `src/v3-local-meta.ts`（37 条本地接口元数据：summary/tag/limit/query）与
  `src/v3-local-openapi.ts`（`mergeLocalOpenApi`），在 `src/v3/app.ts` 构建 OpenAPI 文档后合并，
  使 `/v3` 索引、`/v3/openapi.json`、`/v3/docs` 同时包含上游 50 个 + 本地 37 个 = 87 个路径；
  本地接口带 `本地扩展` 标签，按 v3 命名约定登记 `format` / `limit`（1-50）/ `forceUpdate` 与业务参数
- 请求契约（`src/middlewares/v3-local-contract.ts`）：
  - `limit`：仅对声明支持的接口校验，必须为 1-50 整数，非法值返回 `400 VALIDATION_ERROR`（含 `details[].path`）；
    合法值透传给模块，并在响应阶段对数组或 `{ list | topics | items }` 截断
  - `forceUpdate`：按 v3 `z.stringbool` 语义解析（`true/false/1/0/yes/no/on/off`），非法值返回 400；
    `src/force-update-guard.ts` 抽出 `parseBooleanParam` 并同步 `resolveForceUpdate`
  - 必填参数：按元数据在入口校验（`hash.text`、`google-translate.text`、`health.height/weight/gender/age`、
    `password/check.password`），缺失返回 `400 VALIDATION_ERROR` 而不是模块的 400 包装体
  - 参数别名（v3 名 → 模块旧名，旧名继续兼容）：`hash` `text→content`、`weather/local` `location→query`、
    `bing/history` `limit→n`、`ncm-rank/:id` `limit→size`、`password` `excludeSimilar/excludeAmbiguous→snake_case`
- 响应契约：本地接口 JSON 字段统一 snake_case → camelCase（`camelizeKeys`，如 `hot_value_desc→hotValueDesc`、
  `duration_desc→durationDesc`、`character_sets→characterSets`、`is_weekend→isWeekend`）；文本/Markdown 响应与错误体格式不变
- 清理遗留/别名接口（11 个，`/v2` 保持不变）：`/v3/reddit`、`/v3/rednote`、`/v3/color/random`、`/v3/color/palette`、
  `/v3/beta/kuan`、`/v3/beta/qq/profile`、`/v3/maoyan`、`/v3/maoyan/realtime/{movie,tv,web}`、`/v3/ncm-rank`；
  同步移除 `router-v3-local.ts` 中无用导入与 `src/edge-cache.ts` 中 `/v3/reddit`、`/v3/rednote` 缓存白名单条目
- 前端适配（`public/app.js`）：新增 `legacyKeys` 与 `LOCAL_V3_EP_IDS`（35 个本地卡片 id，`moyu` 本身已是 camelCase 不参与），
  在 `adaptV3Data` 入口、Hero 天气（`/v3/weather/local`）、万年历弹窗（`/v3/lunar`、`/v3/lunar/calendar`）、
  首页聚合（`/v3/hot/aggregate`）把 camelCase 字段还原为渲染器沿用的旧字段名，渲染器零改动；
  `public/wallpaper.html` 改读 `mainText` / `cover4k` / `coverPortrait`；重新执行 `build:frontend` 生成 `public/dist`
- 校验：`test/v3.test.ts` 24 个用例通过、`verify:endpoints`（87 路由 = 上游 50 + 本地 37，元数据 37 条一一对应）、
  `typecheck`、`lint`、`lint:eslint`、全量 93 个测试通过；本地冒烟验证 `/v3/hash?text=abc`、`/v3/password`、
  `/v3/lunar/calendar`、`/v3/weather/local?location=北京`、`/v3/bing/history?limit=2`、`/v3/ncm-rank/3778678?limit=2`、
  `/v3/hot/aggregate` 等返回 camelCase，下线路由返回 404

### 安全与逻辑审计修复（Phase 8）

- 边缘缓存：`inspectCacheablePayload` 允许 `/v3` 顶层 JSON 数组（热榜成功响应），避免全部 v3 榜单被判不可缓存并返回 `no-store`；
  `normalizeCacheKey(rawUrl, acceptHeader)` 按 `format` 参数或 `Accept` 协商结果写入规范化 `format` 入键，`cf-worker.ts` 传入 `Accept`，
  修复 markdown/JSON 共用缓存键导致的格式串味/缓存投毒
- CSP：`src/middlewares/cors.ts` 仅对 `/v3/docs` 放行 `https://cdn.jsdelivr.net`（Scalar 调试面板脚本），其余路径维持 `script-src 'self' 'unsafe-inline'`
- 本地 v3 契约（`src/middlewares/v3-local-contract.ts`）：非 2xx 纯文本响应（如 `/v3/lunar/calendar?year=1800`）统一收敛为 v3 错误体；
  空响应体的 405 等状态补齐 v3 错误体；5xx 包装体错误不再回显内部 message
- 405/404 兜底：`notFound` 改为在路由之前注册、按最终状态码补响应体（405 返回「请求方法不被支持」，不再出现 405 状态 + v2 404 文案）
- 参数与文档：`src/modules/hash.module.ts` 支持 v3 `text`（含 POST JSON body）；`v3-local-openapi.ts` 为 `/hash`、`/google-translate` 补 `post` 操作；
  `v3-bridge.ts` 转发非 GET/HEAD 请求体；`v2-deprecation.ts` 的 `Link` 改用相对 URL（不依赖 Host 头）
- 静态资源：`static-assets.ts` 补 `.webp`/`.woff2` 等 MIME（此前 `.webp` 以 `application/octet-stream` + `nosniff` 返回），304 响应保留 `Cache-Control`/`nosniff`
- 前端：`LOCAL_V3_EP_IDS` 补 `bdmovie`，修复 `/v3/baidu/movie` 的 `scoreDesc → score_desc` 映射缺失（百度电影榜热度角标）
- 测试：`test/edge-cache.test.ts` 补 v3 数组/错误体/partial 与 `Accept` 缓存键入键用例；`test/v3.test.ts` 补 POST `/v3/hash` body、
  纯文本错误收敛、405 v3 错误体、`/v3/docs` CSP、OpenAPI post、v2 405 用例；`test/routes-smoke.test.ts` 补 `.webp` MIME 与 304 用例；
  全量 100 个测试通过，`typecheck` / `lint` / `lint:eslint` / `verify:endpoints` 通过，`build:frontend` 已重建

### 本地全卡片 UI 回归（Phase 9）

- 本地启动（`PORT=4403 node node.ts`）后用 Playwright（系统 Chrome）遍历首页与 7 大分类（news / tech / ent / tools / life / fun / trans）
  共 95 个卡片定义：首页聚合 20 条正常；6 张分组卡（`maoyan-box` / `douban-week` / `baidu-week` / `simkl-hot` / `music-rank` / `free-games`）切换正常；
  11 个交互卡片（歌词 / 百科 / 健康 / 二维码 / 哈希 / OG / WHOIS / 密码 / 密码检测 / 翻译 / Google 翻译）查询后均有数据；无页面 JS 错误
- 修复回归：豆瓣海报 418 —— v2 的 `douban-weekly` 模块会生成 `cover_proxy: /img?url=...` 走同源代理绕过 Referer 防盗链，
  v3 只返回 `cover`；`public/app.js` 的 `adaptV3Data` 对豆瓣 5 个标签页补回 `cover_proxy`（仅对 `https://img*.doubanio.com/` 走 `/img?url=`），
  回归后 5 个标签页各 20 张海报全部加载成功；已重建 `public/dist` 并复跑全量测试（100/100）、`typecheck`、`lint`
- 修复猫眼「历史票房」标签 500：`piaofang.maoyan.com/i/globalBox/historyRank` 页面内联的 `var props = {...}` 是 JS 对象字面量，
  现含 `"utm_term":undefined` 等非法 JSON 字面量导致 `JSON.parse` 抛 `SyntaxError`；`maoyan.module.ts` 新增 `parseLooseJson`
  （跳过字符串字面量，仅把字符串外的 `undefined` / `NaN` / `±Infinity` 值替换为 `null`），`/v3/maoyan/all/movie` 与 `/v2/maoyan/all/movie` 恢复 200，
  前端「历史票房」标签正常展示 10 条；新增 `test/maoyan.test.ts`（3 例），全量 103 个测试通过
- 已确认的环境 / 数据类现象（非本次迁移回归，前端均优雅降级）：
  - `simkl-hot`：未配置 `TMDB_API_KEY` 时上游返回 503，卡片展示配置指引
  - 酷安 `image.coolapk.com` 与少数派 `cdn.sspai.com` 在当前网络被拦截 / 不可达，图片由 `onerror` 隐藏，卡片文本正常显示

### 卡片收藏 · 来源健康度 · 聚合载荷瘦身（Phase 10，版本 2.1.0）

- 收藏（纯前端，`public/app.js` + `public/style.css`）
  - 存储键 `dh:favs:v1`（独立于 `cache:${CACHE_VERSION}:*`，不随版本清理），内容为已收藏的卡片 id 数组（普通卡 `ep.id` / 分组卡 `group.id`），加载时过滤未知 id
  - 分类页每张卡片（`makeCard`）与分组卡（`makeGroupCard`）右上角 `.card-actions` 首位新增 `.btn-fav` 星标按钮（`aria-pressed`、`title` 收藏/取消收藏）；事件委托统一处理
  - 侧边栏底部新增「我的收藏」入口（`.sb-fav-btn`，带数量角标），支持 `#fav` 直达；`curCat === 'fav'` 视图复用分类页结构：分组卡收藏展开其全部成员条目，普通卡收藏按 `EPS` 顺序展示；无收藏时显示空状态引导
  - 视图内取消收藏会即时重渲染，其他视图仅 `syncFavUI()` 同步按钮/角标/标题计数；`refreshAll` / 滚动监听 / 子分类面板均兼容 `fav`
- 来源健康度（`src/modules/hot-aggregate.module.ts` + 前端首页）
  - `platforms[]` 新增 `status: 'ok' | 'pending' | 'failed'` 与 `updated_at`（该来源最近一次成功出数的时间，`null` 表示尚未成功过）；`count` 改为平台全量条数（不受 `listPer` 影响）
  - `#collectSources` 用 `runWithDataTs` 捕获每个平台实际数据时间戳；软截止未返回的平台记为 `pending`（`PENDING_SOURCE` 符号原因），超时/异常记为 `failed`；模块内 `lastSuccessAt` 记录各平台最近成功时间
  - 前端：筛选胶囊悬停、右侧九宫格标题显示 `平台 · 更新于 X / 本次未就绪，稍后刷新可补全 · 上次成功 X / 暂时不可用 · 上次成功 X`；单平台筛选顶部新增 `.hl-source-meta` 状态行（圆点绿/黄/红）
- 聚合载荷瘦身
  - `/v3/hot/aggregate` 新增查询参数 `listPer`（每个平台 `lists` 返回条数，1–30，默认 10；传 30 为全量），`src/v3-local-meta.ts` OpenAPI 已登记
  - 缓存键 `aggregateCacheKey(limit, per, listPer, only)`：多源且 `limit∈{20,30}`、`per=3`、`listPer∈{10,30}` → `hot:aggregate:default:${limit}:${per}:${listPer}`；单源 `listPer=30` → `hot:aggregate:src:${id}:${limit}:${per}:${listPer}`；其余不缓存（`test/aggregate.test.ts` 6 例覆盖）
  - 首屏请求改为 `?limit=20&per=3&listPer=10`（约 50 KB，原 ~120 KB）；单平台筛选发现 `lists` 少于 `platforms[].count` 时显示「展开全部 N 条」，点击后按需请求 `sources=<id>&limit=20&per=3&listPer=30`，用返回的完整榜单回写 `homeData`（保留原缓存时间戳）并更新筛选胶囊/九宫格
- 验证：`pnpm test` 105/105、`typecheck`、`lint`、`lint:eslint`、`verify:endpoints`、`build:frontend` 均通过；
  Playwright 本地回归 19 项通过（收藏增删/持久化/空状态/分组卡、健康度提示、展开全部请求与渲染、pending/failed 模拟），无页面 JS 错误
- 版本号升至 `2.1.0`（`pnpm run sync:version` 已同步 `CACHE_VERSION` / `CACHE_NAME` / `sw.js`），README 徽章与功能说明同步更新

## 发布前剩余

- [ ] 部署后线上冒烟：`/v3/openapi.json`、`/v3/weibo`、`/v3/60s`、`/v3/weather`、`/v3/hot/aggregate`、`/v3/qrcode?format=gif`、`/v3/steam`、`/v3/fuel-price?location=北京`
- [ ] 上游同步机制：后续按 `src/v3/**` 目录从 `upstream/main` 同步（本地对 `src/v3/services/weather.ts`、
      `src/v3/services/whois.ts` 做了类型/lint 微调，对 `src/v3/services/fuel-price.ts` 做了移动版回退补丁，同步时需保留）
- [ ] `git commit`（当前所有改动仍在 `feat/v3` 工作区，未提交）

## 使用示例

```bash
# 默认 JSON（直接返回业务数据）
curl "http://localhost:4399/v3/weibo?limit=5"

# 纯文本 / Markdown / Accept 协商
curl "http://localhost:4399/v3/60s?format=text"
curl -H "Accept: text/markdown" "http://localhost:4399/v3/weibo"

# 图片格式（60s / 二维码）
curl "http://localhost:4399/v3/60s?format=image" -o 60s.png
curl "http://localhost:4399/v3/qrcode?text=hello&format=gif" -o qr.gif

# 强制刷新缓存（v3 命名）
curl "http://localhost:4399/v3/weibo?forceUpdate=1"

# 错误体
curl "http://localhost:4399/v3/weibo?limit=999"
# => 400 {"error":{"code":"VALIDATION_ERROR","message":"请求参数校验失败","details":[...]}}
```
