/**
 * Cloudflare Worker 边缘缓存（Cache API）共享策略。
 *
 * 设计要点：
 * ① 白名单：只缓存聚合与公开热榜/榜单接口；weather/local、ip 这类依赖访客
 *    IP 或个性化上下文的接口绝不进入共享缓存。
 * ② 键归一化：去掉跟踪参数与 force-update，保留 encoding 等语义参数，参数排序
 *    生成稳定键；不把请求 Origin 放进键——现有 CORS 固定回 `*`，所有来源共享
 *    同一份响应，把 Origin 入键只会碎片化缓存并被伪造头污染。
 * ③ 新鲜度：常规 120s 内 HIT；聚合结果 partial（有平台缺席）时缩短到 15s；
 *    超过新鲜期但在 720s 内返回 STALE 并后台刷新；超过 720s 视为过期回源。
 *
 * 说明：Cloudflare Cache API 的 cache.put/cache.match 不支持
 * stale-while-revalidate，且内容只在单机房（colo）内共享、不跨机房复制。
 * 因此写进 Cache API 的副本使用 720s 长 TTL + 存储时间戳，由 Worker 自己判定
 * HIT/STALE，并在返回给客户端时重写对外 Cache-Control。
 */

import { selectMediaType } from './v3/lib/negotiate.ts'

/** 常规响应新鲜期：120s 内直接命中 */
export const FRESH_TTL_MS = 120_000
/** 聚合 partial 结果新鲜期：避免缺平台的旧结果被钉住两分钟 */
export const PARTIAL_FRESH_TTL_MS = 15_000
/** Cache API 内条目的最长保留时间（也是 stale 窗口上限） */
export const STALE_TTL_MS = 720_000

export const CLIENT_MAX_AGE_SECONDS = 30
export const STORED_MAX_AGE_SECONDS = Math.floor(STALE_TTL_MS / 1000)
/** partial 结果在客户端/二级缓存的总窗口缩短为 120s（15s 新鲜 + 105s SWR） */
const PARTIAL_STALE_WINDOW_SECONDS = FRESH_TTL_MS / 1000
const STALE_WINDOW_SECONDS = Math.floor((STALE_TTL_MS - FRESH_TTL_MS) / 1000)

export const EDGE_CACHE_HEADER = 'X-Edge-Cache'
export const EDGE_STORED_AT_HEADER = 'X-Edge-Stored-At'
export const EDGE_PARTIAL_HEADER = 'X-Edge-Partial'
export const AGGREGATE_PATH = '/v2/hot/aggregate'
export const AGGREGATE_PATH_V3 = '/v3/hot/aggregate'

/** 判断是否为聚合接口路径（v2 与 v3 各有一个入口） */
export function isAggregatePath(pathname: string): boolean {
  return pathname === AGGREGATE_PATH || pathname === AGGREGATE_PATH_V3
}

/**
 * 可缓存接口白名单：聚合 + 公开热榜/榜单接口。
 * 新增热榜接口时记得同步这里；不在白名单内的接口一律直通 Oak。
 * 刻意排除：
 * - /v2/weather/local、/v2/ip：按访客 IP 返回个性化数据
 * - /v2/weather/realtime、/v2/weather/forecast：带城市参数，按需查询
 * - 翻译、哈希、whois、图片代理、随机内容等非热榜接口
 */
