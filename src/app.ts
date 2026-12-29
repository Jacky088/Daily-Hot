import { Application } from '@oak/oak/application'

import { appRouter, rootRouter } from './router.ts'
import { v3LocalRouter } from './router-v3-local.ts'

import { cors } from './middlewares/cors.ts'
import { notFound } from './middlewares/not-found.ts'
import { favicon } from './middlewares/favicon.ts'
import { debug } from './middlewares/debug.ts'
import { blacklist } from './middlewares/blacklist.ts'
import { rateLimit } from './middlewares/rate-limit.ts'
import { encoding } from './middlewares/encoding.ts'
import { forceUpdate } from './middlewares/force-update.ts'
import { dataUpdated } from './middlewares/data-updated.ts'
import { handleGlobalError } from './middlewares/handle-global-error.ts'
import { staticAssets } from './middlewares/static-assets.ts'
import { v3Bridge } from './middlewares/v3-bridge.ts'
import { v3LocalContract } from './middlewares/v3-local-contract.ts'
import { v2Deprecation } from './middlewares/v2-deprecation.ts'

export const app = new Application()

app.use(handleGlobalError())
// forceUpdate 需在业务路由前注册，它把标志写入 AsyncLocalStorage 供缓存层读取
app.use(blacklist(), debug(), cors(), favicon(), encoding(), forceUpdate(), dataUpdated(), rateLimit())

// /v3：上游 Hono v5 子应用（与 /v2 双轨并行），必须在静态资源与 /v2 路由之前
app.use(v3Bridge())

app.use(staticAssets())

// 兜底 404/405：需在路由之前注册，等路由与 allowedMethods 跑完后再按最终状态码补响应体
app.use(notFound())

app.use(rootRouter.routes(), rootRouter.allowedMethods())
// /v3 本地独有接口：复用 /v2 模块处理器 + v3 契约转换
app.use(v3LocalContract(), v3LocalRouter.routes(), v3LocalRouter.allowedMethods())
// /v2 兼容层：保留现有能力，响应附带弃用提示头
app.use(v2Deprecation(), appRouter.routes(), appRouter.allowedMethods())
