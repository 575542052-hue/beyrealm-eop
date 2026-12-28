'use strict'

// Goal: bring the dotted ring near each of the six dark lights and press Space.
// Only the host runs the rules. Peers may preview their own boat, never a score.
const bridge = window.Beyrealm
const el = id => document.getElementById(id)
const tr = (zh,en) => window.EopI18n?.lang === 'en' ? en : zh
const pad = [...document.querySelectorAll('.pad button')]
const keys = new Set(), pointers = new Map()
const directions = {ArrowLeft:'left', KeyA:'left', ArrowRight:'right', KeyD:'right',
  ArrowUp:'up', KeyW:'up', ArrowDown:'down', KeyS:'down'}
const lights = [[142,102],[360,102],[578,102],[142,296],[360,296],[578,296]]
const radius = 99, goal = (1 << lights.length) - 1
const speed = 175
const colors = ['#9bf0da','#ffae91','#d5baff']
let controls, publish, timer, me, boats, mine, desired, queued, lit, revision, waiting, answer, paused, closed, stalled
let lightsAtRequest, awaitingSnapshot, views, failed = false, menuOpen = false

// All SVG comes from fixed template data. Never insert player text or packets.
el('lights').innerHTML = lights.map(([x,y]) => `
  <g transform="translate(${x} ${y})">
    <circle class="glow" r="58" fill="url(#aura)"/>
    <ellipse cy="24" rx="28" ry="6" fill="none" stroke="currentColor" opacity=".45"/>
    <circle r="24" fill="#103c50" stroke="currentColor" stroke-width="2"/>
    <use href="#star" fill="none" stroke="currentColor" stroke-width="2"/>
  </g>`).join('')

function render() {
  window.EopMenu?.refresh()
  el('exit').textContent = bridge ? tr('返回大厅','Lobby') : tr('重新挑战','Restart')
  el('pause').textContent = paused ? tr('继续','Resume') : tr('暂停','Pause')
  if (!controls) {
    el('status').textContent = failed ? tr('连接失败，请返回大厅后重试。','Connection failed. Return to the lobby and retry.') :
      tr('等待大厅开始…','Waiting for the lobby to start…')
    return
  }
  el('self-label').textContent = tr('我','Me')
  const done = lit === goal, blocked = done || menuOpen || paused || closed || stalled
  const count = lights.filter((_,i) => lit & (1 << i)).length
  el('score').textContent = '✦ ' + count + ' / ' + lights.length
  lights.forEach((_,i) => el('lights').children[i].toggleAttribute('data-lit',!!(lit & (1 << i))))
  el('status').textContent = paused ? (bridge ? tr('聊天中 · 队友仍可继续','Chat open · Your team can keep playing') : tr('已暂停','Paused')) :
    stalled ? tr('输入超时，请回厅后重进','Input timed out. Rejoin from the lobby.') :
    done ? tr('六灯齐明，航程完成！','All six lamps are lit. Voyage complete!') :
    tr('让暗灯进入虚线圈，点亮最近的一盏','Light the nearest dark lamp inside your ring')
  for (const button of pad) button.disabled = blocked
  el('pulse').disabled = blocked || waiting || awaitingSnapshot
  el('exit').disabled = menuOpen || closed || (paused && !!bridge)
  el('pause').disabled = menuOpen || done
  showMeter()
}

function actionText() {
  if (waiting) return tr('等待房主确认…','Waiting for the host…')
  if (!answer) return tr('等你点灯','Ready to light')
  if (answer.status === 'unsent') return tr('动作未发送，请稍后重试','Not sent. Try again shortly.')
  if (answer.status === 'rejected') return tr('未点亮，请靠近暗灯','Move closer to a dark lamp')
  if (answer.status !== 'applied') return tr('结果未确认，请核对灯数','Unconfirmed. Check the count.')
  if (controls.isHost) return tr('本机已点亮','Lit locally')
  return tr('确认 ','Confirmed ') + answer.elapsedMs + ' ms' +
    (awaitingSnapshot ? tr(' · 等待灯数更新',' · Waiting for count') : '')
}

function showMeter() {
  const {retries, unresolved} = controls.stats()
  const label = !bridge ? tr('独自领航','Solo') : controls.isHost ? tr('房主','Host') : tr('队员 ','Player ') + (me+1)
  const value = label + ' · ' + actionText() + (controls.isHost ? '' :
    tr(' · 重试 ',' · Retries ') + retries + tr(' · 未确认 ',' · Unconfirmed ') + unresolved)
  if (el('meter').textContent !== value) el('meter').textContent = value
}

