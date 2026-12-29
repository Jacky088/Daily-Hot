import { app } from './src/app.ts'
import { setRuntimeEnv } from './src/runtime-env.ts'
import {
  clientCacheControl,
  EDGE_CACHE_HEADER,
  EDGE_PARTIAL_HEADER,
  EDGE_STORED_AT_HEADER,
  evaluateFreshness,
  FORCE_CACHE_CONTROL,
  freshWindowMs,
  inspectCacheablePayload,
  isCacheableMethod,
  isCacheablePath,
  isForceUpdateRequest,
  normalizeCacheKey,
  STALE_CACHE_CONTROL,
  storedCacheControl,
} from './src/edge-cache.ts'

// Cloudflare Workers 入口：把 env 灌进 runtime-env（供 config / WEIBO_COOKIE /
// BLACKLIST_IPS 等读取），再交给 Oak 处理。之前直读 process.env，线上改环境
// 变量不会生效——现在以这里传入的 env 为准。
//
// 首页走 dist 构建版：资产层默认会把 / 解析成源码版 /index.html（引用未压缩的
// /app.js），Node/Docker 那边由 static-assets 中间件优先 dist，Worker 侧拿不到
// 文件系统做同样的判断。这里用 ASSETS 绑定把两个入口路径（wrangler.toml 的
// run_worker_first 只拦这两个，其余静态文件仍由资产层直接服务、不过 Worker）
// 转发到 /dist/index.html（引用 hash 产物，压缩 + immutable 长缓存）；dist 未构建时
// （404）回退 Oak，保证站点永远有入口。
//
// 热榜 API 走 Cache API 边缘共享缓存（策略见 src/edge-cache.ts）：
// - 同一机房内跨 isolate 共享，命中时不进 Oak、不打上游
// - 新鲜期内直接 HIT；过期但在 stale 窗口内返回 STALE 并用 ctx.waitUntil 后台刷新
// - force-update 绕过缓存回源（保留参数给 Oak 的 forceUpdate 中间件），成功结果写回缓存
// - Cache API 内容只在单机房内共享、不跨机房复制；跨机房/二级边缘由响应头交给上层缓存
type AssetsBinding = { fetch: (req: Request | URL) => Promise<Response> }
type ExecutionContextLike = { waitUntil: (promise: Promise<unknown>) => void }
type EdgeCache = {
  match: (key: string) => Promise<Response | undefined>
  put: (key: string, response: Response) => Promise<void>
}

const ENTRY_PATHS = new Set(['/', '/index.html'])

// isolate 内后台刷新单飞：同一规范化键的 STALE 并发请求只触发一次回源
const backgroundRefreshes = new Map<string, Promise<void>>()

