// /v3 本地独有接口的契约转换中间件：
//   - 请求侧：把 v3 的 ?format= / Accept 协商映射到本地模块认识的 ctx.state.encoding；
//     校验/归一化 v3 通用参数（limit 1-50、forceUpdate 布尔），并把 v3 参数名
//     映射到本地模块沿用的旧参数名（text→content、location→query、limit→n/size 等）
//   - 响应侧：把本地模块的 { code, message, data } 包装体拆成 v3 的裸数据，
//     JSON 字段统一转为 camelCase；业务错误统一成 { error: { code, message, details? } } + HTTP 状态码
import { selectMediaType } from '../v3/lib/negotiate.ts'
import { isLocalV3Path } from '../router-v3-local.ts'
import { LOCAL_V3_ENDPOINTS } from '../v3-local-meta.ts'
import { parseBooleanParam } from '../force-update-guard.ts'

import type { Middleware } from '@oak/oak'
import type { LocalV3EndpointMeta } from '../v3-local-meta.ts'

const FORMAT_ALIASES: Record<string, 'json' | 'text' | 'markdown'> = {
  json: 'json',
  text: 'text',
  txt: 'text',
  markdown: 'markdown',
  md: 'markdown',
}

const STATUS_CODE_NAMES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  406: 'NOT_ACCEPTABLE',
  409: 'CONFLICT',
  422: 'UNPROCESSABLE_ENTITY',
  429: 'TOO_MANY_REQUESTS',
  500: 'INTERNAL_ERROR',
  502: 'BAD_GATEWAY',
  503: 'SERVICE_UNAVAILABLE',
}

/** v3 通用 limit 参数范围（与上游 HotQuerySchema 保持一致） */
const LIMIT_MIN = 1
const LIMIT_MAX = 50

/**
 * v3 参数名 → 本地模块沿用的旧参数名。
 * 仅做「v3 名存在且旧名未传」时的补写，旧参数名继续兼容。
 */
const PARAM_ALIASES: Record<string, Array<[from: string, to: string]>> = {
  '/hash': [['text', 'content']],
  '/weather/local': [['location', 'query']],
  '/bing/history': [['limit', 'n']],
  '/ncm-rank/:id': [['limit', 'size']],
  '/password': [
    ['excludeSimilar', 'exclude_similar'],
    ['excludeAmbiguous', 'exclude_ambiguous'],
  ],
}

interface LocalV3Rule {
  meta: LocalV3EndpointMeta
  matcher: RegExp
}

