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
const save = document.querySelector('#save')
const cloud = window.BeyrealmCloud
let revision, saving = false, edits = 0, notice
function showCloud(zh, en) {
  if (zh) notice = [zh, en]
  if (notice) document.querySelector('#cloud-status').textContent = notice[english() ? 1 : 0]
}

const english = () => window.EopI18n?.lang === 'en'

function renderText() {
  const en = english()
  showCloud()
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
  save.disabled = blocked || revision === undefined || saving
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

function toggled(lights, index) {
  const row = Math.floor(index / 3), column = index % 3
  return lights.map((value, i) => {
    const distance = Math.abs(Math.floor(i / 3) - row) + Math.abs(i % 3 - column)
    return distance <= 1 ? 1 - value : value
  })
}

function changed() {
  edits++
  if (revision !== undefined && !saving) showCloud('有未保存的进度', 'Unsaved changes')
  render()
}

function flip(index) {
  state.history.push(index)
  state.lights = toggled(state.lights, index)
  changed()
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
  state.lights = toggled(state.lights, state.history.pop())
  changed()
})
reset.addEventListener('click', () => {
  if (reset.disabled) return
  state.lights = initial
  state.history.length = 0
  changed()
  lamps[0].focus({preventScroll: true})
})

// Store a compact move list. Reconstruct only validated moves, keeping undo
// usable across devices. A slow load must never replace this session's input.
async function resumeProgress() {
  document.querySelector('#cloud').hidden = false
  showCloud('正在读档…', 'Loading…')
  const result = await cloud.loadSave()
  if (!result.ok) return showCloud('云存档不可用，可继续玩', 'Cloud unavailable. Play offline.')
  if (edits && result.data) return showCloud('已有操作，重进可读档', 'Re-enter to load your save.')
  if (result.data) {
    const {format, moves} = result.data
    if (format !== 1 || typeof moves !== 'string' || !/^[0-8]*$/.test(moves))
      return showCloud('无法读取旧存档', 'Incompatible save')
    let lights = initial
    for (const move of moves) {
      if (lights.every(Boolean)) return showCloud('存档无效，已保留', 'Invalid save kept')
      lights = toggled(lights, Number(move))
    }
    state.lights = lights
    state.history = Array.from(moves, Number)
    showCloud('已恢复进度', 'Progress restored')
  } else showCloud('退出前记得保存', 'Save before leaving')
  revision = result.revision
  render()
}
if (cloud && window.BeyrealmSolo) {
  window.addEventListener('beyrealm:start', resumeProgress, {once:true})
  save.addEventListener('click', async () => {
    if (save.disabled) return
    const before = edits
    saving = true
    updateControls()
    showCloud('正在保存…', 'Saving…')
    const result = await cloud.saveGame({format:1, moves:state.history.join('')}, revision)
    saving = false
    if (result.ok) {
      revision = result.revision
      if (before === edits) showCloud('进度已保存', 'Progress saved')
      else showCloud('有未保存的进度', 'Unsaved changes')
    } else if (result.error === 'conflict') {
      revision = undefined
      showCloud('别处已更新，重进读档', 'Newer save. Re-enter to load.')
    } else showCloud('未保存，可稍后再试', 'Not saved. Try again.')
    updateControls()
  })
}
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
