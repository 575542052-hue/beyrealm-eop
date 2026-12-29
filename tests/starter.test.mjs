import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {mkdtempDisposable, mkdir, readFile, writeFile, readdir, link, access} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync,spawnSync} from 'node:child_process'
import {crc32,inflateRawSync} from 'node:zlib'
import {run} from '../eop.mjs'
import {categoryKeys,suggestCategory} from '../starter/category.mjs'

test('EOP 投稿题材只作提示，打包不改原件，明确选择优先，歧义留给作者',async()=>{
  await using tmp=await mkdtempDisposable(join(tmpdir(),'eop-genre-'))
  const dir=join(tmp.path,'source')
  const {manifest}=await run('init',[dir,'forest-lights'])
  const file=join(dir,'world.json')
  const before=await readFile(file)
  const result=await run('pack',[dir,join(tmp.path,'game.zip')])
  assert.equal(result.manifest.category,'puzzle')
  assert.deepEqual(await readFile(file),before)
  assert.equal(suggestCategory({...manifest,name:'拉力赛'}),'racing')
  assert.equal(suggestCategory({name:'恐怖解谜',description:'horror'}),null)
  assert.equal(suggestCategory({id:'horror',author:'赛车'}),null)
  assert.equal(suggestCategory({category:'__proto__'}),null)
  for(const category of categoryKeys)assert.equal(suggestCategory({...manifest,category}),category)
  await writeFile(file,JSON.stringify({...manifest,category:'art'}))
  assert.equal((await run('check',[dir])).manifest.category,'art')
})
import {runInNewContext} from 'node:vm'

const temp = () => mkdtempDisposable(join(tmpdir(),'eop-test-'))
const fixture = fileURLToPath(new URL('../starter/plain/',import.meta.url))
const cli = fileURLToPath(new URL('../eop.mjs',import.meta.url))
const call = (...args) => execFileSync(process.execPath,[cli,...args],{encoding:'utf8',windowsHide:true})
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
const webp = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==','base64')
async function snapshot(dir) {
  const names = (await readdir(dir)).sort()
  return Object.fromEntries(await Promise.all(names.map(async n => [n,await readFile(join(dir,n))])))
}
const make = async (dir,html='<head></head><button>go</button>') => {
  const source = join(dir,'原版 web')
  await mkdir(source)
  await writeFile(join(source,'index.html'),html)
  return source
}

test('adapt 保留原版和玩法脚本，只在副本增添入口、桥接和清单',async()=>{
  await using tmp = await temp()
  const source = await snapshot(fixture)
  const output = join(tmp.path,'新副本')
  const before = await run('inspect',[fixture])
  assert.equal(before.manifest,undefined)
  const {manifest} = await run('adapt',[fixture,output,'tiny-switch'])
  assert.deepEqual(await snapshot(fixture),source)
  const result = await snapshot(output)
  assert.deepEqual(result['play.js'],source['play.js'])
  assert.deepEqual(result['play.css'],source['play.css'])
  assert.match(result['index.html'].toString(),/<head><script src="\.\/eop-solo\.js">/)
  assert.equal(manifest.name,'九盏灯')
  assert.equal(manifest.maxPlayers,1)
  await assert.rejects(run('adapt',[output,join(tmp.path,'again'),'copy']),/重复/)
  await assert.rejects(run('adapt',[fixture,output,'copy']),{code:'EEXIST'})
  assert.deepEqual(await snapshot(output),result)
})

test('副本不得写到原作内部，不执行原作脚本，不覆盖已有作品或压缩包',async()=>{
  await using tmp = await temp()
  const source = await make(tmp.path,'<head><script>throw Error("never run")</script></head>')
  const output = join(tmp.path,'game'), zip = join(tmp.path,'one.zip')
  await assert.rejects(run('adapt',[source,join(source,'a'),'new-game']),/目录外/)
  await run('adapt',[source,output,'demo-game'])
  await assert.rejects(run('pack',[output,join(output,'x.zip')]),/目录外/)
  await run('pack',[output,zip])
  const bytes = await readFile(zip)
  assert.equal(bytes.readUInt32LE(),0x04034b50)
  await assert.rejects(run('pack',[output,zip]),{code:'EEXIST'})
  await run('pack',[output,join(tmp.path,'two.zip')])
  assert.deepEqual(await readFile(join(tmp.path,'two.zip')),bytes)
})

test('缺失相对资源、外链、无效入口、二次注入在写盘前失败',async()=>{
  for (const html of ['<head></head><script src="missing.js"></script>',
    '<head><style>body{background:url(missing.png)}</style></head>',
    '<head><script type="module">import "./missing.js"</script></head>',
    '<head></head><link href="https://example.invalid/font.css">',
    '<!-- <head> --><head></head>', '<div>hi</div>', '<head><base href="/"></head>',
    '<head></head><script>window.Elsewhere.handshake()</script>']) {
    await using tmp = await temp()
    const source = await make(tmp.path,html)
    const output = join(tmp.path,'draft')
    await assert.rejects(run('adapt',[source,output,'new-work']),/资源|head|base|已有/)
    await assert.rejects(access(output),{code:'ENOENT'})
  }
})

