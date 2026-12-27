// Run with Node 24. No wall clock, browser, sockets or creator files.
import {readFile} from 'node:fs/promises'
import {runInNewContext} from 'node:vm'
import assert from 'node:assert/strict'

const source = await readFile(new URL('../starter/realtime.js',import.meta.url),'utf8')
const realtime = runInNewContext(source+'\ncreateRealtimeInputs',{TextEncoder})
const stepMs = 20

// Synthetic reference only. Send the latest direction and all outstanding
// actions every 100 ms, returning cumulative decisions on that same schedule.
// Retransmission and deduplication are present on BOTH sides of the comparison.
function periodic(session,send,apply,{onResult,now}) {
  const host = session.players[0].id, self = session.selfId
  const queue = [], pending = new Map(), ack = {}
  let seq = 0, pose = [0,0,0]
  return {
    act(body) { pending.set(++seq,body); return seq },
    move(x,y) { pose = [pose[0]+1,x,y] },
    receive(message) { queue.push(message) },
    step() {
      for (const {sender,data} of queue.splice(0)) {
        if (self===host) {
          const last = ack[sender] ??= {move:0,action:0}
          const [frame,x,y] = data.pose
          if (frame>last.move) {
            apply(sender,{kind:'move',x,y},frame)
            last.move=frame
          }
          for (const [n,body] of data.inputs) if (n>last.action) {
            apply(sender,{kind:'action',body},n)
            last.action=n
          }
        } else if (sender===host) {
          for (const n of pending.keys()) if (n<=data.ack[self]?.action) {
            pending.delete(n)
            onResult({kind:'action',seq:n,status:'applied'})
          }
        }
      }
      if (now()%100===0) send(self===host ? {ack} : {pose,inputs:[...pending]})
    },
    close() { pending.clear() }
  }
}

// One link per broadcasting seat. Delay/drops use the same virtual departure
// time rules for either implementation, without inspecting protocol fields.
export function table({players=2,oneWay=90,jitter=[0],spacing=0,loss=()=>false,
    disorder=false,stall=()=>false,decide=()=>true,adaptiveRetry=false,
    quickRecovery=false,timing=false,holdUntil=()=>0}={},factory=realtime) {
  let time = 0
  const roster = Array.from({length:players},(_,i)=>({id:'s'+i}))
  const frames = roster.map(()=>[]), executed = [], results = []
  const traffic = {sent:0,bytes:0,dropped:0,maxQueueMs:0}
  const seats = roster.map(({id},i)=>{
    let next = 0, last = 0
    function send(data) {
      const json = JSON.stringify(data), bytes = Buffer.byteLength(json)
      assert.ok(bytes<=1024,'EOP state exceeds 1024 bytes')
      traffic.sent++
      traffic.bytes+=bytes
      const start = Math.max(time,next)
      next = start+spacing
      traffic.maxQueueMs = Math.max(traffic.maxQueueMs,start-time)
      if (loss(start,i)) {traffic.dropped++;return true}
      const sample = Math.floor(start/stepMs)+i
      const due = start+oneWay+jitter[sample%jitter.length]
      last = disorder ? due : Math.max(due,last)
      for (let j=0;j<players;j++) if (j!==i) {
        const at=Math.max(last,holdUntil(last,i,j))
        frames[j].push({at,sender:id,json})
        if (disorder) frames[j].push({at:last+370,sender:id,json})
      }
      return true
    }
    return factory({id:'lab',selfId:id,players:roster},send,(sender,command,seq)=>{
      assert.equal(i,0,'only the host may execute inputs')
      executed.push({time,sender,command,seq})
      return decide(sender,command,seq)
    },{adaptiveRetry,quickRecovery,timing,now:()=>time,onResult:r=>results.push({...r,time,seat:i})})
  })
  function advance(ms) {
    assert.ok(ms>=0 && ms%stepMs===0)
    const end = time+ms
    for (; time<end; time+=stepMs) {
      for (const [i,seat] of seats.entries()) {
        if (stall(time,i)) continue
        const inbox = frames[i].sort((a,b)=>a.at-b.at)
        while (inbox[0]?.at<=time) {
          const {sender,json} = inbox.shift()
          seat.receive({type:'state',sender,data:JSON.parse(json)})
        }
        seat.step()
      }
    }
  }
  return {seats,advance,results,executed,traffic,close(){for (const seat of seats) seat.close()}}
}

const wan = {jitter:[0,20,-20,10,-10,30,-30]}
const profiles = {
  jitter:wan,
  loss:{...wan,loss:t=>t%1900<400},
  queue:{...wan,spacing:200},
  disorder:{oneWay:90,jitter:[180,-40,200,-60,140,-20,0],disorder:true},
  stall:{...wan,stall:(t,i)=>i===0 && t>=4000 && t<5000},
  long:{oneWay:2000},
  blackout:{loss:(_,i)=>i===0}
}

