// A single trusted local export, served from an origin separate from the lobby.
// Snapshot approved files before listening. Requests never become disk paths.
import {once} from 'node:events'
import {createServer} from 'node:http'
import {lstat, readFile} from 'node:fs/promises'
import {extname} from 'node:path'
import {createRequire} from 'node:module'
import {readExport, verify} from './preflight.mjs'

const host = '127.0.0.1'
const worldPolicy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; object-src 'none'; frame-src 'none'; connect-src 'self'; base-uri 'none'; form-action 'none'"

async function listen(files) {
  const server = createServer((req, res) => {
    if (!server.listening || req.headers.host !== host + ':' + server.address().port) {
      res.writeHead(403).end()
      return
    }
    if (!['HEAD', 'GET'].includes(req.method)) {
      res.writeHead(405, {Allow:'GET, HEAD'}).end()
      return
    }
    const file = files.get(req.url.split('?')[0])
    if (!file) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, {
      'Content-Type':file.mime,
      'X-Content-Type-Options':'nosniff',
      'Cache-Control':'no-store',
      'Referrer-Policy':'origin',
      'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=()',
      'Content-Security-Policy':server.policy,
    })
    res.end(file.data)
  })
  server.policy = "default-src 'none'; frame-ancestors 'none'"
  server.listen(0, host)
  await once(server, 'listening')
  server.origin = 'http://' + host + ':' + server.address().port
  return server
}

// One-way delays apply once per sender -> recipient route. The capacity
// scenario deliberately reuses WAN timing so the two can be compared.
const profiles = {
  local:{oneWayMs:0,jitterMs:0,limitHz:0},
  wan:{oneWayMs:90,jitterMs:12,limitHz:0},
  queue:{oneWayMs:90,jitterMs:12,limitHz:5},
  long:{oneWayMs:2000,jitterMs:12,limitHz:0},
  loss:{oneWayMs:90,jitterMs:12,limitHz:0,dropEvery:11},
  hiccup:{oneWayMs:3,jitterMs:0,limitHz:0,holdAfterMs:1000,holdMs:315},
}

export async function startPreview(directory, options) {
  // A prior report can be stale. Verify the buffers we will actually serve.
  const files = await readExport(directory)
  const report = await verify(files)
  return serveSnapshot(files, report, options)
}

