import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {mkdtempDisposable, mkdir, readFile, writeFile, readdir, link, access} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {crc32,inflateRawSync} from 'node:zlib'
import {run} from '../eop.mjs'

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
    assert.match(await game.text(),/<head><script src="\/__eop.js"><\/script><script src="\.\/eop-solo.js">/)
    assert.equal((await fetch(origin+'/__eop.js')).status,200)
    assert.equal((await fetch(origin+'/unlisted.txt')).status,404)
    assert.equal((await fetch(origin+'/',{method:'POST'})).status,405)
  } finally { await close() }
})
