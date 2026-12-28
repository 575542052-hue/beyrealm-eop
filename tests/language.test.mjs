import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempDisposable,mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {runInNewContext} from 'node:vm'
import {run} from '../eop.mjs'
import {types} from '../web-assets.mjs'
import {startPreview} from '../starter/preview.mjs'
import {previewLocales} from '../starter/locales.mjs'

const temp = () => mkdtempDisposable(join(tmpdir(),'eop-languages-'))
const path = name => fileURLToPath(new URL('../'+name,import.meta.url))
const cli = (...args) => JSON.parse(execFileSync(process.execPath,[path('eop.mjs'),...args,'--json'],{encoding:'utf8',windowsHide:true}))

test('按浏览器优先级选首个支持的语言，无匹配时用中文，切换只通知本页一次',async()=>{
  const script = await readFile(path('starter/plain/eop-language.js'),'utf8')
  for (const [languages,expected] of [[['ja','en-US','zh'],'en'],[['zh-Hant','en'],'zh-CN'],[['fr'],'zh-CN'],[[],'zh-CN']]) {
    const changes = [], window = {dispatchEvent:event=>changes.push([event.type,event.detail])}
    const document = {documentElement:{},querySelectorAll:()=>[],getElementById:()=>null,createElement:()=>({addEventListener(){}})}
    runInNewContext(script,{navigator:{languages},window,document,CustomEvent})
    assert.equal(window.EopI18n.lang,expected)
    const next = expected==='en' ? 'zh-CN' : 'en'
    assert.equal(window.EopI18n.set('xx'),false)
    window.EopI18n.set(next)
    window.EopI18n.set(next)
    assert.equal(document.documentElement.lang,next)
    assert.deepEqual(changes,[['eop-languagechange',next]])
  }
})

test('四个模板默认双语，语言助手可单独生成，始终保留已有文件',async()=>{
  await using tmp = await temp()
  const helper = join(tmp.path,'my-language.js')
  assert.equal(cli('language',helper).ok,true)
  await assert.rejects(run('language',[helper]),{code:'EEXIST'})
  for (const [flag,title] of [['','Nine Lights'],['--multi','Signal Garden'],['--host','Morning Bells'],['--realtime','Tide Lights']]) {
    const dir = join(tmp.path,flag || 'solo')
    const {manifest:m,display,notes} = await run('init',[dir,'test-world',...flag ? [flag] : []])
    assert.equal(m.protocol,'2.0')
    assert.equal(m.defaultLocale,'zh-CN')
    assert.equal(display.en.name,title)
    for (const key of ['name','description','controls','soloHint']) {
      assert.equal(display['zh-CN'][key],m[key])
      assert.ok(display.en[key] && display.en[key]!==m[key])
    }
    assert.equal(notes.some(note=>note.includes('locales.')),false)
    assert.deepEqual(await readFile(join(dir,'eop-language.js')),await readFile(helper))
    const html = await readFile(join(dir,'index.html'),'utf8')
    assert.match(html,/eop-language\.js[\s\S]+(?:play|game)\.js/)
    assert.ok((await run('pack',[dir,dir+'.zip'])).names.includes('eop-language.js'))
  }
})

test('未声明翻译的旧项目不注入语言脚本，重复打包不变',async()=>{
  await using tmp = await temp()
  const dir = join(tmp.path,'old')
  const source = join(tmp.path,'source')
  await mkdir(source)
  await writeFile(join(source,'index.html'),'<head><title>Original</title></head><body>Play</body>')
  const adapted = await run('adapt',[source,dir,'original'])
  assert.equal(adapted.manifest.defaultLocale,undefined)
  assert.equal(adapted.display,undefined)
  assert.equal(adapted.names.includes('eop-language.js'),false)
  const outputs = ['one.zip','two.zip'].map(name=>join(tmp.path,name))
  for (const target of outputs) await run('pack',[dir,target])
  assert.deepEqual(await readFile(outputs[0]),await readFile(outputs[1]))
})

test('顶层英文同样可用，资料只处理已知文案和相同阶段键，缺失或无效时逐项回退',()=>{
  const notes = []
  const m = {name:'Title',description:'Base',controls:'Jump',hints:{go:'Start',end:'Finish'},
    defaultLocale:'en',locales:{'zh-CN':{name:'标题',description:' ',controls:'a'.repeat(61),id:'ignore',
      hints:{go:'开始',end:null,extra:'ignored'},maxPlayers:200}}}
  const result = previewLocales(m,notes)
  assert.deepEqual(result['zh-CN'],{name:'标题',description:'Base',controls:'Jump',hints:{go:'开始',end:'Finish'}})
  assert.equal(result.en.name,'Title')
  assert.match(notes.join(' '),/description.*controls.*hints/)
  assert.equal(previewLocales({...m,defaultLocale:'unknown'},[]),undefined)
  assert.equal(previewLocales({...m,locales:[]},[]),undefined)
  assert.equal(previewLocales({...m,defaultLocale:'en',locales:{'zh-CN':{name:'😀'.repeat(40)}}},[])['zh-CN'].name,'😀'.repeat(40))
})

test('错误译文不阻断旧流程，不在检查或模拟大厅中透出额外资料',async()=>{
  await using tmp = await temp()
  const dir = join(tmp.path,'partial')
  const {manifest} = await run('init',[dir,'partial'])
  manifest.locales.en = {name:'\nprivate-marker',description:'English preview',custom:'private-marker',hints:{extra:'private-marker'}}
  const bytes = JSON.stringify(manifest)
  await writeFile(join(dir,'world.json'),bytes)
  for (const args of [['check',dir],['pack',dir,join(tmp.path,'partial.zip')]]) {
    const result = cli(...args)
    assert.ok(result.ok && result.issues.length===0)
    assert.match(result.notes.join(' '),/locales\.en.*name/)
    assert.doesNotMatch(JSON.stringify(result),/private-marker/)
  }
  assert.equal(await readFile(join(dir,'world.json'),'utf8'),bytes)
  const preview = await startPreview(dir,{types,bridge:path('browser.js')})
  try {
    const data = await (await fetch(preview.url+'session.json')).json()
    assert.doesNotMatch(JSON.stringify(data),/private-marker/)
    assert.equal(data.display.en.name,manifest.name)
    assert.equal(data.display.en.description,'English preview')
  } finally { await preview.close() }
})