async function serveSnapshot(files, report, {bridge, types, players, profile, deferHold, mobile = false}) {
  const {manifest} = report
  const {minPlayers, maxPlayers} = manifest
  const count = players === undefined ? minPlayers : players
  const limit = Math.min(maxPlayers, 5)
  if (mobile && count !== 1) throw Error('--mobile 仅用于可以单人开局的作品。联机请另开桌面预览。')
  if (!Number.isInteger(count) || count < minPlayers || count > limit)
    throw Error(`本机预览人数应为 ${minPlayers}–${limit} 的整数，请按 world.json 选择 --players 人数。`)
  if (profile!==undefined && (typeof profile!=='string' || !Object.hasOwn(profiles,profile) || count<2))
    throw Error('网络模拟至少需要 2 席。请检查 --players 和 --profile local、wan、queue、long、loss 或 hiccup。')
  const network = profile && {name:profile,...profiles[profile]}
  const lateJoin = !mobile && manifest.capabilities?.lateJoin === true
  const capacity = lateJoin && count > 1 ? limit : count
  const world = new Map(), lobby = new Map()
  for (const [name,data] of files) {
    const mime = types.get(extname(name))
    if (!mime || !/^[A-Za-z0-9][\w.-]*$/.test(name)) throw Error('预览需要平铺的 Web 资源')
    world.set('/' + name, {mime, data})
  }
  const entry = world.get('/index.html')
  const html = entry?.data.toString('utf8') || ''
  // The simulator opts in per export. Keep the actual EOP bridge byte-identical.
  const menu = /<script\b[^>]*\sdata-eop-menu(?=[\s=>])/i.test(html.replace(/<!--[\s\S]*?-->/g,''))
  if (menu) world.set('/_preview/keys.js',{mime:types.get('.js'),data:await readFile(new URL('./simulator/keys.js',import.meta.url))})
  const keys = menu ? '<script src="/_preview/keys.js"></script>' : ''
  const connected = html.replace(/<head\b[^>]*>/i, tag => tag + keys + '<script src="/__eop.js"></script>')
  if (html === connected) throw Error('游戏入口需要 HTML head')
  entry.data = Buffer.from(connected)
  world.set('/', entry)
  world.set('/__eop.js', {mime:types.get('.js'), data:await readFile(bridge)})

  for (const name of ['index.html', 'lobby.css', 'lobby.js']) {
    const data = await readFile(new URL('./simulator/' + name, import.meta.url))
    lobby.set('/' + name, {mime:types.get(extname(name)), data})
  }
  lobby.set('/', lobby.get('/index.html'))
  const servers = []
  const close = () => Promise.all(servers.splice(0).map(server => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  })))
  try {
    // Distinct origins also isolate localStorage. All seats see one immutable
    // in-memory export, including any seat which joins during a round.
    for (let i = 0; i < capacity; i++) servers.push(await listen(world))
    const origins = servers.map(game => game.origin)
    const {name, description, version} = manifest
    lobby.set('/session.json', {mime:types.get('.json'), data:JSON.stringify({
      name, description, version, display:report.display, menu, origin:origins[0], origins, players:count, lateJoin, network, deferHold,
      mobile, webPlay:manifest.webPlay,
    })})
    const page = await listen(lobby)
    page.policy = "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; frame-src " + origins.join(' ')
    for (const game of servers) game.policy = worldPolicy + '; frame-ancestors ' + page.origin
    servers.push(page)
    return {url:page.origin + '/', players:count, capacity, report, network, origins, close}
  } catch (error) {
    await close()
    throw error
  }
}