test('不接受工程目录、密钥配置、链接、额外 HTML 和空资源',async()=>{
  for(const name of ['folder','link.js','secret.json','.env','package.json','World.json','sub.html','empty.png']){
    await using tmp = await temp()
    const source = await make(tmp.path)
    const path = join(source,name)
    if(name==='folder') await mkdir(path)
    else if(name==='link.js') await link(join(source,'index.html'),path)
    else await writeFile(path,name==='empty.png'?'':'do not pack')
    await assert.rejects(run('inspect',[source]))
  }
})

test('标题出现品牌名称不表示已接入，已接入的作品必须包含桥代码',async()=>{
  await using tmp = await temp()
  const source = await make(tmp.path,'<head><title>Beyrealm festival</title></head>')
  const output = join(tmp.path,'copy')
  await run('adapt',[source,output,'old-title'])
  await writeFile(join(output,'eop-solo.js'),'// no bridge')
  await assert.rejects(run('check',[output]),/桥接/)
})

test('模板分别提供单人和多人，单人桥不得虚报人数',async()=>{
  await using tmp = await temp()
  const one = join(tmp.path,'one'), team = join(tmp.path,'team')
  const a = await run('init',[one,'mini'])
  const b = await run('init',[team,'team','--multi'])
  assert.deepEqual([a.manifest.minPlayers,a.manifest.maxPlayers],[1,1])
  assert.deepEqual([b.manifest.minPlayers,b.manifest.maxPlayers],[1,3])
  assert.equal(b.manifest.capabilities.lateJoin,true)
  await writeFile(join(one,'world.json'),JSON.stringify({...a.manifest,maxPlayers:2}))
  await assert.rejects(run('check',[one]),/单人/)
  await assert.rejects(run('init',[join(tmp.path,'x'),'signal-garden']),/保留/)
})

test('机器可读输出和失败退出码能交给 AI 使用',async()=>{
  const report = JSON.parse(call('inspect',fixture,'--json'))
  assert.equal(report.ok,true)
  assert.deepEqual(report.cover,{status:'missing',file:null,candidates:[]})
  assert.match(report.notes.join(' '),/自动生成标题图.*world\.json.*cover\.png.*cover\.webp/)
  assert.throws(()=>call('check',fixture,'--json'),e=>e.status===1 && !JSON.parse(e.stdout).ok)
})

function failed(command,...args) {
  const {status,stdout,stderr} = spawnSync(process.execPath,[cli,command,...args,'--json'],{encoding:'utf8',windowsHide:true})
  assert.equal(status,1)
  assert.equal(stderr,'')
  const result = JSON.parse(stdout)
  assert.equal(result.ok,false)
  assert.equal(result.command,command)
  assert.equal(result.scope,'static')
  assert.ok(result.issues.length>0)
  assert.equal(result.message,result.issues.map(d=>d.message).join('\n'))
  for (const d of result.issues) {
    assert.match(d.code,/^[A-Z][A-Z0-9_]+$/)
    assert.ok(d.message && d.fix)
  }
  return result
}

test('check 和 pack 在同一清单上报告相同的字段及修复建议，修复后仍标明静态检查',async()=>{
  await using tmp = await temp()
  const dir = join(tmp.path,'game'), zip = join(tmp.path,'game.zip')
  const {manifest} = await run('init',[dir,'field-errors'])
  const path = join(dir,'world.json')
  await writeFile(path,JSON.stringify({...manifest,version:'01.0.0',maxPlayers:0}))
  const {issues} = failed('check',dir)
  assert.deepEqual(issues.map(d=>[d.code,d.file,d.field]),[
    ['MANIFEST_FIELD','world.json','version'],['MANIFEST_FIELD','world.json','maxPlayers']
  ])
  assert.deepEqual(failed('pack',dir,zip).issues,issues)
  await assert.rejects(access(zip),{code:'ENOENT'})
  const text = spawnSync(process.execPath,[cli,'check',dir],{encoding:'utf8',windowsHide:true})
  assert.equal(text.status,1)
  assert.equal(text.stdout,'')
  assert.match(text.stderr,/\[MANIFEST_FIELD\].*world\.json.*version/)
  assert.match(text.stderr,/建议.*1\.0\.0/)
  await writeFile(path,JSON.stringify(manifest))
  for (const result of [call('check',dir,'--json'),call('pack',dir,zip,'--json')].map(s=>JSON.parse(s))) {
    assert.equal(result.ok,true)
    assert.equal(result.scope,'static')
    assert.deepEqual(result.issues,[])
    assert.ok(result.names.includes('world.json') && result.label.includes(manifest.id))
    assert.ok(result.bytes>0 && result.notes.length>0)
  }
  const before = await readFile(zip)
  assert.equal(failed('pack',dir,zip).issues[0].code,'OUTPUT_EXISTS')
  assert.equal(failed('pack',dir,join(dir,'inside.zip')).issues[0].code,'OUTPUT_INSIDE')
  assert.equal(failed('pack',dir,join(tmp.path,'bad.txt')).issues[0].code,'OUTPUT_FORMAT')
  assert.deepEqual(await readFile(zip),before)
})

