// Conservative review for the current hosted Web submission path.
// Never import, evaluate, or start code from the directory being inspected.
import {lstat, readFile, readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {validateManifest} from '../validate.mjs'
import {isWebAsset, reserved} from '../web-assets.mjs'
import {inspectCover} from './cover.mjs'
import {previewLocales} from './locales.mjs'

const builtins = new Set(['signal-garden','linden-see','twin-gate','qinglan-fishing','star-delivery'])
const budget = 48 * 1024 ** 2
const decoder = new TextDecoder('utf-8', {fatal:true})
const bridge = new URL('../browser.js', import.meta.url)
export const solo = 'eop-solo.js'
export const hook = '<script src="./' + solo + '"></script>'
export const head = /<head(?:\s[^>]*)?>/i

// Keep the original message for run() callers. Codes and locations are independent
// of the wording, and only safe file names may reach terminal/JSON output.
function errors(issues, Type = Error) {
  return Object.assign(new Type(issues.map(item=>item.message).join('\n')), {issues})
}
export function failure(code,message,fix,file,field) {
  return errors([{code,message,fix,file,field}])
}
function problems() {
  const list = new Map()
  return {
    add(code,message,fix,file,field) {
      const key = [code,file,field,message].join('\0')
      if (list.has(key)) return
      if (list.size<64) list.set(key,{code,message,fix,file,field})
      else list.set('more',{code:'MORE_ISSUES',message:'仅列出前 64 个问题。',fix:'修复后重新检查剩余问题。'})
    },
    check(Type) {
      if (list.size) throw errors([...list.values()],Type)
    }
  }
}
function decode(file,data) {
  try { return decoder.decode(data) }
  catch (error) {
    if (error.code!=='ERR_ENCODING_INVALID_ENCODED_DATA') throw error
    throw Object.assign(error,{issues:[{code:'INVALID_UTF8',file,message:file+' 不是有效的 UTF-8 文本。',fix:'用原编码打开文件，再另存为 UTF-8。'}]})
  }
}

export function validId(id) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 48 || reserved.test(id) || builtins.has(id))
    throw failure('WORLD_ID','请换未被占用的作品 ID，使用小写字母、数字及词间短横线，最长 48 字符，避开内置和系统保留名称。',
      '新作选择独立 ID，旧作先核对原投稿 ID。本机无法查询线上占用情况。','world.json','id')
}

