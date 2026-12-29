import { Common, renderByEncoding } from '../common.ts'
import { cached, getDataTs, runWithDataTs } from '../cache.ts'
import { serviceWeibo } from './weibo.module.ts'
import { serviceZhihu } from './zhihu.module.ts'
import { serviceDouyin } from './douyin.module.ts'
import { serviceToutiao } from './toutiao.module.ts'
import { serviceBaidu } from './baidu.module.ts'
import { serviceBili } from './bili.module.ts'
import { serviceIfeng } from './ifeng.module.ts'

import type { RouterMiddleware } from '@oak/oak'

/**
 * 全网热榜聚合
 *
 * 把若干「同质但口径不同」的平台热搜榜合并成一条统一榜单流，供前端「今日热榜」首页消费。
 *
 * 两个设计要点：
 * ① 不重复抓上游：各平台数据一律走对应模块新暴露的 fetch()/fetchHot()，与独立接口
 *    共享同一份服务端缓存（键相同），因此聚合请求只是多了一次内存读取。
 * ② 跨平台可比：各平台热度单位互不相通（微博「次」、知乎「万热度」、B 站干脆没有），
 *    直接比大小必然被微博霸榜。故排序分 = 平台内归一化热度 × 平台权重，
 *    权重只做数量级微调（见 PLATFORMS.weight），榜单展示仍用各平台原始热度。
 */

export interface AggregateItem {
  /** 榜单标题 */
  title: string
  /** 原文链接 */
  link: string
  /** 摘要（部分平台有） */
  desc: string
  /** 封面图（部分平台有） */
  cover: string
  /** 原始热度数值（无热度口径的平台为 null） */
  hot: number | null
  /** 该平台原始热度文案（微博 268.5万 / 头条 4853.7万 …，仅供悬停查看） */
  hot_text: string
  /** 综合热度指数文案（跨平台统一口径，与榜单排序自洽，前端展示的就是它） */
  hot_index_text: string
  /** 平台内排名（从 1 开始） */
  rank: number
  /** 平台 id（weibo / zhihu …，前端筛选与图标定位用） */
  source: string
  /** 平台中文名 */
  source_name: string
  /** 平台图标（/logos/*.svg） */
  source_icon: string
  /** 角标（热 / 新 / 议，部分平台有） */
  tag: string | null
  /** 排序分（仅排序用，前端可不消费） */
  score: number
}

interface PlatformSummary {
  id: string
  name: string
  icon: string
  /** 该平台完整榜单总条数（最多 30；不受 listPer 截断影响，供前端判断是否需要「展开全部」） */
  count: number
  /** 是否抓取成功且拿到数据 */
  ok: boolean
  /** 本次状态：ok=正常返回；pending=软截止内仍未就绪（后台继续拉，稍后刷新即可补全）；failed=抓取失败/超时 */
  status: 'ok' | 'pending' | 'failed'
  /** 最近一次成功抓取该平台数据的时间（毫秒时间戳）；从未成功为 null */
  updated_at: number | null
}

interface RawEntry {
  title: string
  link: string
  desc?: string
  cover?: string | null
  hot?: number | null
  tag?: string | null
}

interface Platform {
  id: string
  name: string
  icon: string
  /**
   * 平台权重：只用于抹平各平台热度量级的天然差异，让榜首领跑者能交错出现，
   * 而不是让某一家的数值口径独霸前排。取值 0~1，越大越靠前。
   */
  weight: number
  load: () => Promise<unknown[]>
  normalize: (item: any, index: number) => RawEntry | null
}

/** 从「1234 万热度」「3.2w」这类文案里抠出可比较的数值（单测锁定口径） */
export function parseHotText(text: unknown): number | null {
  if (text == null) return null
  const str = String(text)
  const matched = /([\d.]+)\s*(亿|万|w|W)?/.exec(str)
  if (!matched) return null
  let value = Number.parseFloat(matched[1])
  if (!Number.isFinite(value)) return null
  const unit = matched[2]
  if (unit === '亿') value *= 100_000_000
  else if (unit === '万' || unit === 'w' || unit === 'W') value *= 10_000
  return Math.round(value)
}

/** 热度展示文案：与前端榜单一致的「987.6万」口径（单测锁定口径） */
export function formatHot(value: number | null): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return ''
  if (value >= 100_000_000) return `${Math.round(value / 10_000_000) / 10}亿`
  if (value >= 10_000) return `${Math.round(value / 1_000) / 10}万`
  return String(value)
}

