import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempDisposable,mkdir,writeFile,readFile} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {run} from '../eop.mjs'
import {types} from '../web-assets.mjs'
import {startPreview} from '../starter/preview.mjs'

const temp = () => mkdtempDisposable(join(tmpdir(),'eop-menu-'))
const bridge = fileURLToPath(new URL('../browser.js',import.meta.url))
const cli = fileURLToPath(new URL('../eop.mjs',import.meta.url))

test('可单独生成菜单，拒绝覆盖或使用桥的保留名称，四模板均可离线打包',async()=>{
  await using tmp = await temp()
  const helper = join(tmp.path,'settings.js')
  const result = JSON.parse(execFileSync(process.execPath,[cli,'menu',helper,'--json'],{encoding:'utf8',windowsHide:true}))
  assert.ok(result.ok)
  assert.equal(result.command,'menu')
  await assert.rejects(run('menu',[helper]),{code:'EEXIST'})
  for (const file of ['browser.js','__eop.js','eop-solo.js','other.html'])
    await assert.rejects(run('menu',[join(tmp.path,file)]),/文件名/)
  for (const mode of ['solo','multi','host','realtime']) {
    const dir = join(tmp.path,mode)
    const {manifest} = await run('init',[dir,'sample-'+mode,...mode==='solo'?[]:['--'+mode]])
    assert.equal(manifest.protocol,'2.0')
    assert.equal(manifest.capabilities?.menu,undefined)
    const html = await readFile(join(dir,'index.html'),'utf8')
    assert.match(html,/eop-menu\.js" data-eop-menu><\/script>[\s\S]+(?:game|play)\.js/)
    assert.match(html,/id="eop-menu-slot"/)
    assert.deepEqual(await readFile(join(dir,'eop-menu.js')),await readFile(helper))
    const report = await run('pack',[dir,dir+'.zip'])
    assert.ok(report.names.includes('eop-menu.js'))
    assert.ok(!report.names.includes('keys.js'))
  }
})

test('仅标记作品开启本机菜单预览。旧作不注入新菜单，模拟键盘与宿主桥各自独立',async()=>{
  await using tmp = await temp()
  const original = join(tmp.path,'original')
  await mkdir(original)
  await writeFile(join(original,'index.html'),'<head><!-- <script data-eop-menu></script> --></head><body>Old</body>')
  for (const enabled of [false,true]) {
    const dir = join(tmp.path,enabled?'new':'legacy')
    const {names} = enabled ? await run('init',[dir,'game-new']) : await run('adapt',[original,dir,'game-old'])
    assert.equal(names.includes('eop-menu.js'),enabled)
    const preview = await startPreview(dir,{bridge,types})
    try {
      const session = await (await fetch(preview.url+'session.json')).json()
      assert.equal(session.menu,enabled)
      const origin = session.origin
      assert.equal((await fetch(origin+'/_preview/keys.js')).status,enabled?200:404)
      const html = await (await fetch(origin+'/index.html')).text()
      assert.equal(html.includes('/_preview/keys.js'),enabled)
      const source = await fetch(origin+'/__eop.js')
      assert.deepEqual(Buffer.from(await source.arrayBuffer()),await readFile(bridge))
      assert.ok(!(await readFile(join(dir,'index.html'),'utf8')).includes('/_preview/keys.js'))
    } finally { await preview.close() }
  }
})
