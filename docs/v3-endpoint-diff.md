# 上游 v3 接口增减对比（对照本地项目已用接口）

> 对比基线：上游 `vikiboss/60s` v2.54.0（merge base `46225c0`）→ v3.0.1（`upstream/main`）。
> 本地项目：`Daily-Hot`（`feat/v3` 分支，v2.0.0）。统计口径：路径去重后的接口数。

## 总览

| 口径                           | 数量 | 说明                                                                                               |
| ------------------------------ | ---- | -------------------------------------------------------------------------------------------------- |
| 上游 v2 接口                   | 76   | 含 7 个「兼容保留」别名（`/exchange_rate`、`/today_in_history` 等）                                |
| 上游 v3 接口                   | 50   | 见 `/v3/openapi.json`，另有 `/v3/docs`、`/skill.md` 等文档端点                                     |
| 本地 v3 接口（合计 87）        | 87   | 上游 v3 50 个 + 本地独有 37 个（上游 v2 下线后本地保留 10 + 本地新增 27；已清理 11 个遗留/别名）   |
| 前端面板正在使用的上游 v3 接口 | 40   | 另有 1 个内部直连 `/v3/static/fanyi-langs`（翻译语言列表）                                         |
| 前端面板正在使用的本地 v3 接口 | 33   | 面板 EPS 的 73 个路径 = 上游 40 + 本地 33；另有 4 个内部直连（聚合/壁纸历史/Hero 天气/音乐榜清单） |

---

## 一、v3 新提供的接口

### 1. 真正新增的功能（v2 没有）

| v3 路径             | 说明                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `/v3/it-rank/week`  | IT 之家周榜（v2 只有 `/it-news/rank` 日榜）                                                                                          |
| `/v3/it-rank/month` | IT 之家月榜（v2 只有 `/it-news/rank` 日榜）                                                                                          |
| `/v3/weather`       | 语义升级：v2 中只是实时天气的兼容别名，v3 变为「实时天气 + 逐日/逐小时预报」统一接口，取代 `/weather/realtime` + `/weather/forecast` |

> 此外 v3 新增统一能力（非新路径）：`limit` 条数控制、`forceUpdate` 强制刷新、`format`/`Accept` 格式协商（json/text/markdown/图片）、
> `{ error: { code, message, details } }` 错误体、`/v3/openapi.json`、`/v3/docs`、`/skill.md`。

### 2. 改名后的新路径（功能 v2 已有）

| v3 新路径                    | v2 旧路径                     | 说明           |
| ---------------------------- | ----------------------------- | -------------- |
| `/v3/baidu/tv`               | `/baidu/teleplay`             | 百度电视剧榜   |
| `/v3/tieba`                  | `/baidu/tieba`                | 贴吧热议       |
| `/v3/history`                | `/today-in-history`           | 历史上的今天   |
| `/v3/static/fanyi-langs`     | `/fanyi/langs`                | 翻译语言列表   |
| `/v3/static/olympics-events` | `/olympics/events`            | 奥运赛事列表   |
| `/v3/it-rank/day`            | `/it-news/rank`               | IT 之家日榜    |
| `/v3/douban/movie`           | `/douban/weekly/movie`        | 豆瓣电影周榜   |
| `/v3/douban/tv`              | `/douban/weekly/tv_chinese`   | 豆瓣华语剧集榜 |
| `/v3/douban/tv-global`       | `/douban/weekly/tv_global`    | 豆瓣全球剧集榜 |
| `/v3/douban/show`            | `/douban/weekly/show_chinese` | 豆瓣华语综艺榜 |
| `/v3/douban/show-global`     | `/douban/weekly/show_global`  | 豆瓣全球综艺榜 |

---

## 二、v3 撤掉的接口

### 1. 被新路径替代（旧路径不再提供，11 个）

`/baidu/teleplay`、`/baidu/tieba`、`/douban/weekly/{movie,tv_chinese,tv_global,show_chinese,show_global}`、
`/fanyi/langs`、`/it-news/rank`、`/olympics/events`、`/today-in-history`、`/weather/realtime`、`/weather/forecast`
（对应新路径见上表）。

### 2. 兼容别名清理（v2 标注「未来大版本移除」）

| v2 别名                | v3 情况                                                       |
| ---------------------- | ------------------------------------------------------------- |
| `/exchange_rate`       | 移除（保留 `/exchange-rate`）                                 |
| `/today_in_history`    | 移除（改为 `/history`）                                       |
| `/baidu/realtime`      | 移除（保留 `/baidu/hot`）                                     |
| `/color`               | 移除（上游 v3 连 `/color/random`、`/color/palette` 一并下线） |
| `/weather`             | 保留但语义变为统一天气接口（见上）                            |
| `/maoyan`、`/ncm-rank` | 上游 v3 无此模块；本地 v3 也已清理这两个别名（`/v2` 仍保留）  |

