const $ = id => document.getElementById(id)
const labels = {loading:'正在连接', ready:'已就绪', playing:'体验中', paused:'聊天中', returned:'已返回', error:'连接中断'}
const stage = $('stage')
let world, run
let lastReport
// One simulated account and game per page. Re-entry keeps the slot, reload clears it.
let slot = {revision:0, data:null}

function rotate(horizontal) {
  stage.classList.toggle('landscape', horizontal)
  $('rotate').textContent = horizontal ? '切换竖屏' : '切换横屏'
}
$('rotate').onclick = () => rotate(!stage.classList.contains('landscape'))

function phase(value, result = '') {
  const playing = value === 'playing' || value === 'paused'
  const team = world?.players > 1
  document.body.dataset.phase = value
  $('status').textContent = labels[value]
  $('result').textContent = result
  $('welcome').hidden = playing
  $('leave').hidden = !playing
  $('rotate').hidden = !playing || !world?.mobile
  $('chat').hidden = team || !playing
  $('start').hidden = value !== 'ready'
  $('retry').hidden = value !== 'returned' && value !== 'error'
  $('retry').textContent = value === 'error' ? '重新连接' : '重新体验'
  $('hint').classList.remove('notice')
  const shortcut = world?.menu ? '游戏内 Esc 打开设置，确认后回厅。' : team ? 'Esc 整队返回。' : 'Esc 返回。'
  $('hint').textContent = !playing ? '仅预览可信作品。使用本机模拟身份，不连接真实大厅。' :
    team ? '点选任一游戏操作。Enter 只暂停本席输入。'+shortcut+'发、收为状态消息计数。' :
    '回车切换聊天。'+shortcut+'作品内的退出按钮可验证回程。'
  $('join').hidden = true
}

function stop(result, error = false, errorCode) {
  clearInterval(run?.timer)
  if (run?.networkTimer) {
    lastReport = networkReport()
    if (errorCode) lastReport.errorCode = errorCode
    clearInterval(run.networkTimer)
    for (const seat of run.seats) {
      if (!seat.link) continue
      clearTimeout(seat.link.timer)
      seat.link.queue.length = 0
    }
    displayNetwork()
  }
  run = null
  stage.replaceChildren()
  phase(error ? 'error' : 'returned', result)
  $('retry').focus()
}

function rosterView() {
  const {seats, pending} = run
  if (world.players === 1) return
  $('status').textContent = pending ? '补位中' : seats.length + ' 席体验中'
  $('join').hidden = !world.lateJoin || (!pending && seats.length >= world.origins.length)
  $('join').textContent = pending ? '取消补位' : '加入第 ' + (seats.length+1) + ' 席'
}

function failure(seat, reason, errorCode) {
  if (!run?.seats.includes(seat)) return
  const notice = seat.player.name + ' · ' + reason
  if (seat !== run.pending) return stop(notice, true, errorCode)
  // The joining seat has no identity in the current roster until it is ready.
  run.seats.pop()
  run.pending = null
  seat.panel.remove()
  rosterView()
  $('hint').classList.add('notice')
  $('hint').textContent = notice + ' 原队继续体验，可重新加入。'
}

function addSeat(late = false) {
  const index = run.seats.length
  const name = world.players === 1 ? '试游旅人' : '旅人 ' + (index+1)
  const panel = $('seat').content.firstElementChild.cloneNode(true)
  const frame = panel.querySelector('iframe')
  const draft = panel.querySelector('input')
  const composer = panel.querySelector('.composer')
  const button = world.players === 1 ? $('chat') : panel.querySelector('.chat')
  const seat = {
    panel, frame, draft, composer, button, traffic:panel.querySelector('.traffic'),
    origin:world.origins[index], token:crypto.randomUUID(), player:{id:crypto.randomUUID(), name},
    last:performance.now(), sent:0, received:0, paused:false
  }
  run.seats.push(seat)
  if (late) run.pending = seat
  if (world.players === 1) {
    panel.querySelector('.tools').remove()
    composer.id = 'composer'
    draft.id = 'draft'
  }
  panel.dataset.seat = index+1
  panel.querySelector('b')?.append(name)
  seat.traffic.textContent = '连接中…'
  button.textContent = '模拟聊天'
  button.onclick = () => chat(seat, !seat.paused)
  draft.onkeydown = event => {
    if (!event.isComposing && !event.repeat && (event.key === 'Enter' || event.key === 'Escape')) {
      event.preventDefault()
      chat(seat, false)
    }
  }
  frame.id = index === 0 ? 'game' : 'game-' + (index+1)
  if (world.mobile) frame.setAttribute('sandbox', 'allow-scripts')
  frame.title = world.name + ' · ' + name
  frame.onerror = () => failure(seat, '作品载入失败，请确认本机预览服务仍在运行。')
  frame.src = seat.origin + '/index.html#eop=' + seat.token
  stage.append(panel)
}