test('错误输出定位相对文件，隐藏本机路径、外链参数、无效 JSON 原文和伪造字段',async()=>{
  await using tmp = await temp()
  const dir = join(tmp.path,'private-folder')
  assert.equal(failed('check',fixture).issues[0].code,'MANIFEST_MISSING')
  const missing = failed('check',dir)
  assert.equal(missing.issues[0].code,'PATH_MISSING')
  assert.doesNotMatch(JSON.stringify(missing),/private-folder/)
  const {manifest} = await run('init',[dir,'private-test'])
  const path = join(dir,'world.json')
  for (const [raw,code] of [
    [Buffer.from([0xff]),'INVALID_UTF8'],['{"bad":"private-text"','MANIFEST_JSON'],['null','MANIFEST_INVALID'],
    [JSON.stringify({...manifest,hints:{'bad\nprivate-text':' '}}),'MANIFEST_FIELD']
  ]) {
    await writeFile(path,raw)
    const result = failed('check',dir)
    assert.equal(result.issues[0].code,code)
    assert.equal(result.issues[0].file,'world.json')
    assert.doesNotMatch(JSON.stringify(result),/private-/)
  }
  await writeFile(path,JSON.stringify({...manifest,hints:{'bad\nprivate-text':' '},version:'01.0.0',maxPlayers:0}))
  const combined = failed('check',dir)
  assert.deepEqual(combined.issues.map(item=>item.field),['hints','version','maxPlayers'])
  assert.doesNotMatch(JSON.stringify(combined),/private-/)
  await writeFile(path,JSON.stringify(manifest))
  await writeFile(join(dir,'play.css'),'@import "missing.css?private-text"; body{background:url(https://private-host.invalid/a.png?private-text)}')
  const result = failed('check',dir)
  assert.deepEqual(result.issues.map(d=>[d.code,d.file]),[['RESOURCE_MISSING','play.css'],['RESOURCE_EXTERNAL','play.css']])
  assert.match(result.message,/missing\.css/)
  assert.doesNotMatch(JSON.stringify(result),/private-/)
})

test('封面可选，check 和 pack 按小写文件名优先选 PNG，ZIP 原样保留两张图',async()=>{
  await using tmp = await temp()
  const dir = join(tmp.path,'game'), zip = join(tmp.path,'game.zip')
  await run('init',[dir,'cover-test'])
  assert.equal((await run('pack',[dir,join(tmp.path,'old.zip')])).cover.status,'missing')
  await writeFile(join(dir,'cover.webp'),webp)
  assert.deepEqual((await run('check',[dir])).cover,{
    status:'ready',file:'cover.webp',candidates:['cover.webp'],width:1,height:1,bytes:webp.length
  })
  await writeFile(join(dir,'cover.png'),png)
  const checked = JSON.parse(call('check',dir,'--json'))
  assert.deepEqual(checked.cover,{
    status:'ready',file:'cover.png',candidates:['cover.png','cover.webp'],width:1,height:1,bytes:png.length
  })
  assert.match(call('check',dir),/优先使用 cover\.png.*不会改用 cover\.webp/)
  assert.deepEqual(JSON.parse(call('pack',dir,zip,'--json')).cover,checked.cover)
  const bytes = await readFile(zip)
  let offset = 0
  for (const [name,data] of [['cover.png',png],['cover.webp',webp]]) {
    const start = offset+30+bytes.readUInt16LE(offset+26)
    assert.equal(bytes.toString('utf8',offset+30,start),name)
    offset = start+bytes.readUInt32LE(offset+18)
    assert.deepEqual(inflateRawSync(bytes.subarray(start,offset)),data)
  }
})

