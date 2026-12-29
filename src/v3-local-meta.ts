// /v3 本地独有接口元数据：用于 /v3 索引与 OpenAPI 文档收录。
// 与 src/router-v3-local.ts 的注册路径一一对应（scripts/verify-endpoints.ts 会校验）。
export interface LocalV3QueryParam {
  name: string
  description: string
  required?: boolean
}

export interface LocalV3EndpointMeta {
  /** 相对 /v3 的路径，动态段用 :id（与 router-v3-local 注册写法一致） */
  path: string
  summary: string
  tag: '热搜榜单' | '生活服务' | '实用工具' | '趣味内容' | '新闻资讯'
  /** 是否支持 v3 通用 limit 参数（1-50） */
  limit?: boolean
  query?: LocalV3QueryParam[]
}

export const LOCAL_V3_ENDPOINTS: LocalV3EndpointMeta[] = [
  // --- 热榜 / 聚合 ---
  {
    path: '/hot/aggregate',
    summary: '全网热榜聚合',
    tag: '热搜榜单',
    limit: true,
    query: [
      { name: 'per', description: '每个平台返回条数，1-20，默认 3' },
      { name: 'listPer', description: '每个平台完整榜单（lists）返回条数，1-30，默认 10；传 30 获取全量' },
      { name: 'sources', description: '只聚合指定平台，逗号分隔，如 weibo,zhihu' },
    ],
  },
  { path: '/hupu', summary: '虎扑热榜', tag: '热搜榜单', limit: true },
  { path: '/ifeng', summary: '凤凰热榜', tag: '热搜榜单', limit: true },
  {
    path: '/juejin',
    summary: '掘金热榜',
    tag: '热搜榜单',
    limit: true,
    query: [{ name: 'category', description: '分类：backend/frontend/android/ios/ai/tools/life/read，默认 backend' }],
  },
  {
    path: '/51cto',
    summary: '51CTO 博客榜',
    tag: '热搜榜单',
    limit: true,
    query: [{ name: 'type', description: '榜单类型：day 日榜 / week 周榜，默认 day' }],
  },
  { path: '/36kr', summary: '36氪热榜', tag: '热搜榜单', limit: true },
  { path: '/nodeseek', summary: 'NodeSeek 新帖', tag: '热搜榜单', limit: true },
  { path: '/v2ex', summary: 'V2EX 热帖', tag: '热搜榜单', limit: true },
  { path: '/lowendtalk', summary: 'LowEndTalk 热帖', tag: '热搜榜单', limit: true },
  { path: '/sspai', summary: '少数派热榜', tag: '热搜榜单', limit: true },
  { path: '/huxiu', summary: '虎嗅热榜', tag: '热搜榜单', limit: true },
  { path: '/baidu/movie', summary: '百度电影榜', tag: '热搜榜单', limit: true },
  {
    path: '/apple-music',
    summary: 'Apple Music 热歌榜',
    tag: '热搜榜单',
    limit: true,
    query: [{ name: 'region', description: '地区代码，如 cn/us/jp，默认 cn' }],
  },
  {
    path: '/qq-music',
    summary: 'QQ 音乐热榜',
    tag: '热搜榜单',
    limit: true,
    query: [{ name: 'topid', description: '榜单 ID，如 26 热歌榜 / 62 飙升榜，默认 26' }],
  },
  { path: '/ncm-rank/list', summary: '网易云音乐榜单列表', tag: '热搜榜单', limit: true },
  {
    path: '/ncm-rank/:id',
    summary: '网易云音乐榜单详情',
    tag: '热搜榜单',
    limit: true,
  },
  { path: '/kuan', summary: '酷安热榜', tag: '热搜榜单', limit: true },
  { path: '/steam', summary: 'Steam 免费游戏', tag: '热搜榜单', limit: true },
  {
    path: '/github-trending',
    summary: 'GitHub 热榜',
    tag: '热搜榜单',
    limit: true,
    query: [
      { name: 'since', description: '时间范围：daily/weekly/monthly，默认 daily' },
      { name: 'lang', description: '编程语言，如 python / typescript' },
    ],
  },
  {
    path: '/world-news',
    summary: '国际新闻头条',
    tag: '新闻资讯',
    limit: true,
    query: [{ name: 'source', description: '媒体来源：google/aljazeera/bbc/cnn，默认 google' }],
  },

  // --- 生活 / 工具 ---
  {
    path: '/weather/local',
    summary: 'IP 定位实时天气',
    tag: '生活服务',
    query: [{ name: 'location', description: '手动指定城市名，留空按请求 IP 自动定位' }],
  },
  {
    path: '/bing/history',
    summary: '必应壁纸往期列表',
    tag: '生活服务',
    limit: true,
    query: [{ name: 'limit', description: '返回壁纸数量，1-8，默认 7' }],
  },
  {
    path: '/hash',
    summary: '哈希与编码转换',
    tag: '实用工具',
    query: [{ name: 'text', description: '待转换文本（必填），也兼容旧参数 content', required: true }],
  },
  {
    path: '/google-translate',
    summary: 'Google 翻译',
    tag: '实用工具',
    query: [
      { name: 'text', description: '待翻译文本（必填）', required: true },
      { name: 'from', description: '源语言，默认 auto' },
      { name: 'to', description: '目标语言，默认 zh-CN' },
    ],
  },
  {
    path: '/daily-eng',
    summary: '每日一句英语',
    tag: '趣味内容',
    query: [{ name: 'date', description: '日期，格式 YYYY-MM-DD，默认今天' }],
  },
  {
    path: '/simkl-trending',
    summary: '流媒体热门榜（TMDB）',
    tag: '热搜榜单',
    limit: true,
    query: [
      { name: 'type', description: '榜单类型：tv/movies/anime，默认 tv' },
      { name: 'network', description: '播出平台过滤（仅 tv）' },
    ],
  },
  {
    path: '/health',
    summary: '健康计算器',
    tag: '实用工具',
    query: [
      { name: 'height', description: '身高（cm），50-300', required: true },
      { name: 'weight', description: '体重（kg），10-300', required: true },
      { name: 'gender', description: '性别：male/female', required: true },
      { name: 'age', description: '年龄，1-150', required: true },
    ],
  },
  {
    path: '/password',
    summary: '随机密码生成',
    tag: '实用工具',
    query: [
      { name: 'length', description: '密码长度，默认 16' },
      { name: 'numbers', description: '是否包含数字，默认 true' },
      { name: 'symbols', description: '是否包含符号，默认 true' },
      { name: 'lowercase', description: '是否包含小写字母，默认 true' },
      { name: 'uppercase', description: '是否包含大写字母，默认 true' },
      { name: 'excludeSimilar', description: '排除易混淆字符，默认 true' },
      { name: 'excludeAmbiguous', description: '排除歧义字符，默认 true' },
    ],
  },
  {
    path: '/password/check',
    summary: '密码强度检测',
    tag: '实用工具',
    query: [{ name: 'password', description: '待检测密码（必填）', required: true }],
  },

  // --- 日历 / 电影 / 趣味 ---
  {
    path: '/lunar',
    summary: '农历信息',
    tag: '生活服务',
    query: [{ name: 'date', description: '公历日期，格式 YYYY-MM-DD，默认今天' }],
  },
  {
    path: '/lunar/calendar',
    summary: '万年历',
    tag: '生活服务',
    query: [
      { name: 'year', description: '年份，默认当年' },
      { name: 'month', description: '月份 1-12，默认当月' },
    ],
  },
  { path: '/moyu', summary: '摸鱼日历', tag: '趣味内容' },
  {
    path: '/maoyan/all/movie',
    summary: '猫眼历史票房',
    tag: '热搜榜单',
    limit: true,
    query: [{ name: 'date', description: '日期，格式 YYYY-MM-DD，默认最新' }],
  },
  {
    path: '/maoyan/showing',
    summary: '猫眼在映电影',
    tag: '热搜榜单',
    limit: true,
    query: [{ name: 'city', description: '城市 ID，默认全国' }],
  },
  {
    path: '/maoyan/coming',
    summary: '猫眼待映电影',
    tag: '热搜榜单',
    limit: true,
    query: [{ name: 'city', description: '城市 ID，默认全国' }],
  },
  { path: '/dad-joke', summary: '英文冷笑话', tag: '趣味内容' },
  {
    path: '/geng',
    summary: '梗百科',
    tag: '趣味内容',
    query: [{ name: 'id', description: '梗条目 ID（非负整数），不传随机返回' }],
  },
]