// Only relative resources are served under the session-specific review URL.
function references(files, file, source, errors) {
  function verify(value) {
    const ref = value.trim()
    if (!ref || /^(?:data:|blob:|#)/i.test(ref)) return
    const path = ref.split(/[?#]/,1)[0].replace(/^(\.\/)+/,'')
    if (files.has(path)) return
    const external = /^(?:[a-z]+:|\/\/)/i.test(ref)
    const name = /^[a-zA-Z0-9][\w.-]{0,254}$/.test(path)
    errors.add(external?'RESOURCE_EXTERNAL':name?'RESOURCE_MISSING':'RESOURCE_PATH',
      file + ' 有未打包或非相对资源，请将文件放到同层并修正引用 ' + (external?'（外部地址）':name?path:'（路径或文件名不合规）'),
      external?'使用有权随包分发的本地资源，移除外链。':'检查导出是否遗漏文件，逐字核对文件名、大小写和 ./ 相对路径。',file)
  }
  const isPage = file === 'index.html'
  if (isPage) {
    const markup = source.replace(/<!--[\s\S]*?-->/g,'').replace(/(<script\b[^>]*>)[\s\S]*?<\/script\s*>/gi,'$1')
    if (/<(?:base|iframe|object|embed)\b/i.test(markup))
      errors.add('ENTRY_EMBED','请移除 base、内嵌页面或插件，改用作品内相对资源。','把所需页面内容和交互整合进单一入口。',file)
    if (/<meta\b[^>]*http-equiv\s*=\s*["']?(?:content-security-policy|refresh)/i.test(markup))
      errors.add('ENTRY_META','入口含额外安全策略或页面跳转，需检查与宿主桥的兼容性。','检查 meta http-equiv，在独立导出副本中适配宿主策略。',file)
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
  if (!(await lstat(directory)).isDirectory()) throw failure('EXPORT_DIRECTORY','请选择实际 Web 导出目录，不接受链接或文件。','传入含 index.html 的文件夹路径。')
  const entries = await readdir(directory,{withFileTypes:true})
  const project = entries.map(f=>f.name.toLowerCase())
  if (!project.includes('index.html')) {
    if (project.includes('project.godot')) throw failure('EXPORT_SOURCE','检测到 Godot 工程，请先单线程导出 Web 版本。检查插件与浏览器兼容性。','将 index.html、index.js、index.wasm 与 index.pck 导出到同一层。')
    if (project.some(name=>name.endsWith('.uproject')||name.endsWith('.exe'))) throw failure('EXPORT_NATIVE','这是原生项目或程序。需要 Web 导出或专门的引擎适配器。','先核对能否从源码生成浏览器版本。')
    if (project.includes('package.json')) throw failure('EXPORT_SOURCE','检测到前端源码。请按原工程的构建脚本生成 Web 导出目录，再检查导出物。','只检查构建后的文件夹，排除依赖和开发配置。')
  }
  const issues = problems()
  const files = new Map()
  const stats = new Map()
  let bytes = 0
  for (const f of entries) {
    const key = f.name.toLowerCase()
    if (!f.isFile() || !isWebAsset(f.name) || /^(?:package(?:-lock)?|tsconfig|credentials?|secrets?|tokens?|service-account[^.]*)\.json$/i.test(key)) {
      if (f.isFile() && /^cover\.(?:jpe?g|png|webp|gif|svg|avif)$/i.test(key)) {
        issues.add('COVER_TYPE',f.name+' 不支持打包。请重新导出为小写 cover.png 或 cover.webp 静态图，或移出作品目录并检查资源引用。',
          '使用实际格式转换，不能只改扩展名。',f.name)
        continue
      }
      const name = /^[a-zA-Z0-9][\w.-]{0,254}$/.test(f.name) ? f.name : undefined
      if (f.isDirectory()) issues.add('EXPORT_NESTED','存在子目录，请 AI 将导出物打平并更新相对引用。如这是源码，先构建独立 Web 版本。',
        '调整构建输出，先核对有无同名资源再合并。',name)
      else issues.add('ASSET_UNSUPPORTED','含未支持的格式、私有配置、特殊文件或链接。请只传入独立 Web 导出目录。',
        '按 web-assets.mjs 核对文件名与格式，排除配置、凭据及链接。',name)
      continue
    }
    if (stats.has(key)) issues.add('ASSET_DUPLICATE','文件名不能仅大小写不同。','使用唯一文件名并同步修改引用。',f.name)
    if (key.endsWith('.html') && f.name !== 'index.html') issues.add('ENTRY_EXTRA','仅支持一个入口 index.html。','保留全小写入口，合并其他页面。',f.name)
    const stat = await lstat(join(directory, f.name))
    stats.set(key,stat)
    if (!stat.isFile() || stat.nlink !== 1) issues.add('ASSET_LINK','不支持链接或特殊文件。','只使用普通文件副本。',f.name)
    if (key === 'world.json' && f.name !== key) issues.add('MANIFEST_CASE','World.json 与保留清单 world.json 重名，请先核实原用途和引用。','清单文件名须全小写。',f.name)
    if (!stat.size) issues.add('ASSET_EMPTY',f.name + ' 是空文件。','重新导出有效内容，或移除无用文件和引用。',f.name)
    if (key === 'world.json' && stat.size > 65536) issues.add('MANIFEST_SIZE','world.json 超过 64 KiB。','精简清单，移除内嵌素材。',f.name)
    bytes += stat.size
  }
  if (!entries.some(f => f.name === 'index.html')) issues.add('ENTRY_MISSING','缺少根入口 index.html。原生安装包需先导出 Web 或另做引擎适配。','核对路径和文件名大小写。','index.html')
  if (entries.length > 128) issues.add('FILE_LIMIT','当前投稿最多支持 128 个文件。','清理未引用文件或合并资源并更新引用。')
  if (bytes > budget) issues.add('SIZE_LIMIT','Web 作品资源总计不得超过 48 MiB。','压缩素材并为注入的宿主桥预留空间。')
  issues.check()
  for (const f of entries) {
    const path = join(directory,f.name)
    const before = stats.get(f.name.toLowerCase())
    const data = await readFile(path)
    const after = await lstat(path)
    if (data.length!==before.size || !after.isFile() || after.nlink!==1 ||
        ['dev','ino','size','mtimeMs','ctimeMs'].some(key=>before[key]!==after[key]))
      throw failure('ASSET_CHANGED','读取期间导出文件发生变化。','等构建结束后再检查、预览或打包。',f.name)
    if (data.subarray(0,2).toString()==='MZ' || ['7f454c46','cffaedfe','cefaedfe','feedfacf','feedface'].includes(data.subarray(0,4).toString('hex')))
      throw failure('ASSET_NATIVE','检测到原生可执行文件，请另做引擎适配。','移出原生程序并重新导出 Web 版本。',f.name)
    if (f.name.endsWith('.wasm') && data.subarray(0,8).toString('hex') !== '0061736d01000000')
      throw failure('ASSET_WASM','WASM 文件头无效。','重新导出原始 WebAssembly 文件。',f.name)
    files.set(f.name,data)
  }
  return files
}
export function analyze(files) {
  const html = decode('index.html',files.get('index.html'))
  const issues = problems(), notes = new Set()
  const prefix = files.get('index.html').subarray(0,65536).toString()
  const match = prefix.match(head)
  if (!match || match.index !== prefix.replace(/<!--[\s\S]*?-->/g,s=>' '.repeat(s.length)).match(head)?.index ||
      match.index !== prefix.search(/<head\b[^>]*>/i) || /<script\b/i.test(prefix.slice(0,match.index)))
    issues.add('ENTRY_HEAD','请在入口前 64 KiB 内、脚本之前提供真实的 <head>，移除其前方的示例 head 标签。',
      '将注释示例和内联脚本移至实际 head 之后。','index.html')
  let connected = false, timed = false, mentionsBridge = false
  for (const [file,data] of files) {
    if (!/\.(js|html|css)$/.test(file)) continue
    const source = file==='index.html' ? html : decode(file,data)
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
  issues.check()
  const cover = inspectCover(files,notes)
  return {html,mentionsBridge,connected:mentionsBridge && connected,cover,notes:[...notes]}
}
const fieldFix = {
  protocol:'新作使用字符串 "2.0"，旧作先迁移握手与消息。',
  webPlay:'作者同意官网单人游玩后，按 EOP-2.md 完整填写 webPlay 四项。未授权时省略整个字段。',
  capabilities:'只声明已实现的能力，如 {"lateJoin":true}。不支持时可省略。',
  id:'例如 tiny-switch。旧作更新请保留原 ID。',
  version:'使用三段数字字符串，不含前导零，如 "1.0.0"。',
  runtime:'使用字符串 "web"。',
  entry:'使用字符串 "index.html"，核对入口文件名。',
  minPlayers:'填写能开始一局的实际最少人数，当前投稿最多 5 人起步。',
  maxPlayers:'填写可以同步的实际人数上限。单人适配器请填 1。',
  hints:'使用阶段名到短提示的对象，阶段名以小写字母开头，只含小写字母、数字、下划线和短横线。'
}

function readManifest(data) {
  if (!data) throw failure('MANIFEST_MISSING','缺少 world.json。原作请先使用 inspect 和 adapt。',
    '已接入作品请将清单与 index.html 放在同一层。','world.json')
  const source = decode('world.json',data)
  let value
  try { value = JSON.parse(source) }
  catch {
    throw errors([{code:'MANIFEST_JSON',file:'world.json',message:'请检查 world.json 的 UTF-8 编码与 JSON 语法。',
      fix:'使用双引号，移除注释和末尾多余的逗号。'}],SyntaxError)
  }
  const issues = problems()
  // validateManifest prefixes each reason with the field name. A malformed
  // hints key could inject extra lines. Report it separately while still
  // collecting independent diagnostics. Never accept the filtered copy.
  const hints = value?.hints
  let checked = value
  if (hints && typeof hints==='object' && !Array.isArray(hints)) {
    const entries = Object.entries(hints)
    const valid = entries.filter(([key])=>/^[a-z][a-z0-9_-]{0,31}$/.test(key))
    if (valid.length!==entries.length) {
      issues.add('MANIFEST_FIELD','hints 阶段名不合规，最长 32 位。',fieldFix.hints,'world.json','hints')
      checked = {...value,hints:Object.fromEntries(valid)}
    }
  }
  try { validateManifest(checked) }
  catch (error) {
    if (!(error instanceof TypeError)) throw error
    for (const line of error.message.split('\n')) {
      const field = line.split(' ',1)[0]
      if (!Object.hasOwn(fieldFix,field) && !/^(?:name|engine|description|soloHint|controls|hints\.[a-z][a-z0-9_-]{0,31})$/.test(field))
        issues.add('MANIFEST_INVALID','world.json 必须是一个对象','对照 v2-example/world.json 检查清单结构。','world.json')
      else issues.add('MANIFEST_FIELD',line,fieldFix[field]??'核对文本长度，去除首尾空白及控制字符。','world.json',field)
    }
  }
  issues.check(TypeError)
  return value
}

export async function verify(files) {
  const manifest = readManifest(files.get('world.json'))
  validId(manifest.id)
  if (manifest.protocol!=='2.0') throw failure('PROTOCOL_VERSION','此工具包面向 EOP 2.0。0.1 作品请保留原版或按指南迁移桥。',fieldFix.protocol,'world.json','protocol')
  if (manifest.version.length>32) throw failure('VERSION_LENGTH','官网投稿版本号长度不能超过 32 个字符。',fieldFix.version,'world.json','version')
  if (manifest.minPlayers>5) throw failure('PLAYER_LIMIT','当前投稿环境最多允许 5 人起步。','仅当作品可以在 5 人内开局时调低起步人数。','world.json','minPlayers')
  if (files.size>128 || files.get('world.json').length>65536) throw failure('EXPORT_LIMIT','加入接入文件后超出文件数量或清单大小限制。','清单最多 64 KiB，包含接入文件最多 128 个文件。')
  const {html,connected,cover,notes} = analyze(files)
  if (!connected) throw failure('BRIDGE_MISSING','没有找到 Beyrealm 桥接代码。请先接入，再做运行验证。',
    '核对入口脚本加载及 Beyrealm.connect 调用。不要手动打包宿主 browser.js。','index.html')
  if (files.has(solo) && (manifest.maxPlayers!==1 || manifest.capabilities?.lateJoin || !html.includes(hook))) {
    const field = manifest.maxPlayers!==1 ? 'maxPlayers' : manifest.capabilities?.lateJoin ? 'capabilities.lateJoin' : undefined
    throw failure('SOLO_CONFIG','自动接入仅支持单人且入口必须加载 eop-solo.js。多人请按 v2-example 自行实现同步。',
      '单人版保留入口适配脚本、人数设为 1 并关闭补位。多人版移除单人适配器后手动接桥。',
      field?'world.json':'index.html',field)
  }
  if (manifest.engine==='Godot' && (!files.has('index.js')||!files.has('index.wasm')||
      files.get('index.pck')?.subarray(0,4).toString()!=='GDPC'||/\bGODOT_THREADS_ENABLED\s*=\s*true\b/.test(html)))
    throw failure('GODOT_EXPORT','请检查 Godot 单线程 Web 导出文件及文件头。','核对 index.js、index.wasm、index.pck 文件，关闭线程后重新导出。','index.html')
  const bytes = [...files.values()].reduce((n,b)=>n+b.length,0)
  const overhead = (await lstat(bridge)).size + Buffer.byteLength('<script src="./__eop.js"></script>')
  if (bytes+overhead>budget) throw failure('SIZE_LIMIT','计入接入文件和宿主桥后超过 48 MiB，请缩减内容。',
    '至少减少 '+(bytes+overhead-budget)+' 字节的导出资源。保留宿主注入脚本。')
  const display = previewLocales(manifest,notes)
  const w = manifest.webPlay
  if (w) {
    const direction = {any:'横竖屏',landscape:'横屏',portrait:'竖屏'}[w.orientation]
    notes.push('本包声明作者同意官网单人游玩。'+(w.touch?'需触屏实测'+direction+'，运行 preview <作品目录> --mobile。':'未声明触屏支持。')+
      (w.cloudSave?'请验证存档读写、冲突和断网后继续游玩。':'未声明云存档。'))
    if (w.touch && !/<meta\b[^>]*\bname\s*=\s*["']?viewport\b/i.test(html))
      notes.push('未发现 viewport 声明，请检查手机上文字、按钮和画布的实际大小。')
    if (w.cloudSave && ![...files].some(([file,data]) => /\.(js|html)$/.test(file) && /\b(?:saveGame|cloudSave)\b/.test(data.toString())))
      notes.push('未发现存档写入代码。请实测保存并重进，未接入时将 cloudSave 改为 false。')
  }
  return {manifest,names:[...files.keys()].sort(),cover,notes,bytes,...display && {display}}
}
