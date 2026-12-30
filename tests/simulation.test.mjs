import {test} from 'node:test'
import assert from 'node:assert/strict'
import R from '@dimforge/rapier3d-compat'
import {Vector3} from 'three'
import {Simulation, barrier, plate, lift, size} from '../src/simulation.ts'

await R.init()
const still = new Vector3()
const look = new Vector3(0,-.27,-1).normalize()

function setup(t) {
  const sim = new Simulation()
  t.after(()=>sim.world.free())
  return sim
}

test('pick up during rewind, drop and continue back to the original position', t=>{
  const sim = setup(t)
  const cube = sim.blocks[0]
  const start = cube.body.translation()
  sim.interact(look)
  assert.equal(sim.held,cube)
  for(let i=0;i<30;i++) sim.step(still,look,false,false)
  sim.interact(look)
  sim.step(still,look,false,true)
  assert.ok(cube.body.translation().z > start.z+.8)
  sim.interact(look)
  assert.equal(sim.held,cube)
  assert.equal(sim.rewinding,false)
  assert.ok(cube.body.isDynamic())
  sim.interact(look)
  for(let i=0;i<20;i++) sim.step(still,look,false,true)
  assert.equal(sim.tick,0)
  assert.deepEqual(cube.body.translation(),start)
})

test('rewind restores motion and branches without resetting the ordinary cube',t=>{
  const sim = setup(t)
  const [cube,other] = sim.blocks
  for(const b of sim.blocks) b.body.setLinvel({x:0,y:5,z:0},true)
  sim.step(still,look,false,false)
  const velocity = cube.body.linvel()
  for(let i=0;i<12;i++) sim.step(still,look,false,false)
  for(let i=0;i<4;i++) sim.step(still,look,false,true)
  sim.resume()
  assert.deepEqual(cube.body.linvel(),velocity)
  assert.ok(other.body.translation().y > cube.body.translation().y+.4)
  assert.equal(cube.history.at(-1).tick,1)
  sim.step(still,look,false,false)
  assert.equal(cube.history.at(-1).tick,2)
})

test('a changed barrier stops rewind at the last safe sample and preserves earlier history', t=>{
  const sim = setup(t)
  const cube = sim.blocks[0]
  sim.interact(look)
  for(let i=0;i<150;i++) sim.step(new Vector3(0,0,-1),look,false,false)
  sim.interact(look)
  assert.ok(cube.body.translation().z < barrier.z - 1)
  for(let i=0;i<60;i++) sim.step(new Vector3(0,0,1),look,false,false)
  sim.manualWall = true
  for(let i=0;i<60;i++) sim.step(still,look,false,true)
  assert.ok(sim.blocked)
  const stopped = sim.tick
  const limit = barrier.z - (barrier.depth+size)/2
  assert.ok(Math.abs(cube.body.translation().z-limit)<.1)
  sim.step(still,look,false,true)
  assert.equal(sim.tick,stopped)
  sim.manualWall = false
  sim.step(still,look,false,true)
  assert.equal(sim.tick,stopped-3)
  assert.ok(!sim.blocked)
})

test('a weighted plate raises the barrier only after the player clears it',t=>{
  const sim = setup(t)
  const gray = sim.blocks[1].body
  gray.setTranslation({x:plate.x,y:size/2,z:plate.z},true)
  sim.player.setTranslation({x:0,y:.91,z:barrier.z},true)
  sim.step(still,look,false,false)
  assert.ok(sim.pressed)
  assert.ok(!sim.wall.isEnabled())
  sim.player.setTranslation({x:0,y:.91,z:0},true)
  sim.step(still,look,false,false)
  assert.ok(sim.wall.isEnabled())
  gray.setTranslation({x:2,y:size/2,z:0},true)
  sim.step(still,look,false,false)
  assert.ok(!sim.wall.isEnabled())
})

function droppedPlatform(t, player) {
  const sim = setup(t)
  const [platform, gray] = sim.blocks
  const rider = player ? sim.player : gray.body
  const offset = size/2 + (player ? .9 : size/2)
  const start = platform.body.translation()
  platform.body.setTranslation({...start, y:3.5}, true)
  platform.history.length = 0
  platform.record(0)
  for(let i=0;i<120;i++) sim.step(still,look,false,false)
  const p = platform.body.translation()
  rider.setTranslation({...p, y:p.y+offset}, true)
  for(let i=0;i<60;i++) sim.step(still,look,false,false)
  return {sim, rider, platform:platform.body, gap:()=>rider.translation().y-platform.body.translation().y-offset}
}

