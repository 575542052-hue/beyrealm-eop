#!/usr/bin/env node
// Node 24. No author code is executed by inspect, check, adapt, init, or pack.
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path'
import {mkdir, readFile, realpath, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {zipWriter} from './pack.mjs'
import {labelExport} from './starter/category.mjs'
import {types, isWebAsset} from './web-assets.mjs'
import {analyze, readExport, validId, verify, head, hook, solo, failure} from './starter/preflight.mjs'

const here = path => fileURLToPath(new URL(path, import.meta.url))
const help = [
  '彼界 EOP 2.0 · Web 创作者工具包',
  '  node eop.mjs inspect <原作 Web 导出目录>',
  '  node eop.mjs adapt <原作 Web 导出目录> <新目录> <作品id>',
  '  node eop.mjs init <新目录> <作品id> [--multi | --host | --realtime]   分席同步、房主裁决或实时输入示例',
  '  node eop.mjs init <新目录> <作品id> --web   作者同意官网单人游玩，生成横竖屏触控与云存档示例',
  '  node eop.mjs init <新目录> <作品id> --multi --web   官网单人试灯，桌面支持 1–3 人，不存档',
  '  node eop.mjs cloud <新文件.js>   给作品副本生成云存档助手，需按 EOP-2.md 接线并声明 webPlay',
  '  node eop.mjs language <新文件.js>   生成新模板自带的中英文切换助手，已有作品需手动提供文案',
  '  node eop.mjs menu <新文件.js>   生成游戏设置菜单助手，支持继续、语言、操作说明和确认回厅',
  '  node eop.mjs realtime <新文件.js>   生成可选的实时输入、顺序执行和确认助手',
  '  node eop.mjs actions <新文件.js>   生成可选的房主裁决、动作确认与重试助手',
  '  node eop.mjs pacing <新文件.js>   生成可选的连续状态限频函数，需在作品副本内接线',
  '  node eop.mjs check <作品目录>',
  '  node eop.mjs preview <受信任作品目录> [--players 人数] [--profile 网络条件]（默认按清单最少人数，最多 5 席）',
  '  node eop.mjs preview <受信任作品目录> --mobile   模拟手机单人视口，可切换横竖屏，无需连接真实账号',
  '  node eop.mjs nettest <受信任作品目录> --auto [--players 人数] [--profile 网络条件] [--seconds 秒] [--scenario 操作.json] [--json]',
  '网络模拟限 2–5 席。nettest 默认运行 local 本机、wan 抖动、queue 限速排队和 long 单程两秒。另用 --profile loss 模拟丢包，--profile hiccup 暂缓首席到第二席的状态 315 ms。自动测试需 Playwright 和 Chrome。',
  '  node eop.mjs pack <作品目录> <新文件.zip>',
  '可选封面与 world.json 同层，优先 cover.png，其次 cover.webp。请在投稿时核对封面预览，旧站可手动上传。',
  '检查与打包可追加 --json。请先阅读 AGENTS.md。'
].join('\n')

async function outside(directory, target) {
  const path = resolve(target)
  // Resolve the actual parent to catch aliases through symlinks and junctions.
  const r = relative(await realpath(directory),join(await realpath(dirname(path)),basename(path)))
  if (!isAbsolute(r) && r !== '..' && !r.startsWith('..'+sep))
    throw failure('OUTPUT_INSIDE','请将输出放在原作目录外。','使用与作品目录同级的新路径，不要写入作品本身。')
  return path
}

function original(files) {
  const report = analyze(files)
  if (files.has('world.json') || report.mentionsBridge || [...files.keys()].some(name=>name.toLowerCase()===solo) ||
      /\bElsewhere\s*\.\s*handshake|__eop\.js|id\s*=\s*["']eop-return/i.test(report.html))
    throw Error('已有接入文件、桥或保留标识。请先 check，按现有协议人工核对，避免重复接入。')
  if ([...files].some(([key,data])=>key.endsWith('.js') && /\bElsewhere\s*\.\s*handshake/.test(data.toString())))
    throw Error('检测到旧版桥，请按 0.1 接入或迁移，不要叠加两版桥。')
  return report
}

async function saveNew(path, files) {
  const report = await verify(files)
  await mkdir(path) // Never merge with, clean, or overwrite a creator's directory.
  for (const [name,data] of files) await writeFile(join(path,name),data,{flag:'wx'})
  return {...report,output:path,notes:[...report.notes,
    '请完善 world.json，确认实际引擎、名称和玩法，再分别测试独立与大厅运行。']}
}

const translations = {
  solo:{name:'Nine Lights', description:'Tap a light to flip it and its neighbors. Turn on all nine lights to win.',
    controls:'Tap a light or use the arrow keys and Space.', soloHint:'Light up all nine squares.'},
  '--multi':{name:'Signal Garden', description:'Tend your own lantern. Friends who join later can see the light you left for them.',
    controls:'Click or press Space to toggle your lantern.', soloHint:'Click or press Space to try your lantern.'},
  '--host':{name:'Morning Bells', description:'Ring the bell eight times together. The host counts each ring and teammates can see how long confirmation takes.',
    controls:'Click Ring or press Space. Reach eight rings together.', soloHint:'Ring the bell eight times.'},
  '--realtime':{name:'Tide Lights', description:'Sail close to the lanterns and light all six together. The host checks the distance and confirms each action.',
    controls:'Move with arrows, WASD or the pad. Use Space or Light.', soloHint:'Bring unlit lanterns into your ring. Light all six.'}
}
const languageSource = () => readFile(here('./starter/plain/eop-language.js'))
const menuSource = () => readFile(here('./starter/plain/eop-menu.js'))
const cloudSource = () => readFile(here('./starter/eop-cloud.js'))
const bilingual = template => ({defaultLocale:'zh-CN',locales:{en:translations[template]}})

async function adapt(source, target, id, template, web = false) {
  validId(id)
  const path = await outside(source,target)
  const files = await readExport(source)
  const {html} = original(files)
  const name = html.match(/<title\b[^>]*>([^<]{1,160})<\/title>/i)?.[1].trim().replace(/\s+/g,' ')
  const manifest = {
    protocol:'2.0', id, version:'1.0.0', name:[...(name||id)].slice(0,40).join('').trim(),
    engine:'HTML', runtime:'web', entry:'index.html', minPlayers:1, maxPlayers:1,
    description:template ? '轻触一盏灯，翻转它和相邻的灯。点亮九盏灯即可完成挑战。' : '单人 Web 作品。请在送审前填写真实玩法说明。',
  }
  if (template) {
    manifest.controls = '点击灯格，或用方向键选择后按空格。'
    manifest.soloHint = '点亮全部九盏灯。'
    Object.assign(manifest,bilingual('solo'))
    if (web) {
      manifest.webPlay = {solo:true,touch:true,orientation:'any',cloudSave:true}
      files.set('eop-cloud.js',await cloudSource())
    }
  }
  files.set('world.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n'))
  const cloud = web ? '<script defer src="./eop-cloud.js"></script>' : ''
  files.set('index.html',Buffer.from(html.replace(head,tag=>tag+hook+cloud)))
  files.set(solo,await readFile(here('./starter/solo.js')))
  return saveNew(path,files)
}

// Standalone browser helper for authors. Ship the same function we exercise in
// the kit tests, without importing the CLI or changing the injected bridge.
function createSnapshotSender(readLatest, send, intervalMs) {
  if (typeof readLatest!=='function' || typeof send!=='function' ||
      !Number.isFinite(intervalMs) || intervalMs<=0) throw TypeError('请提供快照读取、发送函数和正数毫秒间隔')
  let next = -Infinity
  return function tick(now = performance.now()) {
    if (!Number.isFinite(now)) throw TypeError('请使用单调毫秒时间')
    if (now<next) return
    // Never catch up with a burst of obsolete snapshots after a long frame.
    next = now + intervalMs
    return send(readLatest())
  }
}

const pacingSource = '// 只用于可替代的完整快照。技能、结算等事件单独发送。每局新建一次。\n'+createSnapshotSender+'\n'
const actionSource = () => readFile(here('./starter/host-actions.js'))
const realtimeSource = () => readFile(here('./starter/realtime.js'))

async function preview(command,[dir,...flags]) {
  const test = command==='nettest'
  const options = {bridge:here('./browser.js'),types}
  const allowed = test ? ['players','profile','seconds','scenario','auto'] : ['players','profile','mobile']
  if (!dir?.trim() || dir.startsWith('--')) throw Error('请指定受信任的本机导出目录。')
  while (flags.length) {
    const flag = flags.shift()
    const key = flag.slice(2)
    if (!flag.startsWith('--') || !allowed.includes(key) || Object.hasOwn(options,key)) throw Error(help)
    if (key==='auto' || key==='mobile') { options[key]=true; continue }
    const value = flags.shift()
    if (!value?.trim() || value.startsWith('--')) throw Error(flag+' 缺少参数。')
    if (key==='players' && !/^[1-5]$/.test(value)) throw Error('--players 人数须为 1 到 5 的整数。')
    if (key==='seconds' && !/^(?:[3-9]|[1-5][0-9]|60)$/.test(value)) throw Error('--seconds 需为 3 到 60 的整数。')
    options[key] = ['players','seconds'].includes(key) ? Number(value) : value
  }
  const {startPreview,nettest} = await import('./starter/preview.mjs')
  if (test) {
    if (!options.auto) throw Error('nettest 会在本机浏览器执行作品。仅对可信作品使用 --auto。')
    return nettest(dir,options)
  }
  const {url,close,players,capacity,report,network} = await startPreview(dir,options)
  process.once('SIGINT',close)
  process.once('SIGTERM',close)
  return {...report,url,players,capacity,network,notes:[...report.notes,
    `仅限可信作品本机预览，${players} 席起步${capacity>players?'，可补位至 '+capacity+' 席':''}。实际联机请另测。按 Ctrl+C 关闭，更改作品后请重启预览。`]}
}

export async function run(command,args) {
  if (command==='preview' || command==='nettest') return preview(command,args)
  const count = {init:2,adapt:3,inspect:1,check:1,pack:2,pacing:1,actions:1,realtime:1,language:1,menu:1,cloud:1}
  const mixed = command==='init' && args.length===4 && args.slice(2).includes('--multi') && args.slice(2).includes('--web')
  if (mixed) args = [...args.slice(0,2),'--multi']
  const web = command==='init' && args.length===3 && args[2]==='--web'
  const multi = command==='init' && args.length===3 && ['--multi','--host','--realtime'].includes(args[2])
  if ((!multi && !web && args.length!==count[command]) || args.some(v=>!v.trim()))
    throw failure('USAGE',help,'核对参数数量，路径有空格请加双引号，--json 放在最后。')
  const [dir,dest,id] = args
  if (['pacing','actions','realtime','language','menu','cloud'].includes(command)) {
    if (!isWebAsset(basename(dir)) || !dir.endsWith('.js') || ['browser.js','__eop.js',solo].includes(basename(dir).toLowerCase()))
      throw Error('请指定新的普通 JS 文件名，例如 snapshots.js。')
    const output = resolve(dir)
    const sources = {language:languageSource,menu:menuSource,cloud:cloudSource,realtime:realtimeSource,actions:actionSource,pacing:()=>pacingSource}
    const source = await sources[command]()
    await writeFile(output,source,{flag:'wx'})
    if (command==='cloud') return {output,notes:['在游戏脚本前加载，按 EOP-2.md 等待单人开始后读档。确认作者同意，再按实际能力填写 webPlay。']}
    if (command==='language') return {output,notes:['在作品副本中用 defer 在游戏脚本前加载。按 EOP-2.md 提供两套界面文案，不会自动翻译。']}
    if (command==='menu') return {output,notes:['按 EOP-2.md 接入 EopMenu.mount，打开时停本地输入，确认回厅后走原退出流程。']}
    if (command==='realtime') return {output,notes:['按 EOP-2.md 接入 createRealtimeInputs，裁决逻辑必须同步执行。固定名单，动作全队可见。']}
    if (command==='actions') return {output,notes:['按 EOP-2.md 接入 createHostActions。所有队友都能收到动作，请勿发送私人信息。']}
    return {output,notes:['在游戏副本中按 EOP-2.md 接入 createSnapshotSender，重跑同一场景对照。']}
  }
  if (multi) {
    validId(dest)
    const host = args[2]==='--host'
    const realtime = args[2]==='--realtime'
    const source = here(realtime ? './starter/realtime/' : host ? './starter/host/' : './starter/garden/')
    const path = await outside(source,dir)
    const files = await readExport(source)
    if (host || realtime) {
      if (host) files.set('actions.js',await actionSource())
      else files.set('realtime.js',await realtimeSource())
      files.set('snapshots.js',Buffer.from(pacingSource))
    }
    const manifest = JSON.parse(host || realtime ? files.get('world.json') : await readFile(here('./v2-example/world.json')))
    if (mixed) manifest.webPlay = {solo:true,touch:true,orientation:'any',cloudSave:false}
    const script = '<script defer src="./eop-language.js"></script><script defer src="./eop-menu.js" data-eop-menu></script>'
    files.set('index.html',Buffer.from(files.get('index.html').toString().replace(head,tag=>tag+script)))
    files.set('eop-language.js',await languageSource())
    files.set('eop-menu.js',await menuSource())
    files.set('world.json',Buffer.from(JSON.stringify({...manifest,id:dest,...bilingual(args[2])},null,2)+'\n'))
    return saveNew(path,files)
  }
  if (command==='init') return adapt(here('./starter/plain/'),dir,dest,true,web)
  if (command==='adapt') return adapt(dir,dest,id,false)
  const files = await readExport(dir)
  if (command==='inspect' && !files.has('world.json')) {
    const {cover,notes} = original(files)
    return {names:[...files.keys()].sort(),cover,notes:[...notes,'单人静态结构可尝试 adapt。需独立核实玩法、存档和多人需求。']}
  }
  let report = await verify(files)
  if (command==='check' || command==='pack') {
    const {json,note}=labelExport(files,report.manifest)
    if(json){
      files.set('world.json',json)
      report=await verify(files)
    }
    report.notes.push(note)
  }
  if (command==='pack') {
    if (!/\.zip$/i.test(dest)) throw failure('OUTPUT_FORMAT','输出必须是新 .zip 文件。','在作品目录外指定一个未使用的 .zip 文件名。')
    const output = await outside(dir,dest)
    const writer = zipWriter()
    // Use the exact bytes that passed review. Fixed local DOS time makes repeated packs identical.
    for (const name of report.names) writer.add(name, files.get(name),new Date(2000,0,1))
    await writeFile(output, Buffer.concat(writer.finish()),{flag:'wx'})
    return {...report,output}
  }
  return report
}

// Never print native error details from a failed check/pack. They may include
// local paths or snippets of the creator's files. Keep run() I/O codes intact.
function diagnostics(error) {
  if (error.issues) return error.issues
  switch (error.code) {
    case 'EEXIST': return [{code:'OUTPUT_EXISTS',message:'输出已存在，请使用新的目录或 ZIP 文件名。',fix:'保留旧版，换一个未使用的文件名后重试。'}]
    case 'ENOENT':
    case 'ENOTDIR': return [{code:'PATH_MISSING',message:'请核对输入路径和输出父目录是否存在。',fix:'核对工作目录和路径拼写，先创建输出父目录。'}]
    case 'EPERM':
    case 'EACCES': return [{code:'ACCESS_DENIED',message:'无法读写指定文件或目录。',fix:'检查文件占用，使用可读的导出目录和可写的输出位置。'}]
    case 'ENOSPC': return [{code:'DISK_FULL',message:'输出位置空间不足。',fix:'选择空间充足的目录并使用新文件名重试。'}]
    default: return [{code:'CHECK_FAILED',message:'检查或打包未能完成。',fix:'确认工具包完整、Node.js 版本兼容、文件可读且未被占用，然后重试。'}]
  }
}

if (import.meta.main) {
  const [command,...args] = process.argv.slice(2)
  const json = args.at(-1)==='--json'
  if (json) args.pop()
  const isStatic = command==='check' || command==='pack'
  if (!command || ['--help','help','-h'].includes(command)) console.log(help)
  else try {
    const result = await run(command,args)
    // Expose only expected display fields in machine diagnostics.
    const {manifest:m,names,cover,notes,output,url,bytes,players,capacity,network} = result
    const label = m ? m.id+' v'+m.version+' · EOP '+m.protocol : 'Web 原作'
    if (command==='nettest') {
      if (json) console.log(JSON.stringify({command,...result}))
      else {
        console.log(result.label+' · 本机网络模拟，未连接公网')
        for (const row of result.runs) {
          console.log(row.network.name+' · 单程 '+row.network.oneWayMs+' ms ±'+row.network.jitterMs+' ms'+
            (row.network.limitHz?' · 假设每席每秒最多 '+row.network.limitHz+' 条':''))
          for (const s of row.seats) {
            console.log(`  席 ${s.seat}  发/收 ${s.sent}/${s.received}  定向峰值 ${s.peakDirectedHz} 条/秒  排队峰值 ${s.maxQueueMs} ms  游戏确认峰值（界面采样） ${s.ack?.maxMs??'未测'}${s.ack?' ms':''}`)
            const a = s.hostActions
            const r = s.realtime
            for (const path of s.incoming || []) {
              if (path.pairs) console.log('    席 '+path.fromSeat+' → '+s.seat+'  最长交付间隔 '+path.maxGapMs+
                ' ms，同一对状态发出间隔 '+path.sentGapMs+' ms，最大额外间隔 '+path.maxExtraMs+' ms')
            }
            if (row.network.dropEvery) console.log('    模拟丢弃 '+s.dropped+' 条状态')
            if (r) {
              const ms = n=>n===null ? '未测' : n+' ms'
              console.log(`    实时动作 ${r.requested}  已执行 ${r.applied}  拒绝 ${r.rejected}  重试 ${r.retries}  未确认 ${r.unconfirmed}  未入队 ${r.missed}`)
              console.log(`    首次尝试 P95 ${ms(r.firstAttemptP95Ms)}  执行确认 P50 ${ms(r.p50Ms)}  P95 ${ms(r.p95Ms)}  发送 ${s.bytesPerSec} B/s`)
            }
            if (r?.slowestApplied) {
              const {elapsedMs,timing:t}=r.slowestApplied
              console.log('    最慢成功动作 '+elapsedMs+' ms'+(t?
                '（首发前 '+t.sendWaitMs+'、房主收到至执行完成 '+t.hostApplyMs+'、回执等待发送 '+t.replyWaitMs+'、其余含转交 '+t.remainingMs+'，单位 ms）':
                '（重试或缺少对应数据，未拆分）'))
            }
            if (a) console.log(`    关键动作 ${a.requested}  房主确认执行 ${a.applied}  拒绝 ${a.rejected}  重试 ${a.retries}  未确认 ${a.unconfirmed}（含结果未知 ${a.unknown}、迟到 ${a.late}）  首发至回执峰值 ${a.maxReplyMs===null?'未收到':a.maxReplyMs+' ms'}`)
          }
          for (const item of row.findings) console.log('  ['+item.code+'] '+item.message)
        }
        for (const note of result.notes) console.log(note)
      }
      if (!result.ok) process.exitCode=1
    } else if (['pacing','actions','realtime','language','menu','cloud'].includes(command)) {
      if (json) console.log(JSON.stringify({ok:true,command,output,notes}))
      else console.log('已生成  '+output+'\n'+notes[0])
    } else if (json) console.log(JSON.stringify({ok:true,command,label,names,bytes,cover,notes,output,url,players,capacity,network,webPlay:m?.webPlay,
      ...isStatic && {scope:'static',issues:[]}}))
    else {
      console.log(label+' · '+names.length+' 个文件 · 结构检查通过')
      console.log(names.join('  '))
      for (const note of notes) console.log('提示  '+note)
      if (output) console.log('已生成  '+output)
      if (url) console.log('模拟大厅  '+url)
      if (isStatic) console.log('静态检查不验证游戏是否可玩或安全，请完成独立运行和大厅回归测试。')
    }
  } catch (error) {
    if (isStatic) {
      const issues = diagnostics(error)
      const message = issues.map(item=>item.message).join('\n')
      if (json) console.log(JSON.stringify({ok:false,command,message,scope:'static',issues}))
      else for (const {code,file,field,message,fix} of issues) {
        console.error(['['+code+']',file,field,message].filter(Boolean).join('  '))
        console.error('  建议  '+fix)
      }
    } else {
      const message = ['EEXIST','ENOENT'].includes(error.code) ? diagnostics(error)[0].message : error.message
      if (json) console.log(JSON.stringify({ok:false,command,message,...command==='nettest' && {scope:'simulation'}}))
      else console.error(message)
    }
    process.exitCode = 1
  }
}