// Returning true for an action means the authoritative change already happened.
function apply(sender, command) {
  const boat = boats.find(b => b.id === sender)
  if (!boat || lit === goal) return false
  if (command.kind === 'move') {
    boat.dx = command.x
    boat.dy = command.y
    return true
  }
  if (command.kind !== 'action' || command.body?.action !== 'ignite') return false
  let best = -1, distance = radius
  lights.forEach(([x,y],i) => {
    const d = Math.hypot(boat.x-x,boat.y-y)
    if (!(lit & (1 << i)) && d <= distance) { best = i; distance = d }
  })
  if (best < 0) return false
  lit |= 1 << best
  render()
  return true
}

function onResult(result) {
  if (closed) return
  if (result.status === 'timeout') {
    stalled = true
    stopInput()
    render()
  }
  if (result.kind !== 'action') return
  waiting = false
  // An acknowledgement does not say which light changed. Only a validated
  // authoritative snapshot can change the peer's score.
  awaitingSnapshot = !controls.isHost && result.status === 'applied' && lit === lightsAtRequest
  answer = result
  render()
}

function snapshot() {
  const frame={tide:++revision,lit,xy:boats.map(b => [Math.round(b.x),Math.round(b.y)])}
  if (lit!==goal && boats.some(b=>b.dx || b.dy)) frame.dir=boats.map(b => [b.dx,b.dy])
  return frame
}

// Coalesce all changes made in one step. A normal position refresh must not
// delay a newly lit lamp. Both lanes have a ceiling even if send returns false.
function publisher(send,{idleRefreshMs=0}={}) {
  const change = createSnapshotSender(snapshot,broadcast,80)
  const refresh = createSnapshotSender(snapshot,broadcast,250)
  const urgent = [80,120,160,220], periodic = [250,375,550,850]
  let published = 0, lastChange = -Infinity, lastAttempt = -Infinity
  let previous = null, steadySince = 0
  const turned = () => previous && lit!==goal && boats.some((b,i) =>
    (previous.dir?.[i][0]??0)!==b.dx || (previous.dir?.[i][1]??0)!==b.dy)

  // Compare only the visible state, not the increasing revision. Keep
  // refreshing at the normal rate for at least 1.5 s after each change.
  function unchanged() {
    return previous?.lit === lit && !turned() && boats.every((b,i) =>
      previous.xy[i][0] === Math.round(b.x) && previous.xy[i][1] === Math.round(b.y))
  }
  function broadcast(frame) {
    if (send(frame) !== true) {
      previous = null
      return false
    }
    if (!unchanged()) steadySince = lastAttempt
    previous = frame
    return true
  }
  return () => {
    const now = performance.now(), level = controls.stats().level
    if (lit !== published) {
      if (now-lastChange < urgent[level]) return
      lastAttempt = lastChange = now
      if (change(now)) published = lit
    } else if (!level && turned() && now-lastAttempt >= 80) {
      // Coalesce turns and stops. Never consume the score's urgent slot.
      lastAttempt = now
      broadcast(snapshot())
    } else if (now-lastAttempt >= periodic[level]) {
      if (now-lastAttempt < idleRefreshMs && lastAttempt-steadySince >= 1500 && unchanged()) return
      lastAttempt = now
      refresh(now)
    }
  }
}

// Display only. This sample has constant sailing speed and no obstacles.
// Project at most one normal refresh plus one step. Never change a hitbox,
// extend a lease or infer a lamp from the displayed position.
const coastMs = 285
function projected(boat,now) {
  const point={x:boat.x,y:boat.y}
  if (boat.received!==undefined)
    steer(point,boat.dx,boat.dy,Math.min(coastMs,Math.max(0,now-boat.received))/1000)
  return point
}

function remoteView(boat,{blendMs=0}={}) {
  const shown = {x:boat.x,y:boat.y}
  let fromX=boat.x, fromY=boat.y, span=0, last=-Infinity
  return {
    target(x,y,now,continuous,moving) {
      // Start at the last drawn point, even when a snapshot arrives early.
      fromX=shown.x
      fromY=shown.y
      const distance=Math.hypot(x-fromX,y-fromY)
      const move=Math.hypot(x-boat.x,y-boat.y)
      // Keep a short display buffer before coasting. An immediate forward
      // projection would overshoot a stop that the host has not sent yet.
      const restarting=moving && !(boat.dx||boat.dy) && move<=speed*.12
      span=continuous && now>last && (now-last<=400 || restarting) && move>0 && Math.max(move,distance)<=speed*.4
        ? blendMs : 0
      last=now
    },
    pose(now) {
      const point=span ? projected(boat,Math.min(now,last+coastMs)-span) : boat
      const mix=span ? Math.min(1,(now-last)/span) : 1
      shown.x=fromX+(point.x-fromX)*mix
      shown.y=fromY+(point.y-fromY)*mix
      return shown
    }
  }
}

