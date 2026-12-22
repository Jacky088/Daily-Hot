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
])

/** 明确不参与共享缓存的个性化/非幂等接口（用于单测与文档约束） */
export const PERSONALIZED_PATHS: ReadonlySet<string> = new Set([
  '/v2/weather/local',
  '/v2/ip',
  '/v2/weather/realtime',
  '/v2/weather/forecast',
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
  return url.searchParams.has('force-update')
}

/**
 * 校验查询参数是否属于可缓存形态：
 * - 跟踪参数与 force-update 会被剥离，允许出现
 * - encoding 影响响应体格式，必须保留
 * - 聚合接口只允许常见 limit/per（20/30 + per=3）且不带 sources，避免参数组合爆炸
 * - 其它热榜接口只允许 encoding；出现未知参数时直接放弃边缘缓存，避免语义丢失
 */
function isAllowedQuery(pathname: string, params: URLSearchParams): boolean {
  for (const key of params.keys()) {
    const k = key.toLowerCase()
    if (isTrackingParam(k) || k === 'force-update' || k === 'encoding') continue
    if (pathname === AGGREGATE_PATH && (k === 'limit' || k === 'per')) continue
    return false
  }
  if (pathname === AGGREGATE_PATH) {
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

/**
 * 生成规范化的 Cache API 键（绝对 URL）。
 * 返回 null 表示该请求不适合边缘缓存（非白名单路径 / 非常见参数形态 / 非法 URL）。
 * 不接收 Request.headers，因此请求 Origin 不会进入键。
 */
export function normalizeCacheKey(rawUrl: string): string | null {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (!isCacheablePath(url.pathname)) return null
  if (!isAllowedQuery(url.pathname, url.searchParams)) return null

  const entries = [...url.searchParams.entries()].filter(([key]) => {
    const k = key.toLowerCase()
    return !isTrackingParam(k) && k !== 'force-update'
  })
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
  return pathname === AGGREGATE_PATH && partial ? PARTIAL_FRESH_TTL_MS : FRESH_TTL_MS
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
  if (pathname === AGGREGATE_PATH && partial) {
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
      const json = JSON.parse(text) as { code?: unknown; data?: { partial?: unknown } } | null
      if (!json || typeof json !== 'object' || Array.isArray(json)) return { valid: false, partial: false }
      if (typeof json.code === 'number' && json.code !== 200) return { valid: false, partial: false }
      const partial =
        pathname === AGGREGATE_PATH &&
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