function checkConnections() {
  const now = performance.now()
  for (const seat of run.seats) {
    if (document.hidden) seat.last = now
    const elapsed = now - seat.last
    if (elapsed > (seat.ready ? 16000 : 85000)) {
      return failure(seat, seat.ready ? '作品心跳中断，请检查浏览器控制台。' : '未能连接，请检查入口脚本和 Beyrealm.connect。')
    }
    if (!seat.ready && elapsed > 5000) {
      $(run.started ? 'hint' : 'result').textContent = seat.player.name + ' 正在等待握手，请确认作品调用了 Beyrealm.connect。'
    }
  }
}

// This selector only previews author-supplied display fields. Frames choose
// independently, including when players in the same session disagree.
const language = $('display-language')
function showDetails() {
  const info = world.display?.[language.value] || world
  $('details').lang = world.display ? language.value : ''
  $('name').textContent = info.name
  $('description').textContent = info.description
  const list = $('instructions')
  list.replaceChildren()
  function add(label,value) {
    if (!value) return
    const term = document.createElement('dt'), detail = document.createElement('dd')
    term.textContent = label
    detail.textContent = value
    list.append(term,detail)
  }
  add(language.value === 'en' ? 'Controls' : '操作',info.controls)
  add(language.value === 'en' ? 'Solo tip' : '单人提示',info.soloHint)
  for (const [stage,hint] of Object.entries(info.hints || {})) add(stage,hint)
  list.hidden = !list.childElementCount
}
language.onchange = showDetails

async function connect() {
  lastReport = null
  $('network').hidden = true
  phase('loading', '等待作品与大厅连接…')
  try {
    const response = await fetch('/session.json')
    if (!response.ok) throw Error()
    world = await response.json()
  } catch {
    stop('未能读取作品资料，请确认本机预览服务仍在运行。', true)
    return
  }
  $('version').textContent = 'WEB  /  v' + world.version + '  ·  ' + world.players + ' 席'
  if (world.mobile || (world.webPlay && world.players === 1)) {
    const w = world.webPlay
    $('device').hidden = false
    $('device').textContent = (world.mobile ? '手机视口模拟 · ' : '') +
      (!w ? '未声明官网单人游玩' : (w.touch ? '触屏 · ' : '未声明触屏 · ') +
       {any:'横竖屏',landscape:'横屏',portrait:'竖屏'}[w.orientation]) +
      (w?.cloudSave ? ' · 存档仅在此页模拟，刷新即清空' : '')
  }
  if (world.mobile && !stage.classList.contains('phone')) {
    stage.classList.add('phone')
    rotate(world.webPlay?.orientation === 'landscape')
  }
  if (world.display && $('language-choice').hidden) {
    const first = navigator.languages.find(tag => /^(zh|en)(-|$)/i.test(tag))
    language.value = first ? (/^en/i.test(first) ? 'en' : 'zh-CN') : Object.keys(world.display)[0]
  }
  $('language-choice').hidden = !world.display
  showDetails()
  $('start').textContent = world.players === 1 ? '开始体验' : world.players + ' 席一起开始'
  stage.classList.toggle('team', world.players > 1)
  if (world.network) {
    const {oneWayMs, jitterMs, limitHz, holdAfterMs, holdMs} = world.network
    $('conditions').textContent = '本机模拟 · 非公网 · 单向 ' + oneWayMs + (jitterMs ? ' ± ' + jitterMs : '') +
      ' ms' + (limitHz ? ' · 每席限 ' + limitHz + ' 条/秒' : '') +
      (world.network.dropEvery ? ' · 模拟丢包（首份实时动作及每第 11 条）' : '') +
      (holdMs ? ' · 采样开始 ' + holdAfterMs + ' ms 后，1→2 席暂停交付 ' + holdMs + ' ms，再按序补齐' : '')
    $('network').hidden = false
    $('queue').textContent = ''
    window.eopNetworkReport = networkReport
    window.eopNetworkReset = resetNetwork
  }
  run = {id:crypto.randomUUID(), seats:[], timer:setInterval(checkConnections, 1000)}
  for (let i = 0; i < world.players; i++) addSeat()
}

