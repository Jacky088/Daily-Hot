import { Common } from '../common.ts'

import type { Middleware } from '@oak/oak'

/**
 * 兜底 404 / 405 响应。
 * 必须注册在路由之前：它先 await next() 让路由与 allowedMethods 处理完请求，
 * 仅在响应体仍为空时按最终状态码补齐（否则 allowedMethods 在回程把 404 改成 405 时，
 * 会留下「405 状态 + 404 文案」或空响应体）。
 */
export function notFound(): Middleware {
  return async (ctx, next) => {
    await next()

    if (ctx.response.body != null) return

    const status = ctx.response.status
    if (status === 405) {
      ctx.response.body = Common.buildJson(null, 405, '请求方法不被支持')
      return
    }
    if (status !== 404) return

    ctx.response.status = 404
    ctx.response.body = Common.buildJson(
      null,
      404,
      `404, 接口被吃掉了，请检查！接口需要在 Base URL 后面带上版本号，如 /v3/60s 或 /v2/60s`,
    )
  }
}