test('首张封面损坏、类型不符、超限均回退标题图，不偷换第二张或阻止原包',async()=>{
  await using tmp = await temp()
  const dir = join(tmp.path,'game')
  await run('init',[dir,'fallback'])
  await writeFile(join(dir,'cover.webp'),webp)
  const wide = Buffer.from(png)
  wide.writeUInt32BE(4097,16)
  wide.writeUInt32BE(crc32(wide.subarray(12,29)),29)
  const corrupt = Buffer.from(png)
  corrupt[42] ^= 1
  for (const [data,reason] of [[corrupt,'format'],[webp,'format'],[wide,'dimensions'],[Buffer.alloc(2*1024**2+1),'size']]) {
    await writeFile(join(dir,'cover.png'),data)
    const {cover,notes} = await run('check',[dir])
    assert.equal(cover.file,'cover.png')
    assert.equal(cover.status,'fallback')
    assert.equal(cover.reason,reason)
    assert.match(notes.join(' '),/自动生成标题图.*手动更换/)
  }
  assert.equal((await run('pack',[dir,join(tmp.path,'game.zip')])).cover.status,'fallback')
})

test('仅识别全小写封面，动画和截断 WebP 不能作为封面，JPG 仍不能打包',async()=>{
  await using tmp = await temp()
  const dir = join(tmp.path,'game')
  await run('init',[dir,'static-cover'])
  await writeFile(join(dir,'Cover.png'),png)
  assert.equal((await run('check',[dir])).cover.status,'missing')
  const animated = Buffer.from(webp)
  animated.write('ANMF',12)
  for (const data of [animated,webp.subarray(0,18)]) {
    await writeFile(join(dir,'cover.webp'),data)
    assert.equal((await run('check',[dir])).cover.reason,'format')
  }
  await writeFile(join(dir,'cover.jpg'),png)
  await assert.rejects(run('pack',[dir,join(tmp.path,'bad.zip')]),/cover\.jpg.*cover\.png.*cover\.webp/)
})

test('本机模拟页和游戏采用独立来源，受限文件清单、消息桥、关闭',async()=>{
  await using tmp = await temp()
  const dir = join(tmp.path,'preview')
  await run('init',[dir,'play-fixture'])
  const {startPreview} = await import('../starter/preview.mjs')
  const {types} = await import('../web-assets.mjs')
  const report = await run('check',[dir])
  const {url,close} = await startPreview(dir,{...report,bridge:fileURLToPath(new URL('../browser.js',import.meta.url)),types})
  try {
    const {origin} = await (await fetch(url+'session.json')).json()
    assert.notEqual(new URL(url).origin,origin)
    assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/)
    const game = await fetch(origin+'/index.html')
    assert.match(await game.text(),/<head><script src="\/_preview\/keys.js"><\/script><script src="\/__eop.js"><\/script><script src="\.\/eop-solo.js">/)
    assert.equal((await fetch(origin+'/__eop.js')).status,200)
    assert.equal((await fetch(origin+'/unlisted.txt')).status,404)
    assert.equal((await fetch(origin+'/',{method:'POST'})).status,405)
  } finally { await close() }
})

async function teamPreview(root) {
  const {startPreview} = await import('../starter/preview.mjs')
  const {types} = await import('../web-assets.mjs')
  const bridge = fileURLToPath(new URL('../browser.js',import.meta.url))
  const dir = join(root,'preview team')
  const report = await run('init',[dir,'preview-team','--multi'])
  return {
    dir,
    change: fields => writeFile(join(dir,'world.json'),JSON.stringify({...report.manifest,...fields})),
    // Existing callers pass a report. Re-read the export even if that report has gone stale.
    open: players => startPreview(dir,{...report,bridge,types,players})
  }
}

test('多人预览按最新清单的最低人数起步，保留单席，不支持补位时只开所选席位',async()=>{
  await using tmp = await temp()
  const {open,change} = await teamPreview(tmp.path)
  async function check(players,expected,capacity) {
    const preview = await open(players)
    try {
      const session = await (await fetch(preview.url+'session.json')).json()
      assert.deepEqual([preview.players,session.players],[expected,expected])
      assert.deepEqual([preview.capacity,session.origins.length],[capacity,capacity])
      assert.equal(session.origin,session.origins[0])
    } finally { await preview.close() }
  }
  await check(undefined,1,1)
  await check(2,2,3)
  await change({minPlayers:2,maxPlayers:5,capabilities:undefined})
  await check(undefined,2,2)
  await check(5,5,5)
  await change({minPlayers:2,maxPlayers:4,capabilities:{lateJoin:false}})
  await check(3,3,3)
  for (const value of [-1,0,1,2.5,5,'2',null,NaN]) {
    await assert.rejects(open(value).then(preview=>preview.close()),/--players/)
  }
})

