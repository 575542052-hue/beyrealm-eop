// Load with defer before the game's scripts. This only changes local display text.
;(() => {
  const supported = tag => /^en(?:-|$)/i.test(tag) ? 'en' : /^zh(?:-|$)/i.test(tag) ? 'zh-CN' : null
  let lang = (navigator.languages?.length ? navigator.languages : [navigator.language]).map(supported).find(Boolean) || 'zh-CN'
  const labels = []
  for (const el of document.querySelectorAll('[data-en]')) {
    if (el.childElementCount) continue
    const zh = el.textContent, en = el.dataset.en
    if (en.trim()) labels.push(english => { el.textContent = english ? en : zh })
  }
  for (const el of document.querySelectorAll('[data-en-aria]')) {
    const zh = el.getAttribute('aria-label'), en = el.dataset.enAria
    if (zh && en.trim()) labels.push(english => el.setAttribute('aria-label', english ? en : zh))
  }
  const slot = document.getElementById('eop-language-slot')
  const button = document.createElement('button')
  button.type = 'button'
  button.id = 'eop-language'
  function render() {
    const english = lang === 'en'
    document.documentElement.lang = lang
    for (const apply of labels) apply(english)
    button.lang = english ? 'zh-CN' : 'en'
    button.textContent = english ? '中文' : 'English'
  }
  function set(next) {
    if (next !== 'en' && next !== 'zh-CN') return false
    if (next !== lang) {
      lang = next
      render()
      window.dispatchEvent(new CustomEvent('eop-languagechange', {detail: lang}))
    }
    return true
  }
  // Native keyboard activation must not double as a game action.
  button.addEventListener('keydown', event => {
    if (event.key === ' ' || event.key === 'Enter') event.stopPropagation()
  })
  button.addEventListener('click', event => {
    set(button.lang)
    if (event.detail) button.blur()
  })
  window.EopI18n = Object.freeze({get lang() { return lang }, set})
  render()
  slot?.append(button)
})()
