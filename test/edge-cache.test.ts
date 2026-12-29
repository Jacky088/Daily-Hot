// 边缘共享缓存策略单测。
// 跑法：pnpm test（Node 原生 node:test）。
// 覆盖：白名单、键归一化（排序/去跟踪参数/保留 encoding/拒绝未知参数/不含 Origin）、
// force-update 处理、新鲜度边界、Cache-Control 头与响应体校验。

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  AGGREGATE_PATH,
  CLIENT_MAX_AGE_SECONDS,
  FORCE_CACHE_CONTROL,
  FRESH_TTL_MS,
  PARTIAL_FRESH_TTL_MS,
  STALE_CACHE_CONTROL,
  STALE_TTL_MS,
  clientCacheControl,
  evaluateFreshness,
  freshWindowMs,
  inspectCacheablePayload,
  isCacheableMethod,
  isCacheablePath,
  isForceUpdateRequest,
  normalizeCacheKey,
  storedCacheControl,
} from '../src/edge-cache.ts'

const enc = (s: string) => new TextEncoder().encode(s)

describe('白名单（聚合 + 公开热榜接口）', () => {
  it('聚合与热榜接口可缓存，个性化/非热榜接口不可缓存', () => {
    assert.equal(isCacheablePath(AGGREGATE_PATH), true)
    assert.equal(isCacheablePath('/v2/weibo'), true)
    assert.equal(isCacheablePath('/v2/zhihu'), true)
    assert.equal(isCacheablePath('/v2/baidu/hot'), true)
    assert.equal(isCacheablePath('/v2/hacker-news/top'), true)
    assert.equal(isCacheablePath('/v2/weather/local'), false)
    assert.equal(isCacheablePath('/v2/ip'), false)
    assert.equal(isCacheablePath('/v2/weather/realtime'), false)
    assert.equal(isCacheablePath('/v2/weather/forecast'), false)
    assert.equal(isCacheablePath('/v2/60s'), false)
    assert.equal(isCacheablePath('/img'), false)
    assert.equal(isCacheablePath('/v2/not-exist'), false)
  })

  it('只缓存 GET 方法', () => {
    assert.equal(isCacheableMethod('GET'), true)
    assert.equal(isCacheableMethod('get'), true)
    assert.equal(isCacheableMethod('POST'), false)
    assert.equal(isCacheableMethod('OPTIONS'), false)
    assert.equal(isCacheableMethod('HEAD'), false)
  })
})

