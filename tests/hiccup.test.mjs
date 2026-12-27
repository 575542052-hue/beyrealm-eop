// Drive the kit's simulator directly with a deterministic clock. No game files.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Script, createContext, runInContext} from 'node:vm'

const lobby = new Script(await readFile(new URL('../starter/simulator/lobby.js',import.meta.url),'utf8'))
const hiccup = {oneWayMs:3,jitterMs:0,holdAfterMs:1000,holdMs:315}

function simulate(network=hiccup, deferHold=false) {
  let now = 0
  const timers = new Set(), messages = []
  const node = {classList:{remove(){},toggle(){}},replaceChildren(){},focus(){},dataset:{}}
  const ctx = createContext({
    TextEncoder,network,deferHold,performance:{now:()=>now},
    window:{addEventListener(){}},document:{body:node,getElementById:()=>node},
    fetch:()=>new Promise(()=>{}),setInterval:()=>1,clearInterval(){},
    setTimeout(fn,ms){
      const task = {fn,due:now+ms}
      timers.add(task)
      return task
    },
    clearTimeout(task){timers.delete(task)},
    receive(to,{message}){
      if (message.type==='state') messages.push([now,to,message.data.n])
    }
  })
  lobby.runInContext(ctx)
  const {init,emit} = runInContext(`
    world={players:3,network,deferHold}
    ;({
      init(){
        run={id:'game',seats:[1,2,3].map(i=>({
          player:{id:'fake-'+i,name:'test'},ready:true,button:{},traffic:{},
          frame:{focus(){},contentWindow:{postMessage:m=>receive(i,m)}}
        }))}
        enter()
      },
      emit(from,n){relay(run.seats[from-1],{n,private:'do-not-record'})}
    })
  `,ctx)
  init()
  function until(ms) {
    assert.ok(ms>=now)
    while (timers.size) {
      const task = [...timers].sort((a,b)=>a.due-b.due)[0]
      if (task.due>ms) break
      timers.delete(task)
      now = task.due
      task.fn()
    }
    now = ms
  }
  return {
    messages, timers, until, reset:ctx.resetNetwork, stop:ctx.stop, init,
    report:()=>structuredClone(ctx.networkReport()),
    send(ms,n,from=1){until(ms);emit(from,n)}
  }
}

test('一次暂停只影响 1→2，按顺序交付并逐来源配对，其他席与反向同步继续',()=>{
  const sim = simulate()
  sim.send(943,1)
  sim.send(997,2) // due at the start of the hold
  sim.send(1007,3,2)
  sim.send(1047,4)
  sim.send(1050,5,3)
  sim.send(1247,6)
  sim.send(1311,7)
  sim.send(1312,8) // due at the end, behind all held packets
  sim.until(1314)
  const received = seat=>sim.messages.filter(m=>m[1]===seat).map(([t,,n])=>[t,n])
  assert.deepEqual(received(1),[[1010,3],[1053,5]])
  assert.deepEqual(received(2),[[946,1],[1053,5]])
  assert.deepEqual(received(3),[[946,1],[1000,2],[1010,3],[1050,4],[1250,6],[1314,7]])
  assert.equal(sim.report().seats[0].pending,5)
  sim.until(1315)
  assert.deepEqual(received(2).slice(2),[2,4,6,7,8].map(n=>[1315,n]))
  sim.send(1812,9)
  sim.until(1815)
  const report = sim.report()
  assert.doesNotMatch(JSON.stringify(report),/fake-|do-not-record/)
  const [host,peer,observer] = report.seats
  assert.equal(host.pending,0)
  assert.equal(host.dropped,0)
  assert.equal(observer.incoming[0].maxExtraMs,0)
  assert.equal(observer.incoming[0].held,0)
  assert.deepEqual(peer.incoming[0],{fromSeat:1,received:7,pairs:6,held:4,
    maxGapMs:500,sentGapMs:500,maxExtraMs:315,extraSentGapMs:54,extraReceiveGapMs:369})
  assert.equal(peer.incoming[1].maxGapMs,null)
  assert.equal(peer.incoming[1].received,1)
  assert.equal(sim.timers.size,0)
})

test('重置采样不取消在途消息、不跨窗口配对，按新采样起点重新暂停',()=>{
  const sim = simulate()
  sim.send(1000,1)
  sim.until(1050)
  sim.reset()
  sim.send(1050,2)
  sim.until(1315)
  assert.deepEqual(sim.messages.filter(m=>m[1]===2),[[1315,2,1],[1315,2,2]])
  const [host,peer] = sim.report().seats
  assert.equal(host.initialPending,1)
  assert.equal(peer.received,2)
  assert.equal(peer.receivedInWindow,1)
  assert.equal(peer.incoming[0].pairs,0)
  assert.equal(peer.incoming[0].maxExtraMs,null)
  sim.send(2047,3)
  sim.until(2364)
  assert.equal(sim.report().seats[0].pending,1)
  sim.until(2365)
  assert.deepEqual(sim.messages.at(-1),[2365,2,3])
})

test('丢弃的状态切断配对，零延迟交付也有同一来源的间隔',()=>{
  const sim = simulate({oneWayMs:0,jitterMs:0,dropEvery:3})
  for (const [i,ms] of [0,10,100,300,320].entries()) sim.send(ms,i)
  const [host,peer] = sim.report().seats
  assert.equal(host.dropped,1)
  assert.equal(peer.incoming[0].received,4)
  assert.equal(peer.incoming[0].pairs,2)
  assert.equal(peer.incoming[0].maxGapMs,20)
  assert.equal(peer.incoming[0].sentGapMs,20)
  assert.equal(peer.incoming[0].maxExtraMs,0)
})

test('自动测试跳过开局准备，正式采样才暂缓，主动回厅重进隔离旧队列',()=>{
  const sim = simulate(hiccup,true)
  sim.send(1050,1)
  sim.until(2000)
  assert.deepEqual(sim.messages,[[1053,2,1],[1053,3,1]])
  sim.reset()
  sim.send(3000,2)
  sim.until(3010)
  const [timer] = sim.timers
  assert.equal(timer.due,3315)
  assert.equal(sim.report().seats[1].incoming[0].held,1)
  sim.stop()
  assert.equal(sim.timers.size,0)
  sim.init()
  sim.send(3020,3)
  sim.until(3315)
  timer.fn() // Even a callback already dispatched cannot enter the new run.
  assert.deepEqual(sim.messages.slice(2),[[3003,3,2],[3023,2,3],[3023,3,3]])
  assert.equal(sim.report().seats[1].incoming[0].held,0)
})

test('正式测量暂停时仍限制每席 256 条在途广播，中断不再交付旧队列',()=>{
  const sim = simulate(hiccup,true)
  sim.until(2000)
  sim.reset()
  for (let i=1;i<=256;i++) sim.send(3000,i)
  sim.send(3010,257)
  const last = sim.report()
  assert.equal(last.errorCode,'QUEUE_FULL')
  assert.equal(last.seats[0].pending,256)
  assert.equal(last.seats[1].incoming[0].held,256)
  assert.equal(sim.timers.size,0)
  sim.until(4000)
  assert.equal(sim.messages.length,256)
  assert.ok(sim.messages.every(m=>m[1]===3))
})