for (const player of [true,false]) {
  test(`rewinding a drop keeps the ${player?'player':'gray cube'} on top`,t=>{
    const {sim, platform, gap} = droppedPlatform(t,player)
    let separation = 0
    for(let i=0;i<90;i++) {
      sim.step(still,look,false,true)
      separation = Math.max(separation,Math.abs(gap()))
    }
    assert.ok(platform.translation().y > 3.49)
    assert.ok(separation < .03, `maximum gap: ${separation} m`)
  })
}

test('releasing rewind during a fast ascent leaves no launch velocity',t=>{
  const {sim, platform, rider} = droppedPlatform(t,true)
  while (sim.tick && platform.translation().y < 1.2) sim.step(still,look,false,true)
  assert.ok(platform.linvel().y > 10)
  sim.step(still,look,false,false)
  assert.ok(rider.linvel().y < .1)
})

test('the player can still jump during the lift',t=>{
  const {sim, platform, rider, gap} = droppedPlatform(t,true)
  while (sim.tick && platform.translation().y < 1.2) sim.step(still,look,false,true)
  sim.step(still,look,true,true)
  assert.ok(gap() > .07)
  assert.ok(rider.linvel().y > 5 && rider.linvel().y <= 6)
})

test('the rewinding cube still pushes the gray cube sideways',t=>{
  const sim = setup(t)
  const [platform, gray] = sim.blocks
  const start = platform.body.translation()
  for(let i=0;i<60;i++) {
    platform.body.setLinvel({x:3,y:0,z:0},true)
    sim.step(still,look,false,false)
  }
  gray.body.setTranslation({...start,x:start.x+1.4},true)
  for(let i=0;i<20;i++) sim.step(still,look,false,true)
  assert.ok(gray.body.translation().x < start.x)
})

function slidingPlatform(t, player) {
  const sim = setup(t)
  const [platform, gray] = sim.blocks
  const rider = player ? sim.player : gray.body
  platform.body.lockRotations(true,true)
  for(let i=0;i<60;i++) {
    platform.body.setLinvel({x:3,y:0,z:1},true)
    sim.step(still,look,false,false)
  }
  platform.body.setLinvel(still,true)
  const p = platform.body.translation()
  rider.setTranslation({...p,y:p.y+size/2+(player ? .9 : size/2)},true)
  for(let i=0;i<60;i++) sim.step(still,look,false,false)
  const offset = ()=>new Vector3().copy(rider.translation()).sub(platform.body.translation())
  return {sim, rider, offset}
}

for (const player of [true,false]) {
  test(`a sideways rewind carries the ${player?'player':'gray cube'} without sliding`,t=>{
    const {sim, rider, offset} = slidingPlatform(t,player)
    const start = offset()
    let slip = 0
    for(let i=0;i<55;i++) {
      sim.step(still,look,false,true)
      slip = Math.max(slip,offset().distanceTo(start))
    }
    assert.ok(slip < .03, `maximum slip: ${slip} m`)
    assert.ok(Math.hypot(rider.linvel().x,rider.linvel().z) < .1)
  })
}

test('the player can walk relative to a moving cube',t=>{
  const {sim,offset} = slidingPlatform(t,true)
  for(let i=0;i<22;i++) sim.step(still,look,false,true)
  const start = offset()
  for(let i=0;i<5;i++) sim.step(new Vector3(1,0,0),look,false,true)
  assert.ok(Math.abs(offset().x-start.x-.375) < .03)
})