test('多人预览至多五席，隔离来源与嵌入权限，补位沿用开局快照，关闭释放全部端口',async()=>{
  await using tmp = await temp()
  const {dir,open,change} = await teamPreview(tmp.path)
  await change({minPlayers:2,maxPlayers:8})
  await assert.rejects(open(6).then(preview=>preview.close()),/--players/)
  const original = await readFile(join(dir,'game.js'))
  const {url,players,capacity,close} = await open()
  const lobby = new URL(url).origin
  const policy = response => response.headers.get('content-security-policy').split(/;\s*/)
  let origins
  try {
    assert.deepEqual([players,capacity],[2,5])
    const session = await (await fetch(url+'session.json')).json()
    assert.equal(session.lateJoin,true)
    origins = session.origins
    assert.equal(origins.length,capacity)
    assert.equal(new Set([lobby,...origins]).size,capacity+1)
    const page = await fetch(url,{method:'HEAD'})
    assert.ok(policy(page).includes('frame-src '+origins.join(' ')))
    assert.ok(policy(page).includes("frame-ancestors 'none'"))
    await writeFile(join(dir,'game.js'),'// modified after launch')
    for (const origin of origins) {
      assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/)
      const game = await fetch(origin+'/index.html',{method:'HEAD'})
      assert.ok(policy(game).includes('frame-ancestors '+lobby))
      assert.ok(policy(game).includes("frame-src 'none'"))
      assert.ok(policy(game).includes("connect-src 'self'"))
      assert.equal((await fetch(origin+'/session.json')).status,404)
      const script = await fetch(origin+'/game.js')
      assert.deepEqual(Buffer.from(await script.arrayBuffer()),original)
    }
  } finally { await close() }
  await close()
  const {createConnection} = await import('node:net')
  const {once} = await import('node:events')
  await Promise.all([lobby,...origins].map(async origin=>{
    const socket = createConnection({host:'127.0.0.1',port:new URL(origin).port})
    try { await assert.rejects(once(socket,'connect'),{code:'ECONNREFUSED'}) }
    finally { socket.destroy() }
  }))
})

test('多人预览 CLI 报告实际人数、容量和地址，错误人数以 JSON 退出',async()=>{
  await using tmp = await temp()
  const {dir} = await teamPreview(tmp.path)
  const args = value => [cli,'preview',dir,'--players',value,'--json']
  for (const value of ['2.5','4','6']) {
    assert.throws(()=>execFileSync(process.execPath,args(value),{windowsHide:true,timeout:5000}),error=>{
      const result = JSON.parse(error.stdout)
      return error.status===1 && result.ok===false && result.command==='preview' && /--players/.test(result.message)
    })
  }
  const {spawn} = await import('node:child_process')
  const {createInterface} = await import('node:readline')
  const {once} = await import('node:events')
  const child = spawn(process.execPath,args('2'),{windowsHide:true,timeout:10000})
  const closed = once(child,'close')
  const lines = createInterface({input:child.stdout})
  try {
    const {value} = await lines[Symbol.asyncIterator]().next()
    const result = JSON.parse(value)
    assert.deepEqual([result.ok,result.command,result.players,result.capacity],[true,'preview',2,3])
    assert.match(result.url,/^http:\/\/127\.0\.0\.1:\d+\/$/)
    const session = await (await fetch(result.url+'session.json')).json()
    assert.equal(session.origins.length,result.capacity)
    assert.equal(session.players,result.players)
  } finally {
    lines.close()
    child.kill()
    await closed
  }
})

test('网络预览默认不改会话，双席按指定档位返回模拟参数',async()=>{
  await using tmp = await temp()
  const {dir} = await teamPreview(tmp.path)
  const {startPreview} = await import('../starter/preview.mjs')
  const {types} = await import('../web-assets.mjs')
  const bridge = fileURLToPath(new URL('../browser.js',import.meta.url))
  async function session(options) {
    const preview = await startPreview(dir,{bridge,types,...options})
    try { return await (await fetch(preview.url+'session.json')).json() }
    finally { await preview.close() }
  }
  for (const players of [1,2]) assert.equal(Object.hasOwn(await session({players}),'network'),false)
  for (const [name,oneWayMs,jitterMs,limitHz] of [
    ['local',0,0,0],['wan',90,12,0],['queue',90,12,5],['long',2000,12,0]
  ]) {
    const result = await session({players:2,profile:name})
    assert.equal(result.players,2)
    assert.deepEqual(result.network,{name,oneWayMs,jitterMs,limitHz})
  }
  assert.deepEqual((await session({players:2,profile:'loss'})).network,
    {name:'loss',oneWayMs:90,jitterMs:12,limitHz:0,dropEvery:11})
  assert.deepEqual((await session({players:3,profile:'hiccup'})).network,
    {name:'hiccup',oneWayMs:3,jitterMs:0,limitHz:0,holdAfterMs:1000,holdMs:315})
  await assert.rejects(session({players:2,profile:'unknown'}),/--profile/)
  await assert.rejects(session({players:1,profile:'local'}),/--players/)
  await assert.rejects(session({profile:'wan'}),/--players/)
})