### 3. 上游 v3 整体下线的模块（20 个接口）

`/dad-joke`、`/hash`、`/health`、`/lunar`、`/moyu`、`/maoyan/all/movie`、`/maoyan/realtime/{movie,tv,web}`、
`/ncm-rank/list`、`/ncm-rank/:id`、`/password`、`/password/check`、`/rednote`、`/color/random`、`/color/palette`、
`/beta/kuan`、`/beta/qq/profile`

> 这些接口本地项目通过 `src/router-v3-local.ts` 复用原模块，在 `/v3` 下继续可用（见第三节）；
> 其中 `/maoyan/realtime/{movie,tv,web}`、`/maoyan`、`/ncm-rank`、`/rednote`、`/color/random`、`/color/palette`、
> `/beta/kuan`、`/beta/qq/profile` 已在本地 v3 清理（`/v2` 保持不变）。
> 上游 v2 中另有 `/chemical`（本地 fork 从未接入）与 `/slacking-calendar`（上游本就注释未启用），v3 同样没有。

---

## 三、与项目已使用接口的对比

### 1. 面板正在使用的上游 v3 接口（40 个）

| 卡片 id            | 名称             | v3 路径                  | v2 原路径                     | 变化 |
| ------------------ | ---------------- | ------------------------ | ----------------------------- | ---- |
| 60s                | 60秒读懂世界     | `/v3/60s`                | `/60s`                        | 同名 |
| history            | 历史上的今天     | `/v3/history`            | `/today-in-history`           | 改名 |
| weibo              | 微博热搜         | `/v3/weibo`              | `/weibo`                      | 同名 |
| zhihu              | 知乎热榜         | `/v3/zhihu`              | `/zhihu`                      | 同名 |
| bili               | B站热门          | `/v3/bili`               | `/bili`                       | 同名 |
| douyin             | 抖音热点         | `/v3/douyin`             | `/douyin`                     | 同名 |
| toutiao            | 今日头条         | `/v3/toutiao`            | `/toutiao`                    | 同名 |
| bdhot              | 百度热搜         | `/v3/baidu/hot`          | `/baidu/hot`                  | 同名 |
| bdtieba            | 百度贴吧热议     | `/v3/tieba`              | `/baidu/tieba`                | 改名 |
| quark              | 夸克每日资讯     | `/v3/quark`              | `/quark`                      | 同名 |
| dongchedi          | 汽车热榜         | `/v3/dongchedi`          | `/dongchedi`                  | 同名 |
| hn                 | Hacker News      | `/v3/hacker-news/top`    | `/hacker-news/top`            | 同名 |
| itnews             | IT资讯           | `/v3/it-news`            | `/it-news`                    | 同名 |
| itrank             | IT之家热榜       | `/v3/it-rank/day`        | `/it-news/rank`               | 改名 |
| douban             | 豆瓣电影周榜     | `/v3/douban/movie`       | `/douban/weekly/movie`        | 改名 |
| douban-tv-cn       | 豆瓣华语剧集周榜 | `/v3/douban/tv`          | `/douban/weekly/tv_chinese`   | 改名 |
| douban-tv-global   | 豆瓣全球剧集周榜 | `/v3/douban/tv-global`   | `/douban/weekly/tv_global`    | 改名 |
| douban-show-cn     | 豆瓣华语综艺周榜 | `/v3/douban/show`        | `/douban/weekly/show_chinese` | 改名 |
| douban-show-global | 豆瓣全球综艺周榜 | `/v3/douban/show-global` | `/douban/weekly/show_global`  | 改名 |
| bdtv               | 百度电视剧榜     | `/v3/baidu/tv`           | `/baidu/teleplay`             | 改名 |
| epic               | Epic免费游戏     | `/v3/epic`               | `/epic`                       | 同名 |
| lyric              | 歌词搜索         | `/v3/lyric`              | `/lyric`                      | 同名 |
| changya            | 唱鸭             | `/v3/changya`            | `/changya`                    | 同名 |
| baike              | 百度百科         | `/v3/baike`              | `/baike`                      | 同名 |
| qr                 | 二维码生成       | `/v3/qrcode`             | `/qrcode`                     | 同名 |
| og                 | 网页OG信息       | `/v3/og`                 | `/og`                         | 同名 |
| ip                 | IP查询           | `/v3/ip`                 | `/ip`                         | 同名 |
| whois              | WHOIS查询        | `/v3/whois`              | `/whois`                      | 同名 |
| wnow               | 实时天气         | `/v3/weather`            | `/weather/realtime`           | 合并 |
| wfc                | 天气预报         | `/v3/weather`            | `/weather/forecast`           | 合并 |
| exrate             | 汇率             | `/v3/exchange-rate`      | `/exchange-rate`              | 同名 |
| fuel               | 油价             | `/v3/fuel-price`         | `/fuel-price`                 | 同名 |
| gold               | 金价             | `/v3/gold-price`         | `/gold-price`                 | 同名 |
| duanzi             | 随机段子         | `/v3/duanzi`             | `/duanzi`                     | 同名 |
| hitokoto           | 一言             | `/v3/hitokoto`           | `/hitokoto`                   | 同名 |
| kfc                | KFC疯狂星期四    | `/v3/kfc`                | `/kfc`                        | 同名 |
| fabing             | 发病文案         | `/v3/fabing`             | `/fabing`                     | 同名 |
| answer             | 答案之书         | `/v3/answer`             | `/answer`                     | 同名 |
| awjs               | JS题目           | `/v3/awesome-js`         | `/awesome-js`                 | 同名 |
| bing               | 必应壁纸         | `/v3/bing`               | `/bing`                       | 同名 |
| fanyi              | 有道翻译         | `/v3/fanyi`              | `/fanyi`                      | 同名 |

