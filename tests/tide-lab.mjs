// Node 24. Run the kit's freshly generated scripts, never a user export.
import assert from 'node:assert/strict'
import {mkdtempDisposable, readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createContext, Script, runInContext} from 'node:vm'
import {run} from '../eop.mjs'

async function template() {
  await using tmp = await mkdtempDisposable(join(tmpdir(),'eop-tide-'))
  const dir = join(tmp.path,'sample')
  await run('init',[dir,'tide-lab','--realtime'])
  const html = await readFile(join(dir,'index.html'),'utf8')
  const names = Array.from(html.matchAll(/<script src="([\w.-]+)" defer>/g),m=>m[1])
  assert.deepEqual(names,['realtime.js','snapshots.js','game.js'])
  return Promise.all(names.map(async filename=>new Script(await readFile(join(dir,filename),'utf8'),{filename})))
}
const scripts = await template()
const oneWayMs = 75, stepMs = 33
const players = ['a','b','c'].map(id=>({id}))

// Interleave real game timers, key events, and EOP broadcasts on one clock.
// Measure the first DOM mutation, not a hypothetical browser paint time.
export function round({holdLightsMs=0,idleRefreshMs,snapshotFault}={}) {
  let now = 0
  const tasks = [], snapshotAttempts = []
  function until(ms) {
    assert.ok(ms>=now)
    for (;;) {
      tasks.sort((a,b)=>a.at-b.at)
      if (!tasks.length || tasks[0].at>ms) break
      const task = tasks.shift()
      now = task.at
      task.fn()
      if (task.interval) {
        task.at += task.interval
        tasks.push(task)
      }
    }
    now = ms
  }
  function seat({id},index) {
    const listeners = new Map(), receipts = [], snapshots = []
    let receive, litAt = null
    function node(id) {
      const attrs = new Map()
      return {id,children:[],textContent:'',
        set innerHTML(html) { this.children = Array.from(html.matchAll(/<g /g),()=>node()) },
        click(){if (!this.disabled) this.onclick()},
        setAttribute(name,value){attrs.set(name,value)},
        removeAttribute(name){attrs.delete(name)},
        toggleAttribute(name,on){
          if (on) attrs.set(name,'')
          else attrs.delete(name)
          if (name==='data-lit' && on) litAt ??= now
        }
      }
    }
    const elements = new Map()
    function el(id) {
      if (!elements.has(id)) elements.set(id,node(id))
      return elements.get(id)
    }
    const listen = (type,handler)=>listeners.set(type,handler)
    function send(data) {
      const wire = JSON.stringify(data)
      assert.ok(Buffer.byteLength(wire)<=1024)
      if (data.tide) {
        const frame = {at:now,...JSON.parse(wire)}
        snapshotAttempts.push(frame)
        const fault = snapshotFault?.(frame)
        if (fault==='reject') return false
        if (fault==='drop') return true
      }
      const wait = data.tide && data.lit ? holdLightsMs : 0
      tasks.push({at:now+oneWayMs+wait,fn(){
        for (const peer of seats) if (peer.id!==id) {
          peer.receive({type:'state',sender:id,data:JSON.parse(wire)})
        }
      }})
      return true
    }
    const context = createContext({
      TextEncoder,CustomEvent,performance:{now:()=>now},
      document:{getElementById:el,querySelectorAll:()=>['up','down','left','right'].map(el),addEventListener:listen},
      addEventListener:listen,
      dispatchEvent({type,detail}){
        if (type==='beyrealm:input-sample' && detail.event==='applied') receipts.push({at:now,ms:detail.ms})
      },
      Beyrealm:{connect(_,handler){receive=handler;return true},send},
      setInterval(fn,ms){
        assert.equal(Math.floor(ms),stepMs)
        const task = {at:now+stepMs,interval:stepMs,fn}
        tasks.push(task)
        return task
      },
      clearInterval(task){
        const i = tasks.indexOf(task)
        if (i>=0) tasks.splice(i,1)
        task.interval = 0
      }
    })
    context.window = context
    for (const script of scripts) script.runInContext(context)
    // Leave the sample untouched by default. Only override its host option
    // for the reference run, before the initial snapshot at t=0.
    if (!index && idleRefreshMs!==undefined) {
      const original = context.publisher
      context.publisher = send => original(send,{idleRefreshMs})
    }
    return {id,receipts,snapshots,el,
      get litAt(){return litAt},
      receive(message) {
        if (index && message.sender===players[0].id && message.data?.tide && message.data.lit) snapshots.push(now)
        receive(message)
      },
      key(code,down=true){listeners.get(down?'keydown':'keyup')({code,preventDefault(){}})},
      blur(){listeners.get('blur')()},
      chat(value){receive({type:'suspend',value})},
      direction(){return Array.from(runInContext('[boats[1].dx,boats[1].dy]',context))}
    }
  }
  const seats = players.map(seat)
  for (const s of seats) s.receive({type:'start',session:{id:'run',selfId:s.id,players}})
  return {seats,until,snapshotAttempts}
}

