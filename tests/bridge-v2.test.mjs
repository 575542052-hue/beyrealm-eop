import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {runInNewContext} from 'node:vm'

const source=await readFile(new URL('../browser.js',import.meta.url),'utf8')
const origin='http://127.0.0.1:4173',token='a'.repeat(32)
const game='http://127.0.0.1:43123'
const offer={versions:['2.0'],optional:['lateJoin']}
const welcome={type:'welcome',protocol:'2.0',capabilities:{lateJoin:true}}
const a={id:'p1',name:'渔火'},b={id:'p2',name:'渔火'},c={id:'p3',name:'小雨'}
const session={id:'visit-123',selfId:a.id,players:[a,b]}
const start={type:'start',session}
const roster={type:'roster',session:{...session,players:[a,b,c]}}
const state={type:'state',sender:b.id,data:{lit:true}}

function bridge({referrer=origin+'/',hash='#eop='+token,standalone=false}={}){
 const listeners={},messages=[],received=[],timers=new Map()
 let next=0,focused=0
 const window={focus(){focused++}}
 const parent=standalone?window:{postMessage(packet,target){
  assert.equal(target,origin)
  assert.equal(packet.token,token)
  messages.push(structuredClone(packet.message))
 }}
 const document={referrer,addEventListener(){},getElementById(){return null}}
 runInNewContext(source,{
  window,parent,document,URL,URLSearchParams,TextEncoder,location:{hash,origin:game},
  addEventListener(type,fn){listeners[type]=fn},
  setInterval(fn,ms){
   assert.equal(ms,2000)
   timers.set(++next,fn)
   return next
  },
  clearInterval:id=>timers.delete(id)
 })
 const deliver=(message,override={})=>listeners.message({source:parent,origin,data:{token,message},...override})
 const collect=value=>received.push(structuredClone(value))
 const tick=()=>{for(const fn of timers.values())fn()}
 return {api:window.Beyrealm,legacy:window.Elsewhere,deliver,listeners,messages,received,timers,
  tick,collect,get focused(){return focused}}
}

test('独立运行、同源、无来源或无会话令牌都不安装浏览器桥',()=>{
 for(const options of [{standalone:true},{referrer:''},{hash:''},{referrer:game+'/'}]){
  const page=bridge(options)
  assert.equal(page.api,undefined)
  assert.equal(page.legacy,undefined)
  assert.deepEqual(page.messages,[])
 }
})

test('旧版 0.1 仍直接就绪并传递 JSON 字符串，不能混入第二次握手',()=>{
 const {legacy,api,collect,deliver,messages,received,timers}=bridge()
 legacy.handshake(collect)
 legacy.handshake(()=>assert.fail('重复握手'))
 assert.equal(api.connect(offer,collect),false)
 assert.equal(api.send({lit:true}),false)
 assert.equal(api.finish(),false)
 for(const msg of [welcome,start,roster,state,{type:'suspend',value:true}])deliver(msg)
 assert.deepEqual(received.map(raw=>JSON.parse(raw)),[start,state,{type:'suspend',value:true}])
 legacy.post('{')
 legacy.post(JSON.stringify({type:'hello'}))
 legacy.post(JSON.stringify({type:'report',data:{stage:'ready'}}))
 legacy.post(JSON.stringify({type:'heartbeat'}))
 assert.deepEqual(messages,[{type:'ready'},{type:'report',data:{stage:'ready'}},{type:'heartbeat'}])
 assert.equal(timers.size,0)
})

test('2.0 只接受该父窗口、来源和令牌，一次 welcome 后就绪并定时保活',()=>{
 const page=bridge(),{api,legacy,collect,deliver,messages,received,tick}=page
 assert.equal(api.connect({versions:[]},collect),false)
 assert.equal(api.connect({versions:['2.0','2.0']},collect),false)
 assert.equal(api.connect({versions:['2.0'],optional:[null]},collect),false)
 assert.equal(api.connect(offer,collect),true)
 legacy.handshake(()=>assert.fail('混用旧接口'))
 legacy.post(JSON.stringify({type:'finish'}))
 assert.equal(api.connect(offer,collect),false)
 deliver(start)
 deliver(welcome,{origin:'http://127.0.0.1:9999'})
 deliver(welcome,{source:{}})
 deliver(welcome,{data:{token:'expired',message:welcome}})
 tick()
 assert.deepEqual(messages,[{type:'hello',...offer}])
 assert.deepEqual(received,[])
 deliver(welcome)
 deliver(welcome)
 assert.equal(api.send({lit:true}),false)
 assert.equal(api.finish(),false)
 deliver(state)
 tick()
 assert.deepEqual(messages,[{type:'hello',...offer},{type:'ready'},{type:'heartbeat'}])
 deliver(start)
 deliver(start)
 assert.deepEqual(received,[welcome,start])
 assert.equal(page.focused,1)
 assert.equal(typeof received[1],'object')
})

