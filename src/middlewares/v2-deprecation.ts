import { V2_DEPRECATION } from '../config.ts'

import type { Middleware } from '@oak/oak'

// /v2 弃用提示响应头（与上游 v3 的 v2 兼容层保持一致）：
// 让调用方在响应里就能看到迁移截止时间与迁移入口。
export function v2Deprecation(): Middleware {
  return async (ctx, next) => {
    if (!ctx.request.url.pathname.startsWith('/v2')) {
      await next()
      return
    }

    await next()

    // 使用相对 URL，避免从请求 Host / X-Forwarded-Host 拼接绝对地址
    ctx.response.headers.set('Deprecation', 'true')
    ctx.response.headers.set('Sunset', V2_DEPRECATION.sunset)
    ctx.response.headers.set('Link', `</v3>; rel="successor-version", </skill.md>; rel="describedby"`)
    ctx.response.headers.set('Warning', V2_DEPRECATION.warning)
  }
}
