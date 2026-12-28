// Local Chrome acceptance of freshly generated templates, no user exports.
import assert from 'node:assert/strict'
import {mkdtempDisposable,readFile,writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {run} from '../eop.mjs'
import {types} from '../web-assets.mjs'
import {startPreview} from '../starter/preview.mjs'

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const bridge = fileURLToPath(new URL('../browser.js',import.meta.url))
await using tmp = await mkdtempDisposable(join(tmpdir(),'eop-menu-'))
const browser = await chromium.launch({channel:'chrome',headless:true})
const errors = []
const modal = frame=>frame.locator('#eop-menu-dialog')
const button = frame=>frame.locator('#eop-menu')
async function newTab(mode,local,allowed) {
  const page = await browser.newPage({locale:'zh-CN',serviceWorkers:'block',acceptDownloads:false})
  page.setDefaultTimeout(6000)
  page.on('pageerror',error=>errors.push(error.message))
  page.on('console',message=>{
    if (message.type()==='error') {
      const {url,lineNumber} = message.location()
      errors.push([mode,url.split('/').pop(),lineNumber,message.text()])
    }
  })
  await page.route('**/*',route=>{
    const url = route.request().url()
    return url.startsWith(local) || allowed.has(new URL(url).origin) ? route.continue() : route.abort()
  })
  await page.routeWebSocket('**/*',socket=>socket.close())
  return page
}
async function offline(mode,local,action) {
  const page = await newTab(mode,local,new Set())
  await page.goto(local+'index.html')
  await page.keyboard.press('Shift+Escape')
  assert.ok(await modal(page).isHidden())
  await page.keyboard.press('Escape')
  await modal(page).waitFor()
  assert.equal(await page.innerText('#eop-leave'),'重新开始')
  await page.click('#eop-menu-language')
  assert.equal(await page.innerText('#eop-menu-title'),'Game settings')
  await page.click('#eop-leave')
  await page.keyboard.press('Escape')
  assert.ok(await modal(page).isVisible())
  await page.keyboard.press('Escape')
  assert.ok(await modal(page).isHidden())
  await button(page).press('Space')
  await page.click('#eop-leave')
  await page.click('#eop-confirm')
  assert.ok(await modal(page).isHidden())
  if (mode==='realtime') {
    await page.click('#pause')
    await page.keyboard.press('Escape')
    await page.click('#eop-resume')
    assert.ok(await page.isDisabled(action))
    await page.click('#pause')
    const x = () => page.locator('#boats [data-seat="1"]').evaluate(g=>g.transform.baseVal[0].matrix.e)
    await page.keyboard.down('d')
    await page.keyboard.press('Escape')
    await page.keyboard.up('d')
    const before = await x()
    await page.click('#eop-resume')
    await page.waitForTimeout(220)
    assert.equal(await x(),before)
  }
  await page.close()
}
async function check(mode,action) {
  const dir = join(tmp.path,mode)
  const solo = mode==='solo'
  await run('init',[dir,'menu-'+mode,...solo?[]:['--'+mode]])
  const local = pathToFileURL(dir).href+'/'
  await offline(mode,local,action)
  const allowed = new Set()
  const page = await newTab(mode,local,allowed)
  const preview = await startPreview(dir,{bridge,types,players:solo?1:2})
  const visit = async session=>{
    for (const origin of [new URL(session.url).origin,...session.origins]) allowed.add(origin)
    await page.goto(session.url)
    await page.locator('body[data-phase="ready"]').waitFor()
    for (const frame of solo ? [host] : [host,peer]) {
      assert.ok(await button(frame).isDisabled())
      assert.ok(await modal(frame).isHidden())
    }
    await page.click('#start')
    await host.locator('#eop-menu:enabled').waitFor()
    if (!solo) await peer.locator('#eop-menu:enabled').waitFor()
  }
  const host = page.frameLocator('#game'), peer = page.frameLocator('#game-2')
  try {
    await visit(preview)
    await host.locator(action).focus()
    await page.keyboard.press('Escape')
    await modal(host).waitFor()
    assert.equal(await host.locator('#eop-leave').innerText(),'返回大厅')
    assert.ok(await host.locator(action).isDisabled())
    await page.keyboard.press('Enter')
    await modal(host).waitFor({state:'hidden'})
    if (solo) assert.equal(await host.locator(action).evaluate(el=>el===document.activeElement),true)
    await button(host).click()
    if (!solo) {
      await peer.locator(action).click()
      if (mode==='multi') await host.locator('#roster [data-lit="true"]').waitFor()
      else await host.locator('#score').filter({hasText:'1 / '}).waitFor()
      assert.ok(await modal(host).isVisible())
      assert.ok(await modal(peer).isHidden())
    }
    await host.locator('#eop-leave').click()
    if (!solo) assert.match(await host.locator('#eop-warning').innerText(),/全队/)
    await host.locator('#eop-cancel').click()
    await page.locator(solo?'#chat':'[data-seat="1"] .chat').click()
    await modal(host).waitFor({state:'hidden'})
    await host.locator('#eop-menu:disabled').waitFor()
    await page.locator('[data-seat="1"] input').press('Escape')
    await host.locator('#eop-menu:enabled').waitFor()
    assert.ok(await modal(host).isHidden())
    await button(host).click()
    await host.locator('#eop-leave').click()
    await host.locator('#eop-confirm').press('Enter')
    await page.locator('body[data-phase="returned"]').waitFor()
    assert.match(await page.innerText('#result'),/finish/)
    await page.click('#retry')
    await page.click('#start')
    await host.locator('#eop-menu:enabled').waitFor()
    assert.ok(await modal(host).isHidden())
  } finally { await preview.close() }
  if (solo) {
    // A host that does not opt in still owns plain Escape, even if the
    // in-game menu is present. The on-screen button remains usable.
    const path = join(dir,'index.html')
    await writeFile(path,(await readFile(path,'utf8')).replace(' data-eop-menu',''))
    const legacy = await startPreview(dir,{types,bridge})
    try {
      await visit(legacy)
      await button(host).click()
      await host.locator('#eop-resume').click()
      await host.locator(action).focus()
      await page.keyboard.press('Escape')
      await page.locator('body[data-phase="returned"]').waitFor()
    } finally { await legacy.close() }
  }
  await page.close()
  console.log(mode+' · 设置开关、双语、取消、确认、聊天与回厅重进通过')
}

try {
  for (const [mode,action] of Object.entries({solo:'#light',multi:'#light',host:'#tap',realtime:'#pulse'}))
    await check(mode,action)
  assert.deepEqual(errors,[])
} finally { await browser.close() }
