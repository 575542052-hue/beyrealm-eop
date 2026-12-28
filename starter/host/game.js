'use strict'

const bridge = window.Beyrealm
const el = id => document.getElementById(id)
const tr = (zh,en) => window.EopI18n?.lang === 'en' ? en : zh
const tap = el('tap'), exit = el('exit'), goal = el('progress').max
let bells = 0, actions, timer, paused = false, waiting = false, closed = false
let lastResult, failed = false, menuOpen = false

// Keep the result, so switching language never resubmits a ring.
function message(result) {
  if (waiting) return tr('等待房主确认…','Waiting for the host…')
  if (!result) return ''
  if (result.status === 'applied') {
    if (actions.isHost) return tr('本机已计数','Counted locally')
    return tr('确认 ','Confirmed ') + result.elapsedMs + ' ms' +
      tr(' · 发送 ' + result.attempts + ' 次',' · Attempts ' + result.attempts)
  }
  return result.status === 'rejected' ? tr('房主未接受本次敲钟。','The host declined this ring.') :
    tr('本次结果未确认，请核对全队次数。','Unconfirmed. Check the team count.')
}

function draw() {
  window.EopMenu?.refresh()
  exit.textContent = bridge ? tr('返回大厅','Lobby') : tr('重新挑战','Restart')
  if (!actions) {
    el('role').textContent = tr('等待队友…','Waiting for teammates…')
    el('status').textContent = failed ? tr('连接失败，请返回大厅后重试。','Connection failed. Return to the lobby and retry.') :
      tr('等所有人准备好再敲钟。','Wait until everyone is ready.')
    return
  }
  el('role').textContent = !bridge ? tr('独自挑战','Solo') : actions.isHost ?
    tr('你是房主，负责计数','You are the host. You count the rings.') : tr('队员 · 由房主计数','Teammate · The host counts the rings.')
  tap.disabled = menuOpen || paused || waiting || closed || bells >= goal
  exit.disabled = menuOpen || paused || closed
  el('progress').value = bells
  el('score').textContent = bells + ' / ' + goal
  el('status').textContent = paused ? tr('聊天中，队友仍可继续。','Chat open. Your team can keep playing.') :
    bells === goal ? tr('晨钟响彻山谷，接力完成！','The bells echo through the valley. You did it!') :
    tr('点击敲钟或按空格，大家一起敲满八次。','Tap Ring or press Space. Reach eight rings together.')
  const text = message(lastResult)
  if (el('meter').textContent !== text) el('meter').textContent = text
}

// Exactly one synchronous decision for each new player/sequence pair.
function decide(playerId, body) {
  if (body.action !== 'ring' || bells >= goal) return false
  bells++
  draw()
  return true
}

function start(session) {
  actions = createHostActions(session, data => bridge.send(data), decide)
  // Only the host publishes the full monotonic count. This also repairs
  // missed snapshots and lets new players see existing progress.
  if (actions.isHost && bridge) {
    const sync = createSnapshotSender(() => ({bells}), data => bridge.send(data), 200)
    let last = -1, next = 0
    timer = setInterval(() => {
      const now = performance.now()
      if ((bells !== last || now >= next) && sync(now)) {
        last = bells
        next = now + 1000
      }
    }, 50)
  }
  draw()
}

function receive(message) {
  if (closed) return
  if (message.type === 'start') return start(message.session)
  // A local menu or chat must not pause the host or incoming state.
  if (!actions || actions.receive(message)) return
  if (message.type === 'suspend') {
    paused = message.value
    if (paused) window.EopMenu?.close()
    draw()
  }
  if (message.type === 'state' && message.sender === actions.hostId) {
    const value = message.data.bells
    if (Number.isInteger(value) && value > bells && value <= goal) {
      bells = value
      draw()
    }
  }
}

tap.onclick = async () => {
  if (tap.disabled) return
  waiting = true
  draw()
  const result = await actions.submit({action:'ring'})
  if (closed) return
  waiting = false
  lastResult = result
  draw()
}
function stop() {
  closed = true
  clearInterval(timer)
  actions?.close()
}
exit.onclick = () => {
  if (exit.disabled) return
  if (!bridge) {
    bells = 0
    lastResult = null
    return draw()
  }
  stop()
  draw()
  bridge.finish()
}
addEventListener('pagehide', stop)
addEventListener('eop-languagechange', draw)
addEventListener('keydown', event => {
  if (menuOpen || event.code !== 'Space' || event.target === exit ||
      event.target?.id === 'eop-menu' || event.target?.id === 'eop-language' ||
      event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return
  event.preventDefault()
  if (!event.repeat) tap.click()
})
window.EopMenu?.mount({
  canOpen: () => !!actions && !paused && !closed,
  onChange(open) {
    menuOpen = open
    draw()
  },
  onFinish: () => exit.click(),
  help: ['点击敲钟或按空格，合力敲满八次。','Tap Ring or press Space. Reach eight rings together.'],
  team: true
})
if (bridge) {
  failed = !bridge.connect({versions:['2.0'], optional:['lateJoin']}, receive)
  draw()
} else {
  start({id:'standalone', selfId:'solo', players:[{id:'solo'}]})
}
