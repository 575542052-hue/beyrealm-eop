// Injected by the host only. An export opened directly stays in standalone mode.
;(()=>{
 if(parent===window||!document.referrer)return
 const params=new URLSearchParams(location.hash.slice(1))
 const token=params.get('eop')
 if(!token)return
 const origin=new URL(document.referrer).origin
 if(origin===location.origin)return
 let callback=null,active=false,closed=false,beat
 let offer=null,welcome=false,lateJoin=false
 let sessionId,selfId,members=[]
 const send=message=>{if(!closed)parent.postMessage({token,message},origin)}
 function stop(){
  closed=true;active=false;callback=null
  if(beat!==undefined)clearInterval(beat)
 }
 function fail(){
  if(!closed){send({type:'error'});stop()}
 }
 function focusGame(){
  window.focus()
  document.getElementById('canvas')?.focus({preventScroll:true})
 }
 window.Elsewhere=Object.freeze({
  handshake(fn){
   if(closed||callback||typeof fn!=='function')return
   callback=fn
   send({type:'ready'})
  },
  post(value){
   if(offer||typeof value!=='string'||value.length>4096)return
   let message
   try{message=JSON.parse(value)}catch{return}
   if(['report','state','finish','heartbeat'].includes(message?.type))send(message)
  }
 })

 // A v2 game offers versions once. Keep the negotiated permissions and roster
 // private, so mutating a callback argument cannot grant any new access.
 const label=value=>typeof value==='string'&&value.length>0&&value.length<=128&&!/[\0-\x1f\x7f]/.test(value)
 const choices=(values,pattern)=>Array.isArray(values)&&values.length<=16&&
  values.every(v=>typeof v==='string'&&pattern.test(v))&&new Set(values).size===values.length
 function stateData(data){
  if(!data||typeof data!=='object'||Array.isArray(data))return
  try{
   const json=JSON.stringify(data,(_,value)=>{
    if(typeof value==='number'&&!Number.isFinite(value)||
       ['undefined','function','symbol','bigint'].includes(typeof value))throw TypeError()
    return value
   })
   if(json[0]!=='{'||json.length>1024||new TextEncoder().encode(json).length>1024)return
   return JSON.parse(json)
  }catch{}
 }
 window.Beyrealm=Object.freeze({
  connect(options,fn){
   if(closed||callback||typeof fn!=='function')return false
   const {versions,optional=[]}=options||{}
   if(!choices(versions,/^\d{1,3}\.\d{1,3}$/)||!versions.length||
      !choices(optional,/^[a-z][A-Za-z0-9]{0,31}$/))return false
   offer={versions:[...versions],optional:[...optional]}
   callback=fn
   send({type:'hello',...offer})
   return true
  },
  send(data){
   if(!offer||!active)return false
   const value=stateData(data)
   if(!value)return false
   send({type:'state',data:value})
   return true
  },
  finish(){
   if(!offer||!active)return false
   send({type:'finish'})
   stop()
   return true
  }
 })
 function receiveV2(msg){
  if(!welcome){
   if(msg?.type!=='welcome')return
   if(msg.protocol!=='2.0'||!offer.versions.includes(msg.protocol)||
      typeof msg.capabilities?.lateJoin!=='boolean')return fail()
   lateJoin=offer.optional.includes('lateJoin')&&msg.capabilities.lateJoin
   welcome=true
   beat=setInterval(()=>send({type:'heartbeat'}),2000)
   send({type:'ready'})
   callback({type:'welcome',protocol:'2.0',capabilities:{lateJoin}})
   return
  }
  if(msg?.type==='start'||msg?.type==='roster'){
   const first=msg.type==='start'
   if(first?active:!active||!lateJoin)return
   const session=msg.session
   if(!label(session?.id)||!label(session.selfId)||!Array.isArray(session.players)||
      !session.players.length||session.players.length>40||
      !session.players.every(p=>label(p?.id)&&label(p.name)))return
   const ids=session.players.map(p=>p.id)
   if(!ids.includes(session.selfId)||new Set(ids).size!==ids.length)return
   if(!first&&(session.id!==sessionId||session.selfId!==selfId||ids.length<=members.length||
      !members.every((id,i)=>id===ids[i])))return
   sessionId=session.id;selfId=session.selfId;members=ids;active=true
   callback({type:msg.type,session:{id:sessionId,selfId,players:session.players.map(({id,name})=>({id,name}))}})
   if(first&&active)focusGame()
   return
  }
  if(!active)return
  if(msg?.type==='state'&&msg.sender!==selfId&&members.includes(msg.sender)){
   const data=stateData(msg.data)
   if(data)callback({type:'state',sender:msg.sender,data})
  }else if(msg?.type==='suspend'&&typeof msg.value==='boolean'){
   callback({type:'suspend',value:msg.value})
   if(!msg.value&&active)focusGame()
  }
 }
 addEventListener('message',e=>{
  if(e.origin!==origin||e.source!==parent||e.data?.token!==token||!callback)return
  const msg=e.data.message
  if(offer)return receiveV2(msg)
  if(!['start','state','suspend'].includes(msg?.type))return
  if(msg.type==='start')active=true
  callback(JSON.stringify(msg))
  if(msg.type==='start'||(msg.type==='suspend'&&!msg.value))focusGame()
 })
 addEventListener('pointerdown',()=>{if(active)send({type:'focus'})},true)
 addEventListener('keydown',e=>{
  if(!active||e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return
  if(['Enter','NumpadEnter','Escape'].includes(e.code)){
   e.preventDefault();e.stopImmediatePropagation()
   if(!e.repeat)send({type:e.code==='Escape'?'back':'chat'})
  }
 },true)
 addEventListener('error',e=>{if(e instanceof ErrorEvent||e.target?.tagName==='SCRIPT')fail()},true)
 addEventListener('unhandledrejection',fail)
 addEventListener('pagehide',fail)
 document.addEventListener('DOMContentLoaded',()=>{
  const notice=document.getElementById('status-notice')
  const bar=document.getElementById('status-progress')
  if(notice)new MutationObserver(()=>{if(notice.textContent.trim())fail()}).observe(notice,{subtree:true,childList:true})
  if(bar)new MutationObserver(()=>{
   if(bar.max>0&&bar.value>0)send({type:'loading',fraction:bar.value/bar.max})
  }).observe(bar,{attributes:true})
 })
})()