test('rewinding past conversion restores ordinary physics and allows reconversion',t=>{
  const sim = setup(t)
  const gray = sim.blocks[1]
  sim.convertHeld()
  assert.equal(gray.history,null)
  sim.player.setTranslation({x:1.7,y:.91,z:2},true)
  for(let i=0;i<80;i++) sim.step(still,look,false,false)
  sim.interact(look)
  assert.equal(sim.held,gray)
  for(let i=0;i<30;i++) sim.step(still,look,false,false)
  const origin = gray.body.translation()
  sim.convertHeld()
  const history = gray.history
  for(let i=0;i<40;i++) sim.step(new Vector3(1,0,0),look,false,false)
  assert.ok(gray.coating>0 && gray.coating<1)
  sim.convertHeld()
  assert.equal(gray.history,history)
  assert.ok(gray.body.translation().x > origin.x+1)
  sim.interact(look)
  const coated = gray.coating
  for(let i=0;i<13;i++) sim.step(still,look,false,true)
  assert.equal(sim.tick,111)
  assert.ok(gray.coating > 0 && gray.coating < coated)
  assert.ok(gray.body.isKinematic())
  sim.step(still,look,false,true)
  assert.equal(sim.tick,108)
  assert.equal(gray.coating,0)
  assert.equal(gray.history,null)
  assert.deepEqual(gray.body.translation(),origin)
  assert.ok(gray.body.isDynamic())
  for(let i=0;i<40;i++) sim.step(still,look,false,true)
  assert.equal(sim.tick,0)
  assert.ok(gray.body.translation().y < origin.y-.2)
  assert.equal(sim.blocks[0].coating,1)
  sim.player.setTranslation({x:1.7,y:.91,z:2},true)
  sim.step(still,look,false,false)
  sim.interact(new Vector3(0,-.5,-1).normalize())
  assert.equal(sim.held,gray)
  sim.convertHeld()
  assert.equal(gray.history[0].tick,sim.tick)
  assert.equal(gray.history.length,1)
  sim.interact(look)
  sim.step(still,look,false,true)
  assert.equal(gray.history,null)
})

for(const player of [true,false]) {
  test(`the moving platform carries the ${player?'player':'gray cube'} forward and backward`,t=>{
    const sim = setup(t)
    const rider = player ? sim.player : sim.blocks[1].body
    const start = sim.platform.translation()
    const height = lift.height/2 + (player ? .9 : size/2)
    rider.setTranslation({...start,y:start.y+height},true)
    const ride = rewind=>{
      sim.step(still,look,false,rewind)
      const offset = new Vector3().copy(rider.translation()).sub(sim.platform.translation())
      assert.ok(offset.distanceTo(new Vector3(0,height,0)) < .03)
    }
    for(let i=0;i<300;i++) ride(false)
    assert.ok(sim.platform.translation().z < -3)
    for(let i=0;i<100;i++) ride(true)
    assert.deepEqual(sim.platform.translation(),start)
    sim.interact(new Vector3(0,-1,0))
    assert.equal(sim.held,undefined)
  })
}

function aimAt(sim, body) {
  return new Vector3().copy(body.translation()).sub(sim.eye()).normalize()
}

test('impulse reaches distant cubes, respects occlusion and adds no spin',t=>{
  const sim = setup(t)
  const gray = sim.blocks[1].body
  gray.setTranslation({x:3,y:size/2,z:-8},true)
  sim.step(still,look,false,false)
  const aim = aimAt(sim,gray)
  assert.equal(sim.target(aim),undefined)
  sim.manualWall = true
  sim.step(still,look,false,false)
  sim.fire(aim,'impulse')
  assert.ok(Math.abs(gray.linvel().z)<.01)
  sim.manualWall = false
  sim.step(still,look,false,false)
  const spin = gray.angvel()
  sim.fire(aim,'impulse')
  assert.ok(gray.linvel().z < -7)
  assert.deepEqual(gray.angvel(),spin)
})

test('freeze holds through rewind, ignores impulses and restores momentum',t=>{
  const sim = setup(t)
  const cube = sim.blocks[0]
  for(let i=0;i<20;i++) sim.step(still,look,false,false)
  sim.fire(look,'impulse')
  const velocity = cube.body.linvel()
  assert.ok(velocity.z < -7)
  sim.fire(look,'freeze')
  assert.ok(cube.frozen)
  const at = cube.body.translation()
  sim.fire(look,'impulse')
  sim.interact(look)
  assert.equal(sim.held,undefined)
  for(let i=0;i<6;i++) sim.step(still,look,false,true)
  assert.deepEqual(cube.body.translation(),at)
  sim.fire(look,'freeze')
  assert.deepEqual(cube.body.linvel(),velocity)
  sim.step(still,look,false,false)
  assert.ok(cube.body.translation().z < at.z-.05)
  sim.step(still,look,false,true)
  assert.ok(cube.body.isKinematic())
})

test('a frozen cube obstructs the shared timeline until released',t=>{
  const sim = setup(t)
  const [cube,gray] = sim.blocks
  sim.interact(look)
  for(let i=0;i<105;i++) sim.step(new Vector3(0,0,-1),look,false,false)
  sim.interact(look)
  for(let i=0;i<90;i++) sim.step(new Vector3(0,0,1),look,false,false)
  gray.body.setTranslation({x:0,y:size/2,z:-1},true)
  sim.step(still,look,false,false)
  const aim = aimAt(sim,gray.body)
  sim.fire(aim,'freeze')
  assert.ok(gray.frozen)
  for(let i=0;i<80;i++) sim.step(still,look,false,true)
  assert.equal(sim.blocker,gray.body.collider(0))
  assert.ok(cube.body.translation().z < -2.13)
  const stop = sim.tick
  sim.fire(aim,'freeze')
  sim.step(still,look,false,true)
  assert.equal(sim.tick,stop-3)
})

