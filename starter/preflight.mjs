// Conservative review for the current hosted Web submission path.
// Never import, evaluate, or start code from the directory being inspected.
import {lstat, readFile, readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {validateManifest} from '../validate.mjs'
import {isWebAsset, reserved} from '../web-assets.mjs'
import {inspectCover} from './cover.mjs'

const builtins = new Set(['signal-garden','linden-see','twin-gate','qinglan-fishing','star-delivery'])
const budget = 48 * 1024 ** 2
const decoder = new TextDecoder('utf-8', {fatal:true})
const bridge = new URL('../browser.js', import.meta.url)
export const solo = 'eop-solo.js'
export const hook = '<script src="./' + solo + '"></script>'
export const head = /<head(?:\s[^>]*)?>/i
export function validId(id) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 48 || reserved.test(id) || builtins.has(id))
    throw Error('请换未被占用的作品 ID，使用小写字母、数字及词间短横线，最长 48 字符，避开内置和系统保留名称。')
}

// Only relative resources are served under the session-specific review URL.
function references(files, file, source, errors) {
  function verify(value) {
    const ref = value.trim()
    if (!ref || /^(?:data:|blob:|#)/i.test(ref)) return
    const path = ref.split(/[?#]/,1)[0].replace(/^(\.\/)+/,'')
    if (!files.has(path)) {
      errors.add(file + ' 有未打包或非相对资源，请将文件放到同层并修正引用 ' +
        (/^(?:[a-z]+:|\/\/)/i.test(ref) ? '（外部地址）' : path.slice(0,100)))
    }
  }
  const isPage = file === 'index.html'
  if (isPage) {
    const markup = source.replace(/<!--[\s\S]*?-->/g,'').replace(/(<script\b[^>]*>)[\s\S]*?<\/script\s*>/gi,'$1')
    if (/<(?:base|iframe|object|embed)\b/i.test(markup)) errors.add('请移除 base、内嵌页面或插件，改用作品内相对资源。')
    if (/<meta\b[^>]*http-equiv\s*=\s*["']?(?:content-security-policy|refresh)/i.test(markup))
      errors.add('入口含额外安全策略或页面跳转，需检查与宿主桥的兼容性。')
    for (const m of markup.matchAll(/<(script|link|img|audio|video|source|track)\b([^>]*)>/gi)) {
      const attr = m[1].toLowerCase()==='link' ? 'href' : 'src'
      const match = m[2].match(new RegExp('\\s'+attr+'\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27|([^\\s>]+))','i'))
      if (match) verify(match[1] ?? match[2] ?? match[3])
    }
  }
  if (isPage || file.endsWith('.css')) {
    const css = isPage ? [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>|\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)]
      .map(m=>m[1]??m[2]??m[3]).join('\n') : source
    for (const m of css.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/(?:url\(\s*|@import\s+)["']?([^"'\s)]+)/gi)) verify(m[1])
  }
  if (file.endsWith('.css')) return ''
  const js = isPage ? [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(m=>m[1]).join('\n') : source
  for (const m of js.matchAll(/(?:^|[\n;])\s*(?:import\s*(?:[^;'"]*?\sfrom\s*)?|export\s+[^;'"]*?\sfrom\s*)['"]([^'"\n]+)['"]/g))
    verify(m[1])
  return js
}
export async function readExport(directory) {
  if (!(await lstat(directory)).isDirectory()) throw Error('请选择实际 Web 导出目录，不接受链接或文件。')
  const entries = await readdir(directory,{withFileTypes:true})
  const project = entries.map(f=>f.name.toLowerCase())
  if (!project.includes('index.html')) {
    if (project.includes('project.godot')) throw Error('检测到 Godot 工程，请先单线程导出 Web 版本。检查插件与浏览器兼容性。')
    if (project.some(name=>name.endsWith('.uproject')||name.endsWith('.exe'))) throw Error('这是原生项目或程序。需要 Web 导出或专门的引擎适配器。')
    if (project.includes('package.json')) throw Error('检测到前端源码。请按原工程的构建脚本生成 Web 导出目录，再检查导出物。')
  }
  const issues = new Set()
  const files = new Map()
  const names = new Set()
  let bytes = 0
  for (const f of entries) {
    const key = f.name.toLowerCase()
    if (!f.isFile() || !isWebAsset(f.name) || /^(?:package(?:-lock)?|tsconfig|credentials?|secrets?|tokens?|service-account[^.]*)\.json$/i.test(key)) {
      if (f.isFile() && /^cover\.(?:jpe?g|png|webp|gif|svg|avif)$/i.test(key)) {
        issues.add(f.name+' 不支持打包。请重新导出为小写 cover.png 或 cover.webp 静态图，或移出作品目录并检查资源引用。')
        continue
      }
      issues.add(f.isDirectory() ? '存在子目录，请 AI 将导出物打平并更新相对引用。如这是源码，先构建独立 Web 版本。' :
        '含未支持的格式、私有配置、特殊文件或链接。请只传入独立 Web 导出目录。')
      continue
    }
    if (names.has(key)) issues.add('文件名不能仅大小写不同。')
    names.add(key)
    if (key.endsWith('.html') && f.name !== 'index.html') issues.add('仅支持一个入口 index.html。')
    const stat = await lstat(join(directory, f.name))
    if (!stat.isFile() || stat.nlink !== 1) issues.add('不支持链接或特殊文件。')
    if (key === 'world.json' && f.name !== key) issues.add('World.json 与保留清单 world.json 重名，请先核实原用途和引用。')
    if (!stat.size) issues.add(f.name + ' 是空文件。')
    if (key === 'world.json' && stat.size > 65536) issues.add('world.json 超过 64 KiB。')
    bytes += stat.size
  }
  if (!entries.some(f => f.name === 'index.html')) issues.add('缺少根入口 index.html。原生安装包需先导出 Web 或另做引擎适配。')
  if (entries.length > 128) issues.add('当前投稿最多支持 128 个文件。')
  if (bytes > budget) issues.add('Web 作品资源总计不得超过 48 MiB。')
  if (issues.size) throw Error([...issues].join('\n'))
  for (const f of entries) {
    const data = await readFile(join(directory,f.name))
    if (data.subarray(0,2).toString()==='MZ' || ['7f454c46','cffaedfe','cefaedfe','feedfacf','feedface'].includes(data.subarray(0,4).toString('hex')))
      throw Error('检测到原生可执行文件，请另做引擎适配。')
    if (f.name.endsWith('.wasm') && data.subarray(0,8).toString('hex') !== '0061736d01000000') throw Error('WASM 文件头无效。')
    files.set(f.name,data)
  }
  return files
}
export function analyze(files) {
  const html = decoder.decode(files.get('index.html'))
  const issues = new Set(), notes = new Set()
  const prefix = files.get('index.html').subarray(0,65536).toString()
  const match = prefix.match(head)
  if (!match || match.index !== prefix.replace(/<!--[\s\S]*?-->/g,s=>' '.repeat(s.length)).match(head)?.index ||
      match.index !== prefix.search(/<head\b[^>]*>/i) || /<script\b/i.test(prefix.slice(0,match.index)))
    issues.add('请在入口前 64 KiB 内、脚本之前提供真实的 <head>，移除其前方的示例 head 标签。')
  let connected = false, timed = false, mentionsBridge = false
  for (const [file,data] of files) {
    if (!/\.(js|html|css)$/.test(file)) continue
    const source = decoder.decode(data)
    const js = references(files,file,source,issues)
    if (js) {
      if (/\b(?:window|globalThis)\s*\.\s*Beyrealm\b|\bBeyrealm\s*\.\s*connect\b/.test(js)) mentionsBridge = true
      if (/\.\s*connect\s*\(/.test(js)) connected = true
      if (file !== solo && /\b(requestAnimationFrame|setInterval|setTimeout|AudioContext)\s*\(/.test(source)) timed = true
      if (/\b(localStorage|sessionStorage|indexedDB)\b/.test(source)) notes.add('需核验存档。宿主来源与原站不同，原存档不会自动迁移。')
      if (/\b(fetch|WebSocket|Worker|XMLHttpRequest)\s*\(/.test(source)) notes.add('有动态资源或网络请求。需实测，托管环境只允许同源连接。')
    }
  }
  if (timed) notes.add('检查计时、游戏循环和音频。自动接入只限制输入，需在 AI 适配时处理开始、暂停及退出。')
  if (issues.size) throw Error([...issues].join('\n'))
  const cover = inspectCover(files,notes)
  return {html,mentionsBridge,connected:mentionsBridge && connected,cover,notes:[...notes]}
}
export async function verify(files) {
  if (!files.has('world.json')) throw Error('缺少 world.json。原作请先使用 inspect 和 adapt。')
  const manifest = validateManifest(JSON.parse(decoder.decode(files.get('world.json'))))
  validId(manifest.id)
  if (manifest.protocol!=='2.0') throw Error('此工具包面向 EOP 2.0。0.1 作品请保留原版或按指南迁移桥。')
  if (manifest.version.length>32) throw Error('官网投稿版本号长度不能超过 32 个字符。')
  if (manifest.minPlayers>5) throw Error('当前投稿环境最多允许 5 人起步。')
  if (files.size>128 || files.get('world.json').length>65536) throw Error('加入接入文件后超出文件数量或清单大小限制。')
  const {html,connected,cover,notes} = analyze(files)
  if (!connected) throw Error('没有找到 Beyrealm 桥接代码。请先接入，再做运行验证。')
  if (files.has(solo) && (manifest.maxPlayers!==1 || manifest.capabilities?.lateJoin || !html.includes(hook)))
    throw Error('自动接入仅支持单人且入口必须加载 eop-solo.js。多人请按 v2-example 自行实现同步。')
  if (manifest.engine==='Godot' && (!files.has('index.js')||!files.has('index.wasm')||
      files.get('index.pck')?.subarray(0,4).toString()!=='GDPC'||/\bGODOT_THREADS_ENABLED\s*=\s*true\b/.test(html)))
    throw Error('请检查 Godot 单线程 Web 导出文件及文件头。')
  const bytes = [...files.values()].reduce((n,b)=>n+b.length,0)
  const overhead = (await lstat(bridge)).size + Buffer.byteLength('<script src="./__eop.js"></script>')
  if (bytes+overhead>budget) throw Error('计入接入文件和宿主桥后超过 48 MiB，请缩减内容。')
  return {manifest,names:[...files.keys()].sort(),cover,notes,bytes}
}