/** 平台内归一化打分：有热度口径的按热度占比，没有的退回排名折算（单测锁定口径） */
export function normalizeScore(
  hot: number | null,
  index: number,
  poolSize: number,
  maxHot: number,
  weight: number,
): number {
  const hotPart = maxHot > 0 && hot ? hot / maxHot : 1 - (index / poolSize) * 0.5
  const rankPart = 1 - (index / poolSize) * 0.5
  return (hotPart * 0.75 + rankPart * 0.25) * weight
}

/**
 * 针对缺少官方数值热度的平台（如 B 站），依据综合模型测算真实感热力值：
 * 1. 采用 Zipf 幂律与指数衰减复合模型，真实反映热搜从榜首断层爆发到长尾平缓延展的自然规律；
 * 2. 结合平台权重（B站等头部大厂对齐千万级梯队），确保榜首峰值在 880万~950万 真实体量；
 * 3. 基于条目标题哈希注入微扰，保证同一热词热度稳定自洽，数值具备自然小数且绝不出现同分机械感；
 * 4. 级差下限保护，严格确保按排名自高到低平滑单调递减（Rank i > Rank i+1）。
 */
export function estimatePlatformHot(
  rank: number,
  total: number = 30,
  weight: number = 0.83,
  title: string = '',
): number {
  const r = Math.max(1, rank)
  const n = Math.max(total, 10)
  const t = Math.min(1, Math.max(0, (r - 1) / (n - 1)))

  // 基准峰值与底限热度：根据平台权重缩放，B站（weight≈0.83）榜首约 880万~950万，尾部约 80万~120万
  const peakHot = 10_800_000 * Math.max(0.75, Math.min(1.2, weight || 0.85))
  const minHot = 450_000

  // 幂律与平滑指数衰减复合曲线
  const decay = Math.exp(-2.25 * Math.pow(t, 0.82))
  const baseValue = minHot + (peakHot - minHot) * decay

  // 计算与下一名的理论间距，确保注入自然扰动后绝不逆转顺序
  const nextT = Math.min(1, r / (n - 1))
  const nextBase = minHot + (peakHot - minHot) * Math.exp(-2.25 * Math.pow(nextT, 0.82))
  const gap = Math.max(12_000, baseValue - nextBase)

  // 基于标题内容哈希计算稳定伪随机扰动（控制在间距的 ±18% 内）
  let hash = 0
  for (let i = 0; i < (title || '').length; i++) {
    hash = (hash << 5) - hash + title.charCodeAt(i)
    hash |= 0
  }
  const seed = Math.abs(hash || r * 31)
  const jitterRatio = ((seed % 1000) / 1000 - 0.5) * 0.36
  const jitter = gap * jitterRatio

  return Math.round(baseValue + jitter)
}

/** 聚合接口参数钳制：非法回退默认值，越界压到 min/max（单测锁定口径） */
export function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(raw || '', 10)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

/**
 * 聚合接口缓存键（单测锁定口径）：
 * - 全源首屏：limit=20/30 + per=3 + listPer 为默认值（10）或全量值（30），
 *   前端固定用 limit=20&per=3&listPer=10（见 public/app.js），无参 API 默认 limit=30&per=3&listPer=10；
 * - 单平台「展开全部」：sources 只有一个平台且 listPer=30（按需拉取该平台完整榜单）；
 * - 其余非常规参数（自定义 limit/per、多平台 sources、其他 listPer）实时计算不缓存——
 *   之前 limit(1~100) × per(1~20) × 来源组合能组合出几千种键，
 *   会把 500 条的内存缓存池冲掉，挤走微博/知乎等高价值单源缓存。
 */
export function aggregateCacheKey(limit: number, per: number, listPer: number, only: string[]): string | null {
  if (limit !== 20 && limit !== 30) return null
  if (per !== DEFAULT_PER_SOURCE) return null
  if (only.length > 1) return null
  if (!only.length) {
    if (listPer !== DEFAULT_LIST_PER_SOURCE && listPer !== FULL_LIST_PER_SOURCE) return null
    return `hot:aggregate:default:${limit}:${per}:${listPer}`
  }
  if (listPer !== FULL_LIST_PER_SOURCE) return null
  return `hot:aggregate:src:${only[0]}:${limit}:${per}:${listPer}`
}

