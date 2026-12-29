// /v3 契约冒烟测试：验证上游 v3 子应用挂载、本地独有接口适配、格式协商与错误体。
// 只选不依赖外网的接口（answer / lunar / password / 校验错误 / 静态文档），保证离线可重复。

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { app } from '../src/app.ts'
import { applyLimit, camelizeKeys } from '../src/middlewares/v3-local-contract.ts'

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await app.handle(new Request(`http://localhost${path}`, init))
  assert.ok(response, `${path} 应当产生响应`)
  return response
}

describe('v3 上游子应用挂载', () => {
  it('GET /v3 返回版本信息与接口清单', async () => {
    const res = await request('/v3')
    assert.equal(res.status, 200)
    const body = (await res.json()) as { version: string; baseUrl: string; endpoints: string[] }
    assert.equal(body.version, 'v3')
    assert.equal(body.baseUrl, '/v3')
    assert.ok(Array.isArray(body.endpoints) && body.endpoints.length >= 40)
    assert.ok(body.endpoints.every((p) => p.startsWith('/v3/')))
    // 本地独有接口同样并入 /v3 索引
    for (const local of ['/v3/hash', '/v3/hot/aggregate', '/v3/weather/local', '/v3/password/check']) {
      assert.ok(body.endpoints.includes(local), `/v3 索引缺少本地接口 ${local}`)
    }
  })

  it('GET /v3/openapi.json 输出完整 OpenAPI 文档', async () => {
    const res = await request('/v3/openapi.json')
    assert.equal(res.status, 200)
    const doc = (await res.json()) as {
      paths: Record<
        string,
        {
          get?: { tags?: string[]; parameters?: Array<{ name: string; required?: boolean }> }
          post?: { tags?: string[]; requestBody?: unknown }
        }
      >
    }
    const paths = Object.keys(doc.paths)
    assert.ok(paths.length >= 45, `OpenAPI 路径数量异常：${paths.length}`)
    for (const expected of ['/weibo', '/60s', '/weather', '/fanyi', '/douban/movie', '/it-rank/day']) {
      assert.ok(expected in doc.paths, `OpenAPI 缺少 ${expected}`)
    }
    // 本地独有接口带「本地扩展」标签，参数按 v3 命名约定登记
    for (const local of ['/hash', '/hot/aggregate', '/weather/local', '/ncm-rank/{id}']) {
      const operation = doc.paths[local]?.get
      assert.ok(operation, `OpenAPI 缺少本地接口 ${local}`)
      assert.deepEqual(operation.tags, ['本地扩展'])
    }
    const hashParams = doc.paths['/hash']?.get?.parameters ?? []
    assert.ok(
      hashParams.some((p) => p.name === 'text' && p.required === true),
      '/hash 应声明必填 text 参数',
    )
    assert.ok(hashParams.some((p) => p.name === 'format'))
    assert.ok(hashParams.some((p) => p.name === 'forceUpdate'))
    // 同时支持 POST JSON 请求体的本地接口需要登记 post 操作
    for (const postPath of ['/hash', '/google-translate']) {
      const post = doc.paths[postPath]?.post
      assert.ok(post, `${postPath} 应声明 post 操作`)
      assert.deepEqual(post.tags, ['本地扩展'])
      assert.ok(post.requestBody, `${postPath} 的 post 应声明 requestBody`)
    }
    assert.equal(doc.paths['/lunar']?.post, undefined)
  })

  it('GET /v3/docs 返回调试面板 HTML', async () => {
    const res = await request('/v3/docs')
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') || '', /text\/html/)
    // 仅 /v3/docs 的 CSP 放行 Scalar CDN 脚本，否则面板会被全局 CSP 拦截成空白页
    assert.match(res.headers.get('content-security-policy') || '', /script-src[^;]*https:\/\/cdn\.jsdelivr\.net/)
    const api = await request('/v3/answer')
    assert.doesNotMatch(api.headers.get('content-security-policy') || '', /cdn\.jsdelivr\.net/)
  })

  it('GET /skill.md 返回 AI 接入指南', async () => {
    const res = await request('/skill.md')
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') || '', /text\/markdown/)
    assert.match(await res.text(), /\/v3/)
  })
})