function pathToMatcher(path: string): RegExp {
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^/v3${escaped.replace(/:[^/]+/g, '[^/]+')}/?$`)
}

const ROUTE_RULES: LocalV3Rule[] = LOCAL_V3_ENDPOINTS.map((meta) => ({
  meta,
  matcher: pathToMatcher(meta.path),
}))

function findRule(pathname: string): LocalV3Rule | undefined {
  return ROUTE_RULES.find((rule) => rule.matcher.test(pathname))
}

function errorBody(code: string, message: string, details?: Array<{ path: string; message: string }>) {
  return { error: { code, message, ...(details && details.length ? { details } : {}) } }
}

function setJsonError(
  ctx: Parameters<Middleware>[0],
  status: number,
  code: string,
  message: string,
  details?: Array<{ path: string; message: string }>,
) {
  ctx.response.status = status
  ctx.response.headers.set('Content-Type', 'application/json; charset=utf-8')
  ctx.response.body = errorBody(code, message, details)
}

function validationError(ctx: Parameters<Middleware>[0], details: Array<{ path: string; message: string }>): void {
  setJsonError(ctx, 400, 'VALIDATION_ERROR', '请求参数校验失败', details)
}

/** 字段名 snake_case → camelCase（与上游 v3 响应字段风格一致） */
const camelKey = (key: string) => key.replace(/_+([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase())

/** 递归把对象/数组里的字段名转成 camelCase；原始值原样返回 */
export function camelizeKeys<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => camelizeKeys(item)) as unknown as T
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const result: Record<string, unknown> = {}
    for (const key of Object.keys(source)) {
      result[camelKey(key)] = camelizeKeys(source[key])
    }
    return result as T
  }
  return value
}

/** 按 limit 截断返回条数：数组直接截断；带 list/topics/items 的对象截断对应数组 */
export function applyLimit(data: unknown, limit: number): unknown {
  if (Array.isArray(data)) return data.slice(0, limit)
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>
    for (const key of ['list', 'topics', 'items']) {
      const value = record[key]
      if (Array.isArray(value)) return { ...record, [key]: value.slice(0, limit) }
    }
  }
  return data
}

function findMissingRequired(meta: LocalV3EndpointMeta, params: URLSearchParams, method: string): string | null {
  for (const query of meta.query ?? []) {
    if (!query.required) continue
    if (params.has(query.name)) continue
    // 兼容：/hash 旧参数名 content；/google-translate 支持从请求体读取 text
    if (meta.path === '/hash' && params.has('content')) continue
    if (meta.path === '/google-translate' && method !== 'GET' && method !== 'HEAD') continue
    return query.name
  }
  return null
}

/** 解析并校验 v3 通用参数，返回生效的 limit；校验失败时已写入 400 响应并返回 error 标记 */
function normalizeV3Params(
  ctx: Parameters<Middleware>[0],
  rule: LocalV3Rule | undefined,
  method: string,
): { ok: true; limit: number | null } | { ok: false } {
  const params = ctx.request.url.searchParams

  // forceUpdate：z.stringbool 语义，非法取值直接 400
  if (params.has('forceUpdate')) {
    const parsed = parseBooleanParam(params.get('forceUpdate') ?? '')
    if (parsed === null) {
      validationError(ctx, [{ path: 'forceUpdate', message: 'forceUpdate 必须是布尔值：true/false/1/0/yes/no/on/off' }])
      return { ok: false }
    }
    params.set('forceUpdate', String(parsed))
  }

  if (!rule) return { ok: true, limit: null }

  // 必填查询参数（仅 GET/HEAD 在入口处校验，POST 等允许走请求体）
  if (method === 'GET' || method === 'HEAD') {
    const missing = findMissingRequired(rule.meta, params, method)
    if (missing) {
      validationError(ctx, [{ path: missing, message: `缺少必填参数：${missing}` }])
      return { ok: false }
    }
  }

  // limit：仅声明支持 limit 的接口校验，必须是 1-50 的整数
  let limit: number | null = null
  if (rule.meta.limit && params.has('limit')) {
    const raw = (params.get('limit') ?? '').trim()
    const parsed = /^\d+$/.test(raw) ? Number(raw) : NaN
    if (!Number.isInteger(parsed) || parsed < LIMIT_MIN || parsed > LIMIT_MAX) {
      validationError(ctx, [{ path: 'limit', message: `limit 必须是 ${LIMIT_MIN}-${LIMIT_MAX} 的整数` }])
      return { ok: false }
    }
    limit = parsed
    params.set('limit', String(parsed))
  }

  // v3 参数名 → 旧参数名
  for (const [from, to] of PARAM_ALIASES[rule.meta.path] ?? []) {
    if (params.has(from) && !params.has(to)) params.set(to, params.get(from) ?? '')
  }

  return { ok: true, limit }
}

export function v3LocalContract(): Middleware {
  return async (ctx, next) => {
    const pathname = ctx.request.url.pathname
    if (!isLocalV3Path(pathname)) {
      await next()
      return
    }

    // 1. 格式协商（与上游一致：format 参数优先，其次 Accept，默认 json）
    const formatRaw = ctx.request.url.searchParams.get('format')?.trim().toLowerCase()
    let encoding: 'json' | 'text' | 'markdown' = 'json'

    if (formatRaw) {
      const mapped = FORMAT_ALIASES[formatRaw]
      if (!mapped) {
        setJsonError(ctx, 400, 'VALIDATION_ERROR', `不支持的 format 参数：${formatRaw}，可选：json、text、markdown`)
        return
      }
      encoding = mapped
    } else {
      const mediaType = selectMediaType(ctx.request.headers.get('accept') || undefined, [
        'application/json',
        'text/plain',
        'text/markdown',
      ])
      if (!mediaType) {
        setJsonError(ctx, 406, 'NOT_ACCEPTABLE', '不支持的响应类型，可选: json, text, markdown')
        return
      }
      encoding = mediaType === 'text/plain' ? 'text' : mediaType === 'text/markdown' ? 'markdown' : 'json'
    }

    ctx.response.headers.set('Vary', 'Accept')
    ctx.state.encoding = encoding

    // 2. 参数校验 / 归一化（limit、forceUpdate、必填项、参数别名）
    const rule = findRule(pathname)
    const normalized = normalizeV3Params(ctx, rule, ctx.request.method.toUpperCase())
    if (!normalized.ok) return

    // 本地模块抛出的异常也要收敛成 v3 错误体（否则会落到全局错误处理，返回 v2 包装体）
    try {
      await next()
    } catch (error) {
      console.error(error)
      const status = (error as { status?: unknown })?.status
      const statusCode = typeof status === 'number' && status >= 400 && status < 600 ? status : 500
      const message = statusCode === 500 ? '服务器内部错误，请稍后重试' : (error as Error)?.message || '请求失败'
      setJsonError(ctx, statusCode, STATUS_CODE_NAMES[statusCode] || 'INTERNAL_ERROR', message)
      return
    }

    // 3. 响应转换：文本类直接保留，包装体拆成裸数据 / v3 错误体
    const body = ctx.response.body
    const status = ctx.response.status

    // 无响应体但状态码 >= 400（如 allowedMethods 产生的 405、HEAD 之外的异常）统一补 v3 错误体
    if (body == null) {
      if (status >= 400) {
        const statusCode = status < 600 ? status : 500
        const message = statusCode === 405 ? '请求方法不被支持' : statusCode === 404 ? '接口不存在' : '请求失败'
        setJsonError(ctx, statusCode, STATUS_CODE_NAMES[statusCode] || 'HTTP_ERROR', message)
      }
      return
    }

    if (typeof body === 'string') {
      // 模块直接写纯文本错误（如 /lunar/calendar 参数非法）时也收敛成 v3 错误体，
      // 避免出现 Content-Type: application/json 却返回纯文本的非契约响应
      if (status >= 400) {
        const statusCode = status < 600 ? status : 500
        const message = statusCode >= 500 ? '服务器内部错误，请稍后重试' : body.trim() || '请求失败'
        setJsonError(ctx, statusCode, STATUS_CODE_NAMES[statusCode] || 'INTERNAL_ERROR', message)
        return
      }
      const contentType =
        encoding === 'text'
          ? 'text/plain; charset=utf-8'
          : encoding === 'markdown'
            ? 'text/markdown; charset=utf-8'
            : 'application/json; charset=utf-8'
      ctx.response.headers.set('Content-Type', contentType)
      return
    }

    if (body && typeof body === 'object' && 'code' in body && 'message' in body && 'data' in body) {
      const envelope = body as { code: number; message: string; data: unknown }

      if (envelope.code === 200 && status < 400) {
        let data: unknown = envelope.data ?? null
        if (normalized.limit != null && rule?.meta.limit) data = applyLimit(data, normalized.limit)
        ctx.response.status = 200
        ctx.response.headers.set('Content-Type', 'application/json; charset=utf-8')
        ctx.response.body = camelizeKeys(data) as Record<string, unknown>
        return
      }

      const statusCode = status >= 400 ? status : envelope.code >= 400 ? envelope.code : 500
      const message = statusCode >= 500 ? '服务器内部错误，请稍后重试' : envelope.message || '请求失败'
      setJsonError(ctx, statusCode, STATUS_CODE_NAMES[statusCode] || 'ERROR', message)
      return
    }

    // 未包装的对象体（少数模块直接写 body）：同样转 camelCase
    if (body && typeof body === 'object' && status < 400) {
      let data: unknown = body
      if (normalized.limit != null && rule?.meta.limit) data = applyLimit(data, normalized.limit)
      ctx.response.headers.set('Content-Type', 'application/json; charset=utf-8')
      ctx.response.body = camelizeKeys(data) as Record<string, unknown>
    }
  }
}