// Deny subprocesses so even a regression in argument validation cannot launch a browser.
function invalidSimulationArgs(command,dir,args,expected) {
  const result = spawnSync(process.execPath,[
    '--permission','--allow-fs-read=*',cli,command,dir,...args,'--json'
  ],{encoding:'utf8',windowsHide:true,timeout:5000,env:{...process.env,PLAYWRIGHT_PATH:join(dir,'missing-playwright')}})
  assert.ifError(result.error)
  assert.equal(result.status,1)
  assert.equal(result.stderr,'')
  const report = JSON.parse(result.stdout)
  assert.equal(report.ok,false)
  assert.equal(report.command,command)
  if (command==='nettest') assert.equal(report.scope,'simulation')
  assert.doesNotMatch(report.message,/Playwright|Chrome|node eop\.mjs/i)
  assert.match(report.message,expected)
}

test('网络预览 CLI 拒绝未知档位和不足两席的模拟',async()=>{
  await using tmp = await temp()
  const {dir} = await teamPreview(tmp.path)
  invalidSimulationArgs('preview',dir,['--players','2','--profile','unknown'],/--profile/)
  invalidSimulationArgs('preview',dir,['--players','1','--profile','wan'],/--players/)
})

test('nettest CLI 在启动浏览器前校验授权、时长、人数、档位和场景 JSON',async()=>{
  await using tmp = await temp()
  const {dir} = await teamPreview(tmp.path)
  const scenario = join(tmp.path,'无效计划.json')
  const reject = (args,expected) => invalidSimulationArgs('nettest',dir,args,expected)
  reject([],/--auto/)
  for (const value of ['2','61','3.5']) reject(['--auto','--seconds',value],/--seconds/)
  for (const value of ['1','2.5','4','6']) reject(['--auto','--players',value],/--players/)
  reject(['--auto','--profile','unknown'],/--profile/)
  for (const [seconds,plan] of [['3','{"actions":['],['60','{"actions":[{"key":"a","seat":3}]}'],['4','{"expectRealtime":"true"}']]) {
    await writeFile(scenario,plan)
    reject(['--auto','--players','2','--profile','wan','--seconds',seconds,'--scenario',scenario],/--scenario/)
  }
})

test('实时模板生成固定名单副本，脚本可单独生成且不覆盖旧文件',async()=>{
  await using tmp = await temp()
  const dir = join(tmp.path,'tide')
  const manifest = (await run('init',[dir,'test-tide','--realtime'])).manifest
  assert.equal(manifest.protocol,'2.0')
  assert.equal(manifest.id,'test-tide')
  assert.ok(!manifest.capabilities?.lateJoin)
  const helper = join(tmp.path,'separate.js')
  assert.equal(JSON.parse(call('realtime',helper,'--json')).ok,true)
  await assert.rejects(run('realtime',[helper]),{code:'EEXIST'})
  await assert.rejects(run('realtime',[join(tmp.path,'__eop.js')]),/文件名/)
  await assert.rejects(run('init',[dir,'test-tide','--host','--realtime']))
  assert.deepEqual(await readFile(helper),await readFile(join(dir,'realtime.js')))
  const pack = await run('pack',[dir,join(tmp.path,'tide.zip')])
  assert.deepEqual(pack.names,['eop-language.js','eop-menu.js','game.js','index.html','realtime.js','snapshots.js','world.json'])
})

test('pacing 只创建新脚本，每个时间窗口发送最新状态，长帧不追发',async()=>{
  await using tmp = await temp()
  const path = join(tmp.path,'snapshots.js')
  assert.equal(JSON.parse(call('pacing',path,'--json')).ok,true)
  const script = await readFile(path,'utf8')
  await assert.rejects(run('pacing',[path]),{code:'EEXIST'})
  await assert.rejects(run('pacing',[join(tmp.path,'browser.js')]),/文件名/)
  assert.equal(await readFile(path,'utf8'),script)
  const create = runInNewContext(script+'\ncreateSnapshotSender')
  let now, reads = 0
  const sent = []
  const read = ()=>{reads++;return {pos:now}}
  const send = state=>{sent.push(state.pos);return false}
  for (const delay of [0,NaN,Infinity,-1]) assert.throws(()=>create(read,send,delay))
  const tick = create(read,send,200)
  for (now of [0,50,150,200,1259,1260,1290,1459]) tick(now)
  assert.deepEqual(sent,[0,200,1259,1459])
  assert.equal(reads,4)
  assert.equal(tick(1460),undefined)
  assert.equal(tick(1659),false)
})