export const CACHEABLE_PATHS: ReadonlySet<string> = new Set([
  AGGREGATE_PATH,
  '/v2/weibo',
  '/v2/zhihu',
  '/v2/douyin',
  '/v2/toutiao',
  '/v2/hupu',
  '/v2/baidu/hot',
  '/v2/baidu/teleplay',
  '/v2/baidu/movie',
  '/v2/baidu/tieba',
  '/v2/bili',
  '/v2/ifeng',
  '/v2/juejin',
  '/v2/51cto',
  '/v2/36kr',
  '/v2/nodeseek',
  '/v2/v2ex',
  '/v2/lowendtalk',
  '/v2/reddit',
  '/v2/sspai',
  '/v2/huxiu',
  '/v2/rednote',
  '/v2/dongchedi',
  '/v2/it-news',
  '/v2/it-news/rank',
  '/v2/kuan',
  '/v2/quark',
  '/v2/hacker-news/new',
  '/v2/hacker-news/top',
  '/v2/hacker-news/best',
  '/v2/github-trending',
  '/v2/apple-music',
  '/v2/qq-music',
  '/v2/ncm-rank/list',
  // --- /v3：上游 v3 与本地适配接口的热榜/榜单（与 /v2 白名单一一对应） ---
  AGGREGATE_PATH_V3,
  '/v3/weibo',
  '/v3/zhihu',
  '/v3/douyin',
  '/v3/toutiao',
  '/v3/bili',
  '/v3/baidu/hot',
  '/v3/baidu/tv',
  '/v3/baidu/movie',
  '/v3/tieba',
  '/v3/quark',
  '/v3/dongchedi',
  '/v3/hacker-news/new',
  '/v3/hacker-news/top',
  '/v3/hacker-news/best',
  '/v3/it-news',
  '/v3/it-rank/day',
  '/v3/it-rank/week',
  '/v3/it-rank/month',
  '/v3/douban/movie',
  '/v3/douban/tv',
  '/v3/douban/tv-global',
  '/v3/douban/show',
  '/v3/douban/show-global',
  '/v3/hupu',
  '/v3/ifeng',
  '/v3/juejin',
  '/v3/51cto',
  '/v3/36kr',
  '/v3/nodeseek',
  '/v3/v2ex',
  '/v3/lowendtalk',
  '/v3/sspai',
  '/v3/huxiu',
  '/v3/kuan',
  '/v3/github-trending',
  '/v3/apple-music',
  '/v3/qq-music',
  '/v3/ncm-rank/list',
])

/** 明确不参与共享缓存的个性化/非幂等接口（用于单测与文档约束） */
export const PERSONALIZED_PATHS: ReadonlySet<string> = new Set([
  '/v2/weather/local',
  '/v2/ip',
  '/v2/weather/realtime',
  '/v2/weather/forecast',
  '/v3/weather/local',
  '/v3/ip',
])

const TRACKING_PARAMS = new Set(['fbclid', 'gclid', 'msclkid', 'yclid', 'mc_eid', '_hsenc', '_hsmi', '_'])

/** 仅允许聚合接口的常见参数形态（与服务端 isCommonAggregateArgs 对齐） */
const AGGREGATE_ALLOWED_LIMITS = new Set([20, 30])
const AGGREGATE_COMMON_PER = 3

function isTrackingParam(key: string): boolean {
  const k = key.toLowerCase()
  return k.startsWith('utm_') || TRACKING_PARAMS.has(k)
}

export function isCacheablePath(pathname: string): boolean {
  return CACHEABLE_PATHS.has(pathname)
}

export function isCacheableMethod(method: string): boolean {
  return method.toUpperCase() === 'GET'
}

export function isForceUpdateRequest(url: URL): boolean {
  return url.searchParams.has('force-update') || url.searchParams.has('forceUpdate')
}

/**
 * 校验查询参数是否属于可缓存形态：
 * - 跟踪参数与 force-update 会被剥离，允许出现
 * - encoding 影响响应体格式，必须保留
 * - 聚合接口只允许常见 limit/per（20/30 + per=3）且不带 sources，避免参数组合爆炸
 * - 其它热榜接口只允许 encoding；出现未知参数时直接放弃边缘缓存，避免语义丢失
 */
