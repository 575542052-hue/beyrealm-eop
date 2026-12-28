const board = document.querySelector('#board')
const lamps = [...board.querySelectorAll('button')]
const undo = document.querySelector('#undo')
const reset = document.querySelector('#reset')
const statusText = document.querySelector('#status')
const steps = document.querySelector('#steps')
const unit = document.querySelector('#unit')
const initial = lamps.map(lamp => Number(lamp.textContent))
const state = {lights: initial, history: []}
const canOpen = () => window.BeyrealmSolo?.active ?? true
let menuOpen = false

const english = () => window.EopI18n?.lang === 'en'

function renderText() {
  const en = english()
  const lit = state.lights.reduce((sum, value) => sum + value, 0)
  lamps.forEach((lamp, index) => {
    const row = Math.floor(index / 3) + 1, col = index % 3 + 1
    lamp.setAttribute('aria-label', en ? 'Row ' + row + ', column ' + col : '第' + row + '行第' + col + '列')
  })
  unit.textContent = en ? (state.history.length === 1 ? 'move' : 'moves') : '步'
  statusText.textContent = lit === lamps.length
    ? (en ? 'All nine lights are on!' : '九盏灯全部点亮！')
    : (en ? 'Lit ' : '已点亮 ') + lit + ' / 9'
}

function updateControls() {
  const blocked = !canOpen() || menuOpen
  const disabled = blocked || state.lights.every(Boolean)
  for (const lamp of lamps) lamp.disabled = disabled
  undo.disabled = blocked || !state.history.length
  reset.disabled = blocked
  const back = document.querySelector('#eop-return')
  if (back) back.disabled = blocked
}

function render() {
  lamps.forEach((lamp, index) => {
    lamp.textContent = String(state.lights[index])
    lamp.setAttribute('aria-pressed', String(Boolean(state.lights[index])))
  })
  steps.textContent = String(state.history.length)
  updateControls()
  renderText()
  if (state.lights.every(Boolean)) reset.focus({preventScroll: true})
}

function flip(index) {
  state.history.push(state.lights)
  const row = Math.floor(index / 3), column = index % 3
  state.lights = state.lights.map((value, i) => {
    const distance = Math.abs(Math.floor(i / 3) - row) + Math.abs(i % 3 - column)
    return distance <= 1 ? 1 - value : value
  })
  render()
}

lamps.forEach((lamp, index) => {
  lamp.addEventListener('click', () => { if (!lamp.disabled) flip(index) })
  lamp.addEventListener('keydown', event => {
    if (lamp.disabled) return
    const row = Math.floor(index / 3), col = index % 3
    const direction = {ArrowLeft: col ? -1 : 0, ArrowRight: col < 2 ? 1 : 0,
      ArrowUp: row ? -3 : 0, ArrowDown: row < 2 ? 3 : 0}[event.key]
    if (typeof direction !== 'number') return
    event.preventDefault()
    lamps[index + direction].focus()
  })
})
undo.addEventListener('click', () => {
  if (undo.disabled) return
  state.lights = state.history.pop()
  render()
})
reset.addEventListener('click', () => {
  if (reset.disabled) return
  state.lights = initial
  state.history.length = 0
  render()
  lamps[0].focus({preventScroll: true})
})
window.addEventListener('eop-languagechange', renderText)
render()

// Only the generated bilingual template needs a localized host button.
if (window.EopI18n && window.BeyrealmSolo) {
  let label = ['等待大厅确认', 'Waiting for lobby']
  function showReturn() {
    const button = document.querySelector('#eop-return')
    if (!button || !document.querySelector('#eop-language')) return
    // Keep the adapter's original click handling, but give the button its own space.
    if (button.parentNode === document.body) {
      button.removeAttribute('style')
      document.querySelector('.controls').append(button)
    }
    button.textContent = label[english() ? 1 : 0]
  }
  function updateReturn(next) {
    label = next
    showReturn()
  }
  const back = ['返回大厅', 'Return to lobby']
  document.addEventListener('DOMContentLoaded', showReturn, {once: true})
  window.addEventListener('beyrealm:start', () => updateReturn(back))
  window.addEventListener('beyrealm:suspend', event => updateReturn(event.detail ? ['聊天中', 'Chatting'] : back))
  window.addEventListener('beyrealm:finish', () => updateReturn(['正在返回…', 'Returning…']))
  window.addEventListener('eop-languagechange', showReturn)
}

// The adapter updates active before dispatching these events, including chat and exit.
function hostChanged() {
  if (!canOpen()) window.EopMenu?.close()
  updateControls()
  window.EopMenu?.refresh()
}
window.addEventListener('beyrealm:start', hostChanged)
window.addEventListener('beyrealm:suspend', hostChanged)
window.addEventListener('beyrealm:finish', hostChanged)
window.EopMenu?.mount({
  canOpen,
  onChange(open) {
    menuOpen = open
    updateControls()
  },
  onFinish() {
    if (window.BeyrealmSolo) window.BeyrealmSolo.finish()
    else reset.click()
  },
  help: ['点按灯格，或用方向键选中后按空格。它和上下左右的灯都会翻转。试着点亮全部九盏。', 'Tap a light or use the arrow keys and Space to flip it and its neighbors. Light all nine.']
})