describe('缓存键归一化', () => {
  it('参数排序、剥离 utm 与 force-update、去掉 fragment', () => {
    const a = normalizeCacheKey(
      'https://60s.example/v2/hot/aggregate?per=3&utm_source=x&limit=20&force-update=1&encoding=text#frag',
    )
    const b = normalizeCacheKey('https://60s.example/v2/hot/aggregate?encoding=text&limit=20&per=3&utm_medium=y')
    assert.equal(a, 'https://60s.example/v2/hot/aggregate?encoding=text&limit=20&per=3')
    assert.equal(a, b)
  })

  it('encoding 等语义参数保留且区分不同响应格式', () => {
    const jsonKey = normalizeCacheKey('https://60s.example/v2/weibo')
    const textKey = normalizeCacheKey('https://60s.example/v2/weibo?encoding=text')
    const mdKey = normalizeCacheKey('https://60s.example/v2/weibo?encoding=markdown')
    assert.equal(jsonKey, 'https://60s.example/v2/weibo')
    assert.equal(textKey, 'https://60s.example/v2/weibo?encoding=text')
    assert.equal(mdKey, 'https://60s.example/v2/weibo?encoding=markdown')
    assert.notEqual(jsonKey, textKey)
    assert.notEqual(textKey, mdKey)
  })

  it('聚合只缓存常见参数形态，拒绝 sources 与非常规 limit/per；其它热榜拒绝未知参数', () => {
    assert.equal(
      normalizeCacheKey('https://60s.example/v2/hot/aggregate?limit=20&per=3'),
      'https://60s.example/v2/hot/aggregate?limit=20&per=3',
    )
    assert.equal(
      normalizeCacheKey('https://60s.example/v2/hot/aggregate?limit=30&per=3'),
      'https://60s.example/v2/hot/aggregate?limit=30&per=3',
    )
    assert.equal(normalizeCacheKey('https://60s.example/v2/hot/aggregate?limit=20&per=3&sources=weibo'), null)
    assert.equal(normalizeCacheKey('https://60s.example/v2/hot/aggregate?limit=100&per=3'), null)
    assert.equal(normalizeCacheKey('https://60s.example/v2/hot/aggregate?limit=20&per=5'), null)
    assert.equal(normalizeCacheKey('https://60s.example/v2/weibo?date=2026-01-01'), null)
    assert.equal(normalizeCacheKey('https://60s.example/v2/weather/local'), null)
    assert.equal(normalizeCacheKey('not a url'), null)
  })

  it('请求 Origin 不入键：URL 上的 origin 查询参数被拒绝，不同站点保持不同键', () => {
    assert.equal(normalizeCacheKey('https://a.example/v2/weibo?origin=https://b.example'), null)
    assert.notEqual(normalizeCacheKey('https://a.example/v2/weibo'), normalizeCacheKey('https://b.example/v2/weibo'))
  })

  it('force-update 查询参数可从规范化键中剥离，但请求检测仍能识别', () => {
    const forceUrl = new URL('https://60s.example/v2/hot/aggregate?limit=20&per=3&force-update=1')
    const normalUrl = new URL('https://60s.example/v2/hot/aggregate?limit=20&per=3')
    assert.equal(isForceUpdateRequest(forceUrl), true)
    assert.equal(isForceUpdateRequest(normalUrl), false)
    assert.equal(normalizeCacheKey(forceUrl.toString()), normalizeCacheKey(normalUrl.toString()))
  })

  it('/v3 缓存键写入规范化 format：显式参数与 Accept 协商结果一致，不同格式不共用键', () => {
    const base = 'https://60s.example/v3/weibo'
    const jsonKey = normalizeCacheKey(base)
    assert.equal(jsonKey, 'https://60s.example/v3/weibo?format=json')
    // Accept 协商为 markdown/text 时落入不同键，避免 markdown 响应污染 JSON 缓存
    assert.equal(normalizeCacheKey(base, 'text/markdown'), 'https://60s.example/v3/weibo?format=markdown')
    assert.equal(normalizeCacheKey(base, 'text/plain'), 'https://60s.example/v3/weibo?format=text')
    assert.equal(normalizeCacheKey(base, '*/*'), jsonKey)
    assert.equal(normalizeCacheKey(base, 'application/json'), jsonKey)
    assert.equal(normalizeCacheKey(`${base}?format=md`), 'https://60s.example/v3/weibo?format=markdown')
    // 显式 format 优先于 Accept，且别名归一化后与规范值同键
    assert.equal(
      normalizeCacheKey(`${base}?format=text`, 'application/json'),
      'https://60s.example/v3/weibo?format=text',
    )
    assert.equal(normalizeCacheKey(`${base}?format=txt`), normalizeCacheKey(`${base}?format=text`))
    // 非法 format / 无法满足的 Accept 不进入边缘缓存（回源由上游返回 400/406）
    assert.equal(normalizeCacheKey(`${base}?format=xml`), null)
    assert.equal(normalizeCacheKey(base, 'image/png'), null)
    // limit 保留在键里，与 format 一起排序
    assert.equal(
      normalizeCacheKey(`${base}?limit=20&utm_source=x`, 'text/markdown'),
      'https://60s.example/v3/weibo?format=markdown&limit=20',
    )
    // v3 聚合仍只允许常见 limit/per 形态
    assert.equal(
      normalizeCacheKey('https://60s.example/v3/hot/aggregate?limit=20&per=3', 'text/markdown'),
      'https://60s.example/v3/hot/aggregate?format=markdown&limit=20&per=3',
    )
    assert.equal(normalizeCacheKey('https://60s.example/v3/hot/aggregate?limit=20&per=5'), null)
    // v2 键不受影响（不追加 format）
    assert.equal(normalizeCacheKey('https://60s.example/v2/weibo', 'text/markdown'), 'https://60s.example/v2/weibo')
  })
})

describe('新鲜度与 Cache-Control', () => {
  it('新鲜期边界：<120s 为 hit，120–720s 为 stale，≥720s 为 expired；聚合 partial 缩短到 15s', () => {
    assert.equal(freshWindowMs(AGGREGATE_PATH, false), FRESH_TTL_MS)
    assert.equal(freshWindowMs(AGGREGATE_PATH, true), PARTIAL_FRESH_TTL_MS)
    assert.equal(freshWindowMs('/v2/weibo', true), FRESH_TTL_MS)

    const now = 1_000_000
    assert.equal(evaluateFreshness(now - 0, now, FRESH_TTL_MS), 'hit')
    assert.equal(evaluateFreshness(now - (FRESH_TTL_MS - 1), now, FRESH_TTL_MS), 'hit')
    assert.equal(evaluateFreshness(now - FRESH_TTL_MS, now, FRESH_TTL_MS), 'stale')
    assert.equal(evaluateFreshness(now - (STALE_TTL_MS - 1), now, FRESH_TTL_MS), 'stale')
    assert.equal(evaluateFreshness(now - STALE_TTL_MS, now, FRESH_TTL_MS), 'expired')
    // partial 15s 后即进入 stale
    assert.equal(evaluateFreshness(now - (PARTIAL_FRESH_TTL_MS - 1), now, PARTIAL_FRESH_TTL_MS), 'hit')
    assert.equal(evaluateFreshness(now - PARTIAL_FRESH_TTL_MS, now, PARTIAL_FRESH_TTL_MS), 'stale')
    // 无效时间戳直接过期
    assert.equal(evaluateFreshness(Number.NaN, now, FRESH_TTL_MS), 'expired')
  })

  it('对外 Cache-Control 与存储副本 Cache-Control 符合约定', () => {
    assert.equal(
      clientCacheControl('/v2/weibo', false),
      `public, max-age=${CLIENT_MAX_AGE_SECONDS}, s-maxage=120, stale-while-revalidate=600`,
    )
    assert.equal(
      clientCacheControl(AGGREGATE_PATH, false),
      'public, max-age=30, s-maxage=120, stale-while-revalidate=600',
    )
    assert.equal(
      clientCacheControl(AGGREGATE_PATH, true),
      'public, max-age=15, s-maxage=15, stale-while-revalidate=105',
    )
    assert.equal(storedCacheControl(), 'public, max-age=720, s-maxage=720')
    assert.equal(STALE_CACHE_CONTROL, 'public, max-age=0, s-maxage=0')
    assert.equal(FORCE_CACHE_CONTROL, 'no-store')
  })
})

