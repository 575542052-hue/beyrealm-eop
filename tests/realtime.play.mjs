// Optional acceptance test for the generated sample. Only synthetic players.
// Reach all six lights, miss an out-of-range action, then restart. In a team,
// movement may be previewed, a light must never be awarded before execution.
import assert from 'node:assert/strict'
import {mkdtempDisposable} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {run} from '../eop.mjs'
import {types} from '../web-assets.mjs'
import {startPreview} from '../starter/preview.mjs'

const require = createRequire(import.meta.url)
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright-core')
await using temp = await mkdtempDisposable(join(tmpdir(),'eop-tide-'))
const dir = join(temp.path,'example')
const bridge = fileURLToPath(new URL('../browser.js',import.meta.url))
await run('init',[dir,'tide-test','--realtime'])
await run('check',[dir])
const browser = await chromium.launch({channel:'chrome',headless:true})
const errors = []
const boat = (frame,n) => frame.locator('#boats [data-seat="'+n+'"]')
const x = node => node.evaluate(g => g.transform.baseVal[0].matrix.e)
const score = (frame,n) => frame.locator('#score').filter({hasText:n+' / 6'}).waitFor()
const meter = (frame,text) => frame.locator('#meter').filter({hasText:text}).waitFor()
const pulse = frame => frame.locator('#pulse')

async function visit(url, origins = [], drop) {
  const page = await browser.newPage({locale:'zh-CN',serviceWorkers:'block',acceptDownloads:false})
  page.on('pageerror',error => errors.push(error.message))
  page.setDefaultTimeout(9000)
  const local = pathToFileURL(dir).href+'/'
  await page.route('**/*',route => {
    const target = route.request().url()
    return target.startsWith(local) || origins.includes(new URL(target).origin) ? route.continue() : route.abort()
  })
  await page.routeWebSocket('**/*',socket => socket.close())
  if (drop) await page.addInitScript(kind => {
    window.holdLights = kind === 'lights'
    if (window!==window.top) window.addEventListener('message',event => {
      const state = event.data?.message?.data
      if ((kind === 'ack' && state?.rt==='ack') || (window.holdLights && state?.lit>0))
        event.stopImmediatePropagation()
    })
  },drop)
  await page.goto(url)
  return page
}

async function solo() {
  const page = await visit(pathToFileURL(join(dir,'index.html')).href)
  for (const [width,height] of [[360,740],[660,350],[1200,760]]) {
    await page.setViewportSize({width,height})
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth &&
      document.documentElement.scrollHeight<=innerHeight))
  }
  await page.keyboard.press('Space')
  await score(page,1)
  await pulse(page).click()
  await meter(page,'未点亮')
  await page.click('#pause')
  assert.ok(await pulse(page).isDisabled())
  await page.click('#pause')
  // Stop on real rendered coordinates instead of relying on frame timing.
  for (const [key,axis,sign,target,n] of [
    ['s','f',1,272,2], ['ArrowRight','e',1,345,3], ['w','f',-1,120,4],
    ['d','e',1,561,5], ['ArrowDown','f',1,278,6]
  ]) {
    await page.keyboard.down(key)
    await page.waitForFunction(([axis,sign,target]) =>
      (document.querySelector('#boats g').transform.baseVal[0].matrix[axis]-target)*sign>=0,[axis,sign,target])
    await page.keyboard.up(key)
    await pulse(page).click()
    await score(page,n)
  }
  assert.ok(await pulse(page).isDisabled())
  await page.click('#exit')
  await score(page,0)
  const self = boat(page,1)
  const first = await x(self)
  await page.locator('#left').hover()
  await page.mouse.down()
  await page.waitForFunction(value => document.querySelector('#boats g').transform.baseVal[0].matrix.e<value, first)
  await page.mouse.up()
  await page.keyboard.down('d')
  await page.waitForTimeout(150)
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')))
  await page.waitForTimeout(160)
  const stopped = await x(self)
  await page.waitForTimeout(180)
  assert.equal(await x(self),stopped)
  await page.keyboard.up('d')
  await page.close()
}

async function team(profile, players, check, drop) {
  const preview = await startPreview(dir,{bridge,types,players,profile})
  try {
    const page = await visit(preview.url,[new URL(preview.url).origin,...preview.origins],drop)
    const seat = i => page.locator('[data-seat="'+i+'"]')
    const game = i => seat(i).frameLocator('iframe')
    async function begin() {
      await page.locator('body[data-phase="ready"]').waitFor()
      assert.ok(await pulse(game(2)).isDisabled())
      await page.click('#start')
      for (let i=1;i<=players;i++) {
        await game(i).locator('#pulse:enabled').waitFor()
        await score(game(i),0)
      }
      assert.ok(await page.locator('#join').isHidden())
    }
    await begin()
    await check({page,seat,game,begin,host:game(1),peer:game(2)})
    await page.close()
  } finally { await preview.close() }
}