function send(seat, message) {
  // An opaque sandbox cannot be addressed by origin. Only reply to this
  // preview's frame. No account, credentials or real saves exist here.
  seat.frame.contentWindow.postMessage({token:seat.token, message}, world.mobile ? '*' : seat.origin)
}

function cloudSave(seat, message) {
  const {op, requestId, revision, data} = message
  if (!Number.isSafeInteger(requestId) || requestId <= 0) return
  const reply = error => send(seat, {type:'cloudSaveResult', requestId,
    ...error ? {ok:false,error} : {ok:true,...slot}})
  if (!world.webPlay?.cloudSave || run.seats.length !== 1) return reply('unavailable')
  if (op === 'load') return reply()
  if (op !== 'save' || !Number.isSafeInteger(revision) || revision < 0 ||
      !data || Object.getPrototypeOf(data) !== Object.prototype) return reply('invalid')
  let json
  try {
    json = JSON.stringify(data, (_, value) => {
      if (value === undefined || (typeof value === 'number' && !Number.isFinite(value))) throw TypeError()
      return value
    })
  } catch { return reply('invalid') }
  if (json.length > 16384 || encoder.encode(json).length > 16384) return reply('limit')
  if (slot.revision !== revision) return reply('conflict')
  slot = {revision:revision+1, data:JSON.parse(json)}
  reply()
}

function counts(seat) {
  if (seat.paused) seat.traffic.textContent = '聊天中'
  else seat.traffic.textContent = '发 ' + seat.sent + ' · 收 ' + seat.received
}

function chat(seat, paused) {
  if (!seat.started || paused === seat.paused) return
  seat.paused = paused
  send(seat, {type:'suspend', value:paused})
  seat.panel.dataset.paused = paused
  seat.composer.hidden = !paused
  seat.button.textContent = paused ? '恢复游戏' : '模拟聊天'
  counts(seat)
  if (world.players === 1) phase(paused ? 'paused' : 'playing')
  if (paused) seat.draft.focus()
  else {
    seat.draft.value = ''
    seat.frame.focus()
  }
}

function enter() {
  if (!run || !run.seats.every(seat => seat.ready) || (run.started && !run.pending)) return
  const players = run.seats.map(seat => seat.player)
  const late = run.pending
  const now = performance.now()
  if (world.network && !late) {
    run.measuredAt = now
    // Automatic scenarios can spend seconds in setup. Inject once the
    // measurement starts, without delaying the lobby or character selection.
    if (world.network.holdMs && !world.deferHold) run.holdAt = now + world.network.holdAfterMs
    run.networkTimer = setInterval(displayNetwork, 250)
  }
  run.started = true
  run.pending = null
  phase('playing')
  rosterView()
  // Queue all start/roster messages before any replies can be relayed.
  for (const seat of run.seats) {
    if (world.network && !seat.started) {
      seat.link = {queue:[], next:0, turn:0, timer:null, held:0}
      startSample(seat, now)
    }
    const session = {id:run.id, selfId:seat.player.id, players}
    send(seat, {type:seat.started ? 'roster' : 'start', session})
    seat.started = true
    seat.frame.inert = false
    seat.button.disabled = false
    counts(seat)
  }
  // A newly appended, cross-origin game cannot reliably take focus on its
  // own. The lobby selects its frame before the posted start is delivered.
  const target = late || run.seats[0]
  target.frame.focus()
}

// Sampling and transport have separate lifetimes. Resetting after lobby/setup
// traffic must not cancel a command already sent or make an occupied link free.
function startSample(seat, now) {
  seat.sent = seat.received = 0
  seat.stats = {
    // A send and a reset can share a clock tick. Tag queued packets by sample.
    sample:Symbol(), initialPending:seat.link.queue.length, receivedInWindow:0,
    since:now, bytes:0, maxBytes:0, maxGapMs:0, maxReceiveGapMs:0, dropped:0,
    recent:[], directed:0, peakHz:0, peakDirectedHz:0, incoming:new Map(),
    peakPending:seat.link.queue.length, maxQueueMs:0, waits:new Map()
  }
}

function resetNetwork() {
  if (!run?.started) return
  run.measuredAt = performance.now()
  if (world.network.holdMs) run.holdAt = run.measuredAt + world.network.holdAfterMs
  for (const seat of run.seats) if (seat.started) {
    startSample(seat, run.measuredAt)
    counts(seat)
  }
  displayNetwork()
}