describe('v3 响应契约', () => {
  it('直接返回裸数据，不再包 { code, message, data }', async () => {
    const res = await request('/v3/answer')
    assert.equal(res.status, 200)
    const body = (await res.json()) as Record<string, unknown>
    assert.ok('answer' in body)
    assert.equal('code' in body, false)
    assert.equal('data' in body, false)
  })

  it('format=text / markdown 协商生效，并带 Vary: Accept', async () => {
    const text = await request('/v3/answer?format=text')
    assert.equal(text.status, 200)
    assert.match(text.headers.get('content-type') || '', /text\/plain/)
    assert.equal(text.headers.get('vary'), 'Accept')

    const md = await request('/v3/answer?format=markdown')
    assert.equal(md.status, 200)
    assert.match(md.headers.get('content-type') || '', /text\/markdown/)
  })

  it('Accept 请求头协商生效', async () => {
    const res = await request('/v3/answer', { headers: { accept: 'text/markdown' } })
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') || '', /text\/markdown/)
  })

  it('不支持的 Accept 返回 406 + v3 错误体', async () => {
    const res = await request('/v3/answer', { headers: { accept: 'image/png' } })
    assert.equal(res.status, 406)
    const body = (await res.json()) as { error: { code: string; message: string } }
    assert.equal(body.error.code, 'NOT_ACCEPTABLE')
  })

  it('非法 format 参数返回 400 + v3 错误体', async () => {
    const res = await request('/v3/answer?format=xml')
    assert.equal(res.status, 400)
    const body = (await res.json()) as { error: { code: string; message: string } }
    assert.equal(body.error.code, 'VALIDATION_ERROR')
  })

  it('参数校验失败返回 400 VALIDATION_ERROR（不访问上游）', async () => {
    const res = await request('/v3/weibo?limit=999')
    assert.equal(res.status, 400)
    const body = (await res.json()) as { error: { code: string; details?: unknown } }
    assert.equal(body.error.code, 'VALIDATION_ERROR')
    assert.ok(Array.isArray(body.error.details))
  })

  it('不存在的 v3 接口返回 404 + v3 错误体', async () => {
    const res = await request('/v3/not-exist-endpoint')
    assert.equal(res.status, 404)
    const body = (await res.json()) as { error: { code: string } }
    assert.equal(body.error.code, 'NOT_FOUND')
  })
})