test('房主模板在副本中生成 EOP 2.0 助手和完整快照限频示例，检查、打包和直接生成相同',async()=>{
  await using tmp = await temp()
  const dir = join(tmp.path,'host')
  const {manifest} = await run('init',[dir,'new-bells','--host'])
  assert.equal(manifest.protocol,'2.0')
  assert.equal(manifest.id,'new-bells')
  assert.equal(manifest.capabilities.lateJoin,true)
  assert.deepEqual((await run('check',[dir])).names,['actions.js','eop-language.js','eop-menu.js','game.js','index.html','snapshots.js','world.json'])
  await run('pack',[dir,join(tmp.path,'bells.zip')])
  for (const [command,name] of [['actions','actions.js'],['pacing','snapshots.js']]) {
    const script = join(tmp.path,name)
    assert.equal(JSON.parse(call(command,script,'--json')).ok,true)
    await assert.rejects(run(command,[script]),{code:'EEXIST'})
    for (const base of ['browser.js','COM1.js','eop-solo.js']) {
      await assert.rejects(run(command,[join(tmp.path,base)]),/文件名/)
    }
    assert.deepEqual(await readFile(script),await readFile(join(dir,name)))
  }
  await assert.rejects(run('init',[dir,'new-bells','--host']),{code:'EEXIST'})
  await assert.rejects(run('init',[dir,'new-bells','--multi','--host']))
})

// A virtual monotonic clock, no browser or real network. Tests explicitly move
// messages between seats and can drop, duplicate or delay either direction.
async function actionTable() {
  const source = await readFile(new URL('../starter/host-actions.js', import.meta.url),'utf8')
  let time = 0
  const timers = new Map(), inbox = [], decisions = []
  const create = runInNewContext(source+'\ncreateHostActions',{
    TextEncoder, performance:{now:()=>time},
    setTimeout(fn,ms) { timers.set(fn, time+ms); return fn },
    clearTimeout(fn) { timers.delete(fn) }
  })
  const session = (selfId,n=2) => ({id:'run',selfId,players:['a','b','c'].slice(0,n).map(id=>({id}))})
  const make = (self,n,send=data=>{inbox.push({type:'state',sender:self,data:structuredClone(data)});return true}) =>
    create(session(self,n),send,(sender,body,seq)=>{
      decisions.push([sender,body.action,seq])
      if (body.action==='throw') throw Error('after side effect')
      return body.action==='ring'
    })
  function advance(ms) {
    const end = time + ms
    while (timers.size) {
      const [fn,at] = [...timers].sort((a,b)=>a[1]-b[1])[0]
      if (at>end) break
      time = at
      timers.delete(fn)
      fn()
    }
    time=end
  }
  return {host:make('a'),member:make('b'),make,session,inbox,decisions,timers,advance}
}

test('动作助手以桥提供的身份和本局名单为准，丢回执时用原序号重试，只执行一次',async()=>{
  const {host,member,make,session,inbox,decisions,advance,timers} = await actionTable()
  assert.equal(host.isHost,true)
  assert.equal(member.isHost,false)
  assert.equal(member.hostId,'a')
  assert.equal((await host.submit({action:'ring'})).attempts,0)
  const body = {action:'ring',sender:'a'}
  const response = member.submit(body)
  body.action = 'mutated'
  assert.equal((await member.submit(body)).status,'busy')
  const request = inbox.shift()
  assert.equal(host.receive({...request,sender:'c'}),true)
  host.receive({...request,data:{...request.data,run:'other-run'}})
  host.receive({...request,data:{...request.data,seq:1.5}})
  assert.equal(inbox.length,0)
  host.receive(request)
  const first = inbox.shift()
  assert.equal(first.data.to,'b')
  host.receive({type:'roster',session:session('a',3)})
  member.receive({type:'roster',session:session('b',3)})
  member.receive({...first,sender:'c'})
  for (const change of [{to:'c'},{run:'prev'},{seq:2},{status:'untrusted'}])
    member.receive({...first,data:{...first.data,...change}})
  advance(800)
  assert.deepEqual(inbox.shift(),request)
  host.receive(request)
  advance(20)
  member.receive(inbox.shift())
  const result = await response
  assert.deepEqual({...result},{status:'applied',seq:1,attempts:2,elapsedMs:820})
  assert.equal(timers.size,0)
  const newcomer = make('c',3)
  const rejected = newcomer.submit({action:'invalid'})
  host.receive(inbox.shift())
  newcomer.receive(inbox.shift())
  assert.equal((await rejected).status,'rejected')
  assert.deepEqual(decisions,[['a','ring',1],['b','ring',1],['c','invalid',1]])
})

test('动作助手限制重试、超时后不补发，拒绝无效输入和过期序号，退出清理计时',async()=>{
  const {host,member,make,inbox,decisions,advance,timers} = await actionTable()
  for (const body of [undefined,null,[],{x:Infinity},{value:'界'.repeat(340)}])
    assert.equal((await member.submit(body)).status,'invalid')
  assert.equal((await make('b',2,()=>false).submit({action:'ring'})).status,'unsent')
  const response = member.submit({action:'ring'})
  advance(5600)
  assert.equal((await response).status,'timeout')
  assert.equal(inbox.length,3)
  const request = inbox[0]
  inbox.length = 0
  const uncertain = member.submit({action:'throw'})
  const next = inbox.shift()
  host.receive(next)
  host.receive(next)
  host.receive(request)
  assert.equal(inbox.length,2)
  member.receive(inbox.shift())
  assert.equal((await uncertain).status,'unknown')
  assert.equal(decisions.length,1)
  inbox.length = 0
  const interrupted = member.submit({action:'ring'})
  member.close()
  advance(60000)
  assert.equal((await interrupted).status,'closed')
  assert.equal((await member.submit({action:'ring'})).status,'closed')
  assert.equal(inbox.length,1)
  assert.equal(timers.size,0)
})