function refreshRun(policy,idleRefreshMs) {
  const idle = round({idleRefreshMs})
  idle.until(30000)
  const moving = round({idleRefreshMs})
  const peer = moving.seats[1]
  moving.until(5000)
  peer.key('KeyD')
  moving.until(7000)
  peer.key('KeyD',false)
  moving.until(30000)
  const first = moving.snapshotAttempts.find(frame=>frame.xy[1][0]!==moving.snapshotAttempts[0].xy[1][0])
  function light(drop) {
    const game = round({idleRefreshMs,snapshotFault:frame=>frame.lit && drop-- > 0 ? 'drop' : null})
    game.until(10000)
    game.seats[1].key('Space')
    game.until(13000)
    assert.equal(game.seats[1].receipts.length,1)
    assert.ok(game.seats[1].litAt!==null)
    assert.equal(game.seats[1].litAt,game.seats[2].litAt)
    return game.seats[1].litAt-10000
  }
  return {policy,idleSnapshots:idle.snapshotAttempts.length,mixedSnapshots:moving.snapshotAttempts.length,
    firstMoveSendMs:first.at-5000,litMs:light(0),litDrop3Ms:light(3),litDrop7Ms:light(7)}
}

// Fill the input window with direction changes before the first ACK.
export function turn() {
  const game = round(), peer = game.seats[1]
  for (let i=0;i<5;i++) {
    game.until(i*22)
    peer.key('KeyD',i%2===0)
  }
  game.until(110)
  peer.key('KeyW')
  return game
}

function sample(pressMs) {
  const {seats:[host,peer,observer],until} = round()
  until(pressMs)
  peer.key('Space')
  until(pressMs+1000)
  assert.equal(peer.receipts.length,1)
  const ackMs = peer.receipts[0].at-pressMs
  assert.equal(ackMs,peer.receipts[0].ms)
  assert.equal(ackMs,host.litAt-pressMs+oneWayMs)
  for (const s of [peer,observer]) {
    assert.ok(s.snapshots.length>0)
    assert.equal(s.litAt,s.snapshots[0])
    assert.match(s.el('score').textContent,/1 \/ 6/)
  }
  return {pressMs,ackMs,litMs:peer.litAt-pressMs,observerMs:observer.litAt-pressMs}
}

export function replay() {
  const samples = Array.from({length:40},(_,i)=>sample(i*10))
  const {seats:[host],until} = turn()
  until(1110)
  const direction = host.direction()
  assert.deepEqual(direction,[1,-1])
  function summary(key) {
    const values = samples.map(s=>s[key]).sort((a,b)=>a-b)
    const half = values.length/2
    return {medianMs:(values[half-1]+values[half])/2,p95Ms:values[Math.ceil(values.length*.95)-1]}
  }
  const notes = [
    '三席虚拟时间，每局第二席按一次空格，40 局分别在开局后 0 至 390 ms 按键，步长 10 ms。单程固定 75 ms，游戏定时器按 33 ms 调度。',
    'ack 从按键到收到房主执行回执，lit 和 observer 从按键到第二、三席根据房主快照首次点亮界面。中位数取中间两项平均，P95 取升序第 38 项。',
    '运行生成的模板和助手，模拟页面元素与消息传递。没有测量真实绘制耗时、网络往返或公网延迟。',
    'refresh 对照关闭静止省流和模板默认设置。统计 30 秒静止、30 秒中第 5 秒起按住方向键 2 秒的房主完整快照次数。firstMoveSendMs 计按键到房主首次发出坐标变化，取决于按键时刻。另在静止 10 秒后点灯，比较正常及连续丢前 3 或 7 份点灯快照时的灯数更新时间。丢失持续到静止降频后，恢复可能更慢。'
  ]
  return {scope:'simulation',players:players.length,oneWayMs,stepMs,notes,direction,
    ack:summary('ackMs'),lit:summary('litMs'),observer:summary('observerMs'),samples,
    refresh:[refreshRun('regular',0),refreshRun('idle')]}
}

if (import.meta.main) {
  const result = replay()
  if (process.argv.includes('--json')) console.log(JSON.stringify(result))
  else {
    for (const note of result.notes) console.log(note)
    console.table({ack:result.ack,lit:result.lit,observer:result.observer})
    console.table(result.refresh)
    console.log('另测连续按放 D 后加按 W 一秒，房主记录的方向',result.direction)
  }
}