function isAllowedQuery(pathname: string, params: URLSearchParams): boolean {
  const isV3 = pathname.startsWith('/v3/')
  for (const key of params.keys()) {
    const k = key.toLowerCase()
    if (isTrackingParam(k) || k === 'force-update' || k === 'encoding') continue
    // /v3：format（响应格式）与 limit（条数）影响响应体，需保留在缓存键里；forceUpdate 只做绕过标记
    if (isV3 && (k === 'format' || k === 'limit' || k === 'forceupdate')) continue
    if (isAggregatePath(pathname) && (k === 'limit' || k === 'per')) continue
    return false
  }
  if (isAggregatePath(pathname)) {
    if (params.has('sources')) return false
    const rawLimit = params.get('limit')
    const rawPer = params.get('per')
    const limit = rawLimit == null ? 30 : Number.parseInt(rawLimit, 10)
    const per = rawPer == null ? AGGREGATE_COMMON_PER : Number.parseInt(rawPer, 10)
    if (!Number.isFinite(limit) || !Number.isFinite(per)) return false
    if (!AGGREGATE_ALLOWED_LIMITS.has(limit) || per !== AGGREGATE_COMMON_PER) return false
  }
  return true
}

/** v3 format 参数别名（与上游 negotiateResponse / 本地 v3 契约保持一致） */
const V3_FORMAT_ALIASES: Record<string, 'json' | 'text' | 'markdown'> = {
  json: 'json',
  text: 'text',
  txt: 'text',
  markdown: 'markdown',
  md: 'markdown',
}

const V3_AVAILABLE_MEDIA_TYPES = ['application/json', 'text/plain', 'text/markdown']

/**
 * 解析 /v3 请求最终协商出的响应格式：format 参数优先，其次 Accept 头，默认 json。
 * 返回 null 表示 format 非法或 Accept 无法满足（上游会返回 400/406），这类请求不进入边缘缓存。
 */
function resolveV3Format(url: URL, acceptHeader: string | null | undefined): 'json' | 'text' | 'markdown' | null {
  const raw = url.searchParams.get('format')?.trim().toLowerCase()
  if (raw) return V3_FORMAT_ALIASES[raw] ?? null

  const mediaType = selectMediaType(acceptHeader || undefined, V3_AVAILABLE_MEDIA_TYPES)
  if (!mediaType) return null
  if (mediaType === 'text/plain') return 'text'
  if (mediaType === 'text/markdown') return 'markdown'
  return 'json'
}

/**
 * 生成规范化的 Cache API 键（绝对 URL）。
 * 返回 null 表示该请求不适合边缘缓存（非白名单路径 / 非常见参数形态 / 非法 URL）。
 * 不接收 Request.headers 整体，仅接收 Accept 用于确定 /v3 的内容协商结果：
 * 请求 Origin 不会进入键；/v3 会把最终格式写成规范化的 format 参数，避免
 * 「同一 URL 不同 Accept 拿到同一份缓存」的串味/投毒（Cache API 不按 Vary 分桶）。
 */
export function normalizeCacheKey(rawUrl: string, acceptHeader?: string | null): string | null {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (!isCacheablePath(url.pathname)) return null
  if (!isAllowedQuery(url.pathname, url.searchParams)) return null

  const isV3 = url.pathname.startsWith('/v3/')
  let v3Format: 'json' | 'text' | 'markdown' | null = null
  if (isV3) {
    v3Format = resolveV3Format(url, acceptHeader)
    if (!v3Format) return null
  }

  const entries = [...url.searchParams.entries()].filter(([key]) => {
    const k = key.toLowerCase()
    if (isTrackingParam(k) || k === 'force-update' || k === 'forceupdate') return false
    // /v3 的 format 统一在下面按协商结果重写为规范值（json/text/markdown）
    if (isV3 && k === 'format') return false
    return true
  })
  if (isV3 && v3Format) entries.push(['format', v3Format])
  entries.sort((a, b) => {
    if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1
    if (a[1] === b[1]) return 0
    return a[1] < b[1] ? -1 : 1
  })
  const params = new URLSearchParams()
  for (const [key, value] of entries) params.append(key, value)
  url.search = params.toString()
  url.hash = ''
  return url.toString()
}