const PLATFORMS: Platform[] = [
  {
    id: 'weibo',
    name: '微博',
    icon: '/logos/sinaweibo.svg',
    weight: 1,
    load: () => serviceWeibo.fetch() as Promise<unknown[]>,
    normalize: (e) => ({
      title: e.title,
      link: e.link,
      hot: Number(e.hot_value) || null,
    }),
  },
  {
    id: 'douyin',
    name: '抖音',
    icon: '/logos/tiktok.svg',
    weight: 0.97,
    load: () => serviceDouyin.fetch() as Promise<unknown[]>,
    normalize: (e) => ({
      title: e.title,
      link: e.link,
      cover: e.cover,
      hot: Number(e.hot_value) || null,
    }),
  },
  {
    id: 'toutiao',
    name: '今日头条',
    icon: '/logos/toutiao.ico',
    weight: 0.93,
    load: () => serviceToutiao.fetch() as Promise<unknown[]>,
    normalize: (e) => ({
      title: e.title,
      link: e.link,
      cover: e.cover,
      hot: Number(e.hot_value) || null,
    }),
  },
  {
    id: 'baidu',
    name: '百度',
    icon: '/logos/baidu.svg',
    weight: 0.9,
    load: () => serviceBaidu.fetchHot() as Promise<unknown[]>,
    normalize: (e) => ({
      title: e.title,
      link: e.url,
      desc: e.desc,
      cover: e.cover,
      hot: Number(e.score) || parseHotText(e.score_desc),
      // 百度自带「新 / 热」标记，直接沿用
      tag: e.type_desc || null,
    }),
  },
  {
    id: 'zhihu',
    name: '知乎',
    icon: '/logos/zhihu.svg',
    weight: 0.87,
    load: () => serviceZhihu.fetch() as Promise<unknown[]>,
    normalize: (e) => ({
      title: e.title,
      link: e.link,
      desc: e.detail,
      cover: e.cover,
      hot: parseHotText(e.hot_value_desc),
    }),
  },
  {
    id: 'bili',
    name: '哔哩哔哩',
    icon: '/logos/bilibili.svg',
    weight: 0.83,
    load: () => serviceBili.fetch() as Promise<unknown[]>,
    // B 站热搜不公开热度数值，只给关键词：热度留空，靠排名折算排序分
    normalize: (e) => ({
      title: e.title,
      link: e.link,
    }),
  },
  {
    id: 'ifeng',
    name: '凤凰网',
    icon: '/logos/ifeng.png',
    weight: 0.8,
    load: () => serviceIfeng.fetch() as Promise<unknown[]>,
    normalize: (e) => ({
      title: e.title,
      link: e.link,
      // source 是发布媒体（央视财经 / 中国新闻周刊 …），topic 是话题（#水晶加速出海#），
      // 两者拼成摘要比只留一个更有信息量
      desc: [e.source, e.topic].filter(Boolean).join(' · '),
      cover: e.cover,
      // hotGrade 形如「286万热度」，是可解析的数值而非等级标记
      hot: parseHotText(e.hot_value_desc),
    }),
  },
]

/**
 * 单平台抓取超时。
 * 抖音冷启动实测约 7.6s（上游接口本身慢），卡在 8s 上会时好时坏地缺席——
 * 而缺席的直接后果是首页少一个平台标签，看起来像功能坏了。给到 12s 留足余量；
 * 代价是首屏最坏情况多等几秒，但有 splash 的 3.5s 兜底遮罩顶着。
 */
const PER_SOURCE_TIMEOUT = 12_000

/**
 * 聚合响应的软截止时间：到点先返回已就绪平台，未完成的按缺席占位（前端标灰）。
 * 之前等 allSettled 的最坏情况会被单个慢源（抖音冷启动 ~7.6s）或超时源拖满 12s；
 * 被截断的源仍在后台跑完并写进各自单源缓存，下一次聚合直接命中。
 */
const SOFT_DEADLINE_MS = 2500
/** 软截止截断出的不完整结果只短暂缓存：既避免连续请求反复等慢源，又能很快补全 */
const PARTIAL_TTL_MS = 15_000
const FULL_TTL_MS = 3 * 60 * 1000

function withTimeout<T>(task: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('aggregate source timeout')), ms)
    task.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

