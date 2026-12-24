const $ = id => document.getElementById(id)
const labels = {loading:'正在连接', ready:'已就绪', playing:'体验中', paused:'聊天中', returned:'已返回', error:'连接中断'}
let world, run

function phase(value, result = '') {
  const playing = value === 'playing' || value === 'paused'
  const paused = value === 'paused'
  document.body.dataset.phase = value
  $('status').textContent = labels[value]
  $('result').textContent = result
  $('welcome').hidden = playing
  $('chat').hidden = $('leave').hidden = !playing
  $('chat').textContent = paused ? '恢复游戏' : '模拟聊天'
  $('composer').hidden = !paused
  $('start').hidden = value !== 'ready'
  $('retry').hidden = value !== 'returned' && value !== 'error'
  $('retry').textContent = value === 'error' ? '重新连接' : '重新体验'
  $('hint').textContent = playing ? '回车切换聊天，Esc 返回。作品内的退出按钮可验证回程。' :
    '单人预览，使用模拟身份。仅打开自己信任的本机作品。'
  if (run) run.frame.inert = !playing
}

function stop(result, error = false) {
  clearInterval(run?.timer)
  run = null
  $('stage').replaceChildren()
  $('draft').value = ''
  phase(error ? 'error' : 'returned', result)
  $('retry').focus()
}

async function connect() {
  phase('loading', '等待作品与大厅连接…')
  try {
    const response = await fetch('/session.json')
    if (!response.ok) throw Error()
    world = await response.json()
  } catch {
    stop('未能读取作品资料，请确认本机预览服务仍在运行。', true)
    return
  }
  $('version').textContent = 'WEB  /  v' + world.version
  $('name').textContent = world.name
  $('description').textContent = world.description
  const frame = document.createElement('iframe')
  const token = crypto.randomUUID()
  frame.id = 'game'
  frame.title = world.name
  frame.inert = true
  frame.tabIndex = -1
  frame.referrerPolicy = 'origin'
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin')
  frame.setAttribute('allow', "microphone 'none'; camera 'none'")
  frame.onerror = () => {
    if (run?.frame === frame) stop('作品载入失败，请确认本机预览服务仍在运行。', true)
  }
  frame.src = world.origin + '/index.html#eop=' + token
  const current = run = {token, frame, last:performance.now()}
  $('stage').replaceChildren(frame)
  current.timer = setInterval(() => {
    if (run !== current) return
    if (document.hidden) run.last = performance.now()
    const elapsed = performance.now() - run.last
    if (elapsed > (run.ready ? 16000 : 85000)) {
      stop(run.ready ? '作品心跳中断，请检查浏览器控制台。' : '未能连接，请检查入口脚本和 Beyrealm.connect。', true)
    } else if (!run.ready && elapsed > 5000) {
      $('result').textContent = '正在等待握手，请确认作品调用了 Beyrealm.connect。'
    }
  }, 1000)
}

function send(message) {
  run.frame.contentWindow.postMessage({token:run.token, message}, world.origin)
}

function chat(paused) {
  if (!run?.started || paused === run.paused) return
  run.paused = paused
  send({type:'suspend', value:paused})
  phase(paused ? 'paused' : 'playing')
  if (paused) $('draft').focus()
  else {
    $('draft').value = ''
    run.frame.focus()
  }
}

$('start').onclick = () => {
  if (!run?.ready || run.started) return
  run.started = true
  run.paused = false
  phase('playing')
  const selfId = crypto.randomUUID()
  send({type:'start', session:{id:crypto.randomUUID(), selfId, players:[{id:selfId, name:'试游旅人'}]}})
  run.frame.focus()
}
$('retry').onclick = connect
$('chat').onclick = () => chat(!run.paused)
$('leave').onclick = () => stop('你从模拟大厅结束了体验。')
window.addEventListener('keydown', event => {
  if (!run?.started || event.isComposing || event.repeat) return
  if (event.key === 'Escape') {
    if (run.paused) chat(false)
    else stop('已通过 Esc 返回模拟大厅。')
  } else if (event.key === 'Enter' && event.target === $('draft')) chat(false)
})

window.addEventListener('message', event => {
  if (!run || event.origin !== world.origin || event.source !== run.frame.contentWindow ||
      event.data?.token !== run.token) return
  const message = event.data.message
  if (!message || typeof message !== 'object') return
  if (message.type === 'error') return stop('作品未正常运行，请检查浏览器控制台和资源路径。', true)
  if (message.type === 'hello' && !run.negotiated) {
    if (!Array.isArray(message.versions) || !message.versions.includes('2.0') ||
        !Array.isArray(message.optional) || (world.lateJoin && !message.optional.includes('lateJoin'))) {
      return stop('协议版本或中途加入能力与作品清单不匹配。', true)
    }
    run.negotiated = true
    send({type:'welcome', protocol:'2.0', capabilities:{lateJoin:world.lateJoin}})
  }
  if (message.type === 'ready' && !run.ready) {
    if (!run.negotiated) return stop('作品未完成 EOP 2.0 版本协商。', true)
    run.ready = true
    run.last = performance.now()
    phase('ready', '已收到就绪信号，可以开始体验。')
    $('start').focus()
  }
  if (message.type === 'heartbeat' && run.ready) run.last = performance.now()
  if (!run.started) return
  if (message.type === 'chat') chat(true)
  if (message.type === 'focus') chat(false)
  if (message.type === 'finish') stop('作品已发送 finish，成功返回模拟大厅。')
  if (message.type === 'back') stop('已通过 Esc 返回模拟大厅。')
})
connect()
