// /v3 本地独有接口路由表：上游 v3 没有对应实现的接口，复用 /v2 的模块处理器，
// 以 /v3 前缀注册，并由 v3-local-contract 中间件转换为 v3 契约（去包装体 + 格式协商 + v3 错误体）。
//
// 约束与 router.ts 一致：app 路由路径必须写成字面量（verify-endpoints 脚本按字面量扫描），
// lazy 工厂只能在请求命中时执行。
import { Router } from '@oak/oak/router'

import { serviceHotAggregate } from './modules/hot-aggregate.module.ts'
import { serviceHupu } from './modules/hupu.module.ts'
import { serviceV2ex } from './modules/v2ex.module.ts'
import { service36Kr } from './modules/kr36.module.ts'
import { serviceJuejin } from './modules/juejin.module.ts'
import { serviceSspai } from './modules/sspai.module.ts'
import { serviceHuxiu } from './modules/huxiu.module.ts'
import { serviceNodeSeek } from './modules/nodeseek.module.ts'
import { serviceLowEndTalk } from './modules/lowendtalk.module.ts'
import { serviceAppleMusic } from './modules/applemusic.module.ts'
import { serviceQQMusic } from './modules/qqmusic.module.ts'
import { serviceNcm } from './modules/ncm.module.ts'
import { serviceKuan } from './modules/kuan.module.ts'
import { serviceIfeng } from './modules/ifeng.module.ts'
import { serviceHash } from './modules/hash.module.ts'
import { serviceGoogleTranslate } from './modules/google-translate.module.ts'
import { serviceDailyEng } from './modules/daily-eng/daily-eng.module.ts'
import { serviceStreaming } from './modules/tmdb/tmdb.module.ts'
import { serviceHealth } from './modules/health.module.ts'
import { servicePassword } from './modules/password/password.module.ts'
import { serviceWeather } from './modules/weather.module.ts'
import { serviceBaidu } from './modules/baidu.module.ts'
import { serviceSteam } from './modules/steam.module.ts'

import type { Middleware } from '@oak/oak'

type AnyHandler = (ctx: any, next: any) => Promise<unknown> | unknown

function lazyFn(factory: () => Promise<AnyHandler>): Middleware {
  let pending: Promise<AnyHandler> | null = null
  return async (ctx, next) => {
    const p = (pending ||= factory())
    try {
      const handler = await p
      return handler(ctx, next)
    } catch (e) {
      if (pending === p) pending = null
      throw e
    }
  }
}

const lazyService = lazyFn

export const v3LocalRouter = new Router({ prefix: '/v3' })

// --- 热榜 / 聚合（本地独有） ---
v3LocalRouter.get('/hot/aggregate', serviceHotAggregate.handle())
v3LocalRouter.get('/hupu', serviceHupu.handle())
v3LocalRouter.get('/ifeng', serviceIfeng.handle())
v3LocalRouter.get('/juejin', serviceJuejin.handle())
v3LocalRouter.get(
  '/51cto',
  lazyService(() => import('./modules/cto51.module.ts').then((m) => m.serviceCTO51.handle())),
)
v3LocalRouter.get('/36kr', service36Kr.handle())
v3LocalRouter.get('/nodeseek', serviceNodeSeek.handle())
v3LocalRouter.get('/v2ex', serviceV2ex.handle())
v3LocalRouter.get('/lowendtalk', serviceLowEndTalk.handle())
v3LocalRouter.get('/sspai', serviceSspai.handle())
v3LocalRouter.get('/huxiu', serviceHuxiu.handle())
v3LocalRouter.get('/baidu/movie', serviceBaidu.handleMovie())
v3LocalRouter.get('/apple-music', serviceAppleMusic.handle())
v3LocalRouter.get('/qq-music', serviceQQMusic.handle())
v3LocalRouter.get('/ncm-rank/list', serviceNcm.handleRank())
v3LocalRouter.get('/ncm-rank/:id', serviceNcm.handleRankDetail())
v3LocalRouter.get('/kuan', serviceKuan.handle())
v3LocalRouter.get('/steam', serviceSteam.handle())
v3LocalRouter.get(
  '/github-trending',
  lazyService(() => import('./modules/github-trending.module.ts').then((m) => m.serviceGithubTrending.handle())),
)
v3LocalRouter.get(
  '/world-news',
  lazyService(() => import('./modules/world-news.module.ts').then((m) => m.serviceWorldNews.handle())),
)

// --- 生活 / 工具（本地独有） ---
v3LocalRouter.get('/weather/local', serviceWeather.handleLocal())
v3LocalRouter.get(
  '/bing/history',
  lazyService(() => import('./modules/bing.module.ts').then((m) => m.serviceBing.handleHistory())),
)
v3LocalRouter.all('/hash', serviceHash.handle())
v3LocalRouter.all('/google-translate', serviceGoogleTranslate.handle())
v3LocalRouter.get('/daily-eng', serviceDailyEng.handle())
v3LocalRouter.get('/simkl-trending', serviceStreaming.handle())
v3LocalRouter.get('/health', serviceHealth.handle())
v3LocalRouter.get('/password', servicePassword.handle())
v3LocalRouter.get('/password/check', servicePassword.handleCheck())

// --- 日历 / 电影 / 二维码（重依赖，命中时加载） ---
v3LocalRouter.get(
  '/lunar',
  lazyService(() => import('./modules/lunar/lunar.module.ts').then((m) => m.serviceLunar.handle())),
)
v3LocalRouter.get(
  '/lunar/calendar',
  lazyService(() => import('./modules/lunar/lunar.module.ts').then((m) => m.serviceLunar.handleCalendar())),
)
v3LocalRouter.get(
  '/moyu',
  lazyService(() => import('./modules/moyu.module.ts').then((m) => m.serviceMoyu.handle())),
)
v3LocalRouter.get(
  '/maoyan/all/movie',
  lazyService(() => import('./modules/maoyan/maoyan.module.ts').then((m) => m.serviceMaoyan.handleAllMovie())),
)
v3LocalRouter.get(
  '/maoyan/showing',
  lazyService(() => import('./modules/maoyan/maoyan.module.ts').then((m) => m.serviceMaoyan.handleShowing())),
)
v3LocalRouter.get(
  '/maoyan/coming',
  lazyService(() => import('./modules/maoyan/maoyan.module.ts').then((m) => m.serviceMaoyan.handleComing())),
)

// --- 趣味（本地独有） ---
v3LocalRouter.get(
  '/dad-joke',
  lazyService(() => import('./modules/dad-joke/dad-joke.module.ts').then((m) => m.serviceDadJoke.handle())),
)
v3LocalRouter.get(
  '/geng',
  lazyService(() => import('./modules/geng/geng.module.ts').then((m) => m.serviceGeng.handle())),
)

// 路径匹配：把注册路径转成正则（:id → 任意非空段），用于 v3Bridge 判断是否交给本地 v3 路由
const localV3Matchers: RegExp[] = Array.from(v3LocalRouter.entries(), ([, route]) => {
  const escaped = route.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${escaped.replace(/:[^/]+/g, '[^/]+')}/?$`)
})

export function isLocalV3Path(pathname: string): boolean {
  return localV3Matchers.some((matcher) => matcher.test(pathname))
}

/** 导出给校验脚本使用：本地独有 v3 路径清单 */
export function getLocalV3Paths(): string[] {
  return Array.from(v3LocalRouter.entries(), ([, route]) => route.path)
}