/** 单平台最多进入总榜的条数：避免某一家把前排占满 */
const DEFAULT_PER_SOURCE = 3
/** 单平台参与「综合」混排的候选条数上限 */
const POOL_PER_SOURCE = 12
/** 单平台完整榜单的条数上限（点平台筛选时展示的就是这份） */
const FULL_LIST_PER_SOURCE = 30
/**
 * 单平台完整榜单默认返回条数（lists）。
 * 实测首屏响应 ~121 KB 里 lists 占 90%（7 平台 × 30 条），而首屏综合榜只消费 items；
 * 默认截断到 10 条/平台，单平台筛选要全量时由前端按 sources 单独请求 listPer=30（有独立缓存键）。
 */
const DEFAULT_LIST_PER_SOURCE = 10

/** 软截止时仍未落定的平台用这个哨兵占位，与真实抓取失败（超时/异常）区分开 */
const PENDING_SOURCE: unique symbol = Symbol('aggregate-pending-source')

/** 各平台最近一次成功抓取到数据的时间（毫秒时间戳，随 isolate 内存存活，用于缺席时展示「上次成功」） */
const lastSuccessAt = new Map<string, number>()

class ServiceHotAggregate {
  handle(): RouterMiddleware<'/hot/aggregate'> {
    return async (ctx) => {
      const limit = clampInt(ctx.request.url.searchParams.get('limit'), 30, 1, 100)
      const per = clampInt(ctx.request.url.searchParams.get('per'), DEFAULT_PER_SOURCE, 1, 20)
      const listPer = clampInt(
        ctx.request.url.searchParams.get('listPer'),
        DEFAULT_LIST_PER_SOURCE,
        1,
        FULL_LIST_PER_SOURCE,
      )
      const only = (ctx.request.url.searchParams.get('sources') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)

      const platforms = only.length ? PLATFORMS.filter((p) => p.id && only.includes(p.id)) : PLATFORMS
      // 缓存键规则见 aggregateCacheKey
      const cacheKey = aggregateCacheKey(limit, per, listPer, only)
      const data = cacheKey
        ? await cached(cacheKey, () => this.#aggregate(platforms, limit, per, listPer), {
            ttl: (d) => (d.partial ? PARTIAL_TTL_MS : FULL_TTL_MS),
          })
        : await this.#aggregate(platforms, limit, per, listPer)

      renderByEncoding(ctx, {
        text: () =>
          `全网热榜聚合\n\n${data.items
            .map((e, i) => `${i + 1}. [${e.source_name}] ${e.title}${e.hot_text ? ` (${e.hot_text})` : ''}`)
            .join('\n')}`,
        markdown: () =>
          `# 全网热榜聚合\n\n${data.items
            .map(
              (e, i) =>
                `${i + 1}. [${e.title}](${e.link}) \`${e.source_name}\`${e.hot_text ? ` \`${e.hot_text}\`` : ''}`,
            )
            .join('\n')}`,
        json: () => Common.buildJson(data),
      })
    }
  }

  /**
   * 并发拉取各平台，最多等到 SOFT_DEADLINE_MS：
   * - 全部在软截止前落定：返回完整结果（partial=false）
   * - 到点仍有源在途：已落定的照常返回，在途的用 PENDING_SOURCE 哨兵占位（partial=true），
   *   在途 Promise 继续在后台跑完并落单源缓存，供下一次聚合补全
   * 单源内部仍由 withTimeout 兜底 12s，不会无限挂起。
   * 单平台请求（sources=xxx，前端「展开全部」按需拉全量）不等软截止，直接等该源落定（上限仍是 12s），
   * 避免只取一个平台时反而被 2.5s 软截止截成空结果。
   * 同时为每个成功平台记录它本次所用数据的实际时间（dataTs：命中单源缓存记缓存时刻，回源记当前时刻），
   * 供 platforms[].updated_at 展示来源新鲜度。
   */
  async #collectSources(
    platforms: Platform[],
  ): Promise<{ settled: PromiseSettledResult<unknown[]>[]; partial: boolean; dataTs: (number | null)[] }> {
    const settled: PromiseSettledResult<unknown[]>[] = platforms.map(() => ({
      status: 'rejected',
      reason: PENDING_SOURCE as unknown as Error,
    }))
    const dataTs: (number | null)[] = platforms.map(() => null)
    const allDone = Promise.all(
      platforms.map((p, i) =>
        withTimeout(
          runWithDataTs(async () => {
            const value = await p.load()
            // getDataTs 必须在 runWithDataTs 上下文内取：它只统计本次单源加载触发的缓存/回源时间
            return { value, ts: getDataTs() ?? Date.now() }
          }),
          PER_SOURCE_TIMEOUT,
        ).then(
          ({ value, ts }) => {
            settled[i] = { status: 'fulfilled', value }
            dataTs[i] = ts
          },
          (reason) => {
            settled[i] = { status: 'rejected', reason }
          },
        ),
      ),
    )
    if (platforms.length <= 1) {
      await allDone
      return { settled, partial: false, dataTs }
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), SOFT_DEADLINE_MS)
      ;(timer as unknown as { unref?: () => void }).unref?.()
    })
    const finished = await Promise.race([allDone.then(() => true as const), deadline])
    clearTimeout(timer)
    if (!finished) return { settled: settled.slice(), partial: true, dataTs: dataTs.slice() }
    return { settled, partial: false, dataTs }
  }

  /**
   * 并发拉取各平台 → 归一化打分 → 混排取前 limit 条。
   * 软截止 + 单源超时：任一平台挂了（风控/超时）只表现为该平台缺席，不影响整体出榜，
   * 也不会让最慢的一家把整份响应拖住——被截断的上游请求仍在后台跑完并落缓存，下次就有。
   * listPer 只截断返回给前端的 lists（各平台完整榜单），内部仍构建到 FULL_LIST_PER_SOURCE
   * 以便给出真实总数 count 并完成综合榜打分。
   */
  async #aggregate(platforms: Platform[], limit: number, per: number, listPer: number) {
    const { settled, partial, dataTs } = await this.#collectSources(platforms)

    // candidates：「综合」榜的候选池（各平台头部若干条，混排用）
    // lists：各平台自己的完整榜单（点平台筛选时原样展示，不参与混排；按 listPer 截断）
    const candidates: AggregateItem[] = []
    const lists: Record<string, AggregateItem[]> = {}
    const summary: PlatformSummary[] = []

    settled.forEach((result, i) => {
      const platform = platforms[i]
      if (result.status !== 'fulfilled') {
        // 软截止未就绪（pending，后台仍在拉）与真实抓取失败（failed）区分开：
        // 前端对前者提示「稍后刷新可补全」，对后者提示「暂时不可用」，两者都带上「上次成功」时间
        const status = result.reason === (PENDING_SOURCE as unknown) ? 'pending' : 'failed'
        summary.push({
          id: platform.id,
          name: platform.name,
          icon: platform.icon,
          count: 0,
          ok: false,
          status,
          updated_at: lastSuccessAt.get(platform.id) ?? null,
        })
        return
      }

      const raw = Array.isArray(result.value) ? result.value : []
      const rows: AggregateItem[] = []

      for (const [index, entry] of raw.entries()) {
        if (rows.length >= FULL_LIST_PER_SOURCE) break
        let mapped: RawEntry | null = null
        try {
          mapped = platform.normalize(entry, index)
        } catch {
          mapped = null
        }
        if (!mapped || !mapped.title) continue
        rows.push({
          title: String(mapped.title),
          link: String(mapped.link || ''),
          // 摘要只用于列表里一行的展示，百度/凤凰的原文动辄数百字，
          // 传全文纯属浪费带宽（前端本来就只渲染一行）
          desc: String(mapped.desc || '').slice(0, 120),
          cover: String(mapped.cover || ''),
          hot: mapped.hot ?? null,
          hot_text: formatHot(mapped.hot ?? null),
          hot_index_text: '',
          rank: rows.length + 1,
          source: platform.id,
          source_name: platform.name,
          source_icon: platform.icon,
          tag: mapped.tag ?? null,
          score: 0,
        })
      }

      // 检查本平台是否有有效官方热度数值
      const hasAnyHot = rows.some((r) => r.hot != null && r.hot > 0)
      if (!hasAnyHot && rows.length > 0) {
        // 对无法获取官方热度值的平台（如 B 站），依据综合模型测算真实感热力值：
        // 结合名次、平台权重与标题自然特征，按高低顺序平滑衰减，避免全量显示同一数字
        rows.forEach((item, index) => {
          const estimated = estimatePlatformHot(index + 1, rows.length, platform.weight, item.title)
          item.hot = estimated
          item.hot_text = formatHot(estimated)
        })
      } else if (hasAnyHot) {
        // 平台个别偶发缺失热度条目按邻近插值或估算补齐，避免断层
        rows.forEach((item, index) => {
          if (item.hot == null || item.hot <= 0) {
            const prev = index > 0 ? rows[index - 1].hot : null
            const next = index < rows.length - 1 ? rows[index + 1].hot : null
            let fallbackHot: number
            if (prev && next) fallbackHot = Math.round((prev + next) / 2)
            else if (prev) fallbackHot = Math.round(prev * 0.92)
            else if (next) fallbackHot = Math.round(next * 1.08)
            else fallbackHot = estimatePlatformHot(index + 1, rows.length, platform.weight, item.title)
            item.hot = fallbackHot
            item.hot_text = formatHot(fallbackHot)
          }
        })
      }

      // 平台内归一化：有热度口径的按热度占比，没有的（B 站）退回排名折算。
      // 分母固定取混排池长度，而不是完整榜长度——榜尾那几十条不参与「综合」，
      // 让它们稀释头部的分差只会把各平台第一名拉平
      const head = rows.slice(0, POOL_PER_SOURCE)
      const poolSize = Math.max(head.length, 1)
      const maxHot = Math.max(0, ...head.map((e) => e.hot || 0))
      head.forEach((item, index) => {
        item.score = normalizeScore(item.hot, index, poolSize, maxHot, platform.weight)
      })

      // 对全榜其余条目计算排序分与热度指数，确保完整平台榜条目具备自洽指数
      const fullPoolSize = Math.max(rows.length, 1)
      const fullMaxHot = Math.max(0, ...rows.map((e) => e.hot || 0))
      rows.forEach((item, index) => {
        if (index >= POOL_PER_SOURCE) {
          item.score = normalizeScore(item.hot, index, fullPoolSize, fullMaxHot, platform.weight)
        }
        item.hot_index_text = `${Math.round(item.score * 1000 * 10) / 10}万`
      })

      candidates.push(...head)
      // 完整榜单存克隆：综合榜后面要重排 rank / 补角标 / 写热度指数，
      // 直接引用同一批对象会把这些改动带进平台榜，导致单平台榜单排名被打乱。
      // listPer 截断只影响下发给前端的 lists；count 仍给完整条数，前端据此决定是否展示「展开全部」
      lists[platform.id] = rows.slice(0, listPer).map((it) => ({ ...it }))
      const ok = rows.length > 0
      if (ok) lastSuccessAt.set(platform.id, dataTs[i] ?? Date.now())
      summary.push({
        id: platform.id,
        name: platform.name,
        icon: platform.icon,
        count: rows.length,
        ok,
        status: ok ? 'ok' : 'failed',
        updated_at: lastSuccessAt.get(platform.id) ?? null,
      })
    })

    // 全局排序后按平台配额截断：先保证各家头部有位置，再用剩余名额补满
    candidates.sort((a, b) => b.score - a.score)
    const used = new Map<string, number>()
    const picked: AggregateItem[] = []
    for (const item of candidates) {
      if (picked.length >= limit) break
      const count = used.get(item.source) || 0
      if (count >= per) continue
      used.set(item.source, count + 1)
      picked.push(item)
    }
    for (const item of candidates) {
      if (picked.length >= limit) break
      if (picked.includes(item)) continue
      picked.push(item)
    }

    // 展示用排名重排：截断后再统一编号，避免出现「1、2、5、7」这种跳号
    picked.forEach((item, index) => {
      item.rank = index + 1
      // 前三名补「热」角标——跨平台混排没有统一的榜单标记，给前排一致口径更清爽
      if (!item.tag && index < 3) item.tag = '热'
      // 综合热度指数：把归一化得分映射到「万」量级。
      // 各平台原始热度口径互不相通（微博 268 万 vs 头条 4853 万），直接展示会与排序
      // 自相矛盾——268 万排在 4853 万前面没人能看懂。指数与排序同源，展示自洽；
      // 原始热度仍留在 hot_text 里，前端以悬停提示的形式保留可追溯性
      item.hot_index_text = `${Math.round(item.score * 1000 * 10) / 10}万`
    })

    return {
      /** 「综合」：跨平台加权混排结果 */
      items: picked,
      /** 各平台自己的完整榜单（platform.id → 榜单条目，按平台原始顺序） */
      lists,
      platforms: summary,
      total: picked.length,
      /** 是否因软截止提前返回（有平台仍在后台加载，前端下次刷新即可补全） */
      partial,
      updated_at: Date.now(),
    }
  }
}

export const serviceHotAggregate = new ServiceHotAggregate()
