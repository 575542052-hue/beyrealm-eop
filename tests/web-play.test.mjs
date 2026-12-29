import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempDisposable, readFile, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {runInNewContext} from 'node:vm'
import {run} from '../eop.mjs'
import {validateManifest} from '../validate.mjs'
import {startPreview} from '../starter/preview.mjs'
import {types} from '../web-assets.mjs'

const path = name => fileURLToPath(new URL('../'+name, import.meta.url))
const source = await readFile(path('starter/eop-cloud.js'), 'utf8')
const example = JSON.parse(await readFile(path('v2-example/world.json')))
const webPlay = {solo:true, touch:true, orientation:'any', cloudSave:true}
const temp = () => mkdtempDisposable(join(tmpdir(), 'eop-web-'))

test('webPlay 须明确授权，旧作可省略。可单人开局的作品保留多人上限', () => {
  assert.equal(validateManifest(example), example)
  for (const orientation of ['portrait','landscape','any']) {
    const m = {...example, webPlay:{...webPlay,orientation,touch:false,cloudSave:false}}
    assert.equal(validateManifest(m), m)
  }
  const partial = Object.keys(webPlay).map(k => {
    const w = {...webPlay}
    delete w[k]
    return w
  })
  for (const w of [null, false, [], {}, ...partial, {...webPlay,solo:false}, {...webPlay,touch:1},
                   {...webPlay,orientation:'auto'}, {...webPlay,cloudSave:'true'}, {...webPlay,other:true}])
    assert.throws(() => validateManifest({...example,webPlay:w}), /webPlay/)
  for (const change of [{protocol:'0.1'}, {minPlayers:2}])
    assert.throws(() => validateManifest({...example,webPlay,...change}), /webPlay/)
})

test('仅 init --web 带网页声明和云存档脚本。检查和打包显示相同声明，助手不覆盖原件', async () => {
  await using t = await temp()
  const dir = join(t.path,'lights')
  const cli = (...args) => JSON.parse(execFileSync(process.execPath,[path('eop.mjs'),...args,'--json'],{encoding:'utf8',windowsHide:true}))
  const old = await run('init',[join(t.path,'desktop'),'old-lights'])
  assert.equal(Object.hasOwn(old.manifest,'webPlay'),false)
  assert.ok(!old.names.includes('eop-cloud.js'))
  await assert.rejects(run('init',[dir,'sample-lights','--host','--web']))
  const {manifest} = await run('init',[dir,'sample-lights','--web'])
  assert.deepEqual(manifest.webPlay,webPlay)
  const script = join(t.path,'eop-cloud.js')
  assert.equal(cli('cloud',script).ok,true)
  assert.equal(await readFile(script,'utf8'),source)
  await assert.rejects(run('cloud',[script]),{code:'EEXIST'})
  for (const report of [cli('check',dir),cli('pack',dir,dir+'.zip')]) {
    assert.deepEqual(report.webPlay, webPlay)
    assert.equal(report.scope,'static')
    assert.ok(report.names.includes('eop-cloud.js') && !report.names.includes('browser.js'))
    assert.match(report.notes.join(' '), /--mobile/)
  }
  await writeFile(join(dir,'world.json'),JSON.stringify({...manifest,webPlay:{solo:true}}))
  await assert.rejects(run('check',[dir]), error => error.issues.some(issue =>
    issue.field === 'webPlay' && issue.code === 'MANIFEST_FIELD' && /授权/.test(issue.fix)))
})

test('手机预览只开单席，检查网页声明并保持注入桥字节不变', async () => {
  await using t = await temp()
  const dir = join(t.path,'lights')
  await run('init',[dir,'sample-lights','--web'])
  const bridge = path('browser.js')
  const preview = await startPreview(dir,{bridge,types,mobile:true})
  try {
    const session = await (await fetch(preview.url+'session.json')).json()
    assert.deepEqual(session.webPlay,webPlay)
    assert.equal(session.mobile,true)
    assert.equal(session.players,1)
    const adapter = await fetch(session.origin+'/__eop.js')
    assert.deepEqual(Buffer.from(await adapter.arrayBuffer()), await readFile(bridge))
  } finally { await preview.close() }
  const team = join(t.path,'team')
  const {manifest:hybrid} = await run('init',[team,'team-lights','--multi','--web'])
  assert.deepEqual(hybrid.webPlay,{...webPlay,cloudSave:false})
  assert.deepEqual([hybrid.minPlayers,hybrid.maxPlayers,hybrid.capabilities.lateJoin],[1,3,true])
  await assert.rejects(run('preview',[team,'--players','2','--mobile']), /--mobile/)
})

