const board = document.querySelector('#board')
const lamps = [...board.querySelectorAll('button')]
const undo = document.querySelector('#undo')
const reset = document.querySelector('#reset')
const statusText = document.querySelector('#status')
const steps = document.querySelector('#steps')
const initial = lamps.map(lamp => Number(lamp.textContent))
const state = {lights: initial, history: []}

function render() {
  const lit = state.lights.reduce((sum, value) => sum + value, 0)
  const won = lit === lamps.length
  lamps.forEach((lamp, index) => {
    lamp.textContent = String(state.lights[index])
    lamp.setAttribute('aria-pressed', String(Boolean(state.lights[index])))
    lamp.disabled = won
  })
  undo.disabled = !state.history.length
  steps.textContent = String(state.history.length)
  statusText.textContent = won ? '九盏灯全部点亮！' : '已点亮 ' + lit + ' / 9'
  if (won) reset.focus({preventScroll: true})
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
  lamp.setAttribute('aria-label', '第' + (Math.floor(index / 3) + 1) + '行第' + (index % 3 + 1) + '列')
  lamp.addEventListener('click', () => flip(index))
  lamp.addEventListener('keydown', event => {
    const row = Math.floor(index / 3), col = index % 3
    const direction = {ArrowLeft: col ? -1 : 0, ArrowRight: col < 2 ? 1 : 0,
      ArrowUp: row ? -3 : 0, ArrowDown: row < 2 ? 3 : 0}[event.key]
    if (typeof direction !== 'number') return
    event.preventDefault()
    lamps[index + direction].focus()
  })
})
undo.addEventListener('click', () => {
  state.lights = state.history.pop()
  render()
})
reset.addEventListener('click', () => {
  state.lights = initial
  state.history.length = 0
  render()
  lamps[0].focus({preventScroll: true})
})
render()
