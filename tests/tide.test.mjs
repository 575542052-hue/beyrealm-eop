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

test('静止省流减少重复快照，恢复操作和丢三份点灯快照均不额外等一轮',()=>{
  const [regular,idle] = replay().refresh
  assert.equal(regular.idleSnapshots,114)
  assert.equal(regular.mixedSnapshots,regular.idleSnapshots)
  assert.ok(idle.idleSnapshots < regular.idleSnapshots/2)
  assert.ok(idle.mixedSnapshots > idle.idleSnapshots && idle.mixedSnapshots < regular.mixedSnapshots/2)
  assert.ok(idle.firstMoveSendMs>=75 && idle.firstMoveSendMs<=75+33)
  assert.equal(idle.litMs,regular.litMs)
  assert.equal(idle.litDrop3Ms,regular.litDrop3Ms)
  assert.ok(idle.litDrop3Ms>idle.litMs && idle.litDrop3Ms<1000)
  // Losing the whole 1.5 s of fast refreshes exposes the cost of idling.
  assert.ok(idle.litDrop7Ms>idle.litDrop3Ms && idle.litDrop7Ms<=regular.litDrop7Ms+1033)
})

test('开局和移动停止后先正常补发至少 1.5 秒，之后仍每秒发送完整位置',()=>{
  const {seats:[,peer],until,snapshotAttempts} = round()
  until(5000)
  peer.key('KeyD')
  until(6500)
  peer.key('KeyD',false)
  until(12500)
  assert.equal(snapshotAttempts[0].at,0)
  const x = frame=>frame.xy[1][0]
  const first = snapshotAttempts.findIndex(frame=>x(frame)!==x(snapshotAttempts[0]))
  const stopped = snapshotAttempts.findIndex(frame=>x(frame)===x(snapshotAttempts.at(-1)))
  assert.ok(first>0 && stopped>first && x(snapshotAttempts[stopped])<690)
  for (let i=1;i<snapshotAttempts.length;i++) {
    const frame = snapshotAttempts[i], prev = snapshotAttempts[i-1]
    const gap = frame.at-prev.at
    assert.ok(gap>=250 && gap<=1033)
    assert.ok(frame.tide>prev.tide)
    if (prev.at<1500 || (i>first && prev.at<snapshotAttempts[stopped].at+1500)) {
      assert.ok(gap<=283)
    } else if (i!==first) {
      assert.ok(gap>=1000)
      assert.deepEqual(frame.xy,prev.xy)
    }
  }
})

test('发送被拒绝不算成功，按正常间隔补发静止快照并优先重试点灯',()=>{
  let refusedAt = null, refusedLitAt = null
  const {seats:[,peer],until,snapshotAttempts} = round({snapshotFault({at,lit}){
    if (at>2400 && !refusedAt) { refusedAt=at; return 'reject' }
    if (lit && !refusedLitAt) { refusedLitAt=at; return 'reject' }
  }})
  until(6000)
  const retry = snapshotAttempts.find(frame=>frame.at>refusedAt)
  assert.ok(refusedAt && retry.at-refusedAt>=250 && retry.at-refusedAt<=283)
  peer.key('Space')
  until(6200)
  assert.equal(peer.receipts.length,1)
  assert.equal(peer.litAt,null)
  until(6500)
  assert.ok(refusedLitAt && peer.litAt-refusedLitAt>=80+75 && peer.litAt-refusedLitAt<=80+33+75)
  assert.match(peer.el('score').textContent,/1 \/ 6/)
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
