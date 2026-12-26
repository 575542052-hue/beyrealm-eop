import test from 'node:test'
import assert from 'node:assert/strict'
import {compare,table,phases,retryLab} from './realtime-lab.mjs'

const actions = lab => lab.executed.filter(e=>e.command.kind==='action')
const moves = lab => lab.executed.filter(e=>e.command.kind==='move')
const pulse = {action:'pulse'}

test('可选重试只在低等待链路提前补发。正常时不多发，线路突变时重复包不重复执行',()=>{
  const rows = retryLab()
  for (const profile of ['fast','input','ack','normal','slower']) {
    const [fixed,adaptive] = rows.filter(row=>row.profile===profile)
    if (profile==='input' || profile==='ack') {
      assert.equal(adaptive.confirmMs,160)
      assert.equal(fixed.confirmMs,260)
      assert.equal(adaptive.sent,fixed.sent)
    } else {
      assert.equal(adaptive.confirmMs,fixed.confirmMs)
      assert.equal(adaptive.retries,profile==='slower'?1:0)
      assert.equal(adaptive.sent,profile==='slower'?4:2)
    }
  }
})

test('自适应重试要有四份独立样本，重传后重新学习，空闲五秒或弱网时沿用原时机',()=>{
  const lag=[0]
  let drop=false
  const lab = table({adaptiveRetry:true,oneWay:20,jitter:lag,loss:(_,i)=>{
    if(!drop || !i) return false
    drop=false
    return true
  }})
  const act = (lose=false)=>{
    drop=lose
    assert.ok(lab.seats[1].act(pulse))
    lab.advance(1000)
    return lab.results.at(-1).elapsedMs
  }
  for(let i=0;i<3;i++) act()
  assert.equal(act(true),260)
  for(let i=0;i<3;i++) act()
  assert.equal(act(true),260) // retransmissions aren't samples
  for(let i=0;i<4;i++) act()
  assert.equal(act(true),160)
  assert.equal(act(true),260)
  for(let i=0;i<4;i++) act()
  lab.advance(5000)
  assert.equal(act(true),260)
  lag[0]=240
  act()
  assert.ok(lab.seats[1].stats().level>0)
  assert.equal(lab.executed.length,lab.results.length)
  lab.close()
})

test('三席 150 ms 往返不多重发，丢首个输入或回执后仍只结算一次',()=>{
  const [normal,input,ack]=phases()
  assert.equal(normal.minSent,2)
  assert.equal(normal.maxSent,2)
  for (const run of [input,ack]) {
    assert.ok(run.p95Ms<500 && run.p50Ms>normal.p50Ms)
    assert.equal(run.confirmed,33)
    assert.ok(run.maxSent<=4)
  }
})

test('固定时钟对照可重放，失败样本不会伪装为零延迟，去重后执行数可核对',()=>{
  const rows = compare()
  assert.deepEqual(rows,compare())
  for (const row of rows) {
    const note = row.profile+' '+row.policy
    assert.equal(row.miss+row.unconfirmed+row.confirmed,row.presses,note)
    assert.equal(row.executions,row.unique,note)
    assert.ok(row.executions>=row.confirmed && row.executions<=row.presses-row.miss,note)
    assert.ok(row.bytes>row.sent && row.sent>0,note)
    if (row.profile==='blackout') {
      assert.equal(row.confirmed,0,note)
      assert.equal(row.p50Ms,null,note)
      assert.equal(row.p95Ms,null,note)
      assert.ok(row.unconfirmed>0 && row.executions>0,note)
      if (row.policy==='realtime') assert.ok(row.timeout>0,note)
    } else {
      assert.ok(row.p95Ms>=row.p50Ms && row.p50Ms>0,note)
    }
    if (row.profile==='loss') assert.ok(row.dropped>0,note)
    if (row.profile==='long') assert.ok(row.p50Ms>=4000,note)
  }
  const pair = profile=>rows.filter(row=>row.profile===profile)
  const [periodic,realtime] = pair('jitter')
  assert.equal(realtime.confirmed,realtime.presses)
  assert.ok(realtime.p95Ms<periodic.p95Ms)
  assert.ok(pair('queue')[0].maxQueueMs>1000)
})