内部直连：`/v3/static/fanyi-langs`（翻译语言列表，v2 为 `/fanyi/langs`，改名）。

### 2. 上游 v3 有、但项目未接入的接口（9 个，可考虑补充）

| v3 路径                      | 说明         | 备注                                 |
| ---------------------------- | ------------ | ------------------------------------ |
| `/v3/ai-news`                | AI 资讯快报  | v2 就有，面板未接                    |
| `/v3/60s/rss`                | 60s RSS      | v2 就有，面板未接                    |
| `/v3/hacker-news/new`        | HN 最新文章  | 面板只用了 `top`                     |
| `/v3/hacker-news/best`       | HN 最佳文章  | 面板只用了 `top`                     |
| `/v3/it-rank/week`           | IT 之家周榜  | **v3 新增**                          |
| `/v3/it-rank/month`          | IT 之家月榜  | **v3 新增**                          |
| `/v3/olympics`               | 奥运会奖牌榜 | 面板未接                             |
| `/v3/static/olympics-events` | 奥运赛事列表 | 面板未接                             |
| `/v3/luck`                   | 今日运势     | 面板入口已注释隐藏（EPS 中保留注释） |

### 3. 上游 v3 已下线、但项目用本地 v3 路由保留的接口（10 个）

面板在用：`/v3/dad-joke`、`/v3/hash`、`/v3/health`、`/v3/lunar`、`/v3/moyu`、`/v3/maoyan/all/movie`、
`/v3/ncm-rank/:id`、`/v3/password`、`/v3/password/check`。
本地路由保留且前端内部直连：`/v3/ncm-rank/list`（网易云音乐榜清单）。
已清理（`/v2` 仍保留）：`/v3/rednote`、`/v3/color/random`、`/v3/color/palette`、`/v3/maoyan`、
`/v3/maoyan/realtime/{movie,tv,web}`、`/v3/ncm-rank`、`/v3/beta/kuan`、`/v3/beta/qq/profile`。

### 4. 项目自有接口（上游 v2 / v3 都没有，27 个）

`/v3/hot/aggregate`、`/v3/hupu`、`/v3/ifeng`、`/v3/juejin`、`/v3/51cto`、`/v3/36kr`、`/v3/nodeseek`、`/v3/v2ex`、
`/v3/lowendtalk`、`/v3/sspai`、`/v3/huxiu`、`/v3/world-news`、`/v3/github-trending`、`/v3/baidu/movie`、
`/v3/apple-music`、`/v3/qq-music`、`/v3/kuan`、`/v3/steam`、`/v3/maoyan/showing`、`/v3/maoyan/coming`、
`/v3/simkl-trending`、`/v3/weather/local`、`/v3/bing/history`、`/v3/lunar/calendar`、`/v3/daily-eng`、`/v3/geng`、
`/v3/google-translate`

---

## 结论

1. **v3 真正新增的接口只有 2 个**：`/v3/it-rank/week`、`/v3/it-rank/month`；其余「新路径」都是改名，`/weather` 是合并升级。
2. **v3 大幅收缩了上游职责**：从 76 个接口降到 50 个，下线了 20 个工具/生活/趣味模块（lunar、moyu、maoyan、ncm、password、hash、health、dad-joke、color、rednote、beta 等），这些模块现在由本地项目自己维护（`router-v3-local.ts`）；本地已清理 11 个遗留/别名路由，保留 37 个本地独有接口并统一对齐 v3 契约（camelCase 字段、`limit`、`forceUpdate`、`text`/`location` 参数命名、OpenAPI 收录）。
3. **项目已用的 41 个上游接口全部有 v3 对应**：30 个同名直接可用、10 个改名/合并已在前端切好、1 个内部直连（`static/fanyi-langs`）已切好；无「用了但被撤掉且无替代」的接口。
4. **可补的空白**：`/v3/it-rank/week`、`/v3/it-rank/month`、`/v3/hacker-news/new|best`、`/v3/olympics*`、`/v3/ai-news`、`/v3/60s/rss` 目前未接入面板。