test('new fixed geometry blocks the lift and stalls are replayed',t=>{
  const sim = setup(t)
  const obstacle = sim.world.createCollider(R.ColliderDesc.cuboid(.5,2,.15).setTranslation(-3.8,1,-1))
  for(let i=0;i<240;i++) sim.step(still,look,false,false)
  const stalled = sim.platform.translation()
  assert.ok(stalled.z > .24 && stalled.z < .4)
  obstacle.setEnabled(false)
  for(let i=0;i<60;i++) sim.step(still,look,false,false)
  assert.ok(sim.platform.translation().z < stalled.z-1)
  for(let i=0;i<30;i++) sim.step(still,look,false,true)
  assert.deepEqual(sim.platform.translation(),stalled)
})

test('a shot into the original room can be rewound all the way back',t=>{
  const sim = setup(t)
  const cube = sim.blocks[0]
  const start = cube.body.translation()
  sim.fire(look,'impulse')
  for(let i=0;i<180;i++) sim.step(still,look,false,false)
  assert.ok(cube.body.translation().z < -2)
  for(let i=0;i<60;i++) sim.step(still,look,false,true)
  assert.equal(sim.tick,0)
  assert.deepEqual(cube.body.translation(),start)
})

test('a new solid between samples blocks playback, sensors do not',t=>{
  const sim = setup(t)
  const cube = sim.blocks[0]
  cube.body.setTranslation({x:4,y:size/2,z:1.6},true)
  sim.step(still,look,false,false)
  const sheet = sim.world.createCollider(R.ColliderDesc.cuboid(.01,1,1).setTranslation(2,1,1.6))
  sim.step(still,look,false,true)
  assert.equal(sim.blocker,sheet)
  assert.equal(sim.tick,1)
  sheet.setSensor(true)
  sim.step(still,look,false,true)
  assert.equal(sim.tick,0)
})

test('shifted rewind tracks cannot pass through each other after release',t=>{
  const sim = setup(t)
  const [cube,gray] = sim.blocks
  gray.convert(0)
  const start = cube.body.translation()
  cube.body.setTranslation({...start,x:-2},true)
  sim.step(still,look,false,false)
  cube.toggleFreeze(sim.tick)
  gray.body.setTranslation(start,true)
  sim.step(still,look,false,false)
  sim.step(still,look,false,false)
  cube.toggleFreeze(sim.tick)
  sim.step(still,look,false,true)
  assert.ok(sim.blocked)
  assert.equal(sim.tick,3)
})

test('a frozen cube stops the lift on the return trip until thawed',t=>{
  const sim = setup(t)
  const gray = sim.blocks[1]
  for(let i=0;i<300;i++) sim.step(still,look,false,false)
  gray.body.setTranslation({x:-3.8,y:size/2,z:1.5},true)
  gray.toggleFreeze(sim.tick)
  for(let i=0;i<100;i++) sim.step(still,look,false,true)
  assert.equal(sim.blocker,gray.body.collider(0))
  const stop = sim.tick
  gray.toggleFreeze(sim.tick)
  sim.step(still,look,false,true)
  assert.equal(sim.tick,stop-3)
})

test('freezing one of two rising cubes shifts their timing through rewind',t=>{
  const sim = setup(t)
  const [first, second] = sim.blocks
  second.convert(0)
  for(const cube of sim.blocks) cube.body.setLinvel({x:0,y:9,z:0},true)
  const step = rewind => sim.step(still,look,false,rewind)
  for(let i=0;i<6;i++) step(false)
  sim.fire(aimAt(sim,first.body),'freeze')
  for(let i=0;i<12;i++) step(false)
  sim.fire(aimAt(sim,first.body),'freeze')
  for(let i=0;i<6;i++) step(false)
  const firstHeight = first.body.translation().y
  const secondHeight = second.body.translation().y
  assert.ok(secondHeight-firstHeight > .5)
  for(let i=0;i<6;i++) step(false)
  step(true)
  step(true)
  assert.equal(first.body.translation().y, firstHeight)
  assert.equal(second.body.translation().y, secondHeight)
})