function align({tide, lit:mask, xy, dir}) {
  if (!Number.isSafeInteger(tide) || tide <= revision ||
      !Number.isInteger(mask) || mask < 0 || mask > goal || (mask & lit) !== lit ||
      !Array.isArray(xy) || xy.length !== boats.length ||
      !xy.every(p => Array.isArray(p) && p.length === 2 &&
        p.every(Number.isInteger) && p[0]>=30 && p[0]<=690 && p[1]>=38 && p[1]<=354)) return
  const moving=mask!==goal && Array.isArray(dir) && dir.length===boats.length &&
    dir.every(v=>Array.isArray(v) && v.length===2 && v.every(n=>Number.isFinite(n) && Math.abs(n)<=1))
  const now=performance.now(), continuous=tide===revision+1 && mask!==goal
  revision = tide
  boats.forEach((b,i) => {
    const [x,y]=xy[i]
    views[i]?.target(x,y,now,continuous,moving && (dir[i][0]||dir[i][1]))
    b.x=x
    b.y=y
    b.dx=moving ? dir[i][0] : 0
    b.dy=moving ? dir[i][1] : 0
    b.received=moving ? now : undefined
  })
  if (lit !== mask) { lit = mask; awaitingSnapshot = false; render() }
}

function steer(b, dx, dy, seconds) {
  const scale = speed * seconds / Math.max(1,Math.hypot(dx,dy))
  b.x = Math.max(30,Math.min(690,b.x + dx*scale))
  b.y = Math.max(38,Math.min(354,b.y + dy*scale))
}

function tick(seconds) {
  if (!bridge && (paused || menuOpen)) return
  sendDirection()
  // Keep taking remote inputs and sending snapshots during chat or settings.
  controls.step()
  if (controls.isHost) {
    if (lit !== goal) for (const b of boats) steer(b,b.dx,b.dy,seconds)
    publish?.()
  } else {
    const active = !menuOpen && !paused && !stalled && lit !== goal && (desired.x || desired.y)
    if (active) steer(mine,desired.x,desired.y,seconds)
    // On release, don't pull the player towards a stale moving snapshot.
    // Bound the wait even if the next packet never arrives.
    const b=boats[me], at=performance.now()
    if (active || !(b.dx||b.dy) || at-b.received>=coastMs) {
      const point=active ? projected(b,at) : b
      const correction = Math.min(1,seconds*(active ? 3 : 18))
      mine.x += (point.x-mine.x)*correction
      mine.y += (point.y-mine.y)*correction
    }
  }
  const now=performance.now()
  boats.forEach((boat,i) => {
    const b = i===me && !controls.isHost ? mine : views[i]?.pose(now) ?? boat
    boat.node.setAttribute('transform','translate('+Math.round(b.x)+' '+Math.round(b.y)+')')
  })
  if (waiting) showMeter()
}

function start(session) {
  lit = revision = 0
  paused = waiting = closed = stalled = awaitingSnapshot = false
  answer = null
  desired = queued = {x:0,y:0}
  me = session.players.findIndex(p => p.id === session.selfId)
  el('boats').innerHTML = session.players.map((_,i) => `
    <g data-seat="${i+1}">
      ${i===me ? '<circle r="99" fill="#defae8" fill-opacity=".05" stroke="#e6fff8" stroke-width="2" stroke-dasharray="6 6"/>' : ''}
      <ellipse rx="33" ry="6" cy="14" fill="#0b2937" opacity=".5"/>
      <path fill="${colors[i]}" d="M-30 -4L0 0L30 -4L16 13H-16Z"/>
      <path fill="#fff9e7" d="M-19 -1L1 -26L19 -1L0 5Z"/>
      <path fill="${colors[i]}" d="M1 -26L19 -1L0 5Z"/>
      <text ${i===me ? 'id="self-label"' : ''} text-anchor="middle" y="-29" fill="white" font-size="16" font-weight="bold">${i===me ? '' : 'P'+(i+1)}</text>
    </g>`).join('')
  boats = session.players.map((player,i) => ({id:player.id, x:lights[i][0], y:180, dx:0, dy:0, node:el('boats').children[i]}))
  mine = {x:boats[me].x, y:boats[me].y}
  const send = data => bridge?.send(data)
  controls = createRealtimeInputs(session,send,apply,{onResult,adaptiveRetry:true,timing:true,quickRecovery:true})
  // Set blendMs to 0 for immediate placement on the next draw.
  views = boats.map((b,i)=>controls.isHost || i===me ? null : remoteView(b,{blendMs:120}))
  // Set idleRefreshMs to 0 to keep the normal cadence while stationary.
  publish = controls.isHost && boats.length>1 ? publisher(send,{idleRefreshMs:1000}) : null
  render()
  tick(0)
  // The 30 Hz timer is a scheduling choice for this sample. Use elapsed
  // monotonic time for travel and cap large jumps after backgrounding.
  let last = performance.now()
  timer = setInterval(() => {
    const now = performance.now()
    tick(Math.min(.08,(now-last)/1000))
    last = now
  },1000/30)
}

