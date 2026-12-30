import {test} from 'node:test'
import assert from 'node:assert/strict'
import R from '@dimforge/rapier3d-compat'
import {Vector3} from 'three'
import {joinZ} from '../src/chambers.ts'
import {shaftX,shaftZ,exitHeight} from '../src/shaft.ts'
import {Simulation} from '../src/simulation.ts'

await R.init()

// Drive the same movement, aim and interaction methods as the browser.
function play(t,level) {
  const sim = new Simulation(level)
  t.after(()=>sim.world.free())
  const room = sim.chamber
  const still = new Vector3()
  const forward = new Vector3(0,-.32,-1).normalize()
  const east = new Vector3(1,-.32,0).normalize()
  const aim = b=> new Vector3().copy(b.body.translation()).sub(sim.eye()).normalize()
  function wait(n,dir=forward,rewind=false) {
    for(let i=0;i<n;i++) sim.step(still,dir,false,rewind)
  }
  function walk(x,z,dir=forward) {
    for(let i=0;i<250;i++) {
      const p = sim.player.translation()
      const move = new Vector3(x-p.x,0,z-p.z)
      if(move.length()<.06) return
      sim.step(move.normalize(),dir,false,false)
    }
    assert.fail('Could not reach '+[x,z]+' from '+JSON.stringify(sim.player.translation()))
  }
  function grab(b) {
    sim.interact(aim(b))
    assert.ok(sim.held===b)
  }
  function drop(i,dir=forward) {
    wait(40,dir)
    sim.interact(dir)
    wait(70)
    assert.ok(room.pads[i].active,'pad '+i+' not pressed')
    assert.ok(room.gate.isEnabled())
  }
  function restore() {
    for(let i=0;i<500 && !room.solved;i++) wait(1,forward,true)
    assert.ok(room.solved,'rewind stopped at '+sim.tick+' blocker '+JSON.stringify(sim.blocker?.translation()))
    wait(6,forward,true)
    wait(55)
    assert.ok(room.solved)
    assert.equal(room.doorOpen,1)
  }
  return {sim,room,aim,wait,walk,grab,drop,restore,east}
}

test('Recall: both bridges, a ranged shot, rewind, and the exit lock',t=>{
  const {sim,room,aim,wait,walk,grab,drop,restore} = play(t,1)
  const [cube] = sim.blocks
  sim.fire(aim(cube),'freeze')
  assert.ok(!cube.frozen)
  grab(cube)
  walk(2.25,14.6)
  drop(0)
  walk(0,12)
  walk(0,1.3)
  sim.fire(aim(cube),'impulse')
  wait(55)
  assert.ok(!room.gate.isEnabled())
  assert.equal(room.extension,0)
  walk(0,-1.3)
  restore()
  assert.equal(room.extension,1)
  walk(0,room.exitZ-1.24)
  wait(60)
  assert.ok(room.purge>0)
  assert.equal(room.doorOpen,0)
  const before = sim.player.translation()
  walk(.6,before.z-1)
  assert.ok(sim.player.translation().x>.5)
  const still = sim.player.translation()
  wait(18)
  assert.equal(sim.level,2)
  assert.ok(sim.player.translation().z>joinZ)
  assert.ok(Math.abs(sim.player.translation().z-still.z)<.01)
  assert.ok(room.frontOpen>0 && room.frontOpen<1)
  wait(50)
  assert.equal(room.frontOpen,1)
  walk(0,joinZ-2)
  const [a]=sim.blocks
  grab(a)
  const [px,pz]=sim.chamber.worldXZ(2.6,4.6)
  walk(px,pz)
  drop(0)
  finishShaft({sim,walk,grab,aim,wait},true)
})

function finishShaft({sim,walk,grab,aim,wait},linked) {
  const room=sim.chamber
  const shaft=room.shaft
  const [a,b]=sim.blocks
  const forward=new Vector3(0,-.32,-1).normalize()
  if(linked) forward.applyAxisAngle(new Vector3(0,1,0),Math.PI/2)
  const go=(x,z)=>walk(...room.worldXZ(x,z),forward)
  go(-2,5)
  sim.fire(aim(a),'impulse')
  wait(55)
  assert.ok(!room.gate.isEnabled())
  go(-4.5,8.6)
  grab(b)
  go(-3,-2)
  go(shaftX,shaftZ+2.24)
  wait(40,forward)
  sim.interact(forward)
  wait(85)
  assert.ok(shaft.lower,JSON.stringify(b.body.translation()))
  assert.ok(!room.solved)
  sim.fire(aim(b),'freeze')
  assert.ok(b.frozen)
  for(let i=0;i<500 && !shaft.captured;i++) wait(1,forward,true)
  assert.ok(shaft.captured===b.body,'failed at '+sim.tick+' '+JSON.stringify(sim.blocker?.translation()))
  assert.equal(shaft.opening,1)
  assert.ok(!room.solved)
  // Over-rewind the room while the frozen cube keeps its own history.
  for(let i=0;i<500 && sim.tick;i++) wait(1,forward,true)
  assert.equal(sim.tick,0)
  wait(140,forward,true)
  assert.equal(shaft.height,0)
  go(0,shaftZ+2.24)
  go(0,shaftZ)
  wait(10)
  assert.ok(shaft.aboard)
  wait(42,forward,true)
  assert.equal(sim.tick,0)
  sim.fire(aim(b),'freeze')
  assert.ok(!b.frozen)
  assert.ok(sim.canRewind)
  for(let i=0;i<100&&!room.solved;i++) wait(1,forward,true)
  assert.ok(room.solved,JSON.stringify(b.body.translation()))
  wait(150)
  assert.equal(shaft.height,exitHeight)
  assert.ok(sim.player.translation().y>exitHeight+.85)
  assert.equal(room.doorOpen,1)
  go(0,-11.45)
  wait(1)
  assert.ok(room.purge>0)
}

