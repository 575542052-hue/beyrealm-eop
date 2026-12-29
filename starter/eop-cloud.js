// Optional game-side helper. Only the host owns the account and chooses the save slot.
;(() => {
  if (window.BeyrealmCloud) return
  const pending = new Map()
  const failure = error => ({ok:false, error})
  const errors = ['conflict','unavailable','invalid','unauthorized','limit']
  let origin, token, ready = false, active = false, closed = false, next = 0

  function jsonObject(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return
    try {
      const json = JSON.stringify(value, (_, item) => {
        if (['undefined','function','symbol','bigint'].includes(typeof item) ||
            (typeof item === 'number' && !Number.isFinite(item))) throw TypeError()
        return item
      })
      if (json[0] !== '{') return
      if (json.length > 16384 || new TextEncoder().encode(json).length > 16384) return failure('limit')
      return {ok:true, data:JSON.parse(json)}
    } catch {}
  }

  function settle(id, result) {
    const item = pending.get(id)
    if (!item) return
    clearTimeout(item.timer)
    pending.delete(id)
    item.resolve(result)
  }
  function close() {
    closed = true
    active = false
    for (const id of pending.keys()) settle(id, failure('unavailable'))
  }
  async function request(op, data, revision) {
    // Some hosts call the game's start callback before this script receives
    // the same Window message. Finish dispatching that event before checking.
    if (ready && !active && !closed) await new Promise(resolve => setTimeout(resolve, 0))
    if (!active || closed) return failure('unavailable')
    if (pending.size >= 4) return failure('limit')
    const message = {type:'cloudSave', op, requestId:++next}
    if (op === 'save') {
      if (!Number.isSafeInteger(revision) || revision < 0) return failure('invalid')
      const body = jsonObject(data)
      if (!body?.ok) return body || failure('invalid')
      message.data = body.data
      message.revision = revision
    }
    const id = message.requestId
    return new Promise(resolve => {
      const unavailable = () => settle(id, failure('unavailable'))
      pending.set(id, {resolve, timer:setTimeout(unavailable, 8000)})
      try { parent.postMessage({token, message}, origin) }
      catch { unavailable() }
    })
  }
  window.BeyrealmCloud = Object.freeze({
    loadSave: () => request('load'),
    saveGame: (data, revision) => request('save', data, revision),
    close
  })
  if (parent === window || !document.referrer) return
  try {
    const host = new URL(document.referrer)
    if (!['https:','http:'].includes(host.protocol) || host.origin === window.origin) return
    origin = host.origin
    token = new URLSearchParams(location.hash.slice(1)).get('eop')
    if (!token || token.length > 128) return
  } catch { return }
  window.addEventListener('pagehide', close)
  window.addEventListener('beyrealm:finish', close)
  // Never negotiate a second session or send save data as multiplayer state.
  window.addEventListener('message', event => {
    if (closed || !event.isTrusted || event.source !== parent ||
        event.origin !== origin || event.data?.token !== token) return
    const m = event.data.message
    if (!ready) {
      if (m?.type === 'welcome' && m.protocol === '2.0' && typeof m.capabilities?.lateJoin === 'boolean') ready = true
      return
    }
    if (m?.type === 'roster') return close()
    if (m?.type === 'start' && !active) {
      const s = m.session
      if (!Array.isArray(s?.players) || s.players.length !== 1 ||
          !s.selfId || s.players[0]?.id !== s.selfId || !s.id) return close()
      active = true
      return
    }
    if (!active || m?.type !== 'cloudSaveResult' || !pending.has(m.requestId)) return
    if (m.ok === false) return settle(m.requestId, failure(errors.includes(m.error) ? m.error : 'unavailable'))
    const data = m.data === null ? {ok:true,data:null} : jsonObject(m.data)
    if (m.ok !== true || !Number.isSafeInteger(m.revision) || m.revision < 0 ||
        !data?.ok || (m.revision === 0) !== (data.data === null))
      return settle(m.requestId, failure('invalid'))
    settle(m.requestId, {ok:true, revision:m.revision, data:data.data})
  }, true)
})()