try {
  await solo()
  await team('wan',3,async({page,seat,game,begin,host,peer}) => {
    await seat(1).locator('.chat').click()
    await host.locator('#pulse:disabled').waitFor()
    await pulse(peer).click()
    await meter(peer,/确认 \d+ ms/)
    for (const frame of [host,peer,game(3)]) await score(frame,1)
    await seat(1).locator('input').press('Escape')
    await host.locator('#pulse:enabled').waitFor()
    await seat(2).locator('iframe').focus()
    await page.keyboard.down('d')
    await page.waitForTimeout(300)
    await seat(2).locator('.chat').click()
    await peer.locator('#pulse:disabled').waitFor()
    await page.keyboard.up('d')
    await page.waitForTimeout(500)
    const remote = boat(host,2), stopped = await x(remote)
    assert.ok(stopped>360 && stopped<600)
    await pulse(host).click()
    await score(peer,2)
    await seat(2).locator('input').press('Escape')
    await page.waitForTimeout(660)
    assert.equal(await x(remote),stopped)
    assert.ok(Math.abs(await x(boat(peer,2))-stopped)<=1)
    await peer.locator('#exit').click()
    await page.locator('body[data-phase="returned"]').waitFor()
    await page.click('#retry')
    await begin()
    await pulse(game(3)).click()
    await score(host,1)
    await host.locator('#exit').click()
    await page.locator('body[data-phase="returned"]').waitFor()
  })
  await team('loss',2,async({page,host,peer}) => {
    await pulse(peer).click()
    await meter(peer,/确认 \d+ ms · 重试 [1-9]/)
    await score(host,1)
    await score(peer,1)
    // Five turns fill the outbound window. Keep holding the final downward
    // intent while the first acknowledgements arrive, without pressing again.
    await pulse(peer).evaluate(() => {
      for (const [type,code] of [['down','D'],['down','W'],['up','D'],['down','A'],
        ['up','W'],['down','S'],['up','A']]) {
        window.dispatchEvent(new KeyboardEvent('key'+type,{code:'Key'+code}))
      }
    })
    const deadline = performance.now()+4000
    while (await boat(host,2).evaluate(g => g.transform.baseVal[0].matrix.f)<230) {
      assert.ok(performance.now()<deadline,'The last held direction should reach the host after congestion')
      await page.waitForTimeout(50)
    }
    await pulse(peer).evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyS'})))
  })
  await team('long',2,async({page,host,peer}) => {
    await pulse(peer).click()
    await meter(peer,'等待房主确认')
    await page.keyboard.down('d')
    await page.waitForTimeout(320)
    assert.ok(await x(boat(peer,2))>360)
    assert.equal(await x(boat(host,2)),360)
    await score(peer,0)
    await score(host,0)
    await page.keyboard.up('d')
    await score(host,1)
    await meter(peer,/确认 [4-5]\d{3} ms · 重试 [1-9]/)
    await score(peer,1)
  })
  // The reply alone must not light a lamp. Drop the fast snapshot and prove
  // the next periodic full refresh repairs the displayed state.
  await team('wan',2,async({host,peer}) => {
    await pulse(peer).click()
    await score(host,1)
    await meter(peer,/确认 \d+ ms.*等待灯数更新/)
    await score(peer,0)
    assert.ok(await pulse(peer).isDisabled())
    await pulse(peer).evaluate(()=>{window.holdLights=false})
    await score(peer,1)
    assert.ok(await pulse(peer).isEnabled())
  },'lights')
  // Drop only the acknowledgement on the receiving test page. The new
  // snapshot must still show one point, while the input remains unconfirmed.
  await team('wan',2,async({host,peer}) => {
    await pulse(peer).click()
    await score(host,1)
    await score(peer,1)
    await meter(peer,/结果未确认.*未确认 1/)
    assert.ok(await pulse(peer).isDisabled())
    await score(host,1)
  },'ack')
  assert.deepEqual(errors,[])
  console.log('通过潮汐拾光单人通关、三席同步、聊天恢复、回厅重进、丢包、长延迟和未确认测试。')
} finally { await browser.close() }

const plan = fileURLToPath(new URL('./realtime.net.json',import.meta.url))
for (const profile of ['loss','long']) {
  const report = await run('nettest',[dir,'--auto','--players','2','--scenario',plan,
    '--profile',profile,'--seconds','3'])
  assert.ok(report.ok)
  const {seats,findings} = report.runs[0]
  const r = seats[1].realtime
  assert.equal(seats[0].realtime,null)
  assert.equal(r.requested,1)
  assert.ok(r.retries>=1)
  assert.ok(findings.some(f=>f.code==='REALTIME_RETRY'))
  if (profile==='loss') {
    assert.ok(seats[1].dropped>=1)
    assert.equal(r.applied,1)
    assert.equal(r.unconfirmed,0)
    assert.ok(r.p95Ms>=150 && r.p50Ms===r.maxMs)
    assert.equal(r.slowestApplied.timing,null)
    assert.ok(r.slowestApplied.retries>=1)
  } else {
    assert.equal(r.unconfirmed,1)
    assert.equal(r.applied,0)
    assert.equal(r.p95Ms,null)
    assert.equal(r.slowestApplied,null)
    assert.ok(findings.some(f=>f.code==='REALTIME_UNCONFIRMED'))
  }
}
console.log('实时输入报告通过。丢首包只确认一次，短采样不将未确认动作计入分位数。')

const scenario=fileURLToPath(new URL('./hiccup.net.json',import.meta.url))
const report=await run('nettest',[dir,'--auto','--players','3','--scenario',scenario,
  '--profile','hiccup','--seconds','3'])
assert.ok(report.ok)
const {seats,findings}=report.runs[0]
assert.ok(findings.some(f=>f.code==='INJECTED_HOLD'))
assert.ok(!findings.some(f=>['HOLD_UNOBSERVED','ACK_UNOBSERVED','REALTIME_UNOBSERVED'].includes(f.code)))
const route=(from,to)=>seats[to-1].incoming.find(r=>r.fromSeat===from)
assert.ok(route(1,2).held>0)
assert.equal(route(1,3).held,0)
assert.equal(route(2,1).held,0)
assert.ok(route(1,2).pairs>=2 && route(1,3).pairs>=2)
const slow=seats[1].realtime.slowestApplied
assert.ok(slow.timing)
assert.equal(Object.values(slow.timing).reduce((a,b)=>a+b,0),slow.elapsedMs)
assert.equal(seats[1].realtime.applied,1)
assert.equal(seats[2].realtime,null)
console.log('三席定向停顿与恢复后同一次动作的分段报告通过。')
