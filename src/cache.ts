// 通用 TTL 内存缓存：避免高频请求触发上游风控
// - 命中且未过期：直接返回缓存，不打上游
// - 未命中或已过期：请求上游，成功后写入缓存
// - 请求失败：staleTtl 内回退旧数据兜底，避免直接报错
// - force-update：跳过新鲜缓存直接回源，回源失败仍走 stale 兜底
// - 容量上限：避免无限制增长导致内存耗尽（DoS 防护）

import { AsyncLocalStorage } from 'node:async_hooks'

import { isForceUpdate } from './force-update-guard.ts'

export const MAX_CACHE_SIZE = 500

const store = new Map<string, { data: unknown; ts: number }>()
// 并发回源合并（Singleflight）：同一 key 缓存未命中或过期时，并发请求共享同一次 loader()，
// 避免缓存击穿瞬间向同一上游发出 N 倍请求触发风控。
const inflight = new Map<string, Promise<{ data: unknown; ts: number }>>()

/**
 * LRU 触碰：命中后把条目删掉再写回，挪到 Map 尾部。
 * Map 迭代按插入序，淘汰时删的「第一个键」才是真正最久未用的条目，
 * 而不是最早写入的热点条目。
 */
function touch(key: string, entry: { data: unknown; ts: number }) {
  store.delete(key)
  store.set(key, entry)
}

// ============ 数据时间追踪 ============
// 每个响应都该回答一个问题：这份数据是什么时候的？
// 前端用它在 Hero 卡显示「更新于」——比「用户打开页面的时间」准确得多，
// 服务端缓存命中时尤其明显（数据可能是几分钟前抓的，而不是「刚刚」）。
// 一个请求内可能多次调用 cached()（如天气同时取 IP 定位与出口 IP），取其最大值：
// 只要响应里有一部分是刚回源的，整份响应的新鲜度就至少到那一刻。
const dataTsStorage = new AsyncLocalStorage<number[]>()

/** 在「数据时间追踪」上下文中执行 fn（由中间件包裹整个请求） */
export function runWithDataTs<T>(fn: () => Promise<T>): Promise<T> {
  return dataTsStorage.run([], fn)
}

/** 记录一次数据时间：命中缓存记缓存条目的 ts，回源记当前时刻 */
function trackDataTs(ts: number) {
  dataTsStorage.getStore()?.push(ts)
}

/**
 * 读取本次请求的数据时间。
 * 返回 null 表示这个接口没走过缓存层（数据即抓即用），前端退回本地时刻即可。
 */
export function getDataTs(): number | null {
  const list = dataTsStorage.getStore()
  return list && list.length ? Math.max(...list) : null
}

export async function cached<T>(
  key: string,
  loader: () => Promise<T>,
  opts: {
    /** TTL 毫秒；也可按缓存内容动态决定（如聚合接口只拿到部分平台时只缓存很短时间） */
    ttl?: number | ((data: T) => number)
    staleTtl?: number
    cacheIf?: (data: T) => boolean
  } = {},
): Promise<T> {
  const { ttl = 5 * 60 * 1000, staleTtl = 2 * 60 * 60 * 1000, cacheIf } = opts
  const hit = store.get(key)
  const now = Date.now()
  const ttlMs = (data: T) => (typeof ttl === 'function' ? ttl(data) : ttl)

  // 缓存新鲜且未要求强制刷新时直接命中
  if (hit && now - hit.ts < ttlMs(hit.data as T) && !isForceUpdate()) {
    touch(key, hit)
    trackDataTs(hit.ts)
    return hit.data as T
  }

  try {
    let pending = inflight.get(key) as Promise<{ data: T; ts: number }> | undefined
    if (!pending) {
      pending = (async () => {
        const data = await loader()
        const fetchedAt = Date.now()
        // cacheIf：允许调用方声明「这次的结果不能当缓存用」（典型是探测失败的空结果）。
        // 不加这道闸的话，一次瞬时失败会被当成正常数据写进缓存、并一直命中到 ttl 结束，
        // 表现出来就是「某个功能某天突然失效，且要等到缓存过期才自己恢复」。
        // 不写缓存时旧值仍留在 store 里，下次失败照样能走下面的 stale 兜底
        if (!cacheIf || cacheIf(data)) {
          // 容量上限：超出时淘汰最久未使用的条目（LRU，命中会经 touch 挪到尾部）
          if (store.size >= MAX_CACHE_SIZE && !store.has(key)) {
            const firstKey = store.keys().next().value
            if (firstKey != null) store.delete(firstKey)
          }
          store.set(key, { data, ts: fetchedAt })
        }
        return { data, ts: fetchedAt }
      })()
      inflight.set(key, pending)
      // 用 .then(cleanup, cleanup) 而非 .finally()：避免在 pending reject 时产生未捕获的衍生 Promise
      const cleanup = () => {
        if (inflight.get(key) === pending) inflight.delete(key)
      }
      pending.then(cleanup, cleanup)
    }

    const res = await pending
    trackDataTs(res.ts)
    return res.data
  } catch (e) {
    if (hit && now - hit.ts < staleTtl) {
      touch(key, hit)
      trackDataTs(hit.ts)
      return hit.data as T
    }
    throw e
  }
}
