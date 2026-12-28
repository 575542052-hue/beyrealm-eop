import test from 'node:test'
import assert from 'node:assert/strict'
import {continuous,motion,replay,round,turn} from './tide-lab.mjs'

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
  // A held direction followed by a stop can insert a turn and a release.
  assert.equal(regular.mixedSnapshots,115)
  assert.ok(idle.idleSnapshots < regular.idleSnapshots/2)
  assert.ok(idle.mixedSnapshots > idle.idleSnapshots && idle.mixedSnapshots < regular.mixedSnapshots/2)
  assert.ok(idle.firstMoveSendMs>=75 && idle.firstMoveSendMs<=75+33)
  assert.equal(idle.litMs,regular.litMs)
  assert.equal(idle.litDrop3Ms,regular.litDrop3Ms)
  assert.ok(idle.litDrop3Ms>idle.litMs && idle.litDrop3Ms<1000)
  // Losing the whole 1.5 s of fast refreshes exposes the cost of idling.
  assert.ok(idle.litDrop7Ms>idle.litDrop3Ms && idle.litDrop7Ms<=regular.litDrop7Ms+1033)
})

test('只衔接其他船的显示位置，减少最大跳步并量出停步延后',()=>{
  const [instant,blend]=motion()
  assert.equal(instant.maxStep,47)
  assert.ok(blend.maxStep<=13)
  assert.ok(blend.maxStep<instant.maxStep/3)
  assert.ok(blend.stopMedianMs>instant.stopMedianMs)
  assert.ok(blend.stopMaxMs<=instant.stopMaxMs+120+33)
})

// Feed known full snapshots through the normal receiver, suppressing the
// clock-driven host frames for these two tests.
function remoteFrames() {
  const {seats:[,,viewer],until}=round({snapshotFault:()=> 'drop'})
  function frame(at,tide,x,y=180,lit=0) {
    until(at)
    viewer.receive({type:'state',sender:'a',data:{tide,lit,xy:[[142,180],[x,y],[578,180]]}})
  }
  return {viewer,until,frame}
}

test('聊天中提前到达的快照从上次显示的位置衔接，灯数立即更新，静止立即对齐',()=>{
  const {viewer,until,frame}=remoteFrames()
  viewer.chat(true)
  frame(0,1,360)
  frame(250,2,402,180,1)
  assert.equal(viewer.litAt,250)
  assert.match(viewer.el('score').textContent,/1 \/ 6/)
  until(264)
  const x=viewer.position(1)[0]
  assert.ok(x>360 && x<402)
  frame(274,1,690,300,1) // stale
  frame(278,3,900,180,3) // out of bounds
  frame(280,3,418,201,3)
  assert.match(viewer.el('score').textContent,/2 \/ 6/)
  until(297)
  const [next,y]=viewer.position(1)
  assert.ok(next>x && next<402 && y>180 && y<201)
  frame(310,4,418,201,3)
  until(330)
  assert.deepEqual(viewer.position(1),[418,201])
  viewer.chat(false)
  until(495)
  assert.deepEqual(viewer.position(1),[418,201])
})

test('首包、跳号、大位移、长空档、同刻补帧和终局在下一次绘制对齐',()=>{
  const {viewer,until,frame}=remoteFrames()
  for (const [at,tide,x] of [[0,1,374],[250,3,383],[520,4,570],[1000,5,593]]) {
    frame(at,tide,x)
    until(at+33)
    assert.deepEqual(viewer.position(1),[x,180])
  }
  frame(1270,6,604)
  frame(1270,7,623)
  until(1303)
  assert.deepEqual(viewer.position(1),[623,180])
  frame(1530,8,642,180,63)
  assert.match(viewer.el('score').textContent,/6 \/ 6/)
  until(1563)
  assert.deepEqual(viewer.position(1),[642,180])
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
    const turn=JSON.stringify(frame.dir)!==JSON.stringify(prev.dir)
    assert.ok(gap>=(turn ? 80 : 250) && gap<=1033)
    if (i===stopped) assert.ok(turn && gap<250)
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

test('双席模拟往返 6 ms，队员看到房主匀速移动不再周期性停住',()=>{
  const row=continuous()
  assert.equal(row.players,2)
  assert.equal(row.rttMs,6)
  assert.equal(row.steps,64)
  assert.equal(row.hostStill,0)
  assert.equal(row.viewerStill,0)
  assert.ok(row.maxGapMs<=2*row.stepMs)
  assert.ok(row.maxStep<=13)
  assert.ok(row.snapshots>0 && row.packets>=row.snapshots)
  assert.ok(row.bytes>=row.maxBytes && row.maxBytes>0 && row.maxBytes<=1024)
})

test('双席模拟往返 6 ms，队员在八个不同相位松键，本机画面不向旧位置回拉',()=>{
  const row=continuous()
  assert.equal(row.phases,8)
  assert.equal(row.rollbackPhases,0)
  assert.ok(row.maxRollback<=1)
  assert.ok(row.stopMedianMs<=280.5 && row.stopMaxMs<=330)
})

test('移动提示只影响显示，丢失更新后有界停住，缺失、异常方向和终局不会继续推演',()=>{
  const {seats:[,viewer],until}=round({seatCount:2,snapshotFault:()=> 'drop'})
  function frame(tide,x,dir,lit=0) {
    viewer.receive({type:'state',sender:'a',data:{tide,lit,xy:[[x,180],[360,180]],dir}})
  }
  const right=[[1,0],[0,0]]
  frame(1,142)
  until(1000)
  frame(2,148,right)
  until(1330)
  const held=viewer.position(0)[0]
  assert.ok(held>148 && held<=148+Math.ceil(175*.165))
  until(2200)
  assert.equal(viewer.position(0)[0],held)
  assert.match(viewer.el('score').textContent,/0 \/ 6/)
  let t=2200,seq=3,x=200
  for (const dir of [undefined,[[1,0]],[[8,1],[0,0]],[[0,'1'],[0,0]],null,right]) {
    x+=15
    frame(seq++,x,dir,dir===right?63:0)
    until(t+=330)
    assert.deepEqual(viewer.position(0),[x,180])
  }
  assert.match(viewer.el('score').textContent,/6 \/ 6/)
})

test('连续变向受限频，停止后全员位置与房主一致，静止包不带方向',()=>{
  const {seats:[host,viewer],until,snapshotAttempts}=round({seatCount:2,oneWayMs:3})
  for (let i=0;i<28;i++) {
    host.key('KeyD',i%2===0)
    until((i+1)*33)
  }
  until(1600)
  assert.ok(snapshotAttempts.some(s=>s.dir))
  assert.ok(snapshotAttempts.every((s,i,a)=>!i || s.at-a[i-1].at>=80))
  assert.equal(snapshotAttempts.at(-1).dir,undefined)
  assert.deepEqual(viewer.position(0),host.position(0))
})