function stopInput() {
  keys.clear()
  pointers.clear()
  for (const button of pad) button.removeAttribute('data-on')
  if (!controls || closed) return
  desired = {x:0,y:0}
  if (controls.stop()) queued = desired
  if (!bridge && (menuOpen || paused)) {
    // A local pause freezes ticks. Settle queued inputs through the stop
    // without sailing, or an earlier turn could move the boat on resume.
    for (let n = controls.stats().pending; n > 0; n--) controls.step()
  }
}

function receive(message) {
  if (closed) return
  if (message.type === 'start') return start(message.session)
  if (!controls) return
  if (message.type === 'suspend') {
    paused = message.value
    if (paused) window.EopMenu?.close()
    stopInput()
    render()
  }
  if (controls.receive(message)) return
  if (message.type === 'state' && !controls.isHost && message.sender === controls.hostId) align(message.data)
}

// A full input window can temporarily refuse a turn. Keep only the current
// intent and try again on the next tick, never replay a burst of old turns.
function sendDirection() {
  if (closed || stalled || menuOpen || paused || lit === goal ||
      (queued.x === desired.x && queued.y === desired.y)) return
  if (controls.move(desired.x,desired.y)) queued = desired
}

function move() {
  if (!controls || stalled || menuOpen || paused || closed || lit === goal) return
  const down = new Set([...pointers.values(),...[...keys].map(code => directions[code])])
  for (const button of pad) button.toggleAttribute('data-on',down.has(button.id))
  const x = Number(down.has('right')) - Number(down.has('left'))
  const y = Number(down.has('down')) - Number(down.has('up'))
  desired = {x,y}
  sendDirection()
}
for (const button of pad) {
  button.onpointerdown = event => {
    if (button.disabled || event.button !== 0) return
    button.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId,button.id)
    move()
  }
  button.onpointerup = button.onpointercancel = button.onlostpointercapture = event => {
    if (pointers.delete(event.pointerId)) move()
  }
}
addEventListener('keydown',event => {
  if (menuOpen || event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return
  if (event.code === 'Space' && ![el('exit'),el('pause'),el('eop-language'),el('eop-menu')].includes(event.target)) {
    event.preventDefault()
    if (!event.repeat) el('pulse').click()
  } else if (directions[event.code]) {
    event.preventDefault()
    if (event.repeat || !controls || paused || closed || lit === goal) return
    keys.add(event.code)
    move()
  }
})
addEventListener('keyup',event => { if (keys.delete(event.code)) move() })
addEventListener('blur',stopInput)
document.addEventListener('visibilitychange',() => { if (document.hidden) stopInput() })
el('pulse').onclick = () => {
  if (el('pulse').disabled) return
  lightsAtRequest = lit
  awaitingSnapshot = false
  waiting = !!controls.act({action:'ignite'})
  if (!waiting) answer = {status:'unsent'}
  render()
}
el('pause').onclick = () => {
  if (bridge || el('pause').disabled) return
  paused = !paused
  stopInput()
  render()
  el('canvas').focus()
}
function stop() {
  stopInput()
  closed = true
  clearInterval(timer)
  controls?.close()
}
const solo = {id:'solo', selfId:'p1', players:[{id:'p1'}]}
el('exit').onclick = () => {
  if (el('exit').disabled) return
  stop()
  if (bridge) { render(); bridge.finish() }
  else { start(solo); el('canvas').focus() }
}
addEventListener('pagehide',stop)
addEventListener('eop-languagechange',render)
window.EopMenu?.mount({
  canOpen: () => !!controls && !closed && !(bridge && paused),
  onChange(open) {
    menuOpen = open
    if (open) stopInput()
    render()
  },
  onFinish: () => el('exit').click(),
  help: ['方向键、WASD 或屏幕按钮移动。按空格或点灯按钮，点亮圈内最近的暗灯。',
    'Steer with the arrows, WASD or the pad. Press Space or tap Light to light the nearest dark lamp in your ring.'],
  team: true
})
if (bridge) {
  failed = !bridge.connect({versions:['2.0'],optional:[]},receive)
  render()
} else {
  el('pause').hidden = false
  start(solo)
}
