// Optional in-game menu. The host keeps its own shortcuts and suspend signal.
;(() => {
  let options, dialog, trigger, previous, confirming = false
  const node = id => document.getElementById(id)
  const english = () => window.EopI18n?.lang === 'en'
  const tr = (zh,en) => english() ? en : zh
  const hosted = () => 'Beyrealm' in window
  function refresh() {
    if (trigger) trigger.disabled = !options.canOpen()
  }
  function translate() {
    const label = tr('游戏设置','Game settings')
    trigger.title = hosted() ? label : label + ' · Esc'
    trigger.setAttribute('aria-label',label)
    node('eop-menu-title').textContent = label
    node('eop-resume').textContent = tr('继续游戏','Continue')
    node('eop-controls').textContent = tr('操作说明','Controls')
    node('eop-help').textContent = options.help?.[english() ? 1 : 0] || options.help?.[0] || ''
    node('eop-controls').hidden = !node('eop-help').textContent
    node('eop-menu-language').hidden = !window.EopI18n
    node('eop-menu-language').textContent = tr('语言　·　切换到 English','Language  ·  切换到中文')
    const leave = hosted() ? tr('返回大厅','Return to lobby') : tr('重新开始','Restart')
    node('eop-leave').textContent = leave
    node('eop-confirm').textContent = leave
    node('eop-cancel').textContent = tr('取消','Cancel')
    node('eop-warning').textContent = !hosted() ?
      tr('重新开始会清空本局进度，确定重开吗？','Restart and lose your progress this round?') :
      options.team ? tr('回厅可能结束全队本局游戏，确定返回吗？','Returning may end this round for the whole team. Leave now?') :
        tr('确定结束本局并返回大厅吗？','End this round and return to the lobby?')
  }
  function confirmLeave(value) {
    confirming = value
    node('eop-options').hidden = value
    node('eop-confirmation').hidden = !value
    if (dialog.open) node(value ? 'eop-cancel' : 'eop-resume').focus()
  }
  function open() {
    if (!dialog || dialog.open || !options.canOpen()) return false
    translate()
    confirmLeave(false)
    previous = document.activeElement
    dialog.showModal()
    node('eop-resume').focus({preventScroll:true})
    options.onChange(true)
    return true
  }
  function close() {
    if (!dialog?.open) return
    dialog.close()
    options.onChange(false)
    refresh()
    // Some games disable the focused control while settings are open. Restore
    // keyboard focus only after the game unblocks, never during host chat.
    if (!trigger.disabled && previous?.isConnected && !previous.disabled)
      previous.focus?.({preventScroll:true})
    previous = null
  }
  function escape() {
    if (!dialog?.open) return open()
    if (confirming) confirmLeave(false)
    else close()
    return true
  }
  function keydown(event) {
    if (!dialog || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    if (event.key !== 'Escape') return
    const target = event.composedPath()[0]
    if (target?.isContentEditable || target?.matches?.('input,textarea,select,[role="textbox"]')) return
    if (event.repeat || escape()) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  }
  function mount(config) {
    const slot = node('eop-menu-slot')
    if (!slot || trigger || !['canOpen','onChange','onFinish'].every(k=>typeof config?.[k]==='function')) return false
    options = config
    trigger = document.createElement('button')
    trigger.id = 'eop-menu'
    trigger.type = 'button'
    trigger.setAttribute('aria-haspopup','dialog')
    trigger.textContent = '☰'
    trigger.onclick = open
    slot.append(trigger)
    dialog = document.createElement('dialog')
    dialog.id = 'eop-menu-dialog'
    dialog.setAttribute('aria-labelledby','eop-menu-title')
    // Only fixed markup. Localized instructions are assigned with textContent.
    dialog.innerHTML = `
      <style>
        #eop-menu-dialog {
          width:min(340px,94vw);max-width:94vw;max-height:94dvh;box-sizing:border-box;
          margin:auto;overflow:auto;padding:clamp(14px,4vw,24px);color:#f0f9ff;
          background:#102839;border:1px solid #538297;border-radius:18px;
          font:15px/1.5 system-ui,sans-serif;text-align:left;box-shadow:0 14px 60px #00112170
        }
        #eop-menu-dialog::backdrop {background:#021120b8}
        #eop-menu-dialog [hidden] {display:none!important}
        #eop-menu-title {display:block;font-size:1.25em;margin:0 0 14px;color:inherit}
        #eop-menu-dialog button {
          display:block;box-sizing:border-box;width:100%;height:auto;margin:8px 0 0;padding:10px 12px;
          background:#214359;color:#ecf9ff;border:1px solid #548197;border-radius:10px;
          font:inherit;font-weight:600;cursor:pointer;text-align:center;white-space:normal
        }
        #eop-menu-dialog button:hover {filter:brightness(1.15)}
        #eop-menu-dialog button:focus-visible {outline:2px solid white;outline-offset:2px}
        #eop-menu-dialog #eop-resume {background:#8ce8d1;color:#0b323c;border-color:transparent}
        #eop-menu-dialog :is(#eop-leave,#eop-confirm) {color:#ffc6b4;border-color:#9f695f;background:#402e36}
        #eop-menu-dialog :is(#eop-help,#eop-warning) {display:block;color:#d4e7f0;margin:0 0 14px;font:inherit;overflow-wrap:anywhere}
        #eop-menu-dialog #eop-controls {display:block;color:#89e0d1;font-size:.9em;margin:14px 0 4px}
      </style>
      <strong id="eop-menu-title"></strong>
      <div id="eop-options">
        <button type="button" id="eop-resume"></button>
        <button type="button" id="eop-menu-language"></button>
        <strong id="eop-controls"></strong>
        <div id="eop-help"></div>
        <button type="button" id="eop-leave"></button>
      </div>
      <div id="eop-confirmation" hidden>
        <div id="eop-warning" role="alert"></div>
        <button type="button" id="eop-cancel"></button>
        <button type="button" id="eop-confirm"></button>
      </div>`
    document.body.append(dialog)
    node('eop-resume').onclick = close
    node('eop-menu-language').onclick = () => window.EopI18n?.set(english() ? 'zh-CN' : 'en')
    node('eop-leave').onclick = () => confirmLeave(true)
    node('eop-cancel').onclick = () => confirmLeave(false)
    node('eop-confirm').onclick = () => {
      if (!dialog.open || !confirming) return
      close()
      if (options.canOpen()) options.onFinish()
    }
    dialog.oncancel = event => { event.preventDefault(); escape() }
    dialog.onkeydown = event => event.stopPropagation()
    trigger.onkeydown = event => {
      if (event.key === ' ' || event.key === 'Enter') event.stopPropagation()
    }
    window.addEventListener('eop-languagechange',translate)
    window.addEventListener('keydown',keydown,true)
    translate()
    refresh()
    return true
  }
  window.EopMenu = Object.freeze({mount,open,close,refresh,keydown,get isOpen() { return !!dialog?.open }})
})()
