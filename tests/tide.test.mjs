import test from 'node:test'
import assert from 'node:assert/strict'
import {replay,round,turn} from './tide-lab.mjs'

test('三席点灯的 40 个按键时刻分别核对执行回执和权威快照',()=>{
  const {samples,ack,lit,observer} = replay()
  assert.equal(samples.length,40)
  assert.deepEqual(ack,{medianMs:166.5,p95Ms:180})
  assert.deepEqual(lit,ack)
  assert.deepEqual(observer,ack)
  for (const s of samples) {
    assert.ok(s.ackMs>=150 && s.ackMs<=183)
    assert.equal(s.litMs,s.ackMs)
    assert.equal(s.observerMs,s.litMs)
  }
})

test('仅收到执行回执时队员不提前点亮，快照送达后才改变画面',()=>{
  const {seats:[host,peer,observer],until} = round({holdLightsMs:220})
  peer.key('Space')
  until(220)
  assert.equal(peer.receipts.length,1)
  assert.ok(peer.el('pulse').disabled)
  peer.key('Space')
  assert.match(host.el('score').textContent,/1 \/ 6/)
  for (const s of [peer,observer]) {
    assert.equal(s.litAt,null)
    assert.match(s.el('score').textContent,/0 \/ 6/)
  }
  until(500)
  assert.equal(peer.receipts.length,1)
  assert.equal(peer.el('pulse').disabled,false)
  for (const s of [peer,observer]) {
    assert.equal(s.litAt,peer.receipts[0].at+220)
    assert.match(s.el('score').textContent,/1 \/ 6/)
  }
})

test('不同队员相邻点灯不会连续突发快照，也不会漏掉第二次进度',()=>{
  const {seats:[host,peer,observer],until} = round()
  peer.key('Space')
  until(33)
  observer.key('Space')
  until(350)
  for (const s of [host,peer,observer]) assert.match(s.el('score').textContent,/2 \/ 6/)
  assert.equal(peer.snapshots.length,2)
  assert.ok(peer.snapshots[1]-peer.snapshots[0]>=80)
})

test('快速连按 D 后加按 W 并保持一秒，房主收到最终斜向，松键后停止',()=>{
  const {seats:[host,peer],until} = turn()
  until(1110)
  assert.deepEqual(host.direction(),[1,-1])
  peer.key('KeyD',false)
  peer.key('KeyW',false)
  until(1600)
  assert.deepEqual(host.direction(),[0,0])
})

for (const pause of ['聊天','失焦']) test(pause+'时清除按键及排队方向，恢复后须重新按键',()=>{
  for (const at of [111,1110]) {
    const {seats:[host,peer],until} = turn()
    until(at)
    if (pause==='聊天') {
      peer.chat(true)
      peer.key('KeyA')
      peer.key('Space')
    } else peer.blur()
    until(at+600)
    assert.deepEqual(host.direction(),[0,0])
    if (pause==='聊天') peer.chat(false)
    until(at+1100)
    assert.deepEqual(host.direction(),[0,0])
    assert.equal(peer.receipts.length,0)
    peer.key('KeyA')
    until(at+1500)
    assert.deepEqual(host.direction(),[-1,0])
  }
})