function host(options = {}) {
  const listeners = {}, sent = [], timers = new Set()
  const token = 'a'.repeat(32), origin = 'https://test.invalid'
  const window = {origin:'null', addEventListener(type,fn) { listeners[type] = fn }}
  const parent = options.solo ? window : {postMessage(packet,target) {
    assert.equal(target,origin)
    assert.equal(packet.token,token)
    sent.push(structuredClone(packet.message))
  }}
  runInNewContext(source,{window, parent, document:{referrer:options.referrer ?? origin+'/'},
    location:{hash:options.hash ?? '#eop='+token}, URL, URLSearchParams, TextEncoder,
    setTimeout(fn) {timers.add(fn);return fn}, clearTimeout(fn) {timers.delete(fn)}})
  const receive = (message,override = {}) => listeners.message?.({
    origin,source:parent,isTrusted:true,data:{token,message},...override
  })
  const enter = (players = [{id:'p1',name:'A'}]) => {
    receive({type:'welcome',protocol:'2.0',capabilities:{lateJoin:false}})
    receive({type:'start',session:{id:'game',selfId:'p1',players}})
  }
  const reply = (id,result,override) => receive({type:'cloudSaveResult',requestId:id,...result},override)
  return {api:window.BeyrealmCloud, listeners, timers, sent, receive, enter, reply}
}
const result = async promise => structuredClone(await promise)
const empty = {ok:true,revision:0,data:null}

test('仅激活的单人可读写，拒收其他窗口、来源、令牌、合成事件和错误请求号', async () => {
  for (const options of [{solo:true},{hash:''},{referrer:''},{referrer:'data:text/plain,Bad'}]) {
    const {api,enter,sent} = host(options)
    enter()
    assert.equal((await api.loadSave()).error,'unavailable')
    assert.equal(sent.length,0)
  }
  const {api,sent,enter,receive,reply,timers} = host()
  assert.equal((await api.saveGame({},0)).error,'unavailable')
  enter()
  const load = api.loadSave()
  assert.deepEqual(sent,[{type:'cloudSave',op:'load',requestId:1}])
  for (const override of [{source:{}},{isTrusted:false},{origin:'null'},{data:{token:'wrong',message:{type:'cloudSaveResult',requestId:1,...empty}}}])
    reply(1,empty,override)
  reply(2,empty)
  assert.equal(timers.size,1)
  reply(1,{...empty,extra:'ignored'})
  assert.deepEqual(await result(load),empty)
  receive({type:'roster'})
  assert.equal((await api.loadSave()).error,'unavailable')
  const team = host()
  team.enter([{id:'p1',name:'A'},{id:'p2',name:'B'}])
  assert.equal((await team.api.loadSave()).error,'unavailable')
})

test('存档仅发送 JSON 对象与版本，按 UTF-8 计入 16 KiB。冲突不会自动覆盖', async () => {
  const {api,enter,sent,reply} = host()
  enter()
  const cycle = {}
  cycle.loop = cycle
  for (const data of [null,[],1,cycle,{a:Infinity},{a:1n},{a:undefined}])
    assert.equal((await api.saveGame(data,0)).error,'invalid')
  for (const rev of [-1,0.5,'1',null,Number.MAX_SAFE_INTEGER+1])
    assert.equal((await api.saveGame({},rev)).error,'invalid')
  assert.equal((await api.saveGame({s:'灯'.repeat(5459)},0)).error,'limit')
  assert.equal(sent.length,0)
  const data = {s:'灯'.repeat(5458)+'ab'}
  assert.equal(Buffer.byteLength(JSON.stringify(data)),16384)
  const saved = api.saveGame(data,0)
  const {requestId} = sent[0]
  assert.deepEqual(sent[0],{type:'cloudSave',op:'save',data,revision:0,requestId})
  reply(requestId,{ok:true,revision:1,data})
  assert.deepEqual(await result(saved),{ok:true,revision:1,data})
  const stale = api.saveGame({level:2},0)
  reply(sent[1].requestId,{ok:false,error:'conflict'})
  assert.deepEqual(await result(stale),{ok:false,error:'conflict'})
  assert.equal(sent.length,2)
})

test('旧宿主超时、回厅与销毁结束等待，异常响应不进入游戏', async () => {
  for (const action of ['timeout','beyrealm:finish','pagehide']) {
    const {api,enter,timers,listeners,reply} = host()
    enter()
    const pending = api.loadSave()
    if (action === 'timeout') for (const fn of timers) fn()
    else listeners[action]()
    reply(1,empty)
    assert.equal(timers.size,0)
    assert.equal((await pending).error,'unavailable')
  }
  const {api,enter,reply,sent} = host()
  enter()
  for (const malformed of [{...empty,revision:-1},{...empty,data:{}},{...empty,ok:1},
    {ok:true,revision:1,data:[]},{ok:true,revision:1,data:{s:'x'.repeat(16384)}}]) {
    const read = api.loadSave()
    reply(sent.at(-1).requestId,malformed)
    assert.equal((await read).error,'invalid')
  }
})
