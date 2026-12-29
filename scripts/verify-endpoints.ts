// 校验前端面板注册的接口路径与后端路由表是否一致。
//
// 前端 public/app.js 的 EPS 列表是手工维护的，容易与后端路由漂移：
//   - 面板中引用了后端未注册的路径 → 用户点击即 404（阻断性错误，脚本以非 0 退出）
//   - 后端已注册但面板未接入      → 接口存在却无人使用（提示，不阻断）
//
// 前端自 v2.0.0 起统一调用 /v3 接口，校验范围为：
//   - 上游 v3 路由（src/v3/app.ts 运行时注册的路由）
//   - 本地独有 /v3 路由（src/router-v3-local.ts）
// 同时保留一项交叉检查：本地独有 /v3 路由必须在 /v2 路由表（src/router.ts）有同路径处理器。
//
// 用法：pnpm run verify:endpoints
//
// 注意：router.ts 采用路由懒加载（lazyService 工厂），注册语句跨多行书写。
// 这里按「整文件正扫 appRouter.get/all('字面量路径'」提取，不依赖单行格式。
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { createV3App } from '../src/v3/app.ts'
import { LOCAL_V3_ENDPOINTS } from '../src/v3-local-meta.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ROUTER_FILE = join(ROOT, 'src', 'router.ts')
const V3_LOCAL_FILE = join(ROOT, 'src', 'router-v3-local.ts')
const FRONTEND_FILE = join(ROOT, 'public', 'app.js')
const API_PREFIX = '/v2'
const V3_PREFIX = '/v3'

/** 把路由路径转成匹配正则，后端动态段（:id）视为任意非空片段 */
function toMatcher(path: string): RegExp {
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${escaped.replace(/:[^/]+/g, '[^/]+')}$`)
}

/** 提取后端 appRouter 上注册的路由，跳过被注释掉的待定路由 */
function parseBackendRoutes(source: string): string[] {
  const routes: string[] = []
  // 整文件扫描：懒加载写法下路径与 appRouter.get 不在同一行，逐行扫描会漏检
  const uncommented = source
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n')
  const pattern = /appRouter\.(?:get|all|post)\(\s*'([^']+)'/g

  for (const match of uncommented.matchAll(pattern)) {
    routes.push(API_PREFIX + match[1])
  }

  return routes
}

/** 提取前端 EPS 中引用的 /v3 路径（去掉 query 部分），跳过被注释掉的条目 */
function parseFrontendPaths(source: string): string[] {
  const paths = new Set<string>()
  const pattern = /path\s*:\s*'([^']+)'/g

  for (const line of source.split(/\r?\n/)) {
    if (line.trimStart().startsWith('//')) continue
    for (const match of line.matchAll(pattern)) {
      const raw = match[1]
      if (raw.startsWith(`${V3_PREFIX}/`)) paths.add(raw.split('?')[0])
    }
  }

  return [...paths]
}

const backendV2 = parseBackendRoutes(await readFile(ROUTER_FILE, 'utf-8'))
const frontendSource = await readFile(FRONTEND_FILE, 'utf-8')
const frontend = parseFrontendPaths(frontendSource)

// /v3 本地独有接口（router-v3-local.ts）复用 /v2 模块处理器：校验两者路径一一对应，
// 防止只在一侧注册导致 /v3 适配层 404 或 /v2 侧遗漏。
const v3LocalSource = await readFile(V3_LOCAL_FILE, 'utf-8')
const v3Local: string[] = []
for (const match of v3LocalSource.matchAll(/v3LocalRouter\.(?:get|all|post)\(\s*'([^']+)'/g)) {
  v3Local.push(V3_PREFIX + match[1])
}
const v2Suffixes = new Set(backendV2.map((route) => route.slice(API_PREFIX.length)))
const v3LocalMissing = v3Local.filter((route) => !v2Suffixes.has(route.slice(V3_PREFIX.length)))
if (v3LocalMissing.length) {
  console.error(`\n[error] 以下 ${v3LocalMissing.length} 个 /v3 本地接口在 /v2 路由表中没有同路径处理器：`)
  for (const route of v3LocalMissing) console.error(`  - ${route}`)
  process.exit(1)
}
console.log(`/v3 本地独有接口 ${v3Local.length} 个，均可在 /v2 找到同路径处理器`)

// 本地 v3 接口元数据（v3-local-meta.ts）决定 OpenAPI 文档与 /v3 索引收录哪些本地接口，
// 必须与 router-v3-local.ts 的注册路径一一对应，否则文档会漏收录或出现幽灵接口。
const metaPaths = new Set(LOCAL_V3_ENDPOINTS.map((endpoint) => endpoint.path))
const localSuffixes = new Set(v3Local.map((route) => route.slice(V3_PREFIX.length)))
const missingMeta = v3Local.filter((route) => !metaPaths.has(route.slice(V3_PREFIX.length)))
const missingRoute = [...metaPaths].filter((path) => !localSuffixes.has(path))
if (missingMeta.length || missingRoute.length) {
  console.error('\n[error] 本地 /v3 接口路由与 v3-local-meta.ts 元数据不一致：')
  for (const route of missingMeta) console.error(`  - 路由已注册但缺少元数据：${route}`)
  for (const path of missingRoute) console.error(`  - 元数据已登记但路由未注册：${V3_PREFIX}${path}`)
  process.exit(1)
}
console.log(`/v3 本地接口元数据 ${metaPaths.size} 条，与路由表一一对应`)

// 上游 v3 路由：运行时实例化 app 读取注册表（含动态段），过滤通配与文档类路由
const v3App = createV3App()
const v3Upstream = new Set<string>()
for (const route of v3App.routes) {
  const path = (route.basePath === '/' ? '' : route.basePath) + route.path
  if (!path.startsWith('/') || path.includes('*')) continue
  if (path === '/' || path === '/openapi.json' || path === '/docs') continue
  v3Upstream.add(V3_PREFIX + path)
}

const v3Routes = [...new Set([...v3Local, ...v3Upstream])]
const orphans = frontend.filter((path) => !v3Routes.some((route) => toMatcher(route).test(path)))
// 面板 EPS 之外，前端还有少量直连调用（聚合、天气、日历弹窗等），按字面量路径一并计入“已引用”
const isReferenced = (route: string): boolean => {
  if (frontend.some((path) => toMatcher(route).test(path))) return true
  const literal = route.split('/:')[0]
  return (
    frontendSource.includes(`'${literal}`) ||
    frontendSource.includes(`"${literal}`) ||
    frontendSource.includes(`\`${literal}`)
  )
}
const unused = v3Routes.filter((route) => !isReferenced(route))

console.log(
  `/v3 路由 ${v3Routes.length} 个（上游 ${v3Upstream.size} + 本地独有 ${v3Local.length}），前端引用 ${frontend.length} 个路径`,
)

if (unused.length) {
  console.warn(`\n[warn] 以下 ${unused.length} 个 /v3 接口已注册但未接入面板（非错误）：`)
  for (const route of unused) console.warn(`  - ${route}`)
}

if (orphans.length) {
  console.error(`\n[error] 以下 ${orphans.length} 个路径被前端引用但 /v3 未注册（访问会 404）：`)
  for (const path of orphans) console.error(`  - ${path}`)
  process.exit(1)
}

console.log('\n[ok] 前端引用的 /v3 接口路径均已在后端注册')