test('多席乱序和重复送达只结算一次，房主停转后仍按各席输入执行',()=>{
  const lab = table({players:5,oneWay:80,jitter:[260,-40,180,-60],disorder:true,
    stall:(t,i)=>i===0 && t<700})
  for (const seat of lab.seats.slice(1)) {
    assert.ok(seat.act({action:'a'})>0)
    lab.advance(40)
    assert.ok(seat.act({action:'b'})>0)
  }
  assert.equal(actions(lab).length,0)
  lab.advance(5000)
  assert.equal(actions(lab).length,8)
  for (let i=1;i<5;i++) {
    assert.deepEqual(actions(lab).filter(e=>e.sender==='s'+i).map(e=>e.command.body.action),['a','b'])
    assert.equal(lab.results.filter(r=>r.seat===i && r.status==='applied' && r.kind==='action').length,2)
  }
  lab.close()
})

test('聊天与失焦都要停止移动，恢复不复用旧方向，暂停期间继续处理回执',()=>{
  const lab = table(), [host,peer] = lab.seats
  assert.ok(peer.move(1,0)>0)
  lab.advance(400)
  assert.equal(moves(lab).at(-1).command.x,1)
  assert.ok(peer.act(pulse)>0)
  for (const seat of [host,peer]) seat.receive({type:'suspend',value:true})
  assert.equal(peer.move(-1,0),false)
  assert.equal(peer.act(pulse),false)
  lab.advance(1000)
  assert.equal(moves(lab).at(-1).command.x,0)
  assert.equal(actions(lab).length,1)
  assert.ok(lab.results.some(r=>r.kind==='action' && r.status==='applied'))
  for (const seat of [host,peer]) seat.receive({type:'suspend',value:false})
  const before = moves(lab).length
  lab.advance(500)
  assert.ok(moves(lab).slice(before).every(e=>e.command.x===0))
  assert.ok(peer.move(0,-1)>0)
  lab.advance(400)
  assert.equal(moves(lab).at(-1).command.y,-1)
  peer.stop()
  lab.advance(400)
  assert.equal(moves(lab).at(-1).command.y,0)
  lab.close()
})

test('移动中断后房主安全停止，操作未确认时关闭，重复关闭不再发包',()=>{
  const lab = table({loss:(t,i)=>i===1 && t>=300}), peer = lab.seats[1]
  peer.move(1,0)
  lab.advance(400)
  assert.ok(peer.act(pulse)>0)
  lab.advance(4000)
  const stop = moves(lab).at(-1)
  assert.equal(stop.seq,0)
  assert.equal(stop.command.x,0)
  assert.equal(actions(lab).length,0)
  lab.close()
  lab.close()
  const sent = lab.traffic.sent
  assert.equal(peer.act(pulse),false)
  assert.equal(peer.move(-1,0),false)
  lab.advance(6000)
  assert.equal(lab.traffic.sent,sent)
})

test('一席安全停止异常时限制到三次尝试，其他席同一步继续结算',()=>{
  const lab = table({players:3,oneWay:100,loss:(t,i)=>i===1 && t>=200,
    decide(sender,command,seq){
      if (seq===0) throw Error('stop failed')
      return true
    }})
  lab.seats[1].move(1,0)
  lab.advance(1500)
  lab.seats[2].act(pulse)
  lab.advance(300)
  assert.equal(lab.seats[0].stats().stopErrors,3)
  assert.equal(moves(lab).find(e=>!e.seq).time,actions(lab)[0].time)
  assert.equal(lab.seats[2].stats().applied,1)
  lab.close()
})

test('明确拒绝与处理异常各自回报，重复送达不重复执行',()=>{
  for (const status of ['rejected','unknown']) {
    const lab = table({disorder:true,decide(){
      if (status==='unknown') throw Error('uncertain')
      return false
    }})
    lab.seats[1].act(pulse)
    lab.advance(2000)
    assert.equal(actions(lab).length,1)
    assert.deepEqual(lab.results.filter(r=>r.kind==='action').map(r=>r.status),[status])
    lab.close()
  }
})

