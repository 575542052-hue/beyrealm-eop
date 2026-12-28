// Local preview only. A marked game gets desktop-style plain Esc. The original
// bridge still handles chat and every other game retains the legacy bindings.
window.addEventListener('keydown', event => {
  const menu = window.EopMenu
  if (typeof menu?.keydown !== 'function' || event.ctrlKey || event.altKey || event.metaKey) return
  if (event.code === 'Escape') {
    event.stopImmediatePropagation()
    menu.keydown(event)
  } else if ((event.code === 'Enter' || event.code === 'NumpadEnter') &&
             (menu.isOpen || event.target?.id === 'eop-menu')) {
    // Let the focused menu button perform its native keyboard action.
    event.stopImmediatePropagation()
  }
}, true)