function getEdgeCache(): EdgeCache | null {
  try {
    const caches = (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches
    return caches && caches.default ? caches.default : null
  } catch {
    return null
  }
}

function fetchApp(request: Request): Promise<Response> {
  return (app.fetch as (req: Request) => Promise<Response>)(request)
}

async function putCached(
  cache: EdgeCache,
  key: string,
  origin: Response,
  bytes: ArrayBuffer,
  partial: boolean,
): Promise<void> {
  try {
    // 存储副本用长 TTL + 内部时间戳头；对外的 Cache-Control / X-Edge-Cache 在返回前重写
    const headers = new Headers(origin.headers)
    headers.delete(EDGE_CACHE_HEADER)
    headers.delete(EDGE_STORED_AT_HEADER)
    headers.delete(EDGE_PARTIAL_HEADER)
    headers.set('Cache-Control', storedCacheControl())
    headers.set(EDGE_STORED_AT_HEADER, String(Date.now()))
    headers.set(EDGE_PARTIAL_HEADER, partial ? '1' : '0')
    const stored = new Response(bytes.slice(0), {
      status: origin.status,
      statusText: origin.statusText,
      headers,
    })
    await cache.put(key, stored)
  } catch {
    // Cache API 不可用/超出配额时静默降级，不影响正常响应
  }
}

function buildClientResponse(
  sourceHeaders: Headers,
  body: BodyInit | null,
  status: number,
  statusText: string,
  cacheState: 'HIT' | 'STALE' | 'MISS',
  cacheControl: string,
): Response {
  const headers = new Headers(sourceHeaders)
  headers.delete(EDGE_STORED_AT_HEADER)
  headers.delete(EDGE_PARTIAL_HEADER)
  headers.set(EDGE_CACHE_HEADER, cacheState)
  headers.set('Cache-Control', cacheControl)
  return new Response(body, { status, statusText, headers })
}

/**
 * 读取回源响应以判断是否可缓存。
 * 仅 HTTP 200、无 Set-Cookie、响应体校验通过的响应返回 cacheable=true 与字节内容；
 * 状态非 200 或带 Set-Cookie 时不读取 body（调用方直接返回原始响应）。
 */
async function readOriginForCache(
  origin: Response,
  pathname: string,
): Promise<{ cacheable: boolean; bytes: ArrayBuffer | null; partial: boolean }> {
  if (origin.status !== 200 || origin.headers.has('set-cookie')) {
    return { cacheable: false, bytes: null, partial: false }
  }
  const contentType = origin.headers.get('content-type') || ''
  const bytes = await origin.arrayBuffer()
  const info = inspectCacheablePayload(pathname, contentType, new Uint8Array(bytes))
  return { cacheable: info.valid, bytes, partial: info.partial }
}

function refreshInBackground(key: string, pathname: string, request: Request, cache: EdgeCache): Promise<void> {
  const inflight = backgroundRefreshes.get(key)
  if (inflight) return inflight

  const task = (async () => {
    try {
      // 使用归一化键对应的规范 URL 回源（已去掉 utm / force-update），直接调用 Oak 应用
      const headers = new Headers(request.headers)
      headers.delete('if-none-match')
      headers.delete('if-modified-since')
      headers.delete('cache-control')
      const canonical = new Request(key, { method: 'GET', headers })
      const origin = await fetchApp(canonical)
      const prepared = await readOriginForCache(origin, pathname)
      if (prepared.cacheable && prepared.bytes) {
        await putCached(cache, key, origin, prepared.bytes, prepared.partial)
      }
    } catch {
      // 后台刷新失败时保留旧缓存，等待下次请求重试
    }
  })()

  backgroundRefreshes.set(key, task)
  const cleanup = () => {
    if (backgroundRefreshes.get(key) === task) backgroundRefreshes.delete(key)
  }
  task.then(cleanup, cleanup)
  return task
}

async function handleForceUpdate(request: Request, pathname: string, key: string, cache: EdgeCache): Promise<Response> {
  // 必须用原始请求回源：保留 force-update 供 Oak 的 forceUpdate 中间件绕过内存缓存
  const origin = await fetchApp(request)
  const prepared = await readOriginForCache(origin, pathname)
  if (!prepared.bytes) return origin
  if (!prepared.cacheable) {
    return buildClientResponse(
      origin.headers,
      prepared.bytes.slice(0),
      origin.status,
      origin.statusText,
      'MISS',
      FORCE_CACHE_CONTROL,
    )
  }
  await putCached(cache, key, origin, prepared.bytes, prepared.partial)
  return buildClientResponse(
    origin.headers,
    prepared.bytes.slice(0),
    origin.status,
    origin.statusText,
    'MISS',
    FORCE_CACHE_CONTROL,
  )
}

async function handleCacheableRequest(
  request: Request,
  pathname: string,
  key: string,
  cache: EdgeCache,
  ctx?: ExecutionContextLike,
): Promise<Response> {
  let cached: Response | undefined
  try {
    cached = await cache.match(key)
  } catch {
    cached = undefined
  }

  if (cached) {
    const storedAt = Number(cached.headers.get(EDGE_STORED_AT_HEADER))
    const partial = cached.headers.get(EDGE_PARTIAL_HEADER) === '1'
    const state = evaluateFreshness(storedAt, Date.now(), freshWindowMs(pathname, partial))
    if (state === 'hit') {
      return buildClientResponse(
        cached.headers,
        cached.body,
        cached.status,
        cached.statusText,
        'HIT',
        clientCacheControl(pathname, partial),
      )
    }
    if (state === 'stale') {
      const refresh = refreshInBackground(key, pathname, request, cache)
      if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(refresh)
      else refresh.catch(() => {})
      return buildClientResponse(
        cached.headers,
        cached.body,
        cached.status,
        cached.statusText,
        'STALE',
        STALE_CACHE_CONTROL,
      )
    }
    // 超过 STALE_TTL_MS：视为未命中，落回同步回源覆盖旧条目
  }

  const origin = await fetchApp(request)
  const prepared = await readOriginForCache(origin, pathname)
  if (!prepared.bytes) return origin
  if (!prepared.cacheable) {
    return buildClientResponse(
      origin.headers,
      prepared.bytes.slice(0),
      origin.status,
      origin.statusText,
      'MISS',
      'no-store',
    )
  }
  await putCached(cache, key, origin, prepared.bytes, prepared.partial)
  return buildClientResponse(
    origin.headers,
    prepared.bytes.slice(0),
    origin.status,
    origin.statusText,
    'MISS',
    clientCacheControl(pathname, prepared.partial),
  )
}

export default {
  fetch: async (request: Request, env: Record<string, string>, ctx?: ExecutionContextLike) => {
    setRuntimeEnv(env || {})
    const url = new URL(request.url)
    const assets = (env as { ASSETS?: AssetsBinding }).ASSETS
    if (assets && ENTRY_PATHS.has(url.pathname)) {
      const dist = await assets.fetch(new URL('/dist/index.html', url.origin))
      if (dist.status !== 404) return dist
    }

    if (isCacheableMethod(request.method) && isCacheablePath(url.pathname)) {
      // Accept 参与 /v3 内容协商，必须一并交给键归一化，避免 markdown/JSON 共用同一份缓存
      const key = normalizeCacheKey(request.url, request.headers.get('accept'))
      const cache = getEdgeCache()
      if (key && cache) {
        if (isForceUpdateRequest(url)) {
          return handleForceUpdate(request, url.pathname, key, cache)
        }
        return handleCacheableRequest(request, url.pathname, key, cache, ctx)
      }
    }

    return fetchApp(request)
  },
}