function simulate(profile,policy,factory) {
  const lab = table(profiles[profile],factory)
  const seat = lab.seats[1], submitted = new Map()
  const presses = 20
  let index = 0, moveIgnored = 0
  // Same 20 attempts, one every ~800 ms across all phases of the 100 ms
  // reference cadence. Allow eight seconds beyond the input window.
  for (let t=0;t<24000;t+=stepMs) {
    if (t<16000 && t%400===0 && seat.move(t%800 ? 0 : 1,0)===false) moveIgnored++
    if (index<presses && t===index*800+220+(index%5)*20) {
      const seq = seat.act({action:'pulse',index:++index})
      if (seq!==false) submitted.set(seq,t)
    }
    lab.advance(stepMs)
  }
  assert.equal(index,presses)
  const commands = lab.executed.filter(e=>e.command.kind==='action')
  const receipts = lab.results.filter(r=>r.kind==='action')
  const confirmed = receipts.filter(r=>r.status==='applied')
  const times = confirmed.map(r=>r.time-submitted.get(r.seq)).sort((a,b)=>a-b)
  const p = q=>times.length ? times[Math.ceil(q*times.length)-1] : null
  const row = {profile,policy,presses,miss:presses-submitted.size,moveIgnored,executions:commands.length,
    unique:new Set(commands.map(e=>e.command.body.index)).size,confirmed:times.length,
    unconfirmed:submitted.size-times.length,timeout:receipts.filter(r=>r.status==='timeout').length,
    p50Ms:p(.5),p95Ms:p(.95),...lab.traffic}
  if (factory===realtime) {
    const stats = seat.stats()
    for (const key of ['p50Ms','p95Ms']) assert.equal(stats[key],row[key])
    assert.equal(stats.unresolved,row.unconfirmed)
    assert.equal(stats.applied,row.confirmed)
  }
  lab.close()
  return row
}

export function compare() {
  return Object.keys(profiles).flatMap(profile=>[
    simulate(profile,'periodic',periodic),simulate(profile,'realtime',realtime)
  ])
}

// Hold one direction only, then release all queued replies in order. The
// congestion control case runs at a continuous five messages/s instead.
export function recoveryLab() {
  const rows=[]
  for (const profile of ['steady','brief','pause','limited','long']) {
    const until=profile==='brief'?1355:profile==='pause'?1580:0
    for (const quickRecovery of [false,true]) {
      const lab=table({players:3,oneWay:profile==='long'?500:20,quickRecovery,
        adaptiveRetry:true,spacing:profile==='limited'?200:0,
        holdUntil:(at,i,j)=>i===0 && j===1 && at>=1040 && at<until ? until : 0})
      const peer=lab.seats[1]
      const schedule=[0,260,520,780,1040,1660,1900,...Array.from({length:10},(_,i)=>2100+i*100)]
      let backoffAt=null,clearedAt=null
      for(let t=0;t<11000;t+=stepMs) {
        if(schedule.includes(t)) peer.act({at:t})
        lab.advance(stepMs)
        if(peer.stats().level) backoffAt??=t
        else if(backoffAt!==null) clearedAt??=t
      }
      const bySeq=new Map(lab.executed.map(e=>[e.seq,e.command.body.at]))
      assert.equal(bySeq.size,lab.executed.length)
      const applied=lab.results.filter(r=>r.status==='applied')
      const post=applied.filter(r=>bySeq.get(r.seq)>=1660).map(r=>r.elapsedMs).sort((a,b)=>a-b)
      const stats=peer.stats()
      rows.push({profile,quickRecovery,backoffAt,clearedAt,
        heldActionMs:applied.find(r=>bySeq.get(r.seq)===1040)?.elapsedMs??null,
        postP95Ms:post[Math.ceil(post.length*.95)-1]??null,postConfirmed:post.length,
        confirmed:applied.length,missed:stats.missed,unconfirmed:stats.unresolved,
        sent:lab.traffic.sent,maxQueueMs:lab.traffic.maxQueueMs})
      lab.close()
    }
  }
  return rows
}

// Compare exactly the same requests on the same clock. Each cycle starts
// with four clean exchanges and measures the fifth, including its retries.
export function retryLab() {
  const rows = []
  for (const profile of ['fast','input','ack','normal','slower']) {
    for (const adaptiveRetry of [false,true]) {
      let measured = false, lost = false
      const lag = [0]
      const lab = table({oneWay:profile==='normal'?80:20,jitter:lag,adaptiveRetry,
        loss(_,i) {
          if (!measured || lost || profile!==(i?'input':'ack')) return false
          lost=true
          return true
        }})
      const seat = lab.seats[1]
      for (let i=0;i<4;i++) {
        seat.act({i})
        lab.advance(600)
      }
      assert.equal(lab.results.length,4)
      const before = lab.traffic.sent
      if (profile==='slower') lag[0]=60
      measured=true
      seat.act({i:4})
      lab.advance(800)
      assert.equal(lab.executed.length,5)
      assert.equal(lab.results.length,5)
      assert.equal(lab.results[4].status,'applied')
      rows.push({profile,adaptiveRetry,confirmMs:lab.results[4].elapsedMs,
        sent:lab.traffic.sent-before,retries:lab.results[4].attempts-1})
      lab.close()
    }
  }
  return rows
}