test('宿主须选择双方支持的版本，权限字段必须为布尔值',()=>{
 for(const [versions,answer] of [
  [['2.0'],{...welcome,protocol:'0.1'}],
  [['9.0'],welcome],
  [['9.0'],{...welcome,protocol:'9.0'}],
  [['2.0'],{...welcome,capabilities:{lateJoin:1}}]
 ]){
  const {api,collect,deliver,messages,received,timers}=bridge()
  api.connect({versions},collect)
  deliver(answer)
  deliver(welcome)
  deliver(start)
  assert.deepEqual(messages.map(m=>m.type),['hello','error'])
  assert.equal(received.length,0)
  assert.equal(timers.size,0)
 }
 const {api,collect,deliver,received}=bridge()
 api.connect({versions:['3.0','2.0'],optional:['lateJoin']},collect)
 deliver(welcome)
 deliver(start)
 assert.deepEqual(received,[welcome,start])
})

test('无协商授权不能修改队伍，回调修改对象也无法放行第三人',()=>{
 for(const [request,allowed] of [[offer,false],[{versions:['2.0']},true]]){
  const {api,deliver,received}=bridge()
  api.connect(request,msg=>{
   received.push(structuredClone(msg))
   if(msg.capabilities)msg.capabilities.lateJoin=true
   if(msg.session)msg.session.players.push(c)
  })
  deliver({...welcome,capabilities:{lateJoin:allowed}})
  deliver(start)
  deliver(roster)
  deliver({...state,sender:c.id})
  assert.deepEqual(received,[{...welcome,capabilities:{lateJoin:false}},start])
 }
})

test('增员只接受同一局按顺序追加的名单，拒绝伪造身份、重复和过期包',()=>{
 const {api,collect,deliver,received}=bridge()
 api.connect(offer,collect)
 deliver(welcome)
 deliver(roster)
 for(const players of [[],[b],[a,a],[a,{id:'p2'}]])deliver({type:'start',session:{...session,players}})
 deliver(start)
 for(const patch of [{id:'old'},{selfId:'p2'},{players:[a,c,b]},{players:[a,b,b]},{players:[a]}])
  deliver({type:'roster',session:{...roster.session,...patch}})
 deliver({...state,sender:a.id})
 deliver({...state,sender:c.id})
 deliver(state,{data:{token:'old',message:state}})
 deliver(roster)
 deliver(roster)
 deliver({type:'roster',session})
 deliver({...state,sender:c.id})
 assert.deepEqual(received,[welcome,start,roster,{...state,sender:c.id}])
})

test('状态只包含 JSON 对象，UTF-8 上限 1024 字节，聊天期间照常同步和保活',()=>{
 const page=bridge(),{api,collect,deliver,received,messages,tick}=page
 api.connect(offer,collect)
 deliver(welcome)
 deliver(start)
 const cycle={}
 cycle.loop=cycle
 for(const data of [null,[],true,'abc',cycle,{value:NaN},{n:1n},{s:'花'.repeat(339)}]){
  assert.equal(api.send(data),false)
  deliver({...state,data})
 }
 deliver({type:'suspend',value:'true'})
 deliver({type:'suspend',value:true})
 deliver(state)
 assert.equal(api.send({s:'a'.repeat(1016)}),true)
 assert.equal(api.send({s:'a'.repeat(1017)}),false)
 assert.equal(api.send({type:'finish',sender:b.id}),true)
 tick()
 deliver({type:'suspend',value:false})
 assert.deepEqual(received.slice(2),[{type:'suspend',value:true},state,{type:'suspend',value:false}])
 assert.deepEqual(messages.slice(2),[
  {type:'state',data:{s:'a'.repeat(1016)}},{type:'state',data:{type:'finish',sender:b.id}},{type:'heartbeat'}
 ])
 assert.equal(page.focused,2)
})

test('退出或页面销毁后停止心跳，旧回调与旧消息都不能复活本局',()=>{
 for(const finish of [true,false]){
  const {api,collect,deliver,listeners,messages,received,tick,timers}=bridge()
  api.connect(offer,collect)
  deliver(welcome)
  deliver(start)
  if(finish)assert.equal(api.finish(),true)
  listeners.pagehide()
  listeners.pagehide()
  assert.equal(api.send({lit:false}),false)
  assert.equal(api.finish(),false)
  assert.equal(api.connect(offer,collect),false)
  deliver(roster)
  deliver(state)
  tick()
  assert.equal(timers.size,0)
  assert.deepEqual(messages.map(m=>m.type),['hello','ready',finish?'finish':'error'])
  assert.deepEqual(received,[welcome,start])
 }
})
