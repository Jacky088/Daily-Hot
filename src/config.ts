import { env } from './runtime-env.ts'

// 所有变量经 runtime-env 读取：Workers 下读 fetch(request, env) 注入的值，
// Node / Bun / Deno 下回退到 process.env。业务代码不要直读 process.env。
//
// env() 派生的字段一律用 getter 惰性求值：Workers 下 setRuntimeEnv(env) 在
// 首个请求才执行，若在模块加载时求值（import 链触发），Dashboard 改的
// 环境变量会被 process.env 的旧快照吞掉。
export const config = {
  get host() {
    return env('HOST') || '0.0.0.0'
  },
  get port() {
    return env('PORT') ? +env('PORT')! : 4399
  },
  group: '595941841',
  groupLink: 'https://qm.qq.com/q/RpJXzgfAMG',
  author: '木木',
  github: 'https://github.com/Jacky088/Daily-Hot',
  skill: '/skill.md',
  skillsRepo: 'https://github.com/vikiboss/60s-skills',
  docs: 'https://60s-api.apifox.cn',
  get debug() {
    return !!env('DEBUG')
  },
  get overseas_first() {
    return !!env('OVERSEAS_FIRST')
  },
  get encodingParamName() {
    return env('ENCODING_PARAM_NAME') || 'encoding'
  },
  get trust_proxy() {
    const v = env('TRUST_PROXY')
    return v === '1' || v === 'true'
  },
  // TMDB API key：国外流媒体榜的数据源（免费注册 themoviedb.org 获取）。
  // 未配置时流媒体榜接口返回 503 配置提示，前端在卡片上渲染指引文案
  get tmdbApiKey() {
    return env('TMDB_API_KEY') || ''
  },
}

export const COMMON_MSG = `获取成功。开源地址 ${config.github}，反馈群 ${config.group}。`

// v2 弃用提示（与上游 v3 保持一致的时间线：2027-07-01 停止服务）
export const V2_DEPRECATION = {
  message: 'v2 已停止维护，请迁移至 v3；迁移指南：/skill.md；2027-07-01 后将停止服务。',
  deadline: '2027-07-01',
  sunset: 'Thu, 01 Jul 2027 00:00:00 GMT',
  warning: '299 - "v2 is deprecated and no longer maintained; migrate to /v3; guide: /skill.md; sunset: 2027-07-01"',
} as const
