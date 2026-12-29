const API = location.origin

// 平滑滚动开关：系统开启「减少动态」时退回瞬时跳转。
// 必须显式传给 scrollTo/scrollBy/scrollIntoView——JS 传的 behavior 优先级高于
// CSS 的 html{scroll-behavior}，只在 CSS 里降级对这些调用无效。
// 用 'instant' 而不是 'auto'：'auto' 表示「跟随 CSS 的 scroll-behavior」，
// 一旦哪天那段 CSS 兜底被删掉，这里就会悄悄退回平滑滚动
const SMOOTH = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'

// ============ P0: API 响应缓存 ============
// 缓存优先策略：30 分钟内切换分类/模块直接读缓存不重新请求，
// 手动点卡片 ↻ 才强制刷新（forceUpdate 绕过缓存）
const CACHE_TTL = 30 * 60 * 1000

// 发版时递增：让所有旧的 localStorage 缓存失效，
// 否则用户在 TTL 内会继续看到上一版缓存下来的渲染结果
// v18：天气定位链路修复（服务端改为按出口公网 IP 定位）。旧的 hero-weather 缓存里
// 存着「定位失败 → 默认城市」的结果，且要等 30 分钟 TTL 才过期，递增版本号让它立即失效
const CACHE_VERSION = 'v2.1.0'

// 清理已下线功能的残留键（如编辑布局的收藏/隐藏偏好），避免永久占空间
try {
  localStorage.removeItem('ep-pinned')
  localStorage.removeItem('ep-hidden')
} catch {}

function cacheGet(key) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const { ts, data } = JSON.parse(raw)
    if (Date.now() - ts > CACHE_TTL) {
      localStorage.removeItem(key)
      return null
    }
    return data
  } catch {
    return null
  }
}

// 缓存读取附带时间戳版本：renderData 用来显示「x 分钟前」
function cacheGetWithTs(key) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const { ts, data } = JSON.parse(raw)
    if (Date.now() - ts > CACHE_TTL) {
      localStorage.removeItem(key)
      return null
    }
    return { data, ts }
  } catch {
    return null
  }
}

// 相对时间：<1 分钟「刚刚」，<60 分钟「N 分钟前」，当天「HH:MM」，
// 更早「昨天」/「M-D HH:MM」。热榜用户最关心新鲜度，人话格式比绝对时间好读
function relTime(ts) {
  if (typeof ts !== 'number' || !isFinite(ts)) return ''
  const diff = Date.now() - ts
  if (diff < 60 * 1000) return '刚刚'
  if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + ' 分钟前'
  const d = new Date(ts),
    now = new Date()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const sameDay = d.toDateString() === now.toDateString()
  if (sameDay) return hm
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return `昨天 ${hm}`
  return `${d.getMonth() + 1}-${d.getDate()} ${hm}`
}

// 卡片级加载时间戳：load 成功（缓存命中或网络返回）时刷新，
// paintRelTimes 循环重绘（30s 间隔），保证「3 分钟前」随时间自然增长
const epLoadedAt = {}
function markEpLoaded(id, ts) {
  epLoadedAt[id] = ts
  const el = document.querySelector(`[data-ep-loaded="${id}"]`)
  if (el) {
    el.textContent = relTime(ts)
    el.hidden = false
  }
  heroRefreshTime()
}
function paintRelTimes() {
  document.querySelectorAll('[data-ep-loaded]').forEach((el) => {
    const t = relTime(epLoadedAt[el.dataset.epLoaded])
    if (t && el.textContent !== t) el.textContent = t
  })
}
setInterval(paintRelTimes, 30 * 1000)

// ============ 页首 Hero 卡（站点简介 + 数据统计） ============
// 卡片标题品牌 Logo：有官方标识的数据源用品牌图标替换 emoji。
// 两类来源：simple-icons 官方矢量图（按品牌色上色）与平台官网 favicon，
// 都落在 /logos/（构建期静态资源，离线可用）。加载失败时 onerror 回退回原 emoji
const CARD_LOGOS = {
  // === 新闻资讯 (news) ===
  '60s': '60s.svg',
  history: 'history.svg',
  weibo: 'sinaweibo.svg',
  zhihu: 'zhihu.svg',
  bili: 'bilibili.svg',
  douyin: 'tiktok.svg',
  toutiao: 'toutiao.svg',
  aljazeera: 'aljazeera.svg',
  bbcnews: 'bbcnews.svg',
  cnnnews: 'cnn.svg',
  bdhot: 'baidu.svg',
  bdtieba: 'bdtieba.svg',
  quark: 'quark.svg',
  ifeng: 'ifeng.svg',
  dongchedi: 'dongchedi.svg',
  hupu: 'hupu.svg',

  // === 科技资讯 (tech) ===
  nodeseek: 'nodeseek.svg',
  v2ex: 'v2ex.svg',
  let: 'let.svg',
  hn: 'ycombinator.svg',
  itnews: 'itnews.svg',
  kuan: 'coolapk.svg',
  '36kr': '36kr.svg',
  sspai: 'sspai.svg',
  huxiu: 'huxiu.svg',
  juejin: 'juejin.svg',
  'gh-trending': 'github.svg',
  cto51: '51cto.svg',
  itrank: 'ithome.svg',

  // === 影视娱乐 (ent) ===
  'maoyan-showing': 'maoyan.svg',
  'maoyan-coming': 'maoyan.svg',
  maoyan: 'maoyan.svg',
  douban: 'douban.svg',
  'douban-tv-cn': 'douban.svg',
  'douban-tv-global': 'douban.svg',
  'douban-show-cn': 'douban.svg',
  'douban-show-global': 'douban.svg',
  bdtv: 'bdtv.svg',
  bdmovie: 'bdmovie.svg',
  'simkl-tv': 'netflix.svg',
  'simkl-movies': 'netflix.svg',
  'simkl-anime': 'netflix.svg',
  ncm: 'neteasecloudmusic.svg',
  applemusic: 'applemusic.svg',
  qqmusic: 'qqmusic.svg',
  epic: 'epicgames.svg',
  steam: 'steam.svg',
  lyric: 'lyric.svg',
  changya: 'changya.svg',

  // === 实用工具 (tools) ===
  baike: 'baike.svg',
  health: 'health.svg',
  qr: 'qr.svg',
  hash: 'hash.svg',
  og: 'og.svg',
  ip: 'ip.svg',
  whois: 'whois.svg',
  pwd: 'pwd.svg',
  pwdchk: 'pwdchk.svg',
  timestamp: 'timestamp.svg',
  rmb: 'rmb.svg',
  salary: 'salary.svg',
  mortgage: 'mortgage.svg',
  kinship: 'kinship.svg',
  unit: 'unit.svg',
  json: 'json.svg',
  uuid: 'uuid.svg',
  base64img: 'base64img.svg',
  textstat: 'textstat.svg',
  ua: 'ua.svg',
  dns: 'dns.svg',
  unshort: 'unshort.svg',
  pomodoro: 'pomodoro.svg',
  decision: 'decision.svg',
  bing: 'bing.svg',

  // === 生活信息 (life) ===
  wnow: 'wnow.svg',
  wfc: 'wfc.svg',
  exrate: 'exrate.svg',
  fuel: 'fuel.svg',
  gold: 'gold.svg',
  calendar: 'calendar.svg',
  lunar: 'lunar.svg',
  moyu: 'moyu.svg',

  // === 趣味内容 (fun) ===
  duanzi: 'duanzi.svg',
  dadjoke: 'dadjoke.svg',
  hitokoto: 'hitokoto.svg',
  kfc: 'kfc.svg',
  fabing: 'fabing.svg',
  geng: 'geng.svg',
  answer: 'answer.svg',
  g2048: 'g2048.svg',
  muyu: 'muyu.svg',

  // === 学习工具 (trans) ===
  awjs: 'awjs.svg',
  'daily-eng': 'daily-eng.svg',
  fanyi: 'youdao.svg',
  gtranslate: 'googletranslate.svg',
}

// ============ 顶栏搜索 ============
// 优先站内即时热词筛选 / 模糊搜源，兜底全网搜索引擎（必应/谷歌）。
// 选择搜索引擎写入 localStorage 记住。
const SEARCH_ENGINES = {
  bing: { name: '必应', url: 'https://www.bing.com/search?q=' },
  google: { name: '谷歌', url: 'https://www.google.com/search?q=' },
}

// 常见模块拼音、缩写与别名映射表
const EP_ALIASES = {
  '60s': ['60秒', '读懂世界', '每日早报', '简报', '新闻早报', '早报', '60s', 'news', 'zb'],
  history: ['历史上的今天', '历史', '今天', 'lishi', 'today', 'ls'],
  weibo: ['微博', '微博热搜', 'wb', 'weibo', '渣浪', '围脖'],
  zhihu: ['知乎', '知乎热榜', 'zh', 'zhihu', '逼乎'],
  bili: ['b站', '哔哩哔哩', 'bilibili', 'bili', '小破站', '弹幕', 'bz'],
  douyin: ['抖音', '抖音热点', 'dy', 'douyin', '字节', '短视频'],
  toutiao: ['今日头条', '头条', 'tt', 'toutiao', 'jrtt'],
  aljazeera: ['半岛', '半岛电视台', 'aljazeera', '国际新闻'],
  bbcnews: ['bbc', '英国广播公司', 'bbcnews'],
  cnnnews: ['cnn', 'cnnnews'],
  bdhot: ['百度', '百度热搜', 'bd', 'baidu', '百度热榜'],
  bdtieba: ['贴吧', '百度贴吧', 'tieba', 'tb', 'bdtieba'],
  quark: ['夸克', '夸克资讯', 'quark', 'qk'],
  ifeng: ['凤凰', '凤凰网', 'ifeng', '凤凰热榜', 'fh'],
  dongchedi: ['懂车帝', '汽车', 'dcd', 'dongchedi', '车'],
  hupu: ['虎扑', '虎扑步行街', 'hp', 'hupu', '步行街', '直男'],
  nodeseek: ['nodeseek', 'ns', '主机', 'vps'],
  v2ex: ['v2ex', 'v2', 'v站', '威凸'],
  let: ['lowendtalk', 'let'],
  hn: ['hackernews', 'hn', 'hacker news'],
  itnews: ['it资讯', 'it之家', '科技资讯'],
  kuan: ['酷安', '基安', 'kuan', 'ka', '数码'],
  '36kr': ['36氪', '36kr', '36', 'kr', '创业'],
  sspai: ['少数派', 'sspai', '数字生活'],
  huxiu: ['虎嗅', 'huxiu', 'hx'],
  juejin: ['掘金', 'juejin', 'jj', '前端', '后端'],
  'gh-trending': ['github', 'git', 'gh', '开源', '代码', '项目'],
  cto51: ['51cto', 'cto', '博客'],
  itrank: ['it之家热榜', 'it之家', 'itrank'],
  'maoyan-showing': ['在映电影', '院线', '热映'],
  'maoyan-coming': ['待映电影', '即将上映', '预告'],
  maoyan: ['猫眼', '票房', '电影票房', 'my', 'maoyan'],
  douban: ['豆瓣', '豆瓣电影', 'db', 'douban', '影评'],
  'douban-tv-cn': ['华语剧集', '国产剧', '电视剧'],
  'douban-tv-global': ['全球剧集', '美剧', '韩剧', '日剧', '英剧'],
  'douban-show-cn': ['华语综艺', '国产综艺', '综艺'],
  'douban-show-global': ['全球综艺', '国外综艺'],
  bdtv: ['百度电视剧', '电视剧榜'],
  bdmovie: ['百度电影', '电影榜'],
  'simkl-tv': ['流媒体剧集', 'netflix', 'hbo', 'disney', 'simkl'],
  'simkl-movies': ['流媒体电影', '电影榜'],
  'simkl-anime': ['流媒体动漫', '动漫', '番剧', 'anime'],
  ncm: ['网易云', '网易云音乐', 'wyy', '163', '云音乐', '听歌'],
  applemusic: ['applemusic', 'apple music', '苹果音乐'],
  qqmusic: ['qq音乐', 'qq music', '企鹅音乐', '绿钻'],
  epic: ['epic', '喜加一', 'epic games', '白嫖'],
  steam: ['steam', '蒸汽平台', 'g胖', 'v社'],
  lyric: ['歌词', '查歌词', '搜歌词', 'geci'],
  changya: ['唱鸭', '弹唱'],
  baike: ['百度百科', '百科', '词条', 'baike', 'bk'],
  health: ['健康计算器', 'bmi', '体脂率', '基础代谢', '健康', '减肥'],
  qr: ['二维码', '二维码生成', 'qr', 'qrcode', 'erweima'],
  hash: ['哈希', 'md5', 'sha256', 'base64', 'hash', '加密'],
  wnow: ['天气', '实时天气', 'tq', 'weather', 'tianqi', '气温', '下雨', '温度'],
  wfc: ['天气预报', '预报', '7天天气', '未来天气'],
  exrate: ['汇率', '外汇', '美元', '欧元', '日元', '英镑', 'hl', 'huilv'],
  fuel: ['油价', '今日油价', '汽油', '柴油', '92', '95', '98', 'yj', 'youjia'],
  gold: ['金价', '黄金', '黄金价格', '周大福', 'gold', 'hj', 'huangjin'],
  calendar: ['日历', '万年历', '放假', '节假日', 'rili', 'wnl'],
  lunar: ['老黄历', '黄历', '农历', '阴历', '吉凶', '宜忌', 'hl'],
  moyu: ['摸鱼', '摸鱼办', '周五', '放假倒计时', 'moyu', 'my'],
  duanzi: ['段子', '搞笑', '笑话', 'duanzi'],
  dadjoke: ['冷笑话', '英文笑话', 'dadjoke'],
  hitokoto: ['一言', '句子', '语录', 'hitokoto', 'yiyan'],
  kfc: ['疯狂星期四', 'kfc', '肯德基', 'v50'],
  fabing: ['发疯文学', '发病', '发病文学'],
  geng: ['梗百科', '热梗', '梗', '小黑子', '吃瓜'],
  game2048: ['2048', '小游戏', '游戏', '2048游戏'],
  muyu: ['木鱼', '电子木鱼', '功德', '积德', '敲木鱼', 'muyu'],
  fanyi: ['翻译', '中英互译', '词典', 'fanyi', 'fy', 'translate'],
  timestamp: ['时间戳', '时间戳转换', 'unix时间戳', 'timestamp', 'sjc', 'shijianchuo'],
  rmb: ['人民币大写', '大写金额', '数字转大写', '财务大写', 'rmb', 'dx'],
  salary: ['工资计算器', '个税计算器', '五险一金', '税后工资', '薪资', 'salary', 'geshui'],
  mortgage: ['房贷计算器', '房贷', '等额本息', '等额本金', '公积金贷款', 'mortgage', 'fangdai'],
  kinship: ['亲戚称谓', '亲戚关系', '亲戚计算器', '亲戚称呼', '过年叫什么', 'kinship', 'qinqi'],
  unit: ['单位换算', '换算器', '长度换算', '重量换算', '温度换算', '存储换算', 'unit', 'huansuan'],
  json: ['json格式化', 'json校验', 'json美化', 'json压缩', 'json'],
  uuid: ['uuid生成', 'nanoid', 'guid', '随机id', '唯一标识', 'uuid'],
  base64img: ['base64', 'base64图片', '图片转base64', 'base64转换', 'dataurl'],
  textstat: ['字数统计', '字符统计', '字数', '文本统计', '阅读时长', 'textstat', 'zishu'],
  ua: ['ua检测', '浏览器信息', '设备信息', 'useragent', '分辨率', 'ua'],
  dns: ['dns查询', '域名解析', 'dns', 'nslookup', 'doh'],
  unshort: ['短链接还原', '短网址还原', '短链展开', '302重定向', 'unshort', 'dwz'],
  pomodoro: ['番茄钟', '番茄工作法', '倒计时', '计时器', '专注时钟', 'pomodoro', 'fanqie'],
  decision: ['今天吃什么', '随机决策', '大转盘', '摇骰子', '选择困难症', '抽签', 'decision'],
}

const POPULAR_MODULE_IDS = ['weibo', 'zhihu', '60s', 'gh-trending', '36kr', 'wnow', 'fuel', 'bili']

function highlightSearchQuery(text, query) {
  if (!text) return ''
  if (!query) return esc(text)
  const qClean = query.trim()
  if (!qClean) return esc(text)
  const safeQ = qClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = text.split(new RegExp(`(${safeQ})`, 'gi'))
  return parts
    .map((part) => {
      if (part.toLowerCase() === qClean.toLowerCase()) {
        return `<mark>${esc(part)}</mark>`
      }
      return esc(part)
    })
    .join('')
}

function matchSearchModules(q) {
  const query = q.trim().toLowerCase()
  if (!query || typeof EPS === 'undefined' || !Array.isArray(EPS)) return []
  const results = []
  for (const ep of EPS) {
    let score = 0
    const name = ep.name.toLowerCase()
    const id = ep.id.toLowerCase()
    const aliases = EP_ALIASES[ep.id] || []

    if (name === query || id === query) {
      score = 100
    } else if (aliases.some((a) => a.toLowerCase() === query)) {
      score = 95
    } else if (name.startsWith(query)) {
      score = 80
    } else if (name.includes(query)) {
      score = 65
    } else if (aliases.some((a) => a.toLowerCase().startsWith(query))) {
      score = 60
    } else if (aliases.some((a) => a.toLowerCase().includes(query))) {
      score = 50
    } else if (id.startsWith(query)) {
      score = 45
    } else if (id.includes(query)) {
      score = 35
    } else {
      const catObj = typeof CATS !== 'undefined' ? CATS.find((c) => c.id === ep.cat) : null
      if (catObj && catObj.name.toLowerCase().includes(query)) {
        score = 25
      }
    }

    if (score > 0) {
      results.push({ ep, score })
    }
  }
  return results
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((x) => x.ep)
}

function matchSearchHotItems(q) {
  const query = q.trim().toLowerCase()
  if (!query || !homeData) return { items: [], total: 0 }
  const matched = []
  const seen = new Set()

  for (const it of homeData.items || []) {
    if (!it.title) continue
    const t = it.title.toLowerCase()
    const d = (it.desc || '').toLowerCase()
    if (t.includes(query) || d.includes(query)) {
      const key = it.title.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').slice(0, 12)
      if (!seen.has(key)) {
        seen.add(key)
        matched.push(it)
      }
    }
  }

  for (const plat in homeData.lists || {}) {
    for (const it of homeData.lists[plat] || []) {
      if (!it.title) continue
      const t = it.title.toLowerCase()
      const d = (it.desc || '').toLowerCase()
      if (t.includes(query) || d.includes(query)) {
        const key = it.title.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').slice(0, 12)
        if (!seen.has(key)) {
          seen.add(key)
          matched.push(it)
        }
      }
    }
  }

  return {
    items: matched.slice(0, 6),
    total: matched.length,
  }
}

function initSiteSearch() {
  const form = document.getElementById('siteSearch')
  const input = document.getElementById('ssInput')
  const trigger = document.getElementById('ssEngineBtn')
  const menu = document.getElementById('ssEngineMenu')
  const clearBtn = document.getElementById('ssClearBtn')
  const suggest = document.getElementById('ssSuggest')
  if (!form || !input || !trigger || !menu || !suggest) return
  const items = [...menu.querySelectorAll('.ss-item')]

  let engine = 'bing'
  try {
    const saved = localStorage.getItem('search-engine')
    if (saved && SEARCH_ENGINES[saved]) engine = saved
  } catch {}

  let activeRowIndex = -1

  // 两个浮层（suggest / 引擎菜单）必须挂在 body 直下：顶栏 .topbar 自带
  // backdrop-filter，会形成 backdrop root——困在它内部的毛玻璃只能采样顶栏
  // 的玻璃底，磨不到后面的壁纸，材质退化成一层浑浊半透明（与万年历卡同款
  // 配方却是两种观感的根源，cat-panel 注释同款问题）。挪到 body 后采样根
  // 回到整页，与日历完全一致。
  // CSS 改为 fixed 定位，这里按锚元素（搜索框）实时算坐标：
  // 每次显隐、窗口 resize、顶栏两行换行变化时重新锚定。
  const anchorOverlay = (el, align) => {
    const r = form.getBoundingClientRect()
    // clientWidth 而非 innerWidth：后者含滚动条宽度，右对齐会差出一个滚动条的量
    const vw = document.documentElement.clientWidth
    el.style.top = r.bottom + (align === 'menu' ? 8 : 6) + 'px'
    if (align === 'menu') {
      el.style.left = 'auto'
      el.style.right = Math.max(8, vw - r.right) + 'px'
    } else {
      el.style.left = r.left - 1 + 'px'
      el.style.right = Math.max(8, vw - r.right - 1) + 'px'
    }
  }
  const mountOverlay = (el) => {
    if (el.parentElement !== document.body) document.body.appendChild(el)
  }
  const anchorOverlays = () => {
    if (!suggest.hidden) {
      mountOverlay(suggest)
      anchorOverlay(suggest, 'suggest')
    }
    if (menu.classList.contains('open')) {
      mountOverlay(menu)
      anchorOverlay(menu, 'menu')
    }
  }
  window.addEventListener('resize', anchorOverlays)

  // 维护搜索框 suggest-open 状态，确保浮层展开时 z-index 凌驾于顶栏右侧与时钟胶囊之上
  const updateSuggestOpenState = () => {
    const isEngineOpen = menu.classList.contains('open')
    const isSuggestVisible = !suggest.hidden
    form.classList.toggle('suggest-open', isEngineOpen || isSuggestVisible)
  }

  let suggestCloseTimer = null
  const setSuggestVisible = (visible) => {
    clearTimeout(suggestCloseTimer)
    if (visible) {
      mountOverlay(suggest)
      anchorOverlay(suggest, 'suggest')
      suggest.hidden = false
      requestAnimationFrame(() => suggest.classList.add('open'))
    } else {
      suggest.classList.remove('open')
      suggestCloseTimer = setTimeout(() => {
        if (!suggest.classList.contains('open')) suggest.hidden = true
      }, 220)
    }
    updateSuggestOpenState()
  }

  // 开合唯一写入：引擎下拉菜单显隐
  const setEngineMenuOpen = (open) => {
    if (open) {
      mountOverlay(menu)
      anchorOverlay(menu, 'menu')
      setSuggestVisible(false)
    }
    menu.classList.toggle('open', open)
    trigger.setAttribute('aria-expanded', String(open))
    updateSuggestOpenState()
  }

  const paint = () => {
    trigger.dataset.engine = engine
    trigger.setAttribute('aria-label', '选择搜索引擎，当前为' + SEARCH_ENGINES[engine].name)
    items.forEach((it) => it.setAttribute('aria-selected', String(it.dataset.engine === engine)))
    input.placeholder = '搜模块/热词，或回车' + SEARCH_ENGINES[engine].name + '搜…'
  }
  paint()

  trigger.onclick = (e) => {
    e.stopPropagation()
    setEngineMenuOpen(!menu.classList.contains('open'))
  }

  items.forEach((it) => {
    it.onclick = () => {
      engine = it.dataset.engine
      try {
        localStorage.setItem('search-engine', engine)
      } catch {}
      paint()
      setEngineMenuOpen(false)
      input.focus()
      renderSuggest(input.value.trim())
    }
  })

  // 键盘：引擎按钮上下键进菜单
  trigger.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    setEngineMenuOpen(true)
    const cur = items.findIndex((it) => it.dataset.engine === engine)
    items[cur > -1 ? cur : 0].focus()
  })
  menu.addEventListener('keydown', (e) => {
    const i = items.indexOf(document.activeElement)
    if (i < 0 || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
    e.preventDefault()
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
  })

  const executeSelection = (type, payload) => {
    setSuggestVisible(false)
    if (type === 'module') {
      const ep = typeof EPS !== 'undefined' && Array.isArray(EPS) ? EPS.find((x) => x.id === payload) : null
      if (ep && locateCardFn) {
        locateCardFn(ep)
      }
      input.blur()
    } else if (type === 'hot') {
      if (payload) {
        window.open(safeUrl(payload), '_blank', 'noopener')
      }
    } else if (type === 'filter') {
      if (curView !== 'home' && switchToHomeFn) {
        switchToHomeFn()
      }
      if (typeof window.toggleKeywordFilter === 'function') {
        window.toggleKeywordFilter(payload)
      }
      input.blur()
    } else if (type === 'web') {
      if (payload) {
        window.open(SEARCH_ENGINES[engine].url + encodeURIComponent(payload), '_blank', 'noopener')
      }
      input.blur()
    }
  }

  const executeDefault = (q) => {
    if (!q) {
      input.focus()
      return
    }
    const modules = matchSearchModules(q)
    const qLower = q.toLowerCase()
    if (modules.length > 0) {
      const best = modules[0]
      const aliases = EP_ALIASES[best.id] || []
      if (
        best.name.toLowerCase() === qLower ||
        best.id.toLowerCase() === qLower ||
        best.name.toLowerCase().includes(qLower) ||
        aliases.some((a) => a.toLowerCase() === qLower)
      ) {
        executeSelection('module', best.id)
        return
      }
    }
    const hotResult = matchSearchHotItems(q)
    if (hotResult.total > 0) {
      executeSelection('filter', q)
      return
    }
    executeSelection('web', q)
  }

  const renderSuggest = (q) => {
    const query = (q || '').trim()
    activeRowIndex = -1

    // 空输入态：全网热词云 + 常用数据源直达
    if (!query) {
      let topKws = []
      try {
        if (typeof extractHotKeywords === 'function' && homeData) {
          topKws = extractHotKeywords(homeData).slice(0, 6)
        }
      } catch {}

      const popModules =
        typeof EPS !== 'undefined' && Array.isArray(EPS)
          ? POPULAR_MODULE_IDS.map((id) => EPS.find((x) => x.id === id)).filter(Boolean)
          : []

      let html = ''
      if (topKws.length > 0) {
        html += `
          <div class="ss-group">
            <div class="ss-group-title">
              <span>🔥 全网实时热词</span>
              <span class="ss-group-count">点击即筛选</span>
            </div>
            <div class="ss-pills-wrap">
              ${topKws.map((kw) => `<button type="button" class="ss-kw-pill" data-kw="${esc(kw.word)}">${esc(kw.word)} <span class="ss-kw-cnt">${kw.count}</span></button>`).join('')}
            </div>
          </div>
        `
      }

      if (popModules.length > 0) {
        html += `
          <div class="ss-group">
            <div class="ss-group-title">
              <span>🧭 常用数据源直达</span>
            </div>
            <div class="ss-pills-wrap">
              ${popModules.map((ep) => `<button type="button" class="ss-mod-pill" data-ep-id="${esc(ep.id)}"><span class="ss-pill-icon">${ep.icon}</span> ${esc(ep.name)}</button>`).join('')}
            </div>
          </div>
        `
      }

      html += `
        <div class="ss-footer-hint">
          <span><kbd>/</kbd> 或 <kbd>Ctrl+K</kbd> 呼出</span>
          <span><kbd>↑</kbd><kbd>↓</kbd> 导航</span>
          <span><kbd>Esc</kbd> 关闭</span>
        </div>
      `
      suggest.innerHTML = html
      setSuggestVisible(true)
      return
    }

    // 非空态：数据源直达 + 站内热搜即时匹配 + 全网搜索兜底
    const modules = matchSearchModules(query)
    const hotResult = matchSearchHotItems(query)

    let html = ''

    if (modules.length > 0) {
      html += `
        <div class="ss-group">
          <div class="ss-group-title">
            <span>🧭 数据源直达</span>
            <span class="ss-group-count">${modules.length} 个结果</span>
          </div>
          ${modules
            .map((ep) => {
              const catObj = typeof CATS !== 'undefined' ? CATS.find((c) => c.id === ep.cat) : null
              const catName = catObj ? catObj.name.replace(/^[^\u4e00-\u9fa5a-zA-Z0-9]+/, '') : ep.cat
              return `
              <div class="ss-row ss-row-module" role="option" data-type="module" data-payload="${esc(ep.id)}">
                <span class="ss-row-icon">${ep.icon}</span>
                <div class="ss-row-body">
                  <div class="ss-row-title">${highlightSearchQuery(ep.name, query)}</div>
                  <div class="ss-row-sub">${esc(catName)} · 站内模块</div>
                </div>
                <span class="ss-row-badge">直达 ↵</span>
              </div>
            `
            })
            .join('')}
        </div>
      `
    }

    if (hotResult.items.length > 0) {
      html += `
        <div class="ss-group">
          <div class="ss-group-title">
            <span>🔥 站内热搜即时匹配</span>
            <span class="ss-group-count">${hotResult.total} 条相关</span>
          </div>
          ${hotResult.items
            .map((it, idx) => {
              const hot =
                typeof heatText === 'function'
                  ? heatText(it, it.rank || idx + 1, hotResult.items.length)
                  : it.hot_index_text || it.hot_text || ''
              const tagHtml = it.tag ? `<span class="ss-item-tag">${esc(it.tag)}</span>` : ''
              const hotHtml = hot ? `<span class="ss-row-heat">${esc(hot)}</span>` : ''
              const iconImg = it.source_icon
                ? `<img class="ss-source-icon" src="${esc(it.source_icon)}" alt="" onerror="this.style.display='none'">`
                : '<span class="ss-row-icon">📌</span>'
              return `
              <div class="ss-row ss-row-hot" role="option" data-type="hot" data-payload="${esc(it.link || '')}">
                ${iconImg}
                <div class="ss-row-body">
                  <div class="ss-row-title">${highlightSearchQuery(it.title, query)}</div>
                  <div class="ss-row-sub">${esc(it.source_name || '')}</div>
                </div>
                ${tagHtml}
                ${hotHtml}
                <span class="ss-row-jump">↗</span>
              </div>
            `
            })
            .join('')}
          <div class="ss-row ss-row-action" role="option" data-type="filter" data-payload="${esc(query)}">
            <span class="ss-row-icon">⚡</span>
            <div class="ss-row-body">
              <div class="ss-row-title">在主榜聚合筛选包含 “<strong>${esc(query)}</strong>” 的全部热搜 (${hotResult.total}条)</div>
              <div class="ss-row-sub">聚合全网热点 · 联动右侧热词透视</div>
            </div>
            <span class="ss-row-badge">回车筛选 ↵</span>
          </div>
        </div>
      `
    } else if (modules.length === 0) {
      html += `
        <div class="ss-group">
          <div class="ss-group-title"><span>🔥 站内热搜</span></div>
          <div style="padding: 6px 10px; font-size: 12px; color: var(--text-dimmer);">站内暂无包含 “${esc(query)}” 的热搜</div>
        </div>
      `
    }

    html += `
      <div class="ss-group">
        <div class="ss-group-title">
          <span>🌐 全网搜索</span>
        </div>
        <div class="ss-row ss-row-web" role="option" data-type="web" data-payload="${esc(query)}">
          <span class="ss-row-icon">🔍</span>
          <div class="ss-row-body">
            <div class="ss-row-title">在 <strong>${esc(SEARCH_ENGINES[engine].name)}</strong> 中搜索 “${esc(query)}”</div>
            <div class="ss-row-sub">外部全网搜索引擎 · 新标签页打开</div>
          </div>
          <span class="ss-row-badge">全网 ↗</span>
        </div>
      </div>
    `

    suggest.innerHTML = html
    setSuggestVisible(true)
  }

  // 键盘操作：上下选择、回车确认、Esc 退出
  input.addEventListener('keydown', (e) => {
    const rows = [...suggest.querySelectorAll('.ss-row')]
    if (e.key === 'ArrowDown') {
      if (suggest.hidden) {
        renderSuggest(input.value.trim())
        setSuggestVisible(true)
        return
      }
      if (rows.length === 0) return
      e.preventDefault()
      activeRowIndex = (activeRowIndex + 1) % rows.length
      rows.forEach((r, idx) => r.classList.toggle('active', idx === activeRowIndex))
      rows[activeRowIndex].scrollIntoView({ block: 'nearest' })
      return
    }
    if (e.key === 'ArrowUp') {
      if (suggest.hidden) return
      if (rows.length === 0) return
      e.preventDefault()
      activeRowIndex = (activeRowIndex - 1 + rows.length) % rows.length
      rows.forEach((r, idx) => r.classList.toggle('active', idx === activeRowIndex))
      rows[activeRowIndex].scrollIntoView({ block: 'nearest' })
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (activeRowIndex >= 0 && rows[activeRowIndex]) {
        const type = rows[activeRowIndex].dataset.type
        const payload = rows[activeRowIndex].dataset.payload
        executeSelection(type, payload)
      } else {
        executeDefault(input.value.trim())
      }
      return
    }
    if (e.key === 'Escape') {
      setSuggestVisible(false)
      input.blur()
      return
    }
  })

  // 输入监听
  input.addEventListener('input', () => {
    const val = input.value.trim()
    if (clearBtn) clearBtn.hidden = !input.value
    renderSuggest(val)
  })

  input.addEventListener('focus', () => {
    setEngineMenuOpen(false)
    if (clearBtn) clearBtn.hidden = !input.value
    renderSuggest(input.value.trim())
  })

  // 清空按钮
  if (clearBtn) {
    clearBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      input.value = ''
      clearBtn.hidden = true
      renderSuggest('')
      input.focus()
    })
  }

  // 浮层交互点击代理
  suggest.addEventListener('click', (e) => {
    const row = e.target.closest('.ss-row')
    if (row) {
      const type = row.dataset.type
      const payload = row.dataset.payload
      executeSelection(type, payload)
      return
    }
    const kwPill = e.target.closest('.ss-kw-pill')
    if (kwPill) {
      const kw = kwPill.dataset.kw
      input.value = kw
      if (clearBtn) clearBtn.hidden = false
      renderSuggest(kw)
      input.focus()
      return
    }
    const modPill = e.target.closest('.ss-mod-pill')
    if (modPill) {
      const epId = modPill.dataset.epId
      executeSelection('module', epId)
      return
    }
  })

  // 表单提交（兼容移动端软键盘搜索按钮）
  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const rows = [...suggest.querySelectorAll('.ss-row')]
    if (activeRowIndex >= 0 && rows[activeRowIndex]) {
      const type = rows[activeRowIndex].dataset.type
      const payload = rows[activeRowIndex].dataset.payload
      executeSelection(type, payload)
    } else {
      executeDefault(input.value.trim())
    }
  })

  // 点击外部收起
  document.addEventListener('click', (e) => {
    if (!form.contains(e.target)) {
      setEngineMenuOpen(false)
      setSuggestVisible(false)
    }
  })

  // 全局快捷键：/ 或 Ctrl+K / Cmd+K 聚焦呼出
  document.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase()
    const isInput = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable
    if (!isInput && (e.key === '/' || ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')))) {
      e.preventDefault()
      input.focus()
      input.select()
      setSuggestVisible(true)
      renderSuggest(input.value.trim())
    }
  })
}

// 卡片标题首图：命中映射用品牌 Logo，否则沿用 emoji；
// img 装载失败时整只换回 emoji，保证「看起来差一点」好过「显示破图」
function iconHtml(ep) {
  const file = CARD_LOGOS[ep.id]
  if (!file) return ep.icon
  return `<img class="card-logo" src="/logos/${file}" alt="" loading="lazy" onerror="this.outerHTML='${ep.icon}'">`
}

// 分组卡标题首图：分组本身无品牌属性，用组内首个成员的 Logo
// （猫眼电影榜 → 猫眼、网易云歌单组 → 网易云、免费游戏组 → Epic）
function groupIconHtml(group) {
  const ep = EPS.find((e) => e.id === group.tabs[0].ep)
  return ep ? iconHtml(ep) : group.icon
}

// 「更新于」与卡片「x 分钟前」同一数据源：取所有已加载卡片时间戳的最大值——
// 缓存命中显示的是这份数据当初落缓存的时刻、网络加载显示返回时刻，
// 每次打开页面都如实反映当前所见数据的新鲜度，随卡片陆续就绪自动刷新
function fmtFullTime(ts) {
  const d = new Date(ts)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
function heroRefreshTime() {
  const el = document.getElementById('heroTime')
  if (!el) return
  el.textContent = heroTimeText()
}

// Hero 时间戳的统一取值：各卡片加载时间(epLoadedAt)里最新的一条；
// 一条都没有(刚进页面/缓存全空)才显示「获取中…」。buildHero 直接用它预填——
// 此前切分类重渲染 hero 时永远先闪一下「获取中…」,等数据回来才恢复。
function heroTimeText() {
  const times = Object.values(epLoadedAt)
  return times.length ? fmtFullTime(Math.max(...times)) : '获取中…'
}
// 标题条大气光晕（替代原泡泡动画）：柔和的晨曦/晚霞环境光斑
const TITLE_BUBBLES = '<div class="cat-glow" aria-hidden="true"></div>'

// ---- Hero 卡里的图形（全部内联 SVG）----
// 三枚数据芯片原先用 emoji（🕒📊🗂）：字形随平台/字体变、彩色度也压不住灰度，
// 设计稿里是三个统一口径的小图标，只有换成 SVG 才能和字号、颜色一起控。
// 火焰形状是从设计稿里「描」出来的，不是抄图标库的：
// 设计稿那只焰是「中央一根高尖的焰身 + 左右两簇上翘的小火舌」，三个尖顶 + 两个缺口，
// 比过 Lucide / Heroicons / Phosphor / Tabler 的 flame 都不对（它们要么单尖、要么缺口太浅）。
// 好在设计稿是 2× 截图、边缘干净，于是直接在图标块内按亮度阈值抠出火焰，
// 做 Moore 邻域边界追踪 + RDP 简化，得到下面这条 45 点多边形。
// 客观校验（光栅化后与参考遮罩比）：IoU 0.969、面积比 1.006，差异只剩 1px 抗锯齿边——
// 而它显示时是 28.5×37.5 CSS px（2× 下正好 57×75 设备像素，与原图同分辨率），所以是像素级还原。
const HERO_FLAME_PATH =
  'M12.15 0.60 12.15 0.90 15.50 4.86 17.02 8.20 17.02 10.94 16.10 12.76 16.71 13.37 ' +
  '17.93 12.76 18.84 11.85 19.45 10.63 19.45 10.02 20.36 11.85 20.36 15.80 18.84 18.84 ' +
  '16.71 20.97 13.37 22.79 12.76 22.79 12.46 23.10 10.94 23.10 6.98 20.97 4.86 18.84 ' +
  '3.64 16.71 3.64 15.80 3.34 15.50 3.34 12.46 3.64 12.15 3.64 11.24 3.94 10.94 4.25 9.72 ' +
  '4.25 10.63 4.55 11.24 6.38 13.06 6.98 13.06 7.29 12.76 7.29 12.15 6.98 11.85 6.98 9.11 ' +
  '7.29 8.81 7.29 7.90 7.90 6.68 8.50 6.07 8.50 5.46 10.63 2.73 11.24 1.51 11.54 1.51Z'

const CAT_ICONS = {
  news: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/></svg>',
  tech: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/></svg>',
  ent: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="20" x="2" y="2" rx="2.18"/><line x1="7" x2="7" y1="2" y2="22"/><line x1="17" x2="17" y1="2" y2="22"/><line x1="2" x2="22" y1="12" y2="12"/><line x1="2" x2="7" y1="7" y2="7"/><line x1="2" x2="7" y1="17" y2="17"/><line x1="17" x2="22" y1="17" y2="17"/><line x1="17" x2="22" y1="7" y2="7"/></svg>',
  tools:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
  life: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>',
  fun: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>',
  trans:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z"/><path d="M6 6h10"/><path d="M6 10h10"/></svg>',
}

// Hero 千里江山图背景层：真迹裁片位图 + 原版朱砂日轮 / 缃金弦月（SVG 叠层，位置与辉光沿用原坐标）
function buildHeroShanshuiSvg(theme) {
  const isDark = theme === 'dark'
  const uid = isDark ? 'heroQLd' : 'heroQLl'
  const imgSrc = isDark ? '/qianli-hero-wide-dark.webp' : '/qianli-hero-wide-light.webp'

  const celestial = isDark
    ? `<defs>
        <radialGradient id="${uid}_mHalo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="rgba(228,198,138,0.34)"/>
          <stop offset="48%" stop-color="rgba(205,176,120,0.12)"/>
          <stop offset="100%" stop-color="rgba(205,176,120,0)"/>
        </radialGradient>
        <linearGradient id="${uid}_mBody" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#fbf3df"/>
          <stop offset="56%" stop-color="#e3ca98"/>
          <stop offset="100%" stop-color="#c39a5a"/>
        </linearGradient>
        <mask id="${uid}_crescent">
          <rect width="580" height="168" fill="white"/>
          <circle cx="461" cy="60" r="17" fill="black"/>
        </mask>
      </defs>
      <circle cx="450" cy="68" r="44" fill="url(#${uid}_mHalo)"/>
      <circle cx="450" cy="68" r="28" fill="none" stroke="rgba(218,192,138,0.20)" stroke-width="0.8" stroke-dasharray="2.5 4"/>
      <circle cx="450" cy="68" r="18" fill="url(#${uid}_mBody)" mask="url(#${uid}_crescent)"/>
      <path d="M352 46 L353 49.4 L356.4 50.4 L353 51.4 L352 54.8 L351 51.4 L347.6 50.4 L351 49.4 Z" fill="#ebd4a6" opacity="0.55"/>
      <circle cx="388" cy="56" r="1.3" fill="#f5e9cc" opacity="0.45"/>
      <circle cx="508" cy="48" r="1.2" fill="#e8c98a" opacity="0.42"/>
      <circle cx="322" cy="60" r="1.05" fill="#f5e9cc" opacity="0.32"/>`
    : `<defs>
        <radialGradient id="${uid}_sHalo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="rgba(186,58,36,0.24)"/>
          <stop offset="52%" stop-color="rgba(186,58,36,0.09)"/>
          <stop offset="100%" stop-color="rgba(186,58,36,0)"/>
        </radialGradient>
        <radialGradient id="${uid}_sCore" cx="38%" cy="34%" r="72%">
          <stop offset="0%" stop-color="#df7250"/>
          <stop offset="60%" stop-color="#b83726"/>
          <stop offset="100%" stop-color="#962819"/>
        </radialGradient>
      </defs>
      <circle cx="450" cy="68" r="44" fill="url(#${uid}_sHalo)"/>
      <circle cx="450" cy="68" r="28" fill="none" stroke="rgba(173,47,28,0.18)" stroke-width="0.8" stroke-dasharray="2.5 4"/>
      <circle cx="450" cy="68" r="19" fill="url(#${uid}_sCore)" opacity="0.68"/>`

  return `<img class="hero-shanshui-img" src="${imgSrc}" alt="" decoding="async" draggable="false">
    <svg class="hero-celestial-svg" viewBox="0 0 580 168" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
    ${celestial}
    </svg>`
}

function buildHeroSealSvg(theme) {
  const isDark = theme === 'dark'
  const inkTop = isDark ? '#cf4d34' : '#be3420'
  const inkBot = isDark ? '#9c2d1b' : '#962314'
  const glyphCol = isDark ? '#f7ecda' : '#fbf4e7'
  return `<svg class="hero-seal-svg" viewBox="0 0 64 64" aria-hidden="true">
    <defs>
      <filter id="heroSealDistress" x="-12%" y="-12%" width="124%" height="124%">
        <feTurbulence type="fractalNoise" baseFrequency="0.11" numOctaves="3" seed="7" result="noise"/>
        <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.9" xChannelSelector="R" yChannelSelector="G" result="warped"/>
        <feTurbulence type="fractalNoise" baseFrequency="0.45" numOctaves="2" seed="19" result="speck"/>
        <feColorMatrix in="speck" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.35 1.48" result="maskAlpha"/>
        <feComposite in="warped" in2="maskAlpha" operator="in"/>
      </filter>
      <linearGradient id="heroSealGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${inkTop}"/>
        <stop offset="100%" stop-color="${inkBot}"/>
      </linearGradient>
    </defs>
    <g filter="url(#heroSealDistress)">
      <rect x="3.5" y="3.5" width="57" height="57" rx="6" fill="url(#heroSealGrad)"/>
      <rect x="8.5" y="8.5" width="47" height="47" rx="3" fill="none" stroke="${glyphCol}" stroke-width="1.2" opacity="0.38"/>
      <text x="32" y="45.5" text-anchor="middle" fill="${glyphCol}"
            font-family="'Noto Serif SC','Source Han Serif SC','Songti SC','STSong',SimSun,serif"
            font-size="35" font-weight="700">热</text>
    </g>
  </svg>`
}

function syncHeroBackground() {
  const theme = document.documentElement.dataset.theme
  const isDark = theme === 'dark'
  document.querySelectorAll('.hero-shanshui').forEach((wrap) => {
    wrap.innerHTML = buildHeroShanshuiSvg(theme)
  })
  document.querySelectorAll('.hero-seal-wrap').forEach((wrap) => {
    wrap.innerHTML = buildHeroSealSvg(theme)
  })
  document.querySelectorAll('.hero-colophon-text').forEach((el) => {
    el.textContent = isDark ? '月照江山' : '烟波千里'
  })
  document.querySelectorAll('.hero-colophon-seal').forEach((el) => {
    el.textContent = isDark ? '暮' : '晓'
  })
}

function buildHero() {
  const el = document.createElement('section')
  el.className = 'hero hero-sunset'
  const theme = document.documentElement.dataset.theme
  const isDark = theme === 'dark'
  el.innerHTML = `
    <div class="hero-frame" aria-hidden="true"></div>
    <div class="hero-shanshui" aria-hidden="true">${buildHeroShanshuiSvg(theme)}</div>
    <div class="hero-main">
      <div class="hero-icon hero-seal-wrap" aria-hidden="true">${buildHeroSealSvg(theme)}</div>
      <div class="hero-body">
        <div class="hero-title">每日热榜<span class="hero-sub">一站览尽天下事</span></div>
        <p class="hero-desc">聚合微博、知乎、B站、抖音等主流平台实时热点，一页静观天下风向</p>
        <div class="hero-stats">
          <span class="hero-chip"><i class="hero-chip-dot" aria-hidden="true"></i><span>更新 <b id="heroTime">${heroTimeText()}</b></span></span>
          <span class="hero-chip"><span><b>${EPS.length}</b> 热榜源</span></span>
          <span class="hero-chip"><span><b>${CATS.length - 1}</b> 大分类</span></span>
        </div>
      </div>
      <div class="hero-colophon" aria-hidden="true">
        <span class="hero-colophon-text">${isDark ? '月照江山' : '烟波千里'}</span>
        <span class="hero-colophon-seal">${isDark ? '暮' : '晓'}</span>
      </div>
    </div>`
  return el
}

// ============ 天气卡（右栏顶部 · 按访客 IP 自动定位） ============
// 数据来自 /v3/weather/local：服务端按 IP 定位城市（含海外城市）后返回「实时天气 + 今日区间」。
// 服务端主源为 UAPI、腾讯天气兜底，两者字段结构一致，前端无需区分（source.provider 会说明实际生效的一方）。
// 走 cacheGet/cacheSet 的 30 分钟 TTL——天气变化慢，切分类重渲染也不必重复请求；
// 请求失败静默隐藏，绝不因天气影响首屏其它内容
let heroWeather = null
// 当前数据对应的缓存 key：手动指定城市与 IP 自动定位分开缓存，互不污染
let heroWeatherKey = ''
let heroWeatherLoading = false
// 天气卡的渲染状态：'idle' | 'loading' | 'ready' | 'failed'。
// 卡片会在右栏与抽屉之间被搬来搬去，宿主重建时节点也可能被连带清掉；
// 重建后必须按当前状态把卡补画回去，否则「定位中…」会一直挂着、
// 或者已经失败的卡又诈尸成加载态。状态与 DOM 分离才不会有这个歧义。
let heroWeatherState = 'idle'
// 失败静默期：天气失败不打扰用户，也避免快速切分类时反复重试打上游
let heroWeatherRetryAt = 0
// 编辑态：点击天气区展开「重新定位 / 手动输入城市」浮层
let heroWeatherEditing = false

// ---- 卡片落点：>1180px 在右栏，≤900px 在左侧抽屉，中间那段不显示 ----
// 卡片是**单例节点**，在两个宿主之间搬家，同一时刻只存在于一处。
// 不复制成两份：两份 DOM 会撞同一个 id，而且上面那套状态机只认一个节点。
// 也不写进任何会被 innerHTML 重建的模板里（renderRail 每次都重建右栏），
// 否则重建时节点连同降水动画的相位一起被丢掉。
// 两个宿主都用 display:contents：卡片不在时宿主不产生盒子，
// 不会在菜单与深色模式之间、或右栏卡片之间留下空档。
const HW_RAIL_MIN_WIDTH = 1280 // 大于这个宽度右栏才存在
const _HW_DRAWER_MAX_WIDTH = 900 // 小于等于这个宽度侧栏才收成抽屉
let heroWeatherEl = null
// 最近一次真正写入卡片 HTML 时使用的数据对象与编辑态：
// 同一份数据在切分类/重建宿主时只需搬动节点，不再重复 innerHTML 重写（图片重解码 + 动画重播会闪）
let heroWeatherPaintedRef = null
let heroWeatherPaintedEditing = null

function heroWeatherNode() {
  if (!heroWeatherEl) {
    heroWeatherEl = document.createElement('aside')
    heroWeatherEl.className = 'hero-weather'
    heroWeatherEl.id = 'heroWeather'
    heroWeatherEl.hidden = true
  }
  return heroWeatherEl
}

// 当前视口下卡片该待在哪个宿主：>1280px 放在右栏顶部，≤1280px 放置在左侧菜单 Logo 正下方（#sbWeather，中间视口与抽屉共用）
function weatherHost() {
  const w = window.innerWidth
  if (w > HW_RAIL_MIN_WIDTH) return document.getElementById('railWeather')
  return document.getElementById('sbWeather')
}

// 窄屏（≤900px）下天气卡住在默认收起的抽屉里：抽屉没开时先不落 DOM——
// 否则卡片里的 3D 图标/地貌图会在用户还没打开菜单时就 eager 下载。
// 抽屉打开时 setSidebarOpen() 会调 restoreHeroWeather() 按当前状态补画。
function weatherInClosedDrawer() {
  if (!MQ_DRAWER.matches) return false
  const shell = document.getElementById('appShell')
  return !(shell && shell.classList.contains('sidebar-open'))
}

// 把卡片搬进当前宿主，返回它此刻是否落在页面里。
// 同宿主重复调用是空操作（appendChild 到自己已有的父节点下不会改变顺序），
// 只有跨断点时才会真的换父节点——所以可以在 renderRail 里放心地每次调用
function placeWeatherCard() {
  const host = weatherHost()
  const node = heroWeatherNode()
  if (!host) {
    if (node.parentNode) node.remove()
    return false
  }
  if (node.parentNode !== host) host.appendChild(node)
  return true
}

// 手动指定的城市偏好：一旦设定就一直沿用它（跨刷新），点「重新定位」清除后回到 IP 定位
function heroCityPref() {
  try {
    return localStorage.getItem('hero-city') || ''
  } catch {
    return ''
  }
}
function setHeroCityPref(v) {
  try {
    if (v) {
      localStorage.setItem('hero-city', v)
    } else {
      localStorage.removeItem('hero-city')
    }
  } catch {}
}
function heroWeatherCacheKey(city) {
  return `cache:${CACHE_VERSION}:hero-weather${city ? `:${city}` : ''}`
}

// 天空背景：按中文描述关键词匹配（比 weather_code 更抗上游编码变化），
// 分白天/夜晚两套色；白字对比度由 CSS 里那层暗罩统一兜底
const HW_SKY_LOADING = 'linear-gradient(160deg,#2b394e,#3e4f66,#536782)'
const HW_SKY_DAY = 'linear-gradient(160deg,#1d6fe9,#3b82f6,#60a5fa)'

function hwIsDay(d) {
  if (d && d.force_night) return false
  if (d && d.force_day) return true
  const s = (d && d.sunrise) || {}
  const now = new Date()
  const minutes = now.getHours() * 60 + now.getMinutes()
  const toMin = (t) => {
    const m = /(\d{1,2}):(\d{2})/.exec(t || '')
    return m ? +m[1] * 60 + +m[2] : null
  }
  const rise = toMin(s.sunrise_desc),
    set = toMin(s.sunset_desc)
  // 有日出日落就按真实时段判断，缺失时退回 6:00-18:00
  return rise != null && set != null ? minutes >= rise && minutes < set : now.getHours() >= 6 && now.getHours() < 18
}

function hwSkyGradient(d) {
  const c = String((d.weather && d.weather.condition) || '')
  const day = hwIsDay(d)
  if (/雷/.test(c)) return 'linear-gradient(160deg,#1e2638,#2e3954,#47557e)'
  if (/雪|冰|冻/.test(c))
    return day ? 'linear-gradient(160deg,#5c728e,#889eb8,#bfd0e0)' : 'linear-gradient(160deg,#232d3d,#3b485d,#5a6980)'
  if (/雨/.test(c))
    return day ? 'linear-gradient(160deg,#2b4666,#436285,#6585a9)' : 'linear-gradient(160deg,#131f30,#1e3048,#324a68)'
  if (/雾|霾|沙|尘/.test(c)) return 'linear-gradient(160deg,#4f555e,#727982,#a1a8b0)'
  if (/阴/.test(c))
    return day ? 'linear-gradient(160deg,#21324a,#334764,#4e6688)' : 'linear-gradient(160deg,#141e2e,#202c3f,#31425c)'
  if (/多云/.test(c))
    return day ? 'linear-gradient(160deg,#1e63d5,#3b82f6,#60a5fa)' : 'linear-gradient(160deg,#111a33,#1c284c,#2d3d6e)'
  if (/晴/.test(c)) return day ? HW_SKY_DAY : 'linear-gradient(160deg,#0a1226,#142042,#233466)'
  return day ? 'linear-gradient(160deg,#1e63d5,#3b82f6,#60a5fa)' : 'linear-gradient(160deg,#111a33,#1c284c,#2d3d6e)'
}

// 天气装饰类型：背景渐变只表达「天空的色彩」，这里补上「看得见的天气符号」。
// 判定沿用与 hwSkyGradient 同一套关键词（比 weather_code 更抗上游编码变化），
// 并区分昼夜——晴天白天出太阳、夜里出月亮。
// 顺序即优先级：雷 > 雪 > 雨 > 雾霾 > 多云 > 阴 > 晴
function hwFxKind(d) {
  const c = String((d.weather && d.weather.condition) || '')
  const day = hwIsDay(d)
  if (/雷/.test(c)) return 'thunder'
  if (/雪|冰|冻/.test(c)) return 'snow'
  if (/雨/.test(c)) return 'rain'
  if (/雾|霾|沙|尘/.test(c)) return 'fog'
  if (/多云/.test(c)) return 'cloudy'
  if (/阴/.test(c)) return 'overcast'
  if (/晴/.test(c)) return day ? 'sun' : 'moon'
  return day ? 'cloudy' : 'moon'
}

// ---- 降水强度分档（1 小 / 2 中 / 3 大 / 4 暴）----
// 只影响雨滴、雪花的疏密与大小，不参与天气类型判定。
// 判定优先看描述文案：它和卡片上显示的那行字同源，
// 不会出现「写着小雨、雨却下成暴雨」这种自相矛盾的画面。
// 文案笼统到判不出来（只写「雨」）时，才退回用降水量 precipitation 分档。
// 阈值按中国气象局的**小时**降水量口径：小雨 ≤2.5 / 中雨 2.5~8 / 大雨 8~16 / 暴雨 >16（毫米）
function hwPrecipLevel(d, kind) {
  const w = d.weather || {}
  const c = String(w.condition || '')
  if (kind === 'snow') {
    if (/暴雪|大暴雪/.test(c)) return 4
    if (/大雪/.test(c)) return 3
    if (/中雪|雨夹雪|雨雪/.test(c)) return 2
    if (/小雪|阵雪|零星|飘雪|米雪/.test(c)) return 1
    // 雪没有可用的数值口径（上游给的是水当量，和积雪深度差着一个量级），按中等处理
    return 2
  }
  if (/特大暴雨|大暴雨|暴雨/.test(c)) return 4
  if (/大雨/.test(c)) return 3
  if (/中雨/.test(c)) return 2
  // 雷阵雨的雨势按大雨一档——「阵」字说明它是短时强降水，画面该是密的
  if (/雷/.test(c)) return 3
  if (/小雨|阵雨|毛毛雨|细雨|微雨|零星/.test(c)) return 1
  const p = w.precipitation
  if (Number.isFinite(p)) {
    if (p >= 16) return 4
    if (p >= 8) return 3
    if (p >= 2.5) return 2
    if (p > 0) return 1
  }
  return 2
}

// ---- 降水层：雨滴 / 雪花的随机分布图块 ----
// 为什么不用 CSS 的 radial-gradient 平铺：那是「每格一颗」的规则点阵，
// 相邻两格间距完全一致，放大看就是印刷网点，不像下雨/下雪。
// 这里改成用 JS 生成一张随机分布的 SVG 图块、再交给 CSS 平铺——
// 随机性来自每颗自己的坐标，平铺只负责铺满整块天空。
//
// 两条硬约束：
// 1) 图块要比可见区域大（360×240 / 300×200；桌面卡只有 286×148、手机横条 351×81），
//    这样平铺的周期性完全看不出来——图块比视野小的话，同一簇雨滴会按周期反复出现；
// 2) 每颗都约束在图块内、绝不越界，这样下落循环点上不会出现「半颗雨滴」。
//    下落位移严格等于图块高度，图块正好走一个周期。
//
// n = 图块内的颗数（下标 = 档位-1）；rx / s = 大小范围；op = 不透明度范围。
// 前后两层：front 近处（大、亮、快），back 远处（小、淡、慢），叠出纵深。
// 两层的图块面积不同（360×240 vs 300×200），所以「同面积里的颗数」才是真实密度——
// 后层 n 更小，视觉上才真的更稀。
// 画布尺寸的取法（两处都不能随便改）：
// · 高 160 —— 必须大于桌面天气卡的高度（148px），否则图块会在卡内纵向平铺、
//   同一簇雨滴上下重复出现；同时 160 也是「横条（高 81px）能看到一半」的上限，
//   再高横条里就只剩三分之一，小雨会空到看不出在下雨；
// · 宽 360 / 300 —— 大于 375px 视口下的横条宽度（351px），
//   两层宽度取 6:5（360:300）让它们的平铺周期错开，合成后的重复周期拉到 1800px，
//   宽屏横条上不会看到「同一簇雨滴又出现一次」。
// 颗数怎么定：横条只露出图块的 160 分之 81（约一半），所以卡里真正看到的颗数
// 只有图块颗数的一半左右，且随机落点会让这个数在整周期里上下浮动。
// 第一版按 10/18/30/46 配，结果小雨最稀的那一帧只剩 2 颗、小雪只剩 1 颗
// （远景层甚至 0），读起来就是「雨停了」——下限比均值更要紧，所以按
// 「最稀的一帧也还看得出在下」反推基数，再让档位往上翻：
// 相邻档位差约 1.4~1.5 倍、首尾差约 3.2 倍，截图里一眼能分出小雨和暴雨
const HW_PRECIP = {
  // 雨：细长雨丝（宽 0.5~1.1px、长 7~18px），冷白色 + 头亮尾淡的线性渐变。
  // 旧版是 rx 1.2~2 的纯白椭圆（2.4~4px 宽、不透明度最高 0.95），在 148px 高的卡片里
  // 读起来像白色米粒/雪粒；改成细丝后颗数压到约一半，靠细、长、快表现雨势。
  rain: {
    front: { w: 360, h: 160, n: [8, 11, 16, 24], rw: [0.7, 1.1], rh: [11, 18], op: [0.34, 0.52] },
    back: { w: 300, h: 160, n: [6, 8, 12, 18], rw: [0.5, 0.8], rh: [7, 12], op: [0.14, 0.26] },
  },
  snow: {
    front: { w: 360, h: 160, n: [10, 15, 22, 32], s: [0.85, 1.5], op: [0.55, 0.95] },
    back: { w: 300, h: 160, n: [5, 8, 12, 17], s: [0.6, 1.0], op: [0.3, 0.6] },
  },
}
// 下落速度（px/s）。雨要落得快才像雨：旧速度 23 / 10.6 px/s 走完 160px 要 7s / 15s，
// 慢得和雪花一个量级，也是它读起来像飘雪的原因之一。现在前层 80、后层 45：
// 小雨一循环约 2.3s / 4.1s，暴雨约 1.4s / 2.6s。雪保持原速（轻飘慢落）。
// 档位倍率：雨越大落得越快，雪同理（暴雪比小雪急）
const HW_PRECIP_SPEED = { rain: { front: 80, back: 45 }, snow: { front: 5.3, back: 2.6 } }
const HW_PRECIP_RATE = [0.87, 1, 1.16, 1.39]

// 图块按 种类:层:档位 缓存。天气卡每次重绘都会重建 DOM，
// 不缓存的话每次重绘所有雨滴都会瞬移一次（切视图回来能看到画面「抖一下」）
const HW_TILE_CACHE = new Map()

function hwPrecipTile(kind, layer, level) {
  const key = `${kind}:${layer}:${level}`
  const cached = HW_TILE_CACHE.get(key)
  if (cached) return cached

  const cfg = HW_PRECIP[kind][layer]
  const count = cfg.n[level - 1]
  const rnd = (a, b) => a + Math.random() * (b - a)
  const parts = []

  if (kind === 'rain') {
    // 头亮尾淡的渐变只定义一次（objectBoundingBox 坐标，每根雨丝各自拉伸）：
    // 底端是落点/头部最亮，向上拖尾渐隐到透明
    parts.push(
      '<defs><linearGradient id="r" x1="0" y1="1" x2="0" y2="0">' +
        '<stop offset="0" stop-color="#f2f8ff" stop-opacity="1"/>' +
        '<stop offset="0.35" stop-color="#dcebff" stop-opacity="0.7"/>' +
        '<stop offset="1" stop-color="#dcebff" stop-opacity="0"/>' +
        '</linearGradient></defs>',
    )
    for (let i = 0; i < count; i++) {
      const rw = rnd(cfg.rw[0], cfg.rw[1])
      const rh = rnd(cfg.rh[0], cfg.rh[1])
      // 每颗自带 ±3° 抖动：整层已有 -10° 倾角，若全部严格平行会像印刷排线
      const ang = rnd(-3, 3)
      // 旋转后仍完整落在图块内（半高 + 2.5px 余量对 x/y 都足够保守），
      // 保证下落循环接缝处不会出现「半根雨丝」
      const margin = rh / 2 + 2.5
      const cx = rnd(margin, cfg.w - margin)
      const cy = rnd(margin, cfg.h - margin)
      parts.push(
        `<rect x="${(-rw / 2).toFixed(2)}" y="${(-rh / 2).toFixed(2)}" width="${rw.toFixed(2)}" height="${rh.toFixed(2)}"` +
          ` rx="${(rw / 2).toFixed(2)}" fill="url(#r)" opacity="${rnd(cfg.op[0], cfg.op[1]).toFixed(2)}"` +
          ` transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${ang.toFixed(1)})"/>`,
      )
    }
  } else {
    // 雪花只在 defs 里画一次，其余全靠 <use> 引用——26 朵各写一遍路径太浪费
    parts.push(
      '<defs><g id="f" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round">' +
        '<path d="M8 1.4v13.2M2.28 4.7l11.44 6.6M13.72 4.7L2.28 11.3"/>' +
        '<path d="M8 3.6L6.2 1.8M8 3.6l1.8-1.8M8 12.4l-1.8 1.8M8 12.4l1.8 1.8"/>' +
        '</g></defs>',
    )
    for (let i = 0; i < count; i++) {
      const s = rnd(cfg.s[0], cfg.s[1])
      const half = 9 * s // 雪花臂展约 ±9（局部坐标 8±7.4），按缩放后的半径留边
      const x = rnd(half + 2, cfg.w - half - 2)
      const y = rnd(half + 2, cfg.h - half - 2)
      // 雪花中心在局部坐标 (8,8)：先平移到目标位置、再缩放，所以平移量要减掉 8s
      parts.push(
        `<use href="#f" opacity="${rnd(cfg.op[0], cfg.op[1]).toFixed(2)}"` +
          ` transform="translate(${(x - 8 * s).toFixed(1)} ${(y - 8 * s).toFixed(1)}) scale(${s.toFixed(2)})` +
          ` rotate(${Math.round(rnd(0, 60))} 8 8)"/>`,
      )
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cfg.w} ${cfg.h}">${parts.join('')}</svg>`
  const uri = `data:image/svg+xml,${encodeURIComponent(svg)}`
  HW_TILE_CACHE.set(key, uri)
  return uri
}

// 把图块落到 DOM 上。CSS 只写了平铺尺寸与下落动画，图块内容在这里注入——
// 布局（尺寸/位移）留在 CSS 里，内容和密度归 JS，两边各管各的才不会互相打架。
// 槽位沿用天气装饰层的约定：i3 = 近处，i6 = 远处
function applyHeroWeatherFx(box) {
  if (!box || !heroWeather) return
  const fx = box.querySelector('.hw-fx')
  if (!fx) return
  const kind = hwFxKind(heroWeather)
  // 雷雨的降水层与「雨」共用同一套雨滴图块
  const pk = kind === 'snow' ? 'snow' : kind === 'rain' || kind === 'thunder' ? 'rain' : null
  if (!pk) return
  const level = hwPrecipLevel(heroWeather, pk)
  const rate = HW_PRECIP_RATE[level - 1]
  ;[
    [3, 'front'],
    [6, 'back'],
  ].forEach(([slot, layer]) => {
    const el = fx.querySelector(`i:nth-of-type(${slot})`)
    if (!el) return
    // 图块与时长都走 CSS 变量：下落动画挂在 ::before 上（i 自己只负责倾角/摆动），
    // 内联写 backgroundImage / animationDuration 作用不到伪元素，必须用变量透传
    el.style.setProperty('--tile', `url("${hwPrecipTile(pk, layer, level)}")`)
    // 时长 = 图块高度 ÷ (基准速度 × 档位倍率)。
    // 这里的高度、CSS 的 background-size 高度、keyframes 的位移量**必须三处一致**：
    // 位移量比图块高度小一截，循环接缝处就会「跳一下」；比它大则每次循环漏掉一段。
    // 改任一处都要同时改另外两处（tilecheck / raincheck 会校验这一点）。
    const fallDur = (HW_PRECIP[pk][layer].h / (HW_PRECIP_SPEED[pk][layer] * rate)).toFixed(1)
    el.style.setProperty('--fall', `${fallDur}s`)
    if (pk === 'snow') el.style.setProperty('--sway', slot === 3 ? '8s' : '13s')
  })
}

// ---- 天气装饰：云 ----

// 会出云的天气：多云 / 阴 / 雨 / 雪 / 雷（雾霾走自己的雾带，不叠云）
// 统一 3D 气象图标资源映射（确保晴、月、多云、阴、雨、雷、雪全局风格一致）
function hwWeatherIconSrc(kind, isDay) {
  if (kind === 'sun') return '/sun-3d.webp'
  if (kind === 'moon') return '/moon-3d.webp'
  if (kind === 'cloudy') return isDay ? '/sun-cloud-3d.webp' : '/cloud-3d.webp'
  if (kind === 'overcast') return '/cloud-3d.webp'
  if (kind === 'rain') return '/rain-3d.webp'
  if (kind === 'thunder') return '/thunder-3d.webp'
  if (kind === 'snow') return '/snow-3d.webp'
  if (kind === 'fog') return '/cloud-3d.webp'
  return isDay ? '/sun-cloud-3d.webp' : '/moon-3d.webp'
}

function heroWeatherHtml(d, editing) {
  const w = d.weather || {}
  const t = d.today || {}
  const a = d.air_quality || {}
  // 城市名：优先 city（如「福州市」），去掉末尾「市」；定位失败时退化为 location.name
  const city = String((d.location && (d.location.city || d.location.name)) || '').replace(/市$/, '') || '无锡'
  // 未定位成功（用的是默认城市）时如实标注，避免用户误以为定位到了这里
  const isDefault = !!(d.source && d.source.mode === 'default')
  const condition = w.condition || '多云'
  const kind = hwFxKind(d)
  const isDay = hwIsDay(d)

  // 底部一行附加信息：今日区间 + 空气质量（AQI 无效/缺失时退回湿度；都没有就只留区间）
  const bits = []
  if (Number.isFinite(t.min_temperature) && Number.isFinite(t.max_temperature))
    bits.push(`${t.min_temperature}° ~ ${t.max_temperature}°`)
  else bits.push('15° ~ 24°')

  // 上游空气质量缺失时会用哨兵值占位（UAPI 实测 aqi=9999、quality="-"），
  // 以前直接拼成「- 9999」显示出来。这里统一校验：数值必须在 (0, 500]，质量文案去掉占位符
  const aqiVal = Number(a.aqi)
  const aqiOk = Number.isFinite(aqiVal) && aqiVal > 0 && aqiVal <= 500
  const aqiQuality = typeof a.quality === 'string' && !/^[-—–\s]*$/.test(a.quality) ? a.quality.trim() : ''
  if (aqiOk) bits.push(aqiQuality ? `${aqiQuality} ${Math.round(aqiVal)}` : `AQI ${Math.round(aqiVal)}`)
  else {
    const hum = Number(w.humidity)
    if (Number.isFinite(hum) && hum >= 0 && hum <= 100) bits.push(`湿度 ${Math.round(hum)}%`)
  }

  const tempVal = w.temperature != null ? String(w.temperature) : '17'

  // 下方常驻微缩沙丘地貌（无论晴、阴、雨、雪、夜间均常驻显示）
  const terrainHtml = `<div class="hw-terrain hw-terrain-${kind} ${isDay ? 'is-day' : 'is-night'}" aria-hidden="true">
      <img class="hw-terrain-img" src="/weather-terrain.webp" alt="" loading="eager" decoding="async">
    </div>`

  // 统一 3D 气象图标（上方浮动展示）
  const iconSrc = hwWeatherIconSrc(kind, isDay)
  const weatherIconHtml = `
    <div class="hw-icon-3d hw-icon-${kind}" aria-hidden="true">
      <img class="hw-icon-img" src="${iconSrc}" alt="" loading="eager">
    </div>`

  // 动态气象效果层（雨丝斜落、雪花飘摇、雷电闪光、星光闪烁等）
  const fxHtml = `<div class="hw-fx hw-fx-${kind}" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>`

  return `
    ${terrainHtml}
    ${fxHtml}
    ${weatherIconHtml}
    <div class="hw-content">
      <div class="hw-top-block">
        <div class="hw-city">
          <span class="hw-city-name">${esc(city)}</span>
          <span class="hw-cond">${esc(condition)}</span>
          <span class="hw-city-extra">
            <button type="button" class="hw-tip-btn" aria-label="更换城市" title="更换城市">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
            </button>
            ${isDefault ? '<span class="hw-def">默认</span>' : ''}
          </span>
        </div>
        <div class="hw-temp">${esc(tempVal)}<span class="hw-unit">°</span></div>
      </div>
      <div class="hw-sub" title="点击查看详细天气预报">${esc(bits.join(' · '))}</div>
    </div>
    <div class="hw-edit${editing ? ' show' : ''}"${editing ? '' : ' hidden'}>
      <button type="button" class="hw-edit-close" aria-label="关闭"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <div class="hw-edit-title"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a8 8 0 0 0-8 8c0 5.25 8 12 8 12s8-6.75 8-12a8 8 0 0 0-8-8z"/><circle cx="12" cy="10" r="3"/></svg>切换天气城市</div>
      <input class="hw-input" type="text" placeholder="输入城市，如 上海" aria-label="城市名" autocomplete="off" enterkeyhint="search" autocapitalize="off" spellcheck="false">
      <div class="hw-err" hidden></div>
      <div class="hw-edit-actions">
        <button type="button" class="hw-btn hw-btn-locate">重新定位</button>
        <button type="button" class="hw-btn hw-btn-go">查询</button>
        <button type="button" class="hw-btn hw-btn-cancel">取消</button>
      </div>
    </div>`
}

function paintHeroWeather() {
  if (!heroWeather) return
  // 状态先落定、再找节点：loadHeroWeather() 可能早于 renderRail()，
  // 那次绘制会落在一个还没入住的宿主上；但状态已经记下，
  // 宿主就绪后由 restoreHeroWeather() 重新贴回，不会丢
  heroWeatherState = 'ready'
  const box = heroWeatherNode()
  // 抽屉收起时只记状态、不落图片 DOM（打开抽屉时由 restoreHeroWeather 补画）
  if (weatherInClosedDrawer()) {
    box.hidden = true
    return
  }
  // 同一份数据 + 同一编辑态、节点里也还有内容：直接复用现有 DOM。
  // 切分类 → renderRail()/loadHeroWeather() 都会调到这里，若每次都 innerHTML 重写，
  // 地形图/3D 图标会重新创建、天气动画重新起播，肉眼就是天气卡闪一下
  const alreadyPainted =
    heroWeatherPaintedRef === heroWeather && heroWeatherPaintedEditing === heroWeatherEditing && !!box.firstElementChild
  if (!alreadyPainted) {
    box.innerHTML = heroWeatherHtml(heroWeather, heroWeatherEditing)
    box.style.background = hwSkyGradient(heroWeather)
    // 雨滴 / 雪花的随机图块必须赶在绘制之后、绑定之前注入：
    // 它们不在 heroWeatherHtml 的模板里（那张图块是几百个字符的 data URI，
    // 塞进模板会让 HTML 字符串没法读），而是渲染完再按天气类型和强度算出来贴上去
    applyHeroWeatherFx(box)
    heroWeatherPaintedRef = heroWeather
    heroWeatherPaintedEditing = heroWeatherEditing
    bindHeroWeatherEvents(box)
  }
  // 悬浮提示里交代清楚定位依据：定位成功显示探测到的 IP，失败则说明用的是默认城市
  const src = heroWeather.source || {}
  const srcText =
    src.mode === 'manual'
      ? '手动指定城市'
      : src.mode === 'default'
        ? `未能按 IP 定位到城市（探测 IP：${src.ip || '未知'}），显示默认城市`
        : `根据访问 IP 自动定位${src.ip ? `（${src.ip}）` : ''}`
  // 实际生效的数据源：主源 UAPI 不可用时会回落到腾讯，这里如实标注，不谎报
  const provider = src.provider === 'uapi' ? 'UAPI' : '腾讯天气'
  box.title = `点击查看 7 天详细天气预报 · ${srcText} · 数据源：${provider} · 点击铅笔切换城市`
  box.hidden = false
  box.classList.toggle('editing', heroWeatherEditing)
  if (
    !heroWeatherEditing &&
    typeof location !== 'undefined' &&
    new URLSearchParams(location.search).get('editWeather')
  ) {
    openHeroWeatherEdit()
  }
}

// 编辑层与卡片点击交互绑定：innerHTML 重建后节点会换新，每次重绘都要重绑
function bindHeroWeatherEvents(box) {
  const input = box.querySelector('.hw-input')
  const goBtn = box.querySelector('.hw-btn-go')
  const locateBtn = box.querySelector('.hw-btn-locate')
  const closeBtn = box.querySelector('.hw-edit-close')
  const tipBtn = box.querySelector('.hw-tip-btn')
  const cityExtra = box.querySelector('.hw-city-extra')

  const submitCity = () => {
    const city = (input.value || '').trim()
    if (!city) {
      input.focus()
      return
    }
    setHeroCityPref(city)
    closeHeroWeatherEdit()
    // force：同时绕过本地 30 分钟缓存与服务端定位缓存，立刻按新城市取数
    loadHeroWeather({ city, force: true })
  }

  // 编辑层内的交互统一 stopPropagation，避免冒泡到 box 又触发「打开天气详情」
  goBtn.onclick = (e) => {
    e.stopPropagation()
    submitCity()
  }
  locateBtn.onclick = (e) => {
    e.stopPropagation()
    setHeroCityPref('')
    closeHeroWeatherEdit()
    loadHeroWeather({ city: '', force: true })
  }
  closeBtn.onclick = (e) => {
    e.stopPropagation()
    closeHeroWeatherEdit()
  }
  // 触屏端的「取消」与桌面端右上角的 × 是同一个动作
  const cancelBtn = box.querySelector('.hw-btn-cancel')
  if (cancelBtn)
    cancelBtn.onclick = (e) => {
      e.stopPropagation()
      closeHeroWeatherEdit()
    }
  input.onclick = (e) => e.stopPropagation()
  input.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === 'Enter') submitCity()
    else if (e.key === 'Escape') closeHeroWeatherEdit()
  }

  // 专属更换城市按钮（铅笔小胶囊）
  if (tipBtn) {
    tipBtn.onclick = (e) => {
      e.stopPropagation()
      openHeroWeatherEdit()
    }
  }
  if (cityExtra) {
    cityExtra.onclick = (e) => {
      e.stopPropagation()
      openHeroWeatherEdit()
    }
  }

  // 点击天气卡片任意其余区域：弹出 7 天详细天气预报
  box.onclick = (e) => {
    if (heroWeatherEditing) return
    if (e.target.closest('.hw-edit')) return
    e.stopPropagation()
    if (typeof openWeatherModal === 'function') {
      openWeatherModal()
    }
  }
}

// prefill：手动指定失败时把用户刚输入的城市带回来，方便改错字
// 注意统一走 heroWeatherNode() 而不是 getElementById：卡片在 900~1180px
// 这段是脱离文档的，按 id 查会落空，编辑层就打不开了
function openHeroWeatherEdit(prefill) {
  const box = heroWeatherNode()
  heroWeatherEditing = true
  box.classList.add('editing')
  const layer = box.querySelector('.hw-edit')
  const input = box.querySelector('.hw-input')
  if (layer) {
    layer.hidden = false
    requestAnimationFrame(() => layer.classList.add('show'))
  }
  if (input) {
    input.value = prefill != null ? prefill : heroCityPref()
    input.focus()
    input.select()
  }
}

function closeHeroWeatherEdit() {
  heroWeatherEditing = false
  const box = heroWeatherNode()
  box.classList.remove('editing')
  const layer = box.querySelector('.hw-edit')
  if (layer) {
    layer.classList.remove('show')
    setTimeout(() => {
      if (!heroWeatherEditing && layer) layer.hidden = true
    }, 240)
  }
}

// 手动指定的城市查不到时：撤销偏好、展开编辑层并就地提示，避免用户反复踩同一个错
function showHeroWeatherError(msg, city) {
  setHeroCityPref('')
  const box = heroWeatherNode()
  if (heroWeather) paintHeroWeather()
  openHeroWeatherEdit(city)
  const err = box.querySelector('.hw-err')
  if (err) {
    err.textContent = String(msg || '天气获取失败').replace(/^未找到城市[:：]\s*/, '未找到城市 ')
    err.hidden = false
  }
}

// 点击天气区以外 / Esc：收起编辑层
document.addEventListener('click', (e) => {
  if (!heroWeatherEditing) return
  const box = heroWeatherNode()
  if (!box.contains(e.target)) closeHeroWeatherEdit()
})
document.addEventListener('keydown', (e) => {
  if (heroWeatherEditing && e.key === 'Escape') closeHeroWeatherEdit()
})

// 占位骨架：先占好位避免天气卡落点的高度跳一下
function paintHeroWeatherLoading() {
  if (heroWeather) return
  heroWeatherState = 'loading'
  const box = heroWeatherNode()
  // 同 paintHeroWeather：抽屉收起时连占位骨架（含云图/地貌图）也不落 DOM
  if (weatherInClosedDrawer()) {
    box.hidden = true
    return
  }
  box.innerHTML = `
    <div class="hw-terrain hw-terrain-loading is-day" aria-hidden="true">
      <img class="hw-terrain-img" src="/weather-terrain.webp" alt="" loading="eager" decoding="async">
    </div>
    <div class="hw-icon-3d hw-icon-overcast" aria-hidden="true">
      <img class="hw-icon-img" src="/cloud-3d.webp" alt="" loading="eager">
    </div>
    <div class="hw-content">
      <div class="hw-top-block">
        <div class="hw-city">
          <span class="hw-city-name">--</span>
          <span class="hw-cond">获取中</span>
        </div>
        <div class="hw-temp">--<span class="hw-unit">°</span></div>
      </div>
      <div class="hw-sub">正在定位并获取天气...</div>
    </div>`
  box.style.background = HW_SKY_LOADING
  box.hidden = false
}

function hideHeroWeather() {
  if (heroWeather) return
  heroWeatherState = 'failed'
  heroWeatherNode().hidden = true
}

// 宿主重建 / 视口跨断点后，把天气卡按当前状态重新安置并补画回去
// （见 heroWeatherState 与 placeWeatherCard 的注释）
function restoreHeroWeather() {
  if (!placeWeatherCard()) return
  if (heroWeatherState === 'ready') paintHeroWeather()
  else if (heroWeatherState === 'loading') paintHeroWeatherLoading()
  else if (heroWeatherState === 'failed') hideHeroWeather()
  // 'idle'：首次加载还没开始，节点保持 hidden，交给 loadHeroWeather 接管
}

// 视口跨过 1280 / 900 时卡片要换宿主。用 matchMedia 而不是 resize 监听：
// resize 在拖拽窗口时每帧都触发，而真正需要搬家的只有跨过这两条线的那一瞬间。
// 1281 负责「回到右栏」，1280 负责「进侧栏/抽屉 Logo 下方」，900 负责移动抽屉切换
;['(min-width: 1281px)', '(max-width: 1280px)', '(max-width: 900px)'].forEach((q) => {
  const mq = window.matchMedia(q)
  const onChange = () => restoreHeroWeather()
  if (mq.addEventListener) mq.addEventListener('change', onChange)
  else if (mq.addListener) mq.addListener(onChange) // 老 Safari 只认 addListener
})

async function loadHeroWeather(opts = {}) {
  const urlParams = new URLSearchParams(location.search)
  const urlWeather = urlParams.get('weather')
  if (urlWeather) {
    const mockMap = {
      sun: {
        condition: '晴',
        temperature: 28,
        city: '三亚',
        min_temp: 23,
        max_temp: 31,
        aqi: 22,
        quality: '优',
        force_day: true,
      },
      night: {
        condition: '晴',
        temperature: 16,
        city: '拉萨',
        min_temp: 11,
        max_temp: 22,
        aqi: 18,
        quality: '优',
        force_night: true,
      },
      cloudy: {
        condition: '多云',
        temperature: 20,
        city: '哈尔滨',
        min_temp: 14,
        max_temp: 23,
        aqi: 45,
        quality: '优',
        force_day: true,
      },
      overcast: {
        condition: '阴',
        temperature: 17,
        city: '无锡',
        min_temp: 13,
        max_temp: 19,
        aqi: 52,
        quality: '良',
        force_day: true,
      },
      rain: {
        condition: '中雨',
        temperature: 19,
        city: '武汉',
        min_temp: 16,
        max_temp: 21,
        aqi: 32,
        quality: '优',
        precipitation: 5.2,
        force_day: true,
      },
      rain1: {
        condition: '小雨',
        temperature: 20,
        city: '成都',
        min_temp: 17,
        max_temp: 22,
        aqi: 28,
        quality: '优',
        precipitation: 1.2,
        force_day: true,
      },
      rain2: {
        condition: '中雨',
        temperature: 19,
        city: '武汉',
        min_temp: 16,
        max_temp: 21,
        aqi: 32,
        quality: '优',
        precipitation: 5.2,
        force_day: true,
      },
      rain3: {
        condition: '大雨',
        temperature: 18,
        city: '长沙',
        min_temp: 15,
        max_temp: 20,
        aqi: 25,
        quality: '优',
        precipitation: 12.0,
        force_day: true,
      },
      rain4: {
        condition: '暴雨',
        temperature: 17,
        city: '广州',
        min_temp: 15,
        max_temp: 19,
        aqi: 20,
        quality: '优',
        precipitation: 28.0,
        force_day: true,
      },
      thunder: {
        condition: '雷阵雨',
        temperature: 24,
        city: '杭州',
        min_temp: 20,
        max_temp: 27,
        aqi: 38,
        quality: '优',
        precipitation: 12.0,
        force_day: true,
      },
      snow: {
        condition: '大雪',
        temperature: -8,
        city: '漠河',
        min_temp: -14,
        max_temp: -4,
        aqi: 15,
        quality: '优',
        precipitation: 3.5,
        force_day: true,
      },
      snow1: {
        condition: '小雪',
        temperature: -2,
        city: '沈阳',
        min_temp: -6,
        max_temp: 1,
        aqi: 22,
        quality: '优',
        precipitation: 0.8,
        force_day: true,
      },
      snow2: {
        condition: '中雪',
        temperature: -5,
        city: '长春',
        min_temp: -10,
        max_temp: -2,
        aqi: 18,
        quality: '优',
        precipitation: 2.0,
        force_day: true,
      },
      snow3: {
        condition: '大雪',
        temperature: -8,
        city: '漠河',
        min_temp: -14,
        max_temp: -4,
        aqi: 15,
        quality: '优',
        precipitation: 3.5,
        force_day: true,
      },
      snow4: {
        condition: '暴雪',
        temperature: -14,
        city: '呼伦贝尔',
        min_temp: -20,
        max_temp: -9,
        aqi: 12,
        quality: '优',
        precipitation: 6.5,
        force_day: true,
      },
      fog: {
        condition: '大雾',
        temperature: 14,
        city: '南宁',
        min_temp: 12,
        max_temp: 18,
        aqi: 88,
        quality: '良',
        force_day: true,
      },
    }
    const m = mockMap[urlWeather] || mockMap.sun
    heroWeather = {
      weather: {
        condition: m.condition,
        temperature: m.temperature,
        precipitation: m.precipitation || 0,
      },
      location: { city: m.city },
      today: { min_temperature: m.min_temp, max_temperature: m.max_temp },
      air_quality: { aqi: m.aqi, quality: m.quality },
      force_day: !!m.force_day,
      force_night: !!m.force_night,
      source: { mode: 'manual', provider: 'uapi' },
    }
    heroWeatherKey = `mock:${urlWeather}`
    paintHeroWeather()
    return
  }

  const urlCity = urlParams.get('city')
  const city = opts.city != null ? opts.city : urlCity || heroCityPref()
  const key = heroWeatherCacheKey(city)
  const force = !!opts.force // 用户主动「重新定位 / 查城市」：绕过本地与服务端缓存

  // 内存命中（同一次会话内切换分类回来）：数据源一致就直接回填，不闪空、不发请求
  if (!force && heroWeather && heroWeatherKey === key) {
    paintHeroWeather()
    return
  }
  if (!force) {
    const hit = cacheGet(key)
    if (hit) {
      heroWeather = hit
      heroWeatherKey = key
      paintHeroWeather()
      return
    }
  }
  if (heroWeatherLoading) return
  if (!force && Date.now() < heroWeatherRetryAt) return

  heroWeatherLoading = true
  // 仅首次加载占位骨架：已有画面时静默替换，避免闪一下
  if (!heroWeather) paintHeroWeatherLoading()
  try {
    const qs = []
    if (city) qs.push(`query=${encodeURIComponent(city)}`)
    // force-update：让服务端 cached() 跳过定位/出口 IP 的 TTL 缓存，重新走一遍完整定位
    if (force) qs.push('force-update')
    const r = await fetch(`${API}/v3/weather/local${qs.length ? `?${qs.join('&')}` : ''}`)
    const j = await r.json().catch(() => null)
    if (r.ok && j && j.weather) {
      // 本地 /v3/weather/local 返回 camelCase 字段，hero 渲染沿用旧字段名
      const data = legacyKeys(j)
      heroWeather = data
      heroWeatherKey = key
      cacheSet(key, data)
      paintHeroWeather()
    } else {
      heroWeatherRetryAt = Date.now() + 5 * 60 * 1000
      // 手动输入的城市查不到：就地报错让用户改，别默默停在旧城市上
      if (city) showHeroWeatherError((j && j.error && j.error.message) || (j && j.message), city)
      else if (!heroWeather) hideHeroWeather()
    }
  } catch {
    heroWeatherRetryAt = Date.now() + 5 * 60 * 1000
    if (city) showHeroWeatherError('天气服务暂时不可用，请稍后再试', city)
    else if (!heroWeather) hideHeroWeather()
  } finally {
    heroWeatherLoading = false
  }
}

// ts 缺省为当前时刻；传 X-Data-Updated 时记录数据的真实时间，
// 这样缓存命中时卡片显示的是「数据什么时候的」而非「什么时候存进本地缓存的」
// 配额保护：移动端 Safari 上 70+ 卡片的榜单 JSON 迟早写满 5MB，写满时删最旧的
// 缓存键（按 ts 排序）再试一次，还不行就 bypass——页面照常渲染，只是不缓存这次
function cacheSet(key, data, ts) {
  const payload = JSON.stringify({ ts: ts || Date.now(), data })
  try {
    localStorage.setItem(key, payload)
    return
  } catch {}
  try {
    let oldest = null,
      oldestTs = Infinity
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || !k.startsWith('cache:')) continue
      try {
        const t = JSON.parse(localStorage.getItem(k)).ts
        if (typeof t === 'number' && t < oldestTs) {
          oldestTs = t
          oldest = k
        }
      } catch {}
    }
    if (oldest) localStorage.removeItem(oldest)
    localStorage.setItem(key, payload)
  } catch {}
}

// 读服务端 X-Data-Updated：这份数据在服务端的抓取/缓存时刻。
// 拿不到（旧版本部署、即抓即用型接口）就退回本地时刻，至少不比原来差
function readDataTs(res) {
  try {
    const ts = Number(res.headers.get('X-Data-Updated'))
    return Number.isFinite(ts) && ts > 0 ? ts : Date.now()
  } catch {
    return Date.now()
  }
}

function cacheKey(ep, url) {
  return `cache:${CACHE_VERSION}:${ep.id}:${url}`
}

// ============ 方案二：榜单 Top N 折叠 ============
// 榜单类卡片默认只渲染/只显示前 N 条，点击「展开全部」后本地重渲染全部条目，
// 状态按卡片记忆（localStorage），刷新/切分类回来保持用户的展开偏好。
// 折叠阈值随版式走：桌面端 20 条、移动端 10 条（isMobileLayout 与 style.css
// 的 820px 断点逐字一致）；断点跨越时由下方 MQ_MOBILE 监听本地重渲染
const LIST_COLLAPSE_N_MOBILE = 10
const LIST_COLLAPSE_N_DESKTOP = 20
function listCollapseN() {
  return isMobileLayout() ? LIST_COLLAPSE_N_MOBILE : LIST_COLLAPSE_N_DESKTOP
}
// 各榜单最近一次渲染的重渲染闭包，供展开/收起切换与断点跨越时免请求重渲染
const listRerender = {}

// 通用 Top N 折叠（renderData 后处理，rList 以外的渲染器都靠它）：
// 内容区直子节点里出现榜单行（.item / .news-item）且超过 N 时，
// 折叠其余行并追加「展开全部 / 收起」按钮。天气/游戏/表单等非榜单结构
// 没有匹配行，行数 ≤ N 时也无按钮，两种情况都自然 no-op。
// 注意 rList 自己内建了同款折叠（含 span-2 双栏联动），type:'list' 跳过
function applyRowFold(ep, c) {
  if (ep.type === 'list') return
  const expanded = isListExpanded(ep.id)
  const N = listCollapseN()
  const rows = c.querySelectorAll(':scope > .item, :scope > .news-item')
  if (rows.length <= N) return
  if (!expanded) for (let i = N; i < rows.length; i++) rows[i].style.display = 'none'
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'list-toggle'
  btn.dataset.listToggle = ep.id
  btn.textContent = expanded ? `收起，仅看 Top ${N}` : `展开全部 ${rows.length} 条`
  // 💡 提示条保持在卡片最底部，按钮插到它前面
  const tip = c.querySelector(':scope > .news-tip')
  c.insertBefore(btn, tip || null)
}

function isListExpanded(id) {
  try {
    return localStorage.getItem('list-full:' + id) === '1'
  } catch {
    return false
  }
}
function setListExpanded(id, v) {
  try {
    if (v) localStorage.setItem('list-full:' + id, '1')
    else localStorage.removeItem('list-full:' + id)
  } catch {}
}

// 清理过期缓存（每次 init 时调用）
function cacheClean() {
  try {
    const now = Date.now()
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k && k.startsWith('cache:')) {
        try {
          const { ts } = JSON.parse(localStorage.getItem(k))
          if (now - ts > CACHE_TTL * 2) localStorage.removeItem(k)
        } catch {
          localStorage.removeItem(k)
        }
      }
    }
  } catch {}
}

const CATS = [
  { id: 'all', name: '🌐 全部' },
  { id: 'news', name: '📰 新闻资讯' },
  { id: 'tech', name: '🚀 科技资讯' },
  { id: 'ent', name: '🎬 影视娱乐' },
  { id: 'tools', name: '🛠️ 实用工具' },
  { id: 'life', name: '🌤️ 生活信息' },
  { id: 'fun', name: '🎯 趣味内容' },
  { id: 'trans', name: '📚 学习工具' },
]

// TMDB watch provider 平台清单（美区），与后端 tmdb.module.ts 的 PROVIDERS 保持一致。
// 只保留「上新时间窗（7~21 天）」内有稳定新内容的几家：Apple TV+/Paramount+/
// Peacock/Starz/AMC+/MGM+/Crunchyroll 在窗口内经常一条都凑不出，下拉里只会
// 换来空榜，已移除（后端仍支持这些平台参数，外部 API 用户不受影响）。
// 空值选项 = 全平台热度榜，展示为「热榜」
const TMDB_TV_NETWORKS = ['', 'Netflix', 'Disney+', 'HBO Max', 'Prime Video', 'Hulu']

// type: news|list|kv|obj|text|json|qr|color|palette|pwd|fanyi|lyric|hash|weather|weatherfc|fuel|gold|lunar|calendar|bing|epic|steam|ncm|maoyan|moyu|whois|js|exchange|hist|ainews|kuan|36kr|reddit|game2048|muyu
const EPS = [
  // 新闻
  // span:2 锚点卡片，桌面端跨两列（移动端单列回退，见 style.css 媒体查询）
  { cat: 'news', id: '60s', name: '60秒读懂世界', icon: '⏰', path: '/v3/60s', type: 'news', auto: 1, span: 2 },
  { cat: 'news', id: 'history', name: '历史上的今天', icon: '📜', path: '/v3/history', type: 'hist', auto: 1 },
  {
    cat: 'news',
    id: 'weibo',
    name: '微博热搜',
    icon: '🔥',
    path: '/v3/weibo',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: 'hot_value', l: 'link' },
  },
  {
    cat: 'news',
    id: 'zhihu',
    name: '知乎热榜',
    icon: '💡',
    path: '/v3/zhihu',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: 'hot_value_desc', l: 'link', d: 'detail', p: 'cover', ps: 1 },
  },
  {
    cat: 'news',
    id: 'bili',
    name: 'B站热门',
    icon: '📺',
    path: '/v3/bili',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: 'hot_value', l: 'link' },
  },
  {
    cat: 'news',
    id: 'douyin',
    name: '抖音热点',
    icon: '🎵',
    path: '/v3/douyin',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: 'hot_value', l: 'link', p: 'cover', ps: 1 },
  },
  {
    cat: 'news',
    id: 'toutiao',
    name: '今日头条',
    icon: '📰',
    path: '/v3/toutiao',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: 'hot_value', l: 'link', p: 'cover', ps: 1 },
  },
  {
    cat: 'news',
    id: 'aljazeera',
    name: 'Al Jazeera 头条',
    icon: '🌍',
    path: '/v3/world-news?source=aljazeera',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: null, l: 'link' },
  },
  {
    cat: 'news',
    id: 'bbcnews',
    name: 'BBC News 头条',
    icon: '🇬🇧',
    path: '/v3/world-news?source=bbc',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: null, l: 'link' },
  },
  {
    cat: 'news',
    id: 'cnnnews',
    name: 'CNN News 头条',
    icon: '📡',
    path: '/v3/world-news?source=cnn',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: null, l: 'link' },
  },
  {
    cat: 'news',
    id: 'bdhot',
    name: '百度热搜',
    icon: '🔍',
    path: '/v3/baidu/hot',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: 'score_desc', l: 'url', d: 'desc', p: 'cover', ps: 1 },
  },
  // 已移除百度实时热点：实测 /baidu/realtime 与 /baidu/hot 返回同一份数据，重复
  {
    cat: 'news',
    id: 'bdtieba',
    name: '百度贴吧热议',
    icon: '💬',
    path: '/v3/tieba',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: 'score_desc', l: 'link', d: 'abstract', p: 'avatar', ps: 1 },
  },
  // 已隐藏小红书热榜：上游私有接口凭证（2023 年抓包）已被风控拉黑，
  // 持续返回 300013「访问频繁」或空数据，后端 500。恢复需换新数据源。
  // { cat:'news', id:'rednote', name:'小红书热榜', icon:'📕', path:'/v3/rednote', type:'list', auto:1, f:{t:'title',h:'score',l:'link'} },
  {
    cat: 'news',
    id: 'quark',
    name: '夸克每日资讯',
    icon: '☁️',
    path: '/v3/quark',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: null, l: 'link', d: 'summary', p: 'cover', ps: 1 },
  },
  {
    cat: 'news',
    id: 'ifeng',
    name: '凤凰热榜',
    icon: '🌀',
    path: '/v3/ifeng',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: 'hot_value_desc', l: 'link', d: 'source', p: 'cover', ps: 1 },
  },
  {
    cat: 'news',
    id: 'dongchedi',
    name: '汽车热榜',
    icon: '🚗',
    path: '/v3/dongchedi',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: 'score_desc', l: 'url' },
  },
  // 虎扑：官方无可用公开接口，数据来自 uapis 聚合源（见 src/modules/hupu.module.ts）
  {
    cat: 'news',
    id: 'hupu',
    name: '虎扑热榜',
    icon: '🏀',
    path: '/v3/hupu',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: 'hot_value', l: 'link' },
  },

  // 科技
  {
    cat: 'tech',
    id: 'nodeseek',
    name: 'NodeSeek新帖',
    icon: '🌐',
    path: '/v3/nodeseek',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: null, l: 'link', d: 'description' },
  },
  // V2EX 官方接口已被 Cloudflare JS 挑战挡住，改走 uapis 聚合源（见 src/modules/v2ex.module.ts）：
  // 该源不提供节点名与回复数，副标题因此改用作者（原为 node，会一直是空的）
  {
    cat: 'tech',
    id: 'v2ex',
    name: 'V2EX热帖',
    icon: '💬',
    path: '/v3/v2ex',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: 'replies', l: 'link', d: 'author' },
  },
  {
    cat: 'tech',
    id: 'let',
    name: 'LowEndTalk',
    icon: '🖥️',
    path: '/v3/lowendtalk',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: null, l: 'link', d: 'description' },
  },
  {
    cat: 'tech',
    id: 'hn',
    name: 'Hacker News',
    icon: '🟧',
    path: '/v3/hacker-news/top',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: 'score', l: 'link' },
  },
  // 已移除 HN 最新帖：实测 /hacker-news/new 与 /hacker-news/top 返回同一份数据，重复
  {
    cat: 'tech',
    id: 'itnews',
    name: 'IT资讯',
    icon: '💻',
    path: '/v3/it-news',
    type: 'list',
    auto: 1,
    f: { t: 'title', h: null, l: 'link', d: 'description' },
  },
  { cat: 'tech', id: 'kuan', name: '酷安热榜', icon: '📱', path: '/v3/kuan', type: 'kuan', auto: 1 },
  { cat: 'tech', id: '36kr', name: '36氪热榜', icon: '📰', path: '/v3/36kr', type: '36kr', auto: 1 },
  { cat: 'tech', id: 'sspai', name: '少数派热榜', icon: '🎨', path: '/v3/sspai', type: 'sspai', auto: 1 },
  { cat: 'tech', id: 'huxiu', name: '虎嗅热榜', icon: '🐯', path: '/v3/huxiu', type: 'huxiu', auto: 1 },
  // 技术社区热榜：四张卡都走通用 list 渲染器，靠 f 做字段映射，无需专用 renderer
  {
    cat: 'tech',
    id: 'juejin',
    name: '掘金热榜',
    icon: '💎',
    path: '/v3/juejin',
    type: 'list',
    auto: 1,
    inputs: [
      {
        n: 'category',
        sel: [
          ['backend', '后端'],
          ['frontend', '前端'],
          ['android', 'Android'],
          ['ios', 'iOS'],
          ['ai', '人工智能'],
          ['tools', '开发工具'],
          ['life', '代码人生'],
          ['read', '阅读'],
        ],
        d: 'backend',
      },
    ],
    f: { t: 'title', h: 'hot_value_desc', l: 'link', d: 'author' },
  },
  {
    cat: 'tech',
    id: 'gh-trending',
    name: 'GitHub 热榜',
    icon: '🐙',
    path: '/v3/github-trending',
    type: 'list',
    auto: 1,
    inputs: [
      {
        n: 'since',
        sel: [
          ['daily', '今日榜'],
          ['weekly', '本周榜'],
          ['monthly', '本月榜'],
        ],
        d: 'daily',
      },
      { n: 'lang', p: '语言，如 python' },
    ],
    f: { t: 'title', h: 'hot_value_desc', l: 'link', d: 'description' },
    hint: '「语言」填英文名（python / typescript / go …），留空为全语言',
  },
  // 主源抓页（blog.51cto.com/ranking）在 Worker 上会被 EdgeOne 判成爬虫，
  // 后端会自动退到 uapis 聚合源；那个源没有作者、只有摘要，所以副标题写成「作者优先、摘要兜底」
  {
    cat: 'tech',
    id: 'cto51',
    name: '51CTO 博客榜',
    icon: '📝',
    path: '/v3/51cto',
    type: 'list',
    auto: 1,
    inputs: [
      {
        n: 'type',
        sel: [
          ['day', '日榜'],
          ['week', '周榜'],
        ],
        d: 'day',
      },
    ],
    f: { t: 'title', h: 'hot_value_desc', l: 'link', d: ['author', 'description'] },
  },
  // 与上面的「IT资讯」同源不同榜：那张是 RSS 最新资讯，这张是站内热榜（接口早就有了，一直没接卡片）
  {
    cat: 'tech',
    id: 'itrank',
    name: 'IT之家热榜',
    icon: '🏠',
    path: '/v3/it-rank/day',
    type: 'list',
    auto: 1,
    inputs: [
      {
        n: 'type',
        sel: [
          ['day', '日榜'],
          ['week', '周榜'],
          ['month', '月榜'],
        ],
        d: 'day',
      },
    ],
    f: { t: 'title', h: null, l: 'link' },
  },

  // 娱乐
  // 分组卡片的显示位置由「组内首个成员在本列表中的位置」决定，
  // 故按 目标卡片顺序 排列：猫眼电影榜 → 豆瓣影视周榜 → 百度影视周榜 → 流媒体 → 音乐 → 免费游戏
  // 猫眼组：历史票房置后（标签页与折叠菜单顺序一致，故在映/待映排在历史票房之前）
  {
    cat: 'ent',
    id: 'maoyan-showing',
    name: '猫眼在映电影',
    icon: '🎬',
    path: '/v3/maoyan/showing',
    type: 'maoyan-movie',
    auto: 1,
  },
  {
    cat: 'ent',
    id: 'maoyan-coming',
    name: '猫眼待映电影',
    icon: '🗓️',
    path: '/v3/maoyan/coming',
    type: 'maoyan-movie',
    auto: 1,
  },
  { cat: 'ent', id: 'maoyan', name: '猫眼历史票房', icon: '🍿', path: '/v3/maoyan/all/movie', type: 'maoyan', auto: 1 },
  {
    cat: 'ent',
    id: 'douban',
    name: '豆瓣电影周榜',
    icon: '🎬',
    path: '/v3/douban/movie',
    type: 'douban',
    auto: 1,
  },
  {
    cat: 'ent',
    id: 'douban-tv-cn',
    name: '豆瓣华语剧集周榜',
    icon: '📺',
    path: '/v3/douban/tv',
    type: 'douban',
    auto: 1,
  },
  {
    cat: 'ent',
    id: 'douban-tv-global',
    name: '豆瓣全球剧集周榜',
    icon: '🎞️',
    path: '/v3/douban/tv-global',
    type: 'douban',
    auto: 1,
  },
  {
    cat: 'ent',
    id: 'douban-show-cn',
    name: '豆瓣华语综艺周榜',
    icon: '🎤',
    path: '/v3/douban/show',
    type: 'douban',
    auto: 1,
  },
  {
    cat: 'ent',
    id: 'douban-show-global',
    name: '豆瓣全球综艺周榜',
    icon: '🎪',
    path: '/v3/douban/show-global',
    type: 'douban',
    auto: 1,
  },
  { cat: 'ent', id: 'bdtv', name: '百度电视剧榜', icon: '🎭', path: '/v3/baidu/tv', type: 'baidu-show', auto: 1 },
  { cat: 'ent', id: 'bdmovie', name: '百度电影榜', icon: '🎥', path: '/v3/baidu/movie', type: 'baidu-show', auto: 1 },
  // 流媒体榜三张卡：榜单类型固化在路径参数里（不再用卡内 type 下拉），
  // 动漫独立成卡与剧集/电影并列为组卡第一级标签页；均可按播出平台过滤
  {
    cat: 'ent',
    id: 'simkl-tv',
    name: '流媒体热门剧集',
    icon: '📺',
    path: '/v3/simkl-trending?type=tv',
    type: 'simkl',
    auto: 1,
    // 只有剧集卡保留平台过滤；电影/动漫不区分平台，不出二级下拉
    inputs: [{ n: 'network', sel: TMDB_TV_NETWORKS, d: '' }],
  },
  {
    cat: 'ent',
    id: 'simkl-movies',
    name: '流媒体热门电影',
    icon: '🍿',
    path: '/v3/simkl-trending?type=movies',
    type: 'simkl',
    auto: 1,
  },
  {
    cat: 'ent',
    id: 'simkl-anime',
    name: '流媒体热门动漫',
    icon: '🍥',
    path: '/v3/simkl-trending?type=anime',
    type: 'simkl',
    auto: 1,
  },
  // 网易云音乐榜：不再拆成热歌/飙升/ACG/Billboard 四张卡，合并为一张卡 + 下拉选榜单，
  // 选项由后端 /v3/ncm-rank/list 给出（官方 60+ 个榜单，有多少个就有多少个选项），默认热歌榜
  { cat: 'ent', id: 'ncm', name: '网易云音乐榜', icon: '🎵', path: '/v3/ncm-rank/3778678', type: 'ncm', auto: 1 },
  // Apple Music：官方公开的 Marketing Tools RSS，免密钥、支持地区切换
  {
    cat: 'ent',
    id: 'applemusic',
    name: 'Apple Music 热歌榜',
    icon: '🎧',
    path: '/v3/apple-music',
    type: 'list',
    auto: 1,
    inputs: [
      {
        n: 'region',
        sel: [
          ['cn', '中国'],
          ['us', '美国'],
          ['jp', '日本'],
          ['kr', '韩国'],
          ['hk', '香港'],
          ['tw', '台湾'],
          ['gb', '英国'],
        ],
        d: 'cn',
      },
    ],
    f: { t: 'title', h: null, l: 'link', d: 'meta', p: 'cover', ps: 1 },
  },
  // QQ 音乐：站点自有榜单接口，免登录但必须带 Referer（见后端模块注释）
  {
    cat: 'ent',
    id: 'qqmusic',
    name: 'QQ 音乐热榜',
    icon: '🎼',
    path: '/v3/qq-music',
    type: 'list',
    auto: 1,
    inputs: [
      {
        n: 'topid',
        sel: [
          ['26', '热歌榜'],
          ['62', '飙升榜'],
          ['27', '新歌榜'],
          ['60', '抖音热歌榜'],
          ['3', '欧美榜'],
          ['17', '日本榜'],
          ['16', '韩国榜'],
          ['59', '香港地区榜'],
          ['61', '台湾地区榜'],
        ],
        d: '26',
      },
    ],
    f: { t: 'title', h: null, l: 'link', d: 'meta', p: 'cover', ps: 1 },
  },
  { cat: 'ent', id: 'epic', name: 'Epic免费游戏', icon: '🎮', path: '/v3/epic', type: 'epic', auto: 1 },
  { cat: 'ent', id: 'steam', name: 'Steam免费游戏', icon: '🎮', path: '/v3/steam', type: 'steam', auto: 1 },
  {
    cat: 'ent',
    id: 'lyric',
    name: '歌词搜索',
    icon: '🎶',
    path: '/v3/lyric',
    type: 'lyric',
    auto: 0,
    inputs: [{ n: 'query', p: '歌名 歌手，如：稻香 周杰伦' }],
    hint: '精确搜索：使用「歌名 歌手」格式；避免只输入歌词片段',
  },
  { cat: 'ent', id: 'changya', name: '唱鸭', icon: '🎤', path: '/v3/changya', type: 'changya', auto: 1 },

  // 工具
  {
    cat: 'tools',
    id: 'baike',
    name: '百度百科',
    icon: '📖',
    path: '/v3/baike',
    type: 'baike',
    auto: 0,
    inputs: [{ n: 'query', p: '关键词', d: '人工智能' }],
    hint: '查询百度百科词条摘要；输入任意关键词，返回定义、摘要与封面图',
  },
  {
    cat: 'tools',
    id: 'health',
    name: '健康计算器',
    icon: '🧮',
    path: '/v3/health',
    type: 'health',
    auto: 0,
    inputs: [
      { n: 'height', p: '身高 50-300cm', d: '175' },
      { n: 'weight', p: '体重 10-300kg', d: '70' },
      {
        n: 'gender',
        sel: [
          ['male', '男性'],
          ['female', '女性'],
        ],
        d: 'male',
      },
      { n: 'age', p: '年龄 1-150岁', d: '30' },
    ],
    hint: '输入身高(cm)、体重(kg)，选择性别，输入年龄，计算 BMI、体脂率、基础代谢率等健康指标',
  },
  {
    cat: 'tools',
    id: 'qr',
    name: '二维码生成',
    icon: '📱',
    path: '/v3/qrcode',
    type: 'qr',
    auto: 0,
    inputs: [
      { n: 'text', p: '内容', d: 'https://github.com/vikiboss/60s' },
      { n: 'size', p: '尺寸', d: '256' },
    ],
    hint: '内容支持任意文本或链接；尺寸为图片边长像素，默认 256',
  },
  {
    cat: 'tools',
    id: 'hash',
    name: '哈希加密',
    icon: '#️⃣',
    path: '/v3/hash',
    type: 'hash',
    auto: 0,
    inputs: [{ n: 'content', p: '文本', d: 'hello' }],
    hint: '一次性输出 MD5、SHA1/256/512、Base64、URL 编码等常用编解码结果',
  },
  {
    cat: 'tools',
    id: 'og',
    name: '网页OG信息',
    icon: '🌐',
    path: '/v3/og',
    type: 'og',
    auto: 0,
    inputs: [{ n: 'url', p: 'URL', d: 'github.com' }],
    hint: '提取网页标题、描述、图标等 OG 元信息；输入域名即可，无需带协议',
  },
  {
    cat: 'tools',
    id: 'ip',
    name: 'IP查询',
    icon: '📍',
    path: '/v3/ip',
    type: 'ip',
    auto: 1,
    inputs: [{ n: 'ip', p: '输入 IP，留空查本机', d: '' }],
    hint: '自动识别当前访问 IP 的归属地；输入指定 IP 可手动查询',
  },
  {
    cat: 'tools',
    id: 'whois',
    name: 'WHOIS查询',
    icon: '🔗',
    path: '/v3/whois',
    type: 'whois',
    auto: 0,
    inputs: [{ n: 'domain', p: '域名', d: 'baidu.com' }],
    hint: '查询域名的注册商、注册/到期时间与 DNS 服务器等注册信息',
  },
  {
    cat: 'tools',
    id: 'pwd',
    name: '密码生成',
    icon: '🔐',
    path: '/v3/password',
    type: 'pwd',
    auto: 0,
    inputs: [{ n: 'length', p: '长度', d: '16' }],
    hint: '生成含大小写字母、数字、符号的随机强密码；建议长度 16 位以上',
  },
  {
    cat: 'tools',
    id: 'pwdchk',
    name: '密码强度检测',
    icon: '💪',
    path: '/v3/password/check',
    type: 'pwdchk',
    auto: 0,
    inputs: [{ n: 'password', p: '密码', d: 'Test123456' }],
    hint: '评估密码强度与暴力破解耗时；出于安全考虑，请勿检测真实在用的密码',
  },
  {
    cat: 'tools',
    id: 'timestamp',
    name: '时间戳转换',
    icon: '⏱️',
    path: '',
    type: 'timestamp',
    auto: 1,
    noapi: 1,
    hint: 'Unix 时间戳与标准日期时间双向互转，精确至秒/毫秒',
  },
  {
    cat: 'tools',
    id: 'rmb',
    name: '人民币大写',
    icon: '💴',
    path: '',
    type: 'rmb',
    auto: 1,
    noapi: 1,
    hint: '阿拉伯数字金额一键转银行标准中文大写，支持负数与角分厘',
  },
  {
    cat: 'tools',
    id: 'salary',
    name: '工资个税计算',
    icon: '💰',
    path: '',
    type: 'salary',
    auto: 1,
    noapi: 1,
    hint: '2026 最新个税税率与五险一金推算，到手工资与企业用工成本对比',
  },
  {
    cat: 'tools',
    id: 'mortgage',
    name: '房贷还款计算',
    icon: '🏠',
    path: '',
    type: 'mortgage',
    auto: 1,
    noapi: 1,
    hint: '商业/公积金组合贷款计算，等额本息 vs 等额本金节省利息对比',
  },
  {
    cat: 'tools',
    id: 'kinship',
    name: '亲戚称谓计算',
    icon: '👪',
    path: '',
    type: 'kinship',
    auto: 1,
    noapi: 1,
    hint: '关系链智能推导，逢年过节不再叫错亲戚称呼',
  },
  {
    cat: 'tools',
    id: 'unit',
    name: '单位换算器',
    icon: '📐',
    path: '',
    type: 'unit',
    auto: 1,
    noapi: 1,
    hint: '存储/长度/重量/面积/温度/速率常用度量衡实时互转',
  },
  {
    cat: 'tools',
    id: 'json',
    name: 'JSON格式化',
    icon: '📋',
    path: '',
    type: 'json',
    auto: 1,
    noapi: 1,
    hint: 'JSON 语法高亮校验、缩进美化、极简压缩与转义处理',
  },
  {
    cat: 'tools',
    id: 'uuid',
    name: 'UUID生成器',
    icon: '🆔',
    path: '',
    type: 'uuid',
    auto: 1,
    noapi: 1,
    hint: '批量生成标准 UUID v4、NanoID 与连字符/大小写定制',
  },
  {
    cat: 'tools',
    id: 'base64img',
    name: 'Base64编码和解码',
    icon: '🖼️',
    path: '',
    type: 'base64img',
    auto: 1,
    noapi: 1,
    hint: '支持文本与图片的 Base64 编码解码、Data-URI 转换及图片预览导出',
  },
  {
    cat: 'tools',
    id: 'textstat',
    name: '字数排版统计',
    icon: '📝',
    path: '',
    type: 'textstat',
    auto: 1,
    noapi: 1,
    hint: '字符、汉字、词数、阅读时长统计与多余空行空格清洗',
  },
  {
    cat: 'tools',
    id: 'ua',
    name: '浏览器与设备',
    icon: '💻',
    path: '',
    type: 'ua',
    auto: 1,
    noapi: 1,
    hint: '客户端 UA 解析、屏幕尺寸/DPR、网络状态与浏览器特性检测',
  },
  {
    cat: 'tools',
    id: 'dns',
    name: 'DNS记录查询',
    icon: '🌐',
    path: '',
    type: 'dns',
    auto: 1,
    noapi: 1,
    hint: '基于公共 DoH 极速查询 A/AAAA/CNAME/MX/TXT 解析记录',
  },
  {
    cat: 'tools',
    id: 'unshort',
    name: '短链接还原',
    icon: '🔗',
    path: '',
    type: 'unshort',
    auto: 1,
    noapi: 1,
    hint: '追踪短链接真实目标落地网址与 OG 网页预览',
  },
  {
    cat: 'tools',
    id: 'pomodoro',
    name: '番茄时钟',
    icon: '🍅',
    path: '',
    type: 'pomodoro',
    auto: 1,
    noapi: 1,
    fs: 1,
    hint: '专注与休息高效循环，支持全屏沉浸表盘、自定义时长与提示音',
  },
  {
    cat: 'tools',
    id: 'decision',
    name: '决策助手',
    icon: '🎲',
    path: '',
    type: 'decision',
    auto: 1,
    noapi: 1,
    hint: '今天吃什么、抛硬币、掷骰子、随机摇号选择器',
  },

  // 生活
  {
    cat: 'life',
    id: 'wnow',
    name: '实时天气',
    icon: '☀️',
    path: '/v3/weather',
    type: 'weather',
    auto: 1,
    inputs: [{ n: 'location', p: '城市', d: '北京' }],
  },
  {
    cat: 'life',
    id: 'wfc',
    name: '天气预报',
    icon: '🌦️',
    path: '/v3/weather',
    type: 'weatherfc',
    auto: 1,
    inputs: [{ n: 'location', p: '城市', d: '北京' }],
  },
  {
    cat: 'life',
    id: 'exrate',
    name: '汇率',
    icon: '💱',
    path: '/v3/exchange-rate?base=CNY',
    type: 'exchange',
    auto: 1,
  },
  {
    cat: 'life',
    id: 'fuel',
    name: '油价',
    icon: '⛽',
    path: '/v3/fuel-price',
    type: 'fuel',
    auto: 1,
    inputs: [{ n: 'location', p: '输入城市名，如：上海 / 广东 / 成都', d: '北京' }],
  },
  { cat: 'life', id: 'gold', name: '金价', icon: '🥇', path: '/v3/gold-price', type: 'gold', auto: 1 },
  { cat: 'life', id: 'calendar', name: '万年历', icon: '📅', path: '/v3/lunar/calendar', type: 'calendar', auto: 1 },
  { cat: 'life', id: 'lunar', name: '农历信息', icon: '🌙', path: '/v3/lunar', type: 'lunar', auto: 1 },
  { cat: 'life', id: 'moyu', name: '摸鱼日历', icon: '🐟', path: '/v3/moyu', type: 'moyu', auto: 1 },

  // 趣味
  { cat: 'fun', id: 'duanzi', name: '随机段子', icon: '😂', path: '/v3/duanzi', type: 'quote', auto: 1, dk: 'duanzi' },
  {
    cat: 'fun',
    id: 'dadjoke',
    name: '英文冷笑话',
    icon: '🤣',
    path: '/v3/dad-joke',
    type: 'quote',
    auto: 1,
    dk: 'content',
  },
  {
    cat: 'fun',
    id: 'hitokoto',
    name: '一言',
    icon: '💬',
    path: '/v3/hitokoto',
    type: 'quote',
    auto: 1,
    dk: 'hitokoto',
  },
  { cat: 'fun', id: 'kfc', name: 'KFC疯狂星期四', icon: '🍗', path: '/v3/kfc', type: 'quote', auto: 1, dk: 'kfc' },
  { cat: 'fun', id: 'fabing', name: '发病文案', icon: '🤪', path: '/v3/fabing', type: 'quote', auto: 1, dk: 'saying' },
  // 已隐藏今日运势：刷新即变、无参考价值；梗百科上移填补此位
  // { cat:'fun', id:'luck', name:'今日运势', icon:'🍀', path:'/v3/luck', type:'kv', auto:1, keys:[['luck_desc','综合运势'],['luck_rank','运势指数'],['luck_tip','今日提示']] },
  { cat: 'fun', id: 'geng', name: '梗百科', icon: '🎭', path: '/v3/geng', type: 'geng', auto: 1 },
  {
    cat: 'fun',
    id: 'answer',
    name: '答案之书',
    icon: '📖',
    path: '/v3/answer',
    type: 'answer',
    auto: 1,
    hint: '心中默念你的问题，点击 ↻ 揭晓答案',
  },
  {
    cat: 'fun',
    id: 'g2048',
    name: '2048',
    icon: '🎮',
    path: '',
    type: 'game2048',
    auto: 1,
    noapi: 1,
    fs: 1,
    hint: '拖拽 / 滑动 / 方向键或 WASD 移动合并，凑出 2048',
  },
  {
    cat: 'fun',
    id: 'muyu',
    name: '电子木鱼',
    icon: '🪵',
    path: '',
    type: 'muyu',
    auto: 1,
    noapi: 1,
    fs: 1,
    hint: '点击木鱼敲击，功德 +1，连续敲击自动计数',
  },
  { cat: 'tools', id: 'bing', name: '必应壁纸', icon: '🖼️', path: '/v3/bing', type: 'bing', auto: 1 },
  { cat: 'trans', id: 'awjs', name: 'JS题目', icon: '🧩', path: '/v3/awesome-js', type: 'js', auto: 1 },

  // 学习工具
  {
    cat: 'trans',
    id: 'daily-eng',
    name: '每日一句英语',
    icon: '📖',
    path: '/v3/daily-eng',
    type: 'daily-eng',
    auto: 1,
  },
  {
    cat: 'trans',
    id: 'fanyi',
    name: '有道翻译',
    icon: '🔤',
    path: '/v3/fanyi',
    type: 'fanyi',
    auto: 0,
    inputs: [
      { n: 'text', p: '文本', d: 'hello' },
      { n: 'from', p: '源语言', d: 'en' },
      { n: 'to', p: '目标', d: 'zh-CHS' },
    ],
  },
  {
    cat: 'trans',
    id: 'gtranslate',
    name: 'Google 翻译',
    icon: '🈯',
    path: '/v3/google-translate',
    type: 'fanyi',
    auto: 0,
    inputs: [
      { n: 'text', p: '文本', d: 'hello' },
      { n: 'from', p: '源语言', d: 'en' },
      { n: 'to', p: '目标', d: 'zh-CN' },
    ],
  },
]

// ============ 卡片分组（标签页整合） ============
// 分组内多个数据源共用一张卡片，标签页切换；tabs 顺序即标签页顺序。
// 分组卡片在分类中的位置由组内首个成员在 EPS 中的位置决定；
// 搜索命中组内任一标签时整组显示，且只渲染命中的标签页
const CARD_GROUPS = [
  {
    id: 'maoyan-box',
    name: '猫眼电影榜',
    icon: '🍿',
    tabs: [
      { ep: 'maoyan-showing', label: '在映' },
      { ep: 'maoyan-coming', label: '待映' },
      { ep: 'maoyan', label: '历史票房' },
    ],
  },
  {
    id: 'douban-week',
    name: '豆瓣影视周榜',
    icon: '🎭',
    tabs: [
      { ep: 'douban', label: '电影' },
      { ep: 'douban-tv-cn', label: '华语剧集' },
      { ep: 'douban-tv-global', label: '全球剧集' },
      { ep: 'douban-show-cn', label: '华语综艺' },
      { ep: 'douban-show-global', label: '全球综艺' },
    ],
  },
  {
    id: 'baidu-week',
    name: '百度影视周榜',
    icon: '📊',
    tabs: [
      { ep: 'bdtv', label: '电视剧' },
      { ep: 'bdmovie', label: '电影' },
    ],
  },
  {
    id: 'simkl-hot',
    name: '国外流媒体影视榜',
    icon: '📺',
    tabs: [
      { ep: 'simkl-tv', label: '剧集' },
      { ep: 'simkl-movies', label: '电影' },
      { ep: 'simkl-anime', label: '动漫' },
    ],
  },
  // 网易云音乐榜：选项不写死，卡片挂载后拉一次后端榜单清单填充下拉
  // （官方有多少个榜单就有多少个选项）；选中后把榜单 id 拼进详情路径再加载。
  // tabs 只作为初始「种子项」，同时承担分组定位所需的成员 id
  {
    id: 'music-rank',
    name: '网易云音乐榜',
    icon: '🎵',
    dyn: {
      list: '/v3/ncm-rank/list',
      detail: '/v3/ncm-rank/',
    },
    tabs: [{ ep: 'ncm', label: '热歌榜' }],
  },
  {
    id: 'free-games',
    name: '免费游戏',
    icon: '🎮',
    tabs: [
      { ep: 'epic', label: 'Epic' },
      { ep: 'steam', label: 'Steam' },
    ],
  },
]
// ep.id → 所属分组 的反查表（定位跳转用）
const GROUP_OF = {}
CARD_GROUPS.forEach((g) =>
  g.tabs.forEach((t) => {
    GROUP_OF[t.ep] = g
  }),
)

// 分类计数口径 = 实际渲染的卡片数：组内每个成员 EPS 都会折叠成同一张组卡，只计一次。
// 之前直接数 EPS 条目，分组成员逐个计入导致侧栏/标题数字虚高（如影视娱乐显示 20 实为 11）
function countCards(eps) {
  const seenGroups = new Set()
  let n = 0
  eps.forEach((ep) => {
    const g = GROUP_OF[ep.id]
    if (g) {
      if (seenGroups.has(g)) return
      seenGroups.add(g)
    }
    n++
  })
  return n
}

// ============ 分类页卡片收藏 ============
// 收藏对象是分类页的「卡片」：普通卡片存 ep.id，分组卡片存 group.id（整张组卡收藏）。
// 独立 localStorage key，不挂在 cache:${CACHE_VERSION}:* 下——清数据缓存 / 升级版本号都不该把收藏清掉。
// 首页聚合视图不参与收藏（首页本身就是跨平台聚合，没有「常看哪张卡」的问题）。
const FAV_STORAGE_KEY = 'dh:favs:v1'
let favIds = loadFavs()

function knownCardId(id) {
  return EPS.some((ep) => ep.id === id) || CARD_GROUPS.some((g) => g.id === id)
}

// 读取容错：JSON 损坏 / 非数组 / 含已下线卡片 id / 重复项都静默清洗，不打断页面
function loadFavs() {
  try {
    const raw = localStorage.getItem(FAV_STORAGE_KEY)
    if (!raw) return new Set()
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return new Set()
    return new Set(arr.filter((x) => typeof x === 'string' && knownCardId(x)))
  } catch {
    return new Set()
  }
}

function saveFavs() {
  try {
    localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify([...favIds]))
  } catch {}
}

function isFav(id) {
  return favIds.has(id)
}

function favCount() {
  return favIds.size
}

const ICON_STAR = (fill, size = 14) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><polygon points="12 2.6 15 8.6 21.6 9.6 16.8 14.3 18 21 12 17.8 6 21 7.2 14.3 2.4 9.6 9 8.6 12 2.6"/></svg>`

/** 卡片标题栏星标按钮的初始 HTML（点击由 document 级事件委托统一处理） */
function favBtnHTML(id) {
  const on = isFav(id)
  const tip = on ? '取消收藏' : '收藏'
  return `<button class="btn-fav${on ? ' on' : ''}" type="button" title="${tip}" aria-label="${tip}" aria-pressed="${on}">${ICON_STAR(on)}</button>`
}

/** 同步所有星标按钮状态、侧边栏入口计数与收藏视图标题计数 */
function syncFavUI() {
  document.querySelectorAll('.card .btn-fav').forEach((btn) => {
    const card = btn.closest('.card')
    if (!card || !card.id.startsWith('card-')) return
    const on = isFav(card.id.slice(5))
    const tip = on ? '取消收藏' : '收藏'
    btn.classList.toggle('on', on)
    btn.title = tip
    btn.setAttribute('aria-label', tip)
    btn.setAttribute('aria-pressed', String(on))
    btn.innerHTML = ICON_STAR(on)
  })
  const cnt = document.querySelector('.sb-fav-btn .sb-cat-cnt')
  if (cnt) cnt.textContent = String(favCount())
  const favTitleCount = document.querySelector('.cat-section[data-cat="fav"] .cat-title .count')
  if (favTitleCount) favTitleCount.textContent = String(favCount())
}

function toggleFav(id) {
  if (!knownCardId(id)) return
  if (favIds.has(id)) favIds.delete(id)
  else favIds.add(id)
  saveFavs()
  // 收藏视图里取消收藏：直接重绘把卡片移出网格；其它视图只同步按钮与计数
  if (curView === 'cat' && curCat === 'fav') {
    render(false)
    return
  }
  syncFavUI()
}

// 收藏视图要渲染的卡片：按 EPS 定义顺序（即分类顺序）列出，分组成员折叠为一张组卡
function favEps() {
  const out = []
  const seenGroups = new Set()
  EPS.forEach((ep) => {
    const g = GROUP_OF[ep.id]
    if (g) {
      if (!favIds.has(g.id) || seenGroups.has(g.id)) return
      seenGroups.add(g.id)
      g.tabs.forEach((t) => {
        const m = EPS.find((e) => e.id === t.ep)
        if (m) out.push(m)
      })
      return
    }
    if (favIds.has(ep.id)) out.push(ep)
  })
  return out
}

// 星标点击统一委托：卡片头里的按钮只切换收藏态，不触发卡片刷新 / 行点击
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.card .btn-fav')
  if (!btn) return
  const card = btn.closest('.card')
  if (!card || !card.id.startsWith('card-')) return
  e.preventDefault()
  toggleFav(card.id.slice(5))
})

// ============ 响应式判定：断点与输入能力（CSS 与 JS 共用同一口径） ============
// MQ_TOUCH  ：主输入为触摸（手机/平板）——全屏分流用；触摸设备绕开系统 Fullscreen API，
//             避免 Android / 内嵌 WebView 进入全屏时把屏幕强制旋转为横屏。
// MQ_MOBILE ：窄屏——移动端布局/交互判定。纯按视口宽度判定（≤820px），
//             与 style.css 的 @media (max-width: 820px) 逐字一致，
//             避免大屏触控笔记本（Surface / 触摸一体机等）被误判为移动端布局。
const MQ_TOUCH = window.matchMedia('(pointer: coarse)')
const MQ_MOBILE = window.matchMedia('(max-width: 820px)')
// 三栏版式断点：≤900px 左侧栏收成抽屉（与 style.css 的抽屉媒体查询逐字一致）。
const MQ_DRAWER = window.matchMedia('(max-width: 900px)')
// 移动端布局是否生效：原分散的 window.innerWidth <=/> 820 判断统一改用它，杜绝断点散落
const isMobileLayout = () => MQ_MOBILE.matches

// ============ 菜单目录数据与同步（分类=切换视图，模块=本页目录 TOC） ============
let syncSpy = null // init 内部赋值 setupScrollSpy：render 后按新卡片集合重建滚动监听

// 某分类按渲染顺序列出的「卡片」条目：分组成员合并为一个分组条目，与 appendCards 出卡逻辑一致
function catTocEntries(catId) {
  const out = []
  const seen = new Set()
  EPS.filter((ep) => ep.cat === catId).forEach((ep) => {
    const g = GROUP_OF[ep.id]
    if (g) {
      if (seen.has(g.id)) return
      seen.add(g.id)
      out.push({ key: g.id, type: 'group', icon: groupIconHtml(g), name: g.name, epId: g.tabs[0].ep })
      return
    }
    out.push({ key: ep.id, type: 'ep', icon: iconHtml(ep), name: ep.name, epId: ep.id })
  })
  return out
}

// 目录高亮的唯一写入口：点击定位与 scroll-spy 共用（高亮单元是卡片，分组成员归到分组条目）
function setTocActive(key) {
  document.querySelectorAll('.cat-toc-item').forEach((el) => {
    el.classList.toggle('active', !!key && el.dataset.key === key)
  })
  // 分类页顶部的数据源便签行和侧边栏目录说的是同一件事（当前在看哪张卡），
  // 一并同步，避免两处高亮各说各话
  let activePill = null
  document.querySelectorAll('.cat-filter-row .hf-pill').forEach((el) => {
    const on = !!key && el.dataset.card === key
    el.classList.toggle('active', on)
    if (on) activePill = el
  })
  // 高亮换了才把它带进视野。侧边栏是纵向列表、条目总在视野里，看不出问题；
  // 而便签行是横向滚动的，靠后的分类（生活信息、趣味内容这些）滚动到时
  // 高亮根本不在可视区，等于白高亮。只在「高亮真的变了」时动手，
  // 否则用户手动横向翻看便签时会被滚动高亮不断拽回去。
  // 显式 reveal 的保护窗期内不动手：点击标签的居中动画正在进行，
  // 此时再来一次最小露出会用新程序滚动取消居中动画（见 pillRevealGuardUntil 处注释）
  if (key !== lastTocActiveKey) {
    lastTocActiveKey = key
    if (activePill && performance.now() >= pillRevealGuardUntil) ensurePillVisible(activePill)
  }
}

/** 用最小的横向滚动量把标签带进可视区（区别于点击时的 revealPill：那个会居中） */
function ensurePillVisible(pill) {
  if (!pill || !pill.isConnected) return
  // 必须延到下一帧：便签行多半是刚重建出来的，此刻浏览器还没做布局，
  // scrollWidth / clientWidth 都还是 0，「是否溢出」会直接判成不溢出而跳过——
  // 这正是「点击后标签没滚过去」的原因
  requestAnimationFrame(() => {
    const scroller = pill.parentElement
    if (!scroller || !pill.isConnected) return
    if (scroller.scrollWidth <= scroller.clientWidth) return
    const el = pill.getBoundingClientRect()
    const box = scroller.getBoundingClientRect()
    if (el.left >= box.left && el.right <= box.right) return
    const pad = 12 // 留一点余量，别让标签紧贴边线
    const delta = el.left < box.left ? el.left - box.left - pad : el.right - box.right + pad
    scroller.scrollBy({ left: delta, behavior: SMOOTH })
  })
}

// 分组条目上的「当前标签」徽章跟随卡片实际激活页；卡片未渲染时保留旧值，render 后会再同步
function updateTocBadges() {
  document.querySelectorAll('.cat-toc-item').forEach((el) => {
    const badge = el.querySelector('.tb')
    if (!badge) return
    const label = el.dataset.type === 'group' ? groupBadgeLabel(el.dataset.key) : selectBadgeLabel(el.dataset.key)
    badge.textContent = label
    badge.style.display = label ? '' : 'none'
  })
}

/** 分组条目：取卡片当前激活的那一页标签（猫眼「在映」、免费游戏「Epic」…） */
function groupBadgeLabel(key) {
  const card = document.getElementById('card-' + key)
  const activeEp = card && card.dataset.activeEp
  const g = CARD_GROUPS.find((x) => x.id === key)
  const tab = g && activeEp ? g.tabs.find((t) => t.ep === activeEp) : null
  return tab ? tab.label : ''
}

/**
 * 普通条目：取卡片上那个下拉框当前选中项的显示名。
 * Apple Music 的「地区」、QQ 音乐的「榜单」，和掘金的「分类」、
 * GitHub 的「时间范围」是同一类东西——卡片顶部摆着个下拉，
 * 侧边栏就该把「现在选的是哪个」标出来，不然点进去才发现不是想看的那个
 */
function selectBadgeLabel(epId) {
  const ep = EPS.find((x) => x.id === epId)
  const sel = ep && ep.inputs && ep.inputs.find((i) => i.sel)
  if (!sel) return ''
  const el = document.querySelector(`#card-${epId} select[name="${sel.n}"]`)
  const value = el ? el.value : sel.d
  const opt = sel.sel.find((o) => (Array.isArray(o) ? o[0] : o) === value)
  if (opt === undefined) return ''
  return Array.isArray(opt) ? opt[1] : String(opt)
}

/** 条目是否需要「当前选中项」徽章：分组卡片恒有；普通卡片看它带不带下拉 */
function hasSelectInput(e) {
  if (e.type === 'group') return true
  const ep = EPS.find((x) => x.id === e.epId)
  return !!(ep && ep.inputs && ep.inputs.some((i) => i.sel))
}

// 桌面 scroll-spy：观察当前分类的卡片，视口上部波段内最靠前的卡片即「正在阅读」的条目
let spyObserver = null
const spyVisible = new Set()
function setupScrollSpy() {
  if (spyObserver) {
    spyObserver.disconnect()
    spyObserver = null
  }
  spyVisible.clear()
  // 首页没有卡片可观察；「全部」是分类分组长页，目录里没有对应卡片条目。
  // 这里不再排除窄屏：早先禁掉是因为移动端的模块目录是「呼出面板」，跟随滚动没意义；
  // 现在内容区顶部也多了一条数据源便签行，它同样是横向滚动的，
  // 「滚到哪张卡就把哪个标签带进视野」在手机上一样成立
  if (curView === 'home' || curCat === 'all' || curCat === 'fav') return
  const keys = catTocEntries(curCat).map((e) => e.key)
  spyObserver = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        const k = en.target.dataset.spyKey
        if (en.isIntersecting) spyVisible.add(k)
        else spyVisible.delete(k)
      }
      if (!spyVisible.size) return
      // 点击意图优先：点选的卡片仍有足量部分（≥140px）在视口内时，高亮不跟随滚动，
      // 避免定位后的轻微滚动就让高亮跳走；卡片基本滚出视口后交还 scroll-spy
      const activeKey = activeModuleId
        ? GROUP_OF[activeModuleId]
          ? GROUP_OF[activeModuleId].id
          : activeModuleId
        : null
      if (activeKey) {
        const el = document.getElementById('card-' + activeKey)
        const r = el && el.getBoundingClientRect()
        const visible = r ? Math.min(window.innerHeight, r.bottom) - Math.max(0, r.top) : 0
        if (visible >= 140) {
          setTocActive(activeKey)
          return
        }
      }
      // 网格同一行的卡片同时可见，取 TOC 顺序最前的作为「当前行」位置标记
      const current = keys.find((k) => spyVisible.has(k))
      if (current) setTocActive(current)
    },
    { rootMargin: '-110px 0px -65% 0px', threshold: 0 },
  )
  keys.forEach((k) => {
    const el = document.getElementById('card-' + k)
    if (!el) return
    el.dataset.spyKey = k
    spyObserver.observe(el)
  })
}
// 跨越桌面/移动断点时重建监听（只有桌面需要 spy）
MQ_MOBILE.addEventListener('change', () => setupScrollSpy())

let curCat = 'all'
/**
 * 顶层视图：'home' = 今日热榜聚合首页（跨平台混排榜单），'cat' = 分类卡片页。
 * 两者共用 #main 由 renderImpl 分流；右侧信息栏 #rail 在桌面端**所有视图**都显示
 * （>1180px 由 CSS 控制，≤1180px 整栏 display:none），装的都是与视图无关的全局信息。
 * 默认首页，hash 为某个分类 id 时才落回分类页。
 */
let curView = 'home'
// 首页聚合数据与平台筛选（'all' = 综合）
let homeData = null
let homeDataTs = 0
const urlPlat = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('plat') : null
let homeFilter = urlPlat || 'all'
let homeKeywordFilter = null // 当前热词筛选（null 为不筛选）
// 首页每个榜单默认展示条数，超出折叠；homeExpanded 只在「当前这一屏」有效，换筛选即复位
const HOME_COLLAPSE_N = 20
let homeExpanded = false
let activeModuleId = null // 当前高亮的子菜单模块（点击模块菜单后记录）
let syncSubs = null // init 内部 refreshSubs 的对外钩子：分组卡片切标签页时同步子菜单高亮
let locateCardFn = null // init 内部 locateCard 的对外钩子：分类页数据源便签点击定位用
let switchToHomeFn = null // init 内部 switchToHome 的对外钩子：站内搜索切回首页用
let centerSubChip = null // init 内部 focusSubChip 的对外钩子：切标签页时让对应模块 chip 滚入可视区
let fanyiLangs = null

// ============ Splash 开屏：首批自动加载全部完成后渐隐 ============
// 最短展示 600ms：缓存全命中时避免一闪而过显得突兀；
// 最长 3.5s 兜底：个别接口挂起时不让遮罩长时间挡住页面
const splash = (() => {
  const MIN_SHOW = 600
  const MAX_SHOW = 3500
  let pending = 0,
    hidden = false,
    startedAt = 0,
    failSafe = null

  function hideNow() {
    if (hidden) return
    hidden = true
    clearTimeout(failSafe)
    const el = document.getElementById('splash')
    if (!el) return

    // 火焰「归位」动画：从屏幕中央飞向左上角 logo，缩小到 logo 尺寸后随遮罩淡出
    const icon = el.querySelector('.splash-icon')
    const logo = document.querySelector('.logo svg')
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (icon && logo && !reduced) {
      const s = icon.getBoundingClientRect()
      const d = logo.getBoundingClientRect()
      const scale = d.width / s.width
      const dx = d.left + d.width / 2 - (s.left + s.width / 2)
      const dy = d.top + d.height / 2 - (s.top + s.height / 2)
      icon.style.animation = 'none'
      icon.style.transition = 'transform 0.6s cubic-bezier(0.4, 0, 0.2, 1)'
      // 强制回流，确保 transition 从当前脉冲帧生效而非直接跳到终点
      void icon.getBoundingClientRect()
      icon.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`
    }

    el.classList.add('splash-hide')
    setTimeout(() => el.remove(), 700) // 等淡出/归位过渡结束再移除节点
  }
  function hide() {
    const wait = Math.max(0, MIN_SHOW - (Date.now() - startedAt))
    if (wait) setTimeout(hideNow, wait)
    else hideNow()
  }
  return {
    begin(n) {
      startedAt = Date.now()
      if (n <= 0) {
        hide()
        return
      }
      pending = n
      failSafe = setTimeout(hide, MAX_SHOW)
    },
    step() {
      if (!hidden && --pending <= 0) hide()
    },
  }
})()
let firstRenderDone = false // 仅首屏渲染触发开屏计数，切分类/搜索不再干预遮罩

// Google 翻译内置语言表（代码与 translate.googleapis.com 端点一致）
const G_LANGS = [
  ['auto', '自动检测'],
  ['zh-CN', '简体中文'],
  ['zh-TW', '繁体中文'],
  ['en', '英语'],
  ['ja', '日语'],
  ['ko', '韩语'],
  ['fr', '法语'],
  ['de', '德语'],
  ['es', '西班牙语'],
  ['ru', '俄语'],
  ['pt', '葡萄牙语'],
  ['it', '意大利语'],
  ['ar', '阿拉伯语'],
  ['th', '泰语'],
  ['vi', '越南语'],
  ['id', '印尼语'],
]

// 语言代码 → 中文名（查不到时回退显示代码本身，避免结果区出现空占位）
function gtLangLabel(code) {
  const hit = G_LANGS.find((l) => l[0] === code)
  return hit ? hit[1] : code
}

// 加载有道翻译支持的语言列表（预加载，不依赖卡片渲染）
async function loadFanyiLangs() {
  if (fanyiLangs && fanyiLangs.length) {
    fillFanyiSelects()
    return
  }
  try {
    const r = await fetch(API + '/v3/static/fanyi-langs')
    const j = await r.json()
    // 空列表视为无效（后端冷启动语言表未就绪），不缓存，保留"加载中"等待重试
    // /v3 直接返回数组（失败时为 { error } 对象，Array.isArray 会自然跳过）
    if (Array.isArray(j) && j.length > 0) {
      fanyiLangs = j.sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'))
      fillFanyiSelects()
    }
  } catch {}
}

function fillFanyiSelects() {
  if (!fanyiLangs || !fanyiLangs.length) return
  const opts = fanyiLangs.map((l) => `<option value="${esc(l.code)}">${esc(l.label)}</option>`).join('')
  document.querySelectorAll('select[data-role="fanyi-lang"]').forEach((sel) => {
    const cur = sel.value
    sel.innerHTML = opts
    // 当前值不在新列表里时不能留着赋值失败的第一个 option（会静默提交错误语言），
    // 回退到卡片默认值；默认值也没有就插一个保底 option
    if ([...sel.options].some((o) => o.value === cur)) {
      sel.value = cur
    } else {
      const def = sel.name === 'from' ? 'en' : 'zh-CHS'
      if ([...sel.options].some((o) => o.value === def)) {
        sel.value = def
      } else {
        sel.insertAdjacentHTML('afterbegin', `<option value="${def}">英语</option>`)
        sel.value = def
      }
    }
  })
}

// ============ Init ============
const $ = (s) => document.querySelector(s)
const $$ = (s) => document.querySelectorAll(s)

function esc(s) {
  if (s == null) return ''
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// 热度数值格式化兜底：把原始数值换成「987.6万」口径，与服务端
// hot-aggregate.module.ts 的 formatHot 同一套换算。飙升速报里
// hot_text 缺失时会用到它——此前该函数从未定义，这条路径一触发就 ReferenceError
function formatHot(value) {
  const v = +value
  if (!Number.isFinite(v) || v <= 0) return ''
  if (v >= 100000000) return `${Math.round(v / 10000000) / 10}亿`
  if (v >= 10000) return `${Math.round(v / 1000) / 10}万`
  return String(v)
}

// 安全 URL 校验：仅放行 http/https/mailto，其余（javascript:、data: 等）替换为 #
// 返回值还会进 href/src 等属性，引号 percent-encode 防止属性逃逸（引号本就不是合法 URL 字符）
function safeUrl(u) {
  if (!u) return '#'
  try {
    const url = new URL(u, location.origin)
    if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) return '#'
    return String(u).replace(/"/g, '%22').replace(/'/g, '%27')
  } catch {
    return '#'
  }
}

// 鼠标拖拽横向滚动：触摸端原生支持滑动，这里只补鼠标（mousedown/move/up），
// 不影响触摸手势。仅在「横向位移明显」时才抑制随后的点击，避免拖拽误触发
// 分类切换 / 平台筛选；纵向移动（如侧边栏列表）因 dx≈0 不滚动也不吞点击。
//
// 全局只挂一对 mousemove/mouseup，用共享的 dragState 记录「当前在拖哪个容器」：
// 首页每次切视图都会重建平台标签行并重新绑定，若按容器各挂一套全局监听，
// 进一次首页就多两个常驻监听，会越积越多。
let dragState = null
function enableDragScroll(container) {
  if (!container) return
  container.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return // 仅左键
    dragState = { container, startX: e.clientX, startLeft: container.scrollLeft, dx: 0 }
    container.classList.add('dragging')
    document.body.style.cursor = 'grabbing'
  })
}
window.addEventListener('mousemove', (e) => {
  if (!dragState) return
  dragState.dx = e.clientX - dragState.startX
  dragState.container.scrollLeft = dragState.startLeft - dragState.dx
})
window.addEventListener('mouseup', () => {
  if (!dragState) return
  const { container, dx } = dragState
  dragState = null
  container.classList.remove('dragging')
  document.body.style.cursor = ''
  // 发生过横向拖拽则本次点击视为拖拽结束，吞掉以免误触分类/平台筛选
  if (Math.abs(dx) > 6) {
    container.addEventListener(
      'click',
      (ev) => {
        ev.stopPropagation()
        ev.preventDefault()
      },
      { capture: true, once: true },
    )
  }
})

// P1: 骨架屏 HTML
const SKELETON_HTML =
  '<div class="skeleton">' +
  '<div class="skeleton-line" style="width:78%"></div>' +
  '<div class="skeleton-line" style="width:92%"></div>' +
  '<div class="skeleton-line" style="width:85%"></div>' +
  '<div class="skeleton-line" style="width:68%"></div>' +
  '<div class="skeleton-line" style="width:88%"></div>' +
  '<div class="skeleton-line" style="width:74%"></div>' +
  '<div class="skeleton-line" style="width:82%"></div>' +
  '<div class="skeleton-line skeleton-line-short" style="width:55%"></div></div>'

// 视图空态：复用免费游戏空态的视觉语言（图标+主文案+副说明），比一行灰字友好。
// 搜索框已移除，这里只在分类数据缺失这类异常情况下兜底
const EMPTY_HTML =
  '<div class="empty-state"><span class="es-icon">🍃</span><span class="es-text">这里还没有内容</span><span class="es-sub">换个分类看看吧</span></div>'

// 数据源不可用时的友好提示：不暴露错误码/堆栈，保留重试入口
function unavailableHTML(ep, detail) {
  return `<div class="placeholder card-unavailable">
    <span class="un-icon">😴</span>
    <span class="un-text">数据源开小差了，稍后再来看看</span>
    ${detail ? `<span class="un-detail">${esc(detail)}</span>` : ''}
    <button class="retry-btn" onclick="load(window._ep_${ep.id})">↻ 再试一次</button>
  </div>`
}

// 服务端配置缺失提示（HTTP code 503）：重试无意义，直接给部署者指引。
// 复用 unavailable 的视觉结构，图标/文案换成配置指引
function configHintHTML(ep, msg) {
  return `<div class="placeholder card-unavailable">
    <span class="un-icon">🔑</span>
    <span class="un-text">${esc(msg)}</span>
    <button class="retry-btn" onclick="load(window._ep_${ep.id})">↻ 配置好了，重新加载</button>
  </div>`
}

// ============ 必应每日壁纸背景 ============
// 壁纸开关：默认关闭（首屏更快也更省流量）；用户手动开启后写入 'wallpaper-off' = '0'——
// 关闭态既不再请求壁纸，也由 html.wallpaper-off 停掉背景层绘制。
// 首屏由 index.html 内联脚本提前打上 class，避免壁纸闪一下再消失
let wallpaperOn = false
try {
  wallpaperOn = localStorage.getItem('wallpaper-off') === '0'
} catch {}
// 已加载标记：关闭后再开启时直接复用现有背景层，不再重复请求与挂 resize 监听
let wallpaperBgLoaded = false

// 取 /v3/bing 当日壁纸：横屏优先 4K（UHD）原图、加载失败逐级回退 1920x1080；
// 竖屏（含移动端）用必应 th 服务实时派生的 1080x1920 竖版（源图即 UHD，足够清晰）。
// 缓存日期必须用上海时区：toISOString() 是 UTC 日期，东八区每天 0-8 点仍是「昨天」，
// 旧缓存会被误判为当日有效，背景比壁纸卡片晚换 8 小时——不跟随每日更换的根因就在这
async function loadWallpaperBg() {
  // 已关闭壁纸 / 已加载过：直接返回（重新开启由开关回调负责触发加载）
  if (!wallpaperOn || wallpaperBgLoaded) return
  wallpaperBgLoaded = true
  try {
    // en-CA 输出 YYYY-MM-DD；与后端 localeDate 的 Asia/Shanghai 日界保持一致
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())
    const key = 'bing-wallpaper'
    let cover = null,
      cover4k = null,
      coverPortrait = null
    let cached = null
    try {
      cached = JSON.parse(localStorage.getItem(key) || 'null')
    } catch {}
    const fromCache = (c) => {
      cover = c.cover
      cover4k = c.cover4k || cover.replace('_1920x1080.jpg', '_UHD.jpg')
      coverPortrait = c.coverPortrait || cover.replace('_1920x1080.jpg', '_1080x1920.jpg')
    }
    if (cached && cached.date === today && cached.cover) {
      fromCache(cached)
    } else {
      try {
        const r = await fetch(API + '/v3/bing')
        const j = await r.json().catch(() => null)
        const d = j && !j.error ? j : null
        if (d && d.cover) {
          cover = d.cover
          // cover_4k 为 UHD 原图；后端缺该字段时按同一 id 规则派生
          cover4k = d.cover4k || d.cover_4k || cover.replace('_1920x1080.jpg', '_UHD.jpg')
          // 由横版 URL 派生竖版裁切（必应 th 服务支持任意宽高参数，源图为 UHD 足够清晰）
          coverPortrait = cover.replace('_1920x1080.jpg', '_1080x1920.jpg')
          try {
            localStorage.setItem(key, JSON.stringify({ date: today, cover, cover4k, coverPortrait }))
          } catch {}
        }
      } catch {
        /* 当日拉取失败：下方退回过期缓存，有壁纸总比没有好 */
      }
      if (!cover && cached && cached.cover) fromCache(cached)
    }
    if (!cover) return

    // 各方向候选链：横屏首选 4K、失败回退 1080P；省流模式直接 1080P 打头；
    // 竖屏只有派生竖版一档。
    // failed 记录本次会话加载失败的 URL：回退成功后 pick 不再包含死链，
    // 否则 onload 里的「首选已变」判断会让 1080P 与 4K 互相踢皮球死循环
    const failed = new Set()
    const chain = (portrait) => {
      if (portrait) return [coverPortrait || cover]
      if (prefersSaveData()) return [cover] // 省流：跳过 UHD（体积约 3 倍）
      return cover4k && cover4k !== cover ? [cover4k, cover] : [cover]
    }
    const pick = () => chain(window.innerHeight >= window.innerWidth).filter((u) => !failed.has(u))

    // 统一走「目标图 onload 后才写入 background-image」：背景图未下载完成时该层
    // 什么都不画（旧图已被替换掉），等下载完才突然弹出——缩放窗口跨越横竖临界
    // （宽=高，典型窗口高度下紧邻移动端断点）时整页背景闪一下就是这个原因。
    // 候选链逐级回退：4K 失败静默换 1080P，全部失败保持当前画面不动，宁缺不闪
    function swapWallpaper(candidates, reveal) {
      const el = document.getElementById('wallpaperBg')
      const url = candidates[0]
      if (!el || !url) return
      const im = new Image()
      im.onload = () => {
        if (pick()[0] !== url) {
          swapWallpaper(pick(), reveal)
          return
        }
        el.style.backgroundImage = `url("${url}")`
        if (reveal) {
          el.hidden = false
          // rAF 保证首帧绘制后再淡入；但后台/冻结标签页 rAF 永不触发，
          // 壁纸会加载成功却永远不显示——setTimeout 兜底（类幂等，重复加无害）
          requestAnimationFrame(() => el.classList.add('show'))
          setTimeout(() => el.classList.add('show'), 200)
        }
      }
      im.onerror = () => {
        failed.add(url)
        swapWallpaper(pick(), reveal)
      }
      im.src = url
    }

    let lastPortrait = window.innerHeight >= window.innerWidth
    swapWallpaper(pick(), true)
    // 预载另一方向的首选图：首次跨越横竖临界时切换直接命中缓存，零等待
    const otherHead = chain(!lastPortrait).find((u) => !failed.has(u))
    if (otherHead) new Image().src = otherHead

    // 旋转屏幕/缩放窗口跨越横竖临界时按当前方向切换横竖版裁切
    window.addEventListener('resize', () => {
      const portrait = window.innerHeight >= window.innerWidth
      if (portrait === lastPortrait) return
      lastPortrait = portrait
      swapWallpaper(pick(), false)
    })
  } catch {
    /* 壁纸加载失败不影响主功能 */
  }
}

// 弱网/省流场景：用户开启浏览器「省流量」时跳过 4K 原图直接用 1080p（体积约 1/3），
// 与 4K 优先策略兼容——链表首位换成 1080p，失败回退路径不变
function prefersSaveData() {
  try {
    const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection
    return !!(c && c.saveData)
  } catch {
    return false
  }
}

function init() {
  // P0: 清理过期缓存
  cacheClean()

  // 顶栏搜索（默认必应，可切谷歌）
  initSiteSearch()

  // 万年历与农历胶囊弹窗
  initCalendarModal()

  // 7天详细天气预报弹窗
  initWeatherModal()

  // Theme：优先用 URL 参数，其次用户手动保存的偏好，否则跟随系统日间/夜间模式
  // （prefers-color-scheme 在桌面 Chrome/Edge/Firefox 与移动端 Safari/Chrome 均已支持）
  const urlTheme = new URLSearchParams(location.search).get('theme')
  const savedTheme = urlTheme || localStorage.getItem('theme')
  document.documentElement.dataset.theme =
    savedTheme === 'dark' || savedTheme === 'light'
      ? savedTheme
      : window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
  // 主题色跟随与侧栏开关文案同步：随主题切换（深色模式 / 浅色模式）
  const themeColorMeta = document.querySelector('meta[name="theme-color"]')
  const themeLabel = document.querySelector('.sb-theme-label')
  function syncThemeUI() {
    const isDark = document.documentElement.dataset.theme === 'dark'
    if (themeColorMeta) {
      themeColorMeta.content = isDark ? '#12100e' : '#ad2f1c'
    }
    if (themeLabel) {
      themeLabel.textContent = isDark ? '深色模式' : '浅色模式'
    }
  }
  syncThemeUI()
  // ============ 全屏主题天象过渡动画（浅色变深色：日落；深色变浅色：日升） ============
  let isThemeAnimating = false

  // ============ 全屏主题过渡动画「一纸昼夜 · 墨染山河」 ============
  // 浅 → 深（日暮）：宣纸昼景（朱砂日轮 + 淡墨远山）→ 墨潮自山脚漫起 → 玄墨夜山 / 缃金月 / 星子 → 落印「暮」
  // 深 → 浅（破晓）：玄墨夜景 → 晨光潮自下漫起 → 宣纸昼景（朱砂日轮 + 淡墨远山）→ 落印「晓」
  // 只动 transform / opacity；素材为静态预渲染（墨潮 WebP / 远山 SVG / 印章遮罩），
  // 层序与关键帧见 style.css 的 ttc-* 段。
  const TTC_STARS = [
    ['12%', '15%', 20, '#f3e3c2', '.03s'],
    ['27%', '23%', 14, '#fbf4e2', '.09s'],
    ['58%', '13%', 24, '#f3e3c2', '.05s'],
    ['84%', '24%', 17, '#cdb078', '.12s'],
    ['11%', '33%', 13, '#fbf4e2', '.16s'],
    ['45%', '30%', 15, '#f3e3c2', '.07s'],
    ['70%', '33%', 12, '#e8c98a', '.14s'],
    ['91%', '11%', 14, '#fbf4e2', '.02s'],
    ['38%', '9%', 12, '#e8c98a', '.11s'],
  ]
  const TTC_DOTS = [
    ['37%', '17%', 4, '#fbf4e2'],
    ['71%', '19%', 5, '#e8c98a'],
    ['21%', '37%', 4, '#fbf4e2'],
    ['63%', '38%', 3, '#f3e3c2'],
  ]
  const TTC_STAR_PATH = 'M12 0 C12 6.6 6.6 12 0 12 C6.6 12 12 17.4 12 24 C12 17.4 17.4 12 24 12 C17.4 12 12 6.6 12 0 Z'

  function ttcStarsHtml() {
    const stars = TTC_STARS.map(
      ([top, left, size, color, delay]) =>
        `<svg class="ttc-star" style="top:${top};left:${left};width:${size}px;height:${size}px;--d:${delay}" viewBox="0 0 24 24"><path d="${TTC_STAR_PATH}" fill="${color}"/></svg>`,
    ).join('')
    const dots = TTC_DOTS.map(
      ([top, left, size, color]) =>
        `<i class="ttc-star-dot" style="top:${top};left:${left};width:${size}px;height:${size}px;background:${color}"></i>`,
    ).join('')
    return stars + dots
  }

  const ttcCloudsHtml = (cls) =>
    `<div class="ttc-clouds ${cls}"><i class="ttc-cloud c1"></i><i class="ttc-cloud c2"></i><i class="ttc-cloud c3"></i></div>`

  const ttcDayScene = () =>
    '<div class="ttc-day-scene">' +
    '<div class="ttc-day-sky"></div>' +
    '<div class="ttc-day-glow"></div>' +
    ttcCloudsHtml('ttc-day-clouds') +
    '<div class="ttc-sun-track"><div class="ttc-sun-wrap"><div class="ttc-sun"></div></div></div>' +
    '<img class="ttc-hills ttc-hills-day" src="/qianli-trans-light.webp" alt="" decoding="async">' +
    '<div class="ttc-grain"></div>' +
    '</div>'

  const ttcMoonSvg =
    '<svg class="ttc-moon-svg" viewBox="0 0 120 120" aria-hidden="true">' +
    '<defs>' +
    '<linearGradient id="ttcMoonGrad" x1="0%" y1="0%" x2="100%" y2="100%">' +
    '<stop offset="0%" stop-color="#fbf3df"/>' +
    '<stop offset="56%" stop-color="#e3ca98"/>' +
    '<stop offset="100%" stop-color="#c39a5a"/>' +
    '</linearGradient>' +
    '<mask id="ttcMoonCrescent">' +
    '<rect width="120" height="120" fill="white"/>' +
    '<circle cx="80" cy="46" r="44" fill="black"/>' +
    '</mask>' +
    '</defs>' +
    '<circle cx="60" cy="60" r="48" fill="url(#ttcMoonGrad)" mask="url(#ttcMoonCrescent)"/>' +
    '</svg>'

  const ttcNightScene = () =>
    '<div class="ttc-night-scene">' +
    '<div class="ttc-night-sky"></div>' +
    ttcCloudsHtml('ttc-night-clouds') +
    `<div class="ttc-stars">${ttcStarsHtml()}</div>` +
    `<div class="ttc-moon-track"><div class="ttc-moon-wrap"><div class="ttc-moon ttc-moon-crescent">${ttcMoonSvg}</div></div></div>` +
    '<img class="ttc-hills ttc-hills-night" src="/qianli-trans-dark.webp" alt="" decoding="async">' +
    '<div class="ttc-grain"></div>' +
    '</div>'

  function buildThemeTransitionHtml(mode) {
    const dark = mode === 'mode-sunset'
    const seal =
      '<div class="ttc-seal-wrap"><span class="ttc-seal-caption">' +
      (dark ? '日暮' : '破晓') +
      '</span><span class="ttc-seal">' +
      (dark ? '暮' : '晓') +
      '</span></div>'
    return dark
      ? `<div class="ttc-sunset">${ttcDayScene()}<div class="ttc-tide ttc-ink-tide"></div>${ttcNightScene()}${seal}</div>`
      : `<div class="ttc-sunrise">${ttcNightScene()}<div class="ttc-tide ttc-dawn-tide"></div>${ttcDayScene()}${seal}</div>`
  }

  function ensureThemeOverlay() {
    let overlay = document.getElementById('themeTransitionOverlay')
    if (overlay) return overlay
    overlay = document.createElement('div')
    overlay.id = 'themeTransitionOverlay'
    overlay.className = 'theme-transition-overlay ttc-overlay'
    overlay.setAttribute('aria-hidden', 'true')
    document.body.appendChild(overlay)
    return overlay
  }

  // 过渡素材预热：墨潮 / 晨光潮 / 两套远山。只解码一次，真正起播时不再等网络
  let ttcAssetsPreloaded = false
  function preloadThemeTransitionAssets() {
    if (ttcAssetsPreloaded) return
    ttcAssetsPreloaded = true
    ;[
      '/ink-tide.webp',
      '/dawn-tide.webp',
      '/qianli-trans-light.webp',
      '/qianli-trans-dark.webp',
      '/qianli-hero-wide-light.webp',
      '/qianli-hero-wide-dark.webp',
    ].forEach((src) => {
      const img = new Image()
      img.src = src
    })
  }

  function triggerThemeTransition(nextTheme, commitChange) {
    if (isThemeAnimating) {
      commitChange()
      return
    }

    const cur = document.documentElement.dataset.theme
    if (cur === nextTheme) return

    // 减少动态偏好：快速降级过渡
    const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const overlay = ensureThemeOverlay()
    preloadThemeTransitionAssets()
    isThemeAnimating = true
    const mode = nextTheme === 'dark' ? 'mode-sunset' : 'mode-sunrise'
    const TOTAL_MS = isReduced ? 420 : 2000
    const root = document.documentElement

    // 先复位类名并挂上本次场景内容，再通过双帧 rAF 触发 .active：
    // 让首帧布局/纹理提交与动画起播错开，避免首次点击起手掉帧
    overlay.className = 'theme-transition-overlay ttc-overlay'
    overlay.innerHTML = buildThemeTransitionHtml(mode)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.classList.add('tto-running')
        overlay.className = `theme-transition-overlay ttc-overlay active ${mode}`

        // 底色在中段切换：此时底层处于 visibility: hidden 且 transition 已禁用，零视觉闪烁与过渡开销
        setTimeout(
          () => {
            commitChange()
          },
          isReduced ? 200 : Math.round(TOTAL_MS * 0.56),
        )

        // 收尾留余量，确保 100% 帧播完再撤 overlay
        setTimeout(() => {
          overlay.className = 'theme-transition-overlay ttc-overlay'
          overlay.innerHTML = ''
          root.classList.remove('tto-running')
          isThemeAnimating = false
        }, TOTAL_MS + 140)
      })
    })
  }

  // 过渡层改为「按需预热」：空闲时不挂 overlay、不下载过渡素材，
  // 只在指针悬停 / 触摸 / 聚焦主题按钮时才预挂 overlay 并预加载墨潮与远山，
  // 点下去时通常已就绪；首次直接点击则当场预热后立即开播（动画前 8% 是静置帧，来得及）。
  let themeOverlayWarmed = false
  const warmThemeOverlay = () => {
    if (themeOverlayWarmed) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    themeOverlayWarmed = true
    ensureThemeOverlay()
    preloadThemeTransitionAssets()
  }
  const themeToggleBtn = $('#themeToggle')
  if (themeToggleBtn) {
    ;['pointerenter', 'touchstart', 'focus'].forEach((ev) =>
      themeToggleBtn.addEventListener(ev, warmThemeOverlay, { once: true, passive: true }),
    )
    themeToggleBtn.onclick = () => {
      warmThemeOverlay()
      const cur = document.documentElement.dataset.theme
      const next = cur === 'dark' ? 'light' : 'dark'
      triggerThemeTransition(next, () => {
        document.documentElement.dataset.theme = next
        localStorage.setItem('theme', next)
        syncThemeUI()
        syncHeroBackground()
      })
    }
  }

  // 系统主题跟随：仅在用户没手动切换过主题时生效（手动切换会写入 localStorage，视为固定偏好）。
  // change 事件覆盖桌面与移动端；iOS 在后台期间系统外观变化时 change 可能漏发，
  // 回前台再用 visibilitychange 复核一次；旧 WebKit 只实现了已废弃的 addListener，做能力回退
  const systemDarkMQ = window.matchMedia('(prefers-color-scheme: dark)')
  function followSystemTheme() {
    if (localStorage.getItem('theme')) return
    const next = systemDarkMQ.matches ? 'dark' : 'light'
    if (document.documentElement.dataset.theme === next) return
    document.documentElement.dataset.theme = next
    syncThemeUI()
    syncHeroBackground()
  }
  if (systemDarkMQ.addEventListener) systemDarkMQ.addEventListener('change', followSystemTheme)
  else if (systemDarkMQ.addListener) systemDarkMQ.addListener(followSystemTheme)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) followSystemTheme()
  })

  // 壁纸开关（默认关闭）：开启即拉取并显形，关闭即停掉背景层绘制并记住偏好；
  // 重新开启时只有「本次会话还没加载过」才去拉取壁纸，否则直接显形
  const wallpaperBtn = $('#wallpaperToggle')
  const syncWallpaperBtn = () => {
    document.documentElement.classList.toggle('wallpaper-off', !wallpaperOn)
    if (!wallpaperBtn) return
    const label = wallpaperOn ? '关闭壁纸' : '开启壁纸'
    wallpaperBtn.title = label
    wallpaperBtn.setAttribute('aria-label', label)
    wallpaperBtn.setAttribute('aria-pressed', String(wallpaperOn))
  }
  syncWallpaperBtn()
  if (wallpaperBtn) {
    wallpaperBtn.onclick = () => {
      wallpaperOn = !wallpaperOn
      try {
        localStorage.setItem('wallpaper-off', wallpaperOn ? '0' : '1')
      } catch {}
      syncWallpaperBtn()
      if (wallpaperOn) loadWallpaperBg()
    }
  }

  // 从 URL hash 恢复视图状态（刷新不丢失）：#home 回首页，分类 id 回分类页
  const hash = location.hash.replace('#', '')
  if (hash === 'home') curView = 'home'
  else if (hash === 'fav') {
    // 我的收藏：虚拟分类视图（curCat='fav'），渲染逻辑在 renderImpl 里单独分支
    curCat = 'fav'
    curView = 'cat'
  } else if (hash && CATS.some((c) => c.id === hash)) {
    curCat = hash
    curView = 'cat'
  }

  // 必应每日壁纸背景：异步加载不阻塞首屏
  loadWallpaperBg()

  const nav = $('#catNav')
  // 两段式结构：.cat-row 是外层行容器（还要容纳桌面手风琴子菜单 .cat-sub，
  // 它靠 flex-basis:100% 换到下一行），内层 .cat-scroll 专管分类 pill——
  // pill 行一律不换行，放不下就横向滚动，溢出时两端出现可点击的箭头
  const catRow = document.createElement('div')
  catRow.className = 'cat-row'
  const catScroll = document.createElement('div')
  catScroll.className = 'cat-scroll'
  const catPills = document.createElement('div')
  catPills.className = 'cat-pills'
  const catArrowPrev = document.createElement('button')
  catArrowPrev.type = 'button'
  catArrowPrev.className = 'cat-arrow prev'
  catArrowPrev.setAttribute('aria-label', '向左查看更多分类')
  catArrowPrev.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>'
  const catArrowNext = document.createElement('button')
  catArrowNext.type = 'button'
  catArrowNext.className = 'cat-arrow next'
  catArrowNext.setAttribute('aria-label', '向右查看更多分类')
  catArrowNext.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>'
  catScroll.append(catArrowPrev, catPills, catArrowNext)
  catRow.appendChild(catScroll)
  // 鼠标拖拽横向滚动（桌面鼠标；触摸端原生支持滑动，不重复绑定）
  enableDragScroll(catPills)
  // 移动端模块面板：absolute 悬浮在吸顶分类行下方、不占文档流，
  // 吸顶高度恒定，定位系统无需再感知面板开合带来的布局变化
  const catPanel = document.createElement('div')
  catPanel.className = 'cat-panel'

  // 面板 fixed 挂在 body 下（见 init 末尾的 appendChild）：不能做 .cat-nav 的子元素——
  // 吸顶栏自身带 backdrop-filter，会形成 backdrop root，其后代的毛玻璃只能采样
  // root 内部已绘制的内容；面板悬浮在栏体之外的壁纸上，采样到的是空，模糊整体
  // 失效、退化成纯半透明。挂到 body 后 backdrop root 回到根元素才能磨砂壁纸。
  // top 跟随吸顶栏实测底边（吸顶后高度恒定，打开与窗口变化时校准即可）
  function placeCatPanel() {
    if (!isMobileLayout()) return
    catPanel.style.top = nav.getBoundingClientRect().bottom + 'px'
  }
  // 开合状态同步打在 nav（沿用 toc-open 语义）与面板本体（CSS 显示开关）上
  function setCatPanelOpen(open) {
    nav.classList.toggle('toc-open', open)
    catPanel.classList.toggle('open', open)
    if (open) placeCatPanel()
    const activeBtn = nav.querySelector('.cat-pills > button.active[data-cat]')
    if (activeBtn) {
      activeBtn.setAttribute('aria-expanded', String(!!open))
    }
    nav.classList.toggle('sub-collapsed', !open)
  }
  window.addEventListener('resize', placeCatPanel)

  // 生成某分类的子菜单项（模块名按钮，点击定位到对应卡片）
  function buildSubItems(container, catId) {
    EPS.filter((ep) => ep.cat === catId).forEach((ep) => {
      const item = document.createElement('button')
      item.className = 'cat-subitem'
      item.type = 'button'
      item.dataset.ep = ep.id
      item.innerHTML = `<span class="ci">${iconHtml(ep)}</span>${esc(ep.name)}`
      item.title = `定位到「${ep.name}」`
      item.onclick = () => locateCard(ep)
      container.appendChild(item)
    })
  }

  // 桌面侧边栏「本页目录」：按渲染顺序列卡片，分组卡合并为单条目（徽章显示当前标签页）。
  // 目录内容是静态的（分类下的卡片集合不变），动态的只有徽章与高亮，故预构建一次
  function buildToc(container, catId) {
    container.innerHTML = ''
    catTocEntries(catId).forEach((e) => {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'cat-toc-item'
      item.dataset.key = e.key
      item.dataset.type = e.type
      item.title = `定位到「${e.name}」`
      item.innerHTML =
        `<span class="mm">` +
        `<span class="ci">${e.icon}</span><span class="nm">${esc(e.name)}</span></span>` +
        (hasSelectInput(e) ? '<span class="tb"></span>' : '')
      item.onclick = () => {
        // 分组条目定位到其当前激活的标签页（卡片未渲染时回退首个标签页）
        let target = EPS.find((x) => x.id === e.epId)
        if (e.type === 'group') {
          const card = document.getElementById('card-' + e.key)
          const activeEp = card && card.dataset.activeEp
          if (activeEp) target = EPS.find((x) => x.id === activeEp) || target
        }
        if (target) locateCard(target)
      }
      container.appendChild(item)
    })
  }

  // 把元素水平居中到其可滚动容器可视区（分类 pill / 模块 chip 通用）。
  // 用 clientWidth 而不是 getBoundingClientRect().width：后者含 border，
  // 在带内边距的容器（移动端 pill 行左右各 12px）上算出的居中是偏的。
  // instant：定位跳转与页面纵向滚动同时发生，两个平滑动画叠加会让画面「乱窜」，
  // 所以跳转时要求瞬时对齐，只有用户主动切分类才用平滑滚动
  function centerInContainer(container, el, instant) {
    if (!container || container.scrollWidth <= container.clientWidth) return
    const elRect = el.getBoundingClientRect()
    const cRect = container.getBoundingClientRect()
    container.scrollTo({
      left: Math.max(0, container.scrollLeft + (elRect.left - cRect.left) - (container.clientWidth - elRect.width) / 2),
      behavior: instant ? 'instant' : SMOOTH,
    })
  }

  // 分类 pill 行左右的箭头：仅在溢出时出现，滚到某一端后该侧箭头隐藏。
  // 箭头本身会占宽度，但「显示箭头 → 可用宽度更小 → 更溢出」，不会反过来把溢出消掉，
  // 因此不存在显示/隐藏来回抖动的可能
  function setupCatArrows(scroller, prev, next) {
    const step = () => Math.max(140, Math.round(scroller.clientWidth * 0.75))
    const sync = () => {
      const max = scroller.scrollWidth - scroller.clientWidth
      const overflow = max > 1
      prev.hidden = !overflow || scroller.scrollLeft <= 1
      next.hidden = !overflow || scroller.scrollLeft >= max - 1
    }
    prev.onclick = () => scroller.scrollBy({ left: -step(), behavior: SMOOTH })
    next.onclick = () => scroller.scrollBy({ left: step(), behavior: SMOOTH })
    scroller.addEventListener('scroll', sync, { passive: true })
    window.addEventListener('resize', sync)
    // 首帧与字体就绪后各测一次：字体替换会改变 pill 宽度，直接影响是否溢出
    requestAnimationFrame(sync)
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(sync).catch(() => {})
  }

  // 让某模块在菜单中滚入可视区（定位跳转与分组标签页切换共用）：
  // 桌面端目录条目滚动到可视即可；移动端仅在面板展开时把对应 chip 滚入面板可视区
  function focusSubChip(epId) {
    const key = GROUP_OF[epId] ? GROUP_OF[epId].id : epId
    if (!isMobileLayout()) {
      const item = catRow.querySelector(`.cat-toc-item[data-key="${key}"]`)
      // behavior 显式传：scrollIntoView 的默认 'auto' 会继承 CSS 的 smooth，
      // 减少动态偏好下就降不下来了
      if (item) item.scrollIntoView({ block: 'nearest', behavior: SMOOTH })
      return
    }
    if (!nav.classList.contains('toc-open')) return
    const chip = catPanel.querySelector(`.cat-subitem[data-ep="${epId}"]`)
    if (chip) chip.scrollIntoView({ block: 'nearest', behavior: SMOOTH })
  }

  // 定位校正任务（模块级单例）：分类定位与模块定位共用一个计时器，
  // 保证同一时刻只有一个任务在滚动页面
  let alignTimer = null
  let alignToken = 0

  function stopAlign() {
    if (alignTimer) {
      clearInterval(alignTimer)
      alignTimer = null
    }
  }

  // 启动一轮校正，返回本轮 token。
  // 必须先取消上一轮：分类定位留下来的是每 100ms 把页面拉回「分类标题」的任务，
  // 若新一轮卡片定位不先清掉它，两者会朝各自目标反复拉扯，表现就是精确定位失效
  function startAlign(fn, interval) {
    stopAlign()
    alignTimer = setInterval(fn, interval)
    return ++alignToken
  }

  // 延时兜底专用：只有本轮仍是当前任务时才停止，
  // 避免上一轮遗留的 setTimeout 到期后误清新一轮的计时器
  function stopAlignIfCurrent(token) {
    if (token === alignToken) stopAlign()
  }

  // 用户手动滚动立即让位。固定引用，便于 once 监听器去重
  const abortAlign = () => stopAlign()

  // 滚动停靠位：移动端吸顶的是分类导航（单行 pill；模块面板是悬浮层，不影响高度），
  // 桌面端分类栏在侧边不遮挡内容、遮挡卡片的是吸顶顶栏——必须分端测量，
  // 否则桌面端会算出负偏移导致根本不滚动。
  function scrollDockTop() {
    // 吸顶停靠底边：取决于分类导航此刻是不是「顶部吸顶条」。
    // 三栏版式下它位于左侧固定栏内（position: static），会遮挡卡片的只有内容区顶栏；
    // 这里按 computed position 实测判断，而不是按视口宽度猜断点——
    // 断点一改就失效的口径不要写第二遍。
    const navEl = document.querySelector('.cat-nav')
    if (navEl && getComputedStyle(navEl).position === 'sticky') {
      return navEl.getBoundingClientRect().bottom + 12
    }
    const topbar = document.querySelector('.topbar')
    return (topbar ? topbar.getBoundingClientRect().bottom : 0) + 12
  }

  // 刷新菜单与页面状态同步：桌面目录展开/高亮、移动面板 chips、分组卡标签徽章
  function refreshSubs() {
    // 首页视图没有「当前分类」，目录一律收起
    catRow.querySelectorAll('.cat-sub').forEach((el) => {
      el.classList.toggle('open', curView !== 'home' && el.dataset.for === curCat)
    })
    // 移动端面板：EPS 级 chips，分组成员可直达对应标签页
    catPanel.innerHTML = ''
    if (curView !== 'home' && curCat !== 'all' && curCat !== 'fav') buildSubItems(catPanel, curCat)
    // 高亮单元是「卡片」：activeModuleId 属于分组成员时归到分组条目
    const key = activeModuleId ? (GROUP_OF[activeModuleId] ? GROUP_OF[activeModuleId].id : activeModuleId) : null
    setTocActive(key)
    catPanel.querySelectorAll('.cat-subitem').forEach((el) => {
      el.classList.toggle('active', el.dataset.ep === activeModuleId)
    })
    updateTocBadges()
  }
  // 暴露给顶层函数（分组卡片切标签页时同步子菜单高亮 + chip 滚入可视区；
  // render() 末尾也会调用以对齐重建后的 DOM）
  syncSubs = refreshSubs
  centerSubChip = focusSubChip
  syncSpy = setupScrollSpy
  locateCardFn = locateCard

  // 定位模块卡片：必要时切分类 → 滚动到卡片并闪烁高亮
  function locateCard(ep) {
    // 定位目标只存在于分类页：先确保视图已切回，否则 render 出来的仍是首页
    curView = 'cat'
    // 移动端模块面板是悬浮层：定位即收起，避免遮住落点卡片
    setCatPanelOpen(false)
    // 移动端侧栏抽屉里发起的定位同理：抽屉与遮罩挡着落点卡片，定位即收起
    // （桌面侧栏常驻不受影响；sb-locked 解除后，下方滚动定位不会再被 overflow:hidden 吞掉）
    if (appShell && appShell.classList.contains('sidebar-open')) setSidebarOpen(false)
    let switched = false
    if (curCat !== ep.cat) {
      switched = true
      curCat = ep.cat
      // 定位跳转切换分类同样要解除折叠态，保证箭头朝向与目录展开状态一致
      nav.classList.remove('sub-collapsed')
      location.hash = ep.cat
      $$('.cat-pills > button').forEach((x) => x.classList.remove('active'))
      const btn = catRow.querySelector(`button[data-cat="${ep.cat}"]`)
      if (btn) {
        btn.classList.add('active')
        // pill 行放不下时：让选中的分类滚回可视区（内部按宽度判断，够宽时跳过）。
        // instant：本次是「定位跳转」，紧接着页面会纵跳，横向若同时平滑滑动会互相干扰
        centerInContainer(catPills, btn, true)
      }
    }
    // 定位任何卡片都解除折叠态，保证左侧分类目录展开并滚到目标项
    nav.classList.remove('sub-collapsed')
    activeModuleId = ep.id
    refreshSubs()
    // 桌面与窄屏均把选中模块滚入菜单可视区（切分类时等 DOM 展开完成）
    if (switched) setTimeout(() => focusSubChip(ep.id), 80)
    else focusSubChip(ep.id)
    // 分类未切换时卡片本就在 DOM 里，跳过完整 render：render 会把整页连同数据源
    // 便签行一起重建——便签行滚动位置清零、revealPill 刚启动的居中动画随旧元素
    // 一起被丢弃，随后只能靠 ensurePillVisible 做最小露出补偿。移动端性能下这条
    // 「归零→重滑」链路要跑一秒以上，肉眼可见标签行先弹回开头再滑回来（抖动），
    // 且点击的标签最终停在贴边位而非居中位，右端箭头也因到不了 max 而不消失。
    // 仅在分类切换、或视图尚未渲染出目标卡（如首次进入）时才走 render。
    const group = GROUP_OF[ep.id]
    const cardId = group ? 'card-' + group.id : 'card-' + ep.id
    if (switched || !document.getElementById(cardId)) {
      // render 会重建便签行，旧元素上未完成的居中动画必然作废，
      // 保护窗也要一并解除，否则重建后的最小露出补偿会被拦掉、选中标签停在屏幕外
      pillRevealGuardUntil = 0
      // sync=true：跳过 View Transition，保证 render() 返回时新 DOM 已就绪，
      // 下面才能量到正确坐标（VT 的回调要等下一帧，量到的会是旧 DOM）
      render(true)
    }
    // 此时目标卡必然存在。
    // 不用 scrollIntoView：它会被可滚动祖先截胡且受布局变化影响，
    // 直接计算卡片绝对坐标用 window.scrollTo 定位最可靠。
    // 分组成员：定位目标是所属分组卡片，并激活 ep 对应的标签页
    // （activate 内部懒加载该标签页数据；activeModuleId 已在上方设置，无需重复）
    const card = document.getElementById(cardId)
    if (card && group && typeof card._activateTab === 'function') card._activateTab(ep.id)
    if (card) {
      // 若目标卡仍在视口懒加载队列中，立即触发加载，无需等待滚动动画到位
      if (card.dataset.lazyEp) {
        const epId = card.dataset.lazyEp
        delete card.dataset.lazyEp
        delete card.dataset.forceUpdate
        if (cardLazyObserver) cardLazyObserver.unobserve(card)
        const targetEp = EPS.find((e) => e.id === epId) || ep
        load(targetEp)
      }
      // 先停掉上一轮校正（可能是分类定位留下的）：它会持续把页面拉回分类标题，
      // 与本次卡片定位争抢滚动位置，是精确定位失效的直接原因
      stopAlign()

      // 懒渲染（content-visibility）与精确定位结构性冲突：目标卡处于视口外时
      // 高度是估算值，首跳必然偏；滚动过去后它实渲染、下方卡片也陆续实渲染，
      // 高度又变 → 校正反复追赶甚至过冲。定位前临时禁用懒渲染：目标卡真实布局
      // 立即参与计算，首跳即可精确；轮询稳定后恢复（移除类），懒渲染利益不受影响
      card.classList.add('locate-force')

      // 停靠位与分类定位共用 scrollDockTop()（分端测量顶栏/分类导航底边）
      const absY = () => card.getBoundingClientRect().top + window.scrollY - scrollDockTop()
      // 首跳用 instant：smooth 动画在后台/遮挡标签页会被暂停导致定位中断，
      // 精确性优先于过渡动画；随后的轮询校正同样是瞬时对齐
      window.scrollTo({ top: absY(), behavior: 'instant' })
      // 卡片数据/图片异步加载会改变前方卡片高度，轮询校正：
      // 250ms 间隔快速对齐（懒渲染下卡片陆续实渲染，高度渐进稳定，间隔太长会
      // 永远慢一拍）；「连续 4 次文档高度无变化且已对齐」提前退出，9s 超时兜底；
      // 用户手动滚动立即让位
      let aligned = 0,
        stableH = 0,
        lastH = 0,
        tries = 0
      const finishAlign = () => card.classList.remove('locate-force')
      const token = startAlign(() => {
        tries++
        const h = document.documentElement.scrollHeight
        stableH = h === lastH ? stableH + 1 : 0
        lastH = h
        if (!card.isConnected || tries > 36 || (aligned >= 1 && stableH >= 4)) {
          stopAlign()
          finishAlign()
          return
        }
        if (Math.abs(card.getBoundingClientRect().top - scrollDockTop()) < 20) {
          aligned++
          return
        }
        aligned = 0
        // behavior:'instant' 必须显式传：不带 behavior 的 scrollTo 会继承
        // html { scroll-behavior: smooth }，长距离 smooth 动画在后台/节流标签页
        // 被暂停导致校正永远追不上（滚动卡在半途）
        window.scrollTo({ top: absY(), behavior: 'instant' })
      }, 250)
      window.addEventListener(
        'wheel',
        () => {
          stopAlign()
          finishAlign()
        },
        { once: true, passive: true },
      )
      window.addEventListener(
        'touchmove',
        () => {
          stopAlign()
          finishAlign()
        },
        { once: true, passive: true },
      )
      setTimeout(() => {
        stopAlignIfCurrent(token)
        finishAlign()
      }, 9300)
      card.classList.add('locate-flash')
      setTimeout(() => card.classList.remove('locate-flash'), 3000)
    }
  }

  // 点分类后定位到该分类的标题行。
  // 必须在 refreshSubs() + render() 之后调用：render() 会重建 #main，
  // 在它之前算出的坐标指向的是即将被销毁的旧 DOM。
  // 移动端吸顶高度已恒定（模块面板是悬浮层不占文档流），但卡片图片异步加载
  // 仍会改变上方高度，所以定位后的轮询校正保留。
  // 逐卡补 contain-intrinsic-size 基准：scroll 定位前卡片被 content-visibility
  // 跳过渲染时高度是估算值，定位算出的坐标会失准——校正在卡片依次渲染后自然收敛
  function scrollToCatTitle(catId) {
    // 取消上一轮校正（可能是模块定位留下的），避免两个计时器争抢滚动位置
    stopAlign()

    // 「全部」渲染的是所有分类的分组列表，本身就是从头看起，保持回到页面顶部
    if (catId === 'all') {
      window.scrollTo({ top: 0, behavior: SMOOTH })
      return
    }

    const title = document.querySelector(`.cat-section[data-cat="${catId}"] .cat-title`)
    if (!title) return

    const absY = () => Math.max(0, title.getBoundingClientRect().top + window.scrollY - scrollDockTop())

    // 首跳 instant：smooth 会被随后的折叠过渡与布局变化打断，精确性优先
    window.scrollTo({ top: absY(), behavior: 'instant' })

    // 轮询校正：卡片异步加载（含图片）会改变上方高度，每轮都按当前坐标重新对齐。
    // 两个关键点：
    // ① 必须「未对齐就滚」，而不是「只在坐标变化时才滚」——首跳有可能落在
    //    render() 刚重建 DOM、布局尚未稳定的瞬间被浏览器钳掉，此时坐标并没有变化，
    //    旧写法便不再重试，定位就永久偏着（实测偏 35~53px，而 9 秒内只发出过一次 scrollTo）。
    // ② 收敛判据用「文档高度连续 4 次不变」而不是只看坐标：数据还在陆续回来时，
    //    坐标可能恰好短暂不变，只按坐标会在 200ms 内就停掉校正，等剩余内容加载完位置就偏了。
    // 上限 4.5s；用户手动滚动（滚轮/触摸）立即让位。
    let stableH = 0,
      lastH = 0,
      tries = 0
    const token = startAlign(() => {
      if (++tries > 45) {
        stopAlign()
        return
      }
      const h = document.documentElement.scrollHeight
      stableH = h === lastH ? stableH + 1 : 0
      lastH = h
      const delta = title.getBoundingClientRect().top - scrollDockTop()
      if (Math.abs(delta) >= 2) {
        window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior: 'instant' })
        return
      }
      if (stableH >= 4) stopAlign()
    }, 100)

    window.addEventListener('wheel', abortAlign, { once: true, passive: true })
    window.addEventListener('touchmove', abortAlign, { once: true, passive: true })
    setTimeout(() => stopAlignIfCurrent(token), 5000)
  }

  // 首页入口：与分类按钮同住 .cat-pills，样式自动一致；点击切到聚合视图
  const homeBtn = document.createElement('button')
  homeBtn.type = 'button'
  homeBtn.dataset.view = 'home'
  homeBtn.setAttribute('aria-expanded', 'false')
  homeBtn.className = 'sb-cat-btn sb-home-btn'
  homeBtn.innerHTML = `
    <span class="sb-cat-icon icon-home"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="${HERO_FLAME_PATH}"/></svg></span>
    <span class="sb-cat-name">今日热榜</span>
    <span class="sb-cat-arrow"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg></span>
  `
  homeBtn.onclick = () => switchToHome()
  catPills.appendChild(homeBtn)
  if (curView === 'home') homeBtn.classList.add('active')

  // 「我的收藏」入口：紧跟在「今日热榜」之后，沿用分类按钮的图标 + 名称 + 数量徽标；
  // 没有子目录（不挂 .cat-sub、不显示箭头），点击切到收藏视图
  const favBtn = document.createElement('button')
  favBtn.type = 'button'
  favBtn.dataset.cat = 'fav'
  favBtn.className = 'sb-cat-btn sb-fav-btn'
  favBtn.innerHTML = `
    <span class="sb-cat-icon icon-fav">${ICON_STAR(true, 16)}</span>
    <span class="sb-cat-name">我的收藏</span>
    <span class="sb-cat-cnt cnt">${favCount()}</span>
  `
  favBtn.onclick = () => switchToFav()
  catPills.appendChild(favBtn)
  if (curView === 'cat' && curCat === 'fav') favBtn.classList.add('active')

  // 切回聚合首页：点亮首页入口、熄灭全部分类（含目录展开态），并回到页面顶部
  function switchToHome() {
    // 同样不关抽屉：抽屉里的任何一次点击都只负责「切视图」，关不关交给用户自己决定
    curView = 'home'
    activeModuleId = null
    location.hash = 'home'
    $$('.cat-pills > button').forEach((x) => {
      x.classList.remove('active')
      x.setAttribute('aria-expanded', 'false')
    })
    homeBtn.classList.add('active')
    // 回首页 = 没有任何分类目录是展开的，所以这里要**加上** sub-collapsed 而不是移除。
    // 原来写成 remove：虽然首页本来就没有 .open 的目录、看不出区别，但箭头朝向是靠
    // sub-collapsed 推出来的，状态说反了就会在下次展开时丢掉动画（见 style.css 里
    // .cat-pills > button[data-cat]::before 的注释）。
    nav.classList.add('sub-collapsed')
    refreshSubs()
    render(true)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
  switchToHomeFn = switchToHome

  // 切到「我的收藏」视图：与分类切换同一套副作用（hash、高亮、目录复位、回到顶部、渲染）
  function switchToFav() {
    const fromHome = curView === 'home'
    curView = 'cat'
    if (curCat === 'fav' && !fromHome) return
    curCat = 'fav'
    activeModuleId = null
    nav.classList.remove('sub-collapsed')
    location.hash = 'fav'
    $$('.cat-pills > button').forEach((x) => {
      x.classList.remove('active')
      x.setAttribute('aria-expanded', 'false')
    })
    favBtn.classList.add('active')
    centerInContainer(catPills, favBtn)
    refreshSubs()
    window.scrollTo({ top: 0, behavior: 'instant' })
    render(true)
    scrollToCatTitle('fav')
    if (appShell && appShell.classList.contains('sidebar-open')) sidebarPendingLocate = true
  }

  CATS.forEach((c) => {
    // 「全部」不再出现在侧边栏菜单里：首页已经是跨平台聚合视图，
    // 这个「把各分类卡片从头铺一遍」的长页没有额外价值。
    // 只跳过菜单按钮，curCat==='all' 的渲染分支保留——hash 直接写 #all 时仍能访问
    if (c.id === 'all') return
    const b = document.createElement('button')
    b.dataset.cat = c.id
    b.className = `sb-cat-btn cat-${c.id}`
    if (curView === 'cat' && c.id === curCat) b.classList.add('active')
    // aria-expanded：已激活分类的按钮兼有「展开/收起目录」语义（桌面手风琴/移动面板）
    // 构建时按平台实际状态给值：桌面默认展开（手风琴随分类切换自动展开），
    // 移动端面板默认收起，且已开时保持 true——pill 随 render 重建，nav 的状态是持久的
    b.setAttribute(
      'aria-expanded',
      curView === 'cat' && c.id === curCat && c.id !== 'all'
        ? String(isMobileLayout() ? nav.classList.contains('toc-open') : true)
        : 'false',
    )
    // 计数 = 实际卡片数：分组成员折叠为一张组卡只计一次（见 countCards）
    const count = countCards(c.id === 'all' ? EPS : EPS.filter((ep) => ep.cat === c.id))
    const cleanName = c.name.replace(/^[^\s]+\s+/, '')
    b.innerHTML = `
      <span class="sb-cat-icon icon-${c.id}">${CAT_ICONS[c.id] || '📁'}</span>
      <span class="sb-cat-name">${esc(cleanName)}</span>
      <span class="sb-cat-cnt cnt">${count}</span>
      <span class="sb-cat-arrow"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg></span>
    `
    b.onclick = () => {
      // 从首页切回分类页：哪怕点的是「当前分类」也是一次视图切换，不走下面的开合分支
      const fromHome = curView === 'home'
      curView = 'cat'
      // 这里不关抽屉：抽屉里点分类只是「换个分类继续看」，关掉反而要重新拉开。
      // 抽屉的关闭只留给点击遮罩 / ✕ 按钮 / Esc（见下面的绑定）
      if (curCat === c.id && !fromHome) {
        if (c.id === 'all') return
        // 重复点击当前分类 = 手风琴展开/收起其下的子菜单（数据源目录）
        // 保持当前激活模块（如 BBC）的高亮不变，也不改变页面的滚动位置
        nav.classList.toggle('sub-collapsed')
        const isCollapsed = nav.classList.contains('sub-collapsed')
        b.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true')
        if (isMobileLayout()) {
          setCatPanelOpen(!isCollapsed)
        }
        return
      }
      curCat = c.id
      activeModuleId = null // 切换分类后之前的模块高亮不再适用
      // 桌面：切换后必须展开新分类目录，否则箭头朝向与展开状态脱节；
      // 移动端面板保持当前开合——开着就地换内容，关着不打扰
      nav.classList.remove('sub-collapsed')
      location.hash = c.id
      $$('.cat-pills > button').forEach((x) => {
        x.classList.remove('active')
        x.setAttribute('aria-expanded', 'false')
      })
      b.classList.add('active')
      b.setAttribute('aria-expanded', c.id !== 'all' ? 'true' : 'false')
      // pill 行放不下时把选中的分类居中（内部按宽度判断，够宽时跳过）
      centerInContainer(catPills, b)
      refreshSubs()
      // 切分类前先将滚动位置复位，避免上一页遗留的深层滚动偏移行导致下方视口外卡片被误判为可见
      window.scrollTo({ top: 0, behavior: 'instant' })
      // sync：scrollToCatTitle 紧接着要测量新渲染出来的分类标题位置
      render(true)
      scrollToCatTitle(c.id)
      // 抽屉开着时上面这次定位会被 overflow:hidden 吃掉，标记一下等关抽屉时补做
      if (appShell && appShell.classList.contains('sidebar-open')) sidebarPendingLocate = true
    }
    catPills.appendChild(b)
    // 手风琴目录：紧跟所属分类按钮插进 .cat-pills 内部（而不是外层 .cat-row）。
    // 侧边栏是纵向列表，目录必须与按钮相邻才能「就地展开」；
    // inner 包装层供 grid-template-rows 0fr→1fr 展开动画使用
    if (c.id !== 'all') {
      const sub = document.createElement('div')
      sub.className = 'cat-sub'
      sub.dataset.for = c.id
      const inner = document.createElement('div')
      inner.className = 'cat-sub-inner'
      buildToc(inner, c.id)
      sub.appendChild(inner)
      catPills.appendChild(sub)
    }
  })

  // ===== 抽屉式侧边栏（窄屏）=====
  // 断点与 style.css 的 @media (max-width: 900px) 逐字一致：
  // 该宽度以下侧边栏是抽屉（点 ☰ 展开），以上常驻——两边共用一个口径，避免各写一套
  const appShell = $('#appShell')
  const sbMask = $('#sbMask')
  const sbToggle = $('#sbToggle')
  const sbClose = $('#sbClose')
  let sidebarTimer = 0
  // 位移期间的毛玻璃降档标记：见 style.css 的 .app-shell.sb-animating
  let sidebarAnimTimer = 0
  // 抽屉打开期间选过分类的标记：见 setSidebarOpen 关闭分支里的补偿定位
  let sidebarPendingLocate = false
  // 打开抽屉后的对位任务（等目录展开动画收位再滚动），见 alignSidebarToCurrent
  let sidebarLocateRAF = 0

  // 当前「正在看」的那一条：scroll-spy 只改 .active 类、不写 activeModuleId，
  // 所以不能只靠 activeModuleId 反推目标——浏览到靠后的卡片时，反推出的仍是
  // 分类按钮，抽屉自然一动不动。高亮本身是准的（用户可见），直接拿高亮条目。
  function currentSidebarTarget(sub) {
    const marked = sub.querySelector('.cat-toc-item.active')
    if (marked) return marked
    const key = activeModuleId ? (GROUP_OF[activeModuleId] ? GROUP_OF[activeModuleId].id : activeModuleId) : null
    return (
      (key && sub.querySelector(`.cat-toc-item[data-key="${key}"]`)) ||
      catPills.querySelector(`.sb-cat-btn[data-cat="${curCat}"]`)
    )
  }

  // 只滚抽屉自身（.sidebar 就是 overflow-y:auto 的滚动容器），
  // 不用 scrollIntoView——后者会把背后已锁滚动的页面一起带上
  function revealInSidebar(target) {
    const box = appShell && appShell.querySelector('.sidebar')
    if (!box || !target) return
    const b = box.getBoundingClientRect()
    const t = target.getBoundingClientRect()
    // 高度为 0 说明目录还收着（或在当前断点下不展示），位置没有意义，交给下一帧
    if (t.height < 1) return
    // 已经完整可见就不动：每次开抽屉都跳一下反而烦
    if (t.top >= b.top + 12 && t.bottom <= b.bottom - 12) return
    // rect.top 是边框外沿，换算成滚动内容坐标要先扣掉边框与内边距
    const head = box.clientTop + (parseFloat(getComputedStyle(box).paddingTop) || 0)
    const top = box.scrollTop + (t.top - b.top) - head - (box.clientHeight - t.height) / 2
    box.scrollTo({ top: Math.max(0, top), behavior: SMOOTH })
  }

  // 抽屉打开时对齐到「当前在看的东西」：展开当前分类的目录，并把它滚进可视区。
  // 窄屏下经常是从首页点卡片直接进来的，侧栏这时还停在顶部、目录也还是收起的，
  // 打开抽屉只看到一排折叠分类，得自己再翻一遍当前分类在哪——正是这个反馈
  function alignSidebarToCurrent() {
    if (!catPills || curView !== 'cat' || !curCat || curCat === 'all') return
    const sub = catPills.querySelector(`.cat-sub[data-for="${curCat}"]`)
    if (!sub) return
    // 手动折叠过（nav 上挂着 sub-collapsed）也一并展开：打开抽屉的意图就是「看我在哪」
    if (nav) nav.classList.remove('sub-collapsed')
    sub.classList.add('open')
    // 目录展开是 250ms 的高度动画，抽屉自身也还在滑入：动画期间条目坐标一直在变，
    // 此刻算出来的位置滚不准。轮询到 scrollHeight 连续两帧不变（动画收位）再定位，
    // 1s 兜底；等待期间退出抽屉则直接放弃
    cancelAnimationFrame(sidebarLocateRAF)
    const started = performance.now()
    let lastH = -1
    let stable = 0
    const tick = () => {
      if (!appShell || !appShell.classList.contains('sidebar-open')) return
      const box = appShell.querySelector('.sidebar')
      if (!box) return
      const elapsed = performance.now() - started
      // 前 160ms 不判定「稳定」：过渡可能还没真正起步，连续两帧同高会被误判成收位
      if (elapsed < 160) {
        sidebarLocateRAF = requestAnimationFrame(tick)
        return
      }
      if (box.scrollHeight === lastH) stable++
      else stable = 0
      lastH = box.scrollHeight
      if (stable >= 2 || elapsed > 1000) {
        revealInSidebar(currentSidebarTarget(sub))
        return
      }
      sidebarLocateRAF = requestAnimationFrame(tick)
    }
    sidebarLocateRAF = requestAnimationFrame(tick)
  }

  function setSidebarOpen(open) {
    if (!appShell) return
    const shouldOpen = !!open && MQ_DRAWER.matches
    // 只在开合真正发生的那一次挂降档类：重复调用（点外部每下都关一遍）不该让
    // 面板反复从磨砂切成轻模糊
    if (shouldOpen !== appShell.classList.contains('sidebar-open')) {
      appShell.classList.add('sb-animating')
      clearTimeout(sidebarAnimTimer)
      sidebarAnimTimer = setTimeout(() => appShell.classList.remove('sb-animating'), 400)
    }
    appShell.classList.toggle('sidebar-open', shouldOpen)
    if (sbToggle) sbToggle.setAttribute('aria-expanded', String(shouldOpen))
    // 抽屉展开后补画天气卡：收起期间它只记状态没落 DOM（避免隐藏时预下载图片）
    if (shouldOpen) restoreHeroWeather()
    // 抽屉展开时锁住页面滚动，避免背后的列表跟着手指跑
    document.body.classList.toggle('sb-locked', shouldOpen)
    if (!sbMask) return
    clearTimeout(sidebarTimer)
    if (shouldOpen) {
      sbMask.hidden = false
      // 先强制一次样式计算再上 .show：display:none → block 若和 opacity 变化落在
      // 同一帧，浏览器会直接按最终值绘制，淡入根本不播（观感就是「啪」地出现）。
      // rAF 在部分浏览器里仍会和绘制批到同一帧，读一次 offsetWidth 才是最稳的同步点
      void sbMask.offsetWidth
      sbMask.classList.add('show')
      // 展开当前分类的目录并滚到当前平台那一项：抽屉每次都从顶部开始太"失忆"
      alignSidebarToCurrent()
    } else {
      sbMask.classList.remove('show')
      // 等淡出过渡结束再真正隐藏，否则 display:none 会把过渡掐断
      // 220ms：略大于抽屉收起的 200ms，遮罩不会比面板先消失
      sidebarTimer = setTimeout(() => {
        if (!appShell.classList.contains('sidebar-open')) sbMask.hidden = true
      }, 220)
      // 补偿定位：抽屉开着时 body 是 overflow:hidden，点分类后那次 scrollToCatTitle
      // 会被吞掉（轮询校正也会因「文档高度连续不变」提前退出）。
      // 这里在解锁之后补一次，保证关掉抽屉时看到的就是刚选的那个分类
      if (sidebarPendingLocate) {
        sidebarPendingLocate = false
        scrollToCatTitle(curCat)
      }
    }
  }
  function closeSidebar() {
    setSidebarOpen(false)
  }

  // 点汉堡开/关侧栏抽屉。移动端目录面板（.cat-panel）归吸顶分类栏自己管，
  // 不在这条路径上——它挂在 nav 上、与侧栏抽屉互不包含
  if (sbToggle)
    sbToggle.onclick = () => {
      setSidebarOpen(!appShell.classList.contains('sidebar-open'))
    }
  // 抽屉的关闭路径：✕ 按钮、点遮罩空白处、点击侧栏外部、Esc。
  // 菜单项自身的点击一律不关（点分类只是切换/展开，点完还想接着点）
  if (sbClose) {
    sbClose.onclick = (e) => {
      e.stopPropagation()
      closeSidebar()
    }
  }
  if (sbMask) {
    sbMask.onclick = (e) => {
      e.stopPropagation()
      closeSidebar()
    }
  }
  document.addEventListener('click', (e) => {
    if (!appShell || !appShell.classList.contains('sidebar-open')) return
    // 若点击发生在任何全屏弹窗（如天气详情、万年历）内部或其遮罩上，绝不得关闭侧栏抽屉
    if (e.target && e.target.closest && e.target.closest('.cal-modal-overlay, .wx-modal-overlay')) return
    // 若当前仍有全屏弹窗处于打开状态，点击外部不应误收抽屉
    const activeModal = document.querySelector('.cal-modal-overlay:not([hidden]), .wx-modal-overlay:not([hidden])')
    if (activeModal) return

    const sidebar = document.querySelector('.sidebar')
    if (sidebar && !sidebar.contains(e.target) && (!sbToggle || !sbToggle.contains(e.target))) {
      closeSidebar()
    }
  })
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    // 若当前有全屏弹窗处于打开状态，Esc 仅用于关闭最上层弹窗，绝不得关闭侧栏抽屉
    const activeModal = document.querySelector('.cal-modal-overlay:not([hidden]), .wx-modal-overlay:not([hidden])')
    if (activeModal) return

    closeSidebar()
  })
  // 视口变宽回到桌面版式时收起抽屉，避免 sidebar-open / sb-locked 残留
  MQ_DRAWER.addEventListener('change', () => {
    if (!MQ_DRAWER.matches) {
      setSidebarOpen(false)
    }
  })
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('openSidebar')) {
    setTimeout(() => setSidebarOpen(true), 50)
  }

  // 窄屏目录入口统一走吸顶分类栏：点当前分类 pill → setCatPanelOpen（见上方 catPanel）。
  // 原来那个左下角悬浮 FAB + #tocPanel 左抽屉已移除——两者描述的是同一件事
  // （当前分类的数据源目录），却各自维护一套高亮与滚动锁，粒度还不一致。

  nav.appendChild(catRow)
  // 面板挂 body 下而非 nav 内：nav 自身的 backdrop-filter 会成为 backdrop root，
  // 其后代的毛玻璃只能采样 root 内部内容，悬浮在壁纸上时采样为空、模糊失效
  // （退化成纯半透明）。挂 body 下让面板与 nav 平级，各自独立磨砂壁纸
  document.body.appendChild(catPanel)
  refreshSubs()
  // 移动端模块面板的常规退出路径：点击面板外任意处 / Esc（定位点击由 locateCard 自己收起）
  document.addEventListener('click', (e) => {
    if (!isMobileLayout()) return
    if (!nav.classList.contains('toc-open')) return
    if (!nav.contains(e.target) && !catPanel.contains(e.target)) setCatPanelOpen(false)
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setCatPanelOpen(false)
  })
  // 浏览器前进/后退与手动改 hash 时同步视图：hash 只在站内点击时写入、从不回读，
  // 返回键改了 hash 页面却停在原视图（全站没有 hashchange 监听）。
  // 复用 pill / 首页按钮的 click 走完整副作用链（render、滚动、高亮、抽屉状态）；
  // hash 与当前视图一致时忽略——站内导航自己触发的 hashchange 不能再点击一遍打转
  window.addEventListener('hashchange', () => {
    const h = location.hash.replace('#', '')
    if (h === 'home') {
      if (curView !== 'home') document.querySelector('.cat-pills > button[data-view="home"]')?.click()
      return
    }
    if (h === 'fav') {
      if (curView !== 'cat' || curCat !== 'fav') favBtn.click()
      return
    }
    if (h && CATS.some((c) => c.id === h) && (curView !== 'cat' || curCat !== h)) {
      catPills.querySelector(`button[data-cat="${h}"]`)?.click()
    }
  })
  // 刷新/hash 恢复后：把当前激活的分类 pill 滚入视野，避免落在屏幕外
  const activeBtn = catPills.querySelector('button.active')
  if (activeBtn) centerInContainer(catPills, activeBtn)
  // 箭头显隐由溢出状态驱动（首帧 + resize + 滚动 + 字体就绪都会重算）
  setupCatArrows(catPills, catArrowPrev, catArrowNext)

  // 实时时钟（精确到秒）
  // 日期文本按可用宽度自适应，任何宽度下都不出现省略号（判定见 fitClocks）：
  //   完整版「今天是 2026年9月13日 周日」放得下就用完整版，放不下降级短版「9月13日 周日」；
  //   移动端连短版都放不下时，把时间胶囊整体换到独立一行，再按同一规则重判。
  // 一日进度填充：当前秒数 / 86400 * 100，0:00 起铺满到 24:00
  const timeEls = [$('#clockTimeDesktop'), $('#clockTimeMobile')]
  const dateDesktopEl = $('#clockDateDesktop')
  const dateMobileEl = $('#clockDateMobile')
  const clockElDesktop = $('#clockDesktop')
  const clockElMobile = $('#clockMobile')
  const fillEls = document.querySelectorAll('.clock-fill')
  const clockEls = [clockElDesktop, clockElMobile]
  const wdNames = ['日', '一', '二', '三', '四', '五', '六']
  function pad(n) {
    return String(n).padStart(2, '0')
  }
  // 当前生效的日期档位，由 fitClocks 实测后写入：'full' 完整版 / 'short' 短版
  const clockMode = { desktop: 'full', mobile: 'full' }
  function clockDateText(d, mode) {
    const md = `${d.getMonth() + 1}月${d.getDate()}日 周${wdNames[d.getDay()]}`
    return mode === 'short' ? md : `今天是 ${d.getFullYear()}年${md}`
  }
  function tick() {
    const d = new Date()
    const t = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    timeEls.forEach((el) => {
      if (el) el.textContent = t
    })
    if (dateDesktopEl) dateDesktopEl.textContent = clockDateText(d, clockMode.desktop)
    if (dateMobileEl) dateMobileEl.textContent = clockDateText(d, clockMode.mobile)
    const pct = ((d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400) * 100
    // 配合 CSS 的 scaleX：只改 transform 不触发布局（原来写 width 每秒都要重算 layout）
    fillEls.forEach((el) => {
      if (el) el.style.transform = `scaleX(${pct / 100})`
    })
    // 泡泡层的可见区边界：与进度填充分享同一个百分比。CSS 用 clip-path 消费这个变量，
    // 于是泡泡的活动范围严格等于橙色渐变那块的宽度，并随时间一起变宽直到铺满全天
    const dayProgress = `${pct.toFixed(2)}%`
    clockEls.forEach((el) => {
      if (el) el.style.setProperty('--day-progress', dayProgress)
    })
  }

  // 时钟日期自适应：从「最完整」开始逐档试，取第一个放得下的组合，绝不靠省略号收场。
  // 判据是「这一行有没有横向溢出」——时钟与按钮都不收缩、搜索框有 min-width，
  // 所以放不下时一定表现为整行溢出，不会靠压缩子项悄悄消化掉。
  // 不用视口像素阈值：字体、系统语言、浏览器缩放有差异时同样准。
  function fitClocks() {
    const d = new Date()
    const applyDate = (which, mode) => {
      clockMode[which] = mode
      const el = which === 'desktop' ? dateDesktopEl : dateMobileEl
      if (el) el.textContent = clockDateText(d, mode)
    }
    // 判据：这一行「首个子元素左边缘 → 末个子元素右边缘」的跨度超过行宽即为溢出。
    // 不用 scrollWidth —— 行的 justify-content 是 flex-end，放不下时内容朝左溢出，
    // 而 scrollWidth 只统计朝右的溢出，这个方向下恒等于 clientWidth，「放不下」永远测不出来，
    // 日期也就永远不降级。改量首尾子元素的实际跨度则与对齐方向无关。
    // 只统计有宽度的子元素：两个时钟各有一个是 display:none，offsetWidth 为 0 需排除
    const rowOverflows = (row) => {
      const kids = [...row.children].filter((el) => el.offsetWidth)
      if (kids.length < 2) return false
      const span = kids[kids.length - 1].getBoundingClientRect().right - kids[0].getBoundingClientRect().left
      return span > row.clientWidth + 1
    }

    // 桌面时钟：与按钮同处 .header-right（该容器靠 margin-left:auto 贴向行尾），
    // 这一行没有换行位，放不下只能降级日期，只有 完整 / 短版 两档
    if (dateDesktopEl && clockElDesktop && clockElDesktop.offsetWidth) {
      for (const m of ['full', 'short']) {
        applyDate('desktop', m)
        if (!rowOverflows(clockElDesktop.parentElement)) break
      }
    }

    // 移动端时钟：顶栏固定两行（第一行 logo + 搜索框，第二行 时钟 + 4 个按钮），
    // 时钟不允许换行把按钮挤到第三行去，所以只在「完整版 / 短版」之间降级
    if (dateMobileEl && clockElMobile && clockElMobile.offsetWidth) {
      const row = clockElMobile.parentElement
      for (const m of ['full', 'short']) {
        applyDate('mobile', m)
        if (!rowOverflows(row)) break
      }
    }
  }

  tick()
  setInterval(tick, 1000)
  fitClocks()
  // resize 会重建整页布局，加一点防抖避免拖动窗口时反复测量
  let clockFitTimer = 0
  window.addEventListener('resize', () => {
    clearTimeout(clockFitTimer)
    clockFitTimer = setTimeout(fitClocks, 120)
  })
  // 字体就绪后字宽会变（自定义/系统字体差异），需要再量一次
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitClocks)

  // 测量顶栏实际高度，写入 --topbar-h 供移动端分类栏 sticky 吸顶使用。
  // 手机窄屏下 header 会换行成两行，高度不固定，不能用硬编码。
  // 用 getBoundingClientRect 而非 offsetHeight：后者取整会让细边框在
  // 高 DPI 下丢掉小数部分，吸顶分类栏与顶栏底边出现 1px 级错位
  const topbarEl = document.querySelector('.topbar')
  function syncTopbarH() {
    if (topbarEl)
      document.documentElement.style.setProperty('--topbar-h', topbarEl.getBoundingClientRect().height + 'px')
  }
  syncTopbarH()
  if (window.ResizeObserver && topbarEl) {
    new ResizeObserver(syncTopbarH).observe(topbarEl)
  }
  window.addEventListener('resize', () => {
    syncTopbarH()
    placeCatPanel()
  })
  window.addEventListener('load', () => {
    syncTopbarH()
    placeCatPanel()
  })

  render()

  // P3: 键盘快捷键
  initKeyboardShortcuts()

  // P2: 注册 Service Worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  }
}

// View Transitions：跨视图过渡（分类/搜索切换）。不支持或偏好减少动画时直通渲染。
// 首次渲染跳过：首屏有 splash 遮罩，再叠过渡是双重动画。
//
// sync：需要「渲染完立刻测量新 DOM」的场景（定位跳转、分类定位）必须传 true。
// startViewTransition 的回调要等浏览器捕获完旧快照才执行，render() 返回时 DOM 仍是旧的，
// 此时算出的卡片/标题坐标全部过期——首跳必然偏，只能靠后续轮询校正追回来，
// 表现就是「先跳到错误位置再慢慢修正」。而跳转本身就是瞬时定位，不需要这段过渡。
let renderVTReady = false
function render(sync) {
  const doRender = () => {
    renderImpl()
  }
  const okVT =
    !sync && document.startViewTransition && renderVTReady && !matchMedia('(prefers-reduced-motion: reduce)').matches
  renderVTReady = true
  if (okVT) {
    // VT 期间抑制卡片自身的入场动画：整块快照已在淡入，
    // 卡片再各自 translateY(8px) 淡入就是双重动画，叠加后会互相干扰、看着「抖」
    const root = document.documentElement
    root.classList.add('vt-run')
    document.startViewTransition(doRender).finished.finally(() => root.classList.remove('vt-run'))
  } else {
    doRender()
  }
}

// ============ 卡片视口懒加载（IntersectionObserver） ============
let cardLazyObserver = null
function setupCardLazyObserver() {
  if (cardLazyObserver) {
    cardLazyObserver.disconnect()
    cardLazyObserver = null
  }
  if (!('IntersectionObserver' in window)) return null

  cardLazyObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const el = entry.target
          cardLazyObserver.unobserve(el)
          const epId = el.dataset.lazyEp
          const force = el.dataset.forceUpdate === '1'
          if (epId) {
            delete el.dataset.lazyEp
            delete el.dataset.forceUpdate
            const ep = EPS.find((e) => e.id === epId)
            if (ep) load(ep, force).finally(() => splash.step())
          }
        }
      })
    },
    {
      rootMargin: '200px 0px',
      threshold: 0.01,
    },
  )
  return cardLazyObserver
}

function renderImpl() {
  const main = $('#main')
  main.innerHTML = ''
  // 首屏之外的重建不再重播卡片入场动画：点侧栏切分类/回首页/定位都是整页重建，
  // 若每张卡都从 opacity:0 + translateY(8px) 重新淡入，整页会明显闪一下
  main.classList.toggle('cards-settled', firstRenderDone)
  const rail = $('#rail')

  // 聚合首页：跨平台混排榜单 + 右侧信息栏。与分类卡片页共用 #main，靠 curView 分流
  if (curView === 'home') {
    if (rail) rail.hidden = false
    main.appendChild(buildHome())
    // 右栏先立骨架（含天气卡占位），再取天气：天气卡现在住在右栏里，
    // 若等 applyHome 才建右栏，首屏这段时间右栏是一片空白、天气也没地方落。
    // 建完由 restoreHeroWeather 按当前状态补画（首次为 idle，交给 loadHeroWeather）
    renderRail()
    // Hero 每次重建都要回填天气：缓存命中时同步绘制，否则发起一次请求
    // （不调 heroRefreshTime——首页没有卡片，时间戳随聚合数据一并由 applyHome 写入）
    loadHeroWeather()
    // 首屏：开屏遮罩等聚合结果就绪后渐隐（splash 自身有 3.5s 兜底）
    if (!firstRenderDone) {
      firstRenderDone = true
      splash.begin(1)
      // 本地已有缓存时 loadHome 会同步把内容画出来（过期缓存走 SWR 后台刷新），
      // 遮罩不必等网络回来再退场；无缓存仍等首份聚合结果（splash 自身有 3.5s 兜底）
      if (readHomeCache()) {
        loadHome()
        splash.step()
      } else {
        loadHome().finally(() => splash.step())
      }
    } else {
      loadHome()
    }
    if (syncSubs) syncSubs()
    if (syncSpy) syncSpy()
    return
  }

  // 右栏在桌面端「所有页面常显」，不再随视图清空。
  // 理由有两层：
  //   ① 它装的是与当前视图无关的全局信息（今日天气 / 热搜平台 / 热门话题），
  //      本来就没有「只在首页才有意义」的内容；
  //   ② 留着它，Hero 卡在首页与分类页的宽度就是同一个值——1210px 视口下都是 640。
  //      之前一进分类页右栏就没了，主栏从 640 跳到 942，Hero 跟着横向拉伸，
  //      与「高度固定」放在一起看就更刺眼（一张卡只有高度稳定、宽度在跳）。
  // ≤1180px 由 CSS 的 .app-shell .rail{display:none} 负责隐藏，这里不用再管。
  // 数据可能还没到（直接深链到 #news 时 homeData 是空的）：先出骨架，
  // ensureRailData() 会补一次聚合请求再重画。
  if (rail) {
    rail.hidden = false
    // renderRail 内部会调 restoreHeroWeather()，天气卡若此刻住在右栏里会被
    // 连带摘出文档，正好由它重新安置（≤900px 时搬进抽屉），
    // 否则窄屏在分类页切来切去会把天气卡丢在文档外
    renderRail()
    ensureRailData()
  } else {
    restoreHeroWeather()
  }

  // 页首 Hero 卡：搜索框移除后所有视图都显示它
  main.appendChild(buildHero())
  heroRefreshTime()
  // Hero 重建后回填天气：有内存/本地缓存则立即绘制，否则发起一次请求
  loadHeroWeather()

  if (curCat === 'fav') {
    // 我的收藏：按 EPS 定义顺序（即分类顺序）渲染已收藏卡片，分组成员折叠为单张组卡；
    // 没有收藏时展示引导空态（样式见 style.css 的 .fav-empty）
    const eps = favEps()
    const sec = document.createElement('div')
    sec.className = 'cat-section'
    sec.dataset.cat = 'fav'
    sec.innerHTML = `<div class="cat-title">${TITLE_BUBBLES}⭐ 我的收藏<span class="count">${countCards(eps)}</span></div>`
    if (eps.length) {
      const grid = document.createElement('div')
      grid.className = 'grid'
      appendCards(grid, eps)
      sec.appendChild(grid)
    } else {
      sec.insertAdjacentHTML(
        'beforeend',
        `<div class="fav-empty">
          <span class="fe-icon">${ICON_STAR(false, 34)}</span>
          <span class="fe-title">还没有收藏的卡片</span>
          <span class="fe-sub">在分类页点击卡片右上角的 ☆，常看的榜单和工具会集中出现在这里</span>
        </div>`,
      )
    }
    main.appendChild(sec)
  } else if (curCat === 'all') {
    // 全部：按分类分组，每类一个带装饰泡泡的标题条
    CATS.filter((c) => c.id !== 'all').forEach((c) => {
      const eps = EPS.filter((ep) => ep.cat === c.id)
      if (eps.length === 0) return
      const sec = document.createElement('div')
      sec.className = 'cat-section'
      sec.dataset.cat = c.id // 供分类导航点击后定位到该分类标题
      sec.innerHTML = `<div class="cat-title">${TITLE_BUBBLES}${c.name}<span class="count">${countCards(eps)}</span></div>`
      const grid = document.createElement('div')
      grid.className = 'grid'
      appendCards(grid, eps)
      sec.appendChild(grid)
      main.appendChild(sec)
    })
  } else {
    // 只渲染选中的分类
    const selCat = CATS.find((c) => c.id === curCat)
    if (selCat) {
      const eps = EPS.filter((ep) => ep.cat === curCat)
      if (eps.length > 0) {
        const sec = document.createElement('div')
        sec.className = 'cat-section'
        sec.dataset.cat = curCat // 供分类导航点击后定位到该分类标题
        sec.innerHTML = `<div class="cat-title">${TITLE_BUBBLES}${selCat.name}<span class="count">${countCards(eps)}</span></div>`
        // 数据源便签行：Hero 与卡片之间的一条横向标签，点它筛选本分类的卡片。
        // 「全部」分类不显示——那个视图本身就是按分类分组的汇总，再列一遍数据源没有意义
        sec.appendChild(buildCatFilterBar(curCat))
        const grid = document.createElement('div')
        grid.className = 'grid'
        appendCards(grid, eps)
        sec.appendChild(grid)
        main.appendChild(sec)
      }
    }
  }

  if (main.children.length === 0) {
    main.innerHTML = EMPTY_HTML
    return
  }

  // Auto load — 视口感知懒加载：首屏可见卡片直接加载并通知开屏遮罩，视口外卡片交由 IntersectionObserver 按需拉取
  // 分组成员不出现在独立自动加载队列：分组卡片只加载当前激活的标签页，
  // 其余标签页由 activate() 在首次点开时懒加载
  const autoEps = EPS.filter((ep) => {
    if (!ep.auto || GROUP_OF[ep.id]) return false
    if (curCat === 'fav') return isFav(ep.id)
    return curCat === 'all' || curCat === ep.cat
  })
  document.querySelectorAll('.group-card').forEach((card) => {
    const ep = EPS.find((e) => e.id === card.dataset.activeEp)
    if (ep && ep.auto) autoEps.push(ep)
  })

  const observer = setupCardLazyObserver()
  if (!observer) {
    if (!firstRenderDone) {
      firstRenderDone = true
      splash.begin(autoEps.length || 1)
    }
    autoEps.forEach((ep, i) => {
      setTimeout(() => load(ep).finally(() => splash.step()), i * 60)
    })
  } else {
    if (!firstRenderDone) {
      firstRenderDone = true
      splash.begin(1)
    }
    autoEps.forEach((ep) => {
      const cardId = 'card-' + (GROUP_OF[ep.id] ? GROUP_OF[ep.id].id : ep.id)
      const cardEl = document.getElementById(cardId)
      if (!cardEl) return
      cardEl.dataset.lazyEp = ep.id
      observer.observe(cardEl)
    })
  }

  // 菜单同步：目录徽章/高亮对齐刚重建的 DOM，并按新卡片集合重建 scroll-spy 监听
  if (syncSubs) syncSubs()
  if (syncSpy) syncSpy()
  // 收藏态同步：render 重建卡片后星标按钮/计数需要按最新 favIds 对齐
  syncFavUI()
}

// ---- 卡片全屏按钮的两个图标（内联 SVG）----
// 原来用的是字符 ⛶（U+26F6「四角框」）：字形随平台/字体变，13~14px 下笔画细、
// 四个角还容易和按钮描边糊在一起，辨识度很低（用户直接反馈"不够明显"）。
// 改成矢量绘制，两态各一个：
//   · 进入全屏 —— 四支箭头同时指向四个角（arrows-out）。这是"展开/全屏"最通行的
//     语义，方向和"铺满屏幕"直接对应，比四个角框强得多；
//     用 stroke 描边 + currentColor，跟着按钮的 --text-dim / hover 变橙自动走色。
//   · 退出全屏 —— 粗 ✕（两笔）。小尺寸下最清楚，且与"展开"在形状上完全不撞。
// 两枚都设 stroke-width 2.6：14px 渲染时线宽约 1.5px，比常规 2 更实，不显灰。
const ICON_FS_ENTER =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M9 3.5H3.5V9"/><path d="M3.5 3.5 10 10"/>' +
  '<path d="M15 3.5h5.5V9"/><path d="M20.5 3.5 14 10"/>' +
  '<path d="M20.5 15v5.5H15"/><path d="M20.5 20.5 14 14"/>' +
  '<path d="M3.5 15v5.5H9"/><path d="M3.5 20.5 10 14"/></svg>'
const ICON_FS_EXIT =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" ' +
  'stroke-linecap="round" aria-hidden="true">' +
  '<path d="M6.5 6.5 17.5 17.5"/><path d="M17.5 6.5 6.5 17.5"/></svg>'

function makeCard(ep) {
  // 暴露 ep 到 window 供重试按钮使用
  window['_ep_' + ep.id] = ep

  const card = document.createElement('div')
  card.className = 'card'
  card.id = 'card-' + ep.id
  // 方案一：锚点卡片跨两列（60s 早报 / Hacker News），移动端由媒体查询回退单列
  if (ep.span === 2) card.classList.add('span-2')

  const head = document.createElement('div')
  head.className = 'card-head'
  // noapi 纯前端卡（2048/木鱼/翻译类输入卡）没有「数据加载」概念，不显示相对时间
  const showRel = !ep.noapi
  head.innerHTML = `<div class="card-title"><span class="icon">${iconHtml(ep)}</span>${ep.name}${showRel ? `<span class="rel-time" data-ep-loaded="${ep.id}" hidden></span>` : ''}</div>
    <div class="card-actions">
      ${favBtnHTML(ep.id)}
      ${
        ep.fs /* fs:1 卡片恒显示全屏按钮，无 Fullscreen API 时由 cardFsToggle 回退伪全屏；
                   全屏按屏幕真实方向自然渲染，✕ 退出还原。
                   两态各一个按钮同占位，由 CSS :fullscreen 驱动显隐（见 style.css） */
          ? `<button class="btn-fs" type="button" title="全屏" aria-label="全屏">${ICON_FS_ENTER}</button><button class="btn-fs-exit" type="button" title="退出全屏" aria-label="退出全屏">${ICON_FS_EXIT}</button>`
          : ''
      }
      <button class="btn-refresh" title="刷新" aria-label="刷新数据"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg></button>
    </div>`
  // head 的挂载点在函数末尾：fs:1 卡片会连同 body 一起包进 .fs-unit 布局单元

  const body = document.createElement('div')
  body.className = 'card-body'
  body.id = 'body-' + ep.id

  if (ep.inputs) {
    if (ep.id === 'fanyi' || ep.id === 'gtranslate') {
      // 翻译模块:专用布局（有道用接口拉语言表，Google 用内置语言表，互不混用）
      const isGt = ep.id === 'gtranslate'
      const fromDefault = ep.inputs.find((i) => i.n === 'from')?.d || 'en'
      const toDefault = ep.inputs.find((i) => i.n === 'to')?.d || (isGt ? 'zh-CN' : 'zh-CHS')
      const textInput = document.createElement('textarea')
      textInput.className = 'fanyi-textarea'
      textInput.name = 'text'
      textInput.placeholder = '输入要翻译的文本…'
      textInput.value = ep.inputs.find((i) => i.n === 'text')?.d || ''
      body.appendChild(textInput)

      // 输入框随内容自动长高（CSS 封顶 220px，超出后内部滚动）。
      // 此前固定 80px 高：长文粘贴进去只剩一个小窗来回滚，是长文输入体验最差的一环。
      // border-box 下高度含上下 border（2px），scrollHeight 只含 padding，故 +2 补齐防 1px 幽灵滚动
      const autoGrow = () => {
        textInput.style.height = 'auto'
        textInput.style.height = Math.min(textInput.scrollHeight + 2, 220) + 'px'
      }
      textInput.addEventListener('input', autoGrow)
      autoGrow()

      // 字符计数：免费端点对超长文本不保证成功，超阈值给软提示而非静默失败
      const count = document.createElement('div')
      count.className = 'fanyi-count'
      const updateCount = () => {
        const n = textInput.value.length
        count.textContent = n ? `${n} 字符${n > 2000 ? ' · 过长，建议分段翻译' : ''}` : ''
        count.classList.toggle('warn', n > 2000)
      }
      textInput.addEventListener('input', updateCount)
      updateCount()
      body.appendChild(count)

      // 语言选择行
      const langRow = document.createElement('div')
      langRow.className = 'fanyi-lang-row'
      const fromSel = document.createElement('select')
      fromSel.name = 'from'
      const arrow = document.createElement('span')
      arrow.className = 'arrow'
      arrow.textContent = '⇄'
      arrow.title = '交换语言'
      const toSel = document.createElement('select')
      toSel.name = 'to'
      if (isGt) {
        // Google 翻译：内置常用语言表（代码与 Google 端点一致）
        const opts = G_LANGS.map(([code, label]) => `<option value="${code}">${label}</option>`).join('')
        fromSel.innerHTML = opts
        toSel.innerHTML = opts
        fromSel.value = fromDefault
        toSel.value = toDefault
      } else {
        fromSel.dataset.role = 'fanyi-lang'
        toSel.dataset.role = 'fanyi-lang'
        // 如果语言列表已缓存，直接填充；否则显示加载中
        if (fanyiLangs && fanyiLangs.length) {
          const opts = fanyiLangs.map((l) => `<option value="${esc(l.code)}">${esc(l.label)}</option>`).join('')
          fromSel.innerHTML = opts
          toSel.innerHTML = opts
          fromSel.value = fromDefault
          toSel.value = toDefault
        } else {
          fromSel.innerHTML = `<option value="${fromDefault}">加载中…</option>`
          toSel.innerHTML = `<option value="${toDefault}">加载中…</option>`
        }
      }
      // 点击箭头交换语言
      arrow.onclick = () => {
        const tmp = fromSel.value
        fromSel.value = toSel.value
        toSel.value = tmp
      }
      langRow.appendChild(fromSel)
      langRow.appendChild(arrow)
      langRow.appendChild(toSel)
      body.appendChild(langRow)

      // 翻译按钮（独立一行，全宽，触屏友好）
      const go = document.createElement('button')
      go.className = 'fanyi-submit'
      go.textContent = '翻译'
      go.onclick = () => load(ep)
      body.appendChild(go)

      // 异步加载有道语言列表（如果尚未加载；Google 卡用内置表无需拉取）
      if (!isGt && !(fanyiLangs && fanyiLangs.length)) loadFanyiLangs()
    } else {
      const row = document.createElement('div')
      row.className = 'input-row'
      ep.inputs.forEach((inp) => {
        // sel 字段存在则生成下拉框，否则生成文本输入框
        const el = document.createElement(inp.sel ? 'select' : 'input')
        if (inp.sel) {
          inp.sel.forEach((op) => {
            const o = document.createElement('option')
            // 支持 ['值', '显示名'] 对：显示中文、提交英文值（如性别 男性→male）
            const pair = Array.isArray(op)
            o.value = pair ? op[0] : op
            // 空值 = 不过滤，流媒体榜语境下即「热榜」（全平台热度）
            o.textContent = pair ? op[1] : op === '' ? '热榜' : op
            el.appendChild(o)
          })
        } else {
          el.type = 'text'
          el.placeholder = inp.p
        }
        el.name = inp.n
        el.value = inp.d || ''
        // 下拉切换即时生效，无需点查询；顺带刷新侧边栏条目上的「当前选中项」徽章
        if (inp.sel)
          el.onchange = () => {
            load(ep)
            updateTocBadges()
          }
        row.appendChild(el)
      })
      const go = document.createElement('button')
      go.className = 'go'
      go.textContent = '查询'
      go.onclick = () => load(ep)
      row.appendChild(go)
      body.appendChild(row)
    }
  }

  if (ep.hint) {
    const tip = document.createElement('div')
    tip.className = 'news-tip'
    // 用 innerHTML 而非 textContent：emoji 由 emoji.js 统一替换成本地 SVG 图标，
    // 而 textContent 不解析 HTML（详见 emoji.js 顶部说明）
    tip.innerHTML = '💡 ' + esc(ep.hint)
    body.appendChild(tip)
  }

  const content = document.createElement('div')
  content.id = 'content-' + ep.id
  // P1: 使用骨架屏替代简单文字
  // 翻译卡：placeholder 用"点击翻译获取结果"；Google 卡额外加粗网络提示
  const placeholder =
    ep.id === 'gtranslate'
      ? '<div class="placeholder"><b>需正常访问 Google 网络</b>，点击翻译获取结果</div>'
      : ep.id === 'fanyi'
        ? '<div class="placeholder">点击翻译获取结果</div>'
        : '<div class="placeholder">点击查询获取数据</div>'
  content.innerHTML = ep.auto ? SKELETON_HTML : placeholder
  body.appendChild(content)

  // fs:1 卡片（2048/木鱼）：头部（✕/↻）与内容区同包进 .fs-unit 布局单元——
  // 全屏时该单元是 flex 布局宿主（头部按钮 + 游戏区纵向排布）；
  // 非全屏时是普通静态容器，无任何视觉影响
  if (ep.fs) {
    const unit = document.createElement('div')
    unit.className = 'fs-unit'
    unit.appendChild(head)
    unit.appendChild(body)
    card.appendChild(unit)
  } else {
    card.appendChild(head)
    card.appendChild(body)
  }
  card.querySelector('.btn-refresh').onclick = () => load(ep, true)

  return card
}

// ============ 分组卡片（标签页整合） ============
// 多个数据源共用一张卡片，卡片头部的 ↻ 作用于当前激活标签页。
// 各标签页保留独立的 content-<id> 容器（隐藏≠销毁），因此 load()/30min 缓存/
// 重试按钮等既有机制按 ep.id 工作无需任何改造。
// 非激活标签页首次点开时才加载数据（懒加载），已加载过的直接复用 DOM。
function makeGroupCard(group, eps) {
  const card = document.createElement('div')
  card.className = 'card group-card'
  card.id = 'card-' + group.id

  const head = document.createElement('div')
  head.className = 'card-head'
  head.innerHTML = `<div class="card-title"><span class="icon">${groupIconHtml(group)}</span>${group.name}</div>
    <div class="card-actions">
      ${favBtnHTML(group.id)}
      <button class="btn-refresh" title="刷新" aria-label="刷新数据"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg></button>
    </div>`
  card.appendChild(head)

  const activeEp = () => EPS.find((e) => e.id === card.dataset.activeEp)
  head.querySelector('.btn-refresh').onclick = () => {
    const ep = activeEp()
    if (ep) load(ep, true)
  }

  // 数据源选择用下拉，而不是原先的胶囊标签行：
  // 一个分组内可能只有两项（Epic/Steam），也可能有六十多项（网易云榜单），
  // 胶囊行放不下会换行或横向滚动，下拉一屏就能选完，也更省纵向空间
  const selectRow = document.createElement('div')
  selectRow.className = 'card-select-row'
  const select = document.createElement('select')
  select.className = 'card-select'
  select.setAttribute('aria-label', group.name + ' 数据源')
  selectRow.appendChild(select)
  card.appendChild(selectRow)

  const addOption = (value, label) => {
    const opt = document.createElement('option')
    opt.value = value
    opt.textContent = label
    select.appendChild(opt)
    return opt
  }

  // 动态分组（group.dyn）：卡片里只有一个数据源槽位，
  // 选项在挂载后异步从后端榜单清单拿（有多少个榜单就有多少个选项）
  const seedEp = group.dyn ? eps[0] : null
  if (seedEp) {
    addOption(seedEp.id, (group.tabs.find((t) => t.ep === seedEp.id) || {}).label || seedEp.name)
  } else {
    eps.forEach((ep) => addOption(ep.id, (group.tabs.find((t) => t.ep === ep.id) || {}).label || ep.name))
  }

  const panes = []
  eps.forEach((ep, i) => {
    // 复用 makeCard 的 body 构建（输入控件 / hint / content 容器），外壳弃用
    const sub = makeCard(ep)
    const body = sub.querySelector('.card-body')
    const pane = document.createElement('div')
    pane.className = 'card-pane'
    pane.dataset.ep = ep.id
    while (body.firstChild) pane.appendChild(body.firstChild)
    if (i > 0) pane.hidden = true
    panes.push({ ep, pane })
  })
  panes.forEach((p) => card.appendChild(p.pane))

  const loaded = new Set()
  function activate(epId, opts = {}) {
    const idx = panes.findIndex((p) => p.ep.id === epId)
    if (idx < 0) return
    card.dataset.activeEp = panes[idx].ep.id
    select.value = panes[idx].ep.id
    panes.forEach((p, j) => {
      p.pane.hidden = j !== idx
    })
    // 懒加载：首次激活该数据源且为自动加载类型时才请求
    if (opts.load !== false && panes[idx].ep.auto && !loaded.has(panes[idx].ep.id)) {
      loaded.add(panes[idx].ep.id)
      load(panes[idx].ep)
    }
  }
  // 初始激活第一个数据源；数据加载由 render() 的自动加载队列统一调度
  activate(eps[0].id, { load: false })

  select.onchange = () => {
    // 动态分组：换榜单 = 改详情路径后重新加载同一块内容区（缓存键含完整 URL，各榜单互不串数据）
    if (seedEp) {
      seedEp.path = group.dyn.detail + select.value
      load(seedEp, true)
      return
    }
    activate(select.value)
    // 手动切换时同步子菜单高亮（定位跳转路径由 locateCard 自己维护）
    activeModuleId = select.value
    if (syncSubs) syncSubs()
    // 双向同步：让对应模块 chip / 侧边栏子项滚入可视区
    if (centerSubChip) centerSubChip(select.value)
  }

  // 动态分组：拉一次榜单清单把下拉填满；失败就保留种子项，不影响主流程
  if (seedEp) {
    fetch(API + group.dyn.list)
      .then((r) => r.json())
      .then((res) => {
        const list = Array.isArray(res) ? res : Array.isArray(res && res.data) ? res.data : []
        if (!list.length) return
        const current = seedEp.path.split('/').pop()
        select.innerHTML = ''
        list.forEach((item) => {
          const opt = addOption(String(item.id), item.name || String(item.id))
          if (String(item.id) === current) opt.selected = true
        })
      })
      .catch(() => {})
  }

  // 供 locateCard 定位到本卡片
  card._activateTab = (epId) => activate(epId)

  return card
}

// 网格填充：分组成员不单独出卡，命中组内任一成员时整组出卡（仅渲染命中的标签页）
function appendCards(grid, eps) {
  const emitted = new Set()
  eps.forEach((ep, i) => {
    const group = GROUP_OF[ep.id]
    if (group) {
      if (emitted.has(group.id)) return
      emitted.add(group.id)
      const members = group.tabs.map((t) => eps.find((e) => e.id === t.ep)).filter(Boolean)
      if (!members.length) return
      grid.appendChild(makeGroupCard(group, members))
      return
    }
    const card = makeCard(ep)
    card.style.animationDelay = i * 0.03 + 's'
    grid.appendChild(card)
  })
}

// P0 + P1: load() with cache, skeleton, retry
async function load(ep, forceUpdate = false) {
  const c = document.getElementById('content-' + ep.id)
  if (!c) return
  // 纯前端卡片（noapi:1）：不发请求、不走缓存，直接渲染（↻ 刷新即重置状态）
  if (ep.noapi) {
    renderData(ep, null, c)
    return
  }
  c.innerHTML = SKELETON_HTML

  let url = API + ep.path
  const params = new URLSearchParams()
  if (ep.inputs) {
    // 分组卡片内数据源 id 与卡片 id 不一致（卡片 id 是分组 id），
    // 故输入控件容器回退到 content 的最近 .card 祖先
    const card = document.getElementById('card-' + ep.id) || c.closest('.card')
    if (!card) return
    ep.inputs.forEach((inp) => {
      const sel = card.querySelector(`select[name="${inp.n}"]`)
      if (sel && sel.value) {
        params.set(inp.n, sel.value)
        return
      }
      const el = card.querySelector(`*[name="${inp.n}"]`)
      if (el && el.value) params.set(inp.n, el.value)
    })
  }
  if (ep.type === 'qr') params.set('format', 'json')
  const qs = params.toString()
  // path 自带查询参数的卡片（如流媒体榜的 ?type=tv）要用 & 续接，不能再来一个 ?
  if (qs) url += (url.includes('?') ? '&' : '?') + qs

  // 缓存键不含 force-update：它只是回源手段，计入 key 会让刷新结果写到另一个键，
  // 之后普通加载仍命中旧缓存，等于白刷
  const ck = cacheKey(ep, url)

  // 手动刷新时额外告知后端绕过其服务端缓存，否则 TTL 内点 ↻ 会拿回同一份数据
  const requestUrl = forceUpdate ? `${url}${url.includes('?') ? '&' : '?'}force-update=1` : url

  // 密码生成/检测不读缓存：同参数再次查询必须重新生成/重算，
  // 否则 30 分钟 TTL 内点「查询」会拿回旧密码与旧耗时
  const noCacheTool = ep.type === 'pwd' || ep.type === 'pwdchk'

  // 非强制刷新时检查缓存：命中直接渲染，不再后台重复请求
  if (!forceUpdate && !noCacheTool) {
    const cached = cacheGetWithTs(ck)
    if (cached !== null) {
      if (ep.type === 'qr') {
        c.innerHTML = qrWrapHTML(cached.data)
      } else {
        renderData(ep, cached.data, c)
      }
      // 缓存命中的时间戳 = 这份数据当初落缓存的时刻（不是当前），相对时间如实反映
      markEpLoaded(ep.id, cached.ts)
      return
    }
  }

  // Google 翻译：优先浏览器直连 Google 免费端点（用户 IP 不被风控），失败走自建后端
  if (ep.id === 'gtranslate') return gtranslateLoad(ep, params, requestUrl, ck, c, forceUpdate)

  await fetchWithRetry(ep, requestUrl, ck, c, 2)
}

// Google 翻译加载器：浏览器直连 clients5.google.com（允许任意 Origin 的 CORS）；
// 直连失败（如大陆网络）再回退自建 /v3/google-translate（CF 出口被 Google 间歇拦截，尽力而为）
async function gtranslateLoad(ep, params, url, ck, c, _forceUpdate) {
  const text = params.get('text')
  const from = params.get('from') || 'auto'
  const to = params.get('to') || 'zh-CN'
  if (text) {
    try {
      const res = await fetch(
        `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&q=${encodeURIComponent(text)}`,
        { signal: AbortSignal.timeout(8000) },
      )
      if (res.ok) {
        const raw = await res.json()
        if (Array.isArray(raw)) {
          let detected = from
          const trans = raw
            .map((el) => {
              if (Array.isArray(el)) {
                if (typeof el[1] === 'string') detected = el[1]
                return String(el[0] ?? '')
              }
              return String(el ?? '')
            })
            .join('')
          const data = {
            source: { text, type: detected, type_desc: gtLangLabel(detected) },
            target: { text: trans, type: to, type_desc: gtLangLabel(to) },
          }
          cacheSet(ck, data)
          renderData(ep, data, c)
          markEpLoaded(ep.id, Date.now())
          return
        }
      }
    } catch {
      /* 直连失败，走后端兜底 */
    }
  }
  await fetchWithRetry(ep, url, ck, c, 2)
}

// 二维码卡：白色衬底相框（保证深色主题下扫码对比度）+ 下载按钮
function qrWrapHTML(blobUrl) {
  // data URI 经 esc() 转义引号以防属性注入；不可用 safeUrl()——它会拒绝 data: 协议
  return `<div class="qr-wrap">
    <div class="qr-frame"><img src="${esc(blobUrl)}" alt="QR"></div>
    <div class="qr-tip">📱 扫码识别内容</div>
    <a class="qr-download" href="${esc(blobUrl)}" download="qrcode.png">⬇ 下载 PNG</a>
  </div>`
}

// ============ /v3 响应适配 ============
// /v3 成功时直接返回业务数据（不再包 { code, message, data }），失败时返回
// { error: { code, message, details } } 并带非 2xx 状态码。
// 这里统一把响应规整成旧版 { code, message, data }，并按卡片 id 把 v3 字段映射回
// 渲染器认识的旧字段名；渲染函数本身无需感知 v2/v3 差异。
function parseV3Payload(raw, status) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.error) {
    const e = raw.error
    const detail = Array.isArray(e.details) && e.details[0] && e.details[0].message ? `：${e.details[0].message}` : ''
    const code = e.code === 'TOO_MANY_REQUESTS' ? 429 : status >= 400 ? status : 500
    return { code, message: (e.message || '请求失败') + detail }
  }
  if (status >= 400) return { code: status, message: `HTTP ${status}` }
  return { code: 200, data: raw }
}

// v3 天气（/v3/weather 与 /v3/weather/local 共用同一形状）→ 旧版实时天气 / 预报字段。
// v3 把风向风力收进 wind 对象、图标改为 icons 键表（bigIcon/baitian/<code>），
// 且不再提供日出日落（sunrise 留空，rWeather 会自动跳过该行）。
function adaptV3Weather(d) {
  const w = d.weather || {},
    a = d.airQuality || {},
    icons = d.icons || {},
    daily = d.dailyForecast || []
  const today = daily[0]
  const icon = (key) => (icons && icons[key]) || ''
  const dayIcon = (code, size) => icon(`${size || 'bigIcon'}/baitian/${code}`)
  const nightIcon = (code, size) => icon(`${size || 'bigIcon'}/heiye/${code}`)
  return {
    location: d.location,
    weather: {
      condition: w.condition,
      condition_code: w.conditionCode,
      temperature: w.temperature,
      humidity: w.humidity,
      pressure: w.pressure,
      precipitation: w.precipitation,
      wind_direction: w.wind?.direction || '',
      wind_power: w.wind?.power || '',
      weather_icon: dayIcon(w.conditionCode),
      weather_colors: w.colors || [],
      updated: w.updated,
      updated_at: w.updatedAt,
    },
    today: today
      ? {
          date: today.date,
          day_condition: today.day?.condition,
          night_condition: today.night?.condition,
          max_temperature: today.maxTemperature,
          min_temperature: today.minTemperature,
          day_weather_icon: dayIcon(today.day?.conditionCode),
          night_weather_icon: nightIcon(today.night?.conditionCode),
        }
      : null,
    air_quality: {
      aqi: a.aqi,
      level: a.level,
      quality: a.quality,
      pm25: a.pm25,
      pm10: a.pm10,
      co: a.co,
      no2: a.no2,
      o3: a.o3,
      so2: a.so2,
      rank: a.rank,
      total_cities: a.cityCount,
      updated: a.updated,
      updated_at: a.updatedAt,
    },
    sunrise: {},
    life_indices: d.lifeIndices || [],
    alerts: d.alerts || [],
    forecast_7d: daily.map((day) => ({
      date: day.date,
      week: '',
      day_condition: day.day?.condition,
      night_condition: day.night?.condition,
      max_temperature: day.maxTemperature,
      min_temperature: day.minTemperature,
      wind_direction: day.day?.wind?.direction,
      wind_power: day.day?.wind?.power,
      aqi: day.airQuality?.aqi,
      air_quality: day.airQuality?.quality,
      day_weather_icon: dayIcon(day.day?.conditionCode),
      night_weather_icon: nightIcon(day.night?.conditionCode),
    })),
    hourly_forecast: (d.hourlyForecast || []).map((h) => ({
      datetime: `${h.date} ${h.time}`,
      temperature: h.temperature,
      condition: h.condition,
      condition_code: h.conditionCode,
      wind_direction: h.wind?.direction,
      wind_power: h.wind?.power,
      weather_icon: dayIcon(h.conditionCode, 'smallIcon') || icon(h.icon),
    })),
    daily_forecast: daily.map((day) => ({
      date: day.date,
      day_condition: day.day?.condition,
      night_condition: day.night?.condition,
      max_temperature: day.maxTemperature,
      min_temperature: day.minTemperature,
      day_wind_direction: day.day?.wind?.direction,
      day_wind_power: day.day?.wind?.power,
      night_wind_direction: day.night?.wind?.direction,
      night_wind_power: day.night?.wind?.power,
      aqi: day.airQuality?.aqi,
      aqi_level: day.airQuality?.level,
      air_quality: day.airQuality?.quality,
      day_weather_icon: dayIcon(day.day?.conditionCode),
      night_weather_icon: nightIcon(day.night?.conditionCode),
    })),
  }
}

// 本地独有接口（后端仍复用 /v2 模块）在 /v3 下同样按 v3 契约返回 camelCase 字段；
// 而面板渲染器沿用旧版字段名，这里在数据进入渲染器前把 camelCase 还原成 snake_case。
// 注意：摸鱼日历（moyu）模块本身产出即为 camelCase，不参与转换。
const LOCAL_V3_EP_IDS = new Set([
  'aljazeera',
  'bbcnews',
  'cnnnews',
  'ifeng',
  'hupu',
  'nodeseek',
  'v2ex',
  'let',
  'kuan',
  '36kr',
  'sspai',
  'huxiu',
  'juejin',
  'gh-trending',
  'cto51',
  'maoyan-showing',
  'maoyan-coming',
  'maoyan',
  'bdmovie',
  'simkl-tv',
  'simkl-movies',
  'simkl-anime',
  'ncm',
  'applemusic',
  'qqmusic',
  'steam',
  'health',
  'hash',
  'pwd',
  'pwdchk',
  'calendar',
  'lunar',
  'dadjoke',
  'geng',
  'daily-eng',
  'gtranslate',
])

// 带数字的字段名无法从 camelCase 反推旧写法，这里显式列出
const LEGACY_KEY_OVERRIDES = { forecast7d: 'forecast_7d' }

function legacyKeyName(key) {
  if (LEGACY_KEY_OVERRIDES[key]) return LEGACY_KEY_OVERRIDES[key]
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .toLowerCase()
}

// 深度把 camelCase 字段名还原为 snake_case（仅用于本地 /v3 接口 → 旧渲染器适配）
function legacyKeys(v) {
  if (Array.isArray(v)) return v.map(legacyKeys)
  if (v && typeof v === 'object') {
    const out = {}
    for (const k of Object.keys(v)) out[legacyKeyName(k)] = legacyKeys(v[k])
    return out
  }
  return v
}

// 把 v3 业务数据映射为渲染器认识的旧字段（未列出的卡片由本地适配层返回，形状已与旧版一致）
function adaptV3Data(ep, d) {
  if (d == null) return d
  const id = ep.id
  if (LOCAL_V3_EP_IDS.has(id)) d = legacyKeys(d)
  if (id === 'wnow') return adaptV3Weather(d)
  if (id === 'wfc') {
    const w = adaptV3Weather(d)
    return {
      location: w.location,
      hourly_forecast: w.hourly_forecast,
      daily_forecast: w.daily_forecast,
      sunrise_sunset: [],
    }
  }
  switch (id) {
    case '60s':
      return {
        ...d,
        day_of_week: d.dayOfWeek,
        lunar_date: d.lunarDate,
        link: d.url,
        created_at: d.createdAt,
        updated_at: d.updatedAt,
        api_updated: d.apiUpdated,
        api_updated_at: d.apiUpdatedAt,
      }
    case 'history':
      return {
        ...d,
        month: Number(d.month),
        day: Number(d.day),
        items: (d.items || []).map((it) => ({
          title: it.title,
          year: it.year,
          event_type: it.type,
          description: it.description,
          link: it.url,
        })),
      }
    case 'weibo':
    case 'bili':
      return d.map((it) => ({ ...it, link: it.url }))
    case 'zhihu':
      return d.map((it) => ({ ...it, link: it.url, detail: it.description, cover: it.cover }))
    case 'douyin':
    case 'toutiao':
      return d.map((it) => ({ ...it, hot_value: it.hotValue, cover: it.cover, link: it.url }))
    case 'bdhot':
      return d.map((it) => ({ ...it, url: it.url, desc: it.description, cover: it.cover }))
    case 'bdtieba':
      return d.map((it) => ({ ...it, link: it.url, abstract: it.description, avatar: it.cover }))
    case 'quark':
      return d.map((it) => ({
        ...it,
        link: it.url,
        summary: it.description,
        cover: it.cover,
        published: it.published,
        published_at: it.publishedAt,
      }))
    case 'hn':
      return d.map((it) => ({ ...it, link: it.url || it.hnUrl, score: it.score, author: it.author }))
    case 'itnews':
      return d.map((it) => ({
        ...it,
        link: it.url,
        description: it.description,
        created: it.published,
        created_at: it.publishedAt,
      }))
    case 'itrank':
      return d.map((it) => ({ ...it, link: it.url }))
    case 'douban':
    case 'douban-tv-cn':
    case 'douban-tv-global':
    case 'douban-show-cn':
    case 'douban-show-global':
      // 豆瓣海报有 Referer 防盗链（无 Referer 返回 418），v3 只返回 cover，
      // 这里补回 v2 的 cover_proxy 走同源 /img 代理透传
      return d.map((it, i) => ({
        ...it,
        rank: i + 1,
        card_subtitle: it.cardSubtitle,
        cover_proxy:
          it.coverProxy ||
          (it.cover && /^https:\/\/img\d*\.doubanio\.com\//.test(it.cover)
            ? `/img?url=${encodeURIComponent(it.cover)}`
            : it.cover),
      }))
    case 'bdtv':
      return d.map((it, i) => ({ ...it, rank: i + 1, desc: it.description }))
    case 'epic':
      return d.map((it) => ({
        ...it,
        original_price: it.originalPrice,
        original_price_desc: it.originalPriceText,
        is_free_now: it.isFreeNow,
        link: it.url,
        free_start: it.freeStart,
        free_start_at: it.freeStartAt,
        free_end: it.freeEnd,
        free_end_at: it.freeEndAt,
      }))
    case 'lyric': {
      const lyrics = (d.lyrics || []).map((l) => {
        const total = Math.floor(l.ms / 1000)
        const mm = String(Math.floor(total / 60)).padStart(2, '0')
        const ss = String(total % 60).padStart(2, '0')
        return {
          ms: l.ms,
          time: `${mm}:${ss}`,
          label: `[${mm}:${ss}.${String(l.ms % 1000).padStart(3, '0')}]`,
          lyric: l.text,
        }
      })
      return { ...d, lyrics, formatted: lyrics.map((l) => `${l.label} ${l.lyric}`).join('\n') }
    }
    case 'changya':
      return {
        user: { ...d.user, avatar_url: d.user?.avatar },
        song: { ...d.song, name: d.song?.title },
        audio: {
          ...d.audio,
          url: d.audio?.mp3,
          like_count: d.audio?.likeCount,
          publish: d.audio?.published,
          publish_at: d.audio?.publishedAt,
          link: d.audio?.pageUrl,
        },
      }
    case 'baike':
      return {
        title: d.title,
        description: d.description,
        abstract: d.content,
        cover: d.cover,
        link: d.url,
        has_other: false,
      }
    case 'qr':
      return { data_uri: d.base64 ? `data:${d.mimeType || 'image/gif'};base64,${d.base64}` : '' }
    case 'ip':
      return {
        ip: d.ip,
        continent: d.continentCode,
        country: d.countryCode || d.country,
        prov: d.region,
        city: d.city,
        zipcode: d.postalCode,
        timezone: d.timezone,
        isp: d.isp,
        source: d.source,
        areacode: d.countryCode,
        asnumber: d.asn,
        lat: d.latitude,
        lng: d.longitude,
      }
    case 'whois':
      return {
        ...d,
        unicode_domain: d.unicodeDomain,
        punycode_domain: d.punycodeDomain,
        dnssec: d.isDnssec,
        duration_desc: d.durationText,
        created_at: d.createdAt,
        updated_at: d.updatedAt,
        expires_at: d.expiresAt,
      }
    case 'exrate':
      return {
        base_code: d.base,
        updated: d.updated,
        updated_at: d.updatedAt,
        next_updated: d.nextUpdated,
        next_updated_at: d.nextUpdatedAt,
        rates: d.rates || [],
      }
    case 'fuel': {
      const t = d.trend || null
      return {
        region: d.region,
        updated: d.updated,
        updated_at: d.updatedAt,
        trend: t
          ? {
              next_adjustment_date: t.nextAdjustmentText || t.nextAdjustment,
              direction: t.direction,
              change_ton: t.changeTon,
              change_ton_desc: t.changeTonText,
              change_liter_min: t.changeLiterMin,
              change_liter_max: t.changeLiterMax,
              change_liter_desc: t.changeLiterText,
              description: t.description,
            }
          : null,
        items: (d.items || []).map((it) => ({ ...it, price_desc: it.priceText })),
        history: [],
        history_region: d.region,
        link: d.url,
      }
    }
    case 'gold':
      return {
        date: d.date,
        metals: (d.metals || []).map((m) => ({
          ...m,
          sell_price: m.sellPrice,
          today_price: m.todayPrice,
          high_price: m.highPrice,
          low_price: m.lowPrice,
          updated_at: m.updatedAt,
        })),
      }
    case 'duanzi':
      return { index: Number(d.id) || 0, duanzi: d.text }
    case 'kfc':
      return { index: Number(d.id) || 0, kfc: d.text }
    case 'fabing':
      return { index: Number(d.id) || 0, saying: d.text }
    case 'hitokoto':
      return { index: Number(d.id) || 0, hitokoto: d.text }
    case 'answer':
      return { id: d.id, answer: d.answer, answer_en: d.answerEn, index: Number(d.id) || 0 }
    case 'bing':
      return {
        ...d,
        main_text: d.mainText,
        cover_4k: d.cover4k,
        update_date: d.updated,
        update_date_at: d.updatedAt,
      }
    case 'fanyi':
      return {
        source: { ...d.source, type_desc: d.source?.typeText },
        target: { ...d.target, type_desc: d.target?.typeText },
      }
    default:
      return d
  }
}

// P1: 带重试的 fetch（处理速率限制 + 网络错误）
async function fetchWithRetry(ep, url, ck, c, retriesLeft) {
  try {
    const res = await fetch(url)

    // 速率限制或服务器错误：等待后重试
    if (res.status === 429 || res.status >= 500) {
      // 5xx 多为上游数据源不可达/超时（每次响应都要等满后端的上游超时），
      // 只重试一次——三轮叠加会让加载动画转 30 秒以上才出现错误提示
      if (res.status >= 500) {
        if (retriesLeft >= 2) {
          await new Promise((r) => setTimeout(r, 1500))
          return fetchWithRetry(ep, url, ck, c, 1)
        }
        c.innerHTML = unavailableHTML(ep, `HTTP ${res.status}`)
        return
      }
      if (retriesLeft > 0) {
        await new Promise((r) => setTimeout(r, 1500))
        return fetchWithRetry(ep, url, ck, c, retriesLeft - 1)
      }
    }

    // /v3：非 2xx 也可能是带错误体的 400/503 等，先按统一规则解析再分支处理
    const raw = await res.json().catch(() => null)
    const json = parseV3Payload(raw, res.status)

    if (ep.type === 'qr') {
      if (json.code !== 200) {
        if (retriesLeft > 0) {
          await new Promise((r) => setTimeout(r, 1000))
          return fetchWithRetry(ep, url, ck, c, retriesLeft - 1)
        }
        c.innerHTML = unavailableHTML(ep, json.message)
        return
      }
      const dataUri = adaptV3Data(ep, json.data)?.data_uri
      cacheSet(ck, dataUri)
      c.innerHTML = qrWrapHTML(dataUri)
      return
    }
    if (json.code !== 200) {
      // 速率限制（JSON body 内的 429）：等待后重试
      if ((json.code === 429 || json.code === 428) && retriesLeft > 0) {
        await new Promise((r) => setTimeout(r, 1500))
        return fetchWithRetry(ep, url, ck, c, retriesLeft - 1)
      }
      // 400 参数错误重试也不会变：立即展示原因，不再空转两轮
      if (json.code === 400) {
        c.innerHTML = unavailableHTML(ep, json.message)
        return
      }
      // 503 服务端配置缺失（如流媒体榜未配 TMDB_API_KEY）：重试同样无意义，直接渲染指引
      if (json.code === 503) {
        c.innerHTML = configHintHTML(ep, json.message)
        return
      }
      if (retriesLeft > 0) {
        await new Promise((r) => setTimeout(r, 1000))
        return fetchWithRetry(ep, url, ck, c, retriesLeft - 1)
      }
      c.innerHTML = unavailableHTML(ep, json.message)
      return
    }
    // 密码生成/检测不写缓存（同 load 侧的 noCacheTool）：同参数再次查询必须重新生成/重算
    // 时间以服务端数据时间为准：服务端缓存命中的旧数据不会被标成「刚刚」
    const dataTs = readDataTs(res)
    const data = adaptV3Data(ep, json.data)
    if (ep.type !== 'pwd' && ep.type !== 'pwdchk') cacheSet(ck, data, dataTs)
    renderData(ep, data, c)
    markEpLoaded(ep.id, dataTs)
  } catch {
    if (retriesLeft > 0) {
      await new Promise((r) => setTimeout(r, 1000))
      return fetchWithRetry(ep, url, ck, c, retriesLeft - 1)
    }
    c.innerHTML = unavailableHTML(ep, '网络异常')
  }
}

// ============ Renderers ============
function renderData(ep, d, c) {
  const fn =
    {
      news: rNews,
      list: rList,
      douban: rDouban,
      ainews: rAINews,
      hist: rHist,
      kv: rKV,
      obj: rObj,
      text: rText,
      qr: () => {},
      pwd: rPwd,
      fanyi: rFanyi,
      lyric: rLyric,
      hash: rHash,
      weather: rWeather,
      changya: rChangya,
      weatherfc: rWeatherFC,
      fuel: rFuel,
      gold: rGold,
      lunar: rLunar,
      bing: rBing,
      epic: rEpic,
      steam: rSteam,
      ncm: rNCM,
      maoyan: rMaoyan,
      moyu: rMoyu,
      whois: rWhois,
      js: rJS,
      exchange: rExchange,
      og: rOG,
      answer: rAnswer,
      quote: rQuote,
      kuan: rKuan,
      '36kr': r36Kr,
      reddit: rReddit,
      sspai: rSspai,
      huxiu: rHuxiu,
      'maoyan-movie': rMaoyanMovie,
      'baidu-show': rBaiduShow,
      baike: rBaike,
      health: rHealth,
      geng: rGeng,
      'daily-eng': rDailyEng,
      simkl: rSimkl,
      ip: rIP,
      pwdchk: rPwdChk,
      calendar: rCalendar,
      game2048: rGame2048,
      muyu: rMuyu,
      timestamp: rTimestamp,
      rmb: rRMB,
      salary: rSalary,
      mortgage: rMortgage,
      kinship: rKinship,
      unit: rUnit,
      json: rJson,
      uuid: rUUID,
      base64img: rBase64Img,
      textstat: rTextStat,
      ua: rUA,
      dns: rDNS,
      unshort: rUnshort,
      pomodoro: rPomodoro,
      decision: rDecision,
    }[ep.type] || rJSON
  fn(d, c, ep)
  // 登记重渲染闭包（展开/收起切换、断点跨越时用），然后做通用 Top N 折叠后处理
  listRerender[ep.id] = () => renderData(ep, d, c)
  applyRowFold(ep, c)
}

function rNews(d, c) {
  let h = ''
  if (d.date || d.day_of_week) {
    h += '<div class="news-header">'
    if (d.date) h += `<span>📅 ${esc(d.date)}</span>`
    if (d.day_of_week) h += `<span>${esc(d.day_of_week)}</span>`
    if (d.lunar_date) h += `<span>🌙 ${esc(d.lunar_date)}</span>`
    h += '</div>'
  }
  ;(d.news || []).forEach((n, i) => {
    const t = typeof n === 'string' ? n : n.title
    const l = typeof n === 'string' ? '' : n.link
    h += `<div class="news-item"><span class="num">${i + 1}</span>`
    h += l
      ? `<a href="${safeUrl(l)}" target="_blank" rel="noopener">${esc(t)}</a>`
      : `<span class="nt">${esc(t)}</span>`
    h += '</div>'
  })
  if (d.tip) h += `<div class="news-tip">💡 ${esc(d.tip)}</div>`
  c.innerHTML = h
}

function rList(d, c, ep) {
  if (!Array.isArray(d)) return rJSON(d, c)
  if (!d.length) {
    c.innerHTML = '<div class="placeholder">暂无数据</div>'
    return
  }
  const f = ep.f || {}
  // Top N 折叠：默认只渲染前 N 条（桌面 20 / 移动 10），展开状态按卡片记忆
  const expanded = isListExpanded(ep.id)
  const N = listCollapseN()
  const items = expanded ? d : d.slice(0, N)
  let h = ''
  items.forEach((it, i) => {
    const rank = it.rank || i + 1
    const cls = rank <= 3 ? `top${rank}` : ''
    const t = it[f.t] || it.title || ''
    const l = it[f.l] || it.link || it.url || ''
    const hot = f.h ? it[f.h] : ''
    // f.d 支持数组：按顺序取第一个非空字段。主源与兜底源的副标题字段未必同名
    // （例：51CTO 主源有 author、uapis 兜底只有 description），
    // 这样同一张卡片就能同时适配两种数据源，不必为兜底另写一套渲染
    const desc = f.d ? (Array.isArray(f.d) ? f.d : [f.d]).map((k) => it[k]).find(Boolean) || '' : ''
    // 仅显式配置 f.p 的榜单启用海报模式，避免数据里带 cover 的模块误显示缩略图；
    // f.ps 为方形缩略图变体（新闻/科技封面多为横图，方形裁切更合适）
    const poster = f.p ? it[f.p] || '' : ''
    const sqCls = f.ps ? ' with-cover' : ''
    let meta = ''
    if (hot) meta += `<span class="hot">🔥 ${esc(String(hot))}</span>`
    if (poster) {
      // 海报模式：序号内联在标题行首（与流媒体榜 rSimkl 一致）
      h += `<div class="item with-poster${sqCls}">`
      h += `<img class="poster${f.ps ? ' cover-square' : ''}" src="${esc(poster)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none'">`
      h += `<div class="body-wrap">`
      h += l
        ? `<a href="${safeUrl(l)}" target="_blank" rel="noopener"><span class="rank ${cls}">${rank}</span> ${esc(t)}</a>`
        : `<span class="t"><span class="rank ${cls}">${rank}</span> ${esc(t)}</span>`
      if (meta) h += `<div class="meta">${meta}</div>`
      if (desc) h += `<div class="desc">${esc(String(desc).slice(0, 80))}${String(desc).length > 80 ? '…' : ''}</div>`
      h += '</div></div>'
    } else {
      // 无海报模式：保持原有布局，序号徽章独立在左与标题并排
      h += `<div class="item"><span class="rank ${cls}">${rank}</span><div class="body">`
      h += l
        ? `<a href="${safeUrl(l)}" target="_blank" rel="noopener">${esc(t)}</a>`
        : `<span class="t">${esc(t)}</span>`
      if (meta) h += `<div class="meta">${meta}</div>`
      if (desc) h += `<div class="desc">${esc(String(desc).slice(0, 80))}${String(desc).length > 80 ? '…' : ''}</div>`
      h += '</div></div>'
    }
  })
  if (d.length > N) {
    h +=
      `<button class="list-toggle" type="button" data-list-toggle="${ep.id}">` +
      (expanded ? `收起，仅看 Top ${N}` : `展开全部 ${d.length} 条`) +
      `</button>`
  }
  c.innerHTML = h
  // 展开态同步到卡片 class：span-2 宽卡片收起时走双栏排布，展开时回退单列滚动
  const card = document.getElementById('card-' + ep.id) || c.closest('.card')
  if (card) card.classList.toggle('expanded', expanded)
}

// 展开/收起切换：事件委托统一处理，用 listRerender 里登记的重渲染闭包本地重渲染，不重新请求
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-list-toggle]')
  if (!btn) return
  const rerender = listRerender[btn.dataset.listToggle]
  if (!rerender) return
  setListExpanded(btn.dataset.listToggle, !isListExpanded(btn.dataset.listToggle))
  rerender()
})

// 断点跨越（桌面 ⇄ 移动，820px）时折叠阈值不同：把已登记的榜单本地重渲染一遍，
// 折叠条数立即跟随版式（展开偏好不变，免重新请求）。兼容老 webkit 的 addListener；
// matchMedia 的 change 只在跨断点时触发，拖动窗口过程中不会高频重渲染
function rerenderListsForBreakpoint() {
  for (const id in listRerender) listRerender[id]()
}
if (typeof MQ_MOBILE.addEventListener === 'function') {
  MQ_MOBILE.addEventListener('change', rerenderListsForBreakpoint)
} else if (typeof MQ_MOBILE.addListener === 'function') {
  MQ_MOBILE.addListener(rerenderListsForBreakpoint)
}

// ============ 万年历（calendar） ============
// 各卡当前浏览的年月（切换月份的本地状态）
const calState = {}

function rCalendar(d, c, ep) {
  if (!d || !Array.isArray(d.weeks)) return rJSON(d, c)
  calState[ep.id] = { y: d.year, m: d.month, todayStr: d.today }
  const isCurrentMonth = `${d.year}-${String(d.month).padStart(2, '0')}` === d.today.slice(0, 7)

  let h = '<div class="cal">'
  h +=
    '<div class="cal-head">' +
    `<button class="cal-nav" type="button" data-cal-id="${ep.id}" data-cal-nav="-1" title="上个月">‹</button>` +
    `<span class="cal-title">${d.year} 年 ${d.month} 月</span>` +
    `<button class="cal-nav" type="button" data-cal-id="${ep.id}" data-cal-nav="1" title="下个月">›</button>` +
    (isCurrentMonth
      ? ''
      : `<button class="cal-today" type="button" data-cal-today data-cal-id="${ep.id}" title="回到本月">今天</button>`) +
    '</div>'
  h +=
    '<div class="cal-weeks">' +
    ['一', '二', '三', '四', '五', '六', '日']
      .map((w, i) => `<span${i > 4 ? ' class="wk"' : ''}>${w}</span>`)
      .join('') +
    '</div>'
  h += '<div class="cal-grid">'
  d.weeks.forEach((week) =>
    week.forEach((cell) => {
      if (!cell) {
        h += '<div class="cal-cell blank"></div>'
        return
      }
      const cls = ['cal-cell']
      if (cell.is_weekend) cls.push('wk')
      if (cell.is_today) cls.push('today')
      const mark = cell.holiday
        ? cell.holiday.is_work
          ? '<i class="cal-mark work">班</i>'
          : '<i class="cal-mark rest">休</i>'
        : ''
      h +=
        `<div class="${cls.join(' ')}" title="${esc(cell.date)}">` +
        `<div class="cal-d">${mark}${cell.day}</div>` +
        `<div class="cal-l${cell.label_is_special ? ' sp' : ''}">${esc(cell.label)}</div>` +
        '</div>'
    }),
  )
  h += '</div>'
  h += '</div>'
  c.innerHTML = h
}

// 月份切换 / 回到本月：带查询参数重新请求，正常走缓存管线
async function calLoad(id) {
  const ep = window['_ep_' + id]
  const c = document.getElementById('content-' + id)
  const st = calState[id]
  if (!ep || !c || !st) return
  const url = `${API}${ep.path}?year=${st.y}&month=${st.m}`
  const ck = cacheKey(ep, url)
  const cached = cacheGet(ck)
  if (cached !== null) {
    renderData(ep, cached, c)
    return
  }
  c.innerHTML = SKELETON_HTML
  try {
    const res = await fetch(url)
    const raw = await res.json().catch(() => null)
    const json = parseV3Payload(raw, res.status)
    if (json.code !== 200) {
      c.innerHTML = unavailableHTML(ep, json.message)
      return
    }
    const dataTs = readDataTs(res)
    const data = adaptV3Data(ep, json.data)
    cacheSet(ck, data, dataTs)
    renderData(ep, data, c)
    markEpLoaded(ep.id, dataTs)
  } catch (e) {
    c.innerHTML = unavailableHTML(ep, e.message)
  }
}

document.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-cal-nav]')
  if (nav) {
    const id = nav.dataset.calId
    const st = calState[id]
    if (!st) return
    st.m += +nav.dataset.calNav
    if (st.m > 12) {
      st.m = 1
      st.y++
    }
    if (st.m < 1) {
      st.m = 12
      st.y--
    }
    calLoad(id)
    return
  }
  const todayBtn = e.target.closest('[data-cal-today]')
  if (todayBtn) {
    const id = todayBtn.dataset.calId
    const todayStr = calState[id] && calState[id].todayStr
    if (todayStr) {
      calState[id] = { y: +todayStr.slice(0, 4), m: +todayStr.slice(5, 7), todayStr }
      calLoad(id)
    }
  }
})

// 全局弹窗滚动锁（防止滚动条消失引发页面抖动/横向膨胀）
// 同时锁 html 与 body：iOS Safari 上单独锁 body overflow:hidden 对触摸滚动锁不牢，
// 弹窗内滑动时底层页面仍可能跟着滚，透过半透明遮罩看就是页面在晃/闪
let modalScrollLockCount = 0
let originalBodyPaddingRight = ''
let originalHtmlOverflow = ''

function lockModalScroll() {
  modalScrollLockCount++
  if (modalScrollLockCount === 1) {
    const hasGutter = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('scrollbar-gutter', 'stable')
    if (!hasGutter) {
      const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth
      if (scrollbarWidth > 0) {
        originalBodyPaddingRight = document.body.style.paddingRight || ''
        document.body.style.paddingRight = `${scrollbarWidth}px`
      }
    }
    originalHtmlOverflow = document.documentElement.style.overflow || ''
    document.documentElement.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
    // 旧内核 WebView（Android Via 等）在弹窗滚动时，固定在最顶层的 body::after
    // 纸纹覆盖层会引起整屏重合成闪烁；弹窗打开期间先收起它，关闭后恢复
    document.documentElement.classList.add('modal-open')
  }
}

function unlockModalScroll() {
  modalScrollLockCount = Math.max(0, modalScrollLockCount - 1)
  if (modalScrollLockCount === 0) {
    document.documentElement.style.overflow = originalHtmlOverflow
    originalHtmlOverflow = ''
    document.body.style.overflow = ''
    document.documentElement.classList.remove('modal-open')
    if (originalBodyPaddingRight !== '') {
      document.body.style.paddingRight = originalBodyPaddingRight
      originalBodyPaddingRight = ''
    }
  }
}

// ============ 万年历 / 农历 / 节假日弹窗 ============
function initCalendarModal() {
  const overlay = document.getElementById('calModalOverlay')
  const card = document.getElementById('calModalCard')
  const closeBtn = document.getElementById('calModalClose')
  const body = document.getElementById('calModalBody')
  const clockDesktop = document.getElementById('clockDesktop')
  const clockMobile = document.getElementById('clockMobile')

  if (!overlay || !card || !closeBtn || !body) return

  const now = new Date()
  let calModalYear = now.getFullYear()
  let calModalMonth = now.getMonth() + 1
  let calModalLunarData = null
  const calModalCalendarCache = new Map()
  let calModalLoading = false

  const renderModalContent = () => {
    let html = ''

    // 1. 今日农历详情
    if (calModalLunarData) {
      const d = calModalLunarData
      const s = d.solar || {}
      const l = d.lunar || {}
      const z = d.zodiac || {}
      const sixty = d.sixty_cycle?.year?.name || ''
      const term = d.term
      const termTxt = term
        ? term.today
          ? `今日${term.today}`
          : term.stage?.name
            ? `${term.stage.name} 第${term.stage.position}天`
            : ''
        : ''
      const f = d.festival
      const festival = f ? f.both_desc || [f.solar, f.lunar].filter(Boolean).join('、') : ''
      const constellation = d.constellation?.name || ''
      const phase = d.phase?.name || ''
      const taboo = d.taboo?.day

      let tabooYi = ''
      let tabooJi = ''
      if (taboo) {
        if (taboo.recommends) {
          tabooYi = taboo.recommends.split('.').filter(Boolean).slice(0, 8).join(' · ')
        }
        if (taboo.avoids) {
          tabooJi = taboo.avoids.split('.').filter(Boolean).slice(0, 8).join(' · ')
        }
      }

      const lunarRaw = (l.desc_short || '').replace(/^农历/, '').trim()
      const lunarText = lunarRaw ? `农历 ${lunarRaw}` : ''

      html += `
        <div class="cal-today-box">
          <div class="cal-today-top">
            <span class="cal-today-solar">${esc(s.full || '')} ${esc(s.week_desc || '')}</span>
            <span class="cal-today-lunar">${esc(lunarText)}</span>
          </div>
          <div class="cal-today-tags">
            ${sixty || z.year ? `<span class="cal-badge highlight">${esc(sixty || '')}生肖${esc(z.year || '')}</span>` : ''}
            ${termTxt ? `<span class="cal-badge">🌾 ${esc(termTxt)}</span>` : ''}
            ${festival ? `<span class="cal-badge rest">🏮 ${esc(festival)}</span>` : ''}
            ${constellation ? `<span class="cal-badge">✨ ${esc(constellation)}</span>` : ''}
            ${phase ? `<span class="cal-badge">🌓 ${esc(phase)}</span>` : ''}
          </div>
          ${
            tabooYi || tabooJi
              ? `
            <div style="display:flex; flex-direction:column; gap:6px; margin-top:2px;">
              ${tabooYi ? `<div class="cal-taboo-row"><span class="cal-taboo-label yi">宜</span><span class="cal-taboo-val">${esc(tabooYi)}</span></div>` : ''}
              ${tabooJi ? `<div class="cal-taboo-row"><span class="cal-taboo-label ji">忌</span><span class="cal-taboo-val">${esc(tabooJi)}</span></div>` : ''}
            </div>
          `
              : ''
          }
        </div>
      `
    } else if (calModalLoading) {
      html += `
        <div class="cal-today-box" style="align-items:center; justify-content:center; min-height:80px; color:var(--text-dim);">
          <span>⏳ 正在获取今日农历、节气与宜忌信息…</span>
        </div>
      `
    }

    // 2. 月历与节假日安排
    const cacheKey = `${calModalYear}-${calModalMonth}`
    const calData = calModalCalendarCache.get(cacheKey)

    if (calData && Array.isArray(calData.weeks)) {
      const todayDate = new Date()
      const isCurrentMonth = calModalYear === todayDate.getFullYear() && calModalMonth === todayDate.getMonth() + 1

      html += '<div class="cal">'
      html +=
        '<div class="cal-head">' +
        `<button class="cal-nav" type="button" data-cal-modal-nav="-1" title="上个月">‹</button>` +
        `<span class="cal-title">${calModalYear} 年 ${calModalMonth} 月</span>` +
        `<button class="cal-nav" type="button" data-cal-modal-nav="1" title="下个月">›</button>` +
        (isCurrentMonth
          ? ''
          : `<button class="cal-today" type="button" data-cal-modal-today title="回到本月">今天</button>`) +
        '</div>'
      html +=
        '<div class="cal-weeks">' +
        ['一', '二', '三', '四', '五', '六', '日']
          .map((w, i) => `<span${i > 4 ? ' class="wk"' : ''}>${w}</span>`)
          .join('') +
        '</div>'
      html += '<div class="cal-grid">'
      calData.weeks.forEach((week) =>
        week.forEach((cell) => {
          if (!cell) {
            html += '<div class="cal-cell blank"></div>'
            return
          }
          const cls = ['cal-cell']
          if (cell.is_weekend) cls.push('wk')
          if (cell.is_today) cls.push('today')
          const mark = cell.holiday
            ? cell.holiday.is_work
              ? '<i class="cal-mark work">班</i>'
              : '<i class="cal-mark rest">休</i>'
            : ''
          html +=
            `<div class="${cls.join(' ')}" title="${esc(cell.date || '')}">` +
            `<div class="cal-d">${mark}${cell.day}</div>` +
            `<div class="cal-l${cell.label_is_special ? ' sp' : ''}">${esc(cell.label || '')}</div>` +
            '</div>'
        }),
      )
      html += '</div>'
      html += '</div>'
    } else if (calModalLoading) {
      html += `
        <div style="display:flex; align-items:center; justify-content:center; min-height:160px; color:var(--text-dim); font-size:13px;">
          <span>⏳ 正在加载万年历与节假日数据…</span>
        </div>
      `
    } else {
      html += `
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; min-height:140px; gap:8px; color:var(--text-dim);">
          <span>万年历数据加载失败</span>
          <button type="button" class="btn" data-cal-modal-retry style="padding:4px 12px; font-size:12px;">重新加载</button>
        </div>
      `
    }

    body.innerHTML = html
  }

  const loadModalData = async (year, month) => {
    calModalLoading = true
    renderModalContent()

    const promises = []
    if (!calModalLunarData) {
      promises.push(
        fetch(`${API}/v3/lunar`)
          .then((r) => r.json())
          .then((res) => {
            if (res && !res.error) calModalLunarData = legacyKeys(res)
          })
          .catch(() => {}),
      )
    }

    const key = `${year}-${month}`
    if (!calModalCalendarCache.has(key)) {
      promises.push(
        fetch(`${API}/v3/lunar/calendar?year=${year}&month=${month}`)
          .then((r) => r.json())
          .then((res) => {
            if (res && !res.error) calModalCalendarCache.set(key, legacyKeys(res))
          })
          .catch(() => {}),
      )
    }

    await Promise.all(promises)
    calModalLoading = false
    renderModalContent()
  }

  let isClosing = false
  let scrollLocked = false
  const openModal = () => {
    isClosing = false
    overlay.hidden = false
    overlay.classList.remove('is-closing')
    overlay.classList.add('is-open')
    if (!scrollLocked) {
      scrollLocked = true
      lockModalScroll()
    }
    const d = new Date()
    calModalYear = d.getFullYear()
    calModalMonth = d.getMonth() + 1
    loadModalData(calModalYear, calModalMonth)
    closeBtn.focus({ preventScroll: true })
  }

  const closeModal = () => {
    if (overlay.hidden || isClosing) return
    isClosing = true
    overlay.classList.remove('is-open')
    overlay.classList.add('is-closing')
    // 滚动锁与 modal-open 延后到退场结束再释放：退场途中就恢复 html/body overflow
    // 和纸纹层，会让旧内核（Android Via 等）同时做底层重排 + 卡片退场合成而闪屏

    const onEnd = (e) => {
      if (e.target !== overlay && e.target !== card) return
      cleanup()
    }
    const timer = setTimeout(cleanup, 240)

    function cleanup() {
      clearTimeout(timer)
      overlay.removeEventListener('animationend', onEnd)
      if (isClosing) {
        overlay.hidden = true
        overlay.classList.remove('is-closing')
        isClosing = false
        if (scrollLocked) {
          scrollLocked = false
          unlockModalScroll()
        }
      }
    }
    overlay.addEventListener('animationend', onEnd)
  }

  ;[clockDesktop, clockMobile].forEach((btn) => {
    if (!btn) return
    btn.addEventListener('click', openModal)
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        openModal()
      }
    })
  })

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    closeModal()
  })
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      e.stopPropagation()
      closeModal()
    }
  })
  card.addEventListener('click', (e) => {
    e.stopPropagation()
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !overlay.hidden) closeModal()
  })

  body.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-cal-modal-nav]')
    if (nav) {
      const step = parseInt(nav.dataset.calModalNav, 10)
      calModalMonth += step
      if (calModalMonth > 12) {
        calModalMonth = 1
        calModalYear++
      }
      if (calModalMonth < 1) {
        calModalMonth = 12
        calModalYear--
      }
      loadModalData(calModalYear, calModalMonth)
      return
    }
    const todayBtn = e.target.closest('[data-cal-modal-today]')
    if (todayBtn) {
      const d = new Date()
      calModalYear = d.getFullYear()
      calModalMonth = d.getMonth() + 1
      loadModalData(calModalYear, calModalMonth)
      return
    }
    const retryBtn = e.target.closest('[data-cal-modal-retry]')
    if (retryBtn) {
      loadModalData(calModalYear, calModalMonth)
      return
    }
  })
}

// ============ 7天天气详细预报弹窗 ============
let weatherForecastCache = new Map()
let openWeatherModal = (window.openWeatherModal = () => {})

function getWeather3dIcon(cond = '') {
  const c = String(cond).toLowerCase()
  if (c.includes('雷')) return '/thunder-3d.webp'
  if (c.includes('雪')) return '/snow-3d.webp'
  if (c.includes('雨')) return '/rain-3d.webp'
  if (c.includes('阴') || c.includes('雾') || c.includes('霾')) return '/cloud-3d.webp'
  if (c.includes('云')) return '/sun-cloud-3d.webp'
  if (c.includes('晴')) return '/sun-3d.webp'
  return '/sun-cloud-3d.webp'
}

function normalizeForecastDay(d, idx) {
  const dateStr = d.date || d.time || ''
  let week = d.week || ''
  let dateLabel = ''

  if (dateStr) {
    const parts = String(dateStr).split(' ')[0].split('-')
    if (parts.length >= 3) {
      const y = parseInt(parts[0], 10)
      const m = parseInt(parts[1], 10)
      const dt = parseInt(parts[2], 10)
      const dateObj = new Date(y, m - 1, dt)
      if (!week) {
        const weeks = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
        week = weeks[dateObj.getDay()] || ''
      }
      dateLabel = `${parts[1]}/${parts[2]}`
    } else {
      dateLabel = dateStr
    }
  }

  const dayName = idx === 0 ? '今天' : idx === 1 ? '明天' : week || '未来'

  const cond = d.day_condition || d.weather || '晴'
  const nightCond = d.night_condition || ''
  const condText = nightCond && nightCond !== cond ? `${cond}转${nightCond}` : cond

  const minTemp = Number.isFinite(d.min_temperature) ? Math.round(d.min_temperature) : null
  const maxTemp = Number.isFinite(d.max_temperature) ? Math.round(d.max_temperature) : null

  const windDir = d.wind_direction || d.day_wind_direction || ''
  const windPow = d.wind_power || d.day_wind_power || ''
  const windText = [windDir, windPow].filter(Boolean).join(' ') || '微风'

  // 同上：AQI 哨兵值（9999 / -9999 / quality "-"）视同无数据，不参与分档与展示
  const aqiNum = Number(d.aqi)
  const aqiVal = Number.isFinite(aqiNum) && aqiNum > 0 && aqiNum <= 500 ? Math.round(aqiNum) : null
  const aqiQuality = typeof d.air_quality === 'string' && !/^[-—–\s]*$/.test(d.air_quality) ? d.air_quality.trim() : ''
  const aqiText =
    aqiVal != null ? aqiQuality || (aqiVal <= 50 ? '优' : aqiVal <= 100 ? '良' : aqiVal <= 150 ? '轻度' : '污染') : ''
  const aqiLevel = aqiVal != null ? (aqiVal <= 50 ? 1 : aqiVal <= 100 ? 2 : aqiVal <= 150 ? 3 : 4) : 1

  return {
    dayName,
    dateLabel,
    cond,
    condText,
    minTemp,
    maxTemp,
    windText,
    aqiVal,
    aqiText,
    aqiLevel,
    isToday: idx === 0,
  }
}

let wxModalInited = false
function initWeatherModal() {
  if (wxModalInited) return
  wxModalInited = true

  const overlay = document.getElementById('wxModalOverlay')
  const card = document.getElementById('wxModalCard')
  const closeBtn = document.getElementById('wxModalClose')
  const body = document.getElementById('wxModalBody')
  const locBadge = document.getElementById('wxModalLoc')
  // 标题里的「N天」要按接口实际返回的条数走（国外城市常常只有 3~5 天）
  const titleText = overlay.querySelector('.wx-modal-text')

  if (!overlay || !card || !closeBtn || !body) return

  let isClosing = false
  let scrollLocked = false
  let currentCity = ''
  // 请求序号：换城市/重开/关闭后，旧请求回包不再落笔，避免内容闪回上一座城市
  let loadSeq = 0
  let loadingTimer = 0
  const clearLoadingTimer = () => {
    if (loadingTimer) {
      clearTimeout(loadingTimer)
      loadingTimer = 0
    }
  }

  const closeModal = () => {
    if (overlay.hidden || isClosing) return
    isClosing = true
    loadSeq++
    clearLoadingTimer()
    overlay.classList.remove('is-open')
    overlay.classList.add('is-closing')
    // 滚动锁与 modal-open 延后到退场结束再释放：退场途中就恢复 html/body overflow
    // 和纸纹层，会让旧内核（Android Via 等）同时做底层重排 + 卡片退场合成而闪屏

    const onEnd = (e) => {
      if (e.target !== overlay && e.target !== card) return
      cleanup()
    }
    const timer = setTimeout(cleanup, 240)

    function cleanup() {
      clearTimeout(timer)
      overlay.removeEventListener('animationend', onEnd)
      if (isClosing) {
        overlay.hidden = true
        overlay.classList.remove('is-closing')
        isClosing = false
        if (scrollLocked) {
          scrollLocked = false
          unlockModalScroll()
        }
      }
    }
    overlay.addEventListener('animationend', onEnd)
  }

  const renderModalData = (data, cityName) => {
    if (!data) data = {}
    if (locBadge) locBadge.textContent = cityName || '当前城市'

    const w = data.weather || {}
    const t = data.today || {}
    const a = data.air_quality || {}
    const curTemp = w.temperature != null ? `${w.temperature}°` : '--°'
    const curCond = w.condition || t.day_condition || '晴'
    const minTemp = t.min_temperature != null ? t.min_temperature : '--'
    const maxTemp = t.max_temperature != null ? t.max_temperature : '--'
    // AQI 有效性校验同 heroWeatherHtml：哨兵值 9999 / -9999 / quality "-" 一律按无数据显示
    const aqiNum = Number(a.aqi)
    const aqiValid = Number.isFinite(aqiNum) && aqiNum > 0 && aqiNum <= 500
    const aqiVal = aqiValid ? Math.round(aqiNum) : '--'
    const aqiQuality =
      typeof a.quality === 'string' && !/^[-—–\s]*$/.test(a.quality)
        ? a.quality.trim()
        : aqiValid
          ? aqiVal <= 50
            ? '优'
            : aqiVal <= 100
              ? '良'
              : aqiVal <= 150
                ? '轻度'
                : '污染'
          : ''
    const aqiLevel = aqiValid ? a.level || (aqiVal <= 50 ? 1 : aqiVal <= 100 ? 2 : aqiVal <= 150 ? 3 : 4) : 0

    const rawList =
      Array.isArray(data.forecast_7d) && data.forecast_7d.length > 0
        ? data.forecast_7d
        : Array.isArray(data.daily_forecast) && data.daily_forecast.length > 0
          ? data.daily_forecast
          : []

    const list = rawList.map((item, idx) => normalizeForecastDay(item, idx))

    // 天数按实际拿到的条数显示：写死「7天」时，新加坡这类只返回 3 天的城市
    // 标题会与下面真正列出的行数对不上。0 条时退回中性文案
    const dayCount = list.length
    if (titleText) titleText.textContent = dayCount > 0 ? `${dayCount}天天气预报` : '天气预报'

    // 计算周温度极值
    let weekMin = 999
    let weekMax = -999
    list.forEach((day) => {
      if (day.minTemp != null && !Number.isNaN(day.minTemp) && day.minTemp < weekMin) weekMin = day.minTemp
      if (day.maxTemp != null && !Number.isNaN(day.maxTemp) && day.maxTemp > weekMax) weekMax = day.maxTemp
    })
    if (weekMin === 999) {
      weekMin = 15
      weekMax = 25
    }
    const tempSpan = Math.max(1, weekMax - weekMin)

    // 顶部 Hero 统计卡
    // 背景与右栏天气卡同源（hwSkyGradient）：按天气类型 + 真实日出日落时间推白天/夜晚，
    // 这块不再是写死的淡蓝底，而是跟着当前时段走的天空。is-day / is-night 供 CSS 做细节微调。
    const heroIsDay = hwIsDay(data)
    const heroHtml = `
      <div class="wx-hero-card ${heroIsDay ? 'is-day' : 'is-night'}" style="background:${hwSkyGradient(data)}">
        <div class="wx-hero-top">
          <div class="wx-hero-left">
            <div class="wx-hero-temp-row">
              <span class="wx-hero-current-temp">${esc(curTemp)}</span>
              <span class="wx-hero-current-cond">${esc(curCond)}</span>
            </div>
            <div class="wx-hero-range">今日气温 ${esc(minTemp)}° ~ ${esc(maxTemp)}° · ${esc(cityName)}</div>
          </div>
          <img class="wx-hero-icon" src="${hwWeatherIconSrc(hwFxKind(data), heroIsDay)}" alt="${esc(curCond)}" />
        </div>
        <div class="wx-hero-grid">
          <div class="wx-grid-item">
            <span class="wx-grid-label">空气质量</span>
            <span class="wx-grid-val"><span class="wx-aqi-badge wx-aqi-${esc(aqiLevel)}">${esc(aqiQuality)} ${esc(aqiVal)}</span></span>
          </div>
          <div class="wx-grid-item">
            <span class="wx-grid-label">相对湿度</span>
            <span class="wx-grid-val">${esc(w.humidity != null ? `${w.humidity}%` : '58%')}</span>
          </div>
          <div class="wx-grid-item">
            <span class="wx-grid-label">风向风力</span>
            <span class="wx-grid-val">${esc(w.wind_direction || '微风')} ${esc(w.wind_power || '1-2级')}</span>
          </div>
          <div class="wx-grid-item">
            <span class="wx-grid-label">日出日落</span>
            <span class="wx-grid-val">${esc(data.sunrise?.sunrise_desc || '06:02')} / ${esc(data.sunrise?.sunset_desc || '17:26')}</span>
          </div>
        </div>
      </div>
    `

    // 7天逐日预报条目
    const rowsHtml = list
      .map((day) => {
        const iconSrc = getWeather3dIcon(day.cond)
        const dMin = day.minTemp != null && !Number.isNaN(day.minTemp) ? day.minTemp : weekMin
        const dMax = day.maxTemp != null && !Number.isNaN(day.maxTemp) ? day.maxTemp : weekMax

        const leftPercent = Math.max(0, Math.min(92, Math.round(((dMin - weekMin) / tempSpan) * 100)))
        const barWidth = Math.max(8, Math.min(100 - leftPercent, Math.round(((dMax - dMin) / tempSpan) * 100)))

        return `
        <div class="wx-day-row ${day.isToday ? 'is-today' : ''}">
          <div class="wx-day-meta">
            <div class="wx-day-name">
              ${day.isToday ? '<span class="wx-today-dot" title="今天"></span>' : ''}
              ${esc(day.dayName)}
            </div>
            <div class="wx-day-date">${esc(day.dateLabel)}</div>
          </div>
          <div class="wx-day-cond-col">
            <img class="wx-day-icon" src="${iconSrc}" alt="${esc(day.condText)}" />
            <span class="wx-day-cond-text">${esc(day.condText)}</span>
          </div>
          <div class="wx-day-temp-bar-wrap">
            <span class="wx-temp-min">${esc(dMin)}°</span>
            <div class="wx-temp-bar-track">
              <div class="wx-temp-bar-fill" style="left: ${leftPercent}%; width: ${barWidth}%;"></div>
            </div>
            <span class="wx-temp-max">${esc(dMax)}°</span>
          </div>
          <div class="wx-day-extra">
            <span class="wx-extra-wind">${esc(day.windText)}</span>
            ${day.aqiText ? `<span class="wx-aqi-badge wx-aqi-${esc(day.aqiLevel)}">${esc(day.aqiText)}</span>` : ''}
          </div>
        </div>
      `
      })
      .join('')

    const forecastHtml = `
      <div class="wx-forecast-box">
        <div class="wx-forecast-head">
          <div class="wx-forecast-title">
            <span>${dayCount > 0 ? `未来${dayCount}天逐日天气预报` : '逐日天气预报'}</span>
          </div>
          <span class="wx-forecast-sub">气温走势与风力</span>
        </div>
        <div class="wx-forecast-list">
          ${rowsHtml}
        </div>
      </div>
    `

    const now = new Date()
    const updateTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    const footHtml = `
      <div class="wx-modal-foot">
        <span>数据来源：实时官方气象台</span>
        <span>更新时间：${updateTimeStr}</span>
      </div>
    `

    body.innerHTML = `${heroHtml}${forecastHtml}${footHtml}`
    body.dataset.city = String(cityName || '').replace(/市$/, '')
  }

  const renderLoading = () => {
    body.removeAttribute('data-city')
    body.innerHTML = `
      <div class="wx-loading-state">
        <div class="wx-spinner"></div>
        <span>正在加载详细天气预报...</span>
      </div>
    `
  }

  const renderError = (err) => {
    body.removeAttribute('data-city')
    body.innerHTML = `
      <div class="wx-error-state">
        <div style="font-size: 28px;">⚠️</div>
        <span>${esc(err || '获取天气预报失败，请稍后重试')}</span>
        <button type="button" class="hw-btn hw-btn-go" id="wxRetryBtn" style="margin-top: 8px;">重试</button>
      </div>
    `
    const retryBtn = document.getElementById('wxRetryBtn')
    if (retryBtn) retryBtn.onclick = () => loadWeatherData(currentCity)
  }

  const loadWeatherData = async (city) => {
    const seq = ++loadSeq
    clearLoadingTimer()
    const currentLocCity = String(
      (heroWeather && heroWeather.location && (heroWeather.location.city || heroWeather.location.name)) || '',
    ).replace(/市$/, '')

    // 1. 如果已有英雄卡数据且包含 7 天且就是当前城市，直接使用
    if (
      heroWeather &&
      Array.isArray(heroWeather.forecast_7d) &&
      heroWeather.forecast_7d.length >= 7 &&
      (!city || city === currentLocCity)
    ) {
      renderModalData(heroWeather, currentLocCity || city || '无锡')
      return
    }

    // 2. 检查内存缓存
    const cacheKey = (city || currentLocCity || 'default').toLowerCase()
    const cached = weatherForecastCache.get(cacheKey)
    if (cached && Date.now() - cached.timestamp < 10 * 60 * 1000) {
      renderModalData(cached.data, city || currentLocCity)
      return
    }

    // 需要网络请求才出数据：同城市重开时先保留旧内容，超过 120ms 还没回来再显示骨架，
    // 避免「骨架一闪就被内容替换」的双重绘制；换城市时立刻显示骨架按住旧城市内容
    const shownCity = body.dataset.city || ''
    if (shownCity && shownCity === String(city || currentLocCity || '').replace(/市$/, '')) {
      loadingTimer = setTimeout(() => {
        loadingTimer = 0
        if (seq === loadSeq && !overlay.hidden) renderLoading()
      }, 120)
    } else {
      renderLoading()
    }

    try {
      const qCity = city || currentLocCity || ''
      const res = await fetch(`/v3/weather?location=${encodeURIComponent(qCity)}&days=7`)
      if (seq !== loadSeq) return
      const raw = await res.json().catch(() => null)
      if (seq !== loadSeq) return
      const json = parseV3Payload(raw, res.status)
      if (json.code !== 200 || !json.data) throw new Error(json.message || '获取失败')
      const fc = adaptV3Weather(json.data)

      const combinedData = {
        ...heroWeather,
        location: fc.location || heroWeather?.location,
        daily_forecast: fc.daily_forecast,
        forecast_7d: fc.daily_forecast,
      }
      if (weatherForecastCache.size >= 50) {
        const firstKey = weatherForecastCache.keys().next().value
        if (firstKey) weatherForecastCache.delete(firstKey)
      }
      weatherForecastCache.set(cacheKey, { data: combinedData, timestamp: Date.now() })
      clearLoadingTimer()
      renderModalData(combinedData, fc.location?.city || qCity)
    } catch (err) {
      if (seq !== loadSeq) return
      clearLoadingTimer()
      console.error('[wx-modal]', err)
      // 如果有 heroWeather 哪怕只有部分，依然兜底渲染
      if (heroWeather) {
        renderModalData(heroWeather, currentLocCity || city)
      } else {
        renderError('天气预报服务暂时不可用，请稍后重试')
      }
    }
  }

  window.openWeatherModal = openWeatherModal = (city) => {
    isClosing = false
    overlay.hidden = false
    overlay.classList.remove('is-closing')
    overlay.classList.add('is-open')
    if (!scrollLocked) {
      scrollLocked = true
      lockModalScroll()
    }

    const targetCity =
      city ||
      (heroWeather && heroWeather.location && (heroWeather.location.city || heroWeather.location.name)) ||
      heroCityPref() ||
      '无锡'
    currentCity = String(targetCity).replace(/市$/, '')
    if (locBadge) locBadge.textContent = currentCity
    // 换城市时先回到中性标题：别让上一座城市的「N天」残留到新数据回来之前
    if (titleText) titleText.textContent = '天气预报'

    loadWeatherData(currentCity)
    closeBtn.focus({ preventScroll: true })
  }

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    closeModal()
  })
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      e.stopPropagation()
      closeModal()
    }
  })
  card.addEventListener('click', (e) => {
    e.stopPropagation()
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !overlay.hidden) closeModal()
  })
}

// ============ 2048 小游戏（纯前端，noapi） ============
// 棋局状态按卡片 id 存内存，最高分 localStorage 持久化；
// 操控统一走 Pointer Events（鼠标拖拽 = 触屏滑动），另支持键盘方向键/WASD
const g2048 = {}
let g2048Seq = 0

function g2048New(id) {
  const st = (g2048[id] = {
    tiles: [], // { id, v, r, c, isNew, merged } 持久方块，动画靠 DOM 复用
    score: 0,
    best: g2048Best(),
    over: false,
    won: false,
    wonAck: false, // 2048 达成一次提示，wonAck = 用户点了“继续”
    hist: null, // 单步撤销快照
    ghosts: [],
    cleanT: 0,
  })
  g2048Spawn(st)
  g2048Spawn(st)
  return st
}

function g2048Spawn(st) {
  const occ = new Set(st.tiles.map((t) => t.r * 4 + t.c))
  const empty = []
  for (let i = 0; i < 16; i++) if (!occ.has(i)) empty.push(i)
  if (!empty.length) return
  const i = empty[(Math.random() * empty.length) | 0]
  st.tiles.push({ id: ++g2048Seq, v: Math.random() < 0.9 ? 2 : 4, r: (i / 4) | 0, c: i % 4, isNew: true })
}

function g2048Best() {
  try {
    return +localStorage.getItem('g2048-best') || 0
  } catch {
    return 0
  }
}

function g2048CanMove(st) {
  if (st.tiles.length < 16) return true
  const g = Array(16).fill(0)
  for (const t of st.tiles) g[t.r * 4 + t.c] = t.v
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) {
      const v = g[r * 4 + c]
      if (c < 3 && v === g[r * 4 + c + 1]) return true
      if (r < 3 && v === g[(r + 1) * 4 + c]) return true
    }
  return false
}

// 触感反馈：合并 15ms / 敲击 10ms 短震（支持的设备才生效，配合全局震动开关）
let hapticOn = true
try {
  hapticOn = localStorage.getItem('haptic-off') !== '1'
} catch {}
function haptic(ms) {
  if (hapticOn && navigator.vibrate) {
    try {
      navigator.vibrate(ms)
    } catch {}
  }
}

// 数字滚动（count-up）：值变化时从旧值 200ms 滚到新值；reduced-motion 时直接跳终值。
// 竞态处理：新动画开始前取消旧动画，快速连击不会叠加多个 rAF 循环
const countUps = new WeakMap()
function countUp(el, target, format) {
  if (!el) return
  const fmt = format || ((n) => n.toLocaleString('zh-CN'))
  const prev = countUps.get(el)
  const from = typeof prev?.value === 'number' ? prev.value : null
  if (prev?.raf) cancelAnimationFrame(prev.raf)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (from === null || reduced || from === target) {
    countUps.set(el, { value: target, raf: 0 })
    el.textContent = fmt(target)
    return
  }
  const t0 = performance.now(),
    dur = 200
  const tick = (now) => {
    const k = Math.min(1, (now - t0) / dur)
    const v = Math.round(from + (target - from) * k)
    el.textContent = fmt(v)
    if (k < 1) countUps.get(el).raf = requestAnimationFrame(tick)
    else countUps.set(el, { value: target, raf: 0 })
  }
  countUps.set(el, { value: from, raf: requestAnimationFrame(tick) })
}

function g2048Move(id, dir) {
  const st = g2048[id]
  if (!st || st.over || (st.won && !st.wonAck)) return
  const vertical = dir === 'up' || dir === 'down'
  const rev = dir === 'right' || dir === 'down'
  // 落子前快照（撤销用）；无效移动时还原，避免空耗一步撤销机会
  const prevHist = st.hist
  st.hist = {
    tiles: st.tiles.map((t) => ({ id: t.id, v: t.v, r: t.r, c: t.c })),
    score: st.score,
    won: st.won,
    wonAck: st.wonAck,
  }
  st.tiles.forEach((t) => {
    t.merged = false
    t.isNew = false
  })

  const ghosts = [] // 被合并掉的方块：滑到目标位做动画，之后由 paint 延迟清理
  let moved = false,
    gained = 0
  for (let i = 0; i < 4; i++) {
    const line = st.tiles
      .filter((t) => (vertical ? t.c === i : t.r === i))
      .sort((a, b) => (vertical ? a.r - b.r : a.c - b.c))
    if (rev) line.reverse()
    const out = []
    for (const t of line) {
      const last = out[out.length - 1]
      // last.merged 防止 [2,2,4] 连环并成 8（正确结果是 [4,4]）
      if (last && last.v === t.v && !last.merged) {
        last.v *= 2
        last.merged = true
        gained += last.v
        if (last.v >= 2048 && !st.won) st.won = true
        ghosts.push({ ...t, target: last })
      } else {
        out.push(t)
      }
    }
    out.forEach((t, j) => {
      const pos = rev ? 3 - j : j
      const nr = vertical ? pos : i,
        nc = vertical ? i : pos
      if (t.r !== nr || t.c !== nc) moved = true
      t.r = nr
      t.c = nc
    })
  }
  if (ghosts.length) moved = true // 合并发生即有效（存活块可能原地不动）
  if (!moved) {
    st.hist = prevHist
    return
  }

  st.tiles = st.tiles.filter((t) => !ghosts.some((g) => g.id === t.id))
  for (const g of ghosts) {
    g.r = g.target.r
    g.c = g.target.c
  } // 幽灵滑向合并目标
  st.ghosts = ghosts
  st.score += gained
  if (st.score > st.best) {
    st.best = st.score
    try {
      localStorage.setItem('g2048-best', String(st.best))
    } catch {}
  }
  g2048Spawn(st)
  if (!g2048CanMove(st)) st.over = true
  g2048Paint(id)
  if (gained) {
    g2048Float(id, gained)
    haptic(15)
  }
}

function g2048Undo(id) {
  const st = g2048[id]
  if (!st || !st.hist) return
  const h = st.hist
  st.tiles = h.tiles.map((t) => ({ ...t }))
  st.score = h.score
  st.won = h.won
  st.wonAck = h.wonAck
  st.over = false // 游戏结束也可撤销自救
  st.hist = null
  st.ghosts = []
  g2048Paint(id)
}

function g2048Float(id, n) {
  const wrap = document.querySelector(`[data-g2048="${id}"]`)
  const box = wrap && wrap.querySelector('.g2048-scorebox')
  if (!box) return
  const s = document.createElement('span')
  s.className = 'g-add'
  s.textContent = '+' + n
  box.appendChild(s)
  s.addEventListener('animationend', () => s.remove())
}

function rGame2048(_, c, ep) {
  const id = ep.id
  const st = g2048New(id)

  c.innerHTML = `<div class="g2048" data-g2048="${id}">
    <div class="g2048-main">
      <div class="g2048-side">
        <div class="g2048-scorebox"><span>分数</span><b class="g-sv">0</b></div>
        <div class="g2048-scorebox"><span>最高</span><b class="g-bv">${st.best}</b></div>
        <button class="g2048-btn" type="button" data-g2048-fs="${id}">${ICON_FS_ENTER} 全屏</button>
        <button class="g2048-btn" type="button" data-g2048-undo="${id}">↶ 撤销</button>
        <button class="g2048-btn" type="button" data-g2048-new="${id}">↻ 重开</button>
      </div>
      <div class="g2048-wrap">
        <div class="g2048-board" tabindex="0" aria-label="2048 棋盘，方向键或滑动操作">
          <div class="g2048-cells">${'<div class="g-cell"></div>'.repeat(16)}</div>
          <div class="g2048-layer"></div>
        </div>
        <div class="g2048-over" hidden></div>
      </div>
    </div>
  </div>`
  g2048Paint(id)
  g2048Bind(id)
  cardFsSync() // 全屏中刷新重渲后，同步侧栏全屏按钮文案
  const b = wrap2048Board(id)
  if (b) b.focus({ preventScroll: true })
}

function wrap2048Board(id) {
  const wrap = document.querySelector(`[data-g2048="${id}"]`)
  return wrap ? wrap.querySelector('.g2048-board') : null
}

function g2048Paint(id) {
  const st = g2048[id]
  const wrap = document.querySelector(`[data-g2048="${id}"]`)
  if (!st || !wrap) return
  const layer = wrap.querySelector('.g2048-layer')

  // 立即清掉不属于当前棋局的遗留元素（重开 / 撤销 / 上一手未清完的幽灵）
  const keep = new Set([...st.tiles.map((t) => t.id), ...st.ghosts.map((g) => g.id)])
  layer.querySelectorAll('.g-tile[data-id]').forEach((el) => {
    if (!keep.has(+el.dataset.id)) el.remove()
  })

  // 存活方块：按 id 复用元素，只改坐标（--r/--c）与数值，滑动交给 CSS transition
  for (const t of st.tiles) {
    let el = layer.querySelector(`[data-id="${t.id}"]`)
    if (!el) {
      el = document.createElement('div')
      el.dataset.id = t.id
      const ti = document.createElement('div')
      ti.className = 'ti' // .ti 内层负责视觉/弹出动画，漏掉则无色块、不居中
      el.appendChild(ti)
      layer.appendChild(el)
    }
    el.className =
      `g-tile t${t.v <= 2048 ? t.v : 'x'} d${String(t.v).length}` +
      (t.isNew ? ' new' : '') +
      (t.merged ? ' merged' : '')
    el.style.setProperty('--r', t.r)
    el.style.setProperty('--c', t.c)
    el.firstChild.textContent = t.v
    t.isNew = false
    t.merged = false
  }
  // 幽灵方块：定位到合并目标位滑行，220ms 后由下方清理移除
  for (const g of st.ghosts) {
    const el = layer.querySelector(`[data-id="${g.id}"]`)
    if (el) {
      el.className = `g-tile ghost t${g.v <= 2048 ? g.v : 'x'} d${String(g.v).length}`
      el.style.setProperty('--r', g.r)
      el.style.setProperty('--c', g.c)
    }
  }
  st.ghosts = []
  clearTimeout(st.cleanT)
  st.cleanT = setTimeout(() => {
    const cur = g2048[id],
      w = document.querySelector(`[data-g2048="${id}"]`)
    if (!cur || !w) return
    const live = new Set(cur.tiles.map((t) => t.id))
    w.querySelectorAll('.g-tile[data-id]').forEach((el) => {
      if (!live.has(+el.dataset.id)) el.remove()
    })
  }, 220)

  countUp(wrap.querySelector('.g-sv'), st.score)
  wrap.querySelector('.g-bv').textContent = st.best
  wrap.querySelector('[data-g2048-undo]').disabled = !st.hist

  const over = wrap.querySelector('.g2048-over')
  const shouldShow = st.over || (st.won && !st.wonAck)
  if (shouldShow) {
    if (st.over) {
      over.innerHTML = `<div class="go-title">游戏结束</div><div class="go-score">得分 <b>${st.score}</b></div>
        <div class="go-row"><button class="go-btn" type="button" data-g2048-new="${id}">再来一局</button>
        <button class="go-btn ghost" type="button" data-g2048-undo="${id}">↶ 撤销一步</button></div>`
    } else {
      over.innerHTML = `<div class="go-title">🎉 2048 达成</div><div class="go-score">得分 <b>${st.score}</b>，可继续挑战更高分</div>
        <div class="go-row"><button class="go-btn" type="button" data-g2048-continue="${id}">继续游戏</button>
        <button class="go-btn ghost" type="button" data-g2048-new="${id}">重开</button></div>`
    }
    over.hidden = false
    requestAnimationFrame(() => over.classList.add('show'))
  } else {
    over.classList.remove('show')
    setTimeout(() => {
      if (!over.classList.contains('show')) over.hidden = true
    }, 280)
  }
}

function g2048Bind(id) {
  const wrap = document.querySelector(`[data-g2048="${id}"]`)
  if (!wrap) return
  const board = wrap.querySelector('.g2048-board')
  let sx = 0,
    sy = 0,
    tracking = false,
    fired = false
  wrap.addEventListener('pointerdown', (e) => {
    // 按钮等交互控件上不捕获指针也绝不开启手势追踪：
    // 避免触摸/点击撤销或全屏按钮时因微小移动误触发棋盘滑动，
    // 且 setPointerCapture 会把后续 click 重定向到 wrap 导致按钮点击丢失
    if (e.target.closest('button, a, input, select, textarea, label')) return
    tracking = true
    fired = false
    sx = e.clientX
    sy = e.clientY
    try {
      wrap.setPointerCapture(e.pointerId)
    } catch {}
    board.focus({ preventScroll: true })
  })
  wrap.addEventListener('pointermove', (e) => {
    if (!tracking || fired) return
    let dx = e.clientX - sx,
      dy = e.clientY - sy
    // 阈值随棋盘宽度缩放（约 8%），小屏不迟钝、大屏不误触
    const th = Math.max(18, board.clientWidth * 0.08)
    if (Math.abs(dx) < th && Math.abs(dy) < th) return
    fired = true
    g2048Move(id, Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up')
  })
  const end = () => {
    tracking = false
  }
  wrap.addEventListener('pointerup', end)
  wrap.addEventListener('pointercancel', end)
  board.addEventListener('keydown', (e) => {
    // toLowerCase：兼容 CapsLock / Shift 下的大写 WASD
    const map = {
      arrowleft: 'left',
      arrowright: 'right',
      arrowup: 'up',
      arrowdown: 'down',
      a: 'left',
      d: 'right',
      w: 'up',
      s: 'down',
    }
    const dir = map[e.key.toLowerCase()]
    if (dir) {
      e.preventDefault()
      e.stopPropagation()
      g2048Move(id, dir)
    }
  })
}

document.addEventListener('click', (e) => {
  // （游戏区内的全屏 / 退出按钮由底部统一入口处理，这里只管其余按钮）
  const newBtn = e.target.closest('[data-g2048-new]')
  if (newBtn) {
    const id = newBtn.dataset.g2048New
    g2048New(id)
    g2048Paint(id)
    const b = wrap2048Board(id)
    if (b) b.focus({ preventScroll: true })
    return
  }
  const undoBtn = e.target.closest('[data-g2048-undo]')
  if (undoBtn) {
    const id = undoBtn.dataset.g2048Undo
    g2048Undo(id)
    const b = wrap2048Board(id)
    if (b) b.focus({ preventScroll: true })
    return
  }
  const contBtn = e.target.closest('[data-g2048-continue]')
  if (contBtn) {
    const id = contBtn.dataset.g2048Continue
    const st = g2048[id]
    if (st) {
      st.wonAck = true
      g2048Paint(id)
      const b = wrap2048Board(id)
      if (b) b.focus({ preventScroll: true })
    }
  }
})

// ============ 电子木鱼（纯前端，noapi） ============
// 点击敲击：木槌下摆 + 木鱼受击挤压回弹 + 功德飘字 + 金色涟漪 + Web Audio 合成木鱼声；
// 功德总数 localStorage 持久化，重置按钮清零；音效静音状态同样持久化
const muyu = {}
let muyuActx = null
// 卡片伪全屏状态表（card → { rot, prevScroller }），Fullscreen API 模式不需要
const fsState = new Map()

// 木鱼造型（内联 SVG，极简暖木扁平插画风，参考治愈手绘木鱼）：
// 采用圆润饱满的浅黄原木主体，左侧横向开槽连接中空圆孔音膛，右下带自然鱼尾微弧；
// 表面雕琢手绘年轮木纹波线，肩部与侧下附极简通透白高光；
// 右上配斜置圆球头原木敲槌，支点位于 (308,142)，敲击挥摆精准落在鱼身受击点；
// 敲击时激发上方红润音波振纹与四方轻盈金星；
// viewBox 保持 0 0 360 260，全屏模式与卡片响应式布局完全兼容
const MUYU_SVG = `<svg class="muyu-svg" viewBox="0 0 360 260" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <!-- 原木浅黄主渐变 -->
    <linearGradient id="myWoodBody" x1="18%" y1="12%" x2="72%" y2="92%">
      <stop offset="0%" stop-color="#fee5a5"/>
      <stop offset="30%" stop-color="#fdd788"/>
      <stop offset="70%" stop-color="#f8be68"/>
      <stop offset="100%" stop-color="#f2a54b"/>
    </linearGradient>

    <!-- 右下角深色温润投影 -->
    <radialGradient id="myWoodShade" cx="85%" cy="85%" r="65%">
      <stop offset="0%" stop-color="#e0842e" stop-opacity="0.9"/>
      <stop offset="50%" stop-color="#e0842e" stop-opacity="0.5"/>
      <stop offset="100%" stop-color="#e0842e" stop-opacity="0"/>
    </radialGradient>

    <!-- 木槌渐变 -->
    <linearGradient id="myMalletWood" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fee6ab"/>
      <stop offset="50%" stop-color="#fec774"/>
      <stop offset="100%" stop-color="#f4a84e"/>
    </linearGradient>

    <!-- 金星渐变 -->
    <radialGradient id="mySpark" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="40%" stop-color="#ffdf79"/>
      <stop offset="100%" stop-color="#f29a39"/>
    </radialGradient>

    <!-- 柔和落地阴影滤镜 -->
    <filter id="myFloorBlur" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="3.5"/>
    </filter>

    <!-- 鱼身剪裁路径（保持年轮纹理在闭合轮廓内部） -->
    <clipPath id="myFishClip">
      <path d="M 62, 162 
               C 60, 122  102, 98  160, 98 
               C 216, 98  254, 122  260, 156 
               C 264, 172  266, 180  276, 188 
               C 288, 198  288, 215  272, 222 
               C 248, 227  130, 227  86, 222 
               C 68, 220  60, 200  62, 170 
               L 124.5, 170 
               A 18, 18 0 1, 0 124.5, 162 
               Z"/>
    </clipPath>
  </defs>

  <!-- 1. 落地极简柔和阴影 -->
  <ellipse cx="175" cy="232" rx="105" ry="9" fill="rgba(165, 85, 30, 0.18)" filter="url(#myFloorBlur)"/>

  <!-- 2. 木鱼主体（扁平纯2D可爱插画风） -->
  <g class="my-fish">
    <!-- 主体填充底色与轮廓（深红棕粗描边） -->
    <path d="M 62, 162 
             C 60, 122  102, 98  160, 98 
             C 216, 98  254, 122  260, 156 
             C 264, 172  266, 180  276, 188 
             C 288, 198  288, 215  272, 222 
             C 248, 227  130, 227  86, 222 
             C 68, 220  60, 200  62, 170 
             L 124.5, 170 
             A 18, 18 0 1, 0 124.5, 162 
             Z" 
          fill="url(#myWoodBody)" 
          stroke="#822b17" 
          stroke-width="6.5" 
          stroke-linecap="round" 
          stroke-linejoin="round"/>

    <!-- 内部细节：裁剪至木鱼轮廓内 -->
    <g clip-path="url(#myFishClip)">
      <!-- 右下角深色木纹暖色遮罩 -->
      <rect x="50" y="90" width="250" height="150" fill="url(#myWoodShade)"/>

      <!-- 自然手绘感木纹年轮（细棕色柔和波浪线） -->
      <path d="M 95, 118 C 120, 108 170, 108 190, 130 C 205, 146 200, 185 225, 205" 
            fill="none" stroke="#d58231" stroke-width="2.6" stroke-linecap="round" opacity="0.45"/>
      <path d="M 115, 132 C 135, 122 165, 122 178, 140 C 188, 155 180, 180 205, 212" 
            fill="none" stroke="#d58231" stroke-width="2.2" stroke-linecap="round" opacity="0.42"/>
      <path d="M 132, 146 C 145, 138 162, 142 168, 152 C 175, 166 166, 190 185, 220" 
            fill="none" stroke="#d58231" stroke-width="1.8" stroke-linecap="round" opacity="0.38"/>
      <path d="M 220, 158 C 235, 168 240, 185 255, 192" 
            fill="none" stroke="#d58231" stroke-width="2.2" stroke-linecap="round" opacity="0.4"/>
      <path d="M 235, 195 C 248, 202 258, 205 270, 202" 
            fill="none" stroke="#d58231" stroke-width="2" stroke-linecap="round" opacity="0.35"/>
      <path d="M 78, 192 C 105, 205 160, 212 210, 216" 
            fill="none" stroke="#d58231" stroke-width="2.2" stroke-linecap="round" opacity="0.4"/>

      <!-- 顶部高光弧（纯白通透反光，带小圆点） -->
      <path d="M 205, 110 C 224, 118 238, 130 244, 146" 
            fill="none" stroke="#ffffff" stroke-width="7" stroke-linecap="round" opacity="0.85"/>
      <circle cx="192" cy="113" r="3.5" fill="#ffffff" opacity="0.85"/>

      <!-- 左下小圆点高光 -->
      <circle cx="78" cy="202" r="3.5" fill="#ffffff" opacity="0.9"/>
    </g>

    <!-- 顶层外描边保证圆孔内侧与槽口边缘清晰利落 -->
    <path d="M 62, 162 
             C 60, 122  102, 98  160, 98 
             C 216, 98  254, 122  260, 156 
             C 264, 172  266, 180  276, 188 
             C 288, 198  288, 215  272, 222 
             C 248, 227  130, 227  86, 222 
             C 68, 220  60, 200  62, 170 
             L 124.5, 170 
             A 18, 18 0 1, 0 124.5, 162 
             Z" 
          fill="none" 
          stroke="#822b17" 
          stroke-width="6.5" 
          stroke-linecap="round" 
          stroke-linejoin="round"/>

    <!-- 3. 生气青筋锚点（怒りマーク 💢，紧贴木鱼头顶上方，随鱼身回弹与挤压） -->
    <g class="my-angry-anchor" transform="translate(118, 78) rotate(-10)">
      <g class="my-angry">
        <!-- 底部拱桥形 -->
        <path d="M -14.1,12.3 C -11.4,5.3 -6.2,1.8 0.0,1.8 C 6.2,1.8 11.4,5.3 14.1,12.3 L 7.9,19.4 C 4.4,13.2 2.6,9.7 0.0,9.7 C -2.6,9.7 -4.4,13.2 -7.9,19.4 Z" 
              fill="#de2320" stroke="#22120e" stroke-width="2.4" stroke-linejoin="round"/>
        <!-- 左上角手肘形 -->
        <path d="M -7.9,-19.8 L -0.4,-19.8 C 0.4,-10.6 -4.4,0.0 -19.4,3.5 L -19.4,-4.4 C -9.7,-6.2 -7.9,-11.4 -7.9,-19.8 Z" 
              fill="#de2320" stroke="#22120e" stroke-width="2.4" stroke-linejoin="round"/>
        <!-- 右上角手肘形 -->
        <path d="M 7.9,-19.8 L 0.4,-19.8 C -0.4,-10.6 4.4,0.0 19.4,3.5 L 19.4,-4.4 C 9.7,-6.2 7.9,-11.4 7.9,-19.8 Z" 
              fill="#de2320" stroke="#22120e" stroke-width="2.4" stroke-linejoin="round"/>
      </g>
    </g>
  </g>

  <!-- 4. 受击金星 -->
  <g class="my-sparks">
    <g transform="translate(195, 65)"><path class="my-spark s1" d="M 0,-8 Q 1,-2 7,0 Q 1,2 0,8 Q -1,2 -7,0 Q -1,-2 0,-8 Z" fill="url(#mySpark)"/></g>
    <g transform="translate(265, 88) scale(0.8)"><path class="my-spark s2" d="M 0,-8 Q 1,-2 7,0 Q 1,2 0,8 Q -1,2 -7,0 Q -1,-2 0,-8 Z" fill="url(#mySpark)"/></g>
    <g transform="translate(135, 75) scale(0.7)"><path class="my-spark s3" d="M 0,-8 Q 1,-2 7,0 Q 1,2 0,8 Q -1,2 -7,0 Q -1,-2 0,-8 Z" fill="url(#mySpark)"/></g>
    <g transform="translate(275, 185) scale(0.65)"><path class="my-spark s4" d="M 0,-8 Q 1,-2 7,0 Q 1,2 0,8 Q -1,2 -7,0 Q -1,-2 0,-8 Z" fill="url(#mySpark)"/></g>
  </g>

  <!-- 5. 小木槌（右上角圆头棒，对齐敲击位置与支点） -->
  <g class="my-mallet">
    <!-- 槌柄（双层描边呈现立体质感） -->
    <line x1="205" y1="82" x2="308" y2="142" 
          stroke="#822b17" stroke-width="17" stroke-linecap="round"/>
    <line x1="205" y1="82" x2="308" y2="142" 
          stroke="url(#myMalletWood)" stroke-width="8.5" stroke-linecap="round"/>

    <!-- 槌球头 -->
    <circle cx="195" cy="76" r="23" fill="url(#myMalletWood)" stroke="#822b17" stroke-width="6.5"/>
    <!-- 槌球高光 -->
    <circle cx="195" cy="70" r="5" fill="#ffffff" opacity="0.9"/>
  </g>
</svg>`

// 合成木鱼声：中频音体（频率快速下滑的"咚"）+ 低频腔体余韵 + 高频短噪声（木质感"嗒"），
// 每次敲击音高轻微随机，避免连击时的机械感
function muyuKnock() {
  try {
    muyuActx = muyuActx || new (window.AudioContext || window.webkitAudioContext)()
    if (muyuActx.state === 'suspended') muyuActx.resume()
    const t = muyuActx.currentTime
    const dt = 0.94 + Math.random() * 0.12
    const out = muyuActx.createGain()
    out.gain.value = 0.9
    out.connect(muyuActx.destination)

    const osc = muyuActx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(920 * dt, t)
    osc.frequency.exponentialRampToValueAtTime(480 * dt, t + 0.08)
    const g1 = muyuActx.createGain()
    g1.gain.setValueAtTime(0.55, t)
    g1.gain.exponentialRampToValueAtTime(0.001, t + 0.14)
    osc.connect(g1).connect(out)
    osc.start(t)
    osc.stop(t + 0.16)

    const o2 = muyuActx.createOscillator()
    o2.type = 'sine'
    o2.frequency.setValueAtTime(185 * dt, t)
    const g2 = muyuActx.createGain()
    g2.gain.setValueAtTime(0.3, t)
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.28)
    o2.connect(g2).connect(out)
    o2.start(t)
    o2.stop(t + 0.3)

    const len = Math.floor(muyuActx.sampleRate * 0.03)
    const buf = muyuActx.createBuffer(1, len, muyuActx.sampleRate)
    const ch = buf.getChannelData(0)
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len)
    const noise = muyuActx.createBufferSource()
    noise.buffer = buf
    const bp = muyuActx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = 2100 * dt
    bp.Q.value = 1.2
    const g3 = muyuActx.createGain()
    g3.gain.setValueAtTime(0.5, t)
    g3.gain.exponentialRampToValueAtTime(0.001, t + 0.03)
    noise.connect(bp).connect(g3).connect(out)
    noise.start(t)
  } catch {}
}

function muyuPaint(id) {
  const el = document.querySelector(`[data-muyu="${id}"]`)
  const st = muyu[id]
  if (!el || !st) return
  countUp(el.querySelector('.m-count'), st.count)
  el.querySelector('.m-combo-b').textContent = st.combo > 1 ? `×${st.combo}` : '—'
}

function muyuStrike(id) {
  const st = muyu[id]
  const el = document.querySelector(`[data-muyu="${id}"]`)
  if (!st || !el) return
  st.count++
  const now = Date.now()
  st.combo = now - st.lastHit < 1400 ? st.combo + 1 : 1
  st.lastHit = now
  try {
    localStorage.setItem('muyu-merit', String(st.count))
  } catch {}

  // 挥槌 + 挤压动画（重触发：移除类 → 强制回流 → 加回，连点每次都重播）
  const svg = el.querySelector('.muyu-svg')
  svg.classList.remove('hit')
  void el.offsetWidth
  svg.classList.add('hit')

  // 连击暴怒动效：连续敲击时保持 is-angry 暴怒抽动状态，木鱼很生气的样子
  svg.classList.toggle('is-angry', st.combo > 1)
  clearTimeout(st.angryTimer)
  st.angryTimer = setTimeout(() => {
    svg.classList.remove('is-angry')
  }, 1400)

  // 功德飘字（位置在木鱼上方，横向轻微随机）
  const stage = el.querySelector('.muyu-stage')
  const add = document.createElement('span')
  add.className = 'm-add'
  add.innerHTML = '<span class="m-add-text">功德</span><span class="m-add-num">+1</span>'
  add.style.left = 42 + Math.random() * 16 + '%'
  stage.appendChild(add)
  const cleanAdd = () => add.remove()
  add.addEventListener('animationend', cleanAdd)
  setTimeout(cleanAdd, 1200) // prefers-reduced-motion 或后台标签页兜底

  // 敲击点金色涟漪
  const rip = document.createElement('span')
  rip.className = 'm-rip'
  stage.appendChild(rip)
  const cleanRip = () => rip.remove()
  rip.addEventListener('animationend', cleanRip)
  setTimeout(cleanRip, 1200)

  haptic(10)
  if (!st.mute) muyuKnock()
  muyuPaint(id)
}

function rMuyu(_, c, ep) {
  const id = ep.id
  let saved = 0,
    mute = false
  try {
    saved = parseInt(localStorage.getItem('muyu-merit'), 10) || 0
  } catch {}
  try {
    mute = localStorage.getItem('muyu-mute') === '1'
  } catch {}
  muyu[id] = { count: saved, combo: 0, lastHit: 0, mute }

  c.innerHTML = `<div class="muyu" data-muyu="${id}">
    <div class="muyu-main">
      <div class="muyu-side">
        <div class="muyu-scorebox"><span>功德</span><b class="m-count">${saved.toLocaleString('zh-CN')}</b></div>
        <div class="muyu-scorebox"><span>连击</span><b class="m-combo-b">—</b></div>
        <button class="muyu-btn mt" type="button" data-muyu-mute="${id}">${mute ? '🔇 静音中' : '🔊 音效'}</button>
        <button class="muyu-btn" type="button" data-muyu-reset="${id}">↻ 重置</button>
        <button class="muyu-btn" type="button" data-muyu-fs="${id}">${ICON_FS_ENTER} 全屏</button>
      </div>
      <div class="muyu-stage" role="button" tabindex="0" aria-label="敲击木鱼，功德加一">
        ${MUYU_SVG}
      </div>
    </div>
  </div>`

  const el = c.querySelector(`[data-muyu="${id}"]`)
  const stage = el.querySelector('.muyu-stage')
  stage.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    stage.focus({ preventScroll: true })
    muyuStrike(id)
  })
  stage.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      muyuStrike(id)
    }
  })
  el.querySelector('[data-muyu-reset]').onclick = () => {
    const st = muyu[id]
    st.count = 0
    st.combo = 0
    st.lastHit = 0
    clearTimeout(st.angryTimer)
    el.querySelector('.muyu-svg')?.classList.remove('is-angry')
    try {
      localStorage.setItem('muyu-merit', '0')
    } catch {}
    muyuPaint(id)
    stage.focus({ preventScroll: true })
  }
  // （data-muyu-fs 全屏按钮由底部统一点击入口处理）
  cardFsSync() // 全屏中刷新重渲后，同步侧栏全屏按钮文案
  el.querySelector('[data-muyu-mute]').onclick = (ev) => {
    const st = muyu[id]
    st.mute = !st.mute
    try {
      localStorage.setItem('muyu-mute', st.mute ? '1' : '0')
    } catch {}
    // innerHTML 才能让 emoji 走 emoji.js 的统一替换（textContent 不解析 HTML）
    ev.currentTarget.innerHTML = st.mute ? '🔇 静音中' : '🔊 音效'
    stage.focus({ preventScroll: true })
  }
}

// 卡片入场动画（CSS 的 .card { animation: fadeIn ... both }）跑完就摘掉。
// 写成内联 animation:none，两个目的：
//   ① 结束态不再被 fill 永久覆盖 —— 否则 .card:hover 的 translateY(-2px) 抬升被压死；
//   ② 任何把 animation 置回 none 的规则（.card:fullscreen / .card.fs-fake /
//      .vt-run .card）都不会再「销毁 + 重建」这条动画。带 fill-mode:both 与正的
//      内联 animation-delay 时，重建会回到 before-phase：先渲染 from 帧
//      （opacity:0 + translateY(8px)），等完延迟再淡入 250ms。
//      退出全屏时就是「闪一下 + 整卡上滑 8px」，即用户报的抖动。
// 用委托而不是逐个卡片绑：卡片在每次 render 时整体重建，绑在 document 上一次就够。
document.addEventListener('animationend', (e) => {
  if (e.animationName !== 'fadeIn') return
  const card = e.target
  if (card && card.classList && card.classList.contains('card')) card.style.animation = 'none'
})

// ============ 卡片全屏（2048 / 电子木鱼，EPS 注册项带 fs:1） ============
// 桌面 / Android 走 Fullscreen API（全屏对象是整张卡片）；iOS Safari 无该 API、
// 或全屏请求被拒/挂起（内嵌 WebView）时回退 .fs-fake 固定定位模拟全屏，两种模式
// 统一由 cardFsActive() 判定。
// 全屏按屏幕真实方向自然渲染：竖屏设备得到竖屏全屏布局，横屏设备得到横屏布局，
// 不做任何内容旋转（早期版本曾把 .fs-unit 转 -90° 强制横屏，实测屏幕并不跟随
// 旋转，内容侧躺纯属负体验，已整体移除）。
// 退出（✕/ESC/手势）由 onFsChange 统一还原滚动位置（进入前预记基准）
// 伪全屏进出场动效（WAAPI，作用在卡片内层的 .fs-unit 上）：
// **绝不能**拿 .card 本身做透明度/缩放动画——满屏卡片一旦半透明，背后
// 「顶栏消失 + 滚动被重置 + 网格空位」的中间态就会露出来，这正是用户报的闪烁。
// 所以进出场改成：卡片本体瞬间不透明盖满屏（背景的所有跳变都发生在盖住之后，
// 看不见），只有内层内容做缩放淡入/淡出；退出等内容退完，一次性拆类还原，
// 背景页在同一帧内完整复原，全程没有「半透明露出中间态」的帧。
// 顺带：.fs-unit 没有 inline animation（fadeIn 摘除只发生在 .card 上），
// 但统一走 WAAPI 最稳，不碰任何 CSS animation 属性。
// 原生全屏的进出场由浏览器自带缩放动画，不需要（也不能）叠加
const FS_ANIM_MS = { enter: 200, leave: 110 }
function fsAnimAllowed() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
function fsUnitOf(card) {
  return card.querySelector('.fs-unit')
}
// 进入：内容从 96% 缩放 + 半透明就位，弱化「瞬间铺满」的生硬感
function fsAnimEnter(card) {
  if (!fsAnimAllowed()) return null
  const unit = fsUnitOf(card)
  if (!unit) return null
  return unit.animate(
    [
      { transform: 'scale(0.96)', opacity: 0.55 },
      { transform: 'none', opacity: 1 },
    ],
    { duration: FS_ANIM_MS.enter, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  )
}

function cardFsEl() {
  // 真实原生全屏元素。现代 API 存在时以其为准：个别 WebView（内嵌 Electron 等）在
  // 全屏请求挂起期间 webkitFullscreenElement 会残留旧值误报「原生全屏中」，令 ✕
  // 走错分支而失灵；仅当 unprefixed API 不存在（老 webkit 浏览器）才采信前缀属性
  if (document.fullscreenElement) return document.fullscreenElement
  if (document.fullscreenElement === undefined && document.webkitFullscreenElement)
    return document.webkitFullscreenElement
  return null
}

function cardFsActive(card) {
  return cardFsEl() ? cardFsEl().contains(card) : card.classList.contains('fs-fake')
}

// 进入伪全屏（iOS 无 Fullscreen API / 全屏请求被拒/挂起的兜底）。
// 伪全屏会临时锁 html 滚动（overflow:hidden），卡片也会脱离网格流导致页面变矮、
// 滚动位置被浏览器钳位；所以必须在改任何类之前就把「进入前的滚动位置与卡片视口位置」
// 记下来，退出时才能原样放回去。
// prevScrollY / prevCardTop：原生全屏降级续接时外部传入「进入原生/首次调用前」的基准——
// 降级瞬间卡片已经很宽/已收进固定层，此刻再读 window.scrollY 或 rect 都是错的。
// 幂等：看门狗先落伪全屏、全屏请求随后才 reject 时会被再次调用，此时沿用首次记录。
function fsEnterFake(card, prevScrollY, prevCardTop) {
  const prev = fsState.get(card)
  // 必须在 classList.add('fs-fake') 之前读：加上后卡片 position:fixed 脱离文档流，
  // 页面立即变矮，window.scrollY 会被浏览器同步/异步钳到新的最大滚动值，
  // 读到的就是被截断的假值 —— 退出后卡片自然回不到原位，且每次截断量不同
  const yAtEntry = window.scrollY
  const topAtEntry = card.getBoundingClientRect().top
  card.classList.add('fs-fake')
  document.documentElement.classList.add('fs-fake-on')
  fsState.set(card, {
    prevScroller:
      prev && typeof prev.prevScroller === 'string' ? prev.prevScroller : document.documentElement.style.overflow,
    prevScrollY:
      typeof prevScrollY === 'number'
        ? prevScrollY
        : prev && typeof prev.prevScrollY === 'number'
          ? prev.prevScrollY
          : yAtEntry,
    prevTop:
      typeof prevCardTop === 'number'
        ? prevCardTop
        : prev && typeof prev.prevTop === 'number'
          ? prev.prevTop
          : topAtEntry,
  })
  document.documentElement.style.overflow = 'hidden' // 锁背景滚动
  cardFsSync()
  card.__fsUnitAnim = fsAnimEnter(card)
}

// 原生全屏确认生效后补记滚动基准：进入时已在 cardFsToggle 同步写入 state，
// 这里只兜底旧路径/升级路径创建的状态对象
function fsMarkNative(card, prevScrollY) {
  const el = cardFsEl()
  if (!el || !el.contains(card)) return // 全屏未生效（请求失败）：不落状态
  const st = fsState.get(card)
  if (!st) {
    fsState.set(card, { native: true, prevScrollY })
    return
  }
  if (typeof st.prevScrollY !== 'number' && typeof prevScrollY === 'number') st.prevScrollY = prevScrollY
}

function cardFsToggle(card) {
  if (cardFsActive(card)) {
    fsExitCard(card)
    return
  }
  // 进入前同步记下滚动基准与卡片视口位置：原生全屏会脱离文档流、伪全屏的
  // fixed 卡片同样会让页面变矮，晚读会被钳位/重排污染。两条路径都在改 DOM 前取
  const prevY = window.scrollY
  const prevTop = card.getBoundingClientRect().top
  // 触摸设备统一走伪全屏：不调用系统 Fullscreen API，规避 Android / 内嵌 WebView 在
  // 进入全屏时把屏幕强制旋转为横屏（网页无法可靠锁定方向，只能从源头绕开）。
  // 桌面端无此问题，仍走原生全屏以获得真沉浸体验。
  if (MQ_TOUCH.matches) {
    fsEnterFake(card, prevY, prevTop)
  } else {
    const req = card.requestFullscreen || card.webkitRequestFullscreen
    // 同步写进 fsState，不再等 requestFullscreen 的 Promise 或 fullscreenchange 回调——
    // 两者先后顺序不固定，晚写会丢掉 prevScrollY，退出时回位就靠猜，偶发跳一下
    fsState.set(card, { native: true, prevScrollY: prevY, prevTop })
    if (req) {
      let p = null
      let syncFailed = false
      try {
        p = req.call(card)
      } catch {
        p = null
        syncFailed = true
      } // 个别 WebView 同步抛错：视同不可用
      if (p && p.then) {
        let settled = false
        p.then(() => {
          settled = true
          fsMarkNative(card, prevY)
          cardFsSync()
        }).catch(() => {
          settled = true
          fsEnterFake(card, prevY, prevTop)
        }) // 请求被拒：伪全屏兜底，不让全屏按钮失灵
        // 个别内嵌 WebView 的全屏请求无限挂起（既不成功也不失败）：400ms 内
        // 无任何进展（无全屏元素、未进伪全屏）则回退伪全屏
        setTimeout(() => {
          if (settled || cardFsEl() || card.classList.contains('fs-fake')) return
          fsEnterFake(card, prevY, prevTop)
        }, 400)
      } else {
        setTimeout(() => {
          // 旧 webkit 无返回值：延时探测是否真的进了全屏，没成就兜底伪全屏
          if (cardFsEl()) {
            fsMarkNative(card, prevY)
            cardFsSync()
          } else if (!card.classList.contains('fs-fake')) {
            fsEnterFake(card, prevY, prevTop)
          }
        }, 200)
      }
      if (syncFailed) fsEnterFake(card, prevY, prevTop)
    } else {
      fsEnterFake(card, prevY, prevTop)
    }
  }
  // 进入后聚焦棋盘或木鱼击打区：方向键或空格敲击无需先点一下
  setTimeout(() => {
    card.querySelector('.g2048-board, .muyu-stage')?.focus({ preventScroll: true })
  }, 60)
}

function fsExitCard(card) {
  if (cardFsEl()) {
    // 原生全屏退出：状态清理与滚动恢复由 fullscreenchange → onFsChange 统一处理
    // （ESC / 系统手势退出不走这里，也靠 onFsChange 兜底）
    if (document.exitFullscreen) document.exitFullscreen().catch(() => {})
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen()
    return
  }
  const st = fsState.get(card) || {} // 状态意外缺失也照常拆类还原，别把用户锁在伪全屏里
  if (card.__fsLeaving) return // 退出动效进行中：忽略重复触发
  card.__fsLeaving = true
  // 进入动效还没跑完就退出：掐掉它，避免它的透明度效果盖过退出动画
  if (card.__fsUnitAnim) {
    card.__fsUnitAnim.cancel()
    card.__fsUnitAnim = null
  }
  const finishFakeExit = () => {
    card.__fsLeaving = false
    // 动效期间被升级成原生全屏 / 状态被其它路径清走：别覆盖 onFsChange 落好的状态
    if (cardFsEl() || !card.classList.contains('fs-fake')) return
    // 一次性拆类 + 还原滚动：全部改动落在同一帧，背景页完整复原，没有中间态
    card.classList.remove('fs-fake')
    document.documentElement.classList.remove('fs-fake-on')
    document.documentElement.style.overflow = st.prevScroller || ''
    fsState.delete(card)
    cardFsSync()
    // 按「进入前卡片在视口里的位置」还原（而不是只回滚 scrollY）：
    // 全屏期间上方内容高度可能变化（懒加载/图片/字体/数据），只回滚 scrollY 会让卡片
    // 落在另一个视口高度上；以卡片自身为锚能保证它回到原处
    fsRestoreScroll(card, st.prevScrollY, st.prevTop)
  }
  const unit = fsUnitOf(card)
  if (!fsAnimAllowed() || !unit) {
    finishFakeExit()
    return
  }
  // 内容轻微缩退后直接拆类还原：不把 opacity 退到 0。
  // 退到 0 会让全屏卡片露出自己的不透明底色（var(--bg)），在拆类前一帧形成
  // 一整屏空白底色——WAAPI 结束回调落到下一帧时就是一次可见的闪烁
  const leave = unit.animate(
    [
      { transform: 'none', opacity: 1 },
      { transform: 'scale(0.985)', opacity: 0.92 },
    ],
    { duration: FS_ANIM_MS.leave, easing: 'cubic-bezier(0.4, 0, 1, 1)' },
  )
  leave.onfinish = leave.oncancel = () => {
    leave.onfinish = leave.oncancel = null
    finishFakeExit()
  }
}

// 退出全屏的滚动恢复：先回进入前的 scrollY，再校验卡片是否停靠在 sticky 顶栏/
// 分类导航下方（偏差 >60px 用 scrollBy 精确补正——scrollIntoView 会把卡片顶到
// 视口最顶端被 sticky 元素遮住一截，弃用）。verifyOnly：只做停靠校验不回滚
// （横屏锁退出的二次校验用，避免覆盖用户在补正窗口期内的手动滚动）
//
// ⚠️ 停靠线必须由「真的贴在视口顶部的横条」算出来，不能按版式分支硬编码元素。
// 原来写成 isMobileLayout() ? .cat-nav.bottom : .topbar.bottom，但 .cat-nav 在
// **任何**宽度下都是 position:static 的**竖向**导航（实测 243×984），它属于侧栏 /
// 抽屉，永远不是顶部横条。≤820px 时 isMobileLayout() 为真，于是停靠线被算成
// 1168 + 12 = 1180 —— 比视口高度（820）还大，任何卡片都满足 r.top < 1180 − 8，
// 被判定成「被顶栏压住了」，接着 scrollBy(r.top − 1180) ≈ −941，退出全屏那一下
// 页面就往下猛跳 941px。这就是 620 / 375 宽度下退出全屏抖动的原因。
// 现在改为扫描候选元素、只认「横向 + 贴顶 + 可见」的那些（判据见下），
// 竖向侧栏/抽屉的 nav 会被 width 那一关直接筛掉，不再依赖版式分支。
function fsDockTop() {
  const vw = window.innerWidth
  const vh = window.innerHeight || document.documentElement.clientHeight
  let bottom = 0
  for (const el of document.querySelectorAll('.topbar, .cat-nav')) {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    // 只有 sticky / fixed 才可能悬在内容之上；static 的竖向导航不参与
    if (cs.position !== 'sticky' && cs.position !== 'fixed') continue
    const r = el.getBoundingClientRect()
    if (r.height <= 0 || r.width <= 0) continue
    // 横条判据：宽度占视口一半以上，且纵向停在视口上半部
    if (r.width < vw * 0.5) continue
    if (r.bottom <= 0 || r.top >= vh * 0.5) continue
    bottom = Math.max(bottom, r.bottom)
  }
  return bottom + 12
}

function fsRestoreScroll(card, prevScrollY, prevTop, verifyOnly) {
  if (!verifyOnly) {
    // 优先按卡片进入前的视口位置还原（抗全屏期间上方内容高度变化）；
    // 拿不到 prevTop 时退回进入前的 scrollY
    if (typeof prevTop === 'number') {
      const docTop = card.getBoundingClientRect().top + window.scrollY
      window.scrollTo({ top: Math.max(0, docTop - prevTop), behavior: 'instant' })
    } else if (typeof prevScrollY === 'number' && prevScrollY >= 0) {
      window.scrollTo({ top: prevScrollY, behavior: 'instant' })
    }
  }
  // 只在「卡片确实不可见」时补正，两种情况：
  //   · 被 sticky 顶栏 / 分类导航压住（top 跑到停靠线上方）
  //   · 整块落到视口外（滚动恢复失败，bottom 在停靠线之上 或 top 在视口之下）
  // 原来只判断 |top − 停靠线| > 60，会把一张停在视口中部的卡片强行吸到顶部：
  // 实测从卡片中部进入全屏、退出时页面被多滚 222px，那一下就是用户看到的抖动。
  // 卡片本来完整可见时必须一个像素都不动。
  const r = card.getBoundingClientRect()
  const dock = fsDockTop()
  const vh = window.innerHeight || document.documentElement.clientHeight
  const hiddenAbove = r.top < dock - 8
  const offScreen = r.bottom < dock + 8 || r.top > vh - 24
  if (hiddenAbove || offScreen) window.scrollBy({ top: r.top - dock, behavior: 'instant' })
}

// 全屏状态变化时，同步游戏区内按钮文案与图标（全屏 / 退出）。
// 每张卡片根据自身激活状态精准设置，避免多卡片间状态串扰
function cardFsSync() {
  document.querySelectorAll('[data-g2048-fs], [data-muyu-fs]').forEach((b) => {
    const card = b.closest('.card')
    const isActive = card && cardFsActive(card)
    b.innerHTML = isActive ? `${ICON_FS_EXIT} 退出全屏` : `${ICON_FS_ENTER} 全屏`
    b.setAttribute('title', isActive ? '退出全屏' : '全屏')
    b.setAttribute('aria-label', isActive ? '退出全屏' : '全屏')
  })
}

// 原生全屏状态变化：进入时落状态骨架（基准由 fsMarkNative 补记）；退出时
// （✕ / ESC / 系统手势返回，不经 fsExitCard）恢复滚动——全屏期间元素脱离文档流、
// scrollY 被钳制，退出时浏览器自身的滚动恢复不可靠（Chromium 常见），故等退出
// 处理完、卡片回流的下一帧再恢复
function onFsChange() {
  const el = cardFsEl()
  if (el) {
    const card = el.classList.contains('card') ? el : el.querySelector('.card')
    if (card) {
      // 看门狗已回退伪全屏后原生全屏才姗姗来迟：升级为原生（体验更好），
      // 拆掉伪全屏痕迹并沿用其滚动基准
      if (card.classList.contains('fs-fake')) {
        const fake = fsState.get(card)
        card.classList.remove('fs-fake')
        document.documentElement.classList.remove('fs-fake-on')
        document.documentElement.style.overflow = fake ? fake.prevScroller || '' : ''
        fsState.set(card, { native: true, prevScrollY: fake && fake.prevScrollY, prevTop: fake && fake.prevTop })
      } else if (!fsState.has(card)) {
        fsState.set(card, { native: true })
      }
      requestAnimationFrame(() => {
        card.querySelector('.g2048-board, .muyu-stage')?.focus({ preventScroll: true })
      })
    }
    cardFsSync()
    return
  }
  const restores = []
  fsState.forEach((st, card) => {
    if (st.native) {
      restores.push({ card, y: st.prevScrollY, top: st.prevTop })
      fsState.delete(card)
    }
  })
  restores.forEach(({ card, y, top }) => {
    if (!card.isConnected) return
    // 退出当帧先同步回滚一次（避免浏览器先画一帧错误滚动位置），
    // 下一帧布局落定后再按卡片锚点完整复核（含停靠校验）。
    // 不再保留 350ms 的延时二次滚动——那次滚动会与浏览器自身的滚动恢复/
    // 用户滚动打架，造成偶发跳动闪烁
    if (typeof top === 'number') {
      const docTop = card.getBoundingClientRect().top + window.scrollY
      window.scrollTo({ top: Math.max(0, docTop - top), behavior: 'instant' })
    } else if (typeof y === 'number' && y >= 0) {
      window.scrollTo({ top: y, behavior: 'instant' })
    }
    requestAnimationFrame(() => {
      if (card.isConnected && !card.__fsLeaving) fsRestoreScroll(card, y, top)
    })
  })
  cardFsSync()
}
document.addEventListener('fullscreenchange', onFsChange)
document.addEventListener('webkitfullscreenchange', onFsChange)

// 伪全屏下拦截 Escape 退出，与原生全屏行为完全对齐
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const fake = document.querySelector('.card.fs-fake')
    if (fake) {
      e.preventDefault()
      fsExitCard(fake)
    }
  }
})

// 全屏按钮统一入口：卡片头部的全屏 / 退出按钮与游戏区内按钮都走这里（↻ 刷新不在此列）
document.addEventListener('click', (e) => {
  const fsBtn = e.target.closest('.btn-fs, .btn-fs-exit, [data-g2048-fs], [data-muyu-fs], [data-pomo-fs]')
  if (!fsBtn) return
  const card = fsBtn.closest('.card')
  if (card) cardFsToggle(card)
})

// ============ 「今日热榜」聚合首页 ============
// 数据来自 /v3/hot/aggregate —— 后端已把各平台榜单归一化后混排（见 hot-aggregate.module.ts），
// 前端只负责渲染与「按平台筛选」：筛选是纯本地过滤，不再打后端。
const HOME_CACHE_KEY = `cache:${CACHE_VERSION}:hot:aggregate`

const HOME_FETCH_TIMEOUT = 15000
const HOME_RETRY_DELAY = 700

function isValidHomeData(data) {
  return !!(data && Array.isArray(data.items) && Array.isArray(data.platforms))
}

// 读取首页聚合缓存（不因超过 TTL 而删除）：新鲜时直接命中，过期时留给请求失败做兜底
function readHomeCache() {
  try {
    const raw = localStorage.getItem(HOME_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed.ts !== 'number' || !isValidHomeData(parsed.data)) return null
    return { data: parsed.data, ts: parsed.ts }
  } catch {
    return null
  }
}

function parseRetryAfter(value) {
  if (!value) return 0
  const sec = Number(value)
  if (Number.isFinite(sec)) return Math.max(0, sec * 1000)
  const date = Date.parse(value)
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0
}

function aggregateErrorMessage(err) {
  switch (err && err.type) {
    case 'rate':
      return '请求过于频繁（429），请稍后重试'
    case 'forbidden':
      return '当前网络访问受限（403），请稍后重试'
    case 'server':
      return `服务暂时不可用（${(err && (err.status || err.code)) || '5xx'}），请稍后重试`
    case 'timeout':
      return '请求超时，请检查网络后重试'
    case 'network':
      return '网络连接失败，请检查网络后重试'
    case 'format':
      return '服务返回异常，请稍后重试'
    case 'payload':
      return '返回数据异常，请稍后重试'
    default:
      return '请求失败，请稍后重试'
  }
}

async function fetchAggregateOnce(url, timeoutMs) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: ctrl.signal })
    let json = null
    try {
      json = await res.json()
    } catch {}
    // /v3 契约：成功直接是聚合数据，失败是 { error: { code, message } }
    const errObj = json && json.error ? json.error : null
    if (!res.ok) {
      const err = new Error((errObj && errObj.message) || `HTTP ${res.status}`)
      const code = (errObj && errObj.code) || res.status
      err.status = res.status
      err.code = code
      err.retryAfter = parseRetryAfter(res.headers.get('Retry-After'))
      err.type =
        res.status === 429 || code === 'TOO_MANY_REQUESTS'
          ? 'rate'
          : res.status === 403
            ? 'forbidden'
            : res.status >= 500
              ? 'server'
              : 'http'
      throw err
    }
    if (!json || errObj || !isValidHomeData(json)) {
      const err = new Error((errObj && errObj.message) || 'bad payload')
      err.code = (errObj && errObj.code) || (json ? undefined : 'FORMAT')
      err.type = err.code === 429 || err.code === 'TOO_MANY_REQUESTS' ? 'rate' : json ? 'payload' : 'format'
      throw err
    }
    // 本地聚合接口按 v3 契约返回 camelCase 字段，首页渲染沿用旧字段名
    return legacyKeys(json)
  } catch (e) {
    if (e && e.name === 'AbortError') {
      const err = new Error('timeout')
      err.type = 'timeout'
      throw err
    }
    if (e && e.type) throw e
    const err = new Error((e && e.message) || 'network error')
    err.type = 'network'
    throw err
  } finally {
    clearTimeout(timer)
  }
}

// 首页聚合统一请求：15s 超时；网络错误 / 超时 / 429 / 5xx 自动重试一次（429 优先遵循 Retry-After）
// listPer=10：首屏只需要综合榜（items）+ 每平台前 10 条（lists，供右栏洞察与平台筛选），
// 单平台要看全量由「展开全部」再按 sources 拉 listPer=30，首屏响应体积从 ~121 KB 降到 ~47 KB
async function fetchHomeAggregate(force = false) {
  const url = `${API}/v3/hot/aggregate?limit=20&per=3&listPer=10${force ? '&forceUpdate=1' : ''}`
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetchAggregateOnce(url, HOME_FETCH_TIMEOUT)
    } catch (err) {
      const retryable =
        err && (err.type === 'network' || err.type === 'timeout' || err.type === 'rate' || err.type === 'server')
      if (!retryable || attempt >= 1) throw err
      const wait =
        err.type === 'rate' && err.retryAfter ? Math.min(Math.max(err.retryAfter, 600), 3000) : HOME_RETRY_DELAY
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
}

function buildHome() {
  const wrap = document.createElement('div')
  wrap.className = 'home'
  // 页首复用分类页那套 Hero（站点简介 + 数据统计 + 按访客 IP 定位的今日天气）。
  // 首页不再单独做一张头图：同一张卡只有一份实现，天气/「更新于」的口径也不会两处分叉
  wrap.appendChild(buildHero())
  wrap.insertAdjacentHTML(
    'beforeend',
    `
    <div class="home-filter-row">
      <button class="hf-arrow prev" type="button" aria-label="向左查看更多平台" hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
      </button>
      <div class="home-filter" id="homeFilter"></div>
      <button class="hf-arrow next" type="button" aria-label="向右查看更多平台" hidden>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
      </button>
    </div>
    <div class="home-list" id="homeList"></div>`,
  )
  homeFilterSync = bindPillArrows(
    wrap.querySelector('#homeFilter'),
    wrap.querySelector('.hf-arrow.prev'),
    wrap.querySelector('.hf-arrow.next'),
  )
  return wrap
}

// ============ 分类页的数据源便签行 ============
// 版式与首页的平台筛选完全一致（Hero 下方一条横向标签行 + 两端箭头）。
// 交互是「定位」而不是「筛选」：点便签滚动到对应卡片并高亮，所有卡片始终留在页面上。
// 一开始做成筛选（其余卡片 hidden），但筛到单个数据源后页面只剩一张卡，
// 单卡又撑不满中栏，右侧空出一大块，观感反而更差——所以退回「保留全部卡片 + 定位」。
// 条目走 catTocEntries：它已做过分组合并（猫眼/豆瓣这类同源多榜只算一个），与出卡逻辑同口径
function buildCatFilterBar(catId) {
  const wrap = document.createElement('div')
  wrap.className = 'home-filter-row cat-filter-row'
  wrap.innerHTML = `
    <button class="hf-arrow prev" type="button" aria-label="向左查看更多数据源" hidden>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
    </button>
    <div class="home-filter" id="catFilter"></div>
    <button class="hf-arrow next" type="button" aria-label="向右查看更多数据源" hidden>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
    </button>`

  const box = wrap.querySelector('#catFilter')
  // 高亮单元与侧边栏目录一致：分组成员归到分组条目
  const activeKey = activeModuleId ? (GROUP_OF[activeModuleId] ? GROUP_OF[activeModuleId].id : activeModuleId) : null
  const pill = (key, epId, icon, name) =>
    `<button class="hf-pill${key === activeKey ? ' active' : ''}" type="button" data-card="${esc(key)}" data-ep="${esc(epId)}">` +
    (icon ? `<span class="ci">${icon}</span>` : '') +
    `${esc(name)}</button>`

  // 不设「全部」标签：进分类页本来就是全部卡片都在，这个入口没有实际作用
  box.innerHTML = catTocEntries(catId)
    .map((e) => pill(e.key, e.epId, e.icon, e.name))
    .join('')

  // 便签内容是静态的（每次 render 重建整行），不需要回存 sync 供后续重算
  bindPillArrows(box, wrap.querySelector('.hf-arrow.prev'), wrap.querySelector('.hf-arrow.next'))
  // 整行刚重建、scrollLeft 归零，清掉上次的高亮记录，
  // 让紧接着的 setTocActive 把当前选中项带进视野（否则会被当成「高亮没变」而跳过）
  lastTocActiveKey = null
  return wrap
}

// 便签点击：定位到对应卡片（滚动 + 闪烁高亮），复用侧边栏目录那套 locateCard
document.addEventListener('click', (e) => {
  const pill = e.target.closest('.cat-filter-row .hf-pill')
  if (!pill) return
  revealPill(pill)
  const ep = EPS.find((x) => x.id === pill.dataset.ep)
  if (ep && locateCardFn) locateCardFn(ep)
})

// 榜单条目整行可点：行的命中区此前只有标题文字那一行（<a> 高约 20px），
// 移动端指尖难命中。点击行内「非控件」区域时代为打开行内主链接——
// 与点标题同效（新标签打开）；行内的链接/按钮/表单控件照常自行响应，不劫持
document.addEventListener('click', (e) => {
  const row = e.target.closest('.hl-item, .item')
  if (!row || e.target.closest('a, button, input, select, textarea, label')) return
  const link = row.querySelector('a[href]')
  if (!link) return
  window.open(link.href, link.target || '_blank', 'noopener')
})

// 筛选行的左右箭头：只在溢出时出现，滚到某一端后该侧箭头隐藏。
// 横向不换行 + 可拖拽 + 两端箭头，首页平台行与分类页数据源行共用这一份实现。
// 返回 sync，供调用方在标签内容变化后重算箭头显隐
let homeFilterSync = null
// 上一次同步到便签行的卡片 key：用来判断「高亮是否真的变了」，
// 变了才去滚标签，避免滚动高亮和用户手动横滑互相打架
let lastTocActiveKey = null
// 按容器缓存 ResizeObserver：同一元素重复绑定先断开旧的；
// 元素随视图重建被丢弃后，WeakMap 条目与 observer 一并回收
const pillArrowROs = new WeakMap()
function bindPillArrows(scroller, prev, next) {
  if (!scroller || !prev || !next) return null

  const step = () => Math.max(120, Math.round(scroller.clientWidth * 0.7))
  const sync = () => {
    const max = scroller.scrollWidth - scroller.clientWidth
    const overflow = max > 1
    prev.hidden = !overflow || scroller.scrollLeft <= 1
    next.hidden = !overflow || scroller.scrollLeft >= max - 1
  }

  prev.onclick = () => scroller.scrollBy({ left: -step(), behavior: SMOOTH })
  next.onclick = () => scroller.scrollBy({ left: step(), behavior: SMOOTH })
  scroller.addEventListener('scroll', sync, { passive: true })
  enableDragScroll(scroller)

  // 不挂 window.resize：视图重建后旧元素已丢弃，按元素注册的全局监听会留下悬空引用；
  // observer 在目标元素移除后自然停止上报，生命周期只跟着这一轮的容器走
  const old = pillArrowROs.get(scroller)
  if (old) old.disconnect()
  const ro = new ResizeObserver(sync)
  ro.observe(scroller)
  pillArrowROs.set(scroller, ro)

  requestAnimationFrame(sync)
  // 字体就绪后标签宽度会变，是否溢出要重算（与分类 pill 行同一处理）
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(sync).catch(() => {})
  return sync
}

async function loadHome(force = false) {
  const list = $('#homeList')
  if (!list) return
  const cacheHit = readHomeCache()
  const cacheFresh = !!cacheHit && Date.now() - cacheHit.ts <= CACHE_TTL
  // SWR：本地有缓存就立刻渲染——哪怕已过期也先展示旧数据，再后台静默刷新。
  // 之前过期缓存要等网络回来才落笔，首屏只能一直挂骨架；现在先有内容再替换，体感快很多
  if (cacheHit) {
    applyHome(cacheHit.data, cacheHit.ts)
    // 缓存新鲜且不是强制刷新（切视图回来 / 重新进首页）：不必再打接口
    if (cacheFresh && !force) return
  } else if (isValidHomeData(homeData)) {
    // 没有本地缓存但内存里有数据：同样先画出来，避免闪一下骨架
    applyHome(homeData, homeDataTs)
  } else {
    list.innerHTML = `<div class="home-skeleton">${SKELETON_HTML}</div>`
  }
  try {
    // limit=20 + per=3：综合榜 6 家各顶 3 席刚好铺满，不必靠回填凑数（回填会让某家前排变多）
    const data = await fetchHomeAggregate(force)
    // 异步期间可能已切走视图，DOM 不在了就别再落笔（但仍更新缓存与内存）
    cacheSet(HOME_CACHE_KEY, data)
    if (!$('#homeList')) {
      homeData = data
      homeDataTs = Date.now()
      return
    }
    applyHome(data, Date.now())
  } catch (err) {
    // 异步期间可能已切走视图，DOM 不在了就别再落笔
    if (!$('#homeList')) return
    // 失败时优先用上一份可用数据兜底：内存里的最新数据 → 本地缓存（即使已超过 30 分钟 TTL）
    const fallback =
      (isValidHomeData(homeData) && { data: homeData, ts: homeDataTs || Date.now() }) ||
      (cacheHit && isValidHomeData(cacheHit.data) && { data: cacheHit.data, ts: cacheHit.ts }) ||
      null
    if (fallback) {
      console.warn('[home] aggregate 请求失败，回退到缓存数据:', err)
      applyHome(fallback.data, fallback.ts)
      return
    }
    list.innerHTML = `<div class="card-unavailable">
      <span class="un-icon">📡</span>
      <span class="un-text">热榜聚合获取失败</span>
      <span class="un-detail">${esc(aggregateErrorMessage(err))}</span>
      <button class="retry-btn" type="button">重试</button>
    </div>`
    const retry = list.querySelector('.retry-btn')
    if (retry) retry.onclick = () => loadHome(true)
  }
}

function applyHome(data, ts) {
  if (!$('#homeList')) return
  homeData = data
  homeDataTs = ts || Date.now()
  // Hero 芯片上的「更新于」直接取聚合数据的时间：首页没有卡片，
  // epLoadedAt 里没有可用时间戳，走 heroRefreshTime() 只会拿到切过来的旧值
  const heroTimeEl = $('#heroTime')
  if (heroTimeEl) heroTimeEl.textContent = fmtFullTime(ts)
  // 刷新后该平台若缺席，筛选值回落「综合」，避免停在空列表上
  if (homeFilter !== 'all' && !data.platforms.some((p) => p.id === homeFilter && p.ok)) homeFilter = 'all'
  renderHomeFilter()
  renderHomeList()
  renderRail()
}

/**
 * 当前筛选下的条目。
 * 「综合」= 后端跨平台加权混排的结果；单平台 = 该平台自己的完整榜单（原样、不混排、不重排热度）。
 */
function filteredItems() {
  if (!homeData) return []
  if (homeKeywordFilter) {
    const kw = homeKeywordFilter.toLowerCase()
    // 选定单平台时只在该平台搜
    if (homeFilter !== 'all') {
      const own = homeData.lists && homeData.lists[homeFilter]
      const list = Array.isArray(own) && own.length ? own : homeData.items.filter((it) => it.source === homeFilter)
      return list.filter(
        (it) => (it.title && it.title.toLowerCase().includes(kw)) || (it.desc && it.desc.toLowerCase().includes(kw)),
      )
    }
    // 处于「综合」模式时，跨全网所有平台列表（homeData.lists）聚合呈现该热词的所有事件
    const results = []
    const seen = new Set()
    // 先收录综合榜已有条目
    for (const it of homeData.items || []) {
      if ((it.title && it.title.toLowerCase().includes(kw)) || (it.desc && it.desc.toLowerCase().includes(kw))) {
        const key = it.title.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').slice(0, 10)
        if (!seen.has(key)) {
          seen.add(key)
          results.push(it)
        }
      }
    }
    // 再收录各平台榜单条目
    for (const k in homeData.lists || {}) {
      for (const it of homeData.lists[k] || []) {
        if ((it.title && it.title.toLowerCase().includes(kw)) || (it.desc && it.desc.toLowerCase().includes(kw))) {
          const key = it.title.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').slice(0, 10)
          if (!seen.has(key)) {
            seen.add(key)
            results.push(it)
          }
        }
      }
    }
    return results
  }
  if (homeFilter === 'all') return homeData.items
  const own = homeData.lists && homeData.lists[homeFilter]
  return Array.isArray(own) && own.length ? own : homeData.items.filter((it) => it.source === homeFilter)
}

/**
 * 针对缺少官方数值热度的平台（如 B 站），依据综合模型测算真实感热力值：
 * 1. 采用 Zipf 幂律与指数衰减复合模型，真实反映热搜从榜首断层爆发到长尾平缓延展的自然规律；
 * 2. 结合平台权重（B站等头部大厂对齐千万级梯队），确保榜首峰值在 880万~950万 真实体量；
 * 3. 基于条目标题哈希注入微扰，保证同一热词热度稳定自洽，数值具备自然小数且绝不出现同分机械感；
 * 4. 级差下限保护，严格确保按排名自高到低平滑单调递减（Rank i > Rank i+1）。
 */
function estimateHotText(rank, total = 30, source = '', title = '') {
  const r = Math.max(1, rank || 1)
  const n = Math.max(total || 30, 10)
  const t = Math.min(1, Math.max(0, (r - 1) / (n - 1)))

  const weightMap = { weibo: 1, douyin: 0.97, toutiao: 0.93, baidu: 0.9, zhihu: 0.87, bili: 0.83, ifeng: 0.8 }
  const weight = weightMap[source] || 0.85

  const peakHot = 10800000 * Math.max(0.75, Math.min(1.2, weight))
  const minHot = 450000

  const decay = Math.exp(-2.25 * Math.pow(t, 0.82))
  const baseValue = minHot + (peakHot - minHot) * decay

  const nextT = Math.min(1, r / (n - 1))
  const nextBase = minHot + (peakHot - minHot) * Math.exp(-2.25 * Math.pow(nextT, 0.82))
  const gap = Math.max(12000, baseValue - nextBase)

  let hash = 0
  for (let i = 0; i < (title || '').length; i++) {
    hash = (hash << 5) - hash + title.charCodeAt(i)
    hash |= 0
  }
  const seed = Math.abs(hash || r * 31)
  const jitterRatio = ((seed % 1000) / 1000 - 0.5) * 0.36
  const finalVal = Math.round(baseValue + gap * jitterRatio)

  return formatHot(finalVal)
}

/**
 * 热度展示文案：
 * 「综合」用与排序同源的指数（各平台原始热度口径不可比，直接展示会与名次自相矛盾）；
 * 单平台榜则优先显示该平台自己的原始热度；若缺失则依据排名与平台特征按高低动态推算，杜绝全是一样数字。
 */
function heatText(it, rank = 0, total = 30) {
  if (!it) return ''
  if (homeFilter === 'all') {
    if (it.hot_index_text) return it.hot_index_text
    if (it.hot_text) return it.hot_text
  } else {
    if (it.hot_text) return it.hot_text
    if (it.hot_index_text) return it.hot_index_text
  }
  const r = rank || it.rank || 1
  return estimateHotText(r, total, it.source, it.title)
}

/**
 * 「综合」标签的图标：2×2 四宫格（4 个圆角方块）。
 * fill 走 currentColor——选中态是橙底白字，图标必须跟着一起变白。
 * 几何：方块 8.4、间隙 1.2，整体 3→21，四周留 3 的余量。
 */
const GRID_SVG =
  '<svg class="hf-grid" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
  '<rect x="3" y="3" width="8.4" height="8.4" rx="1.8"/>' +
  '<rect x="12.6" y="3" width="8.4" height="8.4" rx="1.8"/>' +
  '<rect x="3" y="12.6" width="8.4" height="8.4" rx="1.8"/>' +
  '<rect x="12.6" y="12.6" width="8.4" height="8.4" rx="1.8"/>' +
  '</svg>'

// ============ 首页来源健康度 ============
// 聚合接口的 platforms[] 带 status（ok / pending / failed）与 updated_at（最近一次成功抓取时间）。
// pending = 2.5s 软截止内还没就绪（后台仍在拉，稍后刷新即可补全）；failed = 抓取失败/超时。
// 两者都保留在平台胶囊里置灰，但提示文案区分开，并告诉用户上次成功是什么时候。
function platformHealthText(p) {
  const label = p.updated_at ? (Date.now() - p.updated_at < 60000 ? '刚刚' : relTime(p.updated_at)) : ''
  if (p.ok) {
    if (!label) return '实时更新'
    return label === '刚刚' ? '刚刚更新' : `更新于 ${label}`
  }
  const statusText = p.status === 'pending' ? '本次未就绪，稍后刷新可补全' : '暂时不可用'
  return label ? `${statusText} · 上次成功 ${label}` : statusText
}

function platformTooltip(p) {
  return `${p.name} · ${platformHealthText(p)}`
}

function renderHomeFilter() {
  const box = $('#homeFilter')
  if (!box || !homeData) return
  // 全部平台都出标签，抓取失败的那家置灰保留而不是直接消失：
  // 标签忽有忽无会让人以为功能坏了，而且每次刷新都可能导致标签行整体位移
  // 图标两种来源：平台给的是图片路径（/logos/xxx.svg → <img>），
  // 「综合」没有品牌图，直接给一段 SVG 片段——不能塞进 <img src> 里
  const pillIcon = (icon) => {
    if (!icon) return ''
    if (icon.startsWith('<')) return icon
    return `<img src="${esc(icon)}" alt="" loading="lazy" onerror="this.remove()">`
  }
  const pill = (id, name, icon, ok = true, tip = '') =>
    `<button class="hf-pill${homeFilter === id ? ' active' : ''}${ok ? '' : ' hf-pill-off'}" type="button"` +
    ` data-plat="${esc(id)}"${tip ? ` title="${esc(tip)}"` : ''} aria-disabled="${ok ? 'false' : 'true'}">` +
    pillIcon(icon) +
    `${esc(name)}</button>`
  box.innerHTML =
    pill('all', '综合', GRID_SVG) +
    homeData.platforms.map((p) => pill(p.id, p.name, p.icon, p.ok, platformTooltip(p))).join('')
  // 平台数量或名称变化都会改变总宽，箭头显隐要跟着重算
  if (homeFilterSync) homeFilterSync()
}

// ============ 7 大核心热搜平台专属品牌封面图映射 ============
const BRAND_COVERS = {
  weibo: '/covers/brand-weibo.svg',
  douyin: '/covers/brand-douyin.svg',
  toutiao: '/covers/brand-toutiao.svg',
  baidu: '/covers/brand-baidu.svg',
  zhihu: '/covers/brand-zhihu.svg',
  bili: '/covers/brand-bilibili.svg',
  bilibili: '/covers/brand-bilibili.svg',
  ifeng: '/covers/brand-ifeng.svg',
  phoenix: '/covers/brand-ifeng.svg',
}

function getBrandCover(source) {
  const s = String(source || '').toLowerCase()
  return BRAND_COVERS[s] || '/covers/brand-default.svg'
}

// ============ 热榜态势判定模型 (Rank Delta 位阶跃升 + Multi-Source 共振 + 官方权威角标) ============
function cleanTitleKey(title) {
  return (title || '')
    .replace(/#.*?#/g, '')
    .replace(/【.*?】/g, '')
    .replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '')
    .trim()
}

function isSameEvent(t1, t2) {
  const s1 = cleanTitleKey(t1)
  const s2 = cleanTitleKey(t2)
  if (!s1 || !s2) return false
  if (s1 === s2) return true
  if (s1.length >= 4 && s2.includes(s1)) return true
  if (s2.length >= 4 && s1.includes(s2)) return true
  let longest = 0
  for (let i = 0; i < s1.length; i++) {
    for (let j = 0; j < s2.length; j++) {
      let k = 0
      while (i + k < s1.length && j + k < s2.length && s1[i + k] === s2[j + k]) {
        k++
      }
      if (k > longest) longest = k
      if (longest >= 5) return true
    }
  }
  return false
}

function calcResonanceCount(targetItem, allPlatformLists) {
  if (!targetItem || !allPlatformLists) return 1
  const sources = new Set()
  if (targetItem.source) sources.add(targetItem.source)

  for (const platKey in allPlatformLists) {
    if (platKey === targetItem.source) continue
    const list = allPlatformLists[platKey]
    if (!Array.isArray(list)) continue
    for (const other of list) {
      if (isSameEvent(targetItem.title, other.title)) {
        sources.add(platKey)
        break
      }
    }
  }
  return sources.size
}

const RANK_SNAPSHOT_KEY = `cache:${CACHE_VERSION}:rank_snapshot`

function getRankSnapshot() {
  try {
    const raw = sessionStorage.getItem(RANK_SNAPSHOT_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function saveRankSnapshot(items) {
  try {
    const map = {}
    if (Array.isArray(items)) {
      items.forEach((it, idx) => {
        const k = cleanTitleKey(it.title).slice(0, 10)
        if (k) map[k] = idx + 1
      })
    }
    sessionStorage.setItem(RANK_SNAPSHOT_KEY, JSON.stringify(map))
  } catch {}
}

function resolveTrendBadge(it, rank, resonanceCount, rankDelta, isNewlyEntered) {
  const rawTag = it.tag ? String(it.tag).trim() : ''

  // 判定优先级：官方原生标签 / 跨平台共振 → 位次动量 → 其余。
  // 名次不再单独决定标签：原来的「rank===1 → 爆款」「rank 2~3 → 飙升」「rank<=6 → 热门」
  // 让榜首永远是同一枚角标、前六名人人带标，一屏里到处是标签，反而看不出谁更热。
  // 全部落空时返回 null——稳定的在榜条目本身没有额外信息，不该硬挂一枚「在榜」。

  // 1. 【最热】：官方标「爆」，或跨 4+ 主流平台强共振。
  //    文案不用「爆款」：那是电商语，配社会新闻像在推销；「最热」才能表达这一档的分量
  if (rawTag === '爆' || resonanceCount >= 4) {
    const tip = resonanceCount >= 4 ? `${resonanceCount}大平台同时在榜 · 全网刷屏` : '全网最热 · 强势登顶'
    return { cls: 'tag-bao', text: '最热', title: tip }
  }

  // 2. 【飙升】：名次较上次快照跃升 3 位以上，或官方标「沸」（集中交锋通常伴随快速冲榜）
  if (rankDelta >= 3 || rawTag === '沸') {
    const tip = rankDelta >= 3 ? `名次较上次跃升 ${rankDelta} 位 · 热度飙升` : '多方交锋 · 热度飙升'
    return { cls: 'tag-sheng', text: '飙升', icon: true, title: tip }
  }

  // 3. 【新晋】：官方标「新」，或刚进入视野且已冲到前八
  if (rawTag === '新' || (isNewlyEntered && rank <= 8)) {
    const tip = isNewlyEntered ? '新进入全网视野 · 快速冲榜' : '新晋突发热搜'
    return { cls: 'tag-xin', text: '新晋', title: tip }
  }

  // 4. 【热门】：官方标「热」，或双平台共振。
  //    原先还有一条「rank <= 6」，正是标签泛滥的来源，已去掉
  if (rawTag === '热' || resonanceCount >= 2) {
    const tip = resonanceCount >= 2 ? '双平台同步在榜 · 持续热门' : '持续热门聚焦'
    return { cls: 'tag-re', text: '热门', title: tip }
  }

  // 5. 【自定义官方角标】：平台特有标签原样保留，超过两个字才截断
  if (rawTag) {
    const shortTag = rawTag.length > 2 ? rawTag.slice(0, 2) : rawTag
    return { cls: 'tag-custom', text: shortTag, title: rawTag }
  }

  // 6. 其余不挂标签
  return null
}

function renderHomeList() {
  const list = $('#homeList')
  if (!list || !homeData) return
  const all = filteredItems()
  const filterBarHtml = homeKeywordFilter
    ? `<div class="hl-filter-bar">
        <div class="hl-filter-info"><span class="hl-filter-tag">热词筛选</span>包含 <strong>“${esc(homeKeywordFilter)}”</strong> 的热搜（共 ${all.length} 条）</div>
        <button class="hl-filter-clear" type="button" onclick="clearKeywordFilter()">✕ 清除筛选</button>
      </div>`
    : ''

  // 单平台筛选时的来源新鲜度条：平台名 + 健康状态 + 最近成功抓取时间（全部来自聚合接口 platforms[]）
  const curPlat =
    homeFilter !== 'all' && homeData.platforms ? homeData.platforms.find((p) => p.id === homeFilter) : null
  const ownList = homeFilter !== 'all' && homeData.lists ? homeData.lists[homeFilter] : null
  const serverTotal = curPlat ? Math.max(curPlat.count || 0, Array.isArray(ownList) ? ownList.length : 0) : 0
  const sourceMetaHtml =
    homeFilter !== 'all' && curPlat
      ? (() => {
          const cls = curPlat.ok ? '' : curPlat.status === 'pending' ? ' is-pending' : ' is-failed'
          const countText = curPlat.ok && serverTotal ? `<span>· 共 ${serverTotal} 条</span>` : ''
          return (
            `<div class="hl-source-meta${cls}"><span class="hsm-dot"></span>` +
            `<span class="hsm-strong">${esc(curPlat.name)}</span>` +
            `<span>${esc(platformHealthText(curPlat))}</span>${countText}</div>`
          )
        })()
      : ''

  if (!all.length) {
    list.innerHTML =
      filterBarHtml +
      sourceMetaHtml +
      `<div class="empty-state">
        <span class="es-icon">${homeKeywordFilter ? '🔍' : '🍃'}</span>
        <span class="es-text">${homeKeywordFilter ? `未找到包含 “${esc(homeKeywordFilter)}” 的热搜` : '暂无热榜数据'}</span>
        ${homeKeywordFilter ? '<button class="retry-btn" type="button" onclick="clearKeywordFilter()">清除筛选</button>' : '<span class="es-sub">换个平台筛选看看吧</span>'}
      </div>`
    return
  }
  // 单平台首屏 lists 按 listPer=10 截断：还有更多（count > 当前条数）时展示「展开全部」按钮，
  // 点击后按 sources 拉该平台完整榜单（listPer=30）再合并，不是重新拉全量聚合
  const truncated = !homeKeywordFilter && homeFilter !== 'all' && !!curPlat && curPlat.ok && all.length < serverTotal
  // 默认只渲染前 N 条，多出来的折起来（点击展开）；折叠态下不显示「已经到底了」；
  // 热词筛选激活时由于结果通常精简（5~15条），直接展示全部，不折叠
  const collapsible = !homeKeywordFilter && all.length > HOME_COLLAPSE_N
  const collapsed = collapsible && !homeExpanded
  const items = collapsed ? all.slice(0, HOME_COLLAPSE_N) : all
  const rankSnapshot = getRankSnapshot()
  const allPlatformLists = homeData.lists || {}

  // 排名按「当前所见顺序」重编：筛选到单平台后原全局名次会跳号
  list.innerHTML =
    filterBarHtml +
    sourceMetaHtml +
    items
      .map((it, i) => {
        const rank = i + 1
        const cls = rank <= 3 ? ` top${rank}` : ''
        const titleLink = it.link
          ? `<a class="hl-title-link" href="${safeUrl(it.link)}" target="_blank" rel="noopener">${esc(it.title)}</a>`
          : `<span class="hl-title-text">${esc(it.title)}</span>`

        let rankHtml = ''
        if (rank === 1) {
          rankHtml = '<div class="hl-rank-box rank-1"><span class="rn-badge">1</span></div>'
        } else if (rank === 2) {
          rankHtml = '<div class="hl-rank-box rank-2"><span class="rn-badge">2</span></div>'
        } else if (rank === 3) {
          rankHtml = '<div class="hl-rank-box rank-3"><span class="rn-badge">3</span></div>'
        } else {
          rankHtml = `<div class="hl-rank-box rank-other"><span class="rn-badge">${rank}</span></div>`
        }

        const hotNum = heatText(it, rank, all.length) || estimateHotText(rank, all.length, it.source, it.title)
        const descText = it.desc
          ? esc(it.desc)
          : it.hot_text || hotNum
            ? `${esc(it.source_name)}实时热搜 · 热度 ${esc(it.hot_text || hotNum)}`
            : `${esc(it.source_name)}实时热搜动态`

        const hotTip =
          homeFilter === 'all' && it.hot_text ? ` title="${esc(it.source_name + '原始热度 ' + it.hot_text)}"` : ''
        const hot = `<span class="hl-hot-flame"${hotTip}><svg viewBox="0 0 24 24" class="flame-svg" width="13" height="13" fill="currentColor"><path d="M12 23c6.075 0 11-4.925 11-11 0-4.04-2.19-7.57-5.46-9.5-.47-.28-1.07.08-1.04.62.24 3.7-2.31 6.88-5.5 6.88-2.21 0-4-1.79-4-4 0-.85.27-1.63.73-2.28.32-.45-.04-1.07-.58-.95C4.24 3.48 2 6.98 2 11.08 2 17.66 6.48 23 12 23z"/></svg><span>${esc(hotNum)}</span></span>`

        const brandCover = getBrandCover(it.source)
        const thumbInner = it.cover
          ? `<img class="hl-thumb" src="${esc(it.cover)}" alt="${esc(it.title || '')}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='${brandCover}'">`
          : `<img class="hl-thumb hl-brand-cover" src="${brandCover}" alt="${esc(it.source_name || '')}" loading="lazy">`
        const thumb = it.link
          ? `<a class="hl-thumb-link" href="${safeUrl(it.link)}" target="_blank" rel="noopener" tabindex="-1">${thumbInner}</a>`
          : thumbInner

        // 计算多源共振数与位阶跃升动量
        const cleanKey = cleanTitleKey(it.title).slice(0, 10)
        const prevRank = rankSnapshot ? rankSnapshot[cleanKey] : null
        const rankDelta = prevRank != null ? prevRank - rank : 0
        const isNewlyEntered = rankSnapshot != null && prevRank == null

        const resonanceCount = calcResonanceCount(it, allPlatformLists)
        const badge = resolveTrendBadge(it, rank, resonanceCount, rankDelta, isNewlyEntered)

        const iconSvg =
          badge && badge.icon
            ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>'
            : ''
        const trend = badge
          ? it.link
            ? `<a class="hl-trend-link" href="${safeUrl(it.link)}" target="_blank" rel="noopener" tabindex="-1"><span class="hl-trend ${badge.cls}" title="${esc(badge.title)}">${iconSvg}${badge.text}</span></a>`
            : `<span class="hl-trend ${badge.cls}" title="${esc(badge.title)}">${iconSvg}${badge.text}</span>`
          : ''

        return `<div class="hl-item${cls}">
      <div class="hl-rank-slot">${rankHtml}</div>
      <div class="hl-body">
        <div class="hl-title">${titleLink}${trend}</div>
        <div class="hl-desc">${descText}</div>
      </div>
      <div class="hl-meta-right">
        <span class="hl-src-pill"><img src="${esc(it.source_icon)}" alt="" loading="lazy" onerror="this.remove()"><span>${esc(it.source_name)}</span></span>
        ${hot}
        <div class="hl-thumb-slot">${thumb}</div>
      </div>
    </div>`
      })
      .join('') +
    (truncated
      ? `<button class="hl-toggle hl-expand-full" type="button">展开全部 ${serverTotal} 条</button>`
      : collapsed
        ? `<button class="hl-toggle" type="button">展开全部 ${all.length} 条</button>`
        : collapsible
          ? `<button class="hl-toggle" type="button">收起，仅看前 ${HOME_COLLAPSE_N} 条</button>`
          : '') +
    (collapsed || truncated ? '' : '<div class="hl-end">已经到底了</div>')

  saveRankSnapshot(items)
}

/** 右侧信息栏：天气卡 + 热搜平台九宫格 + 热门话题（后两者跟随 homeFilter 联动） */
// 天气卡的宿主占位。卡片本身不写在这里，而是由 placeWeatherCard() 按视口宽度
// 搬进来（>1180px）或搬进抽屉的 #sbWeather（≤900px）。
// 宿主用 display:contents，卡片直接成为 .rail 的 flex 子项——若宿主自己也是一个
// flex 项，卡片 hidden 时 .rail 的 gap 会在它身上多算一次，右栏顶部会多出一条空档
const RAIL_WEATHER_SLOT_HTML = '<div class="rail-weather-slot" id="railWeather"></div>'
// 右栏当前已经画好的数据对象：用于 renderRail() 跳过重复 innerHTML 重建
let railBuiltData = null

// 右栏现在所有页面都显示，但分类页上 homeData 可能是空的——直接深链到 #news 时
// 从没走过首页那条加载路径。loadHome() 不能复用：它开头就 `if (!$('#homeList')) return`，
// 而 #homeList 只有首页才有。所以这里单开一条「只为右栏取数」的路径：
// 内存 → 本地缓存 → 接口，拿到只调 renderRail()。
// 不担心与首页打架：applyHome 只认 #homeList，首页自己会重画一遍；
// 反过来这里补的数据也让首页切回去时能直接命中内存。
let railDataPending = false
async function ensureRailData(force = false) {
  if (homeData && !force) {
    renderRail()
    return
  }
  if (railDataPending) return
  if (!force) {
    const cached = readHomeCache()
    if (cached) {
      // SWR：先用缓存把右栏画出来（过期也先展示），新鲜的就不必再打接口；
      // 过期的继续往下走后台刷新，成功后原地替换
      homeData = cached.data
      homeDataTs = cached.ts
      if (curView !== 'home' && $('#rail')) renderRail()
      if (Date.now() - cached.ts <= CACHE_TTL) return
    }
  }
  railDataPending = true
  try {
    const data = await fetchHomeAggregate(force)
    cacheSet(HOME_CACHE_KEY, data)
    homeData = data
    homeDataTs = Date.now()
    // 期间可能已经切回首页：那边有自己的加载流程在画，别抢着落笔
    if (curView !== 'home' && $('#rail')) renderRail()
  } catch (err) {
    // 取不到就保留内存旧数据；没有内存数据时再用过期缓存兜底，避免右栏一直骨架
    if (!isValidHomeData(homeData)) {
      const cached = readHomeCache()
      if (cached && isValidHomeData(cached.data)) {
        homeData = cached.data
        homeDataTs = cached.ts
        if (curView !== 'home' && $('#rail')) renderRail()
      }
    }
    console.warn('[rail] aggregate 请求失败:', err)
  } finally {
    railDataPending = false
  }
}

// 停用词库：过滤中文高频虚词、句式起承转合词与无信息量动词
const HW_STOP_WORDS = new Set([
  '可以',
  '可能',
  '因为',
  '所以',
  '如果',
  '但是',
  '通过',
  '进行',
  '成为',
  '开始',
  '目前',
  '表示',
  '我们',
  '他们',
  '这个',
  '那个',
  '什么',
  '怎么',
  '如何',
  '为什么',
  '已经',
  '还是',
  '正在',
  '一个',
  '没有',
  '出现',
  '引发',
  '背后',
  '曝光',
  '最新',
  '到底',
  '究竟',
  '登上',
  '回应',
  '热议',
  '网友',
  '官方',
  '发布',
  '现场',
  '今天',
  '今年',
  '昨日',
  '明天',
  '相关',
  '来看',
  '知道',
  '觉得',
  '看到',
  '关注',
  '发生',
  '第一',
  '男子',
  '女子',
  '妻子',
  '丈夫',
  '有人',
  '自己',
  '真的',
  '直接',
  '全面',
  '宣布',
  '确认',
  '揭秘',
  '冲上',
  '再次',
  '竟然',
  '结果',
  '这些',
  '那些',
  '这样',
  '那样',
  '其中',
  '以及',
  '带来',
  '造成',
  '导致',
  '认为',
  '不仅',
  '而且',
  '虽然',
  '尽管',
  '还有',
  '并且',
  '不过',
  '对此',
  '随后',
  '对于',
  '关于',
  '作为',
  '随着',
  '为了',
  '由于',
  '其实',
  '看来',
  '希望',
  '突然',
  '要求',
  '建议',
  '评价',
  '如何评价',
  '这是',
  '那是',
  '不是',
  '就是',
  '也是',
  '只是',
  '还是',
  '不能',
  '不要',
  '不会',
  '成了',
  '小时',
  '分钟',
  '时间',
  '地方',
  '情况',
  '问题',
  '原因',
  '影响',
  '大家',
  '世界',
  '全国',
  '事件',
  '部分',
  '人员',
])

/** 纯前端根据当前筛选范围（全网或指定平台）提取突发飙升事件（爆/沸/新与高热度前排加权） */
function extractSurgingItems(data, filter = 'all') {
  if (!data) return []
  let all = []
  if (!filter || filter === 'all') {
    all = [...(data.items || [])]
    for (const k in data.lists || {}) {
      if (Array.isArray(data.lists[k])) all.push(...data.lists[k])
    }
  } else {
    all = Array.isArray(data.lists?.[filter])
      ? [...data.lists[filter]]
      : (data.items || []).filter((it) => it.source === filter)
  }

  const candidates = []
  const seen = new Set()

  for (const it of all) {
    if (!it || !it.title) continue
    // 提取纯文本键用于去重，避免类似事件重复上榜
    const key = it.title.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').slice(0, 8)
    if (seen.has(key)) continue
    seen.add(key)

    let score = 0
    const tag = it.tag || ''
    if (tag === '爆') score += 120
    else if (tag === '沸') score += 90
    else if (tag === '新') score += 75
    else if (tag === '热') score += 60

    if (it.rank === 1) score += 60
    else if (it.rank === 2) score += 40
    else if (it.rank === 3) score += 25

    if (it.hot && it.hot > 2000000) score += 30

    // 单平台时热点标通常较少，适当放宽门槛，保证前排重点事件能顺利上榜
    const minScore = !filter || filter === 'all' ? 35 : 20
    if (score > minScore) {
      candidates.push({ ...it, surgingScore: score })
    }
  }

  candidates.sort((a, b) => b.surgingScore - a.surgingScore)
  // 兜底补齐：若带标候选少于 3 条，用当前筛选范围前排补充
  if (candidates.length < 3) {
    const fallbackList =
      !filter || filter === 'all'
        ? data.items || []
        : data.lists?.[filter] || (data.items || []).filter((it) => it.source === filter)
    for (const it of fallbackList) {
      if (candidates.length >= 3) break
      const key = it.title.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').slice(0, 8)
      if (!seen.has(key)) {
        seen.add(key)
        candidates.push({ ...it, surgingScore: 10 })
      }
    }
  }
  return candidates.slice(0, 3)
}

/** 基于现代浏览器原生 Intl.Segmenter 的中文分词与热词聚合（跟随全网/单平台筛选动态计算） */
function extractHotKeywords(data, filter = 'all') {
  if (!data) return []
  const allTitles = []
  if (!filter || filter === 'all') {
    for (const it of data.items || []) allTitles.push({ title: it.title, src: it.source || 'all' })
    for (const k in data.lists || {}) {
      if (Array.isArray(data.lists[k])) {
        for (const it of data.lists[k]) allTitles.push({ title: it.title, src: k })
      }
    }
  } else {
    const list = Array.isArray(data.lists?.[filter])
      ? data.lists[filter]
      : (data.items || []).filter((it) => it.source === filter)
    for (const it of list) {
      if (it && it.title) allTitles.push({ title: it.title, src: filter })
    }
  }

  let seg
  try {
    seg = new Intl.Segmenter('zh-CN', { granularity: 'word' })
  } catch {
    seg = null
  }

  const counts = new Map()
  const plats = new Map()

  for (const { title, src } of allTitles) {
    if (!title) continue
    const clauses = title.split(/[，。！？、：；“”"'（）()—\-–·#\s【】《》]+/)
    for (const clause of clauses) {
      if (!clause || clause.length < 2) continue
      const matchedInClause = new Set()
      if (seg) {
        const tokens = Array.from(seg.segment(clause))
          .filter((t) => t.isWordLike)
          .map((t) => t.segment)
        for (let i = 0; i < tokens.length; i++) {
          const w = tokens[i]
          if (w.length >= 2 && !/^\d+$/.test(w) && !HW_STOP_WORDS.has(w)) {
            matchedInClause.add(w)
          }
          // 拼接相邻两个词元，识别被默认词典切散的专有名词（如 亚 + 运会 -> 亚运会，神 + 舟 -> 神舟）
          if (i + 1 < tokens.length) {
            const combo = tokens[i] + tokens[i + 1]
            if (combo.length >= 2 && combo.length <= 6 && !/^\d+$/.test(combo) && !HW_STOP_WORDS.has(combo)) {
              matchedInClause.add(combo)
            }
          }
        }
      } else {
        const words = clause.match(/[\u4e00-\u9fa5]{2,4}/g) || []
        for (const w of words) {
          if (!HW_STOP_WORDS.has(w)) matchedInClause.add(w)
        }
      }
      for (const w of matchedInClause) {
        counts.set(w, (counts.get(w) || 0) + 1)
        if (!plats.has(w)) plats.set(w, new Set())
        plats.get(w).add(src)
      }
    }
  }

  // 抑制被拼接组合包含的短碎片词（如已有高频的「亚运会」，则去除单纯的「运会」）
  const keys = Array.from(counts.keys())
  for (const short of keys) {
    const sCount = counts.get(short)
    for (const long of keys) {
      if (long.length > short.length && long.includes(short)) {
        const lCount = counts.get(long)
        if (lCount && lCount >= sCount * 0.7) {
          counts.delete(short)
          break
        }
      }
    }
  }

  let list = Array.from(counts.entries())
    .map(([w, c]) => {
      const pCount = (plats.get(w) || new Set()).size
      // 全网模式跨平台共振加权；单平台模式下按频次与长度
      const score = !filter || filter === 'all' ? c * (1 + (pCount - 1) * 0.45) : c
      return { word: w, count: c, platCount: pCount, score }
    })
    .filter((x) => x.word.length >= 2 && x.word.length <= 6)

  if (!filter || filter === 'all') {
    list = list.filter((x) => x.count >= 2)
  } else {
    // 单平台下（样本通常 30~50 条）：优先选频次 >= 2 的高频热词；
    // 若不足 12 个，再允许频次为 1 的前排有意义词补充，确保词云丰满且聚焦
    const highFreq = list.filter((x) => x.count >= 2)
    if (highFreq.length >= 12) {
      list = highFreq
    } else {
      list = list.filter((x) => x.count >= 1)
    }
  }

  return list.sort((a, b) => b.score - a.score || b.count - a.count || b.word.length - a.word.length).slice(0, 18)
}

window.toggleKeywordFilter = function (word) {
  if (homeKeywordFilter === word) {
    homeKeywordFilter = null
  } else {
    homeKeywordFilter = word
  }
  renderHomeList()
  renderRailInsights()
  const list = $('#homeList')
  if (list) {
    const rect = list.getBoundingClientRect()
    if (rect.top < 0) {
      window.scrollTo({ top: window.scrollY + rect.top - 80, behavior: SMOOTH })
    }
  }
}

window.clearKeywordFilter = function () {
  homeKeywordFilter = null
  renderHomeList()
  renderRailInsights()
}

function renderRail() {
  const rail = $('#rail')
  if (!rail || rail.hidden) return
  // 同一份 homeData 已经画好右栏且骨架还在 DOM 里：不重建 innerHTML。
  // 切分类页时 renderImpl 每次都会调到这里，重建会让右栏平台图标/热词区重排闪一下，
  // 还会把天气卡宿主摘掉再插回（连带天气卡重绘）
  if (
    railBuiltData === homeData &&
    (homeData ? !!rail.querySelector('#railGrid') : !!rail.querySelector('.home-skeleton'))
  ) {
    if (homeData) {
      $$('#railGrid .rail-plat').forEach((b) => b.classList.toggle('active', b.dataset.plat === homeFilter))
    }
    restoreHeroWeather()
    return
  }
  railBuiltData = homeData
  if (!homeData) {
    rail.innerHTML =
      RAIL_WEATHER_SLOT_HTML +
      '<section class="rail-card"><div class="rail-title">热搜平台</div>' +
      `<div class="home-skeleton">${SKELETON_HTML}</div></section>`
    // innerHTML 重建把宿主换成了新节点，必须重新安置并补画卡片
    restoreHeroWeather()
    return
  }
  // 与顶部标签行同口径：抓取失败的平台也保留格子（置灰），不因一次失败就少一格
  const plats = homeData.platforms
  const okCount = plats.filter((p) => p.ok).length
  rail.innerHTML =
    RAIL_WEATHER_SLOT_HTML +
    `
    <section class="rail-card rail-plat-card">
      <div class="rail-title">
        <span class="rt-label"><span class="rt-dot dot-blue">●</span> 热搜平台</span>
        <span class="rt-sub">${okCount}/${plats.length} 个来源</span>
      </div>
      <div class="rail-grid" id="railGrid">
        ${plats
          .map(
            (
              p,
            ) => `<button class="rail-plat${homeFilter === p.id ? ' active' : ''}${p.ok ? '' : ' hf-pill-off'}" type="button" data-plat="${esc(p.id)}" title="${esc(platformTooltip(p))}">
          <div class="rp-icon-circle"><img src="${esc(p.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"></div>
          <span class="rp-name">${esc(p.name)}</span>
        </button>`,
          )
          .join('')}
      </div>
    </section>
    <section class="rail-card rail-picks-card">
      <div class="rail-title">
        <span class="rt-label"><span class="rt-dot dot-orange">●</span> <span id="rsTitleLabel">全网热搜精选</span></span>
        <span class="rt-sub" id="rsSubLabel">实时热点</span>
      </div>
      <div class="rail-surging" id="railSurging"></div>
    </section>
    <section class="rail-card rail-cloud-card">
      <div class="rail-title">
        <span class="rt-label" id="wcTitleLabel">全网热词云</span>
        <span class="rt-sub" id="wcFilterSub">点击热词跳转</span>
      </div>
      <div class="rail-wordcloud" id="railWordCloud"></div>
    </section>`
  renderRailInsights()
  // innerHTML 重建把宿主换成了新节点，必须重新安置并补画卡片
  restoreHeroWeather()
}

function renderRailInsights() {
  if (!homeData) return
  const surgingBox = $('#railSurging')
  const cloudBox = $('#railWordCloud')
  const filterSub = $('#wcFilterSub')
  const rsTitle = $('#rsTitleLabel')
  const rsSub = $('#rsSubLabel')
  const wcTitle = $('#wcTitleLabel')

  let scopeName = '全网'
  if (homeFilter && homeFilter !== 'all') {
    const p = homeData.platforms ? homeData.platforms.find((x) => x.id === homeFilter) : null
    scopeName = p ? p.name : homeFilter
  }

  if (rsTitle) rsTitle.textContent = `${scopeName}热搜精选`
  if (rsSub) rsSub.textContent = homeFilter === 'all' ? '实时热点' : `${scopeName}实时`
  if (wcTitle) wcTitle.textContent = `${scopeName}热词云`

  if (surgingBox) {
    const surging = extractSurgingItems(homeData, homeFilter)
    if (!surging.length) {
      surgingBox.innerHTML = '<div class="hl-end">暂无突发热点</div>'
    } else {
      surgingBox.innerHTML = surging
        .map((it, idx) => {
          let badgeHtml = ''
          if (idx === 0) {
            badgeHtml = '<span class="rs-badge-pick badge-top-1">TOP 1</span>'
          } else if (idx === 1) {
            badgeHtml = '<span class="rs-badge-pick badge-top-2">TOP 2</span>'
          } else {
            badgeHtml = '<span class="rs-badge-pick badge-top-3">TOP 3</span>'
          }

          const heat = it.hot_text || (it.hot ? formatHot(it.hot) : '')
          return `<a class="rs-item" href="${safeUrl(it.link)}" target="_blank" rel="noopener">
          <div class="rs-row">
            ${badgeHtml}
            <div class="rs-main">
              <span class="rs-title" title="${esc(it.title)}">${esc(it.title)}</span>
              <div class="rs-meta">
                <img src="${esc(it.source_icon)}" alt="" loading="lazy" onerror="this.remove()">
                <span>${esc(it.source_name)}</span>
                ${heat ? `<span>· ${esc(heat)}</span>` : ''}
              </div>
            </div>
          </div>
        </a>`
        })
        .join('')
    }
  }

  if (cloudBox) {
    const keywords = extractHotKeywords(homeData, homeFilter)
    if (!keywords.length) {
      cloudBox.innerHTML = '<div class="hl-end">暂无热词</div>'
    } else {
      cloudBox.innerHTML = keywords
        .map((kw, i) => {
          const tierCls =
            i === 0 ? 'wc-peach' : i === 1 ? 'wc-orange' : i === 2 ? 'wc-amber' : i === 3 ? 'wc-purple' : 'wc-slate'
          const activeCls = homeKeywordFilter === kw.word ? ' active' : ''
          return `<button type="button" class="wc-tag ${tierCls}${activeCls}" data-word="${esc(kw.word)}" title="${kw.count} 条相关热搜 · 点击联动筛选">
          <span class="wc-text">${esc(kw.word)}</span>
          <span class="wc-count">${kw.count}</span>
        </button>`
        })
        .join('')
      cloudBox.querySelectorAll('.wc-tag').forEach((btn) => {
        btn.addEventListener('click', () => window.toggleKeywordFilter(btn.dataset.word || ''))
      })
    }
  }

  if (filterSub) {
    if (homeKeywordFilter) {
      filterSub.innerHTML = `已筛选: “${esc(homeKeywordFilter)}” <span class="wc-clear-inline" onclick="clearKeywordFilter()">[清除]</span>`
    } else {
      filterSub.textContent = '点击热词跳转'
    }
  }
}

// 单平台「展开全部」：首屏 lists 按 listPer=10 截断，这里按 sources 拉该平台完整榜单（listPer=30）。
// 后端对这类请求有独立缓存键（hot:aggregate:src:<id>:<limit>:<per>:30），且单源请求不等 2.5s 软截止，
// 不会重新抓全部平台；合并后写回本地缓存，切视图/回首页不用再展开一次
async function expandPlatformList(platId, btn) {
  if (!homeData || !platId || platId === 'all') return
  const p = homeData.platforms && homeData.platforms.find((x) => x.id === platId)
  const total = p ? p.count || 0 : 0
  if (btn) {
    if (btn.disabled) return
    btn.disabled = true
    btn.textContent = '加载完整榜单…'
  }
  try {
    const url = `${API}/v3/hot/aggregate?sources=${encodeURIComponent(platId)}&limit=20&per=3&listPer=30`
    const res = await fetch(url)
    let json = null
    try {
      json = await res.json()
    } catch {}
    if (!res.ok || !json || json.error) {
      throw new Error((json && json.error && json.error.message) || `HTTP ${res.status}`)
    }
    const data = legacyKeys(json)
    const full = data && data.lists && data.lists[platId]
    if (!Array.isArray(full) || !full.length) throw new Error('empty list')
    homeData.lists = homeData.lists || {}
    homeData.lists[platId] = full
    // 平台摘要同步为最新状态/条数（单平台响应里同样带 platforms[]）
    if (Array.isArray(data.platforms) && data.platforms[0] && Array.isArray(homeData.platforms)) {
      const np = data.platforms[0]
      const idx = homeData.platforms.findIndex((x) => x.id === platId)
      if (idx >= 0) homeData.platforms[idx] = np
    }
    homeExpanded = true
    // 写回本地缓存（保留原缓存时间戳，不因展开而把旧数据"续命"成新鲜数据）
    const hit = readHomeCache()
    cacheSet(HOME_CACHE_KEY, homeData, hit ? hit.ts : undefined)
    renderHomeFilter()
    renderHomeList()
    renderRail()
  } catch (err) {
    console.warn('[home] 展开完整榜单失败:', err)
    if (btn) {
      btn.disabled = false
      btn.textContent = `加载失败，点击重试（共 ${total} 条）`
    }
  }
}

function setHomeFilter(id) {
  homeFilter = id
  homeExpanded = false // 换榜单后重新折叠，避免带着上一份榜单的展开态进来
  homeKeywordFilter = null // 切换平台筛选时复位热词过滤
  let activePill = null
  $$('#homeFilter .hf-pill').forEach((b) => {
    const on = b.dataset.plat === id
    b.classList.toggle('active', on)
    if (on) activePill = b
  })
  $$('#railGrid .rail-plat').forEach((b) => b.classList.toggle('active', b.dataset.plat === id))
  // 选中的标签自动滚进可视区：窄窗口下标签行要横向滚动，
  // 从右栏九宫格点过来的平台很可能停在屏幕外，不拉回来就看不见选中态
  revealPill(activePill)
  renderHomeList()
  renderRailInsights()
}

// 点击/筛选等显式 reveal 后的短保护窗：期间 scroll-spy 等触发的 setTocActive
// 不再做最小露出补偿。没有这扇窗，revealPill 刚启动的平滑居中会在下一帧被
// ensurePillVisible 的 scrollBy 取消掉（同一滚动容器的新程序滚动会打断旧动画），
// 表现为点击标签后永远「贴边」而不是「居中」，点最右端标签时也到不了 max、
// 右箭头不消失。1s 后保护自动失效，滚动跟随恢复常态
let pillRevealGuardUntil = 0

// reveal 落地自愈：真机上平滑滚动可能被输入管线/惯性手势/动画期间标签行宽度
// 变化打断而停在半途——标签半截、末端箭头不消失（桌面与无头环境复现不了）。
// 这里在动画期间轮询：滚动位置停稳且标签仍未完整可见时，瞬时补正一次到目标位；
// 用户在窗口期内碰了滚动容器（触摸/滚轮）视为手动接管，放弃补正。
// 同一时刻只保留最新一次 reveal 的自愈任务
let revealSettle = null

function scheduleRevealSettle(scroller, pill) {
  if (revealSettle) {
    clearInterval(revealSettle.timer)
    revealSettle.off()
  }
  const state = { timer: 0, off: () => {}, done: false }
  const opts = { passive: true }
  const abort = () => {
    state.done = true
  }
  scroller.addEventListener('touchstart', abort, opts)
  scroller.addEventListener('wheel', abort, opts)
  state.off = () => {
    scroller.removeEventListener('touchstart', abort, opts)
    scroller.removeEventListener('wheel', abort, opts)
  }
  const stop = () => {
    clearInterval(state.timer)
    state.off()
    if (revealSettle === state) revealSettle = null
  }
  const t0 = performance.now()
  let started = false // 平滑动画是否已实际起步（起步前不判停稳，避免抢在动画前补正）
  let quiet = 0
  let lastSl = scroller.scrollLeft
  state.timer = setInterval(() => {
    if (state.done || !pill.isConnected) {
      stop()
      return
    }
    const sl = scroller.scrollLeft
    const moved = Math.abs(sl - lastSl) > 0.5
    lastSl = sl
    if (moved) started = true
    if (started) {
      // 连续 3 拍（约 450ms）位置无变化 = 动画已结束或被打断
      quiet = moved ? 0 : quiet + 1
      if (quiet < 3) return
    } else if (performance.now() - t0 < 800) {
      // 迟迟没起步（主线程忙/节流）：再等一段，仍不动就当作没启动，直接补正
      return
    }
    stop()
    const r = pill.getBoundingClientRect()
    const b = scroller.getBoundingClientRect()
    if (r.left >= b.left - 1 && r.right <= b.right + 1) return
    const left = scroller.scrollLeft + (r.left - b.left) - (scroller.clientWidth - r.width) / 2
    // instant：动画已死/将死，瞬时到位才能保证终态（末端箭头随之隐藏）
    scroller.scrollTo({ left: Math.max(0, left), behavior: 'instant' })
  }, 150)
  revealSettle = state
}

/** 把某个标签滚入可视区（已完整可见则原样不动）。滚动容器即标签的直接父节点 */
function revealPill(pill) {
  const scroller = pill && pill.parentElement
  if (!scroller || !pill) return
  const el = pill.getBoundingClientRect()
  const box = scroller.getBoundingClientRect()
  if (el.left >= box.left - 1 && el.right <= box.right + 1) return
  // 居中而非「贴边」：贴边只能保证露出，居中才看得出是它被选中
  // （末端标签居中会超出 max，浏览器自动钳到 max——即「完全露出+箭头隐藏」）
  const left = scroller.scrollLeft + (el.left - box.left) - (scroller.clientWidth - el.width) / 2
  pillRevealGuardUntil = performance.now() + 1000
  scroller.scrollTo({ left: Math.max(0, left), behavior: SMOOTH })
  scheduleRevealSettle(scroller, pill)
}

// 平台筛选的点击统一走事件委托：pill 与九宫格两处入口共用同一状态
document.addEventListener('click', (e) => {
  const el = e.target.closest('.hf-pill, .rail-plat')
  if (!el || !el.dataset.plat) return
  // 先取出平台 id：切首页会把右栏整块重建，el 随即脱离文档，之后就读不到了
  const plat = el.dataset.plat
  // 右栏九宫格在所有页面都在，但榜单只有首页有。从分类页点平台要先回首页，
  // 否则筛选值改了、renderHomeList() 却因为 #homeList 不在而静默 no-op，
  // 用户看到的是「点了没反应」。走首页入口按钮而不是直接改 curView，
  // 是为了复用它的整套副作用（hash、pill 高亮、手风琴复位、回到顶部）
  if (curView !== 'home' && el.classList.contains('rail-plat')) {
    const homeBtn = document.querySelector('.cat-pills > button[data-view="home"]')
    if (homeBtn) homeBtn.click()
  }
  setHomeFilter(plat)
})

// 榜单折叠/展开：纯本地重渲染，不重新请求；单平台「展开全部」需按需拉该平台完整榜单
document.addEventListener('click', (e) => {
  const expandBtn = e.target.closest('.hl-expand-full')
  if (expandBtn) {
    expandPlatformList(homeFilter, expandBtn)
    return
  }
  if (!e.target.closest('.hl-toggle')) return
  homeExpanded = !homeExpanded
  renderHomeList()
})

// ============ 全部刷新 ============
// 当前视图内所有可见卡片 ↻（noapi 卡走 renderData 重置）。
// 错峰 60ms/张，避免同时打满上游触发限流；过程中按钮转圈防重复点击
function refreshAll() {
  const btn = $('#btnRefreshAll')
  if (btn?.classList.contains('busy')) return
  if (btn) btn.classList.add('busy')

  // 首页视图：需要刷新的只有聚合结果，带上 force-update 让后端绕过聚合缓存
  if (curView === 'home') {
    loadHome(true).finally(() => {
      if (btn) btn.classList.remove('busy')
    })
    return
  }

  const visEps = EPS.filter((ep) => {
    if (GROUP_OF[ep.id]) return false
    if (curCat === 'fav') return isFav(ep.id)
    return curCat === 'all' || curCat === ep.cat
  })
  document.querySelectorAll('.group-card').forEach((card) => {
    const ep = EPS.find((e) => e.id === card.dataset.activeEp)
    if (ep) visEps.push(ep)
  })

  const vh = window.innerHeight || 800
  const immediateEps = []

  visEps.forEach((ep) => {
    const cardId = 'card-' + (GROUP_OF[ep.id] ? GROUP_OF[ep.id].id : ep.id)
    const cardEl = document.getElementById(cardId)
    if (!cardLazyObserver || !cardEl) {
      immediateEps.push(ep)
      return
    }
    const rect = cardEl.getBoundingClientRect()
    if (rect.top < vh + 400 && rect.bottom > -200) {
      immediateEps.push(ep)
    } else {
      cardEl.dataset.lazyEp = ep.id
      cardEl.dataset.forceUpdate = '1'
      cardLazyObserver.observe(cardEl)
    }
  })

  immediateEps.forEach((ep, i) => {
    setTimeout(() => load(ep, true).catch(() => {}), i * 60)
  })
  // 右栏现在所有页面常显，它的聚合数据也得跟着「全部刷新」一起刷，
  // 否则正文刷新了、右栏还停在上一次的热搜平台与话题上
  ensureRailData(true)
  const done = () => {
    if (btn) btn.classList.remove('busy')
  }
  setTimeout(done, Math.max(600, immediateEps.length * 60 + 400))
}
document.addEventListener('click', (e) => {
  if (e.target.closest('#btnRefreshAll')) refreshAll()
})

// ============ 下拉刷新（pull-to-refresh） ============
// 仅触屏 + 页面在顶部时激活：下拉 12px 出指示器、拉满 64px 松手触发全部刷新，
// 未拉满回弹。与系统 overscroll 的差别：跟随手指的转圈指示器 + 统一刷新入口。
// touchmove 在 document 上被动监听：浏览器默认把竖直触摸给页面滚动，
// 顶部时 scrollY=0 拉不动，才轮到我们接管（无 CSS overscroll-behavior 改动，不与系统冲突）
;(function setupPullToRefresh() {
  if (!window.matchMedia('(pointer: coarse)').matches) return
  const ind = () => document.getElementById('ptrIndicator')
  const TRIGGER = 64,
    SHOW = 12
  // 弹窗打开期间（滚动锁生效 / html.modal-open）绝不能接管手势：
  // 天气弹窗里向下滑动查预报会被误判成「下拉刷新」，触发 refreshAll() 把首页数据整个重刷
  const overlayOpen = () =>
    modalScrollLockCount > 0 ||
    document.documentElement.classList.contains('modal-open') ||
    !!document.querySelector('.cal-modal-overlay:not([hidden])')
  let startY = 0,
    pulling = false,
    dist = 0,
    animating = false

  const apply = () => {
    const el = ind()
    if (!el) return
    el.style.opacity = dist > SHOW ? String(Math.min(1, (dist - SHOW) / 30)) : '0'
    el.style.transform = `translateY(${Math.max(0, dist - SHOW)}px)`
    el.classList.toggle('ready', dist >= TRIGGER)
  }
  const retract = () => {
    const el = ind()
    if (!el) return
    animating = true
    el.style.transition = 'transform .25s ease, opacity .25s ease'
    el.style.transform = 'translateY(0)'
    el.style.opacity = '0'
    el.classList.remove('ready')
    setTimeout(() => {
      if (el) el.style.transition = ''
      animating = false
    }, 260)
  }

  document.addEventListener(
    'touchstart',
    (e) => {
      if (window.scrollY > 0 || e.touches.length !== 1 || overlayOpen()) {
        pulling = false
        return
      }
      // 从游戏卡/输入框/可滚动卡片/弹窗内容区起手不接管：会跟棋盘滑动、文本选择、弹窗滚动打架
      const t = e.target
      if (
        t.closest(
          '.g2048, .muyu, .fs-fake, .fanyi-textarea, .input-row, .card-body, .cat-sub, .card-pane, .sidebar, .rail, .cal-modal-overlay, .cal-modal-card, .dd-pop',
        )
      ) {
        pulling = false
        return
      }
      startY = e.touches[0].clientY
      pulling = true
      dist = 0
    },
    { passive: true },
  )

  document.addEventListener(
    'touchmove',
    (e) => {
      if (!pulling || animating) return
      if (overlayOpen()) {
        pulling = false
        dist = 0
        retract()
        return
      }
      dist = e.touches[0].clientY - startY
      if (dist <= 0) {
        dist = 0
        apply()
        return
      }
      // 顶部下拉：阻力渐增（越拉越沉），手指移动 2px 指示器走 1px 上下
      dist = Math.min(TRIGGER * 1.35, dist * 0.5 + Math.min(dist, 40) * 0.5)
      apply()
    },
    { passive: true },
  )

  document.addEventListener(
    'touchend',
    () => {
      if (!pulling) return
      pulling = false
      if (overlayOpen()) {
        dist = 0
        retract()
        return
      }
      if (dist >= TRIGGER) {
        haptic(20)
        retract()
        refreshAll()
      } else {
        retract()
      }
      dist = 0
    },
    { passive: true },
  )
})()

function rDouban(d, c) {
  if (!Array.isArray(d)) return rJSON(d, c)
  let h = ''
  d.forEach((it, i) => {
    const rank = it.rank || i + 1
    const cls = rank <= 3 ? `top${rank}` : ''
    const l = it.url || it.link || ''
    const poster = it.cover_proxy || it.cover || ''
    let meta = ''
    if (it.rating) meta += `⭐ ${esc(String(it.rating))} `
    if (it.rating_count) meta += `(${esc(String(it.rating_count))}) `
    if (it.card_subtitle) meta += ` · ${esc(it.card_subtitle)}`
    if (poster) {
      // 海报模式：序号内联在标题行首（与流媒体榜 rSimkl 一致）
      h += `<div class="item with-poster">`
      h += `<img class="poster" src="${esc(poster)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none'">`
      h += `<div class="body-wrap">`
      h += l
        ? `<a href="${safeUrl(l)}" target="_blank" rel="noopener"><span class="rank ${cls}">${rank}</span> ${esc(it.title)}</a>`
        : `<span class="t"><span class="rank ${cls}">${rank}</span> ${esc(it.title)}</span>`
      if (meta) h += `<div class="meta">${meta}</div>`
      h += '</div></div>'
    } else {
      // 无海报时回退原有布局，序号徽章独立在左与标题并排
      h += `<div class="item"><span class="rank ${cls}">${rank}</span><div class="body">`
      h += l
        ? `<a href="${safeUrl(l)}" target="_blank" rel="noopener">${esc(it.title)}</a>`
        : `<span class="t">${esc(it.title)}</span>`
      if (meta) h += `<div class="meta">${meta}</div>`
      h += '</div></div>'
    }
  })
  c.innerHTML = h
}

function rAINews(d, c) {
  let h = ''
  if (d.date) h += `<div class="news-header"><span>📅 ${esc(d.date)}</span></div>`
  ;(d.news || []).forEach((n, i) => {
    h += `<div class="news-item"><span class="num">${i + 1}</span>`
    h += n.link
      ? `<a href="${safeUrl(n.link)}" target="_blank" rel="noopener">${esc(n.title)}</a>`
      : `<span class="nt">${esc(n.title)}</span>`
    h += '</div>'
    if (n.summary)
      h += `<div class="desc" style="margin-left:22px;font-size:11px;color:var(--text-dim);margin-bottom:2px;">${esc(n.summary)}</div>`
  })
  c.innerHTML = h || '<div class="placeholder">暂无数据</div>'
}

// 历史上的今天：时间轴布局，事件/出生/逝世 三类彩色标签 + 年份徽章 + 摘要
function rHist(d, c) {
  const items = d.items || []
  const TYPE = { event: ['事件', ''], birth: ['出生', 'birth'], death: ['逝世', 'death'] }
  // 公元前年份（负数）显示为「前N」
  const yearText = (y) => {
    const n = parseInt(y, 10)
    return isNaN(n) ? String(y) : n < 0 ? `前${-n}` : `${n}`
  }
  const counts = { event: 0, birth: 0, death: 0 }
  items.forEach((it) => {
    const k = TYPE[it.event_type] ? it.event_type : 'event'
    counts[k]++
  })

  let h = `<div class="hist-head">
    <span class="hist-date">📅 ${esc(d.month)}月${esc(d.day)}日</span>
    <span class="hist-legend"><b>${items.length}</b> 条大事记
      ${counts.event ? ` · 事件 ${counts.event}` : ''}${counts.birth ? ` · 出生 ${counts.birth}` : ''}${counts.death ? ` · 逝世 ${counts.death}` : ''}
    </span>
  </div>`
  items.forEach((it) => {
    const [label, mod] = TYPE[it.event_type] || TYPE.event
    const year = yearText(it.year)
    h += `<div class="hist-item">`
    h += `<span class="hist-year ${mod}">${esc(year)}</span>`
    h += `<div class="hist-body">`
    h += `<div class="hist-title"><span class="hist-tag ${mod}">${label}</span>`
    h += it.link
      ? `<a href="${safeUrl(it.link)}" target="_blank" rel="noopener">${esc(it.title)}</a>`
      : `<span class="t">${esc(it.title)}</span>`
    h += `</div>`
    if (it.description) h += `<div class="hist-desc">${esc(it.description)}</div>`
    h += `</div></div>`
  })
  c.innerHTML = h
}

function rKV(d, c, ep) {
  let h = '<div class="kv">'
  const entries = ep.keys
    ? ep.keys.map((k) => (Array.isArray(k) ? [k[0], d[k[0]], k[1]] : [k, d[k]]))
    : Object.entries(d).map(([k, v]) => [k, v])
  entries.forEach(([k, v, label]) => {
    if (v == null || v === '') return
    if (k === 'image' && typeof v === 'string' && /^https?:\/\//.test(v)) {
      h += `<div class="kv-row"><span class="k">${esc(label || k)}</span><span class="v"><img style="max-width:100%;height:auto;display:block;margin-top:4px;border-radius:8px" src="${esc(v)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.parentElement.remove()"></span></div>`
      return
    }
    let disp = typeof v === 'object' ? JSON.stringify(v) : Array.isArray(v) ? v.join(', ') : v
    h += `<div class="kv-row"><span class="k">${esc(label || k)}</span><span class="v">${esc(String(disp))}</span></div>`
  })
  h += '</div>'
  c.innerHTML = h
}

function rObj(d, c, ep) {
  let h = '<div class="kv">'
  const entries = ep.keys ? ep.keys.map((k) => [k, d[k]]) : Object.entries(d).slice(0, 10)
  entries.forEach(([k, v]) => {
    if (v == null || v === '') return
    let disp = typeof v === 'object' ? JSON.stringify(v) : v
    h += `<div class="kv-row"><span class="k">${esc(k)}</span><span class="v">${esc(String(disp))}</span></div>`
  })
  h += '</div>'
  c.innerHTML = h
}

// 网页 OG 信息：社交分享预览卡（大图上、标题描述下、域名行）
function rOG(d, c) {
  const cardEl = c.closest('.card')
  const urlInput = cardEl?.querySelector('input[name="url"]')
  const u = (urlInput?.value || '').trim()
  let host = ''
  try {
    host = u ? new URL(u.startsWith('http') ? u : 'https://' + u).hostname : ''
  } catch {}
  let h = `<div class="og-card">`
  if (d.image)
    h += `<div class="og-img"><img src="${esc(d.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.parentElement.remove()"></div>`
  h += `<div class="og-body">`
  if (d.title) h += `<div class="og-title">${esc(d.title)}</div>`
  if (d.description) h += `<div class="og-desc">${esc(d.description)}</div>`
  if (host) h += `<div class="og-host">🔗 ${esc(host)}</div>`
  h += `</div></div>`
  c.innerHTML = h
}

function rText(d, c, ep) {
  const t = ep.dk ? d[ep.dk] : typeof d === 'string' ? d : JSON.stringify(d, null, 2)
  c.innerHTML = `<div class="text-block">${esc(t)}</div>`
}

// 答案之书：神谕卡牌面——字标 + 逐字渐显答案（短答案竖排）+ 编号印章
function rAnswer(d, c) {
  const zh = d.answer || ''
  const en = d.answer_en || ''
  // 印章编号用数据自身 id（与接口 ?id= 同一语义），旧数据无 id 时回退 index+1
  const idx = d.id != null ? Number(d.id) : d.index != null ? Number(d.index) + 1 : null
  // 短答案（≤6 字符）竖排更有神谕感；逐字 span 渐显，重渲染自动重播
  const chars = [...zh]
  const vertical = chars.length <= 6 && chars.every((ch) => /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch))
  const zhHtml = chars
    .map((ch, i) => `<span class="ans-ch" style="animation-delay:${(0.15 + i * 0.07).toFixed(2)}s">${esc(ch)}</span>`)
    .join('')
  const enChars = en
    ? [...en]
        .map(
          (ch, i) =>
            `<span class="ans-ch" style="animation-delay:${(0.5 + i * 0.03).toFixed(2)}s">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`,
        )
        .join('')
    : ''
  c.innerHTML = `<div class="answer-card${vertical ? ' vertical' : ''}">
    <div class="ans-frame"></div>
    <div class="ans-title">✦ THE BOOK OF ANSWERS ✦</div>
    <div class="ans-zh">${zhHtml}</div>
    ${en ? `<div class="ans-en">${enChars}</div>` : ''}
    <div class="ans-sep">◆ ◆ ◆</div>
    <div class="ans-seal">${idx ? `№ ${String(idx).padStart(3, '0')}` : 'ORACLE'}</div>
  </div>`
}

// 通用金句卡片：短文本居中衬线排版，长文本左对齐易读
function rQuote(d, c, ep) {
  const t = (ep.dk ? d[ep.dk] : '') || ''
  const idx = d.index != null ? Number(d.index) + 1 : null
  const isLong = t.length > 64
  c.innerHTML = `<div class="quote-card${isLong ? ' long' : ''}">
    <div class="quote-mark">“</div>
    <div class="quote-text">${esc(t)}</div>
    ${idx ? `<div class="quote-meta"><i></i><span>第 ${idx} 条</span><i></i></div>` : ''}
  </div>`
}

function rGeng(d, c) {
  const idx = d.index != null ? Number(d.index) + 1 : null
  const meta = []
  if (d.year) meta.push(`${esc(d.year)} 年热梗`)
  if (idx) meta.push(`第 ${idx} 个梗`)
  c.innerHTML = `<div class="geng-card">
    <div class="geng-title">${esc(d.title || '')}</div>
    <div class="geng-content">${esc(d.content || '')}</div>
    ${meta.length ? `<div class="geng-meta">${meta.join(' · ')}</div>` : ''}
  </div>`
}

// 流媒体热门榜（数据源 TMDB）：海报 + 评分 + 平台徽标 + 一句话简介。
// 未配 key 时后端返回 503 指引，由 fetchWithRetry 的 configHintHTML 渲染
function rSimkl(d, c) {
  if (!Array.isArray(d) || d.length === 0) {
    c.innerHTML = '<div class="placeholder">该平台暂无上榜内容</div>'
    return
  }
  // 1 万以上缩成「x.x万」，避免 meta 里出现一长串原始数字
  const fmtNum = (n) => (n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(n))
  let h = ''
  d.forEach((it) => {
    const rank = it.rank || 0
    const cls = rank <= 3 ? `top${rank}` : ''
    h += `<div class="simkl-item">`
    if (it.poster)
      h += `<img class="simkl-poster" src="${esc(it.poster)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none'">`
    h += `<div class="simkl-body">`
    h += it.link
      ? `<a href="${safeUrl(it.link)}" target="_blank" rel="noopener"><span class="rank ${cls}">${rank}</span> ${esc(it.title)}</a>`
      : `<span class="t"><span class="rank ${cls}">${rank}</span> ${esc(it.title)}</span>`
    // meta 按字段有无动态拼装：SIMKL 兜底数据显示「人在看」，TMDB 主源显示「评分人数」
    const parts = []
    if (it.rating) parts.push(`⭐ ${Number(it.rating).toFixed(1)}`)
    if (it.watched != null) parts.push(`${esc(fmtNum(Number(it.watched)))} 人在看`)
    else if (it.votes) parts.push(`${esc(fmtNum(Number(it.votes)))} 人评`)
    if (it.release_date) parts.push(esc(it.release_date))
    if (parts.length) h += `<div class="meta">${parts.join(' · ')}</div>`
    if (it.network) h += `<span class="simkl-badge">${esc(it.network)}</span>`
    if (it.overview) {
      const ov = String(it.overview)
      h += `<div class="desc">${esc(ov.slice(0, 60))}${ov.length > 60 ? '…' : ''}</div>`
    }
    h += `</div></div>`
  })
  c.innerHTML = h
}

// 每日一句英语：中英对照 + 朗读按钮（点击播放 iciba 提供的 TTS mp3）
function rDailyEng(d, c) {
  const hasTts = !!d.tts
  c.innerHTML = `<div class="daily-eng">
    <div class="de-en">${esc(d.content || '')}</div>
    <div class="de-zh">${esc(d.note || '')}</div>
    ${hasTts ? `<button class="de-tts" data-tts="${esc(d.tts)}" title="朗读">🔊 朗读</button>` : ''}
    ${d.dateline ? `<div class="de-meta">${esc(d.dateline)}</div>` : ''}
  </div>`
  const btn = c.querySelector('.de-tts')
  if (btn) {
    let audio = null
    btn.onclick = () => {
      if (!audio) audio = new Audio(btn.dataset.tts)
      if (audio.paused) {
        audio.play()
        btn.classList.add('playing')
      } else {
        audio.pause()
        btn.classList.remove('playing')
      }
      audio.onended = () => btn.classList.remove('playing')
    }
  }
}

function rBaike(d, c) {
  let h = ''
  if (d.cover)
    h += `<div class="img-wrap"><img src="${esc(d.cover)}" alt="${esc(d.title)}" referrerpolicy="no-referrer"></div>`
  h += '<div class="kv">'
  if (d.title) h += `<div class="kv-row"><span class="k">词条</span><span class="v">${esc(d.title)}</span></div>`
  if (d.description)
    h += `<div class="kv-row"><span class="k">简介</span><span class="v">${esc(d.description)}</span></div>`
  if (d.abstract) h += `<div class="kv-row"><span class="k">摘要</span><span class="v">${esc(d.abstract)}</span></div>`
  if (d.has_other) h += `<div class="kv-row"><span class="k">备注</span><span class="v">该词条有多个义项</span></div>`
  if (d.link)
    h += `<div class="kv-row"><span class="k">链接</span><span class="v"><a href="${safeUrl(d.link)}" target="_blank" rel="noopener noreferrer">查看完整词条 ↗</a></span></div>`
  h += '</div>'
  c.innerHTML = h
}

// 通用数据瓦片（健康/IP/WHOIS/密码卡共用）：值为空自动跳过
function htTile(k, v) {
  if (v == null || v === '') return ''
  return `<div class="ht-tile"><span class="k">${esc(k)}</span><span class="v">${esc(String(v))}</span></div>`
}

// 健康计算器：BMI 色带标尺 + 关键数字卡 + 数据瓦片 + 三围/建议折叠
function rHealth(d, c) {
  const bi = d.basic_info || {},
    bmi = d.bmi || {},
    wa = d.weight_assessment || {},
    me = d.metabolism || {},
    bf = d.body_fat || {},
    bsa = d.body_surface_area || {},
    im = d.ideal_measurements || {},
    ha = d.health_advice || {}
  const num = (v) => {
    const n = parseFloat(v)
    return Number.isNaN(n) ? null : n
  }

  // BMI 标尺：15-35 色带（偏瘦蓝/正常绿/超重黄/肥胖红），指针落在当前值
  let gauge = ''
  const bv = num(bmi.value)
  if (bv != null) {
    const pos = Math.min(98, Math.max(2, ((bv - 15) / 20) * 100))
    gauge = `<div class="ht-gauge"><div class="ht-gauge-track"><i style="left:${pos}%"></i></div><div class="ht-gauge-scale"><span>偏瘦</span><span>正常</span><span>超重</span><span>肥胖</span></div></div>`
  }

  const bmiChip = bmi.category ? `<span class="ht-chip">${esc(bmi.category)}</span>` : ''
  let h = `<div class="ht-bmi"><div class="ht-bmi-num"><b>${esc(String(bmi.value ?? '--'))}</b><span>BMI</span></div><div class="ht-bmi-info"><p>${esc(bmi.evaluation || '')}</p><p class="dim">${esc(bmi.risk || '')}</p></div>${bmiChip}</div>${gauge}`

  const bigs = [
    ['⚖️', '标准体重', wa.standard_weight],
    ['🔥', '基础代谢', me.bmr != null ? `${me.bmr} kcal` : null],
    ['🏃', '每日消耗', me.tdee != null ? `${me.tdee} kcal` : null],
  ].filter((x) => x[2] != null && x[2] !== '')
  if (bigs.length)
    h += `<div class="ht-bigs">${bigs.map(([ic, k, v]) => `<div class="ht-big"><span class="ic">${ic}</span><div class="tx"><span class="k">${esc(k)}</span><b>${esc(String(v))}</b></div></div>`).join('')}</div>`

  const bfPct = num(bf.percentage)
  h += `<div class="ht-sec"><div class="ht-sec-t">🧬 体脂与身体组成</div>`
  if (bfPct != null) {
    h += `<div class="ht-bf"><span>体脂率</span><div class="ht-bf-bar"><i style="width:${Math.min(100, Math.round(bfPct * 2))}%"></i></div><b>${esc(String(bf.percentage))}</b></div>`
  }
  h += `<div class="ht-tiles">${htTile('体脂分类', bf.category)}${htTile('脂肪重量', bf.fat_weight)}${htTile('瘦体重', bf.lean_weight)}${htTile('体表面积', bsa.value)}</div></div>`

  h += `<div class="ht-sec"><div class="ht-sec-t">🔥 热量参考</div><div class="ht-tiles">${htTile('推荐摄入', me.recommended_calories ? `${me.recommended_calories} kcal` : null)}${htTile('减重摄入', me.weight_loss_calories ? `${me.weight_loss_calories} kcal` : null)}${htTile('增重摄入', me.weight_gain_calories ? `${me.weight_gain_calories} kcal` : null)}${htTile('理想体重范围', wa.ideal_weight_range)}${htTile('身高', bi.height)}${htTile('体重', bi.weight)}${htTile('性别', bi.gender)}${htTile('年龄', bi.age)}</div></div>`

  h += `<details class="ht-details"><summary>🎯 理想三围参考</summary><div class="ht-tiles">${htTile('胸围', im.chest)}${htTile('腰围', im.waist)}${htTile('臀围', im.hip)}${htTile('说明', im.note)}</div></details>`
  const tips = Array.isArray(ha.health_tips)
    ? ha.health_tips
        .slice(0, 4)
        .map((t) => `<div class="ht-tip">• ${esc(t)}</div>`)
        .join('')
    : ''
  h += `<details class="ht-details"><summary>💡 个性化建议</summary><div class="ht-tiles">${htTile('每日饮水', ha.daily_water_intake)}${htTile('运动建议', ha.exercise_recommendation)}${htTile('营养建议', ha.nutrition_advice)}</div>${tips}</details>`
  if (d.disclaimer) h += `<div class="news-tip">⚠️ ${esc(d.disclaimer)}</div>`
  c.innerHTML = h
}

function rChangya(d, c) {
  const u = d.user || {},
    s = d.song || {},
    a = d.audio || {}
  const gender = u.gender === 'male' ? '♂' : u.gender === 'female' ? '♀' : ''
  let h = '<div class="changya-user">'
  if (u.avatar_url)
    h += `<img class="changya-avatar" src="${esc(u.avatar_url)}" alt="" onerror="this.style.display='none'">`
  h += `<div><div style="font-weight:600;">${esc(u.nickname || '')} ${gender}</div>`
  if (s.name)
    h += `<div style="font-size:12px;color:var(--text-dim);">演唱《${esc(s.name)}》${s.singer ? ` · 原唱: ${esc(s.singer)}` : ''}</div>`
  h += '</div></div>'
  const audioUrl = a.url ? a.url.replace(/^http:\/\//, 'https://') : ''
  if (audioUrl)
    h += `<audio controls preload="none" src="${esc(audioUrl)}" style="width:100%;height:36px;margin:8px 0;"></audio>`
  if (Array.isArray(s.lyrics) && s.lyrics.length) {
    h += `<div class="text-block" style="margin-top:6px;">${esc(s.lyrics.join('\n'))}</div>`
  }
  h += '<div class="kv" style="margin-top:8px;">'
  if (a.duration) {
    const sec = Math.round(a.duration / 1000)
    h += `<div class="kv-row"><span class="k">时长</span><span class="v">${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}</span></div>`
  }
  if (a.like_count != null)
    h += `<div class="kv-row"><span class="k">点赞</span><span class="v">${esc(a.like_count)}</span></div>`
  if (a.publish)
    h += `<div class="kv-row"><span class="k">发布时间</span><span class="v">${esc(a.publish)}</span></div>`
  if (a.link)
    h += `<div class="kv-row"><span class="k">作品链接</span><span class="v"><a href="${safeUrl(a.link)}" target="_blank" rel="noopener">在线收听</a></span></div>`
  h += '</div>'
  c.innerHTML = h
}

// 密码生成：大字密码 + 显式复制按钮 + 强度色条 + 字符集 chips
function rPwd(d, c) {
  const setLabels = { lowercase: '小写', uppercase: '大写', numbers: '数字', symbols: '符号' }
  const sets = d.character_sets || {}
  const used = Object.keys(setLabels)
    .filter((k) => sets[k])
    .map((k) => setLabels[k])
  const gi = d.generation_info || {}
  const pwd = esc(d.password)
  const strengthMap = {
    极弱: ['15%', 'var(--error)'],
    弱: ['35%', 'var(--error)'],
    中等: ['55%', '#f59e0b'],
    强: ['78%', 'var(--success)'],
    极强: ['100%', 'var(--success)'],
  }
  const [barW, barColor] = strengthMap[gi.strength] || ['55%', '#f59e0b']

  c.innerHTML = `<div class="pwd-hero">
    <span class="pwd-text" data-pwd="${pwd}">${pwd}</span>
    <button class="pwd-copy" type="button">复制</button>
  </div>
  <div class="pwd-strength"><div class="pwd-strength-bar"><i style="width:${barW};background:${barColor}"></i></div><span class="pwd-strength-badge" style="background:${barColor}">${esc(gi.strength || '未知')}</span></div>
  <div class="ht-tiles">${htTile('长度', d.length)}${htTile('预估破解耗时', gi.time_to_crack)}${htTile('包含字符', used.join('、') || '-')}</div>`
  const copyBtn = c.querySelector('.pwd-copy')
  const textEl = c.querySelector('.pwd-text')
  copyBtn.onclick = () => {
    navigator.clipboard
      .writeText(textEl.dataset.pwd || '')
      .then(() => {
        copyBtn.textContent = '已复制 ✓'
        copyBtn.classList.add('done')
        setTimeout(() => {
          copyBtn.textContent = '复制'
          copyBtn.classList.remove('done')
        }, 1500)
      })
      .catch(() => {})
  }
}

// 翻译结果块：只渲染译文。原文留在输入框里，结果区再重复一遍既占空间，
// 又把「输入 → 看结果」的视线打断。检测到的源语言压缩进译文标签行
// （如「译文 · 中文（检测：英语）」），自动检测是否生效仍然可确认。
// 正文 pre-wrap 保留译文的换行分段——esc() 转义后换行符会被当成空白折叠
// 成一面文字墙，pre-wrap 把分段还原回来。
// 长文折叠：写死「超过 N 行」会随卡片宽度/字号漂移误判，改为渲染后量实际
// scrollHeight，只有真正超过阈值的块才进入折叠态并显示「展开全文」。
const FANYI_FOLD_PX = 320 // 约 14 行正文；结果区只剩译文一块，460px 限高内足够余量

function transBlockHTML(kind, label, meta, text) {
  return `<div class="trans-block trans-${kind}">
    <div class="trans-head">
      <span class="trans-tag">${label}${meta ? `<i> · ${meta}</i>` : ''}</span>
      <button class="trans-copy" type="button">复制</button>
    </div>
    <div class="trans-text">${text}</div>
    <button class="trans-fold" type="button" hidden>展开全文</button>
  </div>`
}

function rFanyi(d, c) {
  // 语言名/发音缺失时不渲染占位，避免出现空的「 · 」。
  // 发音只对短词查翻译有用；长文的全文注音会在标签行堆成另一面墙，超长直接弃用
  const MAX_TAG_META = 60
  const detected =
    d.source?.type_desc && d.source.type_desc.length <= MAX_TAG_META ? `（检测：${esc(d.source.type_desc)}）` : ''
  const tgtMeta = [
    d.target?.type_desc && d.target.type_desc.length <= MAX_TAG_META ? esc(d.target.type_desc) : '',
    d.target?.pronounce && d.target.pronounce.length <= MAX_TAG_META ? esc(d.target.pronounce) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const h = d.target?.text ? transBlockHTML('out', '译文', tgtMeta + detected, esc(d.target.text)) : ''
  c.innerHTML = h || '<div class="placeholder">暂无数据</div>'
  if (!h) return
  c.querySelectorAll('.trans-block').forEach((blk) => {
    const txt = blk.querySelector('.trans-text')
    // 复制按钮对短结果同样有用，不随折叠与否；取 textContent（emoji 已被
    // emoji.js 换成 <img>，alt 属性即原字符，复制回去不丢 emoji）
    const copyBtn = blk.querySelector('.trans-copy')
    copyBtn.onclick = () => {
      navigator.clipboard
        .writeText(txt.textContent)
        .then(() => {
          copyBtn.textContent = '已复制 ✓'
          copyBtn.classList.add('done')
          setTimeout(() => {
            copyBtn.textContent = '复制'
            copyBtn.classList.remove('done')
          }, 1500)
        })
        .catch(() => {})
    }
    // 未超高的块保持展开，不出现多余按钮
    if (txt.scrollHeight <= FANYI_FOLD_PX) return
    blk.classList.add('is-folded')
    txt.style.maxHeight = FANYI_FOLD_PX + 'px'
    const foldBtn = blk.querySelector('.trans-fold')
    foldBtn.hidden = false
    foldBtn.onclick = () => {
      const folded = blk.classList.toggle('is-folded')
      txt.style.maxHeight = folded ? FANYI_FOLD_PX + 'px' : ''
      foldBtn.textContent = folded ? '展开全文' : '收起'
    }
  })
}

function rLyric(d, c) {
  if (!d) {
    c.innerHTML = '<div class="placeholder">未找到歌词</div>'
    return
  }
  let h = `<div class="kv-row"><span class="k">🎵</span><span class="v">${esc(d.title)} - ${esc((d.artists || []).join(', '))}</span></div>`
  if (d.album) h += `<div class="kv-row"><span class="k">专辑</span><span class="v">${esc(d.album)}</span></div>`
  if (d.formatted) h += `<div class="text-block" style="margin-top:6px;">${esc(d.formatted)}</div>`
  c.innerHTML = h
}

// 哈希加密：原文行 + 各算法等宽块，每行带复制按钮
function rHash(d, c) {
  const src = String(d.source || '')
  const rows = [
    ['MD5', d.md5],
    ['SHA-1', d.sha?.sha1],
    ['SHA-256', d.sha?.sha256],
    ['SHA-512', d.sha?.sha512],
    ['Base64', d.base64?.encoded],
    ['URL 编码', d.url?.encoded],
  ].filter((r) => r[1])
  let h = `<div class="hash-src">原文 <code>${esc(src.slice(0, 60))}${src.length > 60 ? '…' : ''}</code></div>`
  h += `<div class="hash-rows">${rows.map(([k, v]) => `<div class="hash-row"><span class="hash-alg">${esc(k)}</span><code class="hash-val">${esc(String(v))}</code><button class="hash-copy" type="button" data-v="${esc(String(v))}">复制</button></div>`).join('')}</div>`
  c.innerHTML = h
  c.querySelectorAll('.hash-copy').forEach((btn) => {
    btn.onclick = () => {
      navigator.clipboard
        .writeText(btn.dataset.v || '')
        .then(() => {
          btn.textContent = '已复制 ✓'
          setTimeout(() => {
            btn.textContent = '复制'
          }, 1200)
        })
        .catch(() => {})
    }
  })
}

// 城市名去重：优先 city + county（name 可能是"北京北京"这类重复值）
function wxLoc(loc) {
  if (!loc) return ''
  return loc.city ? loc.city + (loc.county ? ' ' + loc.county : '') : loc.name || ''
}

function rWeather(d, c) {
  const w = d.weather || {},
    a = d.air_quality || {},
    s = d.sunrise || {}
  const alerts = d.alerts || [],
    life = d.life_indices || []
  const aqiColors = { 1: '#22c55e', 2: '#eab308', 3: '#f97316', 4: '#ef4444', 5: '#a855f7', 6: '#7f1d1d' }
  let h = `<div class="wx-loc"><span>📍 ${esc(wxLoc(d.location))}</span>${w.updated ? `<span class="wx-upd">更新于 ${esc(w.updated)}</span>` : ''}</div>`
  alerts.forEach((al) => {
    h += `<div class="wx-alert" title="${esc(al.detail || '')}">⚠️ ${esc(al.type)}${esc(al.level)}预警</div>`
  })
  h += '<div class="wx-main">'
  if (w.weather_icon)
    h += `<img class="wx-icon" src="${esc(w.weather_icon)}" alt="" onerror="this.style.display='none'">`
  h += `<div class="wx-temp">${esc(String(w.temperature ?? '--'))}°<div class="wx-cond">${esc(w.condition || '')}</div></div></div>`
  const stats = []
  if (w.humidity != null) stats.push(['💧', '湿度', `${w.humidity}%`])
  if (w.wind_direction)
    stats.push(['🌬️', '风力', `${w.wind_direction} ${w.wind_power || ''}${w.wind_power ? '级' : ''}`])
  if (w.pressure != null) stats.push(['📊', '气压', `${w.pressure} hPa`])
  if (w.precipitation != null) stats.push(['🌧️', '降水', `${w.precipitation} mm`])
  if (stats.length)
    h += `<div class="wx-grid">${stats.map(([ic, k, v]) => `<div class="wx-stat"><span class="wx-stat-ic">${ic}</span><div class="wx-stat-tx"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div></div>`).join('')}</div>`
  const aqiNum = Number(a.aqi)
  if (Number.isFinite(aqiNum) && aqiNum > 0 && aqiNum <= 500) {
    const aqiQ = typeof a.quality === 'string' && !/^[-—–\s]*$/.test(a.quality) ? a.quality.trim() : ''
    h += `<div class="wx-aqi-panel">
      <span class="wx-aqi-badge" style="background:${aqiColors[a.level] || '#6b7280'}">${esc(aqiQ)}<b>${esc(String(Math.round(aqiNum)))}</b></span>
      <div class="wx-aqi-vals">
        <span>PM2.5 <b>${esc(String(a.pm25 ?? '-'))}</b></span>
        <span>PM10 <b>${esc(String(a.pm10 ?? '-'))}</b></span>
      </div>
      ${a.rank ? `<span class="wx-aqi-rank">全国第 ${esc(String(a.rank))}<i>/${esc(String(a.total_cities))} 位</i></span>` : ''}
    </div>`
  }
  if (s.sunrise_desc)
    h += `<div class="wx-sun"><span>🌅 日出 ${esc(s.sunrise_desc)}</span><span>🌇 日落 ${esc(s.sunset_desc)}</span></div>`
  if (life.length) {
    h += `<div class="wx-life">${life
      .slice(0, 10)
      .map((li) => `<span class="wx-chip" title="${esc(li.description || '')}">${esc(li.name)}·${esc(li.level)}</span>`)
      .join('')}</div>`
  }
  c.innerHTML = h || '<div class="placeholder">暂无数据</div>'
}

// 7 日温度曲线 SVG：最高温实线（渐变面积），最低温虚线
function wxTempChart(days, W) {
  const H = 110,
    padT = 16,
    padB = 16
  const n = days.length,
    colW = W / n
  const xs = days.map((_, i) => colW * i + colW / 2)
  const maxs = days.map((x) => x.max_temperature ?? 0)
  const mins = days.map((x) => x.min_temperature ?? 0)
  const hi = Math.max(...maxs),
    lo = Math.min(...mins)
  const y = (t) => padT + ((hi + 0.6 - t) / (hi - lo + 1.2)) * (H - padT - padB)
  const smooth = (pts) => {
    let p = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i],
        mx = (a.x + b.x) / 2
      p += ` C ${mx.toFixed(1)} ${a.y.toFixed(1)} ${mx.toFixed(1)} ${b.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`
    }
    return p
  }
  const maxPts = maxs.map((t, i) => ({ x: xs[i], y: y(t) }))
  const minPts = mins.map((t, i) => ({ x: xs[i], y: y(t) }))
  const maxPath = smooth(maxPts),
    minPath = smooth(minPts)
  const area = maxPath + ` L ${xs[n - 1].toFixed(1)} ${H} L ${xs[0].toFixed(1)} ${H} Z`
  let s = `<svg width="${Math.round(W)}" height="${H}" viewBox="0 0 ${Math.round(W)} ${H}" role="img" aria-label="7日温度曲线">`
  s += `<defs><linearGradient id="wxgrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity="0.28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>`
  ;[0.35, 0.7].forEach(
    (f) =>
      (s += `<line x1="4" x2="${W - 4}" y1="${(H * f).toFixed(1)}" y2="${(H * f).toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 5" stroke-width="0.5"/>`),
  )
  s += `<path d="${area}" fill="url(#wxgrad)"/>`
  s += `<path d="${minPath}" fill="none" stroke="var(--text-dimmer)" stroke-width="1.5" stroke-dasharray="4 3" stroke-linecap="round"/>`
  s += `<path d="${maxPath}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" style="filter:drop-shadow(0 1px 3px rgba(249,115,22,0.35))"/>`
  maxPts.forEach((p, i) => {
    s += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3" fill="var(--accent)" stroke="var(--card)" stroke-width="1.5"/>`
    s += `<text x="${p.x.toFixed(1)}" y="${(p.y - 8).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--text)">${esc(String(maxs[i]))}°</text>`
  })
  minPts.forEach((p, i) => {
    s += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.5" fill="var(--card)" stroke="var(--text-dimmer)" stroke-width="1.5"/>`
    s += `<text x="${p.x.toFixed(1)}" y="${(p.y + 15).toFixed(1)}" text-anchor="middle" font-size="9" fill="var(--text-dim)">${esc(String(mins[i]))}°</text>`
  })
  return s + '</svg>'
}

function rWeatherFC(d, c) {
  let h = `<div class="wx-loc"><span>📍 ${esc(wxLoc(d.location))}</span><span class="wx-upd">7 日温度趋势 · 24 小时预报</span></div>`
  const wdNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const now = new Date()
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const daily = (d.daily_forecast || []).filter((x) => x.date >= todayStr)
  if (daily.length) {
    const cols = `grid-template-columns:repeat(${daily.length},1fr)`
    h += `<div class="wx-chart"><div class="wx-chart-head" style="${cols}">`
    daily.forEach((day) => {
      h += `<div class="wxc-col" title="${esc(day.day_condition || '')} 转 ${esc(day.night_condition || '')} · 夜间 ${esc(day.night_wind_direction || '')}${esc(day.night_wind_power || '')}级">${day.day_weather_icon ? `<img src="${esc(day.day_weather_icon)}" alt="" onerror="this.style.display='none'">` : ''}<span>${esc(day.day_condition || '')}</span></div>`
    })
    h += `</div><div class="wx-chart-svg"></div><div class="wx-chart-foot" style="${cols}">`
    daily.forEach((day) => {
      const isToday = day.date === todayStr
      h += `<div class="wxc-day${isToday ? ' today' : ''}">${isToday ? '今天' : esc(wdNames[new Date(day.date).getDay()])}</div>`
    })
    h += '</div></div>'
  }
  const hourly = d.hourly_forecast || []
  if (hourly.length) {
    h += '<div class="wx-hourly-title">⏱ 24 小时预报（可横向滑动）</div><div class="wx-hourly">'
    hourly.slice(0, 24).forEach((f) => {
      h += `<div class="wx-hour"><div class="wx-hour-t">${esc((f.datetime || '').slice(11, 16))}</div><img src="${esc(f.weather_icon || '')}" alt="" onerror="this.style.display='none'"><div class="wx-hour-temp">${esc(String(f.temperature ?? '-'))}°</div><div class="wx-hour-c">${esc(f.condition || '')}</div></div>`
    })
    h += '</div>'
  }
  c.innerHTML = h || '<div class="placeholder">暂无数据</div>'
  const box = c.querySelector('.wx-chart-svg')
  if (box && daily.length) box.innerHTML = wxTempChart(daily, box.clientWidth || 280)
}

function rFuel(d, c) {
  // 顶部：位置 + 更新时间
  let h = `<div class="fuel-head"><span class="fuel-region">📍 ${esc(d.region || '')}</span>${d.updated ? `<span class="fuel-updated">更新于 ${esc(d.updated)}</span>` : ''}</div>`

  // 下次调价预测条
  if (d.trend && d.trend.description) {
    const up = d.trend.direction === '上调',
      down = d.trend.direction === '下调'
    const cls = up ? 'up' : down ? 'down' : 'flat'
    const arrow = up ? '▲' : down ? '▼' : '●'
    h += `<div class="fuel-trend ${cls}"><span class="dir">${arrow} ${esc(d.trend.direction)}</span><span class="desc">${esc(d.trend.change_ton_desc ? '预计' + d.trend.change_ton_desc : '')}${d.trend.change_liter_desc ? ' ' + esc(d.trend.change_liter_desc) : ''}</span><span class="date">⏱ ${esc(d.trend.next_adjustment_date || '')}</span></div>`
  }

  // 油价卡片网格
  if (Array.isArray(d.items) && d.items.length) {
    const palette = ['#f59e0b', '#6366f1', '#ec4899', '#10b981']
    h += '<div class="fuel-grid">'
    d.items.forEach((it, i) => {
      h += `<div class="fuel-card" style="--c:${palette[i % 4]}"><span class="name">${esc(it.name)}</span><span class="price">${esc(String(it.price != null ? (it.price.toFixed ? it.price.toFixed(2) : it.price) : ''))}<small>元/升</small></span></div>`
    })
    h += '</div>'
  }

  // 历史油价曲线（SVG）
  if (Array.isArray(d.history) && d.history.length > 1) {
    h += rFuelChart(d.history, d.history_region)
  }

  if (d.link)
    h += `<div class="fuel-link"><a href="${safeUrl(d.link)}" target="_blank" rel="noopener">数据来源详情 →</a></div>`
  c.innerHTML = h
}

// 油价历史曲线图（纯 SVG，无依赖）
function rFuelChart(rows, regionName) {
  const series = [
    { key: 'p92', name: '92#汽油', color: '#f59e0b' },
    { key: 'p95', name: '95#汽油', color: '#6366f1' },
    { key: 'p98', name: '98#汽油', color: '#ec4899' },
    { key: 'p0', name: '0#柴油', color: '#10b981' },
  ]
  const W = 560,
    H = 170,
    PADL = 34,
    PADR = 14,
    PADT = 14,
    PADB = 22
  const iw = W - PADL - PADR,
    ih = H - PADT - PADB
  const n = rows.length
  let min = Infinity,
    max = -Infinity
  rows.forEach((r) =>
    series.forEach((s) => {
      const v = r[s.key]
      if (v != null && !isNaN(v)) {
        if (v < min) min = v
        if (v > max) max = v
      }
    }),
  )
  if (!isFinite(min) || !isFinite(max)) return ''
  if (max - min < 0.4) {
    const mid = (max + min) / 2
    min = mid - 0.2
    max = mid + 0.2
  } else {
    const pad = (max - min) * 0.08
    min -= pad
    max += pad
  }
  const x = (i) => PADL + (n === 1 ? iw / 2 : (i / (n - 1)) * iw)
  const y = (v) => PADT + ih - ((v - min) / (max - min)) * ih
  let g = ''
  // 网格线 + Y 轴刻度
  for (let i = 0; i <= 4; i++) {
    const gy = PADT + (ih / 4) * i
    const val = (max - ((max - min) / 4) * i).toFixed(2)
    g += `<line x1="${PADL}" y1="${gy}" x2="${W - PADR}" y2="${gy}" class="fl-grid"/><text x="${PADL - 6}" y="${gy + 3}" class="fl-ylabel" text-anchor="end">${val}</text>`
  }
  // X 轴日期标注（首/中/尾）
  ;[0, Math.floor((n - 1) / 2), n - 1].forEach((i) => {
    const label = (rows[i].date || '').slice(2)
    g += `<text x="${x(i)}" y="${H - 8}" class="fl-xlabel" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${esc(label)}</text>`
  })
  // 折线 + 92# 面积渐变
  const first = series[0]
  let area = `M ${x(0)} ${y(rows[0][first.key])}`
  rows.forEach((r, i) => {
    if (i) area += ` L ${x(i)} ${y(r[first.key])}`
  })
  area += ` L ${x(n - 1)} ${PADT + ih} L ${x(0)} ${PADT + ih} Z`
  series.forEach((s) => {
    let pts = ''
    rows.forEach((r, i) => {
      const v = r[s.key]
      if (v != null && !isNaN(v)) pts += `${x(i)},${y(v)} `
    })
    g += `<polyline points="${pts.trim()}" fill="none" stroke="${s.color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`
  })
  // 92# 面积（在折线下层，重新拼）
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="fuel-chart-svg" role="img">`
  svg += `<defs><linearGradient id="fuelArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f59e0b" stop-opacity="0.18"/><stop offset="1" stop-color="#f59e0b" stop-opacity="0"/></linearGradient></defs>`
  svg += `<path d="${area}" fill="url(#fuelArea)"/>`
  svg += g
  // 最后一点高亮（92#）
  const lastV = rows[n - 1][first.key]
  if (lastV != null && !isNaN(lastV)) {
    svg += `<circle cx="${x(n - 1)}" cy="${y(lastV)}" r="3.2" fill="#f59e0b"/>`
    svg += `<text x="${x(n - 1)}" y="${y(lastV) - 7}" class="fl-last" text-anchor="end">${lastV.toFixed(2)}</text>`
  }
  svg += '</svg>'
  // 图例
  let legend = '<div class="fuel-legend">'
  series.forEach((s) => {
    legend += `<span><i style="background:${s.color}"></i>${s.name}</span>`
  })
  legend += '</div>'
  const title = regionName ? `${esc(regionName)} · 最近 ${n} 期调价走势` : `最近 ${n} 期调价走势`
  return `<div class="fuel-chart"><div class="fuel-chart-title">📈 ${title}</div>${svg}${legend}</div>`
}

// 金价：主价格大字 + 高低区间条 + localStorage 按日快照积累的趋势曲线 + 多品种瓷片
function goldHistory() {
  try {
    return JSON.parse(localStorage.getItem('goldHistory') || '{}')
  } catch {
    return {}
  }
}
function goldHistoryPush(date, price) {
  if (!date || price == null || Number.isNaN(Number(price))) return goldHistory()
  const h = goldHistory()
  h[date] = Number(price)
  const keys = Object.keys(h).sort()
  const trimmed = {}
  keys.slice(-30).forEach((k) => {
    trimmed[k] = h[k]
  })
  try {
    localStorage.setItem('goldHistory', JSON.stringify(trimmed))
  } catch {}
  return trimmed
}

function goldChartSVG(hist) {
  const entries = Object.entries(hist).sort((a, b) => (a[0] < b[0] ? -1 : 1))
  if (entries.length < 2) return ''
  const W = 360,
    H = 130,
    padT = 22,
    padB = 18,
    padX = 12
  const vals = entries.map((e) => e[1])
  const hi = Math.max(...vals),
    lo = Math.min(...vals)
  const span = hi - lo || 1
  const x = (i) => padX + ((W - padX * 2) * i) / (entries.length - 1)
  const y = (v) => padT + ((hi - v) / span) * (H - padT - padB)
  const pts = vals.map((v, i) => ({ X: x(i), Y: y(v) }))
  let line = `M ${pts[0].X.toFixed(1)} ${pts[0].Y.toFixed(1)}`
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i],
      mx = (a.X + b.X) / 2
    line += ` C ${mx.toFixed(1)} ${a.Y.toFixed(1)}, ${mx.toFixed(1)} ${b.Y.toFixed(1)}, ${b.X.toFixed(1)} ${b.Y.toFixed(1)}`
  }
  const area = line + ` L ${pts[pts.length - 1].X.toFixed(1)} ${H - padB} L ${pts[0].X.toFixed(1)} ${H - padB} Z`
  let s = `<svg class="gold-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="金价走势">`
  s += `<defs><linearGradient id="goldGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f59e0b" stop-opacity="0.3"/><stop offset="1" stop-color="#f59e0b" stop-opacity="0"/></linearGradient></defs>`
  ;[0.35, 0.7].forEach(
    (f) =>
      (s += `<line x1="${padX}" x2="${W - padX}" y1="${(H * f).toFixed(1)}" y2="${(H * f).toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 5" stroke-width="0.5"/>`),
  )
  s += `<path d="${area}" fill="url(#goldGrad)"/>`
  s += `<path d="${line}" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round"/>`
  pts.forEach((p, i) => {
    if (i === 0 || i === pts.length - 1)
      s += `<circle cx="${p.X.toFixed(1)}" cy="${p.Y.toFixed(1)}" r="3" fill="#f59e0b" stroke="var(--card)" stroke-width="1.5"/>`
  })
  s += `<text x="${padX}" y="${H - 4}" font-size="9" fill="var(--text-dimmer)">${esc(entries[0][0].slice(5))}</text>`
  s += `<text x="${W - padX}" y="${H - 4}" text-anchor="end" font-size="9" fill="var(--text-dimmer)">${esc(entries[entries.length - 1][0].slice(5))}</text>`
  s += `<text x="${(pts[pts.length - 1].X - 6).toFixed(1)}" y="${(pts[pts.length - 1].Y - 9).toFixed(1)}" text-anchor="end" font-size="11" font-weight="700" fill="#f59e0b">¥${esc(String(vals[vals.length - 1]))}</text>`
  s += `</svg>`
  return s
}

function rGold(d, c) {
  const main = (d.metals || []).find((m) => m.name === '今日金价') || (d.metals || [])[0]
  if (!main) return rJSON(d, c, true)
  const cur = Number(main.today_price || main.sell_price)
  const hist = goldHistoryPush(d.date, cur)
  const hi = Number(main.high_price),
    lo = Number(main.low_price)
  const pos =
    hi > lo && !Number.isNaN(hi) && !Number.isNaN(lo)
      ? Math.min(96, Math.max(4, Math.round(((cur - lo) / (hi - lo)) * 100)))
      : 50

  let h = `<div class="gold-head"><span class="gold-date">📅 ${esc(d.date || '')}</span>${main.updated ? `<span class="gold-upd">${esc(String(main.updated).slice(11))}</span>` : ''}</div>`
  h += `<div class="gold-hero"><div class="gold-price">¥${esc(String(cur))}<span class="gold-unit">/克</span></div><div class="gold-name">${esc(main.name)}</div></div>`
  if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
    h += `<div class="gold-range"><span class="gold-range-l">低 ¥${esc(String(lo))}</span><div class="gold-range-bar"><i style="left:${pos}%"></i></div><span class="gold-range-h">高 ¥${esc(String(hi))}</span></div>`
  }
  const chart = goldChartSVG(hist)
  if (chart) h += `<div class="gold-chart-wrap">${chart}</div>`
  else h += `<div class="gold-chart-tip">📈 已开始记录每日金价，明天起这里会出现趋势曲线</div>`
  const others = (d.metals || []).filter((m) => m !== main).slice(0, 8)
  if (others.length) {
    h += `<div class="gold-grid">${others.map((m) => `<div class="gold-tile"><span class="gold-tile-name">${esc(m.name)}</span><span class="gold-tile-val">¥${esc(String(m.today_price || m.sell_price || '-'))}</span></div>`).join('')}</div>`
  }
  c.innerHTML = h || rJSON(d, c, true)
}

function rLunar(d, c) {
  let h = '<div class="kv">'
  const s = d.solar || {},
    l = d.lunar || {}
  if (s.full)
    h += `<div class="kv-row"><span class="k">公历</span><span class="v">${esc(s.full)} ${esc(s.week_desc || '')}</span></div>`
  if (l.desc_short)
    h += `<div class="kv-row"><span class="k">农历</span><span class="v">${esc(l.desc_short)}</span></div>`
  const z = d.zodiac
  if (z && z.year)
    h += `<div class="kv-row"><span class="k">生肖</span><span class="v">${esc(z.year)}年 ${esc(z.month)}月 ${esc(z.day)}日 ${esc(z.hour)}时</span></div>`
  const t = d.term
  if (t && (t.today || t.stage?.name)) {
    const txt = t.today ? `今日${t.today}` : `${t.stage.name} 第${t.stage.position}天`
    h += `<div class="kv-row"><span class="k">节气</span><span class="v">${esc(txt)}</span></div>`
  }
  if (d.constellation?.name)
    h += `<div class="kv-row"><span class="k">星座</span><span class="v">${esc(d.constellation.name)}</span></div>`
  const f = d.festival
  const ftxt = f ? f.both_desc || [f.solar, f.lunar].filter(Boolean).join('、') : ''
  if (ftxt) h += `<div class="kv-row"><span class="k">节日</span><span class="v">${esc(ftxt)}</span></div>`
  if (d.phase?.name)
    h += `<div class="kv-row"><span class="k">月相</span><span class="v">${esc(d.phase.name)}</span></div>`
  const fo = d.fortune
  if (fo) {
    if (fo.today_luck)
      h += `<div class="kv-row"><span class="k">今日运势</span><span class="v">${esc(fo.today_luck)}</span></div>`
    if (fo.career) h += `<div class="kv-row"><span class="k">事业</span><span class="v">${esc(fo.career)}</span></div>`
    if (fo.money) h += `<div class="kv-row"><span class="k">财运</span><span class="v">${esc(fo.money)}</span></div>`
    if (fo.love) h += `<div class="kv-row"><span class="k">感情</span><span class="v">${esc(fo.love)}</span></div>`
  }
  const tb = d.taboo?.day
  if (tb) {
    if (tb.recommends)
      h += `<div class="kv-row"><span class="k">宜</span><span class="v">${esc(tb.recommends)}</span></div>`
    if (tb.avoids) h += `<div class="kv-row"><span class="k">忌</span><span class="v">${esc(tb.avoids)}</span></div>`
  }
  h += '</div>'
  c.innerHTML = h
}

function rBing(d, c) {
  let h = ''
  if (d.cover) {
    // cover 为 1920x1080，cover_4k 为 UHD 原图；缺字段时按必应命名规则派生，
    // 保证「看大图」与「下载 4K」两条路径都能拿到最大尺寸
    const cover4k = d.cover_4k || d.cover.replace('_1920x1080.jpg', '_UHD.jpg')
    // 图片包成新标签链接（而不是挂 click 处理器）：中键/右键「在新标签打开」
    // 也能用，且 target="_blank" 天然不受弹窗拦截影响。
    // 目标是独立的幻灯片页（今日 + 往期，可切换），而不是直接甩一张大图
    h += `<a class="img-wrap ratio-banner bing-open" href="/wallpaper.html" target="_blank" rel="noopener noreferrer" title="点击可查看今日及往期壁纸"><img src="${esc(d.cover)}" alt="bing" loading="lazy" decoding="async"><span class="bing-open-hint">点击可查看今日及往期壁纸</span></a>`
    h += `<div class="bing-dl">
      <button class="bing-dl-btn" data-url="${esc(d.cover)}">⬇ 1080P 高清</button>
      <button class="bing-dl-btn primary" data-url="${esc(cover4k)}">⬇ 4K 原图</button>
    </div>`
  }
  h += '<div class="kv">'
  if (d.copyright)
    h += `<div class="kv-row"><span class="k">描述</span><span class="v">${esc(d.copyright)}</span></div>`
  if (d.update_date)
    h += `<div class="kv-row"><span class="k">日期</span><span class="v">${esc(d.update_date)}</span></div>`
  h += '</div>'
  c.innerHTML = h
  // 下载：bing 图跨域，download 属性不生效，优先 fetch blob 触发保存，失败回退新窗口打开
  c.querySelectorAll('.bing-dl-btn').forEach((btn) => {
    btn.onclick = async () => {
      const url = btn.dataset.url
      const label = btn.textContent
      btn.disabled = true
      btn.textContent = '下载中…'
      try {
        const blob = await (await fetch(url)).blob()
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = 'bing-wallpaper-' + Date.now() + (url.includes('_UHD') ? '-4k' : '-1080p') + '.jpg'
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(a.href), 3000)
      } catch {
        window.open(url, '_blank')
      }
      btn.disabled = false
      btn.textContent = label
    }
  })
}

// 免费游戏空态（Epic/Steam 共用）：居中图标 + 主文案 + 副说明，比单行灰字更明显
const EMPTY_GAMES_HTML = `<div class="empty-state"><span class="es-icon">🎁</span><span class="es-text">暂无免费游戏</span><span class="es-sub">新活动上线后会显示在这里</span></div>`

function rEpic(d, c) {
  if (!Array.isArray(d)) return rJSON(d, c)
  if (!d.length) {
    c.innerHTML = EMPTY_GAMES_HTML
    return
  }
  let h = ''
  d.forEach((g) => {
    h += '<div class="game-card">'
    if (g.cover)
      h += `<div class="img-wrap ratio-banner"><img src="${esc(g.cover)}" alt="${esc(g.title)}" loading="lazy" decoding="async" onerror="this.style.display='none'"></div>`
    h += `<div class="game-title">🎮 ${esc(g.title)}</div>`
    if (g.description)
      h += `<div class="desc">${esc(g.description.slice(0, 80))}${g.description.length > 80 ? '…' : ''}</div>`
    if (g.is_free_now) h += '<span class="game-free">免费</span>'
    if (g.free_end) h += ` <span class="game-end">截止 ${esc(g.free_end)}</span>`
    if (g.link)
      h += `<div class="game-claim"><a href="${safeUrl(g.link)}" target="_blank" rel="noopener">领取 →</a></div>`
    h += '</div>'
  })
  c.innerHTML = h
}

// Steam 免费游戏：复用 epic 的卡片样式
function rSteam(d, c) {
  if (!Array.isArray(d)) return rJSON(d, c)
  if (!d.length) {
    c.innerHTML = EMPTY_GAMES_HTML
    return
  }
  let h = ''
  d.forEach((g) => {
    h += '<div class="game-card">'
    if (g.cover)
      h += `<div class="img-wrap ratio-capsule"><img src="${esc(g.cover)}" alt="${esc(g.title)}" loading="lazy" decoding="async" onerror="this.style.display='none'"></div>`
    h += `<div class="game-title">🎮 ${esc(g.title)}</div>`
    if (g.is_free_now) h += '<span class="game-free">免费</span>'
    if (g.original_price) h += ` <span class="game-orig">${esc(g.original_price)}</span>`
    if (g.link)
      h += `<div class="game-claim"><a href="${safeUrl(g.link)}" target="_blank" rel="noopener">领取 →</a></div>`
    h += '</div>'
  })
  c.innerHTML = h
}

// 酷安热榜
function rKuan(d, c) {
  if (!d || !d.topics) return rJSON(d, c)
  let h = ''
  d.topics.forEach((t, i) => {
    const cls = i < 3 ? 'top' + (i + 1) : ''
    // 话题封面优先，缺失时回退方形 logo 图标
    const icon = t.logo || t.cover || ''
    let meta = ''
    if (t.hotness) meta += `<span class="hot">🔥 ${esc(String(t.hotness))}</span>`
    if (t.followers) meta += ` · 👥 ${esc(String(t.followers))}`
    if (t.comments) meta += ` · 💬 ${esc(String(t.comments))}`
    if (t.rating && t.rating.score) meta += ` · ⭐ ${esc(String(t.rating.score))}`
    if (icon) {
      h += `<div class="item with-poster with-cover">`
      h += `<img class="poster cover-square" src="${esc(icon)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none'">`
      h += `<div class="body-wrap">`
      h += `<a href="${safeUrl(t.url)}" target="_blank" rel="noopener"><span class="rank ${cls}">${i + 1}</span> ${esc(t.title)}</a>`
      if (meta) h += `<div class="meta">${meta}</div>`
      h += '</div></div>'
    } else {
      h += `<div class="item"><span class="rank ${cls}">${i + 1}</span><div class="body">`
      h += `<a href="${safeUrl(t.url)}" target="_blank" rel="noopener">${esc(t.title)}</a>`
      if (meta) h += `<div class="meta">${meta}</div>`
      h += '</div></div>'
    }
  })
  c.innerHTML = h
}

// 36氪热榜
function r36Kr(d, c) {
  if (!Array.isArray(d)) return rJSON(d, c)
  let h = ''
  d.forEach((e, i) => {
    const cls = i < 3 ? 'top' + (i + 1) : ''
    const cover = e.cover || ''
    let meta = ''
    if (e.hot) meta += `<span class="hot">🔥 ${esc(e.hot_desc || String(e.hot))}</span>`
    if (e.author) meta += ` · ${esc(e.author)}`
    if (e.praise) meta += ` · 👍 ${esc(String(e.praise))}`
    if (cover) {
      h += `<div class="item with-poster with-cover">`
      h += `<img class="poster cover-square" src="${esc(cover)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none'">`
      h += `<div class="body-wrap">`
      h += `<a href="${safeUrl(e.link)}" target="_blank" rel="noopener"><span class="rank ${cls}">${e.rank || i + 1}</span> ${esc(e.title)}</a>`
      if (meta) h += `<div class="meta">${meta}</div>`
      h += '</div></div>'
    } else {
      h += `<div class="item"><span class="rank ${cls}">${e.rank || i + 1}</span><div class="body">`
      h += `<a href="${safeUrl(e.link)}" target="_blank" rel="noopener">${esc(e.title)}</a>`
      if (meta) h += `<div class="meta">${meta}</div>`
      h += '</div></div>'
    }
  })
  c.innerHTML = h
}

// Reddit 热帖
function rReddit(d, c) {
  if (!Array.isArray(d)) return rJSON(d, c)
  let h = ''
  d.forEach((e, i) => {
    h += `<div class="item"><span class="rank ${i < 3 ? 'top' + (i + 1) : ''}">${e.rank || i + 1}</span><div class="body">`
    h += `<a href="${safeUrl(e.link)}" target="_blank" rel="noopener">${esc(e.title)}</a>`
    let meta = ''
    if (e.subreddit) meta += `<span class="hot">r/${esc(e.subreddit)}</span>`
    if (e.author) meta += ` · u/${esc(e.author)}`
    if (meta) h += `<div class="meta">${meta}</div>`
    h += '</div></div>'
  })
  c.innerHTML = h
}

// 少数派热榜
function rSspai(d, c) {
  if (!Array.isArray(d)) return rJSON(d, c)
  let h = ''
  d.forEach((e, i) => {
    const cls = i < 3 ? 'top' + (i + 1) : ''
    const cover = e.cover || ''
    let meta = ''
    if (e.hot) meta += `<span class="hot">👍 ${esc(String(e.hot))}</span>`
    if (e.author) meta += ` · ${esc(e.author)}`
    if (e.comments) meta += ` · 💬 ${esc(String(e.comments))}`
    if (cover) {
      h += `<div class="item with-poster with-cover">`
      h += `<img class="poster cover-square" src="${esc(cover)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none'">`
      h += `<div class="body-wrap">`
      h += `<a href="${safeUrl(e.link)}" target="_blank" rel="noopener"><span class="rank ${cls}">${e.rank || i + 1}</span> ${esc(e.title)}</a>`
      if (meta) h += `<div class="meta">${meta}</div>`
      h += '</div></div>'
    } else {
      h += `<div class="item"><span class="rank ${cls}">${e.rank || i + 1}</span><div class="body">`
      h += `<a href="${safeUrl(e.link)}" target="_blank" rel="noopener">${esc(e.title)}</a>`
      if (meta) h += `<div class="meta">${meta}</div>`
      h += '</div></div>'
    }
  })
  c.innerHTML = h
}

// 虎嗅热榜
function rHuxiu(d, c) {
  if (!Array.isArray(d)) return rJSON(d, c)
  let h = ''
  d.forEach((e, i) => {
    const cls = i < 3 ? 'top' + (i + 1) : ''
    const cover = e.cover || ''
    let meta = ''
    if (e.hot) meta += `<span class="hot">🔥 ${esc(String(e.hot))}</span>`
    if (e.author) meta += ` · ${esc(e.author)}`
    if (e.comments) meta += ` · 💬 ${esc(String(e.comments))}`
    if (cover) {
      h += `<div class="item with-poster with-cover">`
      h += `<img class="poster cover-square" src="${esc(cover)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none'">`
      h += `<div class="body-wrap">`
      h += `<a href="${safeUrl(e.link)}" target="_blank" rel="noopener"><span class="rank ${cls}">${e.rank || i + 1}</span> ${esc(e.title)}</a>`
      if (meta) h += `<div class="meta">${meta}</div>`
      h += '</div></div>'
    } else {
      h += `<div class="item"><span class="rank ${cls}">${e.rank || i + 1}</span><div class="body">`
      h += `<a href="${safeUrl(e.link)}" target="_blank" rel="noopener">${esc(e.title)}</a>`
      if (meta) h += `<div class="meta">${meta}</div>`
      h += '</div></div>'
    }
  })
  c.innerHTML = h
}

function rNCM(d, c) {
  if (!Array.isArray(d)) return rJSON(d, c)
  let h = ''
  d.slice(0, 20).forEach((r, i) => {
    const cls = i < 3 ? `top${i + 1}` : ''
    const artistNames = (r.artist || []).map((a) => a.name).join('、')
    // 专辑封面：升级 https 并请求 100x100 缩略图，网易云 CDN 无防盗链
    const cover = r.album?.cover ? `https://${r.album.cover.replace(/^https?:\/\//, '')}?param=100y100` : ''
    let meta = ''
    if (artistNames) meta += esc(artistNames)
    if (r.album?.name) meta += ` · ${esc(r.album.name)}`
    if (r.duration_desc) meta += ` · ${esc(r.duration_desc)}`
    if (cover) {
      // 封面模式：序号内联在标题行首（与流媒体榜 rSimkl 一致）
      h += `<div class="item with-poster with-cover">`
      h += `<img class="poster cover-square" src="${esc(cover)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none'">`
      h += `<div class="body-wrap">`
      h += r.link
        ? `<a href="${safeUrl(r.link)}" target="_blank" rel="noopener"><span class="rank ${cls}">${i + 1}</span> ${esc(r.title)}</a>`
        : `<span class="t"><span class="rank ${cls}">${i + 1}</span> ${esc(r.title)}</span>`
      if (meta) h += `<div class="meta">${meta}</div>`
      h += '</div></div>'
    } else {
      // 无封面时回退原有布局
      h += `<div class="item"><span class="rank ${cls}">${i + 1}</span><div class="body">`
      h += r.link
        ? `<a href="${safeUrl(r.link)}" target="_blank" rel="noopener">${esc(r.title)}</a>`
        : `<span class="t">${esc(r.title)}</span>`
      if (meta) h += `<div class="meta">${meta}</div>`
      h += '</div></div>'
    }
  })
  c.innerHTML = h
}

function rMaoyan(d, c) {
  let h = ''
  if (d.update_time)
    h += `<div class="kv-row"><span class="k">📅</span><span class="v">${esc(d.update_time)}</span></div>`
  const m = d.movie || d
  if (m.box_office_desc)
    h += `<div class="kv-row"><span class="k">总票房</span><span class="v" style="font-size:15px;font-weight:700;color:var(--warn);">${esc(m.box_office_desc || '')}</span></div>`
  if (m.list) {
    m.list.slice(0, 10).forEach((it, i) => {
      const cls = i < 3 ? `top${i + 1}` : ''
      h += `<div class="item"><span class="rank ${cls}">${i + 1}</span><div class="body"><span class="t">${esc(it.movie_name)}</span><div class="meta">票房 ${esc(it.box_office_desc || '')} · ${esc(it.sum_box_desc || '')} <span class="hot">🔥${esc(it.box_rate || '')}</span></div></div></div>`
    })
  }
  c.innerHTML = h || '<div class="placeholder">暂无数据</div>'
}

// 猫眼在映 / 待映影片：复用带海报的榜单行（与豆瓣周榜、百度电视剧榜同一套样式）
function rMaoyanMovie(d, c) {
  const list = Array.isArray(d) ? d : (d && d.list) || []
  if (!list.length) {
    c.innerHTML = '<div class="placeholder">暂无影片信息</div>'
    return
  }
  let h = ''
  list.forEach((m) => {
    const rank = m.rank || 0
    const cls = rank <= 3 ? `top${rank}` : ''
    const meta = []
    if (m.score) meta.push(`⭐ ${esc(m.score)}`)
    if (m.wish_desc) meta.push(`❤️ ${esc(m.wish_desc)}人想看`)
    // 在映条目 show_info 是排片信息（含「影院/场次」），与上映日期一并展示；
    // 待映条目无排片，优先展示上映日期
    const isShowing = !!m.show_info && /影院|场/.test(m.show_info)
    if (isShowing) meta.push(esc(m.show_info))
    if (m.coming_title) meta.push(`📅 ${esc(m.coming_title)}`)
    else if (!isShowing && m.release_date) meta.push(`📅 ${esc(m.release_date)}`)
    const titleHtml = m.link
      ? `<a href="${safeUrl(m.link)}" target="_blank" rel="noopener"><span class="rank ${cls}">${rank}</span> ${esc(m.movie_name)}</a>`
      : `<span class="t"><span class="rank ${cls}">${rank}</span> ${esc(m.movie_name)}</span>`
    const bodyInner =
      titleHtml +
      (meta.length ? `<div class="meta">${meta.join(' · ')}</div>` : '') +
      (m.star
        ? `<div class="desc">主演 ${esc(String(m.star).slice(0, 40))}${String(m.star).length > 40 ? '…' : ''}</div>`
        : '')
    // 单条无海报则走无图布局
    if (m.cover) {
      h +=
        `<div class="item with-poster"><img class="poster" src="${esc(m.cover)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none'">` +
        `<div class="body-wrap">${bodyInner}</div></div>`
    } else {
      h += `<div class="item"><span class="rank ${cls}">${rank}</span><div class="body">${bodyInner}</div></div>`
    }
  })
  c.innerHTML = h
}

// 百度电视剧 / 电影榜：海报行 + 类型/热度 + 主演（上游 show 标签已由后端结构化）
function rBaiduShow(d, c) {
  if (!Array.isArray(d) || !d.length) {
    c.innerHTML = '<div class="placeholder">暂无数据</div>'
    return
  }
  let h = ''
  d.forEach((it) => {
    const rank = it.rank || 0
    const cls = rank <= 3 ? `top${rank}` : ''
    const meta = []
    if (it.genre) meta.push(`🏷️ ${esc(it.genre)}`)
    if (it.score_desc) meta.push(`🔥 ${esc(it.score_desc)}`)
    const titleHtml = it.url
      ? `<a href="${safeUrl(it.url)}" target="_blank" rel="noopener"><span class="rank ${cls}">${rank}</span> ${esc(it.title)}</a>`
      : `<span class="t"><span class="rank ${cls}">${rank}</span> ${esc(it.title)}</span>`
    const bodyInner =
      titleHtml +
      (meta.length ? `<div class="meta">${meta.join(' · ')}</div>` : '') +
      (it.actors ? `<div class="desc">主演 ${esc(it.actors)}</div>` : '') +
      (it.desc
        ? `<div class="desc">${esc(String(it.desc).slice(0, 60))}${String(it.desc).length > 60 ? '…' : ''}</div>`
        : '')
    // 单条无海报则走无图布局
    if (it.cover) {
      h +=
        `<div class="item with-poster"><img class="poster" src="${esc(it.cover)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display='none'">` +
        `<div class="body-wrap">${bodyInner}</div></div>`
    } else {
      h += `<div class="item"><span class="rank ${cls}">${rank}</span><div class="body">${bodyInner}</div></div>`
    }
  })
  c.innerHTML = h
}

// 摸鱼日历：日期+状态徽标 → 倒计时瓷片 → 下个假期 → 周/月/年进度条 → 摸鱼语录
function rMoyu(d, c) {
  const d0 = d.date || {}
  const t = d.today || {}
  const p = d.progress || {}
  const cd = d.countdown || {}
  const nh = d.nextHoliday || {}
  const ch = d.currentHoliday

  // 状态徽标：法定/传统假期优先（排除英文星期名），其次休息日/工作日
  let statusBadge = ''
  if (ch && ch.name && t.isHoliday && !/sunday|saturday/i.test(String(ch.name))) {
    statusBadge = `<span class="moyu-badge holiday">🎉 ${esc(String(ch.name))}假期 · 第 ${esc(String(ch.dayOfHoliday))} 天</span>`
  } else if (t.isWorkday === false) {
    statusBadge = `<span class="moyu-badge rest">🌴 休息日</span>`
  } else {
    statusBadge = `<span class="moyu-badge work">💼 工作日</span>`
  }

  const lunarTxt = d0.lunar ? `农历${esc(String(d0.lunar.monthCN))}${esc(String(d0.lunar.dayCN))}` : ''
  let h = `<div class="moyu-head">
    <div class="moyu-date"><b>${esc(String(d0.gregorian || '').slice(5))}</b><span>${esc(d0.weekday || '')}${lunarTxt ? ' · ' + lunarTxt : ''}</span></div>
    ${statusBadge}
  </div>`

  const tiles = [
    ['💼', '距周五', cd.toFriday],
    ['🏖️', '距周末', cd.toWeekEnd],
    ['📅', '距月末', cd.toMonthEnd],
    ['🎊', '距年末', cd.toYearEnd],
  ].filter((x) => x[2] != null)
  if (tiles.length) {
    h += `<div class="moyu-tiles">${tiles.map(([ic, k, v]) => `<div class="moyu-tile"><span class="ic">${ic}</span><div class="tx"><span class="k">${esc(k)}</span><span class="v">${esc(String(v))}<i> 天</i></span></div></div>`).join('')}</div>`
  }

  if (nh.name) {
    h += `<div class="moyu-next">🎊 下一个假期 <b>${esc(String(nh.name))}</b><span>${esc(String(nh.date || ''))} · 放 ${esc(String(nh.duration))} 天 · 还有 <b>${esc(String(nh.until))}</b> 天</span></div>`
  }

  ;[
    ['week', '本周'],
    ['month', '本月'],
    ['year', '本年'],
  ].forEach(([k, label]) => {
    const pr = p[k]
    if (pr && pr.percentage != null) {
      h += `<div class="moyu-progress"><div class="moyu-progress-label"><span>${label}进度</span><span>${esc(String(pr.percentage))}% · 第 ${esc(String(pr.passed))}/${esc(String(pr.total))} 天</span></div><div class="moyu-progress-bar"><i style="width:${Math.min(100, pr.percentage)}%"></i></div></div>`
    }
  })

  if (d.moyuQuote) h += `<div class="moyu-quote">🐟 ${esc(d.moyuQuote)}</div>`
  c.innerHTML = h || '<div class="placeholder">暂无数据</div>'
}

// WHOIS：域名头 + 到期倒计时徽标（临期变色）+ 数据瓦片 + NS + 状态 pills
function rWhois(d, c) {
  let remain = null
  if (d.expires_at) remain = Math.ceil((Number(d.expires_at) - Date.now()) / 86400000)
  const expColor =
    remain == null ? 'var(--text-dim)' : remain < 30 ? 'var(--error)' : remain < 180 ? '#f59e0b' : 'var(--success)'

  let h = `<div class="whois-dom"><span class="whois-name">${esc(d.domain || '')}</span>${d.dnssec ? '<span class="whois-dnssec" title="已启用 DNSSEC">DNSSEC</span>' : ''}</div>`
  if (d.expires) {
    h += `<div class="whois-exp"><span class="k">到期时间</span><b>${esc(d.expires)}</b>${remain != null ? `<span class="whois-remain" style="color:${expColor};border-color:${expColor}">剩 ${remain} 天</span>` : ''}</div>`
  }
  h += `<div class="ht-tiles">${htTile('注册商', d.registrar)}${htTile('创建日期', d.created)}${htTile('更新日期', d.updated)}${htTile('注册时长', d.duration_desc || d.duration)}</div>`
  if (d.nameservers?.length) {
    h += `<div class="whois-ns"><span class="k">DNS 服务器</span><div>${d.nameservers
      .slice(0, 6)
      .map((ns) => `<code>${esc(ns)}</code>`)
      .join('')}</div></div>`
  }
  if (d.status?.length) {
    h += `<div class="whois-status">${d.status
      .slice(0, 6)
      .map((s) => `<span class="whois-pill" title="${esc(s)}">${esc(s)}</span>`)
      .join('')}</div>`
  }
  c.innerHTML = h
}

// IP 查询：IP 大字 + 归属瓦片 + OSM 地图链接
function rIP(d, c) {
  const loc = [d.country, d.prov, d.city].filter(Boolean).join(' · ')
  let h = `<div class="ip-hero"><span class="ip-label">📍 ${esc(d.ip || '--')}</span></div>`
  h += `<div class="ht-tiles">${htTile('国家/地区', loc)}${htTile('运营商', d.isp)}${htTile('时区', d.timezone)}${htTile('AS 号', d.asnumber)}${htTile('邮编', d.zipcode)}${htTile('数据源', d.source)}</div>`
  const lat = parseFloat(d.lat),
    lng = parseFloat(d.lng)
  if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
    h += `<a class="ip-map" href="https://www.openstreetmap.org/?mlat=${encodeURIComponent(d.lat)}&mlon=${encodeURIComponent(d.lng)}#map=11/${encodeURIComponent(d.lat)}/${encodeURIComponent(d.lng)}" target="_blank" rel="noopener">🗺️ 在 OpenStreetMap 上查看大致位置 →</a>`
  }
  c.innerHTML = h
}

// 密码强度检测：分数色带 + 强度/破解耗时 + 字符集勾选 + 改进建议
function rPwdChk(d, c) {
  const score = Math.min(100, Math.max(0, Number(d.score) || 0))
  const color = score >= 80 ? 'var(--success)' : score >= 50 ? '#f59e0b' : 'var(--error)'
  const ca = d.character_analysis || {}
  const sets = [
    ['小写字母', ca.has_lowercase],
    ['大写字母', ca.has_uppercase],
    ['数字', ca.has_numbers],
    ['特殊符号', ca.has_symbols],
  ]

  let h = `<div class="pwchk-hero">
    <div class="pwchk-score" style="color:${color}"><b>${score}</b><span>/100</span></div>
    <div class="pwchk-side">
      <span class="pwchk-crack">🔓 破解耗时 <b>${esc(d.time_to_crack || '-')}</b></span>
    </div>
    <span class="pwchk-strength" style="background:${color}">${esc(d.strength || '未知')}</span>
  </div>
  <div class="pwchk-bar"><i style="width:${score}%;background:${color}"></i></div>
  <div class="ht-tiles">${htTile('密码长度', d.length)}${htTile('熵值', d.entropy != null ? `${d.entropy} bits` : null)}${htTile('字符多样度', ca.character_variety != null ? `${ca.character_variety}%` : null)}${htTile('被测密码', d.password)}</div>
  <div class="pwchk-sets">${sets.map(([k, v]) => `<span class="pwchk-set ${v ? 'on' : ''}">${v ? '✓' : '✗'} ${k}</span>`).join('')}</div>`
  const recs = Array.isArray(d.recommendations) ? d.recommendations : []
  if (recs.length)
    h += `<div class="pwchk-recs">${recs
      .slice(0, 4)
      .map((r) => `<div class="pwchk-rec">💡 ${esc(r)}</div>`)
      .join('')}</div>`
  c.innerHTML = h
}

// JS 题目：题目排版 + 代码块（可复制）+ 可点击选项答题（答后揭晓正确项与解析）
function rJS(d, c) {
  let ansIdx = -1
  if (typeof d.answer === 'number') ansIdx = d.answer
  else if (typeof d.answer === 'string') {
    const t = d.answer.trim()
    if (/^[A-Da-d]$/.test(t)) {
      // 字母答案（"A"-"D"），上游接口返回的就是这种
      ansIdx = t.toUpperCase().charCodeAt(0) - 65
    } else {
      const byText = Array.isArray(d.options) ? d.options.indexOf(d.answer) : -1
      const byNum = Number(t)
      ansIdx = byText >= 0 ? byText : Number.isInteger(byNum) ? byNum : -1
    }
  }

  let h = `<div class="jsq"><div class="jsq-q"><span class="jsq-no">Q${esc(String(d.id ?? ''))}</span><span class="jsq-qt">${esc(d.question || '')}</span></div>`
  if (d.code) {
    h += `<div class="jsq-code"><button class="jsq-copy" type="button">复制</button><pre><code>${esc(d.code)}</code></pre></div>`
  }
  if (Array.isArray(d.options)) {
    h += `<div class="jsq-opts">${d.options.map((opt, i) => `<button class="jsq-opt" type="button" data-i="${i}"><span class="jsq-opt-no">${String.fromCharCode(65 + i)}</span>${esc(opt)}</button>`).join('')}</div>`
    h += `<div class="jsq-verdict" hidden></div>`
  }
  if (d.explanation)
    h += `<div class="jsq-exp" hidden><span class="jsq-exp-t">💡 解析</span>${esc(d.explanation)}</div>`
  h += `</div>`
  c.innerHTML = h

  const opts = [...c.querySelectorAll('.jsq-opt')]
  const verdict = c.querySelector('.jsq-verdict')
  const exp = c.querySelector('.jsq-exp')
  const copyBtn = c.querySelector('.jsq-copy')
  if (copyBtn) {
    copyBtn.onclick = () => {
      navigator.clipboard
        .writeText(d.code || '')
        .then(() => {
          copyBtn.textContent = '已复制 ✓'
          setTimeout(() => {
            copyBtn.textContent = '复制'
          }, 1500)
        })
        .catch(() => {})
    }
  }
  if (!opts.length || ansIdx < 0) {
    if (exp) exp.hidden = false
    return
  }

  let done = false
  opts.forEach((btn) => {
    btn.onclick = () => {
      if (done) return
      done = true
      const pick = Number(btn.dataset.i)
      const correct = pick === ansIdx
      opts.forEach((b, i) => {
        b.disabled = true
        if (i === ansIdx) b.classList.add('correct')
        else if (i === pick) b.classList.add('wrong')
      })
      if (verdict) {
        verdict.textContent = correct ? '✓ 答对了！' : `✗ 正确答案是 ${String.fromCharCode(65 + ansIdx)}`
        verdict.className = 'jsq-verdict ' + (correct ? 'ok' : 'bad')
        verdict.hidden = false
      }
      if (exp) exp.hidden = false
    }
  })
}

// 汇率：基准 + 常用币种列表 + 金额换算计算器（纯前端，基于已加载的 rates）
// 汇率：瓷片格展示常用币种（每 100 基准货币）+ 换算计算器（支持币种互换）
// 用货币符号而非国旗 emoji：Windows 不渲染区域旗帜，会退化成字母对
const EX_SYMBOLS = {
  CNY: '¥',
  USD: '$',
  EUR: '€',
  JPY: '¥',
  GBP: '£',
  HKD: 'HK$',
  KRW: '₩',
  AUD: 'A$',
  CAD: 'C$',
  SGD: 'S$',
  TWD: 'NT$',
  THB: '฿',
  RUB: '₽',
  INR: '₹',
  CHF: 'Fr',
  NZD: 'NZ$',
  MYR: 'RM',
  PHP: '₱',
  VND: '₫',
  TRY: '₺',
  BRL: 'R$',
  ZAR: 'R',
}

function rExchange(d, c) {
  const base = d.base_code || 'CNY'
  const rates = {}
  if (Array.isArray(d.rates))
    d.rates.forEach((r) => {
      rates[r.currency] = r.rate
    })
  const popular = ['USD', 'EUR', 'JPY', 'GBP', 'HKD', 'KRW', 'AUD', 'CAD', 'SGD', 'TWD'].filter((c) => rates[c] != null)
  const sym = (code) => EX_SYMBOLS[code] || '¤'

  // 头部：基准徽标 + 更新时间
  let h = `<div class="ex-head"><span class="ex-base">基准 <b>${esc(base)}</b></span>${d.updated ? `<span class="ex-upd">${esc(d.updated)}</span>` : ''}</div>`

  // 常用币种瓷片：每 100 基准货币兑换值（比小数直观，同银行牌价习惯）
  h += `<div class="ex-tiles">${popular
    .map((code) => {
      const v = rates[code] * 100
      const vs = v >= 100 ? v.toLocaleString('zh-CN', { maximumFractionDigits: 1 }) : v.toFixed(2)
      return `<div class="ex-tile"><span class="ex-sym">${esc(sym(code))}</span><div class="ex-tile-tx"><span class="ex-code">${code}</span><span class="ex-val">${vs}</span></div></div>`
    })
    .join('')}</div>`

  // 换算计算器：金额+源币种在上，结果+目标币种在下，中间互换按钮
  const allCodes = Object.keys(rates).sort()
  h += `<div class="ex-calc">
    <div class="ex-calc-row">
      <input class="ex-amount" type="number" min="0" value="100" inputmode="decimal" aria-label="金额">
      <select class="ex-from" aria-label="源币种">${allCodes.map((cd) => `<option value="${esc(cd)}"${cd === base ? ' selected' : ''}>${esc(cd)}</option>`).join('')}</select>
    </div>
    <button class="ex-swap" type="button" title="交换币种" aria-label="交换币种">
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v13"/><path d="M3.5 7.5 7 4l3.5 3.5"/><path d="M17 20V7"/><path d="M13.5 16.5 17 20l3.5-3.5"/></svg>
    </button>
    <div class="ex-calc-row">
      <div class="ex-result">--</div>
      <select class="ex-to" aria-label="目标币种">${allCodes.map((cd) => `<option value="${esc(cd)}"${cd === popular[0] ? ' selected' : ''}>${esc(cd)}</option>`).join('')}</select>
    </div>
  </div>`

  c.innerHTML = h

  const amountEl = c.querySelector('.ex-amount')
  const fromEl = c.querySelector('.ex-from')
  const toEl = c.querySelector('.ex-to')
  const resultEl = c.querySelector('.ex-result')
  function calc() {
    const amt = parseFloat(amountEl.value) || 0
    const from = fromEl.value,
      to = toEl.value
    const fr = rates[from],
      tr = rates[to]
    if (fr == null || tr == null) {
      resultEl.textContent = '无该币种汇率'
      return
    }
    const out = ((amt * tr) / fr).toLocaleString('zh-CN', { maximumFractionDigits: 4 })
    resultEl.innerHTML = `<span class="ex-res-num">${out}</span><span class="ex-res-code">${esc(to)}</span>`
  }
  amountEl.oninput = calc
  fromEl.onchange = calc
  toEl.onchange = calc
  c.querySelector('.ex-swap').onclick = () => {
    const tmp = fromEl.value
    fromEl.value = toEl.value
    toEl.value = tmp
    calc()
  }
  calc()
}

function rJSON(d, c) {
  c.innerHTML = `<div class="json-view">${esc(JSON.stringify(d, null, 2))}</div>`
}

// ============ 通用工具复制助手 ============
function toolBindCopy(c) {
  c.querySelectorAll('[data-copy-text]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation()
      const text = btn.dataset.copyText
      if (!text) return
      navigator.clipboard
        .writeText(text)
        .then(() => {
          const orig = btn.textContent
          btn.textContent = '已复制 ✓'
          btn.classList.add('copied')
          setTimeout(() => {
            btn.textContent = orig
            btn.classList.remove('copied')
          }, 1200)
        })
        .catch(() => {})
    }
  })
}

// ============ 实用工具 1: Unix 时间戳转换 ============
function rTimestamp(_, c) {
  if (c._tsTimer) clearInterval(c._tsTimer)
  const pad = (n) => String(n).padStart(2, '0')
  const fmtD = (d) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`

  const nowSec = Math.floor(Date.now() / 1000)
  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-hero-box">
        <div class="tool-hero-top">
          <span class="tool-tag-live"><span class="tool-pulse-dot"></span> 实时时间戳</span>
          <span class="tool-hero-time" id="tsHeroClock">--</span>
        </div>
        <div class="tool-ts-chips">
          <div class="tool-ts-chip">
            <span class="tool-chip-label">秒 (10位)</span>
            <code class="tool-chip-val" id="tsSecVal">${nowSec}</code>
            <button class="tool-btn-sm" type="button" id="tsCopySec">复制</button>
          </div>
          <div class="tool-ts-chip">
            <span class="tool-chip-label">毫秒 (13位)</span>
            <code class="tool-chip-val" id="tsMsVal">${Date.now()}</code>
            <button class="tool-btn-sm" type="button" id="tsCopyMs">复制</button>
          </div>
        </div>
      </div>

      <div class="tool-section-t">时间戳 ➔ 标准日期时间</div>
      <div class="tool-ctrl-row">
        <input type="text" id="tsInTs" class="tool-input-txt" placeholder="输入10位或13位时间戳" value="${nowSec}" />
        <button type="button" id="tsBtnCalcTs" class="tool-btn-act">转换</button>
        <button type="button" id="tsBtnNowTs" class="tool-btn-dim">填入当前</button>
      </div>
      <div class="tool-stat-grid" id="tsOutDateGrid"></div>

      <div class="tool-section-t" style="margin-top:12px;">标准日期时间 ➔ 时间戳</div>
      <div class="tool-ctrl-row">
        <input type="text" id="tsInDate" class="tool-input-txt" placeholder="YYYY-MM-DD HH:mm:ss" value="${fmtD(new Date())}" />
        <button type="button" id="tsBtnCalcDate" class="tool-btn-act">转换</button>
        <button type="button" id="tsBtnNowDate" class="tool-btn-dim">当前时间</button>
      </div>
      <div class="tool-stat-grid" id="tsOutTsGrid"></div>
    </div>
  `

  const secEl = c.querySelector('#tsSecVal')
  const msEl = c.querySelector('#tsMsVal')
  const clockEl = c.querySelector('#tsHeroClock')
  const inTs = c.querySelector('#tsInTs')
  const outDateGrid = c.querySelector('#tsOutDateGrid')
  const inDate = c.querySelector('#tsInDate')
  const outTsGrid = c.querySelector('#tsOutTsGrid')

  const updateTicker = () => {
    const d = new Date()
    const ms = d.getTime()
    const sec = Math.floor(ms / 1000)
    if (secEl) secEl.textContent = sec
    if (msEl) msEl.textContent = ms
    if (clockEl) clockEl.textContent = fmtD(d)
  }
  updateTicker()
  c._tsTimer = setInterval(updateTicker, 1000)

  const convTsToDate = () => {
    const raw = (inTs.value || '').trim()
    if (!raw) return
    const n = Number(raw)
    if (isNaN(n)) {
      outDateGrid.innerHTML = '<div class="tool-err-tip">请输入有效的时间戳数值</div>'
      return
    }
    const ms = raw.length <= 10 ? n * 1000 : n
    const d = new Date(ms)
    if (isNaN(d.getTime())) {
      outDateGrid.innerHTML = '<div class="tool-err-tip">时间戳超出有效范围</div>'
      return
    }
    const bjStr = d.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
    const locStr = fmtD(d)
    const isoStr = d.toISOString()
    const relStr = relTime(ms) || '刚刚'

    outDateGrid.innerHTML = `
      <div class="tool-stat-cell">
        <span class="tool-stat-k">北京时间 (UTC+8)</span>
        <code class="tool-stat-v">${esc(bjStr)}</code>
        <button class="tool-btn-copy-mini" data-copy-text="${esc(bjStr)}">复制</button>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">本地系统时间</span>
        <code class="tool-stat-v">${esc(locStr)}</code>
        <button class="tool-btn-copy-mini" data-copy-text="${esc(locStr)}">复制</button>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">相对时间</span>
        <span class="tool-stat-v">${esc(relStr)}</span>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">ISO 8601</span>
        <code class="tool-stat-v tool-code-sm">${esc(isoStr)}</code>
        <button class="tool-btn-copy-mini" data-copy-text="${esc(isoStr)}">复制</button>
      </div>
    `
    toolBindCopy(outDateGrid)
  }

  const convDateToTs = () => {
    const raw = (inDate.value || '').trim().replace(/-/g, '/')
    if (!raw) return
    const d = new Date(raw)
    if (isNaN(d.getTime())) {
      outTsGrid.innerHTML = '<div class="tool-err-tip">日期格式无效，请按 YYYY-MM-DD HH:mm:ss 格式输入</div>'
      return
    }
    const ms = d.getTime()
    const sec = Math.floor(ms / 1000)
    outTsGrid.innerHTML = `
      <div class="tool-stat-cell">
        <span class="tool-stat-k">秒级时间戳 (10位)</span>
        <code class="tool-stat-v">${sec}</code>
        <button class="tool-btn-copy-mini" data-copy-text="${sec}">复制</button>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">毫秒时间戳 (13位)</span>
        <code class="tool-stat-v">${ms}</code>
        <button class="tool-btn-copy-mini" data-copy-text="${ms}">复制</button>
      </div>
    `
    toolBindCopy(outTsGrid)
  }

  c.querySelector('#tsBtnCalcTs').onclick = convTsToDate
  c.querySelector('#tsBtnNowTs').onclick = () => {
    inTs.value = Math.floor(Date.now() / 1000)
    convTsToDate()
  }
  c.querySelector('#tsBtnCalcDate').onclick = convDateToTs
  c.querySelector('#tsBtnNowDate').onclick = () => {
    inDate.value = fmtD(new Date())
    convDateToTs()
  }

  c.querySelector('#tsCopySec').onclick = (e) => {
    navigator.clipboard.writeText(secEl.textContent || '')
    e.target.textContent = '已复制 ✓'
    setTimeout(() => {
      e.target.textContent = '复制'
    }, 1000)
  }
  c.querySelector('#tsCopyMs').onclick = (e) => {
    navigator.clipboard.writeText(msEl.textContent || '')
    e.target.textContent = '已复制 ✓'
    setTimeout(() => {
      e.target.textContent = '复制'
    }, 1000)
  }

  convTsToDate()
  convDateToTs()
}

// ============ 实用工具 2: 人民币金额大写转换 ============
function rRMB(_, c) {
  function toChineseRMB(n) {
    if (n === '' || n == null) return { cn: '零元整', len: 3, fmt: '¥0.00' }
    let num = Number(n)
    if (isNaN(num)) return { cn: '输入不是有效数字', len: 0, fmt: '-' }
    if (num >= 1e15) return { cn: '金额过大（最大支持百万亿元）', len: 0, fmt: '-' }

    let prefix = num < 0 ? '负' : ''
    num = Math.abs(num)
    const fmt = '¥' + num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

    const digits = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖']
    const radices = ['', '拾', '佰', '仟']
    const bigRadices = ['', '万', '亿', '兆']

    const totalCents = Math.round(num * 100)
    const integerPart = Math.floor(totalCents / 100)
    const decimalPart = totalCents % 100

    if (integerPart === 0 && decimalPart === 0) return { cn: '零元整', len: 3, fmt }

    let intStr = ''
    if (integerPart > 0) {
      let str = String(integerPart)
      let len = str.length
      let groupCount = Math.ceil(len / 4)
      for (let i = 0; i < groupCount; i++) {
        let p = str.slice(Math.max(0, len - (i + 1) * 4), len - i * 4)
        let groupCn = ''
        let hasZero = false
        for (let j = 0; j < p.length; j++) {
          let d = Number(p[j])
          let unit = radices[p.length - 1 - j]
          if (d === 0) {
            hasZero = true
          } else {
            if (hasZero) {
              groupCn += '零'
              hasZero = false
            }
            groupCn += digits[d] + unit
          }
        }
        if (groupCn) {
          intStr = groupCn + bigRadices[i] + intStr
        }
      }
      intStr += '元'
    }

    let decStr = ''
    const jiao = Math.floor(decimalPart / 10)
    const fen = decimalPart % 10
    if (decimalPart === 0) {
      decStr = '整'
    } else {
      if (integerPart > 0 && jiao === 0 && fen > 0) decStr += '零'
      if (jiao > 0) decStr += digits[jiao] + '角'
      if (fen > 0) decStr += digits[fen] + '分'
    }

    const cn = prefix + (intStr || '') + decStr
    return { cn, len: cn.length, fmt }
  }

  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-ctrl-row">
        <input type="number" id="rmbIn" class="tool-input-txt" placeholder="输入金额数字，如 8888.88" value="8888.88" step="any" />
      </div>
      <div class="tool-tag-pills">
        <button class="tool-pill" data-v="100">100</button>
        <button class="tool-pill" data-v="1000">1,000</button>
        <button class="tool-pill" data-v="8888.88">8,888.88</button>
        <button class="tool-pill" data-v="50000">50,000</button>
        <button class="tool-pill" data-v="1000000">1,000,000</button>
        <button class="tool-pill" data-v="100000000">1 亿元</button>
      </div>

      <div class="tool-res-hero">
        <div class="tool-res-hero-head">
          <span>标准中文大写</span>
          <button class="tool-btn-sm" id="rmbCopyBtn">复制大写</button>
        </div>
        <div class="tool-res-hero-val" id="rmbCnOut">--</div>
      </div>

      <div class="tool-stat-grid" id="rmbGrid"></div>
    </div>
  `

  const rmbIn = c.querySelector('#rmbIn')
  const rmbCnOut = c.querySelector('#rmbCnOut')
  const rmbCopyBtn = c.querySelector('#rmbCopyBtn')
  const rmbGrid = c.querySelector('#rmbGrid')

  const calc = () => {
    const res = toChineseRMB(rmbIn.value)
    rmbCnOut.textContent = res.cn
    rmbGrid.innerHTML = `
      <div class="tool-stat-cell">
        <span class="tool-stat-k">格式化金额</span>
        <b class="tool-stat-v">${esc(res.fmt)}</b>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">大写字数</span>
        <span class="tool-stat-v">${res.len} 字</span>
      </div>
    `
  }

  rmbIn.oninput = calc
  c.querySelectorAll('.tool-pill').forEach((btn) => {
    btn.onclick = () => {
      rmbIn.value = btn.dataset.v
      calc()
    }
  })
  rmbCopyBtn.onclick = () => {
    navigator.clipboard.writeText(rmbCnOut.textContent || '')
    rmbCopyBtn.textContent = '已复制 ✓'
    setTimeout(() => {
      rmbCopyBtn.textContent = '复制大写'
    }, 1200)
  }
  calc()
}

// ============ 实用工具 3: 工资与个税计算器 ============
function rSalary(_, c) {
  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-calc-form">
        <div class="tool-form-row">
          <label class="tool-form-lbl">税前月薪 (元)</label>
          <input type="number" id="salGross" class="tool-input-txt" value="15000" step="500" />
        </div>
        <div class="tool-form-row">
          <label class="tool-form-lbl">专项附加扣除 (元/月)</label>
          <input type="number" id="salDeduct" class="tool-input-txt" value="2000" step="500" />
        </div>
        <div class="tool-form-row">
          <label class="tool-form-lbl">公积金比例</label>
          <select id="salFundRate" class="tool-input-txt">
            <option value="0.05">5% (最低)</option>
            <option value="0.07" selected>7% (常见)</option>
            <option value="0.08">8%</option>
            <option value="0.10">10%</option>
            <option value="0.12">12% (最高)</option>
          </select>
        </div>
      </div>

      <div class="tool-res-hero" style="margin-top:10px;">
        <div class="tool-res-hero-head">
          <span>税后实际到手工资</span>
          <span class="tool-tag-rate" id="salTakeHomeRate">--</span>
        </div>
        <div class="tool-res-hero-val" style="color:var(--success)" id="salTakeHomeVal">--</div>
      </div>

      <div class="tool-bar-wrap">
        <div class="tool-bar-track" id="salBarTrack">
          <div class="tool-bar-seg seg-takehome" id="barSegTakeHome" style="width:65%"></div>
          <div class="tool-bar-seg seg-insure" id="barSegInsure" style="width:25%"></div>
          <div class="tool-bar-seg seg-tax" id="barSegTax" style="width:10%"></div>
        </div>
        <div class="tool-bar-legend">
          <span><i class="dot-takehome"></i> 到手</span>
          <span><i class="dot-insure"></i> 个人社保公积金</span>
          <span><i class="dot-tax"></i> 个人所得税</span>
        </div>
      </div>

      <div class="tool-stat-grid" id="salStatGrid" style="margin-top:10px;"></div>
    </div>
  `

  const grossIn = c.querySelector('#salGross')
  const deductIn = c.querySelector('#salDeduct')
  const fundRateIn = c.querySelector('#salFundRate')
  const takeHomeVal = c.querySelector('#salTakeHomeVal')
  const takeHomeRate = c.querySelector('#salTakeHomeRate')
  const statGrid = c.querySelector('#salStatGrid')
  const segTakeHome = c.querySelector('#barSegTakeHome')
  const segInsure = c.querySelector('#barSegInsure')
  const segTax = c.querySelector('#barSegTax')

  const calc = () => {
    const gross = Math.max(0, Number(grossIn.value) || 0)
    const deduct = Math.max(0, Number(deductIn.value) || 0)
    const fundRate = Number(fundRateIn.value) || 0.07

    // 个人社保: 养老 8%, 医疗 2%, 失业 0.5%
    const pPension = gross * 0.08
    const pMedical = gross * 0.02
    const pUnemploy = gross * 0.005
    const pFund = gross * fundRate
    const pInsureTotal = pPension + pMedical + pUnemploy + pFund

    // 应纳税所得额 = 税前 - 起征点5000 - 个人五险一金 - 专项附加扣除
    const taxable = Math.max(0, gross - 5000 - pInsureTotal - deduct)

    // 月度个税预扣率表
    let tax = 0
    if (taxable <= 3000) tax = taxable * 0.03
    else if (taxable <= 12000) tax = taxable * 0.1 - 210
    else if (taxable <= 25000) tax = taxable * 0.2 - 1410
    else if (taxable <= 35000) tax = taxable * 0.25 - 2660
    else if (taxable <= 55000) tax = taxable * 0.3 - 4410
    else if (taxable <= 80000) tax = taxable * 0.35 - 7160
    else tax = taxable * 0.45 - 15160
    tax = Math.max(0, tax)

    const takeHome = Math.max(0, gross - pInsureTotal - tax)
    const thPct = gross > 0 ? ((takeHome / gross) * 100).toFixed(1) : '0'

    // 企业缴存: 养老 16%, 医疗 9.5%, 失业 0.5%, 工伤 0.4%, 公积金 fundRate
    const cPension = gross * 0.16
    const cMedical = gross * 0.095
    const cUnemploy = gross * 0.005
    const cInjury = gross * 0.004
    const cFund = gross * fundRate
    const cTotal = cPension + cMedical + cUnemploy + cInjury + cFund
    const companyCost = gross + cTotal

    const fmt = (v) => '¥' + v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

    takeHomeVal.textContent = fmt(takeHome)
    takeHomeRate.textContent = `到手率 ${thPct}%`

    const pctInsure = gross > 0 ? (pInsureTotal / gross) * 100 : 0
    const pctTax = gross > 0 ? (tax / gross) * 100 : 0
    const pctHome = gross > 0 ? (takeHome / gross) * 100 : 0
    segTakeHome.style.width = pctHome + '%'
    segInsure.style.width = pctInsure + '%'
    segTax.style.width = pctTax + '%'

    statGrid.innerHTML = `
      <div class="tool-stat-cell">
        <span class="tool-stat-k">应纳个税</span>
        <b class="tool-stat-v" style="color:var(--accent)">${fmt(tax)}</b>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">个人五险一金</span>
        <b class="tool-stat-v">${fmt(pInsureTotal)}</b>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">企业五险一金支出</span>
        <span class="tool-stat-v">${fmt(cTotal)}</span>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">用人单位总成本</span>
        <span class="tool-stat-v">${fmt(companyCost)}</span>
      </div>
    `
  }

  grossIn.oninput = calc
  deductIn.oninput = calc
  fundRateIn.onchange = calc
  calc()
}

// ============ 实用工具 4: 房贷还款计算器 ============
function rMortgage(_, c) {
  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-calc-form">
        <div class="tool-form-row">
          <label class="tool-form-lbl">商贷金额 (万元)</label>
          <input type="number" id="mgComAmt" class="tool-input-txt" value="100" min="0" step="5" />
        </div>
        <div class="tool-form-row">
          <label class="tool-form-lbl">公积金贷款 (万元)</label>
          <input type="number" id="mgFundAmt" class="tool-input-txt" value="50" min="0" step="5" />
        </div>
        <div class="tool-form-row">
          <label class="tool-form-lbl">按揭年限</label>
          <select id="mgYears" class="tool-input-txt">
            <option value="10">10 年 (120 期)</option>
            <option value="15">15 年 (180 期)</option>
            <option value="20">20 年 (240 期)</option>
            <option value="25">25 年 (300 期)</option>
            <option value="30" selected>30 年 (360 期)</option>
          </select>
        </div>
        <div class="tool-form-row">
          <label class="tool-form-lbl">商贷年利率 (%)</label>
          <input type="number" id="mgComRate" class="tool-input-txt" value="3.1" step="0.05" />
        </div>
        <div class="tool-form-row">
          <label class="tool-form-lbl">公积金年利率 (%)</label>
          <input type="number" id="mgFundRate" class="tool-input-txt" value="2.6" step="0.05" />
        </div>
      </div>

      <div class="tool-mortgage-cmp">
        <div class="tool-mg-card">
          <div class="tool-mg-badge">等额本息 (每月固定)</div>
          <div class="tool-mg-val" id="mgA_month">--</div>
          <div class="tool-mg-sub">总利息: <b id="mgA_interest">--</b></div>
          <div class="tool-mg-sub">还款总额: <span id="mgA_total">--</span></div>
        </div>
        <div class="tool-mg-card highlight">
          <div class="tool-mg-badge" style="background:var(--success);color:#fff">等额本金 (逐月递减)</div>
          <div class="tool-mg-val" id="mgB_first">--</div>
          <div class="tool-mg-sub">每月递减: <b id="mgB_decrease">--</b></div>
          <div class="tool-mg-sub">总利息: <b id="mgB_interest">--</b></div>
          <div class="tool-mg-sub">还款总额: <span id="mgB_total">--</span></div>
        </div>
      </div>

      <div class="tool-res-hero" style="margin-top:10px;">
        <div class="tool-res-hero-head">
          <span>方案利息对比</span>
          <span class="tool-tag-live">省钱建议</span>
        </div>
        <div class="tool-res-hero-val" style="color:var(--success)" id="mgSaveDiff">--</div>
      </div>
    </div>
  `

  const comAmtIn = c.querySelector('#mgComAmt')
  const fundAmtIn = c.querySelector('#mgFundAmt')
  const yearsIn = c.querySelector('#mgYears')
  const comRateIn = c.querySelector('#mgComRate')
  const fundRateIn = c.querySelector('#mgFundRate')

  const aMonth = c.querySelector('#mgA_month')
  const aInterest = c.querySelector('#mgA_interest')
  const aTotal = c.querySelector('#mgA_total')

  const bFirst = c.querySelector('#mgB_first')
  const bDec = c.querySelector('#mgB_decrease')
  const bInterest = c.querySelector('#mgB_interest')
  const bTotal = c.querySelector('#mgB_total')
  const saveDiff = c.querySelector('#mgSaveDiff')

  const calc = () => {
    const comAmt = (Number(comAmtIn.value) || 0) * 10000
    const fundAmt = (Number(fundAmtIn.value) || 0) * 10000
    const months = (Number(yearsIn.value) || 30) * 12
    const comR = (Number(comRateIn.value) || 3.1) / 100 / 12
    const fundR = (Number(fundRateIn.value) || 2.6) / 100 / 12

    // 等额本息
    const calcA = (P, r) => {
      if (P <= 0 || r <= 0) return { m: 0, interest: 0, total: P }
      const pow = Math.pow(1 + r, months)
      const m = (P * r * pow) / (pow - 1)
      const total = m * months
      return { m, interest: total - P, total }
    }
    const aCom = calcA(comAmt, comR)
    const aFund = calcA(fundAmt, fundR)
    const aMonthTotal = aCom.m + aFund.m
    const aIntTotal = aCom.interest + aFund.interest
    const aGrandTotal = aCom.total + aFund.total

    // 等额本金
    const calcB = (P, r) => {
      if (P <= 0 || r <= 0) return { first: 0, dec: 0, interest: 0, total: P }
      const pMonth = P / months
      const first = pMonth + P * r
      const dec = pMonth * r
      const interest = ((months + 1) * P * r) / 2
      return { first, dec, interest, total: P + interest }
    }
    const bCom = calcB(comAmt, comR)
    const bFund = calcB(fundAmt, fundR)
    const bFirstTotal = bCom.first + bFund.first
    const bDecTotal = bCom.dec + bFund.dec
    const bIntTotal = bCom.interest + bFund.interest
    const bGrandTotal = bCom.total + bFund.total

    const fmtWan = (v) => (v / 10000).toFixed(2) + ' 万'
    const fmtYuan = (v) => '¥' + Math.round(v).toLocaleString('zh-CN')

    aMonth.textContent = fmtYuan(aMonthTotal) + ' /月'
    aInterest.textContent = fmtWan(aIntTotal)
    aTotal.textContent = fmtWan(aGrandTotal)

    bFirst.textContent = fmtYuan(bFirstTotal) + ' 首月'
    bDec.textContent = fmtYuan(bDecTotal) + ' /月'
    bInterest.textContent = fmtWan(bIntTotal)
    bTotal.textContent = fmtWan(bGrandTotal)

    const diff = aIntTotal - bIntTotal
    if (diff > 0) {
      saveDiff.textContent = `等额本金比等额本息节省利息 ¥${Math.round(diff).toLocaleString('zh-CN')} 元`
    } else {
      saveDiff.textContent = '两方案利息相同'
    }
  }

  ;[comAmtIn, fundAmtIn, yearsIn, comRateIn, fundRateIn].forEach((el) => {
    el.oninput = calc
    el.onchange = calc
  })
  calc()
}

// ============ 实用工具 5: 亲戚称谓计算器 ============
function rKinship(_, c) {
  let gender = 'male' // 'male' | 'female'
  let chain = []

  const KIN_MAP = {
    父: '爸爸 / 父亲',
    母: '妈妈 / 母亲',
    '父,父': '爷爷 / 祖父',
    '父,母': '奶奶 / 祖母',
    '母,父': '外公 / 姥爷',
    '母,母': '外婆 / 姥姥',
    '父,兄': '伯父 / 伯伯',
    '父,弟': '叔父 / 叔叔',
    '父,姐': '姑姑 / 姑母',
    '父,妹': '姑姑 / 姑母',
    '母,兄': '舅舅 / 舅父',
    '母,弟': '舅舅 / 舅父',
    '母,姐': '姨妈 / 大姨',
    '母,妹': '阿姨 / 小姨',
    兄: '哥哥',
    弟: '弟弟',
    姐: '姐姐',
    妹: '妹妹',
    夫: '丈夫 / 老公',
    妻: '妻子 / 老婆',
    子: '儿子',
    女: '女儿',
    '子,子': '孙子',
    '子,女': '孙女',
    '女,子': '外孙',
    '女,女': '外孙女',
    '兄,妻': '嫂子',
    '弟,妻': '弟媳',
    '姐,夫': '姐夫',
    '妹,夫': '妹夫',
    '妻,父': '岳父 / 丈人',
    '妻,母': '岳母 / 丈母娘',
    '夫,父': '公公',
    '夫,母': '婆婆',
    '父,兄,子': '堂哥 / 堂弟',
    '父,弟,子': '堂哥 / 堂弟',
    '父,兄,女': '堂姐 / 堂妹',
    '父,弟,女': '堂姐 / 堂妹',
    '父,姐,子': '表哥 / 表弟',
    '父,妹,子': '表哥 / 表弟',
    '母,兄,子': '表哥 / 表弟',
    '母,弟,子': '表哥 / 表弟',
    '母,姐,子': '表哥 / 表弟',
    '母,妹,子': '表哥 / 表弟',
    '兄,子': '侄子',
    '兄,女': '侄女',
    '弟,子': '侄子',
    '弟,女': '侄女',
    '姐,子': '外甥',
    '姐,女': '外甥女',
    '妹,子': '外甥',
    '妹,女': '外甥女',
  }

  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-gender-row">
        <span>我的性别:</span>
        <button type="button" class="tool-pill active" id="kinMyMale">我是男生</button>
        <button type="button" class="tool-pill" id="kinMyFemale">我是女生</button>
      </div>

      <div class="tool-kin-display">
        <div class="tool-kin-chain" id="kinChainText">我</div>
        <div class="tool-res-hero-val" id="kinResultText">自己</div>
      </div>

      <div class="tool-keypad">
        <button type="button" class="tool-key" data-k="父">父</button>
        <button type="button" class="tool-key" data-k="母">母</button>
        <button type="button" class="tool-key" data-k="兄">兄</button>
        <button type="button" class="tool-key" data-k="弟">弟</button>
        <button type="button" class="tool-key" data-k="姐">姐</button>
        <button type="button" class="tool-key" data-k="妹">妹</button>
        <button type="button" class="tool-key" data-k="夫">夫</button>
        <button type="button" class="tool-key" data-k="妻">妻</button>
        <button type="button" class="tool-key" data-k="子">子</button>
        <button type="button" class="tool-key" data-k="女">女</button>
        <button type="button" class="tool-key tool-key-act" id="kinBack">← 回退</button>
        <button type="button" class="tool-key tool-key-dim" id="kinClear">清空</button>
      </div>
    </div>
  `

  const chainEl = c.querySelector('#kinChainText')
  const resEl = c.querySelector('#kinResultText')
  const btnMale = c.querySelector('#kinMyMale')
  const btnFemale = c.querySelector('#kinMyFemale')

  btnMale.onclick = () => {
    gender = 'male'
    btnMale.classList.add('active')
    btnFemale.classList.remove('active')
    render()
  }
  btnFemale.onclick = () => {
    gender = 'female'
    btnFemale.classList.add('active')
    btnMale.classList.remove('active')
    render()
  }

  const render = () => {
    if (!chain.length) {
      chainEl.textContent = '我'
      resEl.textContent = '自己'
      return
    }
    chainEl.textContent = '我 的 ' + chain.join(' 的 ')
    const key = chain.join(',')
    const found = KIN_MAP[key]
    if (found) {
      resEl.textContent = found
    } else {
      resEl.textContent = '称呼关系较远或超出字典范围'
    }
  }

  c.querySelectorAll('.tool-keypad .tool-key[data-k]').forEach((btn) => {
    btn.onclick = () => {
      const k = btn.dataset.k
      // 性别过滤：男的不能有夫，女的不能有妻
      if (chain.length === 0) {
        if (gender === 'male' && k === '夫') return
        if (gender === 'female' && k === '妻') return
      }
      if (chain.length >= 6) return
      chain.push(k)
      render()
    }
  })

  c.querySelector('#kinBack').onclick = () => {
    chain.pop()
    render()
  }
  c.querySelector('#kinClear').onclick = () => {
    chain = []
    render()
  }
}

// ============ 实用工具 6: 通用单位换算器 ============
function rUnit(_, c) {
  const UNITS = {
    storage: {
      name: '数据存储',
      base: 'B',
      rates: { B: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776, PB: 1125899906842624 },
    },
    length: {
      name: '长度',
      base: 'm',
      rates: {
        mm: 0.001,
        cm: 0.01,
        m: 1,
        km: 1000,
        'in (英寸)': 0.0254,
        'ft (英尺)': 0.3048,
        'yd (码)': 0.9144,
        'mi (英里)': 1609.344,
        市尺: 0.3333333,
      },
    },
    weight: {
      name: '重量',
      base: 'g',
      rates: {
        mg: 0.001,
        g: 1,
        kg: 1000,
        't (吨)': 1000000,
        'oz (盎司)': 28.3495,
        'lb (磅)': 453.592,
        斤: 500,
        两: 50,
      },
    },
    area: {
      name: '面积',
      base: '㎡',
      rates: {
        'c㎡': 0.0001,
        '㎡': 1,
        'k㎡': 1000000,
        'ha (公顷)': 10000,
        亩: 666.6667,
        'sq ft (平方英尺)': 0.092903,
      },
    },
    speed: {
      name: '速率',
      base: 'm/s',
      rates: { 'm/s': 1, 'km/h': 0.2777778, 'mph (英里/时)': 0.44704, 'knot (节)': 0.514444 },
    },
  }

  let curCat = 'storage'

  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-tag-pills" id="unitCatPills">
        ${Object.keys(UNITS)
          .map(
            (k) =>
              `<button type="button" class="tool-pill ${k === curCat ? 'active' : ''}" data-cat="${k}">${UNITS[k].name}</button>`,
          )
          .join('')}
      </div>

      <div class="tool-ctrl-row">
        <input type="number" id="unitInVal" class="tool-input-txt" value="1024" step="any" />
        <select id="unitInUnit" class="tool-input-txt" style="max-width:130px;"></select>
      </div>

      <div class="tool-stat-grid" id="unitGrid"></div>
    </div>
  `

  const pills = c.querySelectorAll('#unitCatPills .tool-pill')
  const inVal = c.querySelector('#unitInVal')
  const inUnit = c.querySelector('#unitInUnit')
  const grid = c.querySelector('#unitGrid')

  const updateUnits = () => {
    const grp = UNITS[curCat]
    inUnit.innerHTML = Object.keys(grp.rates)
      .map((k) => `<option value="${k}">${k}</option>`)
      .join('')
    calc()
  }

  const calc = () => {
    const grp = UNITS[curCat]
    const val = Number(inVal.value) || 0
    const fromU = inUnit.value
    const fromRate = grp.rates[fromU] || 1
    const baseVal = val * fromRate

    grid.innerHTML = Object.keys(grp.rates)
      .map((k) => {
        const rate = grp.rates[k]
        const res = baseVal / rate
        let formatted = ''
        if (Math.abs(res) >= 1e9 || (Math.abs(res) < 1e-4 && res !== 0)) {
          formatted = res.toExponential(4)
        } else {
          formatted = Number(res.toFixed(6)).toString()
        }
        return `
          <div class="tool-stat-cell">
            <span class="tool-stat-k">${k}</span>
            <code class="tool-stat-v">${formatted}</code>
            <button class="tool-btn-copy-mini" data-copy-text="${formatted}">复制</button>
          </div>
        `
      })
      .join('')
    toolBindCopy(grid)
  }

  pills.forEach((p) => {
    p.onclick = () => {
      pills.forEach((x) => x.classList.remove('active'))
      p.classList.add('active')
      curCat = p.dataset.cat
      updateUnits()
    }
  })

  inVal.oninput = calc
  inUnit.onchange = calc
  updateUnits()
}

// ============ 实用工具 7: JSON 格式化与校验 ============
function rJson(_, c) {
  const SAMPLE = {
    title: 'Daily-Hot 实用工具',
    status: 'success',
    code: 200,
    tags: ['开源', '热榜', '工具箱'],
    details: { total: 15, responsive: true, offline: true },
  }

  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-json-box">
        <textarea id="jsonTxt" class="tool-textarea" rows="6" placeholder="在此粘贴或输入 JSON 字符串...">${JSON.stringify(SAMPLE)}</textarea>
      </div>

      <div class="tool-actions-bar">
        <button type="button" class="tool-btn-sm" id="jsonFmt2">美化 (2格)</button>
        <button type="button" class="tool-btn-sm" id="jsonFmt4">美化 (4格)</button>
        <button type="button" class="tool-btn-sm" id="jsonMinify">压缩</button>
        <button type="button" class="tool-btn-sm" id="jsonEscape">转义</button>
        <button type="button" class="tool-btn-sm" id="jsonUnescape">去转义</button>
        <button type="button" class="tool-btn-sm" id="jsonSample">填入示例</button>
        <button type="button" class="tool-btn-dim" id="jsonClear">清空</button>
      </div>

      <div class="tool-out-head">
        <span class="tool-out-t">转换结果</span>
        <button type="button" class="tool-btn-sm" id="jsonCopy">复制结果</button>
      </div>
      <textarea id="jsonOut" class="tool-textarea tool-out-box" rows="6" readonly placeholder="美化 / 压缩 / 转义后的 JSON 将显示在这里"></textarea>

      <div id="jsonStatus" class="tool-status-line"></div>
    </div>
  `

  const txt = c.querySelector('#jsonTxt')
  const out = c.querySelector('#jsonOut')
  const st = c.querySelector('#jsonStatus')

  const updateStatus = (ok, msg) => {
    // 结果框为空（刚改过输入、尚未转换）时退回报告输入规模，避免显示「结果 0 字符」
    const note = out.value
      ? `结果字符: ${out.value.length}，大小: ${(new Blob([out.value]).size / 1024).toFixed(2)} KB`
      : `输入字符: ${txt.value.length}`
    st.innerHTML = ok
      ? `<span class="tool-badge-ok">✓ 有效 JSON</span> <span class="tool-sub-note">${note}</span>`
      : `<span class="tool-badge-bad">✗ 语法错误: ${esc(msg)}</span>`
  }

  // 转换只写结果框，输入保持原样：这样「美化前 / 美化后」能对照着看
  const format = (indent) => {
    try {
      out.value = JSON.stringify(JSON.parse(txt.value), null, indent)
      updateStatus(true)
    } catch (e) {
      out.value = ''
      updateStatus(false, e.message)
    }
  }

  c.querySelector('#jsonFmt2').onclick = () => format(2)
  c.querySelector('#jsonFmt4').onclick = () => format(4)
  c.querySelector('#jsonMinify').onclick = () => {
    try {
      out.value = JSON.stringify(JSON.parse(txt.value))
      updateStatus(true)
    } catch (e) {
      out.value = ''
      updateStatus(false, e.message)
    }
  }
  c.querySelector('#jsonEscape').onclick = () => {
    // 转义只是把当前文本变成 JSON 字符串字面量，不要求原文本身是合法 JSON
    out.value = JSON.stringify(txt.value)
    updateStatus(true)
  }
  c.querySelector('#jsonUnescape').onclick = () => {
    try {
      const parsed = JSON.parse(txt.value)
      // 解析结果可能是对象/数组，直接塞进 textarea 会变成 [object Object]
      out.value = typeof parsed === 'string' ? parsed : JSON.stringify(parsed, null, 2)
      updateStatus(true)
    } catch (e) {
      out.value = ''
      updateStatus(false, '去转义失败: ' + e.message)
    }
  }
  c.querySelector('#jsonSample').onclick = () => {
    txt.value = JSON.stringify(SAMPLE)
    format(2)
  }
  c.querySelector('#jsonClear').onclick = () => {
    txt.value = ''
    out.value = ''
    st.innerHTML = ''
  }
  c.querySelector('#jsonCopy').onclick = (e) => {
    if (!out.value) return
    navigator.clipboard.writeText(out.value)
    const orig = e.target.textContent
    e.target.textContent = '已复制 ✓'
    setTimeout(() => {
      e.target.textContent = orig
    }, 1200)
  }

  txt.oninput = () => {
    // 输入变了，上一次的结果已经过期，直接清掉避免复制到旧内容
    out.value = ''
    if (!txt.value.trim()) {
      st.innerHTML = ''
      return
    }
    try {
      JSON.parse(txt.value)
      updateStatus(true)
    } catch (e) {
      updateStatus(false, e.message)
    }
  }
  format(2)
}

// ============ 实用工具 8: UUID / NanoID 生成器 ============
function rUUID(_, c) {
  function genNanoId(len = 21) {
    const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz-'
    const arr = new Uint8Array(len)
    crypto.getRandomValues(arr)
    return Array.from(arr, (b) => chars[b % chars.length]).join('')
  }

  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-ctrl-row">
        <select id="uuidType" class="tool-input-txt" style="flex:1;">
          <option value="v4">UUID v4 (标准通用)</option>
          <option value="nanoid">NanoID (URL-Safe 紧凑)</option>
          <option value="guid">GUID (带大括号)</option>
        </select>
        <select id="uuidCase" class="tool-input-txt" style="max-width:100px;">
          <option value="lower">小写</option>
          <option value="upper">大写</option>
        </select>
        <select id="uuidHyphen" class="tool-input-txt" style="max-width:110px;">
          <option value="1">含连字符</option>
          <option value="0">去连字符</option>
        </select>
        <select id="uuidCount" class="tool-input-txt" style="max-width:90px;">
          <option value="1">1 条</option>
          <option value="5" selected>5 条</option>
          <option value="10">10 条</option>
          <option value="20">20 条</option>
        </select>
      </div>

      <div class="tool-actions-bar" style="margin-top:8px;">
        <button type="button" class="tool-btn-act" id="uuidGenBtn">🎲 立即生成</button>
        <button type="button" class="tool-btn-sm" id="uuidCopyAll">一键复制全部</button>
      </div>

      <div class="tool-list-box" id="uuidList"></div>
    </div>
  `

  const typeEl = c.querySelector('#uuidType')
  const caseEl = c.querySelector('#uuidCase')
  const hyphenEl = c.querySelector('#uuidHyphen')
  const countEl = c.querySelector('#uuidCount')
  const listEl = c.querySelector('#uuidList')
  const genBtn = c.querySelector('#uuidGenBtn')
  const copyAllBtn = c.querySelector('#uuidCopyAll')

  let currentIds = []

  const generate = () => {
    const type = typeEl.value
    const isUpper = caseEl.value === 'upper'
    const hasHyphen = hyphenEl.value === '1'
    const count = parseInt(countEl.value, 10) || 5

    currentIds = []
    for (let i = 0; i < count; i++) {
      let id = ''
      if (type === 'nanoid') {
        id = genNanoId(21)
      } else {
        id = crypto.randomUUID
          ? crypto.randomUUID()
          : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
              const r = (Math.random() * 16) | 0
              return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
            })
        if (!hasHyphen) id = id.replace(/-/g, '')
        if (type === 'guid') id = `{${id}}`
      }
      id = isUpper ? id.toUpperCase() : id.toLowerCase()
      currentIds.push(id)
    }

    listEl.innerHTML = currentIds
      .map(
        (id) => `
        <div class="tool-list-row">
          <code class="tool-code-mono">${esc(id)}</code>
          <button class="tool-btn-copy-mini" data-copy-text="${esc(id)}">复制</button>
        </div>
      `,
      )
      .join('')
    toolBindCopy(listEl)
  }

  genBtn.onclick = generate
  ;[typeEl, caseEl, hyphenEl, countEl].forEach((el) => (el.onchange = generate))
  copyAllBtn.onclick = (e) => {
    navigator.clipboard.writeText(currentIds.join('\n'))
    const orig = e.target.textContent
    e.target.textContent = '已全部复制 ✓'
    setTimeout(() => {
      e.target.textContent = orig
    }, 1200)
  }

  generate()
}

// ============ 实用工具 9: Base64编码和解码 ============
function rBase64Img(_, c) {
  let curTab = 'text' // 'text' | 'image'
  let rawBase64 = ''

  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-tag-pills" id="b64Tabs">
        <button type="button" class="tool-pill active" data-tab="text">📝 文本编解码</button>
        <button type="button" class="tool-pill" data-tab="image">🖼️ 图片编解码</button>
      </div>

      <!-- 文本模式 -->
      <div id="b64TextPanel" class="tool-b64-panel tool-b64-text">
        <textarea id="b64TxtIn" class="tool-textarea" rows="4" placeholder="在此输入需要编码或解码的文本内容..."></textarea>
        <div class="tool-actions-bar">
          <button type="button" class="tool-btn-act" id="b64BtnEncode">🔒 Base64 编码</button>
          <button type="button" class="tool-btn-act" id="b64BtnDecode">🔓 Base64 解码</button>
          <button type="button" class="tool-btn-dim" id="b64TxtSample">填入示例</button>
          <button type="button" class="tool-btn-dim" id="b64TxtClear">清空</button>
        </div>
        <div class="tool-out-head">
          <span class="tool-out-t">转换结果</span>
          <button type="button" class="tool-btn-sm" id="b64TxtCopy">复制结果</button>
        </div>
        <textarea id="b64TxtOut" class="tool-textarea tool-out-box" rows="4" readonly placeholder="编码 / 解码结果将显示在这里"></textarea>
        <div id="b64TxtStatus" class="tool-status-line"></div>
      </div>

      <!-- 图片模式 -->
      <div id="b64ImgPanel" class="tool-b64-panel" style="display:none;">
        <div class="tool-dropzone" id="b64Dropzone">
          <input type="file" id="b64FileInput" accept="image/*" style="display:none;" />
          <div class="tool-drop-icon">🖼️</div>
          <div class="tool-drop-text">点击选择图片 或 将图片拖拽至此</div>
          <div class="tool-drop-hint">纯前端转换，支持 PNG, JPG, WebP, SVG, GIF；绝不上载服务器</div>
        </div>

        <div id="b64PreviewBox" class="tool-preview-box" style="display:none;margin-top:10px;">
          <div class="tool-preview-head">
            <img id="b64Thumb" class="tool-thumb" src="" alt="预览" />
            <div class="tool-preview-info" id="b64Meta"></div>
          </div>
          <div class="tool-actions-bar">
            <button type="button" class="tool-btn-act" id="b64CopyDataUri">复制完整 Data-URL</button>
            <button type="button" class="tool-btn-sm" id="b64CopyRaw">复制纯 Base64</button>
            <a id="b64DownloadBtn" class="tool-btn-sm" download="decoded_image.png" style="text-decoration:none;">💾 导出图片</a>
          </div>
          <textarea id="b64TxtOutput" class="tool-textarea" rows="3" readonly style="margin-top:6px;"></textarea>
        </div>

        <div class="tool-section-t" style="margin-top:12px;">或在此粘贴 Base64 / Data-URL 还原解码为图片：</div>
        <div class="tool-ctrl-row" style="margin-top:4px;">
          <input type="text" id="b64PasteInput" class="tool-input-txt" placeholder="粘贴 data:image/... 或纯 Base64 字符串" />
          <button type="button" class="tool-btn-act" id="b64PasteDecodeBtn">解码预览图片</button>
        </div>
      </div>
    </div>
  `

  // Tab 切换
  const tabs = c.querySelectorAll('#b64Tabs .tool-pill')
  const textPanel = c.querySelector('#b64TextPanel')
  const imgPanel = c.querySelector('#b64ImgPanel')
  tabs.forEach((tab) => {
    tab.onclick = () => {
      tabs.forEach((t) => t.classList.remove('active'))
      tab.classList.add('active')
      curTab = tab.dataset.tab
      // 用空串还原样式表里的 display（文本面板是 flex 列，写死 block 会把 gap 干掉）
      textPanel.style.display = curTab === 'text' ? '' : 'none'
      imgPanel.style.display = curTab === 'image' ? '' : 'none'
    }
  })

  // 文本编解码逻辑 (UTF-8 安全)
  // 输入与结果分成两个框：编码/解码只写结果框，原文始终留在上方，
  // 方便对照、反复编解码，也不会一按按钮就把要转换的内容覆盖掉
  const txtIn = c.querySelector('#b64TxtIn')
  const txtOutBox = c.querySelector('#b64TxtOut')
  const txtStatus = c.querySelector('#b64TxtStatus')

  const utf8ToBase64 = (str) => {
    return btoa(encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, (_, p1) => String.fromCharCode('0x' + p1)))
  }
  const base64ToUtf8 = (b64) => {
    return decodeURIComponent(
      Array.prototype.map
        .call(atob(b64.trim()), (ch) => '%' + ('00' + ch.charCodeAt(0).toString(16)).slice(-2))
        .join(''),
    )
  }

  c.querySelector('#b64BtnEncode').onclick = () => {
    const val = txtIn.value
    if (!val) {
      txtStatus.innerHTML = '<span class="tool-sub-note">请先在上方输入需要编码的文本</span>'
      return
    }
    try {
      const res = utf8ToBase64(val)
      txtOutBox.value = res
      txtStatus.innerHTML = `<span class="tool-badge-ok">✓ 编码成功</span> <span class="tool-sub-note">Base64 长度: ${res.length} 字符</span>`
    } catch (e) {
      txtOutBox.value = ''
      txtStatus.innerHTML = `<span class="tool-badge-bad">✗ 编码失败: ${esc(e.message)}</span>`
    }
  }

  c.querySelector('#b64BtnDecode').onclick = () => {
    const val = txtIn.value.trim()
    if (!val) {
      txtStatus.innerHTML = '<span class="tool-sub-note">请先在上方输入需要解码的 Base64 内容</span>'
      return
    }
    try {
      // 容错处理：去掉可能的 data:*;base64, 前缀
      const clean = val.includes(',') ? val.split(',')[1] : val
      const res = base64ToUtf8(clean)
      txtOutBox.value = res
      txtStatus.innerHTML = `<span class="tool-badge-ok">✓ 解码成功</span> <span class="tool-sub-note">字符数: ${res.length}</span>`
    } catch {
      txtOutBox.value = ''
      txtStatus.innerHTML = `<span class="tool-badge-bad">✗ 解码失败: 不是合法的 Base64 字符串</span>`
    }
  }

  c.querySelector('#b64TxtCopy').onclick = (e) => {
    if (!txtOutBox.value) return
    navigator.clipboard.writeText(txtOutBox.value)
    const o = e.target.textContent
    e.target.textContent = '已复制 ✓'
    setTimeout(() => (e.target.textContent = o), 1200)
  }
  c.querySelector('#b64TxtSample').onclick = () => {
    txtIn.value = '你好，Daily-Hot！Hello, World! 🚀'
    txtOutBox.value = ''
    txtStatus.innerHTML = ''
  }
  c.querySelector('#b64TxtClear').onclick = () => {
    txtIn.value = ''
    txtOutBox.value = ''
    txtStatus.innerHTML = ''
  }

  // 图片编解码逻辑
  const dropzone = c.querySelector('#b64Dropzone')
  const fileInput = c.querySelector('#b64FileInput')
  const previewBox = c.querySelector('#b64PreviewBox')
  const thumb = c.querySelector('#b64Thumb')
  const meta = c.querySelector('#b64Meta')
  const txtOut = c.querySelector('#b64TxtOutput')
  const copyUri = c.querySelector('#b64CopyDataUri')
  const copyRaw = c.querySelector('#b64CopyRaw')
  const downloadBtn = c.querySelector('#b64DownloadBtn')
  const pasteInput = c.querySelector('#b64PasteInput')
  const pasteDecodeBtn = c.querySelector('#b64PasteDecodeBtn')

  const renderImgResult = (dataUri, filename = 'image.png', _size = 0, type = 'image/png') => {
    rawBase64 = dataUri.split(',')[1] || dataUri
    const fullUri = dataUri.startsWith('data:') ? dataUri : `data:${type};base64,${dataUri}`
    thumb.src = fullUri
    txtOut.value = fullUri
    downloadBtn.href = fullUri
    downloadBtn.download = filename
    meta.innerHTML = `
      <b>${esc(filename)}</b>
      <span>类型: ${esc(type)}</span>
      <span>Base64 字符: ${(rawBase64.length / 1024).toFixed(2)} KB</span>
    `
    previewBox.style.display = 'block'
  }

  const processFile = (file) => {
    if (!file || !file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = (e) => {
      renderImgResult(e.target.result, file.name, file.size, file.type)
    }
    reader.readAsDataURL(file)
  }

  dropzone.onclick = () => fileInput.click()
  fileInput.onchange = (e) => processFile(e.target.files[0])
  dropzone.ondragover = (e) => {
    e.preventDefault()
    dropzone.classList.add('drag-over')
  }
  dropzone.ondragleave = () => dropzone.classList.remove('drag-over')
  dropzone.ondrop = (e) => {
    e.preventDefault()
    dropzone.classList.remove('drag-over')
    if (e.dataTransfer.files.length) processFile(e.dataTransfer.files[0])
  }

  pasteDecodeBtn.onclick = () => {
    const raw = pasteInput.value.trim()
    if (!raw) return
    renderImgResult(raw, 'decoded.png', 0, 'image/png')
  }

  copyUri.onclick = (e) => {
    navigator.clipboard.writeText(txtOut.value)
    const o = e.target.textContent
    e.target.textContent = '已复制 ✓'
    setTimeout(() => (e.target.textContent = o), 1200)
  }
  copyRaw.onclick = (e) => {
    navigator.clipboard.writeText(rawBase64)
    const o = e.target.textContent
    e.target.textContent = '已复制 ✓'
    setTimeout(() => (e.target.textContent = o), 1200)
  }
}

// ============ 实用工具 10: 字数统计与排版清洗 ============
function rTextStat(_, c) {
  const SAMPLE = `Daily-Hot是一个聚合全网热门榜单与实用工具箱的现代化开源项目。
支持微博、知乎、哔哩哔哩、今日头条、GitHub Trending等70+数据源实时追踪，
并内置了数十款开箱即用的高频生产力纯前端小工具！`

  c.innerHTML = `
    <div class="tool-wrap">
      <textarea id="tsInputTxt" class="tool-textarea" rows="5" placeholder="在此输入或粘贴文本...">${SAMPLE}</textarea>

      <div class="tool-actions-bar">
        <button type="button" class="tool-btn-sm" id="tsCleanSpaces">去除首尾空格</button>
        <button type="button" class="tool-btn-sm" id="tsCleanBlankLines">去除所有空行</button>
        <button type="button" class="tool-btn-sm" id="tsPanguSpace">盘古之白 (中英空格)</button>
        <button type="button" class="tool-btn-sm" id="tsFullToHalf">全角转半角</button>
        <button type="button" class="tool-btn-dim" id="tsClear">清空</button>
      </div>

      <div class="tool-out-head">
        <span class="tool-out-t">清洗结果</span>
        <button type="button" class="tool-btn-sm" id="tsCopyCleaned">复制结果</button>
      </div>
      <textarea id="tsOut" class="tool-textarea tool-out-box" rows="5" readonly placeholder="清洗后的文本将显示在这里，原文保持不变"></textarea>

      <div class="tool-stat-grid" id="tsStatMetrics" style="margin-top:10px;"></div>
    </div>
  `

  const inputTxt = c.querySelector('#tsInputTxt')
  const outTxt = c.querySelector('#tsOut')
  const metricsEl = c.querySelector('#tsStatMetrics')

  const calc = () => {
    const s = inputTxt.value || ''
    const totalChars = s.length
    const noSpaceChars = s.replace(/\s+/g, '').length
    const chineseChars = (s.match(/[\u4e00-\u9fa5]/g) || []).length
    const englishWords = (s.match(/[a-zA-Z0-9]+(-[a-zA-Z0-9]+)*/g) || []).length
    const digits = (s.match(/[0-9]/g) || []).length
    const lines = s ? s.split('\n').length : 0
    const readMin = Math.max(1, Math.ceil(totalChars / 400))

    metricsEl.innerHTML = `
      <div class="tool-stat-cell">
        <span class="tool-stat-k">总字符数 (含空格)</span>
        <b class="tool-stat-v">${totalChars}</b>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">字符数 (不含空格)</span>
        <b class="tool-stat-v">${noSpaceChars}</b>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">中文字符数</span>
        <b class="tool-stat-v">${chineseChars}</b>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">英文单词数</span>
        <b class="tool-stat-v">${englishWords}</b>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">数字字符</span>
        <span class="tool-stat-v">${digits}</span>
      </div>
      <div class="tool-stat-cell">
        <span class="tool-stat-k">行数 / 预估阅读</span>
        <span class="tool-stat-v">${lines} 行 · 约 ${readMin} 分钟</span>
      </div>
    `
  }

  // 清洗只写结果框，原文不动。结果已有内容时接着上一次结果继续处理，
  // 这样「去空行 → 全角转半角」这串操作可以叠加，行为与以前原地改写时一致
  const clean = (fn) => {
    outTxt.value = fn(outTxt.value || inputTxt.value)
  }

  inputTxt.oninput = () => {
    // 原文变了，旧的清洗结果失效
    outTxt.value = ''
    calc()
  }
  c.querySelector('#tsCleanSpaces').onclick = () => {
    clean((s) =>
      s
        .split('\n')
        .map((l) => l.trim())
        .join('\n'),
    )
  }
  c.querySelector('#tsCleanBlankLines').onclick = () => {
    clean((s) =>
      s
        .split('\n')
        .filter((l) => l.trim().length > 0)
        .join('\n'),
    )
  }
  c.querySelector('#tsPanguSpace').onclick = () => {
    clean((s) =>
      s.replace(/([\u4e00-\u9fa5])([a-zA-Z0-9])/g, '$1 $2').replace(/([a-zA-Z0-9])([\u4e00-\u9fa5])/g, '$1 $2'),
    )
  }
  c.querySelector('#tsFullToHalf').onclick = () => {
    clean((s) => {
      let out = ''
      for (let i = 0; i < s.length; i++) {
        let code = s.charCodeAt(i)
        if (code === 12288) out += String.fromCharCode(32)
        else if (code > 65280 && code < 65375) out += String.fromCharCode(code - 65248)
        else out += s[i]
      }
      return out
    })
  }
  c.querySelector('#tsCopyCleaned').onclick = (e) => {
    if (!outTxt.value) return
    navigator.clipboard.writeText(outTxt.value)
    const o = e.target.textContent
    e.target.textContent = '已复制 ✓'
    setTimeout(() => (e.target.textContent = o), 1200)
  }
  c.querySelector('#tsClear').onclick = () => {
    inputTxt.value = ''
    outTxt.value = ''
    calc()
  }
  calc()
}

// ============ 实用工具 11: 浏览器与设备检测 ============
function rUA(_, c) {
  const ua = navigator.userAgent
  let browser = '未知浏览器'
  let os = '未知操作系统'

  if (/Edg\/([0-9.]+)/.test(ua)) browser = 'Microsoft Edge ' + RegExp.$1
  else if (/Chrome\/([0-9.]+)/.test(ua)) browser = 'Google Chrome ' + RegExp.$1
  else if (/Firefox\/([0-9.]+)/.test(ua)) browser = 'Mozilla Firefox ' + RegExp.$1
  else if (/Safari\/([0-9.]+)/.test(ua) && !/Chrome/.test(ua)) browser = 'Apple Safari ' + RegExp.$1

  if (/Windows NT 10.0/.test(ua)) os = 'Windows 10 / 11'
  else if (/Windows NT 6.1/.test(ua)) os = 'Windows 7'
  else if (/Mac OS X ([0-9_]+)/.test(ua)) os = 'macOS ' + RegExp.$1.replace(/_/g, '.')
  else if (/Android ([0-9.]+)/.test(ua)) os = 'Android ' + RegExp.$1
  else if (/iPhone OS ([0-9_]+)/.test(ua)) os = 'iOS ' + RegExp.$1.replace(/_/g, '.')
  else if (/Linux/.test(ua)) os = 'Linux'

  const dpr = window.devicePixelRatio || 1
  const screenRes = `${screen.width} × ${screen.height}`
  const winRes = `${window.innerWidth} × ${window.innerHeight}`
  const cores = navigator.hardwareConcurrency ? `${navigator.hardwareConcurrency} 核心` : '未知'
  const touch = navigator.maxTouchPoints > 0 ? `支持 (${navigator.maxTouchPoints} 点触控)` : '不支持'
  const online = navigator.onLine ? '在线 ✓' : '离线 ✗'
  const lang = navigator.language || '-'

  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-stat-grid">
        <div class="tool-stat-cell">
          <span class="tool-stat-k">浏览器与版本</span>
          <b class="tool-stat-v">${esc(browser)}</b>
        </div>
        <div class="tool-stat-cell">
          <span class="tool-stat-k">操作系统</span>
          <b class="tool-stat-v">${esc(os)}</b>
        </div>
        <div class="tool-stat-cell">
          <span class="tool-stat-k">屏幕物理分辨率</span>
          <span class="tool-stat-v">${screenRes} (DPR: ${dpr})</span>
        </div>
        <div class="tool-stat-cell">
          <span class="tool-stat-k">当前浏览器视口</span>
          <span class="tool-stat-v">${winRes}</span>
        </div>
        <div class="tool-stat-cell">
          <span class="tool-stat-k">CPU 逻辑核心 / 触控</span>
          <span class="tool-stat-v">${cores} · ${touch}</span>
        </div>
        <div class="tool-stat-cell">
          <span class="tool-stat-k">网络状态 / 语言</span>
          <span class="tool-stat-v">${online} · ${esc(lang)}</span>
        </div>
      </div>

      <div class="tool-section-t" style="margin-top:10px;">User-Agent 原始字符串</div>
      <div class="tool-code-box">
        <code id="uaString">${esc(ua)}</code>
        <button class="tool-btn-copy-mini" id="uaCopyBtn">复制 UA</button>
      </div>
    </div>
  `

  c.querySelector('#uaCopyBtn').onclick = (e) => {
    navigator.clipboard.writeText(ua)
    const o = e.target.textContent
    e.target.textContent = '已复制 ✓'
    setTimeout(() => (e.target.textContent = o), 1200)
  }
}

// ============ 实用工具 12: DNS 记录查询 ============
function rDNS(_, c) {
  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-ctrl-row">
        <input type="text" id="dnsHost" class="tool-input-txt" placeholder="输入域名，如 baidu.com" value="baidu.com" />
        <select id="dnsType" class="tool-input-txt" style="max-width:90px;">
          <option value="A" selected>A</option>
          <option value="AAAA">AAAA</option>
          <option value="CNAME">CNAME</option>
          <option value="MX">MX</option>
          <option value="TXT">TXT</option>
          <option value="NS">NS</option>
        </select>
        <button type="button" class="tool-btn-act" id="dnsBtnQuery">查询解析</button>
      </div>

      <div id="dnsResultBox" class="tool-dns-res">
        <div class="tool-placeholder">点击「查询解析」获取公共 DoH DNS 解析结果</div>
      </div>
    </div>
  `

  const hostIn = c.querySelector('#dnsHost')
  const typeIn = c.querySelector('#dnsType')
  const queryBtn = c.querySelector('#dnsBtnQuery')
  const resBox = c.querySelector('#dnsResultBox')

  const doQuery = async () => {
    const host = (hostIn.value || '').trim()
    const type = typeIn.value
    if (!host) return
    resBox.innerHTML = '<div class="loading">正在查询公共 DoH DNS...</div>'

    const t0 = performance.now()
    try {
      const res = await fetch(
        `https://dns.alidns.com/resolve?name=${encodeURIComponent(host)}&type=${encodeURIComponent(type)}`,
      )
      const d = await res.json()
      const ms = Math.round(performance.now() - t0)

      if (!d.Answer || !d.Answer.length) {
        resBox.innerHTML = `<div class="tool-dns-meta">耗时 ${ms}ms · 响应状态: ${d.Status === 0 ? 'NOERROR (未查到匹配记录)' : 'NXDOMAIN (域名不存在)'}</div>`
        return
      }

      resBox.innerHTML = `
        <div class="tool-dns-meta">耗时 ${ms}ms · 解析成功 (${d.Answer.length} 条记录)</div>
        <div class="tool-dns-table">
          <div class="tool-dns-row head">
            <span>记录名</span>
            <span style="max-width:50px;">TTL</span>
            <span style="flex:2;">解析值 (IP / 目标)</span>
            <span style="max-width:50px;">操作</span>
          </div>
          ${d.Answer.map(
            (item) => `
            <div class="tool-dns-row">
              <span class="tool-dns-name">${esc(item.name)}</span>
              <span class="tool-dns-ttl">${item.TTL}s</span>
              <code class="tool-dns-data">${esc(item.data)}</code>
              <button class="tool-btn-copy-mini" data-copy-text="${esc(item.data)}">复制</button>
            </div>
          `,
          ).join('')}
        </div>
      `
      toolBindCopy(resBox)
    } catch (e) {
      resBox.innerHTML = `<div class="tool-err-tip">DNS 查询失败: ${esc(e.message)}</div>`
    }
  }

  queryBtn.onclick = doQuery
  hostIn.onkeydown = (e) => {
    if (e.key === 'Enter') doQuery()
  }
}

// ============ 实用工具 13: 短链接还原 ============
function rUnshort(_, c) {
  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-ctrl-row">
        <input type="text" id="unshortUrl" class="tool-input-txt" placeholder="输入短网址，如 t.cn/xxx 或 b23.tv/xxx" value="" />
        <button type="button" class="tool-btn-act" id="unshortBtn">还原链接</button>
      </div>

      <div id="unshortRes" class="tool-unshort-res">
        <div class="tool-placeholder">输入需要还原的短网址，后端将自动追踪重定向目标落地网址</div>
      </div>
    </div>
  `

  const urlIn = c.querySelector('#unshortUrl')
  const btn = c.querySelector('#unshortBtn')
  const resBox = c.querySelector('#unshortRes')

  const doUnshort = async () => {
    let u = (urlIn.value || '').trim()
    if (!u) return
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u
    resBox.innerHTML = '<div class="loading">正在追踪多级重定向...</div>'

    try {
      const res = await fetch(`/v3/og?url=${encodeURIComponent(u)}`)
      const raw = await res.json().catch(() => null)
      const json = parseV3Payload(raw, res.status)
      if (json.code !== 200 || !json.data) {
        resBox.innerHTML = `<div class="tool-err-tip">${esc(json.message || '还原失败，请确认短链可正常公开访问')}</div>`
        return
      }
      const d = json.data
      const finalUrl = d.url || u
      resBox.innerHTML = `
        <div class="tool-res-hero">
          <div class="tool-res-hero-head">
            <span>最终目标落地链接</span>
            <a href="${safeUrl(finalUrl)}" target="_blank" rel="noopener noreferrer" class="tool-link-out">在新标签页打开 ↗</a>
          </div>
          <div class="tool-res-hero-val tool-val-url" id="unshortFinalVal">${esc(finalUrl)}</div>
        </div>
        <div class="tool-actions-bar" style="margin-top:8px;">
          <button class="tool-btn-act" id="unshortCopyBtn">复制落地网址</button>
        </div>
        ${
          d.title || d.description
            ? `
          <div class="tool-og-card" style="margin-top:10px;">
            ${d.title ? `<div class="tool-og-t"><b>页面标题:</b> ${esc(d.title)}</div>` : ''}
            ${d.description ? `<div class="tool-og-d">${esc(d.description)}</div>` : ''}
          </div>
        `
            : ''
        }
      `
      c.querySelector('#unshortCopyBtn').onclick = (e) => {
        navigator.clipboard.writeText(finalUrl)
        const o = e.target.textContent
        e.target.textContent = '已复制 ✓'
        setTimeout(() => (e.target.textContent = o), 1200)
      }
    } catch (e) {
      resBox.innerHTML = `<div class="tool-err-tip">网络请求异常: ${esc(e.message)}</div>`
    }
  }

  btn.onclick = doUnshort
  urlIn.onkeydown = (e) => {
    if (e.key === 'Enter') doUnshort()
  }
}

// ============ 全站统一弹窗组件 (Toast 提示 + Dialog 确认框) ============
// 弹窗挂载点: 沉浸全屏(Fullscreen API)时 body 上的元素会被 top layer 遮挡,
// 必须挂进全屏元素内部才能显示
function popupHost() {
  return document.fullscreenElement || document.body
}

// 顶部居中玻璃拟态提示: 不自动消失, 点击右侧"确定"后关闭; 多条并存时纵向依次下移
function showToast(msg) {
  const t = document.createElement('div')
  t.className = 'site-toast'
  t.innerHTML = `
    <span class="site-toast-msg">${msg}</span>
    <button type="button" class="site-toast-ok">确定</button>`
  popupHost().appendChild(t)
  // 全屏期间 toast 挂在全屏卡片内 (fixed 的包含块是全屏元素, 位置仍贴屏幕顶部);
  // 退出全屏后必须搬回 body —— 否则卡片自带的 backdrop-filter 会劫持 fixed 定位,
  // toast 被压在卡片里、可用宽度骤减导致文字竖着折叠换行
  const rehost = () => {
    if (!document.fullscreenElement && t.isConnected && t.parentElement !== document.body) {
      document.body.appendChild(t)
      stackToasts()
    }
  }
  document.addEventListener('fullscreenchange', rehost)
  // 堆叠: 所有存活的 toast 从顶部 18px 起按高度依次排列, 关掉一条后自动补位
  const stackToasts = () => {
    let top = 18
    document.querySelectorAll('.site-toast').forEach((el) => {
      el.style.top = `${top}px`
      top += el.offsetHeight + 10
    })
  }
  stackToasts()
  t.querySelector('.site-toast-ok').onclick = () => {
    document.removeEventListener('fullscreenchange', rehost)
    t.classList.add('out')
    setTimeout(() => {
      t.remove()
      stackToasts()
    }, 280)
  }
}

// 居中玻璃拟态确认框, 返回 Promise<boolean>; 替代原生 confirm
function showConfirm(msg, okText = '确定', cancelText = '取消') {
  return new Promise((resolve) => {
    const mask = document.createElement('div')
    mask.className = 'site-dialog-mask'
    mask.innerHTML = `
      <div class="site-dialog" role="dialog" aria-modal="true">
        <div class="site-dialog-msg">${msg}</div>
        <div class="site-dialog-btns">
          <button type="button" class="site-dialog-btn site-dialog-cancel">${cancelText}</button>
          <button type="button" class="site-dialog-btn site-dialog-ok">${okText}</button>
        </div>
      </div>`
    // 必须留在 popupHost(): 沉浸全屏时 body 上的元素被 top layer 遮挡,
    // 之前末尾误加了一句 body.appendChild 把它搬回 body, 全屏内点跳过看不到弹窗
    popupHost().appendChild(mask)
    const close = (val) => {
      mask.classList.add('out')
      setTimeout(() => mask.remove(), 200)
      resolve(val)
    }
    mask.querySelector('.site-dialog-ok').onclick = () => close(true)
    mask.querySelector('.site-dialog-cancel').onclick = () => close(false)
    mask.onclick = (e) => {
      if (e.target === mask) close(false)
    }
  })
}

// ============ 实用工具 14: 番茄时钟 (高级表盘与沉浸全屏) ============
function rPomodoro(_, c) {
  let timer = null
  let totalSec = 25 * 60
  let remainSec = totalSec
  let isRunning = false
  let currentMode = 'focus' // 'focus' | 'sbreak' | 'lbreak' | 'custom'
  let roundIdx = 1 // 1 ~ 4 循环
  let lastFocusMins = 25 // 记住上一轮专注时长，休息结束后回到该时长
  let tickTarget = 0 // 基于时间戳的倒计时锚点，避免后台标签页节流导致计时不准
  const dayKey = () => new Date().toDateString()
  let todayCount = Number(localStorage.getItem('pomo_count') || 0)
  let todayMinutes = Number(localStorage.getItem('pomo_mins') || 0)

  // 禅意和弦提示音 (Web Audio API 双音和谐)
  const playZenChime = () => {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)()
      const now = ctx.currentTime
      const makeTone = (freq, delay = 0, dur = 1.2) => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(freq, now + delay)
        gain.gain.setValueAtTime(0.25, now + delay)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(now + delay)
        osc.stop(now + delay + dur)
      }
      makeTone(528, 0, 1.4) // 528Hz
      makeTone(1056, 0.12, 1.2) // 1056Hz
    } catch {}
  }

  c.innerHTML = `
    <div class="tool-wrap pomo-wrap">
      <div class="tool-tag-pills" id="pomoModes">
        <button type="button" class="tool-pill active" data-mode="focus" data-min="25">🍅 专注 25min</button>
        <button type="button" class="tool-pill" data-mode="focus45" data-min="45">⚡ 深度 45min</button>
        <button type="button" class="tool-pill" data-mode="lbreak" data-min="15">🌿 长休 15min</button>
        <button type="button" class="tool-pill" data-mode="sbreak" data-min="5">☕ 短休 5min</button>
        <button type="button" class="tool-pill" data-mode="custom">⏱️ 自定义</button>
      </div>

      <!-- 自定义时间输入抽屉 -->
      <div id="pomoCustomRow" class="pomo-custom-bar" style="display:none;">
        <span class="pomo-custom-lbl">设定专注时长:</span>
        <input type="number" id="pomoCustomIn" class="tool-input-txt" min="1" max="180" value="30" style="width:72px;text-align:center;" />
        <span class="pomo-custom-lbl">分钟</span>
        <div class="tool-actions-bar" style="gap:4px;">
          <button type="button" class="tool-btn-sm" data-quick="-5">-5min</button>
          <button type="button" class="tool-btn-sm" data-quick="+5">+5min</button>
          <button type="button" class="tool-btn-sm" data-quick="+15">+15min</button>
          <button type="button" class="tool-btn-act" id="pomoApplyCustom" style="padding:0 12px;">确定</button>
        </div>
      </div>

      <!-- 番茄树生长舞台 -->
      <div class="pomo-dial-container pomo-tree-stage">
        <svg class="pomo-tree-svg" viewBox="0 20 240 244" aria-hidden="true">
          <defs>
            <linearGradient id="pomoPotGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#e59a63" />
              <stop offset="100%" stop-color="#c4743f" />
            </linearGradient>
            <linearGradient id="pomoLeafGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#7cc65e" />
              <stop offset="100%" stop-color="#3f9e44" />
            </linearGradient>
            <!-- 果实三层渐变: 青绿打底, 橙/红两层覆盖随成熟度淡入 (转色由 --ripe1/--ripe2 驱动) -->
            <radialGradient id="pomoFruitBase" cx="35%" cy="30%" r="80%">
              <stop offset="0%" stop-color="#c3e08e" />
              <stop offset="45%" stop-color="#8bc34a" />
              <stop offset="100%" stop-color="#5f9738" />
            </radialGradient>
            <radialGradient id="pomoFruitAmber" cx="35%" cy="30%" r="80%">
              <stop offset="0%" stop-color="#ffd97e" />
              <stop offset="50%" stop-color="#f2a93c" />
              <stop offset="100%" stop-color="#d97f2a" />
            </radialGradient>
            <radialGradient id="pomoFruitRipe" cx="35%" cy="30%" r="80%">
              <stop offset="0%" stop-color="#ff9a70" />
              <stop offset="50%" stop-color="#ef4d3c" />
              <stop offset="100%" stop-color="#c81d33" />
            </radialGradient>
            <radialGradient id="pomoFruitAO" cx="50%" cy="40%" r="62%">
              <stop offset="0%" stop-color="rgba(0,0,0,0.16)" />
              <stop offset="100%" stop-color="rgba(0,0,0,0)" />
            </radialGradient>
            <path id="pomoLeafShape" d="M0 0 C 9 -2 17 -11 19 -24 C 8 -23 1 -12 0 0 Z" />
            <!-- 番茄果实母版: 果身 + 棱沟 + 底部暗部 + 高光 + 萼片果柄, 三个果实经 <use> 复用 -->
            <g id="pomoFruit">
              <path
                d="M0 -11 C 6.6 -11 12 -6.2 12 0.3 C 12 6.8 6.6 11.4 0 11.4 C -6.6 11.4 -12 6.8 -12 0.3 C -12 -6.2 -6.6 -11 0 -11 Z"
                fill="url(#pomoFruitBase)"
                stroke="rgba(0,0,0,0.08)"
                stroke-width="1"
              />
              <path
                d="M0 -11 C 6.6 -11 12 -6.2 12 0.3 C 12 6.8 6.6 11.4 0 11.4 C -6.6 11.4 -12 6.8 -12 0.3 C -12 -6.2 -6.6 -11 0 -11 Z"
                fill="url(#pomoFruitAmber)"
                style="opacity: var(--ripe1, 0)"
              />
              <path
                d="M0 -11 C 6.6 -11 12 -6.2 12 0.3 C 12 6.8 6.6 11.4 0 11.4 C -6.6 11.4 -12 6.8 -12 0.3 C -12 -6.2 -6.6 -11 0 -11 Z"
                fill="url(#pomoFruitRipe)"
                style="opacity: var(--ripe2, 0)"
              />
              <path d="M-5 -9.4 C -6.4 -3.4 -6.4 3.6 -5 9.8" fill="none" stroke="rgba(0,0,0,0.07)" stroke-width="1.1" />
              <path d="M5 -9.4 C 6.4 -3.4 6.4 3.6 5 9.8" fill="none" stroke="rgba(0,0,0,0.07)" stroke-width="1.1" />
              <ellipse cx="0" cy="7" rx="8.6" ry="4.4" fill="url(#pomoFruitAO)" />
              <ellipse cx="-4.4" cy="-5" rx="4.4" ry="2.9" fill="rgba(255,255,255,0.5)" transform="rotate(-28 -4.4 -5)" />
              <circle cx="3.4" cy="-7.6" r="1.2" fill="rgba(255,255,255,0.75)" />
              <path d="M0 -9.8 C 0.5 -12 0.3 -13.8 1 -15.6" fill="none" stroke="#4c8c3f" stroke-width="2.2" stroke-linecap="round" />
              <path
                id="pomoSepal"
                d="M0 -9.6 C -2.9 -8.9 -6.2 -9.3 -8.7 -11 C -6.2 -12.3 -2.4 -11.6 0 -9.6 Z"
                fill="#3f9e44"
                stroke="rgba(0,0,0,0.06)"
                stroke-width="0.6"
              />
              <use href="#pomoSepal" transform="rotate(38 0 -9.6)" />
              <use href="#pomoSepal" transform="scale(-1 1)" />
              <use href="#pomoSepal" transform="scale(-1 1) rotate(38 0 -9.6)" />
              <circle cx="0" cy="-9.6" r="1.7" fill="#2f7d33" />
            </g>
          </defs>

          <!-- 植株: 随专注进度发芽、抽枝、展叶、结果 -->
          <g id="pomoPlant">
            <!-- 两层错相摇摆: 根部幅度小、梢部幅度大, 叠加出鞭状柔摆 (替代整体刚性旋转) -->
            <g id="pomoSway">
              <g id="pomoSwayMid">
                <path id="pomoStem" d="M120 226 C 111 198 127 178 120 154 C 115 136 125 126 120 112" />
                <path id="pomoBranchL" d="M119 170 C 106 166 94 160 85 151" />
                <path id="pomoBranchR" d="M120 148 C 133 144 147 139 156 129" />

                <g class="pomo-leaf" data-t="0.14" data-dur="0.1" data-x="120" data-y="214" data-r="-150" data-s="0.6"><use href="#pomoLeafShape" fill="url(#pomoLeafGrad)" /></g>
                <g class="pomo-leaf" data-t="0.2" data-dur="0.1" data-x="121" data-y="208" data-r="-20" data-s="0.6"><use href="#pomoLeafShape" fill="url(#pomoLeafGrad)" /></g>
                <g class="pomo-leaf" data-t="0.3" data-dur="0.12" data-x="118" data-y="186" data-r="-160" data-s="0.85"><use href="#pomoLeafShape" fill="url(#pomoLeafGrad)" /></g>
                <g class="pomo-leaf" data-t="0.36" data-dur="0.12" data-x="122" data-y="180" data-r="-15" data-s="0.85"><use href="#pomoLeafShape" fill="url(#pomoLeafGrad)" /></g>
                <g class="pomo-leaf" data-t="0.46" data-dur="0.12" data-x="100" data-y="162" data-r="-135" data-s="0.7"><use href="#pomoLeafShape" fill="url(#pomoLeafGrad)" /></g>
                <g class="pomo-leaf" data-t="0.52" data-dur="0.12" data-x="141" data-y="140" data-r="-40" data-s="0.7"><use href="#pomoLeafShape" fill="url(#pomoLeafGrad)" /></g>
                <g class="pomo-leaf" data-t="0.6" data-dur="0.12" data-x="119" data-y="136" data-r="-170" data-s="0.75"><use href="#pomoLeafShape" fill="url(#pomoLeafGrad)" /></g>
                <g class="pomo-leaf" data-t="0.64" data-dur="0.12" data-x="121" data-y="132" data-r="-5" data-s="0.75"><use href="#pomoLeafShape" fill="url(#pomoLeafGrad)" /></g>
                <g class="pomo-leaf" data-t="0.72" data-dur="0.12" data-x="120" data-y="118" data-r="-55" data-s="0.6"><use href="#pomoLeafShape" fill="url(#pomoLeafGrad)" /></g>

                <g class="pomo-tomato" data-t="0.4" data-dur="0.22" data-x="83" data-y="159">
                  <g class="t-inner">
                    <use href="#pomoFruit" />
                  </g>
                </g>
                <g class="pomo-tomato" data-t="0.55" data-dur="0.22" data-x="157" data-y="137">
                  <g class="t-inner">
                    <use href="#pomoFruit" />
                  </g>
                </g>
                <g class="pomo-tomato" data-t="0.7" data-dur="0.28" data-x="120" data-y="116">
                  <g class="t-inner">
                    <use href="#pomoFruit" />
                  </g>
                </g>
              </g>
            </g>
          </g>

          <!-- 花盆与土壤 -->
          <g id="pomoPot">
            <ellipse cx="120" cy="258" rx="42" ry="5" fill="rgba(0,0,0,0.08)" />
            <ellipse cx="120" cy="221" rx="30" ry="5" fill="#6b4226" />
            <path d="M88 224 L152 224 L146 258 L94 258 Z" fill="url(#pomoPotGrad)" />
            <rect x="84" y="218" width="72" height="10" rx="5" fill="#d98d52" />
          </g>

          <!-- 播种土粒: 生长启动瞬间从盆面迸起 (--dx/--dy 落点, --d 错相延迟) -->
          <g id="pomoSoilBurst">
            <circle cx="107" cy="220" r="2" fill="#8d5a2b" style="--dx: -17px; --dy: -13px" />
            <circle cx="116" cy="223" r="1.5" fill="#a9713d" style="--dx: -7px; --dy: -19px; --d: 0.05s" />
            <circle cx="125" cy="222" r="1.8" fill="#8d5a2b" style="--dx: 5px; --dy: -17px; --d: 0.1s" />
            <circle cx="133" cy="220" r="1.4" fill="#a9713d" style="--dx: 14px; --dy: -11px; --d: 0.06s" />
            <circle cx="121" cy="218" r="1.6" fill="#7a4c22" style="--dx: -1px; --dy: -21px; --d: 0.12s" />
            <circle cx="112" cy="221" r="1.3" fill="#7a4c22" style="--dx: 10px; --dy: -9px; --d: 0.16s" />
          </g>

          <!-- 丰收星光 -->
          <g id="pomoSparks">
            <g transform="translate(58 132)"><path class="pomo-spark" d="M0 -7 L2 -2 L7 0 L2 2 L0 7 L-2 2 L-7 0 L-2 -2 Z" fill="#ffd166" style="animation-delay:0s" /></g>
            <g transform="translate(184 112)"><path class="pomo-spark" d="M0 -7 L2 -2 L7 0 L2 2 L0 7 L-2 2 L-7 0 L-2 -2 Z" fill="#ffd166" style="animation-delay:0.25s" /></g>
            <g transform="translate(120 74)"><path class="pomo-spark" d="M0 -7 L2 -2 L7 0 L2 2 L0 7 L-2 2 L-7 0 L-2 -2 Z" fill="#ffd166" style="animation-delay:0.5s" /></g>
            <g transform="translate(96 184)"><path class="pomo-spark" d="M0 -7 L2 -2 L7 0 L2 2 L0 7 L-2 2 L-7 0 L-2 -2 Z" fill="#ffd166" style="animation-delay:0.75s" /></g>
            <g transform="translate(172 176)"><path class="pomo-spark" d="M0 -7 L2 -2 L7 0 L2 2 L0 7 L-2 2 L-7 0 L-2 -2 Z" fill="#ffd166" style="animation-delay:1s" /></g>
          </g>
        </svg>

        <!-- 时间与状态 (覆盖在番茄树上) -->
        <div class="pomo-time-block">
          <div class="pomo-mode-badge" id="pomoModeBadge">
            <span class="pomo-glow-dot"></span> <span id="pomoModeText">FOCUS · 专注中</span>
          </div>
          <div class="pomo-clock-digits" id="pomoTime">25:00</div>
          <div class="pomo-cycle-dots" id="pomoCycleDots">
            <span class="pomo-dot active"></span>
            <span class="pomo-dot"></span>
            <span class="pomo-dot"></span>
            <span class="pomo-dot"></span>
          </div>
          <div class="pomo-hint-msg" id="pomoHint">保持专注，远离干扰</div>
        </div>
      </div>

      <!-- 操作按钮栏: 主按钮居中一行，辅助按钮第二行 -->
      <div class="pomo-ctrl-bar">
        <button type="button" class="tool-btn-act pomo-btn-main" id="pomoToggle">
          <span class="pomo-btn-icon">▶</span><span id="pomoToggleText">开始专注</span>
        </button>
        <div class="pomo-ctrl-sub">
          <button type="button" class="tool-btn-dim" id="pomoReset" title="重置当前时钟">↺ 重置</button>
          <button type="button" class="tool-btn-dim" id="pomoSkip" title="跳过当前阶段">⏭ 跳过</button>
          <button type="button" class="tool-btn-dim pomo-fs-btn" data-pomo-fs="1" title="切换全屏沉浸模式">
            <span class="pomo-fs-enter-label"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg> 沉浸全屏</span>
            <span class="pomo-fs-exit-label"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg> 退出全屏</span>
          </button>
        </div>
      </div>

      <!-- 统计元信息 -->
      <div class="pomo-stat-footer" id="pomoStats">
        今日已完成 🍅 <b>${todayCount}</b> 次专注 · 累计 <b>${todayMinutes}</b> 分钟
      </div>
    </div>
  `

  const timeEl = c.querySelector('#pomoTime')
  const modeBadge = c.querySelector('#pomoModeBadge')
  const modeText = c.querySelector('#pomoModeText')
  const hintEl = c.querySelector('#pomoHint')
  const cycleDots = c.querySelectorAll('#pomoCycleDots .pomo-dot')
  const toggleBtn = c.querySelector('#pomoToggle')
  const toggleText = c.querySelector('#pomoToggleText')
  const resetBtn = c.querySelector('#pomoReset')
  const skipBtn = c.querySelector('#pomoSkip')
  const statsEl = c.querySelector('#pomoStats')
  const pills = c.querySelectorAll('#pomoModes .tool-pill')
  const customRow = c.querySelector('#pomoCustomRow')
  const customIn = c.querySelector('#pomoCustomIn')
  const applyCustomBtn = c.querySelector('#pomoApplyCustom')
  const pomoWrap = c.querySelector('.pomo-wrap')

  // ---- 番茄树生长系统: 专注进度驱动发芽 -> 抽枝 -> 展叶 -> 结果转色 ----
  const plantG = c.querySelector('#pomoPlant')
  const stemEl = c.querySelector('#pomoStem')
  const branchEls = [c.querySelector('#pomoBranchL'), c.querySelector('#pomoBranchR')]
  const leafEls = [...c.querySelectorAll('.pomo-leaf')]
  const tomatoEls = [...c.querySelectorAll('.pomo-tomato')]
  const soilBurstEl = c.querySelector('#pomoSoilBurst')

  const clamp01 = (v) => Math.min(1, Math.max(0, v))
  const easeOut = (t) => 1 - Math.pow(1 - t, 3)
  // 弹簧回弹: 末端冲过头一点再收回, 展叶比纯 easeOut 更有生命感
  const easeOutBack = (t) => {
    const c1 = 1.70158
    const c3 = c1 + 1
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
  }
  const hex2rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
  const mixColor = (stops, t) => {
    t = clamp01(t)
    let i = 0
    while (i < stops.length - 1 && t > stops[i + 1][0]) i++
    const [t0, c0] = stops[i]
    const [t1, c1] = stops[Math.min(i + 1, stops.length - 1)]
    const k = t1 === t0 ? 0 : (t - t0) / (t1 - t0)
    const a = hex2rgb(c0)
    const b = hex2rgb(c1)
    return `rgb(${Math.round(a[0] + (b[0] - a[0]) * k)},${Math.round(a[1] + (b[1] - a[1]) * k)},${Math.round(a[2] + (b[2] - a[2]) * k)})`
  }

  // 嫩茎到老茎的色阶: 新芽纤细黄绿 -> 成株粗壮深绿 (粗细与颜色都按株龄走)
  const STEM_STOPS = [
    [0, '#a6d36b'],
    [1, '#5f9e4b'],
  ]

  // 茎叶路径按长度揭示 (stroke-dash 描边生长)
  const vineEls = [stemEl, ...branchEls]
  vineEls.forEach((p) => {
    const len = p.getTotalLength()
    p.style.strokeDasharray = len
    p.style.strokeDashoffset = len
    p._len = len
  })

  const applyGrowth = (rawP) => {
    const g = clamp01(rawP)
    const now = Date.now()
    // 整株从盆中钻出的整体缩放 (嫩芽 -> 成株)
    const s = 0.22 + 0.78 * easeOut(g)
    plantG.setAttribute(
      'transform',
      `translate(${(120 * (1 - s)).toFixed(2)} ${(226 * (1 - s)).toFixed(2)}) scale(${s.toFixed(3)})`,
    )
    // 主茎先长，分枝随后; 粗细与颜色随株龄变化
    const reveal = (el, from, to) => {
      el.style.strokeDashoffset = el._len * (1 - clamp01((g - from) / (to - from)))
    }
    const stemAge = easeOut(g)
    reveal(stemEl, 0, 0.42)
    stemEl.style.strokeWidth = (1.6 + 3.4 * stemAge).toFixed(2)
    stemEl.style.stroke = mixColor(STEM_STOPS, stemAge)
    branchEls.forEach((b, i) => {
      const from = i === 0 ? 0.28 : 0.36
      const age = easeOut(clamp01((g - from) / 0.22))
      reveal(b, from, from + 0.22)
      b.style.strokeWidth = (1.2 + 2.2 * age).toFixed(2)
      b.style.stroke = mixColor(STEM_STOPS, age)
    })
    // 叶片依阈值次第舒展 (带回弹), 展开后随风轻微颤动且相位各异
    leafEls.forEach((leaf, idx) => {
      const local = easeOutBack(clamp01((g - Number(leaf.dataset.t)) / Number(leaf.dataset.dur || 0.12)))
      const wob = Math.sin(now / 650 + idx * 1.9) * 1.8 * local
      leaf.setAttribute(
        'transform',
        `translate(${leaf.dataset.x} ${leaf.dataset.y}) rotate(${(Number(leaf.dataset.r) + wob).toFixed(2)}) scale(${(Number(leaf.dataset.s || 1) * Math.max(local, 0.001)).toFixed(3)})`,
      )
      leaf.style.opacity = local > 0 ? 1 : 0
    })
    // 番茄依次结果、膨大; 转色走双层覆盖渐变 (青绿 -> 橙 -> 红润), 由 CSS 变量穿透 <use> 驱动
    tomatoEls.forEach((tm) => {
      const local = clamp01((g - Number(tm.dataset.t)) / Number(tm.dataset.dur || 0.2))
      tm.setAttribute(
        'transform',
        `translate(${tm.dataset.x} ${tm.dataset.y}) scale(${Math.max(easeOut(local), 0.001).toFixed(3)})`,
      )
      tm.style.opacity = local > 0 ? 1 : 0
      tm.style.setProperty('--ripe1', clamp01(local / 0.55).toFixed(3))
      tm.style.setProperty('--ripe2', clamp01((local - 0.45) / 0.55).toFixed(3))
      tm.classList.toggle('is-ripe', local >= 1)
    })
  }

  // 生长动画的 rAF 循环: 进度从 tickTarget 时间戳逐帧换算, 两次整秒之间运动也连续。
  // 只在「运行中 + 专注阶段」转, 暂停/休息/离场即停; 后台标签页 rAF 暂停,
  // 回到前台时按时间戳直接落到正确进度, 不会累积漂移
  let growthRaf = 0
  const growthFrame = () => {
    growthRaf = 0
    if (!c.isConnected || !isRunning || isBreakMode()) return
    const totalMs = totalSec * 1000
    const elapsedMs = Math.min(totalMs, Math.max(0, totalMs - (tickTarget - Date.now())))
    applyGrowth(totalMs > 0 ? elapsedMs / totalMs : 0)
    growthRaf = requestAnimationFrame(growthFrame)
  }
  const startGrowthLoop = () => {
    if (!growthRaf) growthRaf = requestAnimationFrame(growthFrame)
  }
  const stopGrowthLoop = () => {
    if (growthRaf) {
      cancelAnimationFrame(growthRaf)
      growthRaf = 0
    }
  }

  // 播种时刻: 土粒从盆面迸起 (重置动画以支持反复触发)
  const soilBurst = () => {
    if (!soilBurstEl) return
    soilBurstEl.classList.remove('play')
    void soilBurstEl.getBoundingClientRect()
    soilBurstEl.classList.add('play')
  }

  const isBreakMode = () => currentMode === 'sbreak' || currentMode === 'lbreak'

  // 跨天统计清零：打开卡片时与每个阶段结束时都校验一次
  const rollDailyStats = () => {
    if (localStorage.getItem('pomo_date') !== dayKey()) {
      localStorage.setItem('pomo_date', dayKey())
      todayCount = 0
      todayMinutes = 0
      localStorage.setItem('pomo_count', todayCount)
      localStorage.setItem('pomo_mins', todayMinutes)
      statsEl.innerHTML = `今日已完成 🍅 <b>0</b> 次专注 · 累计 <b>0</b> 分钟`
    }
  }
  rollDailyStats()

  const updateUI = () => {
    const m = Math.floor(remainSec / 60)
    const s = remainSec % 60
    timeEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`

    // 轮次点点点亮
    cycleDots.forEach((dot, idx) => {
      dot.classList.toggle('active', idx < roundIdx)
    })

    // 专注时番茄树随进度生长；休息期间生长冻结，果实保持成熟状态
    if (!isBreakMode()) {
      const progress = totalSec > 0 ? (totalSec - remainSec) / totalSec : 0
      applyGrowth(progress)
    }
  }

  const setMode = (mode, minutes) => {
    currentMode = mode
    stop()
    totalSec = minutes * 60
    remainSec = totalSec

    const isBreak = mode === 'sbreak' || mode === 'lbreak'
    if (!isBreak) lastFocusMins = minutes // 专注/自定义模式均记录，供休息结束后恢复
    if (pomoWrap) pomoWrap.classList.toggle('is-break', isBreak)
    if (modeBadge) modeBadge.classList.toggle('is-break', isBreak)

    if (!isBreak) {
      // 新一轮专注: 重新播种，番茄树从头生长
      pomoWrap.classList.remove('is-harvest')
      applyGrowth(0)
      soilBurst()
    }

    if (mode === 'sbreak') {
      modeText.textContent = 'BREAK · 小憩片刻'
      // 成熟提示已由顶部弹窗承担, 这里不再重复文案
      hintEl.textContent = ''
    } else if (mode === 'lbreak') {
      modeText.textContent = 'RELAX · 深度长休'
      hintEl.textContent = '满树红果，好好犒劳自己'
    } else {
      modeText.textContent = 'FOCUS · 专注中'
      hintEl.textContent = `第 ${roundIdx}/4 轮专注，番茄正在成长`
    }
    updateUI()
  }

  // 主按钮文案跟随阶段: 休息段若仍显示「开始专注」, 用户点击后走的是休息倒计时,
  // 却以为在开新一轮专注 —— 表现为「时间不对、树没重置」。文案必须如实反映行为
  const syncToggleText = () => {
    const icon = c.querySelector('.pomo-btn-icon')
    if (isRunning) {
      toggleText.textContent = isBreakMode() ? '暂停休息' : '暂停时钟'
      icon.textContent = '⏸'
    } else if (isBreakMode()) {
      toggleText.textContent = '开始休息'
      icon.textContent = '▶'
    } else {
      toggleText.textContent = '开始专注'
      icon.textContent = '▶'
    }
  }

  const stop = () => {
    if (timer) clearInterval(timer)
    timer = null
    isRunning = false
    stopGrowthLoop()
    syncToggleText()
    toggleBtn.classList.remove('running')
    modeBadge.classList.remove('pulsing')
    // 时间停止 → 树停止摇摆生长
    pomoWrap.classList.remove('is-growing')
  }

  // 阶段结束 (自然走完或手动跳过): 专注结算并进入休息 / 休息结束并开启新一轮
  const finishPhase = () => {
    stop()
    const elapsedSec = Math.max(0, totalSec - remainSec) // 实际专注/休息时长 (跳过时按真实秒数计)
    remainSec = 0
    updateUI()
    playZenChime()
    rollDailyStats()

    if (currentMode.startsWith('focus') || currentMode === 'custom') {
      todayCount++
      const addedMins = Math.round(elapsedSec / 60)
      todayMinutes += addedMins
      localStorage.setItem('pomo_count', todayCount)
      localStorage.setItem('pomo_mins', todayMinutes)
      statsEl.innerHTML = `今日已完成 🍅 <b>${todayCount}</b> 次专注 · 累计 <b>${todayMinutes}</b> 分钟`
      // 丰收时刻: 果实全部红透，星光闪烁
      pomoWrap.classList.add('is-harvest')

      if (roundIdx < 4) {
        roundIdx++
        showToast('🎉 番茄成熟啦，采摘成功！休息一下吧~')
        pills.forEach((p) => p.classList.toggle('active', p.dataset.mode === 'sbreak'))
        customRow.style.display = 'none'
        setMode('sbreak', 5)
      } else {
        roundIdx = 1
        showToast('🏆 满树红果大丰收！进入 15 分钟长休息~')
        pills.forEach((p) => p.classList.toggle('active', p.dataset.mode === 'lbreak'))
        customRow.style.display = 'none'
        setMode('lbreak', 15)
      }
    } else {
      showToast('⏰ 休息结束！精神满满，开启下一轮专注吧~')
      const focusMode = lastFocusMins === 45 ? 'focus45' : 'focus'
      pills.forEach((p) => p.classList.toggle('active', p.dataset.mode === focusMode))
      customRow.style.display = 'none'
      setMode(focusMode, lastFocusMins)
    }
  }

  toggleBtn.onclick = () => {
    if (isRunning) {
      stop()
    } else {
      isRunning = true
      syncToggleText()
      toggleBtn.classList.add('running')
      modeBadge.classList.add('pulsing')
      pomoWrap.classList.add('is-growing')
      // 满时长起步 = 种子刚下地, 迸起土粒; 暂停后续跑不算重新播种
      if (remainSec === totalSec) soilBurst()
      startGrowthLoop()

      // 时间戳驱动: 无论标签页是否被后台节流, 剩余时间始终取自真实时钟
      tickTarget = Date.now() + remainSec * 1000
      timer = setInterval(() => {
        // 卡片已重渲染/移除: 清掉旧定时器避免泄漏
        if (!c.isConnected) {
          clearInterval(timer)
          timer = null
          stopGrowthLoop()
          return
        }
        const left = Math.max(0, Math.round((tickTarget - Date.now()) / 1000))
        if (left !== remainSec) {
          remainSec = left
          updateUI()
        }
        if (remainSec === 0) finishPhase()
      }, 250)
    }
  }

  resetBtn.onclick = () => {
    stop()
    remainSec = totalSec
    pomoWrap.classList.remove('is-harvest')
    updateUI()
  }

  skipBtn.onclick = async () => {
    if (await showConfirm('确定跳过当前时钟阶段吗？', '跳过')) {
      // 与自然走完同一条结算链路: 跳过专注=番茄成熟+进入休息; 跳过休息=开启新一轮专注(树重新生长)
      finishPhase()
    }
  }

  pills.forEach((p) => {
    p.onclick = () => {
      pills.forEach((x) => x.classList.remove('active'))
      p.classList.add('active')
      const mode = p.dataset.mode
      if (mode === 'custom') {
        // 再点一次折叠抽屉；展开时应用当前自定义时长
        if (customRow.style.display === 'flex') {
          customRow.style.display = 'none'
        } else {
          customRow.style.display = 'flex'
          setMode('custom', parseInt(customIn.value, 10) || 30)
        }
      } else {
        customRow.style.display = 'none'
        const mins = parseInt(p.dataset.min, 10)
        setMode(mode, mins)
      }
    }
  })

  // 自定义时间调整
  c.querySelectorAll('#pomoCustomRow [data-quick]').forEach((btn) => {
    btn.onclick = () => {
      let cur = parseInt(customIn.value, 10) || 30
      const delta = parseInt(btn.dataset.quick, 10)
      cur = Math.min(180, Math.max(1, cur + delta))
      customIn.value = cur
      setMode('custom', cur)
    }
  })

  applyCustomBtn.onclick = () => {
    const cur = Math.min(180, Math.max(1, parseInt(customIn.value, 10) || 30))
    customIn.value = cur
    setMode('custom', cur)
    // 应用后收起自定义抽屉，不长期占据卡片空间
    customRow.style.display = 'none'
  }

  updateUI()
}

// ============ 实用工具 15: 随机决策与 3D 掷骰子 ============
// 骰面点数坐标 (100x100 viewBox)
const DEC_PIPS = {
  1: [[50, 50]],
  2: [
    [32, 32],
    [68, 68],
  ],
  3: [
    [32, 32],
    [50, 50],
    [68, 68],
  ],
  4: [
    [32, 32],
    [68, 32],
    [32, 68],
    [68, 68],
  ],
  5: [
    [32, 32],
    [68, 32],
    [50, 50],
    [32, 68],
    [68, 68],
  ],
  6: [
    [32, 27],
    [68, 27],
    [32, 50],
    [68, 50],
    [32, 73],
    [68, 73],
  ],
}
const DEC_FACE_SVG = (n) => {
  const isRed = n === 1 || n === 4
  const pipFill = isRed ? 'var(--dec-pip-red, #c23420)' : 'var(--dec-pip-ink, #2b221a)'
  const r = n === 1 ? 11.5 : 8.5
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><rect x="3" y="3" width="94" height="94" rx="20" fill="url(#decDieGrad)" stroke="var(--dec-die-edge, rgba(0,0,0,0.14))" stroke-width="1.5" />${DEC_PIPS[
    n
  ]
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${pipFill}" />`)
    .join('')}</svg>`
}
// 六面在立方体上的摆位 (骰子边长 110px -> 位移 55px)
const DEC_FACE_TF = {
  1: 'translateZ(55px)',
  6: 'rotateY(180deg) translateZ(55px)',
  2: 'rotateY(90deg) translateZ(55px)',
  5: 'rotateY(-90deg) translateZ(55px)',
  3: 'rotateX(90deg) translateZ(55px)',
  4: 'rotateX(-90deg) translateZ(55px)',
}
// 让第 N 面朝向观众所需的立方体旋转量
const DEC_FACE_ROT = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] }

function rDecision(_, c) {
  const PRESETS = {
    dice: { name: '🎲 掷骰子', dice: true },
    food: {
      name: '🍜 今天吃什么',
      options: [
        '沙县小吃',
        '兰州拉面',
        '黄焖鸡米饭',
        '隆江猪脚饭',
        '螺蛳粉',
        '麻辣烫',
        '冒菜',
        '重庆小面',
        '肥肠粉',
        '热干面',
        '桂林米粉',
        '新疆炒米粉',
        '炸酱面',
        '肉夹馍',
        '煎饼果子',
        '手抓饼',
        '鸡蛋灌饼',
        '烤冷面',
        '关东煮',
        '肠粉',
        '广式烧腊饭',
        '木桶饭',
        '馄饨',
        '蒸饺',
        '灌汤包',
        '豆浆油条',
        '汉堡炸鸡',
        'KFC',
        '麦当劳',
        '塔斯汀汉堡',
        '华莱士',
        '韩式炸鸡',
        '便利饭团',
        '钵钵鸡',
      ],
    },
  }

  let curPreset = 'dice'
  let rolling = false
  let spinX = -20
  let spinY = 30

  c.innerHTML = `
    <div class="tool-wrap">
      <div class="tool-tag-pills" id="decModes">
        ${Object.entries(PRESETS)
          .map(
            ([k, g]) =>
              `<button type="button" class="tool-pill ${k === 'dice' ? 'active' : ''}" data-k="${k}">${g.name}</button>`,
          )
          .join('')}
      </div>

      <div class="tool-dec-display">
        <svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
          <linearGradient id="decDieGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style="stop-color: var(--dec-die-top, #fffdf6)" />
            <stop offset="100%" style="stop-color: var(--dec-die-bot, #e8dbc2)" />
          </linearGradient>
        </defs></svg>
        <div class="dec-dice-scene" id="decDiceScene">
          <div class="dec-dice-shadow"></div>
          <div class="dec-dice-cube" id="decCube">
            ${[1, 2, 3, 4, 5, 6]
              .map((n) => `<div class="dec-dice-face" style="transform:${DEC_FACE_TF[n]}">${DEC_FACE_SVG(n)}</div>`)
              .join('')}
          </div>
        </div>
        <div class="dec-kiosk-scene hidden" id="decKioskScene">
          <svg class="dec-kiosk" viewBox="0 0 200 200" aria-hidden="true">
            <defs>
              <pattern id="decStripe" x="16" width="28" height="18" patternUnits="userSpaceOnUse">
                <rect width="14" height="18" fill="#f0544c" />
                <rect x="14" width="14" height="18" fill="#ffdfc2" />
              </pattern>
              <linearGradient id="decBodyGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#fff8ee" />
                <stop offset="100%" stop-color="#ffe0bd" />
              </linearGradient>
              <linearGradient id="decSlotGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#1d2230" />
                <stop offset="100%" stop-color="#333a4e" />
              </linearGradient>
              <radialGradient id="decGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="rgba(255,140,90,0.16)" />
                <stop offset="100%" stop-color="rgba(255,140,90,0)" />
              </radialGradient>
              <radialGradient id="decLampGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="rgba(255,209,102,0.5)" />
                <stop offset="100%" stop-color="rgba(255,209,102,0)" />
              </radialGradient>
            </defs>

            <!-- 背景光晕 -->
            <ellipse cx="100" cy="104" rx="92" ry="84" fill="url(#decGlow)" />

            <!-- 吊灯: 灯线 + 灯罩 + 灯泡 (工作时闪烁) -->
            <line x1="100" y1="0" x2="100" y2="5" stroke="rgba(0,0,0,0.25)" stroke-width="1.5" />
            <circle cx="100" cy="15.5" r="13" fill="url(#decLampGlow)" />
            <g class="dec-kiosk-light">
              <rect x="95" y="5" width="10" height="4.5" rx="2" fill="#e08556" stroke="rgba(0,0,0,0.1)" />
              <circle cx="100" cy="15.5" r="6" fill="#ffd166" stroke="rgba(0,0,0,0.12)" />
              <circle cx="100" cy="16.5" r="2.8" fill="#fff3c4" />
              <circle cx="98" cy="13.5" r="1.2" fill="rgba(255,255,255,0.85)" />
            </g>
            <line x1="100" y1="21.5" x2="100" y2="26" stroke="rgba(0,0,0,0.12)" stroke-width="1.5" />

            <!-- 遮阳棚: 条纹雨棚 + 一体波浪垂边 -->
            <rect x="16" y="26" width="168" height="16" fill="url(#decStripe)" />
            <path
              d="M16 42 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 L184 36 L16 36 Z"
              fill="url(#decStripe)"
            />
            <path
              d="M16 42 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0 a7 7 0 0 0 14 0"
              fill="none"
              stroke="rgba(0,0,0,0.12)"
              stroke-width="1.2"
            />
            <!-- 雨棚投到机身的柔影 -->
            <rect x="24" y="52" width="152" height="5" rx="2.5" fill="rgba(0,0,0,0.07)" />

            <!-- 机身: 奶油渐变 + 顶缘高光 + 侧缘明暗 -->
            <rect x="30" y="54" width="140" height="96" rx="14" fill="url(#decBodyGrad)" stroke="rgba(0,0,0,0.08)" />
            <rect x="34" y="58" width="132" height="7" rx="3.5" fill="rgba(255,255,255,0.5)" />
            <rect x="157" y="60" width="9" height="84" rx="4.5" fill="rgba(0,0,0,0.045)" />
            <rect x="34" y="60" width="5" height="84" rx="2.5" fill="rgba(255,255,255,0.4)" />

            <!-- 招牌药丸: 一碗热汤面 + MENU（居中排布，图标与文字留足间距不重叠） -->
            <rect x="66" y="59" width="68" height="16" rx="8" fill="#c44a32" stroke="rgba(0,0,0,0.08)" />
            <path d="M77 66.2 a6.5 6.5 0 0 0 13 0 Z" fill="#fff6ec" />
            <rect x="80.5" y="72.4" width="6" height="1.4" rx="0.7" fill="#fff6ec" opacity="0.85" />
            <text x="110" y="69.8" text-anchor="middle" font-size="8" font-weight="700" letter-spacing="0.8" fill="#fff6ec">MENU</text>

            <!-- 屏幕: 深色 bezel + 扫描线 + 荧光描边 -->
            <rect x="44" y="82" width="112" height="36" rx="10" fill="#262b3a" stroke="#eec08a" stroke-opacity="0.55" />
            <rect x="49" y="87" width="102" height="26" rx="6" fill="#1f2433" />
            <rect x="49" y="87" width="102" height="26" rx="6" fill="none" stroke="#5eead4" stroke-opacity="0.28" />
            <rect x="51" y="94" width="98" height="1.4" fill="rgba(255,255,255,0.05)" />
            <rect x="51" y="102" width="98" height="1.4" fill="rgba(255,255,255,0.05)" />
            <text id="decScreenText" x="100" y="104" text-anchor="middle" font-size="11" font-weight="700" fill="#8be0ae">READY</text>

            <!-- 投币口 (含半枚金币) 与状态按钮 -->
            <rect x="40" y="124" width="10" height="15" rx="4" fill="#2a2f3a" />
            <circle cx="45" cy="122.5" r="5" fill="#ffd166" stroke="#d9a63c" />
            <text x="45" y="125" text-anchor="middle" font-size="6.5" font-weight="700" fill="#8a5a00">¥</text>
            <circle cx="159" cy="122" r="4.5" fill="#ffd166" stroke="rgba(0,0,0,0.1)" />
            <circle cx="159" cy="130.5" r="4.5" fill="#7dd3a8" stroke="rgba(0,0,0,0.1)" />
            <circle cx="88" cy="128.5" r="1.7" fill="#7dd3a8" opacity="0.85" />
            <circle cx="97" cy="128.5" r="1.7" fill="#ffd166" opacity="0.85" />
            <circle cx="106" cy="128.5" r="1.7" fill="#f0705c" opacity="0.85" />
            <circle cx="115" cy="128.5" r="1.7" fill="#7dd3a8" opacity="0.85" />

            <!-- 出票口: 加宽内凹暗槽 + 出纸白边 + 两侧螺钉 -->
            <rect x="40" y="136" width="120" height="12" rx="6" fill="url(#decSlotGrad)" />
            <rect x="44" y="137.5" width="112" height="3" rx="1.5" fill="rgba(255,255,255,0.22)" />
            <rect x="42" y="146" width="116" height="1.5" rx="0.75" fill="rgba(255,255,255,0.16)" />
            <circle cx="35" cy="142" r="1.7" fill="#e8a568" stroke="rgba(0,0,0,0.12)" />
            <circle cx="165" cy="142" r="1.7" fill="#e8a568" stroke="rgba(0,0,0,0.12)" />

            <!-- 支脚与地面 -->
            <rect x="44" y="150" width="20" height="11" rx="4.5" fill="#e08556" />
            <rect x="44" y="156" width="20" height="5" rx="2.5" fill="rgba(0,0,0,0.08)" />
            <rect x="136" y="150" width="20" height="11" rx="4.5" fill="#e08556" />
            <rect x="136" y="156" width="20" height="5" rx="2.5" fill="rgba(0,0,0,0.08)" />
            <ellipse cx="100" cy="179" rx="74" ry="7" fill="rgba(0,0,0,0.09)" />
            <ellipse cx="100" cy="178" rx="44" ry="4" fill="rgba(0,0,0,0.06)" />

            <!-- 装饰星光 -->
            <path d="M13 72 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 Z" fill="#ffd166" opacity="0.85" />
            <path d="M189 86 l1.8 4.4 4.4 1.8 -4.4 1.8 -1.8 4.4 -1.8 -4.4 -4.4 -1.8 4.4 -1.8 Z" fill="#ffd166" opacity="0.7" />
            <circle cx="22" cy="118" r="1.6" fill="#f0705c" opacity="0.5" />
            <circle cx="180" cy="118" r="1.3" fill="#7dd3a8" opacity="0.55" />
          </svg>
          <div class="dec-ticket-clip">
            <div class="dec-ticket" id="decTicket">
              <div class="dec-ticket-brand">TODAY'S MENU</div>
              <div class="dec-ticket-name" id="decTicketName">--</div>
              <div class="dec-ticket-bars"></div>
            </div>
          </div>
        </div>
        <div class="tool-dec-badge" id="decBadge">等待决策</div>
        <div class="tool-dec-val" id="decWinner">准备就绪</div>
      </div>

      <div class="tool-actions-bar" style="justify-content:center;margin-top:14px;">
        <button type="button" class="tool-btn-act" id="decRollBtn" style="padding:10px 28px;font-size:15px;">🎲 开始随机决策</button>
      </div>
    </div>
  `

  const winnerEl = c.querySelector('#decWinner')
  const badgeEl = c.querySelector('#decBadge')
  const rollBtn = c.querySelector('#decRollBtn')
  const cube = c.querySelector('#decCube')
  const scene = c.querySelector('#decDiceScene')
  const kioskScene = c.querySelector('#decKioskScene')
  const screenText = c.querySelector('#decScreenText')
  const ticket = c.querySelector('#decTicket')
  const ticketName = c.querySelector('#decTicketName')
  const pills = c.querySelectorAll('#decModes .tool-pill')

  const applyPreset = (k) => {
    curPreset = k
    const isDice = !!PRESETS[k].dice
    scene.classList.toggle('hidden', !isDice)
    kioskScene.classList.toggle('hidden', isDice)
    badgeEl.textContent = '等待决策'
    winnerEl.textContent = '准备就绪'
    ticket.classList.remove('out')
    kioskScene.classList.remove('done')
    screenText.textContent = 'READY'
    if (isDice) cube.style.transform = `rotateX(${spinX}deg) rotateY(${spinY}deg)`
  }

  // 3D 骰子: 在累计角度上多滚 2~3 圈, 缓动减速后停在目标面
  const rollDice = () => {
    rolling = true
    rollBtn.disabled = true
    badgeEl.textContent = '骰子滚动中...'
    badgeEl.classList.add('rolling')
    winnerEl.textContent = ''
    scene.classList.add('rolling')

    const n = 1 + Math.floor(Math.random() * 6)
    spinX += 360 * (2 + Math.floor(Math.random() * 2))
    spinY += 360 * (2 + Math.floor(Math.random() * 2))
    const [fx, fy] = DEC_FACE_ROT[n]
    cube.style.transform = `rotateX(${spinX + fx}deg) rotateY(${spinY + fy}deg)`

    setTimeout(() => {
      scene.classList.remove('rolling')
      badgeEl.textContent = '🎉 命中结果'
      badgeEl.classList.remove('rolling')
      winnerEl.textContent = `${n} 点`
      rolling = false
      rollBtn.disabled = false
    }, 1750)
  }

  // 出票机: 机身振动+灯闪+屏幕滚动菜名, 然后吐出印有结果的小票
  const rollFood = () => {
    rolling = true
    rollBtn.disabled = true
    badgeEl.textContent = '出票中...'
    badgeEl.classList.add('rolling')
    winnerEl.textContent = ''
    ticket.classList.remove('out')
    kioskScene.classList.remove('done')
    kioskScene.classList.add('working')

    const opts = PRESETS.food.options
    const final = opts[Math.floor(Math.random() * opts.length)]
    let count = 0
    const iv = setInterval(() => {
      count++
      if (count < 15) {
        screenText.textContent = opts[Math.floor(Math.random() * opts.length)].slice(0, 6)
        return
      }
      clearInterval(iv)
      screenText.textContent = '出票成功'
      ticketName.textContent = final
      ticket.classList.add('out')
      kioskScene.classList.remove('working')
      kioskScene.classList.add('done')
      badgeEl.textContent = '🎉 命中结果'
      badgeEl.classList.remove('rolling')
      winnerEl.textContent = final
      rolling = false
      rollBtn.disabled = false
    }, 90)
  }

  rollBtn.onclick = () => {
    if (rolling) return
    if (PRESETS[curPreset].dice) rollDice()
    else rollFood()
  }

  pills.forEach((p) => {
    p.onclick = () => {
      if (rolling) return
      pills.forEach((x) => x.classList.remove('active'))
      p.classList.add('active')
      applyPreset(p.dataset.k)
    }
  })

  applyPreset('dice')
}

// ============ P3: 键盘快捷键 ============
let kbCardIndex = -1

function initKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase()
    const isInput = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable

    // Escape: 始终生效
    if (e.key === 'Escape') {
      if (isInput) {
        e.target.blur()
        return
      }
      // 取消卡片聚焦
      clearKbFocus()
      return
    }

    // 输入框内不触发 j/k/r
    if (isInput) return

    const cards = [...document.querySelectorAll('.card')]
    if (!cards.length) return

    if (e.key === 'j') {
      e.preventDefault()
      kbCardIndex = Math.min(kbCardIndex + 1, cards.length - 1)
      setKbFocus(cards[kbCardIndex])
    } else if (e.key === 'k') {
      e.preventDefault()
      kbCardIndex = Math.max(kbCardIndex - 1, 0)
      setKbFocus(cards[kbCardIndex])
    } else if (e.key === 'r' && kbCardIndex >= 0 && kbCardIndex < cards.length) {
      e.preventDefault()
      const card = cards[kbCardIndex]
      const id = card.id.replace('card-', '')
      const ep = EPS.find((e) => e.id === id)
      if (ep) load(ep, true)
    }
  })
}

function setKbFocus(card) {
  $$('.card.kb-focus').forEach((c) => c.classList.remove('kb-focus'))
  if (card) {
    card.classList.add('kb-focus')
    card.scrollIntoView({ behavior: SMOOTH, block: 'nearest' })
  }
}

function clearKbFocus() {
  $$('.card.kb-focus').forEach((c) => c.classList.remove('kb-focus'))
  kbCardIndex = -1
}

init()

// 后台休眠节能：页面隐藏（切后台/最小化）时暂停动画与高频活动，减少无效 GPU 与电量消耗
document.addEventListener('visibilitychange', () => {
  document.documentElement.classList.toggle('page-hidden', document.hidden)
})

// 滚动降档：吸顶玻璃层在滚动时背景每帧都在变，是掉帧主因。滚动期间把全局模糊半径
// 压到 4px（详见 style.css 的 --glass-blur），停稳 160ms 后恢复。
// ⚠️ 只响应页面文档本身的滚动：弹窗内容区、卡片内部、侧栏抽屉等内部滚动容器
// 也会冒泡到捕获阶段，若改 :root 的 --glass-blur 会让全页几十个毛玻璃层同时重算，
// 手机端在弹窗里滑一下，背后页面就会明暗/糊度跳变，表现为明显闪烁。
let scrollIdleTimer = 0
let isScrolling = false
document.addEventListener(
  'scroll',
  (e) => {
    const t = e.target
    if (t !== document && t !== document.documentElement && t !== document.body) return
    if (!isScrolling) {
      isScrolling = true
      document.documentElement.classList.add('is-scrolling')
    }
    clearTimeout(scrollIdleTimer)
    scrollIdleTimer = setTimeout(() => {
      isScrolling = false
      document.documentElement.classList.remove('is-scrolling')
    }, 160)
  },
  { passive: true, capture: true },
)
