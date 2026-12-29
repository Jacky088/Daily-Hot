// 把本地独有 /v3 接口合并进上游 OpenAPI 文档：让 /v3 索引、/v3/openapi.json 与 /v3/docs
// 都能看到本地接口（上游 v3 只登记自己的 50 个路径）。
import { errorResponse, formatParameter } from './v3/lib/openapi.ts'
import { LOCAL_V3_ENDPOINTS } from './v3-local-meta.ts'

export const LOCAL_V3_TAG = '本地扩展'

/** 同时支持 POST（参数可放 JSON body）的本地接口，与 router-v3-local 的 .all() 注册保持一致 */
const LOCAL_V3_POST_PATHS = new Set(['/hash', '/google-translate'])

interface OpenApiDocumentLike {
  paths: Record<string, unknown>
  tags?: Array<{ name: string; description?: string }>
}

function toOpenApiPath(path: string): string {
  return path.replace(/:([^/]+)/g, '{$1}')
}

export function mergeLocalOpenApi<T extends OpenApiDocumentLike>(doc: T): T {
  if (!doc.tags) doc.tags = []
  if (!doc.tags.some((tag) => tag.name === LOCAL_V3_TAG)) {
    doc.tags.push({
      name: LOCAL_V3_TAG,
      description: 'Daily-Hot 本地独有接口（上游 60s API v3 未提供），遵循相同的响应格式、参数与错误体契约。',
    })
  }

  for (const endpoint of LOCAL_V3_ENDPOINTS) {
    const openApiPath = toOpenApiPath(endpoint.path)
    if (openApiPath in doc.paths) continue

    const parameters: Array<Record<string, unknown>> = []
    for (const match of endpoint.path.matchAll(/:([^/]+)/g)) {
      parameters.push({
        name: match[1],
        in: 'path',
        required: true,
        description: '资源 ID',
        schema: { type: 'string' },
      })
    }
    parameters.push(formatParameter)
    if (endpoint.limit) {
      parameters.push({
        name: 'limit',
        in: 'query',
        required: false,
        description: '返回条数，1-50 的整数',
        schema: { type: 'integer', minimum: 1, maximum: 50 },
      })
    }
    const forceUpdateParameter = {
      name: 'forceUpdate',
      in: 'query',
      required: false,
      description: '忽略缓存强制更新，默认 false',
      schema: { type: 'boolean', default: false },
    }
    parameters.push(forceUpdateParameter)
    for (const query of endpoint.query ?? []) {
      if (query.name === 'limit' || query.name === 'format' || query.name === 'forceUpdate') continue
      parameters.push({
        name: query.name,
        in: 'query',
        required: Boolean(query.required),
        description: query.description,
        schema: { type: 'string' },
      })
    }

    const okResponse = {
      description: '成功',
      content: {
        'application/json': { schema: { type: 'object' } },
        'text/plain': { schema: { type: 'string' } },
        'text/markdown': { schema: { type: 'string' } },
      },
    }
    const pathItem: Record<string, unknown> = {
      get: {
        tags: [LOCAL_V3_TAG],
        summary: endpoint.summary,
        description: `${endpoint.summary}（Daily-Hot 本地独有接口，非上游 60s API）`,
        parameters,
        responses: {
          200: okResponse,
          400: errorResponse('请求参数校验失败'),
        },
      },
    }

    if (LOCAL_V3_POST_PATHS.has(endpoint.path)) {
      const bodyFields = (endpoint.query ?? []).filter(
        (query) => query.name !== 'limit' && query.name !== 'format' && query.name !== 'forceUpdate',
      )
      pathItem.post = {
        tags: [LOCAL_V3_TAG],
        summary: `${endpoint.summary}（POST JSON 请求体）`,
        description: `${endpoint.summary}：POST 时参数可放在 application/json 请求体中，响应格式仍由 format 参数或 Accept 头协商。`,
        parameters: [formatParameter, forceUpdateParameter],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: Object.fromEntries(
                  bodyFields.map((query) => [query.name, { type: 'string', description: query.description }]),
                ),
                required: bodyFields.filter((query) => query.required).map((query) => query.name),
              },
            },
          },
        },
        responses: {
          200: okResponse,
          400: errorResponse('请求参数校验失败'),
        },
      }
    }

    doc.paths[openApiPath] = pathItem
  }

  return doc
}
