'use strict'

// One instance per fixed EOP 2.0 roster. All commands are visible to the team.
// apply must synchronously finish the authoritative change before returning true.
function createRealtimeInputs(session, send, apply, options = {}) {
  const {id:run, selfId, players} = session
  const ids = players.map(p => p.id)
  const hostId = ids[0], isHost = hostId === selfId
  const {now = () => performance.now(), onResult = () => {}} = options
  const size = value => new TextEncoder().encode(JSON.stringify(value)).length
  const windowSize = 6
  const longest = Array.from({length:windowSize},()=>[Number.MAX_SAFE_INTEGER,'rejected'])
  if (!run || !selfId || !ids.includes(selfId) || ids.length > 5 || new Set(ids).size !== ids.length ||
      [send, apply, now, onResult].some(fn => typeof fn !== 'function') ||
      ids.some(to=>!to || size({rt:'ack',run,to,results:longest}) > 1024))
    throw TypeError('请提供本局固定名单、发送、同步裁决与计时函数')

  const spacing = [65,135,240,450]
  const queue = [], samples = []
  const peers = new Map(ids.map(id => [id,{
    seen:0, inbox:new Map(), results:[], timings:[], dirty:false, moving:false, lastMove:0, next:0, level:0
  }]))
  const totals = {actions:0, applied:0, rejected:0, retries:0, attempts:0, timeouts:0, missed:0, stopErrors:0}
  let serial = 0, paused = false, closed = false, stalled = false, stepping = false
  let x = 0, y = 0, held = 0, refresh = 0, level = 0, recovery = null
  let tokens = 2, refill = now(), lastFast = -Infinity, retryAt = 0
  let replyTokens = 2, replyRefill = refill, cursor = 0
  const adaptive = options.adaptiveRetry === true && !isHost
  const timing = options.timing === true
  const quick = options.quickRecovery === true && !isHost
  let clearCount = 0, lastClear = -Infinity, slowAt = null
  let estimate = null

  // Measure game acknowledgements, not network RTT. Only observe a command
  // sent once (Karn's rule), and take at most one observation per reply.
  function observe(ms,t) {
    if (!estimate || t-estimate.at >= 5000) {
      estimate = {mean:ms, deviation:ms/2, count:1, at:t}
      return
    }
    const delta = ms-estimate.mean
    estimate.deviation += (Math.abs(delta)-estimate.deviation)/4
    estimate.mean += delta/8
    estimate.count++
    estimate.at = t
  }

  function firstRetry(t) {
    if (!estimate || estimate.count < 4 || level || t-estimate.at >= 5000) return 210
    return Math.min(210,Math.max(120,Math.ceil(estimate.mean+Math.max(45,4*estimate.deviation))))
  }

  const object = v => v && typeof v === 'object' && !Array.isArray(v)
  const axis = v => Number.isFinite(v) && Math.abs(v) <= 1
  const positive = n => Number.isSafeInteger(n) && n > 0
  const valid = c => Array.isArray(c) && positive(c[0]) &&
    (c[1] === 'm' ? c.length === 4 && axis(c[2]) && axis(c[3]) :
      c[1] === 'a' && c.length === 3 && object(c[2]) && size(c[2]) <= 128)

  // Local, numeric-only observation for nettest. No player IDs or input data.
  function trace(event, item, ms, parts) {
    if (!isHost && item.cmd[1] === 'a' && typeof window !== 'undefined')
      window.dispatchEvent(new CustomEvent('beyrealm:input-sample',{
        detail:{event, seq:item.cmd[0], ms,...parts && {timing:parts}}
      }))
  }

  function pressure(ms, t) {
    const target = ms > 1800 ? 3 : ms > 850 ? 2 : ms > 450 ? 1 : 0
    if (quick && target) {
      // Only a short interruption on a previously responsive link qualifies.
      // Keep the original backoff for sustained pressure and long trips.
      if (!level) slowAt=clearCount>=2 && t-lastClear<5000 ? t : null
      if (target>1 || level>1) slowAt=null
      clearCount=0
    }
    if (target >= level) { level = target; recovery = null }
    else if (recovery === null) recovery = t
    else if (t - recovery >= 1800) { level--; recovery = null }
  }

  // A batch of delayed replies isn't evidence of recovery. Require two
  // separate, fresh, successful exchanges with an empty queue after each.
  function cleared(item,status,t) {
    if (level>1 || (level && (slowAt===null || t-slowAt>=1800))) slowAt=null
    if (t-lastClear>=5000) clearCount=0
    if (queue.length || item.at<=lastClear || (slowAt!==null && item.at<=slowAt) ||
        status!=='applied' || item.attempts!==1 || t-item.at>170) {
      clearCount=0
      return
    }
    lastClear=t
    if (++clearCount>=2 && level===1 && slowAt!==null) {
      level=0
      slowAt=recovery=null
      clearCount=0
    }
  }

  // The two clocks have independent origins. Only durations cross the wire.
  function breakdown(rows,item,elapsedMs) {
    if (!timing || item.attempts!==1 || !Array.isArray(rows) || rows.length>windowSize) return
    const matches=rows.filter(r=>Array.isArray(r) && r[0]===item.cmd[0])
    if (matches.length!==1 || matches[0].length!==3) return
    const [,hostApplyMs,replyWaitMs]=matches[0]
    const sendWaitMs=Math.floor(item.sentAt-item.at)
    if (![sendWaitMs,hostApplyMs,replyWaitMs].every(v=>Number.isSafeInteger(v) && v>=0 && v<=elapsedMs)) return
    const remainingMs=elapsedMs-sendWaitMs-hostApplyMs-replyWaitMs
    if (remainingMs>=0) return {sendWaitMs,hostApplyMs,replyWaitMs,remainingMs}
  }

  function finish(item, status, t, rows) {
    const seq = item.cmd[0], kind = item.cmd[1] === 'a' ? 'action' : 'move'
    const elapsedMs = Math.max(0, Math.round(t - item.at))
    let parts
    if (kind === 'action') {
      if (status === 'applied') {
        totals.applied++
        if (!isHost) {
          parts=breakdown(rows,item,elapsedMs)
          samples.push(elapsedMs)
          if (samples.length > 128) samples.shift()
        }
      }
      if (status === 'rejected') totals.rejected++
      if (status === 'timeout') totals.timeouts++
      trace(status,item,elapsedMs,parts)
    }
    onResult({seq,kind,status,elapsedMs,attempts:item.attempts,...parts && {timing:parts}})
  }

  // Check on entry as well as on steps. A delayed tab may receive a reply
  // before its first timer fires. Never time out a newly submitted command.
  function expire(t) {
    if (isHost || stalled || !queue.length || t - queue[0].at < 6000) return
    stalled = true
    for (const item of queue.splice(0)) {
      if (closed) break
      finish(item,'timeout',t)
    }
  }

  function flush(t) {
    expire(t)
    if (isHost || closed || stalled || !queue.length) return
    const age = t - queue[0].at
    if (age > 450) pressure(age,t)
    const fresh = queue.filter(item=>!item.attempts)
    if (!fresh.length && t < retryAt) return
    const stop = fresh.some(({cmd:c})=>c[1] === 'm' && !c[2] && !c[3])
    const fast = !level && t - lastFast >= 150 && fresh.some(item=>item.cmd[1] === 'a')
    tokens = Math.min(2, tokens + Math.max(0,t-refill) / spacing[level])
    refill = t
    if (tokens < (stop ? -1 : fast ? 0 : 1)) return
    if (tokens < 1 && fast) lastFast = t
    tokens--
    const commands = queue.map(item => item.cmd)
    const attempts = queue[0].attempts
    // Allow a normal round trip plus the host step before the first retry.
    // An extra command must not reset backoff on an older outstanding one.
    if (!fresh.length) estimate = null // Loss or a route change: relearn before shortening again.
    const delay = attempts===0 ? firstRetry(t) : Math.min(1200,120 * 2 ** Math.min(attempts,4))
    retryAt = t + Math.max(spacing[level],delay)
    if (stop) retryAt = Math.min(retryAt,t+Math.max(120,spacing[level]))
    const data = {rt:'input',run,level,commands,...held && {held}}
    for (const item of queue) {
      if ((adaptive || timing) && !item.attempts) item.sentAt = t
      if (item.cmd[1] === 'a') {
        totals.attempts++
        if (item.attempts) totals.retries++
        trace(item.attempts ? 'retry' : 'send',item,Math.round(t - item.at))
      }
      item.attempts++
    }
    // Even when the local bridge refuses a packet, retry only on budget.
    send(JSON.parse(JSON.stringify(data)))
  }

  function put(cmd, stop = false) {
    const t = now()
    expire(t)
    if (closed || stalled || (paused && !stop) || queue.length >= windowSize - (stop ? 0 : 1)) return false
    if (!positive(cmd[0])) return false
    // Reserve enough room for a final neutral direction in the same datagram.
    const commands = [...queue.map(item=>item.cmd),cmd]
    if (!stop) commands.push([Number.MAX_SAFE_INTEGER,'m',0,0])
    if (size({rt:'input',run,level:3,commands,...!stop && {held:Number.MAX_SAFE_INTEGER}}) > 1024) return false
    const item = {cmd,at:t,attempts:0}
    queue.push(item)
    serial++
    if (cmd[1] === 'a') { totals.actions++; trace('start',item,0) }
    else { x=cmd[2]; y=cmd[3]; held=stop ? 0 : serial; refresh=t+400 }
    if (isHost) peers.get(selfId).inbox.set(serial,{cmd})
    else flush(t)
    return cmd[0]
  }

  function enqueueAction(body) {
    if (!object(body)) return false
    let copy
    try {
      copy = JSON.parse(JSON.stringify(body,(_,v)=>{
        if (typeof v === 'number' && !Number.isFinite(v) ||
            ['undefined','function','symbol','bigint'].includes(typeof v)) throw TypeError()
        return v
      }))
    } catch { return false }
    if (!object(copy) || size(copy) > 128) return false
    return put([serial+1,'a',copy])
  }

  function act(body) {
    const seq = enqueueAction(body)
    if (!seq && !closed) {
      totals.missed++
      trace('miss',{cmd:[0,'a']},0)
    }
    return seq
  }

  function move(dx,dy) {
    if (!axis(dx) || !axis(dy) || (dx===x && dy===y)) return false
    return put([serial+1,'m',dx,dy],!dx && !dy)
  }
  const stop = () => move(0,0)

  function receive(message) {
    if (closed) return false
    if (message.type === 'suspend') {
      paused = message.value === true
      if (paused) stop()
      return false
    }
    const {sender,data} = message
    if (message.type !== 'state' || !['input','ack'].includes(data?.rt)) return false
    if (data.run !== run || sender === selfId || !peers.has(sender)) return true
    if (isHost && data.rt === 'input') {
      const p = peers.get(sender), list = data.commands
      if (!Array.isArray(list) || !list.length || list.length > windowSize ||
          !Number.isInteger(data.level) || !spacing[data.level] ||
          !list.every((c,i)=>valid(c) && (!i || c[0] === list[i-1][0]+1))) return true
      p.level = data.level
      p.lastInput = now()
      // While waiting for a slow acknowledgement, reassert the same held
      // direction. This may extend a lease, never restart a stopped player.
      if (p.moving && data.held === p.moveSeq) p.lastMove = now()
      for (const c of list) {
        const n = c[0]
        if (n <= p.seen) { p.dirty = true; continue }
        if (n <= p.seen + windowSize && !p.inbox.has(n)) p.inbox.set(n,{cmd:c,received:p.lastInput})
      }
    } else if (!isHost && sender === hostId && data.rt === 'ack' && data.to === selfId && !stalled) {
      const list = data.results
      if (!Array.isArray(list) || !list.length || list.length > windowSize ||
          !list.every((r,i)=>Array.isArray(r) && r.length===2 && positive(r[0]) &&
            ['applied','rejected','unknown'].includes(r[1]) && (!i || r[0]===list[i-1][0]+1))) return true
      const t = now()
      expire(t)
      let sampled = false
      for (const [seq,status] of list) {
        if (queue[0]?.cmd[0] !== seq || !queue[0].attempts) continue
        const item = queue.shift()
        pressure(t-item.at,t)
        if (adaptive && !sampled && item.attempts===1 && status==='applied') {
          observe(Math.max(0,t-item.sentAt),t)
          sampled = true
        }
        if (quick) cleared(item,status,t)
        finish(item,status,t,data.timing)
      }
    }
    return true
  }

  function execute(sender,p,t) {
    // One direction transition per logical step. A following action can
    // execute in this same step, but never jump ahead of a turn.
    for (let i=0;i<2;i++) {
      const {cmd,received} = p.inbox.get(p.seen+1) || {}
      if (!cmd || (i && cmd[1] !== 'a')) break
      const [seq,type,a,b] = cmd
      const command = type === 'm' ? {kind:'move',x:a,y:b} : {kind:'action',body:a}
      p.inbox.delete(seq)
      p.seen = seq
      let status = 'unknown'
      try {
        const done = apply(sender,command,seq)
        if (done === true) status='applied'
        if (done === false) status='rejected'
      } catch { /* May already have executed. Never run a second time. */ }
      if (closed) return
      if (type === 'm' && status === 'applied') {
        p.moving = !!(a||b)
        p.moveSeq = seq
        p.lastMove = t
        p.stopTries = 0
      }
      if (sender === selfId) finish(queue.shift(),status,now())
      else {
        p.results.push([seq,status])
        if (p.results.length > windowSize) p.results.shift()
        if (timing && type==='a' && status==='applied') {
          p.timings.push({seq,received,done:now()})
          if (p.timings.length>windowSize) p.timings.shift()
        }
        p.dirty = true
      }
      if (type === 'a') break
    }
    if (p.moving && t-p.lastMove >= 1500 && p.stopTries < 3) {
      p.stopTries++
      try { p.moving = apply(sender,{kind:'move',x:0,y:0},0) !== true }
      catch { p.moving = true }
      if (p.moving) totals.stopErrors++
    }
  }

  function replies(t) {
    replyTokens = Math.min(2, replyTokens + Math.max(0,t-replyRefill)/50)
    replyRefill = t
    for (let i=0;i<ids.length && replyTokens >= 1;i++) {
      const to = ids[cursor]
      cursor = (cursor+1)%ids.length
      const p = peers.get(to)
      if (!p.dirty || t < p.next) continue
      replyTokens--
      p.dirty = false
      p.next = t + (p.level ? spacing[p.level] : 20)
      const ack={rt:'ack',run,to,results:p.results.slice()}
      if (p.timings.length) {
        const sent=now()
        const rows=p.timings.splice(0).filter(r=>r.seq>=ack.results[0][0])
          .map(r=>[r.seq,Math.floor(r.done-r.received),Math.floor(sent-r.done)])
        // Never shorten the authoritative history to fit optional details.
        if (rows.length && size({...ack,timing:rows})<=1024) ack.timing=rows
      }
      if (send(ack) !== true) p.dirty = true
    }
  }

  function step() {
    if (closed || stepping) return
    stepping = true
    try {
      const t = now()
      if ((x||y) && !queue.length && t >= refresh) put([serial+1,'m',x,y])
      if (!isHost) return flush(t)
      for (const [sender,p] of peers) {
        execute(sender,p,t)
        if (closed) return
      }
      replies(now())
    } finally { stepping = false }
  }

  function stats() {
    const values = samples.slice().sort((a,b)=>a-b)
    const percentile = q=>values.length ? values[Math.ceil(values.length*q)-1] : null
    const t = now()
    const roomLevel = isHost ? Math.max(0,...Array.from(peers.values(),p=>t-p.lastInput<3000 ? p.level : 0)) : level
    return {...totals, level:roomLevel, stalled, pending:queue.length,
      unresolved:totals.actions-totals.applied-totals.rejected,
      p50Ms:percentile(.5),p95Ms:percentile(.95)}
  }

  function close() {
    closed = true
    queue.length = 0
    peers.clear()
  }
  return Object.freeze({hostId,isHost,move,stop,act,receive,step,stats,close})
}