function record(seat, now, bytes, recipients, waitMs) {
  const s = seat.stats
  s.bytes += bytes
  s.maxBytes = Math.max(s.maxBytes, bytes)
  if (s.sentAt !== undefined) s.maxGapMs = Math.max(s.maxGapMs, Math.round(now - s.sentAt))
  s.sentAt = now
  while (s.recent.length && s.recent[0].at <= now - 1000) s.directed -= s.recent.shift().recipients
  s.recent.push({at:now, recipients})
  s.directed += recipients
  s.peakHz = Math.max(s.peakHz, s.recent.length)
  s.peakDirectedHz = Math.max(s.peakDirectedHz, s.directed)
  // Histogram of planned capacity waits includes packets still on the wire.
  s.maxQueueMs = Math.max(s.maxQueueMs, waitMs)
  s.waits.set(waitMs, (s.waits.get(waitMs) || 0) + 1)
}

// Only compare adjacent broadcasts from the same sender in this sample.
// The times are observed in the simulator, before the game handles the state.
function arrival(peer, seat) {
  const sources = peer.stats.incoming
  if (!sources.has(seat)) sources.set(seat, {
    report:{fromSeat:run.seats.indexOf(seat)+1, received:0, pairs:0, held:0,
      maxGapMs:null, sentGapMs:null, maxExtraMs:null, extraSentGapMs:null, extraReceiveGapMs:null}
  })
  return sources.get(seat)
}

function trackArrival(peer, seat, packet, now) {
  const path = arrival(peer, seat), r = path.report
  r.received++
  if (path.seq !== undefined && packet.seq === path.seq+1) {
    const sent = Math.round(packet.at-path.sent)
    const received = Math.round(now-path.received)
    const extra = Math.max(0, received-sent)
    r.pairs++
    if (r.maxGapMs === null || received > r.maxGapMs) {
      r.maxGapMs = received
      r.sentGapMs = sent
    }
    if (r.maxExtraMs === null || extra > r.maxExtraMs) {
      r.maxExtraMs = extra
      r.extraSentGapMs = sent
      r.extraReceiveGapMs = received
    }
  }
  path.seq = packet.seq
  path.sent = packet.at
  path.received = now
}

function networkReport() {
  if (!run?.started) return lastReport || {elapsedMs:0, seats:[]}
  const now = performance.now()
  const seats = run.seats.filter(item => item.started).map((item, index) => {
    const {sent, received, stats:s, link:{queue}} = item
    let rank = Math.ceil(sent * .95), p95QueueMs = 0
    for (const [ms, n] of [...s.waits].sort(([a],[b])=>a-b)) {
      rank -= n
      if (rank <= 0) { p95QueueMs = ms; break }
    }
    return {
      seat:index+1, sent, received, dropped:s.dropped, peakHz:s.peakHz, peakDirectedHz:s.peakDirectedHz,
      hostActions:s.actions ? {...s.actions} : null,
      incoming:run.seats.filter(p => p.started && p!==item).map(p => ({...arrival(item,p).report})),
      initialPending:s.initialPending, receivedInWindow:s.receivedInWindow,
      bytesPerSec:Math.round(s.bytes * 1000 / Math.max(1, now - s.since)), maxBytes:s.maxBytes,
      maxGapMs:s.maxGapMs, maxReceiveGapMs:s.maxReceiveGapMs,
      lastSendAgeMs:sent ? Math.round(now - s.sentAt) : null,
      peakPending:s.peakPending, pending:queue.length,
      oldestMs:queue.length ? Math.round(now - queue[0].at) : 0,
      maxQueueMs:s.maxQueueMs, p95QueueMs
    }
  })
  return {elapsedMs:Math.round(now - run.measuredAt), seats}
}

function displayNetwork() {
  let pending = 0, peak = 0, sender
  for (const [index, seat] of run.seats.entries()) {
    if (!seat.started) continue
    pending += seat.link.queue.length
    if (seat.stats.maxQueueMs > peak) { peak = seat.stats.maxQueueMs; sender = index+1 }
  }
  $('queue').classList.toggle('waiting', peak > 0)
  $('queue').textContent = '在途 ' + pending + ' · 排队峰值 ' + peak + ' ms' + (sender ? '（第 ' + sender + ' 席）' : '')
}

