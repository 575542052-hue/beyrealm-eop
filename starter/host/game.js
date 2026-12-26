'use strict'

const bridge = window.Beyrealm
const el = id => document.getElementById(id)
const tap = el('tap'), exit = el('exit'), goal = el('progress').max
let bells = 0, actions, timer, paused = false, waiting = false, closed = false

function draw() {
  tap.disabled = paused || waiting || closed || bells >= goal
  exit.disabled = paused || closed
  el('progress').value = bells
  el('score').textContent = bells + ' / ' + goal
  el('status').textContent = paused ? '聊天中，队友仍可继续。' :
    bells === goal ? '晨钟响彻山谷，接力完成！' : '点击敲钟或按空格，大家一起敲满八次。'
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
  el('role').textContent = !bridge ? '独自挑战' : actions.isHost ? '你是房主，负责计数' : '队员 · 由房主计数'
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
  // Keep processing acknowledgements, roster additions and state during chat.
  if (!actions || actions.receive(message)) return
  if (message.type === 'suspend') {
    paused = message.value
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
  el('meter').textContent = '等待房主确认…'
  draw()
  const result = await actions.submit({action:'ring'})
  if (closed) return
  waiting = false
  el('meter').textContent = result.status === 'applied' ?
    (actions.isHost ? '本机已计数' : '确认 ' + result.elapsedMs + ' ms · 发送 ' + result.attempts + ' 次') :
    result.status === 'rejected' ? '房主未接受本次敲钟。' :
    '本次结果未确认，请核对全队次数。'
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
    el('meter').textContent = ''
    return draw()
  }
  stop()
  draw()
  bridge.finish()
}
addEventListener('pagehide', stop)
addEventListener('keydown', event => {
  if (event.code !== 'Space' || event.target === exit || event.altKey || event.metaKey ||
      event.ctrlKey || event.isComposing) return
  event.preventDefault()
  if (!event.repeat) tap.click()
})
if (bridge) {
  if (!bridge.connect({versions:['2.0'], optional:['lateJoin']}, receive))
    el('status').textContent = '连接失败，请返回大厅后重试。'
} else {
  exit.textContent = '重新挑战'
  start({id:'standalone', selfId:'solo', players:[{id:'solo'}]})
}