// Three seats. Vary the point between game steps at which one key is pressed.
// Deliver before stepping so the 75 ms hop is exact, including at boundaries.
export function phases() {
  return ['none','input','ack'].map(drop=>{
    const times = [], packets = []
    for (let phase=0;phase<33;phase++) {
      let t=0, lost=false, sent=0, executed=0
      const players=[{id:'a'},{id:'b'},{id:'c'}], queue=[]
      const seats=players.map(({id})=>realtime({id:'phase',players,selfId:id},data=>{
        sent++
        if (!lost && data.rt===drop) {lost=true;return true}
        queue.push({due:t+75,sender:id,data:structuredClone(data)})
        return true
      },()=>{
        assert.equal(id,'a')
        executed++
        return true
      },{now:()=>t,onResult:r=>{
        assert.equal(executed,1)
        assert.equal(id,'b')
        assert.equal(r.status,'applied')
        times.push(r.elapsedMs)
      }}))
      for (;t<1200;t++) {
        if (t===phase) seats[1].act({action:'pulse'})
        while (queue[0]?.due===t) {
          const event=queue.shift()
          seats.forEach((s,i)=>{ if (players[i].id!==event.sender) s.receive({type:'state',...event}) })
        }
        if (t%33===0) for (const s of seats) s.step()
      }
      assert.equal(executed,1)
      assert.equal(times.length,phase+1)
      packets.push(sent)
      for (const s of seats) s.close()
    }
    times.sort((a,b)=>a-b)
    return {drop,confirmed:times.length,p50Ms:times[16],p95Ms:times[31],
      minSent:Math.min(...packets),maxSent:Math.max(...packets)}
  })
}

if (import.meta.main) {
  const notes = [
    'recoveryLab 三席 20 ms 步长，共 17 次动作。单程 20 ms，brief 和 pause 分别将首席至第二席的回传暂缓 315 和 540 ms。heldActionMs 计空档开始时的动作，postP95Ms 只计随后 12 次中的成功动作。limited 全程每席 5 条/秒，long 单程 500 ms。backoffAt、clearedAt 是首次退让和恢复的实验时刻，单位 ms。',
    'retryLab 使用 20 ms 步长。前四次动作正常，列出第五次的执行确认和广播。fast 单程 20 ms，input 或 ack 仅丢第五次的首份输入或回执，normal 单程 80 ms，slower 第五次起从 20 升至 80 ms。',
    'phases 单独测试三席，单程 75 ms、33 ms 一步，遍历 33 个按键时刻。none 正常，input 或 ack 丢首份输入或回执。minSent/maxSent 计广播包，含模拟丢弃。',
    '本机双席虚拟实验，20 ms 一步，共 24 秒。前 16 秒队员交替移动和停步共 40 次，尝试 20 次动作，房主允许全部动作。',
    'periodic 是合成参照，每 100 ms 发输入并定期回复，带重发和去重。没有使用任何旧版作品，也未测公网。',
    'jitter 单程 90±30 ms，loss 每 1900 ms 前 400 ms 丢弃，queue 人为限制每席 5 条/秒，stall 房主停转 1 秒。',
    'disorder 变化延迟并重复送达，long 单程 2 秒，blackout 丢弃全部房主回包。未指定时沿用 jitter 时延，blackout 单程固定 90 ms。限速只用于施压。',
    'p50Ms/p95Ms 从按键到房主应用后收到回执，只计已确认动作，采用升序最近秩。无样本为空。miss 是未受理动作数，unconfirmed 是受理后仍未确认数，timeout 单列超时通知。',
    '先比较 confirmed 和 miss，再比较延迟。moveIgnored 另列移动或停步因重复、队满或锁定而未入队的次数。',
    'executions / unique 为房主执行总数和不同动作数，sent / bytes 为双方广播次数和 JSON 总字节数，maxQueueMs 是限速增加的计划等待。'
  ]
  const rows = compare()
  if (process.argv.includes('--json')) console.log(JSON.stringify({scope:'simulation',notes,rows,phases:phases(),retryLab:retryLab(),recoveryLab:recoveryLab()}))
  else {
    for (const note of notes) console.log(note)
    console.table(rows)
    console.table(phases())
    console.table(retryLab())
    console.table(recoveryLab())
  }
}