// Observe the optional helper's wire format without touching the game or its
// bridge. Each sender has at most one pending sequence. Never retain the body.
function trackRequest(seat, data, now) {
  if (seat === run.seats[0] || data.hostAction !== 'request' || data.run !== run.id ||
      !Number.isSafeInteger(data.seq) || data.seq <= 0 ||
      !data.body || typeof data.body !== 'object' || Array.isArray(data.body)) return
  const {link,stats:s} = seat
  // link survives a sample reset. A retry from setup isn't a new request.
  if (data.seq <= (link.lastAction || 0)) {
    if (data.seq === s.pendingAction?.seq) s.actions.retries++
    return
  }
  link.lastAction = data.seq
  s.pendingAction = {seq:data.seq, at:now}
  s.actions ??= {requested:0, retries:0, applied:0, rejected:0, unknown:0, late:0, unconfirmed:0, maxReplyMs:null}
  s.actions.requested++
  s.actions.unconfirmed++
}

function trackReply(seat, peer, data, now) {
  const s = peer.stats
  if (!s.pendingAction || seat !== run.seats[0] || data.hostAction !== 'ack' ||
      data.run !== run.id || data.to !== peer.player.id || data.seq !== s.pendingAction.seq ||
      !['applied','rejected','unknown'].includes(data.status)) return
  const elapsed = now - s.pendingAction.at
  s.pendingAction = null
  const a = s.actions
  a.maxReplyMs = Math.max(a.maxReplyMs ?? 0, Math.round(elapsed))
  // The helper stops waiting at 5600 ms. A late reply cannot prove that the
  // requesting game accepted it. Count duplicate replies only once.
  if (elapsed >= 5600) a.late++
  else {
    a[data.status]++
    if (data.status !== 'unknown') a.unconfirmed--
  }
}

function deliver(seat, peers, data, packet) {
  for (const peer of peers) {
    send(peer, {type:'state', sender:seat.player.id, data})
    peer.received++
    if (peer.stats) {
      const s = peer.stats, now = performance.now()
      if (packet.sample === seat.stats.sample) {
        s.receivedInWindow++
        trackArrival(peer, seat, packet, now)
        trackReply(seat, peer, data, now)
      }
      if (s.receivedAt !== undefined) s.maxReceiveGapMs = Math.max(s.maxReceiveGapMs, Math.round(now - s.receivedAt))
      s.receivedAt = now
    }
    counts(peer)
  }
}

// One FIFO and one timer per sender. A held prefix has already gone to all
// peers except seat 2. Keep counting it against the same 256-packet budget.
function drain(session, seat) {
  if (run !== session) return
  const link = seat.link
  while (link.queue.length) {
    const now = performance.now()
    const first = link.queue[0], next = link.queue[link.held]
    if (link.held && first.resume <= now) {
      link.held--
      link.queue.shift()
      deliver(seat, first.peers, JSON.parse(first.json), first)
    } else if (next && next.due <= now) {
      const peers = next.peers
      if (link.held || next.resume > now) {
        // A measurement reset leaves the old delivery deadline in force.
        const target = run.seats[1]
        next.resume ??= first.resume
        next.peers = [target]
        link.held++
        if (next.sample === seat.stats.sample) arrival(target,seat).report.held++
        if (peers.length > 1) deliver(seat, peers.filter(p=>p!==target), JSON.parse(next.json), next)
      } else {
        link.queue.shift()
        deliver(seat, peers, JSON.parse(next.json), next)
      }
    } else {
      link.wakeAt = Math.min(next?.due ?? Infinity, link.held ? first.resume : Infinity)
      link.timer = setTimeout(() => drain(session, seat), Math.ceil(link.wakeAt-now))
      return
    }
  }
  link.timer = null
}