test('Out of Sync: freeze over the pit, thaw at tick zero and ride up',t=>{
  const controls=play(t,2)
  const {sim,walk,grab,drop,east}=controls
  grab(sim.blocks[0])
  walk(2.6,4.6,east)
  drop(0,east)
  finishShaft(controls,false)
})

test('an unfrozen falling cube cannot call the lift, even if pre-staged',t=>{
  const {sim,room,wait}=play(t,2)
  const [a,b]=sim.blocks
  const [near]=room.pads
  b.body.setTranslation({x:shaftX,y:1,z:shaftZ},true)
  wait(100)
  assert.ok(room.shaft.lower)
  assert.ok(room.gate.isEnabled())
  a.body.setTranslation({x:near.x,y:.58,z:near.z},true)
  wait(120)
  assert.equal(room.shaft.opening,1)
  assert.ok(!room.shaft.captured)
  assert.ok(!room.solved)
  assert.ok(b.body.translation().y < -5)
  assert.equal(room.doorOpen,0)
})

test('a pit has no invisible crossing when the pad is empty',t=>{
  const {sim,room} = play(t,1)
  const move = new Vector3(0,0,-1)
  for(let i=0;i<150;i++) sim.step(move,move,false,false)
  assert.equal(room.extension,0)
  assert.ok(sim.player.translation().y < -5)
})

test('an airlock consumes carried cargo after the seal closes',t=>{
  const {sim,room,grab,wait}=play(t,1)
  grab(sim.blocks[0])
  room.doorOpen=1
  room.door.setEnabled(false)
  sim.player.setTranslation({x:0,y:.9,z:room.exitZ-1.3},true)
  const cargo = sim.held
  cargo.body.setTranslation({x:0,y:1,z:room.exitZ-3.3},true)
  wait(35)
  assert.equal(room.doorOpen,0)
  assert.ok(sim.held)
  wait(60)
  assert.equal(sim.held,undefined)
  assert.ok(!sim.blocks.includes(cargo))
  assert.equal(sim.blocks.length,2)
})

test('a brief pad signal calls the lift, and the upper sensor waits for boarding',t=>{
  const {sim,room,wait,aim,walk}=play(t,2)
  const [a,b]=sim.blocks
  const shaft=room.shaft
  sim.player.setTranslation({x:shaftX,y:.91,z:shaftZ+2.3},true)
  b.body.setTranslation({x:shaftX,y:1,z:shaftZ},true)
  wait(90)
  sim.fire(aim(b),'freeze')
  assert.ok(b.frozen)
  a.body.setTranslation({x:4.6,y:.58,z:4.6},true)
  wait(3)
  assert.ok(!shaft.captured)
  a.body.setTranslation({x:6.4,y:.58,z:4.6},true)
  wait(170)
  assert.ok(shaft.captured===b.body)
  assert.equal(shaft.height,0)
  sim.fire(aim(b),'freeze')
  wait(22)
  assert.ok(b.body.translation().y<-3.6)
  for(let i=0;i<80&&!room.solved;i++) wait(1,undefined,true)
  assert.ok(room.solved)
  wait(55)
  assert.equal(shaft.height,0)
  walk(0,shaftZ+2.3)
  walk(0,shaftZ)
  wait(145)
  assert.equal(shaft.height,exitHeight)
  assert.ok(sim.player.translation().y>exitHeight+.85)
})

test('a tumbling cube can rewind through its first shelf impact',t=>{
  const {sim,room,wait}=play(t,2)
  const cube=sim.blocks[1].body
  cube.setTranslation({x:shaftX,y:1,z:shaftZ},true)
  cube.setLinvel({x:-3,y:0,z:-2},true)
  cube.setAngvel({x:1,y:2,z:1},true)
  wait(130)
  assert.ok(room.shaft.lower)
  wait(43,undefined,true)
  assert.equal(sim.blocked,false)
  assert.equal(sim.tick,1)
  assert.ok(cube.translation().y>.9)
})

test('the entrance field senses airborne cube centres inside its rectangular outline',t=>{
  const {sim,room,wait}=play(t,2)
  const cube=sim.blocks[0].body
  const f=room.pads[0]
  cube.setTranslation({x:f.x+1,y:1.1,z:f.z+1},true)
  wait(1)
  assert.ok(f.active)
  cube.setTranslation({x:f.x,y:1.4,z:f.z},true)
  wait(1)
  assert.ok(!f.active)
})

test('the shelf leaves a rewind path for a cube that fell below it',t=>{
  const {sim,room,wait}=play(t,2)
  const [a,b]=sim.blocks
  const f=room.pads[0]
  a.body.setTranslation({x:f.x,y:.58,z:f.z},true)
  wait(50)
  b.body.setTranslation({x:shaftX,y:1,z:shaftZ},true)
  wait(110)
  assert.ok(b.body.translation().y<-7)
  a.body.setTranslation({x:6.4,y:.58,z:f.z},true)
  wait(75)
  assert.equal(room.shaft.opening,1)
  wait(61,undefined,true)
  assert.equal(sim.blocked,false)
  assert.ok(b.body.translation().y>0)
})
