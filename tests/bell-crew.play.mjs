// Optional local Chrome test of the generated template. No player content.
import assert from 'node:assert/strict'
import {mkdtempDisposable, writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {run} from '../eop.mjs'
import {types} from '../web-assets.mjs'
import {startPreview} from '../starter/preview.mjs'

const require = createRequire(import.meta.url)
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright-core')
await using temp = await mkdtempDisposable(join(tmpdir(),'bell-crew-'))
const dir = join(temp.path,'example')
const bridge = fileURLToPath(new URL('../browser.js',import.meta.url))
await run('init',[dir,'bell-crew-test','--host'])
const browser = await chromium.launch({channel:'chrome',headless:true})
try {
  const page = await browser.newPage({locale:'zh-CN',serviceWorkers:'block',acceptDownloads:false})
  const errors = []
  page.on('pageerror',err => errors.push(err.message))
  page.setDefaultTimeout(8000)
  const allowed = new Set()
  const local = pathToFileURL(dir).href+'/'
  await page.route('**/*',route => {
    const address = route.request().url()
    return address.startsWith(local) || allowed.has(new URL(address).origin) ? route.continue() : route.abort()
  })
  await page.routeWebSocket('**/*',socket=>socket.close())
  await page.goto(local+'index.html')
  for (let n=0;n<8;n++) await page.click('#tap')
  assert.equal(await page.innerText('#score'),'8 / 8')
  await page.click('#exit')
  assert.equal(await page.innerText('#score'),'0 / 8')

  const preview = await startPreview(dir,{bridge,types,players:2,profile:'wan'})
  try {
    for (const origin of [new URL(preview.url).origin,...preview.origins]) allowed.add(origin)
    const seat = i => page.locator('[data-seat="'+i+'"]')
    const game = i => seat(i).frameLocator('iframe')
    const score = (i,value) => game(i).locator('#score').filter({hasText:value+' / 8'}).waitFor()
    const tap = i => game(i).locator('#tap')
    const begin = async() => {
      await page.locator('body[data-phase="ready"]').waitFor()
      assert.ok(await tap(2).isDisabled())
      await page.click('#start')
      await game(1).locator('#tap:enabled').waitFor()
      await game(2).locator('#tap:enabled').waitFor()
      for (const i of [1,2]) await score(i,0)
    }
    await page.goto(preview.url)
    await begin()
    await seat(1).locator('.chat').click()
    await game(1).locator('#tap:disabled').waitFor()
    await tap(2).click()
    await game(2).locator('#meter').filter({hasText:/确认 \d+ ms/}).waitFor()
    await score(1,1)
    await score(2,1)
    const report = () => page.evaluate(()=>window.eopNetworkReport().seats.map(s=>s.hostActions))
    const [local,first] = await report()
    assert.equal(local,null)
    assert.equal(first.applied,1)
    assert.equal(first.unconfirmed,0)
    assert.ok(await tap(1).isDisabled())
    await seat(1).locator('input').press('Escape')
    await page.click('#join')
    await score(3,1)
    await tap(3).click()
    await score(1,2)
    await tap(1).click()
    for (const i of [1,2,3]) await score(i,3)
    await game(3).locator('#meter').filter({hasText:/确认 \d+ ms/}).waitFor()
    assert.deepEqual((await report()).map(s=>s?.applied),[undefined,1,1])
    await game(3).locator('#exit').click()
    await page.locator('body[data-phase="returned"]').waitFor()
    await page.click('#retry')
    await begin()
    assert.deepEqual(await report(),[null,null])
    await tap(2).click()
    await score(1,1)
    await game(1).locator('#exit').click()
    await page.locator('body[data-phase="returned"]').waitFor()
  } finally {
    await preview.close()
  }
  // The deliberate four-second round trip causes two retries. The host must
  // still count just one bell, including after both retries arrive.
  const slow = await startPreview(dir,{bridge,types,players:2,profile:'long'})
  try {
    for (const origin of [new URL(slow.url).origin,...slow.origins]) allowed.add(origin)
    await page.goto(slow.url)
    await page.click('#start')
    const host = page.frameLocator('[data-seat="1"] iframe')
    const peer = page.frameLocator('[data-seat="2"] iframe')
    await peer.locator('#tap').click()
    await page.waitForFunction(()=>window.eopNetworkReport().seats[1].hostActions?.retries===2)
    const actions = () => page.evaluate(()=>window.eopNetworkReport().seats[1].hostActions)
    assert.equal((await actions()).unconfirmed,1)
    await peer.locator('#meter').filter({hasText:/发送 3 次/}).waitFor()
    await page.waitForTimeout(1000)
    assert.equal(await host.locator('#score').innerText(),'1 / 8')
    assert.equal(await peer.locator('#score').innerText(),'1 / 8')
    const a = await actions()
    assert.deepEqual([a.requested,a.applied,a.retries,a.unconfirmed],[1,1,2,0])
    assert.ok(a.maxReplyMs>=3900)
  } finally {
    await slow.close()
  }
  assert.deepEqual(errors,[])
  console.log('晨钟接力 · 单人重开、双席聊天同步、补位、回厅重进、长延迟重试及单次计数通过')
} finally {
  await browser.close()
}

// A short observation cannot distinguish an in-flight request from a lost one.
const plan = fileURLToPath(new URL('./bell-crew.net.json',import.meta.url))
const measure = async(profile,scenario)=>{
  const report = await run('nettest',[dir,'--auto','--profile',profile,'--seconds','3','--scenario',scenario])
  assert.ok(report.ok)
  return report.runs[0]
}
const short = await measure('long',plan)
assert.ok(short.findings.some(f=>f.code==='ACTION_RETRY'))
assert.ok(short.findings.some(f=>f.code==='ACTION_UNCONFIRMED'))
assert.equal(short.seats[1].hostActions.maxReplyMs,null)
assert.equal(short.seats[1].hostActions.unconfirmed,1)
const hostOnly = join(temp.path,'local.json')
await writeFile(hostOnly,JSON.stringify({actions:[{seat:1,click:'#tap'}],expectHostActions:true}))
const missing = await measure('local',hostOnly)
assert.ok(missing.findings.some(f=>f.code==='ACTION_UNOBSERVED'))
console.log('关键动作报告 · 识别回执前结束、重试及只有房主操作的场景')