const jitter = [0, -.5, .75, -1, .25, 1, -.75, -.25, .5]
const encoder = new TextEncoder()
function relay(seat, data) {
  if (!data || Object.getPrototypeOf(data) !== Object.prototype) return
  let json, bytes
  try {
    json = JSON.stringify(data)
    if (json.length > 1024) return
    bytes = encoder.encode(json).length
    if (bytes > 1024) return
  } catch { return }
  // New arrivals get a fresh roster and snapshots from the game. They must
  // never receive a pre-join packet just because it was held in the queue.
  const peers = run.seats.filter(peer => peer !== seat && peer.started)
  const link = seat.link
  if (link?.queue.length >= 256) return failure(seat, '模拟发送队列已满（256 条），请降低发送频率或减小突发量。', 'QUEUE_FULL')
  seat.sent++
  counts(seat)
  if (!link) return deliver(seat, peers, data)
  const {oneWayMs, jitterMs, limitHz} = world.network
  const now = performance.now()
  const departure = Math.max(now, link.next)
  link.next = departure + (limitHz ? 1000 / limitHz : 0)
  const transit = Math.max(0, oneWayMs + jitterMs * jitter[link.turn++ % jitter.length])
  const due = Math.max(departure + transit, link.queue.at(-1)?.due || 0)
  record(seat, now, bytes, peers.length, Math.round(departure - now))
  trackRequest(seat, data, now)
  const {dropEvery} = world.network
  if (dropEvery) {
    const first = !seat.stats.lostAction && data.rt === 'input' && Array.isArray(data.commands) &&
      data.commands.some(c => Array.isArray(c) && c[1] === 'a')
    if (first) seat.stats.lostAction = true
    if (first || seat.sent % dropEvery === 0) { seat.stats.dropped++; return }
  }
  const packet = {at:now, due, peers, json, sample:seat.stats.sample, seq:seat.sent}
  if (run.holdAt !== undefined && seat === run.seats[0]) {
    const end = run.holdAt + world.network.holdMs
    if (due >= run.holdAt && due < end) packet.resume = end
  }
  if (!packet.resume && due <= now && !link.queue.length) return deliver(seat, peers, data, packet)
  link.queue.push(packet)
  seat.stats.peakPending = Math.max(seat.stats.peakPending, link.queue.length)
  if (link.timer === null || due < link.wakeAt) {
    clearTimeout(link.timer)
    drain(run, seat)
  }
}

$('start').onclick = enter
$('retry').onclick = connect
$('leave').onclick = () => stop('你从模拟大厅结束了体验。')
$('join').onclick = () => {
  if (!run?.started || !world.lateJoin) return
  if (run.pending) return failure(run.pending, '已取消补位。')
  if (run.seats.length >= world.origins.length) return
  addSeat(true)
  rosterView()
}
window.addEventListener('keydown', event => {
  if (!run?.started || event.defaultPrevented || event.isComposing || event.repeat) return
  if (event.key === 'Escape') {
    if (world.players === 1 && run.seats[0].paused) chat(run.seats[0], false)
    else if (!world.menu) stop('已通过 Esc 返回模拟大厅。')
  }
})

window.addEventListener('message', event => {
  const seat = run?.seats.find(s => event.origin === (world.mobile ? 'null' : s.origin) &&
    event.source === s.frame.contentWindow && event.data?.token === s.token)
  if (!seat) return
  const message = event.data.message
  if (!message || typeof message !== 'object') return
  if (message.type === 'error') return failure(seat, '作品未正常运行，请检查浏览器控制台和资源路径。')
  if (message.type === 'hello' && !seat.negotiated) {
    if (!Array.isArray(message.versions) || !message.versions.includes('2.0') ||
        !Array.isArray(message.optional) || (world.lateJoin && !message.optional.includes('lateJoin'))) {
      return failure(seat, '协议版本或中途加入能力与作品清单不匹配。')
    }
    seat.negotiated = true
    send(seat, {type:'welcome', protocol:'2.0', capabilities:{lateJoin:world.lateJoin}})
  }
  if (message.type === 'ready' && !seat.ready) {
    if (!seat.negotiated) return failure(seat, '作品未完成 EOP 2.0 版本协商。')
    seat.ready = true
    seat.last = performance.now()
    if (seat === run.pending) return enter()
    const ready = run.seats.filter(s => s.ready).length
    if (ready < world.players) {
      $('result').textContent = '已有 ' + ready + ' / ' + world.players + ' 席就绪…'
      return
    }
    phase('ready', world.players === 1 ? '已收到就绪信号，可以开始体验。' :
      '各席已就绪。任意一席退出，整队将返回模拟大厅。')
    $('start').focus()
  }
  if (message.type === 'heartbeat' && seat.ready) seat.last = performance.now()
  if (!seat.started) return
  if (message.type === 'cloudSave') return cloudSave(seat, message)
  if (message.type === 'state' && world.players > 1) relay(seat, message.data)
  if (message.type === 'chat') chat(seat, true)
  if (message.type === 'focus') chat(seat, false)
  if (message.type === 'finish') stop(seat.player.name + ' 已发送 finish，成功返回模拟大厅。')
  if (message.type === 'back') stop('已通过 Esc 返回模拟大厅。')
})
connect()
