'use strict'

const host = window.Beyrealm
const element = id => document.getElementById(id)
const light = element('light'), finish = element('finish')
const lamps = new Map()
let selfId, suspended = false, ended = false, timer

function show(){
  const own = lamps.get(selfId)
  const lit = own?.lit === true
  let count = 0
  for(const lamp of lamps.values()){
    lamp.node.dataset.lit = String(lamp.lit)
    lamp.node.querySelector('small').textContent = lamp.lit ? '已点亮' : '未点亮'
    if(lamp.lit)count++
  }
  light.disabled = finish.disabled = !own || suspended || ended
  light.textContent = lit ? '熄灭我的灯' : '点亮我的灯'
  light.setAttribute('aria-pressed',String(lit))
  element('status').textContent = suspended ? '聊天中，关闭聊天后继续' :
    count === lamps.size ? '花园里的灯都亮了' : '已点亮 ' + count + ' / ' + lamps.size + ' 盏'
}

function sync(){
  // Send only our own lamp. Periodic snapshots also reach late arrivals.
  if(host && !ended && lamps.has(selfId))host.send({lit:lamps.get(selfId).lit})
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
  sync()
  if(host && timer === undefined)timer = setInterval(sync,1000)
}

function receive(message){
  if(ended)return
  if(message.type === 'start' || message.type === 'roster')join(message.session)
  if(message.type === 'suspend'){
    suspended = message.value
    show()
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
  host.finish()
}
addEventListener('keydown',event => {
  if(event.code !== 'Space' || event.target === finish || event.altKey ||
     event.metaKey || event.ctrlKey || event.isComposing)return
  event.preventDefault()
  if(!event.repeat)light.click()
})
addEventListener('pagehide',()=>clearInterval(timer))

if(host)host.connect({versions:['2.0'],optional:['lateJoin']},receive)
else {
  finish.textContent = '重新试灯'
  join({selfId:'solo',players:[{id:'solo',name:'旅人'}]})
}
