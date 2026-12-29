import { z } from '@hono/zod-openapi'
import { load } from 'cheerio'
import { HTTPException } from 'hono/http-exception'

import fuelRegions from '../data/fuel-regions.json' with { type: 'json' }
import { withCache } from '../lib/cache.ts'
import { fetchText } from '../lib/fetch.ts'
import { DATETIME_FORMAT, dayjs, TZ_SHANGHAI } from '../lib/time.ts'

const CACHE_TTL = 60 * 60 * 1000

const FuelItemSchema = z.object({
  name: z.string(),
  price: z.number(),
  priceText: z.string(),
})

const FuelTrendSchema = z.object({
  nextAdjustment: z.string(),
  nextAdjustmentAt: z.number().int(),
  nextAdjustmentText: z.string(),
  direction: z.string(),
  changeTon: z.number(),
  changeTonText: z.string(),
  changeLiterMin: z.number(),
  changeLiterMax: z.number(),
  changeLiterText: z.string(),
  description: z.string(),
})

export const FuelPriceSchema = z.object({
  region: z.string(),
  trend: FuelTrendSchema.nullable(),
  items: z.array(FuelItemSchema),
  url: z.string(),
  updated: z.string(),
  updatedAt: z.number().int(),
})

const sortedFuelRegions = fuelRegions.toSorted((a, b) => a.region.length - b.region.length)

// 本地微调（非上游代码）：桌面版 www 在部分网络环境会超时/被 WAF 拦截，移动版 m 同一运营方且
// 路径结构一致（调价预测往往还更及时），故先取移动版、失败再回退桌面版。
const FUEL_BASES = ['http://m.qiyoujiage.com', 'http://www.qiyoujiage.com']

async function fetchFuelPrice(target: (typeof sortedFuelRegions)[number]) {
  const now = dayjs().tz(TZ_SHANGHAI)
  let lastError: unknown = null

  for (const base of FUEL_BASES) {
    const url = `${base}${target.url}`
    let html: string
    try {
      html = await fetchText(url, {}, 8000)
    } catch (error) {
      lastError = error
      continue
    }

    const $ = load(html)
    const items: Array<{ name: string; price: number; priceText: string }> = []

    // 桌面版容器 id=youjia，移动版容器 class=content_youjia
    $('#youjia dl, .content_youjia dl').each((_, dl) => {
      const $dl = $(dl)
      const dts = $dl.find('dt')
      const dds = $dl.find('dd')

      dts.each((index, dt) => {
        const name = $(dt)
          .text()
          .trim()
          .replace(/^[^0-9]+/, '')
        const priceText = $(dds[index]).text().trim()
        const price = Number.parseFloat(priceText) || 0
        items.push({ name, price, priceText: `${price.toFixed(2)} 元/升` })
      })
    })

    // WAF 拦截页可能返回 200 但解析不出油价：换下一个源重试
    if (!items.length) {
      lastError = new HTTPException(502, { message: '上游服务返回了无效的数据' })
      continue
    }

    const trendDiv = $('#youjiaCont > div')
      .filter((_, el) => {
        const style = $(el).attr('style') || ''
        return style.includes('border') && style.includes('#EA5146')
      })
      .first()
    const trendText =
      [
        trendDiv,
        $('.tishi').first(),
        $('div[style*="border"]')
          .filter((_, el) => /下次油价/.test($(el).text()))
          .first(),
        $('#left > div').first(),
      ]
        .map((el) => el.text())
        .find((text) => /下次油价|预计(上调|上涨|下调|下跌|搁浅)/.test(text)) || ''
    const dateMatch = trendText.match(/下次油价(\d+月\d+日\d+时)调整/)
    const directionMatch = trendText.match(/预计(上调|上涨|下调|下跌|搁浅)/)
    const tonMatch = trendText.match(/(上调|下调)(\d+)元\/吨/)
    // 移动版元/升区间不带括号，桌面版带括号
    const literMatch = trendText.match(/\(?(\d+\.?\d*)元\/升[-~](\d+\.?\d*)元\/升\)?/)
    let trend: z.infer<typeof FuelTrendSchema> | null = null

    if (dateMatch || directionMatch) {
      const rawDirection = directionMatch ? directionMatch[1] : '搁浅'
      // 桌面版措辞是「上调/下调」，移动版是「上涨/下跌」，统一成上调/下调
      const direction = rawDirection === '上涨' ? '上调' : rawDirection === '下跌' ? '下调' : rawDirection
      const nextAdjustmentText = dateMatch ? dateMatch[1] : ''
      const nextMatch = /^(\d{1,2})月(\d{1,2})日(\d{1,2})时$/.exec(nextAdjustmentText)
      let nextAdjustment = ''
      let nextAdjustmentAt = 0
      if (nextMatch) {
        const year = now.year()
        let dt = dayjs.tz(
          `${year}-${nextMatch[1].padStart(2, '0')}-${nextMatch[2].padStart(2, '0')} ${nextMatch[3].padStart(2, '0')}:00:00`,
          TZ_SHANGHAI,
        )
        if (dt.isValid()) {
          if (dt.isBefore(now)) dt = dt.add(1, 'year')
          nextAdjustment = dt.format(DATETIME_FORMAT)
          nextAdjustmentAt = dt.valueOf()
        }
      }
      const changeTon = tonMatch ? Number.parseInt(tonMatch[2], 10) : 0
      const changeLiterMin = literMatch ? Number.parseFloat(literMatch[1]) : 0
      const changeLiterMax = literMatch ? Number.parseFloat(literMatch[2]) : 0
      const changeTonText = tonMatch ? `${direction}${tonMatch[2]}元/吨` : ''
      const changeLiterText =
        changeLiterMin && changeLiterMax ? `${changeLiterMin.toFixed(2)}元/升-${changeLiterMax.toFixed(2)}元/升` : ''
      const descParts: string[] = []
      if (nextAdjustmentText) descParts.push(`下次调价时间: ${nextAdjustmentText}`)
      if (direction !== '搁浅') {
        if (changeTonText) {
          descParts.push(`预计${changeTonText}${changeLiterText ? ` (${changeLiterText})` : ''}`)
        } else if (changeLiterText) {
          descParts.push(`预计${direction}${changeLiterText}`)
        } else {
          descParts.push(`预计${direction}`)
        }
      } else {
        descParts.push('预计搁浅（不调整）')
      }
      trend = {
        nextAdjustment,
        nextAdjustmentAt,
        nextAdjustmentText,
        direction,
        changeTon,
        changeTonText,
        changeLiterMin,
        changeLiterMax,
        changeLiterText,
        description: descParts.join('，'),
      }
    }

    return {
      region: target.region,
      trend,
      items,
      url,
      updated: now.format(DATETIME_FORMAT),
      updatedAt: now.valueOf(),
    }
  }

  throw lastError instanceof Error ? lastError : new HTTPException(502, { message: '上游服务请求失败' })
}

export function getFuelPrice(location: string, forceUpdate = false) {
  const target = sortedFuelRegions.find((entry) => entry.region.endsWith(location))
  if (!target) throw new HTTPException(400, { message: `暂不支持 ${location} 区域查询` })
  return withCache(`finance:fuel:${target.url}`, CACHE_TTL, () => fetchFuelPrice(target), forceUpdate)
}
