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
const defaultOneWayMs = 75, stepMs = 33
const roster = ['a','b','c'].map(id=>({id}))

// Interleave real game timers, key events, and EOP broadcasts on one clock.
// Measure the first DOM mutation, not a hypothetical browser paint time.
export function round({holdLightsMs=0,idleRefreshMs,blendMs,snapshotFault,oneWayMs=defaultOneWayMs,seatCount=roster.length}={}) {
  const players = roster.slice(0,seatCount)
  let now = 0
  const tasks = [], snapshotAttempts = [], packets = []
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
        getAttribute(name){return attrs.get(name)},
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
      const bytes = Buffer.byteLength(wire)
      assert.ok(bytes<=1024)
      packets.push({at:now,bytes})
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
    // Override only the option under study, before the first snapshot.
    if (!index && idleRefreshMs!==undefined) {
      const original = context.publisher
      context.publisher = send => original(send,{idleRefreshMs})
    }
    if (index && blendMs!==undefined) {
      const original = context.remoteView
      context.remoteView = boat => original(boat,{blendMs})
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
      position(i){
        const transform=el('boats').children[i].getAttribute('transform')
        return /^translate\((\d+) (\d+)\)$/.exec(transform).slice(1).map(Number)
      },
      direction(){return Array.from(runInContext('[boats[1].dx,boats[1].dy]',context))}
    }
  }
  const seats = players.map(seat)
  for (const s of seats) s.receive({type:'start',session:{id:'run',selfId:s.id,players}})
  return {seats,until,snapshotAttempts,packets}
}

// Drive seat 2, sample its SVG from seat 3 and compare against seat 1.
// Sweep release across a complete normal snapshot interval (eight ticks).
function motionRun(release,blendMs) {
  const {seats:[host,peer,observer],until,snapshotAttempts} = round({blendMs})
  peer.key('KeyD')
  const shown=[], local=[]
  let maxStep=0
  for (let t=0;t<=2400;t+=stepMs) {
    until(t)
    if (t===release) peer.key('KeyD',false)
    const [x]=observer.position(1)
    if (t>0) {
      assert.ok(x>=shown.at(-1),'forward motion must not jump back')
      if (t<=release) maxStep=Math.max(maxStep,x-shown.at(-1))
    }
    shown.push(x)
    local.push(peer.position(1))
  }
  const [target]=host.position(1)
  assert.ok(target>shown[0] && target<690)
  assert.equal(shown.at(-1),target)
  const settledAt=(1+shown.findLastIndex(x=>x!==target))*stepMs
  assert.ok(settledAt>=release)
  return {maxStep,stopMs:settledAt-release,snapshotAttempts,local}
}

export function motion() {
  const rows=[[],[]]
  for (let i=0;i<8;i++) {
    const release=(41+i)*stepMs
    const raw=motionRun(release,0), blend=motionRun(release)
    assert.deepEqual(blend.snapshotAttempts,raw.snapshotAttempts)
    assert.deepEqual(blend.local,raw.local)
    assert.ok(blend.stopMs>=raw.stopMs && blend.stopMs-raw.stopMs<=120+stepMs)
    rows[0].push(raw)
    rows[1].push(blend)
  }
  return rows.map((runs,i)=>{
    const times=runs.map(r=>r.stopMs).sort((a,b)=>a-b)
    return {policy:i?'blend':'instant',maxStep:Math.max(...runs.map(r=>r.maxStep)),
      stopMedianMs:(times[3]+times[4])/2,stopMaxMs:times.at(-1)}
  })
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
  assert.equal(ackMs,host.litAt-pressMs+defaultOneWayMs)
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
    'refresh 对照关闭静止省流和模板默认设置。统计 30 秒静止、30 秒中第 5 秒起按住方向键 2 秒的房主完整快照次数。firstMoveSendMs 计按键到房主首次发出坐标变化，取决于按键时刻。另在静止 10 秒后点灯，比较正常及连续丢前 3 或 7 份点灯快照时的灯数更新时间。丢失持续到静止降频后，恢复可能更慢。',
    'motion 对比直接显示与远端位置衔接。第二席向右匀速行驶，错开八个松键时刻。maxStep 为第三席相邻两次绘制间的最大横移量，按 SVG 坐标计。stopMedianMs 和 stopMaxMs 为从松键到第三席显示稳定在房主最终位置的中位和最大耗时，包含传输和显示等待。',
    'continuous 单独模拟双席、单程 3 ms、无丢包。房主持 D 移动，统计第 528 至 2640 ms 的 64 个逻辑步。hostStill 和 viewerStill 分别统计两端横坐标未变的步数，maxGapMs 和 maxStep 看队员视角的最长更新间隔和最大跳步。packets 和 bytes 统计该窗口内两席发出的游戏消息与 JSON 字节，不含传输开销。',
    '另测队员自己按 D，在第 24 至 31 步分别松键。rollbackPhases 统计松键后画面回退超过 1 个 SVG 单位的次数，stopMedianMs 和 stopMaxMs 看本机显示稳定到房主最终位置的耗时。模拟元素变化不代表实机帧率或公网质量。'
  ]
  return {scope:'simulation',players:roster.length,oneWayMs:defaultOneWayMs,stepMs,notes,direction,
    ack:summary('ackMs'),lit:summary('litMs'),observer:summary('observerMs'),samples,
    refresh:[refreshRun('regular',0),refreshRun('idle')],motion:motion(),continuous:continuous()}
}

