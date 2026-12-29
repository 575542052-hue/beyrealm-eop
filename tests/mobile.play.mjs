// Chrome touch emulation on fresh exports only. Run from the kit directory.
import assert from 'node:assert/strict'
import {access, mkdtempDisposable} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {run} from '../eop.mjs'
import {startPreview} from '../starter/preview.mjs'
import {types} from '../web-assets.mjs'

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const bridge = fileURLToPath(new URL('../browser.js',import.meta.url))
await using temp = await mkdtempDisposable(join(tmpdir(),'eop-mobile-'))
const browser = await chromium.launch({channel:'chrome',headless:true})
const errors = []
async function newPage(origins) {
  // The mobile iframe has an opaque origin. Playwright's worker-blocking
  // init script itself tries to access a forbidden navigator property there.
  const page = await browser.newPage({locale:'zh-CN',hasTouch:true,viewport:{width:1120,height:900},acceptDownloads:false})
  page.setDefaultTimeout(6500)
  page.on('pageerror',err=>errors.push(err.message))
  const deniedFocus = 'Permissions policy violation: focus-without-user-activation is not allowed in this document.'
  let denied = 0
  page.on('console',msg=>{
    if (msg.type() !== 'error') return
    if (msg.text() === deniedFocus) denied++
    else errors.push(msg.text())
  })
  page.on('close',()=>{ if (denied) console.log('Chrome 阻止后台席自动聚焦 '+denied+' 次。点按目标席操作。') })
  await page.route('**/*',route => {
    const url = new URL(route.request().url())
    return origins.has(url.origin) ? route.continue() : route.abort()
  })
  await page.routeWebSocket('**/*',socket=>socket.close())
  return page
}
async function prompts() {
  const page = await newPage(new Set(['null']))
  let start = new URL('../start.html',import.meta.url)
  try { await access(start) } catch { start = new URL('../starter/start.html',import.meta.url) }
  await page.goto(start.href)
  await page.tap('#manual')
  await page.tap('label:has([value=solo])')
  await page.check('#mobile')
  assert.match(await page.inputValue('#prompt'),/做成支持手机的版本.*--mobile/)
  assert.doesNotMatch(await page.inputValue('#prompt'),/--web/)
  await page.check('#web')
  assert.match(await page.inputValue('#prompt'),/init world-eop my-world --web/)
  await page.tap('label:has([value=multi])')
  assert.match(await page.inputValue('#prompt'),/init world-eop my-world --multi --web/)
  await page.tap('label:has([value=adapt])')
  assert.match(await page.inputValue('#prompt'),/cloud world-eop\/eop-cloud.js/)
  await page.close()
}
async function inLobby(dir,options,check) {
  const preview = await startPreview(dir,{bridge,types,...options})
  const page = await newPage(new Set([new URL(preview.url).origin,...preview.origins]))
  try {
    await page.goto(preview.url)
    const frame = page.frameLocator('#game')
    await page.tap('#start')
    await frame.locator('#light:enabled').waitFor()
    await check(page,frame)
  } finally {
    await page.close()
    await preview.close()
  }
}
async function layout(frame,width,height) {
  const rect = await frame.locator('body').evaluate(body => ({
    width:innerWidth, height:innerHeight, origin:window.origin,
    scroll:[document.documentElement.scrollWidth,document.documentElement.scrollHeight],
    tiny:[...body.querySelectorAll('button')].filter(button => {
      const r = button.getBoundingClientRect()
      return r.width && (r.height < 44 || r.width < 44)
    }).map(button=>button.id)
  }))
  assert.deepEqual(rect,{width,height,origin:'null',scroll:[width,height],tiny:[]})
}
async function reenter(page,frame,back) {
  await frame.locator(back).tap()
  await page.tap('#retry')
  await page.tap('#start')
  await frame.locator('#light:enabled').waitFor()
}
try {
  await prompts()
  const solo = join(temp.path,'lights')
  await run('init',[solo,'test-lights','--web'])
  await inLobby(solo,{mobile:true},async (page,frame)=>{
    const status = text => frame.locator('#cloud-status').filter({hasText:text}).waitFor()
    await frame.locator('#save:enabled').waitFor()
    await layout(frame,360,640)
    await frame.locator('#light').tap()
    await frame.locator('#save').tap()
    await status('进度已保存')
    await page.tap('#rotate')
    await layout(frame,640,360)
    await frame.locator('#eop-language').tap()
    await status('Progress saved')
    await layout(frame,640,360)
    await frame.locator('#eop-menu').tap()
    await frame.locator('#eop-resume').tap()
    await reenter(page,frame,'#eop-return')
    await status('已恢复进度')
    assert.equal(await frame.locator('#steps').textContent(),'1')
    await frame.locator('#undo').tap()
    assert.equal(await frame.locator('#steps').textContent(),'0')
    // Advance the remote copy without changing the revision held by the UI.
    const other = await frame.locator('body').evaluate(() => window.BeyrealmCloud.saveGame({format:1,moves:'02'},1))
    assert.equal(other.revision,2)
    await frame.locator('#save').tap()
    await status('别处已更新')
    assert.ok(await frame.locator('#save').isDisabled())
    await reenter(page,frame,'#eop-return')
    await status('已恢复进度')
    assert.equal(await frame.locator('#steps').textContent(),'2')
    await page.tap('#rotate')
    for (const id of ['#light7','#light9']) await frame.locator(id).tap()
    assert.equal(await frame.locator('#board button:disabled').count(),9)
    await page.reload()
    await page.tap('#start')
    await frame.locator('#save:enabled').waitFor()
    assert.equal(await frame.locator('#steps').textContent(),'0')
    for (const [width,height] of [[320,420],[320,480],[360,600],[568,256],[640,290]]) {
      await page.locator('.seat').evaluate((panel,[w,h])=>{
        panel.style.width = w+'px'
        panel.style.height = h+'px'
      },[width,height])
      await frame.locator('body').evaluate(() => new Promise(done => requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
      await layout(frame,width,height)
    }
  })
  const hybrid = join(temp.path,'garden')
  await run('init',[hybrid,'test-garden','--multi','--web'])
  await inLobby(hybrid,{mobile:true},async (page,frame)=>{
    await layout(frame,360,640)
    assert.equal(await frame.locator('.plant').count(),1)
    await frame.locator('#light').tap()
    assert.match(await frame.locator('#status').innerText(),/都亮了/)
    await page.tap('#rotate')
    await frame.locator('#eop-language').tap()
    await layout(frame,640,360)
    assert.ok(await page.isHidden('#join'))
    await reenter(page,frame,'#finish')
    assert.equal(await frame.locator('#light').getAttribute('aria-pressed'),'false')
  })
  await inLobby(hybrid,{players:2},async (page,frame)=>{
    const peer = page.frameLocator('#game-2')
    await frame.locator('#light').tap()
    await peer.locator('.plant[data-lit=true]').waitFor()
    await peer.locator('#light').tap()
    await frame.locator('#status').filter({hasText:'都亮了'}).waitFor()
    await page.tap('#join')
    await page.frameLocator('#game-3').locator('#status').filter({hasText:'2 / 3'}).waitFor()
    await reenter(page,frame,'#finish')
    await peer.locator('#light:enabled').waitFor()
    assert.equal(await frame.locator('.plant').count(),2)
  })
  assert.deepEqual(errors,[])
  console.log('通过本机 Chrome 触摸模拟、授权指令、横竖屏、存档恢复和冲突保护、单人和双人开局、补位及重进。')
} finally {
  await browser.close()
}
