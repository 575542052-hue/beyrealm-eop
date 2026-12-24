// Loaded after the host's bridge, before the game's own scripts.
// A normal browser tab keeps the original game and does not get a return button.
;(() => {
  const bridge = window.Beyrealm
  if (!bridge) return
  let started = false, paused = false, ended = false
  const root = document.documentElement
  const status = document.createElement('button')
  status.id = 'eop-return'
  status.type = 'button'
  status.style.cssText = 'position:fixed;z-index:2147483647;right:8px;top:66px;padding:7px 10px;border-radius:18px;border:1px solid #ffffff60;background:#192b39ee;color:white;cursor:pointer;font:13px system-ui'
  const blocked = () => !started || paused || ended
  function render() {
    root.inert = blocked()
    status.disabled = blocked()
    status.textContent = ended ? '正在返回…' : !started ? '等待大厅确认' : paused ? '聊天中' : '返回大厅'
  }
  function finish() {
    if (blocked() || !bridge.finish()) return false
    ended = true
    render()
    window.dispatchEvent(new Event('beyrealm:finish'))
    return true
  }
  window.BeyrealmSolo = Object.freeze({ get active() { return !blocked() }, finish })
  // Inert blocks interactive elements. Capture global key and pointer listeners too.
  for (const name of ['keydown','keyup','pointerdown','pointerup','pointermove','mousedown','mouseup','touchstart','touchmove','touchend','click','wheel']) {
    window.addEventListener(name, event => {
      if (blocked() || event.target === status) {
        if (event.target === status && name === 'click' && !blocked()) finish()
        event.stopImmediatePropagation()
      }
    }, true)
  }
  render()
  document.addEventListener('DOMContentLoaded', () => {
    document.body.append(status)
    // Host readiness must follow the original page's synchronous and deferred scripts.
    if (!bridge.connect({versions:['2.0'],optional:[]}, receive))
      throw Error('未能连接彼界，请检查是否重复接入')
  }, {once: true})
  function receive(event) {
    if (event.type === 'start') {
      started = true
      render()
      window.dispatchEvent(new Event('beyrealm:start'))
    } else if (event.type === 'suspend') {
      paused = event.value
      render()
      window.dispatchEvent(new CustomEvent('beyrealm:suspend', {detail: paused}))
    }
  }
})()