test('待确认队列已满仍保留急停位置，后续逻辑步依序处理方向和技能',()=>{
  const lab = table({oneWay:400}), peer = lab.seats[1]
  assert.ok(peer.move(1,0)>0)
  assert.equal(peer.move(1,0),false)
  for (let index=1;index<=4;index++) assert.ok(peer.act({...pulse,index})>0)
  assert.equal(peer.act(pulse),false)
  assert.ok(peer.stop()>0)
  lab.advance(3000)
  assert.deepEqual(actions(lab).map(e=>e.command.body.index),[1,2,3,4])
  assert.deepEqual(moves(lab).map(e=>e.command.x),[1,0])
  assert.equal(moves(lab)[1].seq,6)
  assert.equal(peer.stats().pending,0)
  lab.close()
})

test('迟到的确认不掩盖超时，待核对期间不换号重发',()=>{
  const lab = table({oneWay:3200}), peer = lab.seats[1]
  peer.act(pulse)
  lab.advance(8000)
  assert.equal(actions(lab).length,1)
  assert.deepEqual(lab.results.map(r=>r.status),['timeout'])
  assert.equal(peer.stats().stalled,true)
  assert.equal(peer.stats().unresolved,1)
  assert.equal(peer.stats().p95Ms,null)
  assert.equal(peer.act(pulse),false)
  lab.close()
})

test('长往返下持续移动不反复误停，正常停步后迟到的旧包不能恢复移动',()=>{
  for (const oneWay of [1000,2000]) {
    const lab = table({oneWay}), peer=lab.seats[1]
    peer.move(1,0)
    lab.advance(12000)
    assert.ok(moves(lab).length>1)
    assert.ok(moves(lab).every(e=>e.command.x===1))
    assert.ok(peer.stop()>0)
    lab.advance(5500)
    assert.equal(moves(lab).at(-1).command.x,0)
    lab.close()
  }
})

test('停顿超过六秒后，先收包或先按键均不能覆盖原有超时',()=>{
  for (const extra of [true,false]) {
    const lab=table({oneWay:100,stall:(t,i)=>i===1 && t>=20 && t<6400})
    const peer=lab.seats[1]
    peer.act(pulse)
    lab.advance(6300)
    if (extra) assert.equal(peer.act(pulse),false)
    lab.advance(1200)
    assert.deepEqual(lab.results.map(r=>[r.seq,r.status]),[[1,'timeout']])
    assert.equal(peer.stats().applied,0)
    lab.close()
  }
})

test('忽略伪造和跨局回执，无效字段不改变输入顺序或执行次数',()=>{
  const lab = table({players:3}), [host,peer] = lab.seats
  assert.equal(peer.move(Infinity,0),false)
  assert.equal(peer.act({action:'界'.repeat(45)}),false)
  const body = {...pulse}
  const seq = peer.act(body)
  body.action = 'changed'
  const packet = {rt:'ack',run:'lab',to:'s1',results:[[seq,'applied']]}
  assert.equal(peer.receive({type:'state',sender:'s0',data:{pose:1}}),false)
  peer.receive({type:'state',sender:'s2',data:packet})
  for (const change of [{run:'other'},{to:'s2'},{results:[[seq,'fake']]}])
    peer.receive({type:'state',sender:'s0',data:{...packet,...change}})
  assert.equal(peer.stats().pending,1)
  assert.equal(lab.results.length,0)
  for (const commands of [[[1,'m',2,0]],[[1,'a',null]],[[1,'a',pulse],[3,'a',pulse]]])
    host.receive({type:'state',sender:'s1',data:{rt:'input',level:0,run:'lab',commands}})
  lab.advance(60)
  assert.equal(lab.executed.length,0)
  lab.advance(500)
  assert.deepEqual(actions(lab).map(e=>e.command.body.action),['pulse'])
  assert.equal(peer.stats().applied,1)
  lab.close()
})
