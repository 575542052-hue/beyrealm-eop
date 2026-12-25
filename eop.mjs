#!/usr/bin/env node
// Node 24. No author code is executed by inspect, check, adapt, init, or pack.
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path'
import {mkdir, readFile, realpath, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {zipWriter} from './pack.mjs'
import {types} from './web-assets.mjs'
import {analyze, readExport, validId, verify, head, hook, solo} from './starter/preflight.mjs'

const here = path => fileURLToPath(new URL(path, import.meta.url))
const help = [
  '彼界 EOP 2.0 · Web 创作者工具包',
  '  node eop.mjs inspect <原作 Web 导出目录>',
  '  node eop.mjs adapt <原作 Web 导出目录> <新目录> <作品id>',
  '  node eop.mjs init <新目录> <作品id> [--multi]',
  '  node eop.mjs check <作品目录>',
  '  node eop.mjs preview <受信任作品目录>',
  '  node eop.mjs pack <作品目录> <新文件.zip>',
  '可选封面与 world.json 同层，优先 cover.png，其次 cover.webp。请在投稿时核对封面预览，旧站可手动上传。',
  '检查与打包可追加 --json。请先阅读 AGENTS.md。'
].join('\n')

async function outside(directory, target) {
  const path = resolve(target)
  // Resolve the actual parent to catch aliases through symlinks and junctions.
  const r = relative(await realpath(directory),join(await realpath(dirname(path)),basename(path)))
  if (!isAbsolute(r) && r !== '..' && !r.startsWith('..'+sep)) throw Error('请将输出放在原作目录外。')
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

async function adapt(source, target, id, template) {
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
  files.set('world.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n'))
  files.set('index.html',Buffer.from(html.replace(head,tag=>tag+hook)))
  files.set(solo,await readFile(here('./starter/solo.js')))
  return saveNew(path,files)
}

export async function run(command,args) {
  const count = {init:2,adapt:3,inspect:1,check:1,preview:1,pack:2}
  const multi = command==='init' && args.length===3 && args[2]==='--multi'
  if ((!multi && args.length!==count[command]) || args.some(v=>!v.trim())) throw Error(help)
  const [dir,dest,id] = args
  if (multi) {
    validId(dest)
    const source = here('./v2-example/')
    const path = await outside(source,dir)
    const files = await readExport(source)
    const manifest = JSON.parse(files.get('world.json'))
    files.set('world.json',Buffer.from(JSON.stringify({...manifest,id:dest},null,2)+'\n'))
    return saveNew(path,files)
  }
  if (command==='init') return adapt(here('./starter/plain/'),dir,dest,true)
  if (command==='adapt') return adapt(dir,dest,id,false)
  const files = await readExport(dir)
  if (command==='inspect' && !files.has('world.json')) {
    const {cover,notes} = original(files)
    return {names:[...files.keys()].sort(),cover,notes:[...notes,'单人静态结构可尝试 adapt。需独立核实玩法、存档和多人需求。']}
  }
  const report = await verify(files)
  if (command==='pack') {
    if (!/\.zip$/i.test(dest)) throw Error('输出必须是新 .zip 文件。')
    const output = await outside(dir,dest)
    const writer = zipWriter()
    // Use the exact bytes that passed review. Fixed local DOS time makes repeated packs identical.
    for (const name of report.names) writer.add(name, files.get(name),new Date(2000,0,1))
    await writeFile(output, Buffer.concat(writer.finish()),{flag:'wx'})
    return {...report,output}
  }
  if (command==='preview') {
    const {startPreview} = await import('./starter/preview.mjs')
    const {url,close} = await startPreview(dir,{...report,bridge:here('./browser.js'),types})
    process.once('SIGINT',close)
    process.once('SIGTERM',close)
    return {...report,url,notes:['仅限可信作品本机单人联调。按 Ctrl+C 关闭。更改作品后请重启预览。']}
  }
  return report
}

if (import.meta.main) {
  const [command,...args] = process.argv.slice(2)
  const json = args.at(-1)==='--json'
  if (json) args.pop()
  if (!command || ['--help','help','-h'].includes(command)) console.log(help)
  else try {
    const result = await run(command,args)
    // Expose only expected display fields in machine diagnostics.
    const {manifest:m,names,cover,notes,output,url,bytes} = result
    const label = m ? m.id+' v'+m.version+' · EOP '+m.protocol : 'Web 原作'
    if (json) console.log(JSON.stringify({ok:true,command,label,names,bytes,cover,notes,output,url}))
    else {
      console.log(label+' · '+names.length+' 个文件 · 结构检查通过')
      console.log(names.join('  '))
      for (const note of notes) console.log('提示  '+note)
      if (output) console.log('已生成  '+output)
      if (url) console.log('模拟大厅  '+url)
      if (command==='check'||command==='pack') console.log('静态检查不验证游戏是否可玩或安全，请完成独立运行和大厅回归测试。')
    }
  } catch (error) {
    const message = error.code==='EEXIST' ? '输出已存在，请使用新的目录或 ZIP 文件名。' :
      error.code==='ENOENT' ? '请核对输入路径和输出父目录是否存在。' :
      error instanceof SyntaxError ? '请检查 world.json 的 UTF-8 编码与 JSON 语法。' : error.message
    if (json) console.log(JSON.stringify({ok:false,command,message}))
    else console.error(message)
    process.exitCode = 1
  }
}