test('接入指南中的双席脉冲技能按房主进度结算，超时后用快照核对',async()=>{
  await using tmp = await temp()
  const dir = join(tmp.path,'sample')
  await run('init',[dir,'example-pulse','--host'])
  const guide = await readFile(new URL('../starter/kit/EOP-2.md',import.meta.url),'utf8')
    .catch(error=>{
      if (error.code!=='ENOENT') throw error
      return readFile(new URL('../EOP-2.md',import.meta.url),'utf8')
    })
  const example = guide.replaceAll('\r','').split('```js\n').find(block=>block.startsWith('function joinBattle('))
  assert.ok(example)
  const source = name=>readFile(join(dir,name),'utf8')
  const script = [await source('actions.js'),await source('snapshots.js'),example.split('```')[0],'joinBattle'].join('\n')
  const players = [{id:'a'},{id:'b'}], packets = [], poses = []
  let now = 0, retry
  const seat = selfId => runInNewContext(script,{
    TextEncoder,performance:{now:()=>now},
    setTimeout(fn){retry=fn;return fn},clearTimeout(){retry=null},
    Beyrealm:{send(data){packets.push({type:'state',sender:selfId,data:structuredClone(data)});return true}}
  })({id:'run',players,selfId},{
    position:()=>({x:0.5,y:0.7}),showPeer:id=>poses.push(id),clearInput(){},setHostPaused(){}
  })
  const host = seat('a'), member = seat('b')
  member.tick()
  assert.equal(member.tick(),undefined)
  host.receive({...packets.shift(),data:{kind:'pose',frame:1,x:0,y:1,used:[1,1]}})
  assert.deepEqual(poses,['b'])
  assert.equal(host.won,false)
  host.tick()
  const old = packets.shift()
  const cast = member.cast()
  const request = packets.shift()
  host.receive({type:'suspend',value:true})
  assert.equal(await host.cast(),undefined)
  host.receive(request)
  host.receive(request)
  assert.deepEqual(packets.splice(0).map(p=>p.data.status),['applied','applied'])
  assert.equal(host.won,false)
  now=5600
  retry()
  assert.equal((await cast).status,'timeout')
  assert.equal(await member.cast(),undefined)
  host.tick()
  member.receive(packets.shift())
  member.receive(old)
  assert.equal(member.status,'applied')
  assert.equal(member.won,false)
  host.receive({type:'suspend',value:false})
  assert.equal((await host.cast()).status,'applied')
  now+=250
  host.tick()
  member.receive(packets.shift())
  assert.ok(host.won && member.won)
  for (const s of [host,member]) s.close()
})

test('模拟器按队员与序号统计关键动作，跨样本、旁观席及重复回执不算新结果',async()=>{
  const text = await readFile(new URL('../starter/simulator/lobby.js',import.meta.url),'utf8')
  const host = {player:{id:'a'}}, member = {player:{id:'b'},stats:{},link:{}}, third = {player:{id:'c'}}
  const run = {id:'sample',seats:[host,member,third]}
  const source = text.slice(text.indexOf('function trackRequest('),text.indexOf('function deliver('))
  const {trackRequest,trackReply} = runInNewContext(source+'\n;({trackRequest,trackReply})',{run})
  const send = (seq,at)=>trackRequest(member,{run:run.id,hostAction:'request',seq,body:{action:'private-marker'}},at)
  const reply = (seq,status,at,from=host,other={})=>trackReply(from,member,{
    run:run.id,hostAction:'ack',seq,to:member.player.id,status,...other
  },at)
  send(1,0)
  member.stats = {}
  send(1,800)
  reply(1,'applied',900)
  assert.equal(member.stats.actions,undefined)
  send(2,1000)
  send(2,1800)
  reply(2,'applied',1900,third)
  reply(2,'applied',1900,host,{to:'c'})
  reply(2,'applied',1900,host,{run:'old'})
  reply(2,'rejected',2000)
  reply(2,'applied',2010)
  send(3,2100)
  reply(3,'unknown',2200)
  send(4,2300)
  reply(4,'applied',7900)
  send(5,8000)
  reply(5,'applied',8100)
  send(6,8200)
  assert.deepEqual({...member.stats.actions},{
    requested:5,retries:1,applied:1,rejected:1,unknown:1,late:1,unconfirmed:3,maxReplyMs:5600
  })
})