export function freshWindowMs(pathname: string, partial: boolean): number {
  return isAggregatePath(pathname) && partial ? PARTIAL_FRESH_TTL_MS : FRESH_TTL_MS
}

export type EdgeFreshness = 'hit' | 'stale' | 'expired'

/** 依据存储时间戳判断缓存状态：0~freshMs 为 hit，freshMs~720s 为 stale，之后 expired */
export function evaluateFreshness(storedAtMs: number, nowMs: number, freshMs: number): EdgeFreshness {
  if (!Number.isFinite(storedAtMs) || !Number.isFinite(nowMs) || !Number.isFinite(freshMs)) return 'expired'
  const age = nowMs - storedAtMs
  if (age < freshMs) return 'hit'
  if (age < STALE_TTL_MS) return 'stale'
  return 'expired'
}

/** 写给客户端与二级边缘的 Cache-Control（按完整/partial 区分新鲜期） */
export function clientCacheControl(pathname: string, partial: boolean): string {
  if (isAggregatePath(pathname) && partial) {
    const maxAge = PARTIAL_FRESH_TTL_MS / 1000
    return `public, max-age=${maxAge}, s-maxage=${maxAge}, stale-while-revalidate=${PARTIAL_STALE_WINDOW_SECONDS - maxAge}`
  }
  return `public, max-age=${CLIENT_MAX_AGE_SECONDS}, s-maxage=${FRESH_TTL_MS / 1000}, stale-while-revalidate=${STALE_WINDOW_SECONDS}`
}

/** 写入 Cache API 的副本用长 TTL，确保 120–720s 期间仍能 match 到旧数据 */
export function storedCacheControl(): string {
  return `public, max-age=${STORED_MAX_AGE_SECONDS}, s-maxage=${STORED_MAX_AGE_SECONDS}`
}

/** STALE 响应不携带二级缓存的新鲜期，避免 AxisNow 等把旧数据再钉住 */
export const STALE_CACHE_CONTROL = 'public, max-age=0, s-maxage=0'
/** force-update 响应禁止客户端/二级缓存缓存，只写回 Worker Cache API */
export const FORCE_CACHE_CONTROL = 'no-store'

export interface CacheablePayloadInfo {
  valid: boolean
  partial: boolean
}

/**
 * 校验响应体是否值得写入缓存，并识别聚合结果是否 partial。
 * - JSON：必须是合法对象；若带 code 字段则要求 code === 200（防把业务失败写进缓存）
 * - 非 JSON（text/markdown）：要求正文非空
 */
export function inspectCacheablePayload(pathname: string, contentType: string, body: Uint8Array): CacheablePayloadInfo {
  const isJson = contentType.toLowerCase().includes('json')
  const text = new TextDecoder().decode(body)
  if (isJson) {
    try {
      const json = JSON.parse(text) as {
        code?: unknown
        data?: { partial?: unknown }
        error?: unknown
        partial?: unknown
      } | null
      // v3 裸数据契约：热榜接口成功时顶层就是数组（如 /v3/weibo → [...]），
      // 错误体是 { error: {...} }；聚合结果直接带 partial
      if (pathname.startsWith('/v3/')) {
        if (Array.isArray(json)) return { valid: true, partial: false }
        if (!json || typeof json !== 'object') return { valid: false, partial: false }
        if ('error' in json && json.error) return { valid: false, partial: false }
        const partial = isAggregatePath(pathname) && json.partial === true
        return { valid: true, partial }
      }
      if (!json || typeof json !== 'object' || Array.isArray(json)) return { valid: false, partial: false }
      if (typeof json.code === 'number' && json.code !== 200) return { valid: false, partial: false }
      const partial =
        isAggregatePath(pathname) &&
        !!json.data &&
        typeof json.data === 'object' &&
        (json.data as { partial?: unknown }).partial === true
      return { valid: true, partial }
    } catch {
      return { valid: false, partial: false }
    }
  }
  return { valid: text.trim().length > 0, partial: false }
}
