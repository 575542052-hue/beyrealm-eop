'use strict'

// One instance per EOP 2.0 start. Every teammate can see these messages.
// The bridge supplies sender. A player ID inside the payload is never proof.
function createHostActions(session, send, apply) {
  const {id, selfId} = session
  const ids = s => s.players.map(p => p.id)
  let members = ids(session)
  const hostId = members[0], isHost = hostId === selfId
  if (!id || !selfId || !hostId || !members.includes(selfId) ||
      typeof send !== 'function' || typeof apply !== 'function') throw TypeError('请在 start 后提供会话、发送和裁决函数')
  const decisions = new Map()
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value)
  let closed = false, serial = 0, pending

  // One outstanding action per sender. A later serial supersedes every earlier
  // one, including timed-out messages arriving late. Keep just one decision.
  function decide(sender, packet) {
    const {seq, body} = packet
    const last = decisions.get(sender)
    if (last && last.seq >= seq) return last.seq === seq ? last : null
    const ack = {hostAction:'ack', run:id, to:sender, seq, status:'unknown'}
    decisions.set(sender, ack)
    try {
      const applied = apply(sender, body, seq)
      if (applied === true) ack.status = 'applied'
      if (applied === false) ack.status = 'rejected'
    } catch {
      // The game may already have changed. Never replay after an exception.
    }
    return ack
  }

  function complete(status) {
    const {resolve, start, seq, attempts, timer} = pending
    clearTimeout(timer)
    pending = null
    resolve({status, seq, attempts, elapsedMs:Math.round(performance.now() - start)})
  }

  function attempt() {
    const request = pending
    if (request.attempts === 3 || performance.now() - request.start >= 5600) return complete('timeout')
    request.attempts++
    const accepted = send(JSON.parse(request.json))
    if (pending !== request) return
    if (accepted !== true) return complete(request.attempts === 1 ? 'unsent' : 'unknown')
    const remaining = Math.max(0, 5600 - (performance.now() - request.start))
    request.timer = setTimeout(attempt, Math.min(remaining, 800 * 2 ** (request.attempts - 1)))
  }

  function submit(body) {
    if (closed || pending) return Promise.resolve({status:closed ? 'closed' : 'busy'})
    const seq = ++serial
    let json
    try {
      // Take an immutable wire snapshot so retries cannot change the action.
      json = JSON.stringify({hostAction:'request', run:id, seq, body}, (_, value) => {
        if (typeof value === 'number' && !Number.isFinite(value) ||
            ['undefined','function','symbol','bigint'].includes(typeof value)) throw TypeError()
        return value
      })
      if (!object(JSON.parse(json).body) || new TextEncoder().encode(json).length > 1024) throw TypeError()
    } catch {
      return Promise.resolve({status:'invalid'})
    }
    if (isHost) {
      const status = decide(selfId, JSON.parse(json)).status
      return Promise.resolve({status, seq, attempts:0})
    }
    return new Promise(resolve => {
      pending = {resolve, start:performance.now(), attempts:0, seq, json}
      attempt()
    })
  }

  function receive(message) {
    if (closed) return false
    if (message.type === 'roster') {
      const s = message.session
      if (s.id === id && s.selfId === selfId && members.every((v,i) => s.players[i]?.id === v)) members = ids(s)
      return false
    }
    const {sender, data} = message
    if (message.type !== 'state' || !['request','ack'].includes(data?.hostAction)) return false
    if (data.run !== id || sender === selfId || !members.includes(sender) ||
        !Number.isSafeInteger(data.seq) || data.seq <= 0) return true
    if (isHost && data.hostAction === 'request' && object(data.body)) {
      const ack = decide(sender, data)
      if (ack) send(ack)
    } else if (!isHost && sender === hostId && data.hostAction === 'ack' &&
        data.to === selfId && pending?.seq === data.seq &&
        ['applied','rejected','unknown'].includes(data.status)) complete(data.status)
    return true
  }

  function close() {
    closed = true
    if (pending) complete('closed')
    decisions.clear()
  }

  return Object.freeze({hostId, isHost, submit, receive, close})
}