describe('v3 本地独有接口适配', () => {
  it('复用 /v2 模块并拆掉包装体', async () => {
    const res = await request('/v3/lunar')
    assert.equal(res.status, 200)
    const body = (await res.json()) as Record<string, unknown>
    assert.ok('solar' in body)
    assert.equal('code' in body, false)
  })

  it('本地接口同样支持 format 协商', async () => {
    const res = await request('/v3/lunar?format=text')
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') || '', /text\/plain/)
    assert.equal(res.headers.get('vary'), 'Accept')
  })

  it('本地接口的 Accept 协商与 406 行为与上游一致', async () => {
    const md = await request('/v3/lunar', { headers: { accept: 'text/markdown' } })
    assert.equal(md.status, 200)
    assert.match(md.headers.get('content-type') || '', /text\/markdown/)

    const bad = await request('/v3/lunar', { headers: { accept: 'image/png' } })
    assert.equal(bad.status, 406)
    const body = (await bad.json()) as { error: { code: string } }
    assert.equal(body.error.code, 'NOT_ACCEPTABLE')
  })

  it('本地接口的路径参数与查询参数正常工作', async () => {
    const res = await request('/v3/password?length=12')
    assert.equal(res.status, 200)
    const body = (await res.json()) as {
      password: string
      length: number
      characterSets: { usedSets: string[] }
      generationInfo: { timeToCrack: string }
    }
    assert.equal(body.length, 12)
    assert.equal(body.password.length, 12)
    // 字段按 v3 契约输出 camelCase
    assert.ok(Array.isArray(body.characterSets.usedSets))
    assert.equal(typeof body.generationInfo.timeToCrack, 'string')
  })

  it('本地接口 JSON 字段统一为 camelCase', async () => {
    const calendar = await request('/v3/lunar/calendar?year=2026&month=12')
    assert.equal(calendar.status, 200)
    const cal = (await calendar.json()) as { weeks: Array<Array<Record<string, unknown> | null>> }
    const cell = cal.weeks.flat().find(Boolean)
    assert.ok(cell && 'isWeekend' in cell && 'isToday' in cell && 'labelIsSpecial' in cell)
    assert.equal('is_weekend' in (cell ?? {}), false)

    const lunar = await request('/v3/lunar')
    assert.equal(lunar.status, 200)
    const body = (await lunar.json()) as { solar: { weekDesc: string }; lunar: { descShort: string } }
    assert.equal(typeof body.solar.weekDesc, 'string')
    assert.equal(typeof body.lunar.descShort, 'string')

    const check = await request('/v3/password/check?password=abc')
    assert.equal(check.status, 200)
    const pwd = (await check.json()) as { timeToCrack: string; characterAnalysis: { hasLowercase: boolean } }
    assert.equal(typeof pwd.timeToCrack, 'string')
    assert.equal(pwd.characterAnalysis.hasLowercase, true)
  })

  it('文本参数统一用 text，并兼容旧参数 content', async () => {
    const viaText = await request('/v3/hash?text=abc')
    assert.equal(viaText.status, 200)
    const hashed = (await viaText.json()) as { source: string; sha: { sha256: string }; base64: { encoded: string } }
    assert.equal(hashed.source, 'abc')
    assert.equal(hashed.base64.encoded, 'YWJj')
    assert.equal(typeof hashed.sha.sha256, 'string')

    const viaLegacy = await request('/v3/hash?content=abc')
    assert.equal(viaLegacy.status, 200)
    assert.deepEqual(await viaLegacy.json(), hashed)

    const missing = await request('/v3/hash')
    assert.equal(missing.status, 400)
    const err = (await missing.json()) as { error: { code: string; details: Array<{ path: string }> } }
    assert.equal(err.error.code, 'VALIDATION_ERROR')
    assert.equal(err.error.details[0].path, 'text')
  })

  it('POST /v3/hash 的 JSON 请求体同样支持 v3 参数名 text 与旧名 content', async () => {
    const viaText = await request('/v3/hash', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'abc' }),
    })
    assert.equal(viaText.status, 200)
    const hashed = (await viaText.json()) as { source: string; md5: string; base64: { encoded: string } }
    assert.equal(hashed.source, 'abc')
    assert.equal(hashed.md5, '900150983cd24fb0d6963f7d28e17f72')
    assert.equal(hashed.base64.encoded, 'YWJj')

    const viaLegacy = await request('/v3/hash', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'abc' }),
    })
    assert.equal(viaLegacy.status, 200)
    assert.deepEqual(await viaLegacy.json(), hashed)
  })

  it('模块直接返回纯文本错误时也收敛为 v3 错误体', async () => {
    const res = await request('/v3/lunar/calendar?year=1800')
    assert.equal(res.status, 400)
    assert.match(res.headers.get('content-type') || '', /application\/json/)
    const body = (await res.json()) as { error: { code: string; message: string } }
    assert.equal(body.error.code, 'BAD_REQUEST')
    assert.match(body.error.message, /year/)
  })

  it('本地接口不支持的方法返回 405 + 正确的 v3 错误体', async () => {
    const res = await request('/v3/hupu', { method: 'POST' })
    assert.equal(res.status, 405)
    assert.ok(res.headers.get('allow'))
    const body = (await res.json()) as { error: { code: string; message: string } }
    assert.equal(body.error.code, 'METHOD_NOT_ALLOWED')
    assert.doesNotMatch(body.error.message, /404/)
  })

  it('必填参数缺失返回 400 VALIDATION_ERROR（含 details.path）', async () => {
    const cases: Array<[string, string]> = [
      ['/v3/google-translate', 'text'],
      ['/v3/health?height=175', 'weight'],
      ['/v3/password/check', 'password'],
    ]
    for (const [path, field] of cases) {
      const res = await request(path)
      assert.equal(res.status, 400, path)
      const body = (await res.json()) as { error: { code: string; details: Array<{ path: string }> } }
      assert.equal(body.error.code, 'VALIDATION_ERROR', path)
      assert.equal(body.error.details[0].path, field, path)
    }
  })

  it('limit 参数按 1-50 整数校验，非法值在进入模块前即返回 400', async () => {
    for (const bad of ['0', '51', 'abc', '2.5', '-1']) {
      const res = await request(`/v3/juejin?limit=${bad}`)
      assert.equal(res.status, 400, `limit=${bad}`)
      const body = (await res.json()) as { error: { code: string; details: Array<{ path: string }> } }
      assert.equal(body.error.code, 'VALIDATION_ERROR')
      assert.equal(body.error.details[0].path, 'limit')
    }
  })

  it('forceUpdate 按布尔语义校验，非法取值返回 400', async () => {
    const bad = await request('/v3/lunar?forceUpdate=maybe')
    assert.equal(bad.status, 400)
    const body = (await bad.json()) as { error: { code: string; details: Array<{ path: string }> } }
    assert.equal(body.error.code, 'VALIDATION_ERROR')
    assert.equal(body.error.details[0].path, 'forceUpdate')

    const ok = await request('/v3/lunar?forceUpdate=false')
    assert.equal(ok.status, 200)
  })

  it('已下线的本地遗留/别名接口返回 404 NOT_FOUND', async () => {
    const removed = [
      '/v3/reddit',
      '/v3/rednote',
      '/v3/color/random',
      '/v3/color/palette',
      '/v3/beta/kuan',
      '/v3/beta/qq/profile',
      '/v3/maoyan',
      '/v3/maoyan/realtime/movie',
      '/v3/maoyan/realtime/tv',
      '/v3/maoyan/realtime/web',
      '/v3/ncm-rank',
    ]
    for (const path of removed) {
      const res = await request(path)
      assert.equal(res.status, 404, path)
      const body = (await res.json()) as { error: { code: string } }
      assert.equal(body.error.code, 'NOT_FOUND', path)
    }
  })

  it('applyLimit / camelizeKeys 辅助函数行为正确', () => {
    assert.deepEqual(applyLimit([1, 2, 3, 4], 2), [1, 2])
    assert.deepEqual(applyLimit({ total: 4, list: [1, 2, 3, 4] }, 2), { total: 4, list: [1, 2] })
    assert.deepEqual(applyLimit({ topics: ['a', 'b', 'c'] }, 1), { topics: ['a'] })
    assert.equal(applyLimit('plain', 2), 'plain')

    assert.deepEqual(camelizeKeys({ hot_value_desc: 'x', nested: [{ is_free_now: true }] }), {
      hotValueDesc: 'x',
      nested: [{ isFreeNow: true }],
    })
    assert.equal(camelizeKeys(null), null)
    assert.equal(camelizeKeys(3), 3)
  })
})

describe('v2 兼容层与弃用提示', () => {
  it('v2 响应保持原包装体并附带 Deprecation/Sunset 头', async () => {
    const res = await request('/v2/answer')
    assert.equal(res.status, 200)
    const body = (await res.json()) as { code: number; data: unknown }
    assert.equal(body.code, 200)
    assert.equal(res.headers.get('deprecation'), 'true')
    assert.ok(res.headers.get('sunset'))
    // Link 使用相对 URL，不依赖可被伪造的 Host 头
    assert.equal(res.headers.get('link'), '</v3>; rel="successor-version", </skill.md>; rel="describedby"')
  })

  it('v2 接口方法不支持时返回 405 且包装体 code 与状态码一致', async () => {
    const res = await request('/v2/hupu', { method: 'POST' })
    assert.equal(res.status, 405)
    assert.ok(res.headers.get('allow'))
    const body = (await res.json()) as { code: number; message: string }
    assert.equal(body.code, 405)
    assert.match(body.message, /方法/)
  })

  it('v3 响应不携带 v2 弃用头', async () => {
    const res = await request('/v3/answer')
    assert.equal(res.headers.get('deprecation'), null)
  })
})
