// Optional local Chrome acceptance. Only run freshly generated templates.
import assert from 'node:assert/strict'
import {mkdtempDisposable,writeFile,readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {run} from '../eop.mjs'
import {types} from '../web-assets.mjs'
import {startPreview} from '../starter/preview.mjs'

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const bridge = fileURLToPath(new URL('../browser.js',import.meta.url))
await using tmp = await mkdtempDisposable(join(tmpdir(),'eop-language-'))
const browser = await chromium.launch({channel:'chrome',headless:true})
const errors = []
const label = (frame,selector,text) => frame.locator(selector).filter({hasText:text}).waitFor()
const switcher = frame => frame.locator('#eop-language')

async function verify(mode,action,exit) {
  const dir = join(tmp.path,mode)
  const solo = mode === 'solo'
  const garden = mode === 'multi'
  const {display} = await run('init',[dir,'demo-'+mode,...solo ? [] : ['--'+mode]])
  const zh = display['zh-CN'].name, en = display.en.name
  const preview = await startPreview(dir,{bridge,types,players:solo ? 1 : 2})
  const page = await browser.newPage({locale:'en-GB',serviceWorkers:'block',acceptDownloads:false})
  const allowed = new Set([new URL(preview.url).origin,...preview.origins])
  const local = pathToFileURL(dir).href+'/'
  page.on('pageerror',error=>errors.push(error.message))
  page.setDefaultTimeout(8000)
  try {
    await page.route('**/*',route=>{
      const url = route.request().url()
      return url.startsWith(local) || allowed.has(new URL(url).origin) ? route.continue() : route.abort()
    })
    await page.routeWebSocket('**/*',socket=>socket.close())
    await page.goto(local+'index.html')
    assert.equal(await page.title(),en)
    await switcher(page).press('Space')
    assert.equal(await page.title(),zh)
    assert.equal(await page.evaluate(()=>window.EopI18n.set('xx')),false)
    assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN')
    await page.goto(preview.url)
    await label(page,'#name',en)
    await label(page,'#instructions',display.en.controls)
    await page.selectOption('#display-language','zh-CN')
    await label(page,'#name',zh)
    await label(page,'#description',display['zh-CN'].description)
    await page.click('#start')
    const seat = n => page.locator('[data-seat="'+n+'"]')
    const host = page.frameLocator('#game')
    const peer = solo ? host : page.frameLocator('#game-2')
    await host.locator(exit+':enabled').waitFor()
    await label(host,'h1',en)
    await switcher(host).click()
    await label(host,'h1',zh)
    if (solo) {
      await host.locator(action).click()
      await switcher(host).click()
      await label(host,'#eop-return','Return to lobby')
      await label(host,'#unit',/^move$/)
      assert.equal(await host.locator('#steps').textContent(),'1')
      await host.locator('#undo').click()
      await label(host,'#steps','0')
    } else {
      await label(peer,'h1',en)
      await seat(1).locator('.chat').click()
      await host.locator(action+':disabled').waitFor()
      await peer.locator(action).click()
      if (garden) {
        await label(host,'#roster [data-lit="true"] small','已点亮')
        await label(peer,'#status','1 / 2')
        assert.equal(await peer.locator('#nickname').textContent(),'旅人 2')
        await switcher(peer).click()
        assert.equal(await peer.locator('#nickname').textContent(),'旅人 2')
      } else {
        await label(peer,'#meter',/Confirmed \d+ ms/)
        const ms = (await peer.locator('#meter').textContent()).match(/\d+ ms/)[0]
        await switcher(peer).click()
        await label(peer,'#meter','确认 '+ms)
        for (const frame of [host,peer]) await label(frame,'#score','1 / ')
      }
      await seat(1).locator('input').press('Escape')
      await host.locator(action+':enabled').waitFor()
      await label(peer,'h1',zh)
    }
    await peer.locator(exit).click()
    await page.locator('body[data-phase="returned"]').waitFor()
    await page.click('#retry')
    await page.click('#start')
    await peer.locator(exit+':enabled').waitFor()
    await label(peer,'h1',en)
    await label(peer,solo ? '#steps' : garden ? '#status' : '#score',solo ? '0' : '0 / ')
    console.log(zh+' · 离线、双语资料、局内切换、进度与回厅重进通过')
  } finally {
    await page.close()
    await preview.close()
  }
}

try {
  await verify('solo','#light','#eop-return')
  await verify('multi','#light','#finish')
  await verify('host','#tap','#exit')
  await verify('realtime','#pulse','#exit')
  assert.deepEqual(errors,[])
} finally { await browser.close() }

const plan = JSON.parse(await readFile(new URL('./bell-crew.net.json',import.meta.url)))
plan.locale = 'en'
plan.meter.prefix = 'Confirmed'
const path = join(tmp.path,'english.json')
await writeFile(path,JSON.stringify(plan))
const result = await run('nettest',[join(tmp.path,'host'),'--auto','--scenario',path,'--profile','local','--seconds','3'])
assert.ok(result.ok && result.runs[0].seats[1].ack)
console.log('英文动作确认读数通过')