describe('响应体校验与 partial 识别', () => {
  it('聚合 JSON：仅 code=200 且 data.partial=true 时标记 partial', () => {
    const partial = JSON.stringify({ code: 200, message: 'ok', data: { items: [], platforms: [], partial: true } })
    const full = JSON.stringify({ code: 200, message: 'ok', data: { items: [], platforms: [], partial: false } })
    assert.deepEqual(inspectCacheablePayload(AGGREGATE_PATH, 'application/json; charset=utf-8', enc(partial)), {
      valid: true,
      partial: true,
    })
    assert.deepEqual(inspectCacheablePayload(AGGREGATE_PATH, 'application/json', enc(full)), {
      valid: true,
      partial: false,
    })
    // 非聚合接口即使 body 带 partial 也不缩短新鲜期
    assert.deepEqual(inspectCacheablePayload('/v2/weibo', 'application/json', enc(partial)), {
      valid: true,
      partial: false,
    })
  })

  it('业务失败响应、非法 JSON、空文本不写入缓存', () => {
    assert.equal(
      inspectCacheablePayload('/v2/weibo', 'application/json', enc(JSON.stringify({ code: 500, message: 'err' })))
        .valid,
      false,
    )
    assert.equal(inspectCacheablePayload('/v2/weibo', 'application/json', enc('<html>oops</html>')).valid, false)
    assert.equal(inspectCacheablePayload('/v2/weibo', 'text/plain', enc('')).valid, false)
    assert.equal(inspectCacheablePayload('/v2/weibo', 'text/plain', enc('   ')).valid, false)
    assert.equal(inspectCacheablePayload('/v2/weibo', 'text/plain', enc('微博热搜\n1. 测试')).valid, true)
    // 无 code 字段的普通 JSON 对象仍允许缓存
    assert.equal(inspectCacheablePayload('/v2/weibo', 'application/json', enc('{"items":[1]}')).valid, true)
  })

  it('v3 顶层数组可缓存，错误体不可缓存，聚合 partial 仍能识别', () => {
    const arr = enc(JSON.stringify([{ title: '热搜', url: 'https://example.com' }]))
    assert.deepEqual(inspectCacheablePayload('/v3/weibo', 'application/json; charset=utf-8', arr), {
      valid: true,
      partial: false,
    })
    // 本地 v3 榜单同样返回顶层数组
    assert.deepEqual(inspectCacheablePayload('/v3/hupu', 'application/json', arr), { valid: true, partial: false })
    // v3 错误体（即便状态码异常为 200）不能写入缓存
    assert.equal(
      inspectCacheablePayload('/v3/weibo', 'application/json', enc(JSON.stringify({ error: { code: 'X' } }))).valid,
      false,
    )
    assert.equal(inspectCacheablePayload('/v3/weibo', 'application/json', enc('null')).valid, false)
    assert.equal(inspectCacheablePayload('/v3/weibo', 'application/json', enc('"str"')).valid, false)
    // v3 聚合对象：partial 位于顶层
    assert.deepEqual(
      inspectCacheablePayload(
        '/v3/hot/aggregate',
        'application/json',
        enc(JSON.stringify({ items: [], partial: true })),
      ),
      { valid: true, partial: true },
    )
    assert.deepEqual(
      inspectCacheablePayload(
        '/v3/hot/aggregate',
        'application/json',
        enc(JSON.stringify({ items: [], partial: false })),
      ),
      { valid: true, partial: false },
    )
    // 非聚合 v3 接口即使带 partial 也不缩短新鲜期
    assert.deepEqual(
      inspectCacheablePayload('/v3/weibo', 'application/json', enc(JSON.stringify({ items: [], partial: true }))),
      { valid: true, partial: false },
    )
  })
})