if (import.meta.main) {
  const result = replay()
  if (process.argv.includes('--json')) console.log(JSON.stringify(result))
  else {
    for (const note of result.notes) console.log(note)
    console.table({ack:result.ack,lit:result.lit,observer:result.observer})
    console.table(result.refresh)
    console.table(result.motion)
    console.table([result.continuous])
    console.log('另测连续按放 D 后加按 W 一秒，房主记录的方向',result.direction)
  }
}

// Keep cadence separate from the single-light and final-position checks.
// Measure only steady travel, before the host reaches the edge of the board.
export function continuous() {
  const config = {seatCount:2,oneWayMs:3}
  const {seats:[host,viewer],until,packets,snapshotAttempts} = round(config)
  const warmup = 16*stepMs, steps = 64
  host.key('KeyD')
  until(warmup)
  let own=host.position(0)[0], remote=viewer.position(0)[0]
  let hostStill=0, viewerStill=0, lastChange=0, maxGapMs=0, maxStep=0
  for (let i=1;i<=steps;i++) {
    until(warmup+i*stepMs)
    const [h]=host.position(0), [x]=viewer.position(0)
    assert.ok(h>=own && h<690 && x>=remote)
    maxGapMs=Math.max(maxGapMs,(i-lastChange)*stepMs)
    maxStep=Math.max(maxStep,x-remote)
    if (h===own) hostStill++
    if (x===remote) viewerStill++
    else lastChange=i
    own=h
    remote=x
  }
  const sizes=packets.filter(p=>p.at>warmup).map(p=>p.bytes)
  const snapshots=snapshotAttempts.filter(p=>p.at>warmup).length

  // Release between different snapshots. Count a backwards excursion from
  // the highest displayed position, even if it happens over several ticks.
  const stops=[]
  let rollbackPhases=0, maxRollback=0
  for (let i=24;i<32;i++) {
    const {seats:[authority,peer],until:advance}=round(config)
    peer.key('KeyD')
    advance(i*stepMs)
    peer.key('KeyD',false)
    const shown=[]
    let high=0, rollback=0
    for (let j=0;j<=24;j++) {
      advance((i+j)*stepMs)
      const [x]=peer.position(1)
      shown.push(x)
      high=Math.max(high,x)
      rollback=Math.max(rollback,high-x)
    }
    const [target]=authority.position(1)
    assert.deepEqual(authority.direction(),[0,0])
    assert.ok(target>360 && target<690)
    assert.equal(shown.at(-1),target)
    if (rollback>1) rollbackPhases++
    maxRollback=Math.max(maxRollback,rollback)
    stops.push((1+shown.findLastIndex(x=>x!==target))*stepMs)
  }
  stops.sort((a,b)=>a-b)
  return {players:config.seatCount,rttMs:2*config.oneWayMs,stepMs,steps,hostStill,viewerStill,maxGapMs,maxStep,
    snapshots,packets:sizes.length,bytes:sizes.reduce((a,b)=>a+b,0),maxBytes:Math.max(0,...sizes),
    phases:stops.length,rollbackPhases,maxRollback,stopMedianMs:(stops[3]+stops[4])/2,stopMaxMs:stops.at(-1)}
}
