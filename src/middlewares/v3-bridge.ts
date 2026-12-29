// v3 桥接层：把上游 v3（Hono v5 + @hono/zod-openapi）子应用挂到本地 Oak 应用上。
//
// 设计取舍：
//   - 本地 /v2 及前端、中间件、边缘缓存等全部保持原样，零改动；
//   - 上游 v3 目录（src/v3/**）原样引入，后续可整目录从 upstream/main 同步；
//   - 请求进入 Oak 中间件链后，/v3/* 在这里转成标准 Fetch Request 交给 Hono，
//     再把 Hono 的 Response 写回 Oak 上下文，两套框架互不侵入。
import { createV3App } from '../v3/app.ts'
import { isLocalV3Path } from '../router-v3-local.ts'

import type { Middleware } from '@oak/oak'

type V3App = ReturnType<typeof createV3App>

let v3App: V3App | null = null

/** 延迟到首个 /v3 请求再构建 Hono 应用，避免拖慢 /v2 与首页启动 */
function getV3App(): V3App {
  return (v3App ||= createV3App())
}

export function isV3Path(pathname: string): boolean {
  return pathname === '/v3' || pathname.startsWith('/v3/')
}

export function v3Bridge(): Middleware {
  return async (ctx, next) => {
    // 本地独有接口（上游 v3 没有）交给 v3LocalContract + v3LocalRouter 处理
    if (!isV3Path(ctx.request.url.pathname) || isLocalV3Path(ctx.request.url.pathname)) {
      await next()
      return
    }

    const method = ctx.request.method
    // createV3App() 内部路由是相对 /v3 的（上游用 app.route('/v3', createV3App()) 挂载），
    // 这里剥掉 /v3 前缀再交给 Hono，等价于上游的挂载方式
    const url = new URL(ctx.request.url)
    url.pathname = url.pathname.slice('/v3'.length) || '/'
    // 非 GET/HEAD 请求一并转发请求体（当前上游 v3 均为 GET，避免以后新增 POST 时静默丢体）
    let body: ArrayBuffer | undefined
    if (method !== 'GET' && method !== 'HEAD') {
      const buffer = await ctx.request.body.arrayBuffer()
      if (buffer.byteLength > 0) body = buffer
    }
    const request = new Request(url, {
      method,
      headers: ctx.request.headers,
      body,
    })

    const response = await getV3App().fetch(request)

    ctx.response.status = response.status
    response.headers.forEach((value, key) => {
      ctx.response.headers.set(key, value)
    })

    if (method === 'HEAD' || !response.body) {
      ctx.response.body = null
      return
    }

    // 一次性读成字节：v3 响应包含 JSON / 文本 / PNG / GIF，统一走二进制最稳妥
    ctx.response.body = new Uint8Array(await response.arrayBuffer())
  }
}