// Optional automation. Only a trusted, explicit nettest may run an export.
// A plan is local data, never a module, and no game API is added to EOP.
const object = o => !!o && typeof o==='object' && !Array.isArray(o)
const only = (o,keys) => object(o) && Object.keys(o).every(k=>keys.includes(k))
const selector = value => typeof value==='string' && /^[.#][a-zA-Z_][\w-]{0,79}$/.test(value)
function validStep(step,n) {
  if (!object(step) || (step.seat!==undefined && !(Number.isInteger(step.seat) && step.seat>=1 && step.seat<=n))) return false
  if (only(step,['seat','click','bySeat']) && selector(step.click))
    return step.bySeat===undefined || typeof step.bySeat==='boolean'
  if (only(step,['seat','wait']) && selector(step.wait)) return true
  if (only(step,['seat','key','holdMs']) && step.seat && typeof step.key==='string' &&
      /^(?:[a-z0-9]|Space|Arrow(?:Left|Right|Up|Down))$/.test(step.key))
    return step.holdMs===undefined || Number.isInteger(step.holdMs) && step.holdMs>=0 && step.holdMs<=5000
  return false
}
async function readPlan(path,players) {
  if (!path) return {}
  try {
    const stat = await lstat(path)
    if (!stat.isFile() || stat.size>16384) throw Error()
    const plan = JSON.parse((await readFile(path,'utf8')).replace(/^\uFEFF/,''))
    if (!only(plan,['setup','actions','meter','expectHostActions','expectRealtime','locale']) || !Object.keys(plan).length ||
        (plan.locale!==undefined && !['zh-CN','en'].includes(plan.locale)) ||
        (plan.expectRealtime!==undefined && typeof plan.expectRealtime!=='boolean') ||
        (plan.expectHostActions!==undefined && typeof plan.expectHostActions!=='boolean')) throw Error()
    for (const steps of [plan.setup,plan.actions]) {
      if (steps!==undefined && (!Array.isArray(steps) || !steps.length ||
          steps.length>32 || !steps.every(s=>validStep(s,players)))) throw Error()
    }
    const m = plan.meter
    if (m!==undefined && (!only(m,['selector','prefix','fromSeat']) || !selector(m.selector) ||
        typeof m.prefix!=='string' || !/^[\p{L} ]{1,24}$/u.test(m.prefix) || !m.prefix.trim() ||
        !Number.isInteger(m.fromSeat) || m.fromSeat<1 || m.fromSeat>players)) throw Error()
    return plan
  } catch {
    throw Error('--scenario 应为最多 16 KiB 的本机 JSON 操作计划。请核对 setup、actions、meter、locale、expectHostActions、expectRealtime、席号和选择器。')
  }
}

async function launch() {
  const require = createRequire(import.meta.url)
  const choices = process.env.PLAYWRIGHT_PATH ? [process.env.PLAYWRIGHT_PATH] : ['playwright','playwright-core']
  for (const name of choices) {
    let chromium
    try { chromium = require(name).chromium } catch { continue }
    try { return await chromium.launch({channel:'chrome',headless:true}) }
    catch { throw Error('未能启动 Chrome。请确认浏览器可用，或用 preview --players 2 --profile wan 手动预览。') }
  }
  throw Error('nettest 需要 Playwright。请在工具包目录安装 playwright-core 或用 PLAYWRIGHT_PATH 指向已安装的包目录。手动预览无需安装。')
}

// Run inside the isolated game frame. Keep only numeric samples, never send
// HUD text, user input, conversation or state payloads into the report.
export function startProbe(root, meter) {
  const ack = [], gaps = []
  // Track raw input-to-result times once per command. Never count a HUD
  // refresh, a prediction, a rejection or an expired request as an execution.
  const open = new Map(), applied = [], firstSend = []
  let slowestApplied = null
  function partsOf(data,total,attempt) {
    if (!data || attempt.retries || attempt.first===undefined) return null
    const {sendWaitMs,hostApplyMs,replyWaitMs,remainingMs} = data
    const values=[sendWaitMs,hostApplyMs,replyWaitMs,remainingMs]
    if (values.some(x=>!Number.isSafeInteger(x) || x<0 || x>60000) ||
        values.reduce((a,b)=>a+b,0)!==total || Math.abs(attempt.first-sendWaitMs)>1) return null
    return {sendWaitMs,hostApplyMs,replyWaitMs,remainingMs}
  }
  const stats = {requested:0, retries:0, rejected:0, unknown:0, timeout:0, missed:0}
  const eventName = 'beyrealm:input-sample'
  function observe({detail}) {
    const {event,seq,ms} = detail || {}
    if (event==='miss') { stats.missed++; return }
    if (!Number.isSafeInteger(seq) || seq<1 || !Number.isFinite(ms) || ms<0) return
    if (event==='start' && !open.has(seq)) { open.set(seq,{retries:0}); stats.requested++; return }
    const attempt=open.get(seq)
    if (!attempt) return
    if (event==='send' && attempt.first===undefined) { firstSend.push(ms); attempt.first=ms }
    else if (event==='retry') { stats.retries++; attempt.retries++ }
    else if (['applied','rejected','unknown','timeout'].includes(event)) {
      open.delete(seq)
      if (event==='applied') {
        applied.push(ms)
        // Pick one whole exchange. Independent maxima need not coincide.
        if (!slowestApplied || ms>slowestApplied.elapsedMs)
          slowestApplied={elapsedMs:ms,retries:attempt.retries,timing:partsOf(detail.timing,ms,attempt)}
      }
      else stats[event]++
    }
  }
  window.addEventListener(eventName,observe)
  let last, raf
  const tick = now => {
    if (last!==undefined && gaps.length<20000) gaps.push(now-last)
    last = now
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  const sample = () => {
    const el = document.querySelector(meter.selector)
    const text = el?.getClientRects().length ? el.innerText || '' : ''
    const i = text.indexOf(meter.prefix)
    const match = i<0 ? null : /^\s*(\d{1,6})\s*ms\b/i.exec(text.slice(i+meter.prefix.length))
    if (match && ack.length<1000) ack.push(Number(match[1]))
  }
  let timer
  if (meter) {
    sample()
    timer = setInterval(sample,250)
  }
  return () => {
    window.removeEventListener(eventName,observe)
    clearInterval(timer)
    cancelAnimationFrame(raf)
    const p = (arr,q) => arr.length ? Math.round(arr.sort((a,b)=>a-b)[Math.ceil(arr.length*q)-1]) : null
    const realtime = stats.requested || stats.missed ? {...stats,applied:applied.length,slowestApplied,
      pending:open.size,unconfirmed:stats.requested-applied.length-stats.rejected,
      firstAttemptP95Ms:p(firstSend,.95),p50Ms:p(applied,.5),p95Ms:p(applied,.95),maxMs:p(applied,1)} : null
    return {realtime,frameGapP95Ms:p(gaps,.95),frameGapMaxMs:p(gaps,1),
      ack:ack.length ? {samples:ack.length,p50Ms:p(ack,.5),maxMs:p(ack,1)} : null}
  }
}

async function perform(page,frames,steps) {
  for (const step of steps || []) {
    const targets = step.seat ? [step.seat-1] : frames.map((_,i)=>i)
    for (const i of targets) {
      const frame = frames[i]
      if (step.click) await frame.locator(step.click).nth(step.bySeat ? i : 0).click()
      else if (step.wait) await frame.locator(step.wait).first().waitFor({state:'visible'})
      else {
        // Focusing the iframe sends subsequent real key events to that seat.
        await page.locator('iframe').nth(i).focus()
        await page.keyboard.down(step.key)
        try { if (step.holdMs) await page.waitForTimeout(step.holdMs) }
        finally { await page.keyboard.up(step.key) }
      }
    }
  }
}

function findingsFor(seats,plan,network,elapsedMs) {
  const findings = []
  const add = (code,message) => findings.push({code,message})
  if (!seats.some(s=>s.sent) || !seats.some(s=>s.receivedInWindow))
    add('NO_TRAFFIC','采样中未观察到完整收发。检查开始条件、操作计划和采样时间，不能判定同步成功。')
  if (seats.some(s=>s.peakDirectedHz>=160))
    add('RATE_RISK','按队友数展开后，状态峰值达到本机桌面中继每秒 160 条的连接预算，其他消息也会占用。请合并可替代的位置更新，保留关键事件。')
  if (seats.some(s=>s.maxQueueMs>=500))
    add('QUEUE_PRESSURE','模拟容量不足，出现至少 500 ms 额外等待。对照 wan，限制连续状态的频率，长帧后不要补发整串旧位置。')
  if (network.name==='long')
    add('INJECTED_DELAY','本档有意设置单程约两秒。输入和回执各走一次就约四秒，降低发包频率无法消除这部分等待。')
  if (elapsedMs<=2*(network.oneWayMs+network.jitterMs))
    add('SHORT_SAMPLE','采样时长可能不足一次往返。请延长 --seconds 后重测。')
  if (plan.meter && seats.some(s=>s.seat>=plan.meter.fromSeat && !s.ack))
    add('ACK_UNOBSERVED','至少一席未读到游戏确认数字。请检查 HUD 标签、是否已进入战斗以及采样时长。')
  if (seats.some(s=>s.ack?.maxMs>=1000))
    add('SLOW_ACK','游戏显示的确认峰值达到一秒。结合队长帧间隔、模拟排队和设定单程延迟排查，不能当作服务器 Ping。')
  const actions = seats.map(s=>s.hostActions).filter(Boolean)
  if (plan.expectHostActions && !actions.length)
    add('ACTION_UNOBSERVED','未看到队员向房主提交关键动作。检查操作计划和 actions 接线，房主本机操作不经过网络。')
  if (actions.some(a=>a.retries))
    add('ACTION_RETRY','发现同一关键动作重复发送。核对房主只结算一次，不要把重试次数当成额外操作。')
  if (actions.some(a=>a.rejected))
    add('ACTION_REJECTED','房主已明确拒绝部分动作。检查玩法条件、阶段和参数。')
  if (actions.some(a=>a.unconfirmed))
    add('ACTION_UNCONFIRMED','有关键动作在采样结束前未获明确及时的结果。延长采样，核对房主状态，避免直接用新序号重复结算。')
  const realtime = seats.map(s=>s.realtime).filter(Boolean)
  if (network.name==='loss')
    add('INJECTED_LOSS','人为丢弃每席首份含实时动作的输入和每第 11 条状态。丢弃数按发送席计，先核对重试和实际执行次数。')
  if (network.name==='hiccup') {
    const held=seats[1]?.incoming?.find(row=>row.fromSeat===1)?.held
    if (held) add('INJECTED_HOLD','第 1 席到第 2 席有 '+held+' 条状态遇到模拟停顿。对比其他方向和恢复后的操作，首次空档来自测试设置。')
    else add('HOLD_UNOBSERVED','停顿窗口未观察到第 1 席发给第 2 席的状态。请让首席在采样第 1 至 1.315 秒持续操作。')
  }
  if (plan.expectRealtime && !realtime.some(r=>r.requested))
    add('REALTIME_UNOBSERVED','未观察到队员提交实时动作。核对助手和操作计划，房主本地动作不计入网络耗时。')
  if (realtime.some(r=>r.missed || r.rejected))
    add('REALTIME_REFUSED','有动作未入队或被房主拒绝。检查暂停状态、输入频率、队列和玩法校验。')
  if (realtime.some(r=>r.retries))
    add('REALTIME_RETRY','动作序号重复发送。请核对真实执行次数并比较包量和字节数。')
  if (realtime.some(r=>r.unconfirmed))
    add('REALTIME_UNCONFIRMED','有实时动作尚未确认、结果未知或已超时。只统计成功样本会低估等待，请核对最终状态。')
  if (seats.some(s=>s.frameGapP95Ms>=100))
    add('SLOW_FRAMES','本机浏览器的动画帧间隔 P95 达到 100 ms。检查渲染负载或设备休眠，用更少席位对照。')
  return findings
}

async function trial(browser,preview,plan,seconds) {
  const {network,players,origins,url} = preview
  const allowed = new Set([new URL(url).origin,...origins])
  const context = await browser.newContext({serviceWorkers:'block',acceptDownloads:false,
    locale:plan.locale,
    viewport:{width:Math.max(1200,Math.min(players,3)*640),height:players>3 ? 1180 : 730}})
  let page, errors = 0, stage = '初始化'
  const result = {network,elapsedMs:0,seats:[],findings:[]}
  try {
    await context.route('**/*',route=>allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort())
    await context.routeWebSocket('**/*',socket=>socket.close())
    page = await context.newPage()
    page.on('pageerror',()=>errors++)
    page.setDefaultTimeout(12000)
    await page.goto(url)
    stage = '握手'
    await page.locator('body[data-phase="ready"],body[data-phase="error"]').waitFor()
    if (await page.locator('#start').isHidden()) throw Error()
    await page.click('#start')
    await page.locator('body[data-phase="playing"]').waitFor()
    const frames = Array.from({length:players},(_,i)=>page.frameLocator('[data-seat="'+(i+1)+'"] iframe'))
    stage = '开局操作'
    await perform(page,frames,plan.setup)
    stage = '采样'
    const probes = await Promise.all(frames.map((frame,i)=>frame.locator(':root').evaluateHandle(startProbe,
      plan.meter && i+1>=plan.meter.fromSeat ? plan.meter : null)))
    await page.evaluate(()=>window.eopNetworkReset())
    const start = performance.now()
    stage = '局内操作'
    await perform(page,frames,plan.actions)
    const remaining = seconds*1000 - (performance.now()-start)
    if (remaining>0) await page.waitForTimeout(remaining)
    stage = '读取结果'
    const stats = await page.evaluate(()=>({phase:document.body.dataset.phase,...window.eopNetworkReport()}))
    result.elapsedMs = stats.elapsedMs
    result.seats = stats.seats
    if (stats.phase!=='playing' || stats.seats.length!==players || errors) throw Error()
    const samples = await Promise.all(probes.map(probe=>probe.evaluate(finish=>finish())))
    for (const [i,s] of result.seats.entries()) Object.assign(s,samples[i])
    result.findings = findingsFor(result.seats,plan,network,result.elapsedMs)
    result.ok = true
  } catch {
    result.ok = false
    // Frames can disappear during setup or actions. Recover the final counters
    // from the lobby, never the browser exception or a game's error message.
    const last = await page?.evaluate(()=>window.eopNetworkReport?.()).catch(()=>null)
    if (last?.errorCode==='QUEUE_FULL') {
      result.elapsedMs = last.elapsedMs
      result.seats = last.seats
      result.findings.push({code:'QUEUE_FULL',message:'模拟发送队列满 256 条，测试中断。请降低连续状态频率并检查突发。'})
    } else result.findings.push({code:'RUN_FAILED',message:stage+'失败。请用相同档位手动预览，检查浏览器、资源、操作计划和提前退局。'})
  } finally { await context.close() }
  return result
}

export async function nettest(directory,options) {
  const files = await readExport(directory)
  const report = await verify(files)
  const {id,version,minPlayers,maxPlayers} = report.manifest
  const {profile,players=Math.max(minPlayers,2),seconds=10,scenario} = options
  if (!options.auto || !Number.isInteger(players) || players<Math.max(2,minPlayers) || players>Math.min(5,maxPlayers))
    throw Error('请仅对可信多人作品使用 --auto，--players 须符合清单且在 2 至 5 席之间。')
  if (profile!==undefined && !Object.hasOwn(profiles,profile)) throw Error('--profile 请选择 local、wan、queue、long、loss 或 hiccup。')
  if (!Number.isInteger(seconds) || seconds<3 || seconds>60) throw Error('--seconds 需为 3 到 60 的整数。')
  const plan = await readPlan(scenario,players)
  const runs = []
  const browser = await launch()
  try {
    for (const name of profile ? [profile] : ['local','wan','queue','long']) {
      const preview = await serveSnapshot(files,report,{...options,players,profile:name,deferHold:name==='hiccup'||undefined})
      try { runs.push(await trial(browser,preview,plan,seconds)) }
      finally { await preview.close() }
    }
  } finally { await browser.close() }
  const notes = [
    '仅模拟本机 EOP 状态转发。完成采样不代表战斗结果一致、实际公网可玩或已通过审核。',
    '排队值为模拟限速额外安排的等待。游戏确认峰值来自作品界面，未配置或未读到时为空。',
    '收包包含采样前已发出的状态。receivedInWindow 只统计本轮采样期间发出并送达的部分。不能用发收差推算丢包。',
    'incoming 按来源席配对连续状态。交付间隔与同一对消息的发送间隔对照，均在模拟大厅计时。静止降频会拉长间隔，不代表网络往返。'
  ]
  if (plan.expectHostActions || runs.some(r=>r.seats.some(s=>s.hostActions)))
    notes.push('关键动作按队员首发至模拟大厅转交房主回执统计，含排队和游戏处理。与游戏界面读数分开，两者都不代表纯网络往返。仍需核实最终结算。')
  if (plan.expectRealtime || runs.some(r=>r.seats.some(s=>s.realtime)))
    notes.push('实时动作 P50/P95 按队员调用 act 到收到房主已执行结果的原始样本计算。slowestApplied 只拆分同一次最慢成功动作，重试或缺明细时保留总耗时。剩余时间含转交和调度，不能当作网络往返。另核对未入队、未确认与拒绝。')
  if (!scenario) notes.push('未提供操作计划，仅观察开局流量。选角或准备后才同步的游戏请提供 --scenario。')
  return {ok:runs.every(r=>r.ok),scope:'simulation',label:id+' v'+version,players,
    coverage:scenario?'scenario':'traffic-only',seconds,runs,notes}
}
