'use strict'

const host = window.Beyrealm
const element = id => document.getElementById(id)
const light = element('light'), finish = element('finish')
const lamps = new Map()
const text = (zh, en) => window.EopI18n?.lang === 'en' ? en : zh
let selfId, suspended = false, ended = false, menuOpen = false, timer
const canOpen = () => lamps.has(selfId) && !suspended && !ended

function show(){
  const own = lamps.get(selfId)
  const lit = own?.lit === true
  // Only the offline placeholder belongs to the template. Keep real player names intact.
  if(!host || !own)element('nickname').textContent = text('旅人','Traveler')
  if(!host && own)own.node.querySelector('b').textContent = element('nickname').textContent
  let count = 0
  for(const lamp of lamps.values()){
    lamp.node.dataset.lit = String(lamp.lit)
    lamp.node.querySelector('small').textContent = lamp.lit ? text('已点亮','Lit') : text('未点亮','Unlit')
    if(lamp.lit)count++
  }
  light.disabled = finish.disabled = !canOpen() || menuOpen
  light.textContent = lit ? text('熄灭我的灯','Turn off lantern') : text('点亮我的灯','Light lantern')
  finish.textContent = host ? text('返回大厅','Return to lobby') : text('重新试灯','Try again')
  light.setAttribute('aria-pressed',String(lit))
  element('status').textContent = !own ? text('等待进入花园…','Waiting to enter the garden…') :
    suspended ? text('聊天中，关闭聊天后继续','Close chat to continue') :
    count === lamps.size ? text('花园里的灯都亮了','All lanterns are lit!') :
    text('已点亮 ' + count + ' / ' + lamps.size + ' 盏', count + ' / ' + lamps.size + ' lit')
}

function sync(){
  // Send only our own lamp. Periodic snapshots also reach late arrivals.
  if(host && !ended && lamps.size > 1 && lamps.has(selfId))host.send({lit:lamps.get(selfId).lit})
}

function join(session){
  selfId = session.selfId
  for(const {id,name} of session.players){
    if(!lamps.has(id)){
      const node = element('plant').content.firstElementChild.cloneNode(true)
      node.dataset.player = id
      element('roster').append(node)
      lamps.set(id,{node,lit:false})
    }
    lamps.get(id).node.querySelector('b').textContent = name
    if(id === selfId)element('nickname').textContent = name
  }
  show()
  window.EopMenu?.refresh()
  sync()
  if(host && lamps.size > 1 && timer === undefined)timer = setInterval(sync,1000)
}

function receive(message){
  if(ended)return
  if(message.type === 'start' || message.type === 'roster')join(message.session)
  if(message.type === 'suspend'){
    suspended = message.value
    if(suspended)window.EopMenu?.close()
    show()
    window.EopMenu?.refresh()
  }
  if(message.type === 'state'){
    const lamp = lamps.get(message.sender)
    if(!lamp || message.sender === selfId || typeof message.data?.lit !== 'boolean')return
    if(lamp.lit === message.data.lit)return
    lamp.lit = message.data.lit
    show()
  }
}

light.onclick = () => {
  if(light.disabled)return
  const own = lamps.get(selfId)
  own.lit = !own.lit
  show()
  sync()
}
finish.onclick = () => {
  if(finish.disabled)return
  if(!host){
    lamps.get(selfId).lit = false
    show()
    return
  }
  ended = true
  clearInterval(timer)
  light.disabled = finish.disabled = true
  window.EopMenu?.refresh()
  host.finish()
}
addEventListener('keydown',event => {
  if(event.code !== 'Space' || menuOpen || !canOpen() || event.target === finish ||
     event.target === element('eop-language') || event.target === element('eop-menu') || event.altKey ||
     event.metaKey || event.ctrlKey || event.isComposing)return
  event.preventDefault()
  if(!event.repeat)light.click()
})
addEventListener('pagehide',()=>clearInterval(timer))
addEventListener('eop-languagechange',show)

show()
if(host)host.connect({versions:['2.0'],optional:['lateJoin']},receive)
else join({selfId:'solo',players:[{id:'solo',name:'旅人'}]})

window.EopMenu?.mount({
  canOpen,
  onChange(open){
    menuOpen = open
    show()
  },
  onFinish: () => finish.click(),
  help: ['点击按钮或按空格开关自己的花灯。每人照看一盏，一起点亮整座花园。', 'Click the lantern button or press Space to toggle your own lantern. Light the whole garden together.'],
  get team(){return lamps.size > 1}
})
