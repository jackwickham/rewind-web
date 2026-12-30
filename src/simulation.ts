import {contains,groundField} from './fields.ts'
import { Chamber, type Level } from './chambers.ts'
import R from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import { obstruction, recordedContacts, rewindObstruction, solidObstacles, type Track, type Pose } from './causality.ts'

export const dt = 1 / 60
export const rewindSpeed = 3
export const barrier = { width: 10, height: 2.6, depth: .32, z: -4.5 }
export const plate = groundField(3.6,-2.4,1.92)
export const lift = { width: 2.4, height: .32, depth: 2.2 }

// One second at each landing, with a smooth four-second ride between them.
// Evaluating the shared clock directly also handles branching after rewind.
function liftPosition(tick: number) {
  const phase = tick * dt % 10
  const progress = Math.max(0, Math.min(phase, 10-phase)-1) / 4
  const travel = (1-Math.cos(Math.PI*progress))/2
  return {x:-3.8, y:lift.height/2 + (1.2-lift.height)*travel, z:1.5-4.6*travel}
}

export const room = [
  // width, height, depth, x, y, z
  [16, 1, 20, 0, -.5, 0],
  [16, 10, 1, 0, 5, -10.5], [16, 10, 1, 0, 5, 10.5],
  ...[-1, 1].map(s => [1, 10, 20, s * 8.5, 5, 0]),
  ...[-1, 1].map(s => [3, 1.2, 9, s * 6.5, .6, -5.5]),
  ...[-1, 1].map(s => [1.6, 10, 2, s * 7.2, 5, 2]),
]
export const size = 1.16

function snapshot(body: R.RigidBody, tick: number, kind: "pose" | "conversion" = "pose") {
  return { kind, tick, contacts:undefined as Pose["contacts"], position: body.translation(), rotation: body.rotation(),
    linear: body.linvel(), angular: body.angvel() }
}

class Block {
  body: R.RigidBody
  private world: R.World
  private offset = 0
  frozen?: ReturnType<typeof snapshot>
  coating: number
  history: ReturnType<typeof snapshot>[] | null

  constructor(world: R.World, x: number, z: number, temporal: boolean) {
    this.world = world
    this.body = world.createRigidBody(R.RigidBodyDesc.dynamic()
      .setTranslation(x, size / 2, z).setCcdEnabled(true))
    const h = size / 2
    world.createCollider(R.ColliderDesc.cuboid(h,h,h).setMass(12), this.body)
    this.coating = temporal ? 1 : 0
    this.history = temporal ? [] : null
  }

  toggleFreeze(tick: number) {
    if (!this.frozen) {
      this.frozen = snapshot(this.body,tick)
      this.body.setBodyType(R.RigidBodyType.Fixed,true)
    } else {
      // A frozen cube's local clock stands still even if the level rewinds.
      this.offset += tick - this.frozen.tick
      this.body.setBodyType(R.RigidBodyType.Dynamic,true)
      this.body.setLinvel(this.frozen.linear,true)
      this.body.setAngvel(this.frozen.angular,true)
      this.frozen = undefined
    }
  }

  convert(tick:number) {
    this.offset = 0
    this.history = [snapshot(this.body,tick,"conversion")]
  }

  record(tick: number) {
    if (!this.history || this.frozen) return
    tick -= this.offset
    if (this.history.length && this.body.isSleeping() && this.history.at(-1)!.tick < tick-1) return
    const state = snapshot(this.body,tick)
    state.contacts = recordedContacts(this.world,this.body.collider(0))
    this.history.push(state)
  }

  get hasEarlierHistory() {
    return !!this.history && !this.frozen && this.history[0].tick < -this.offset
  }

  // Once the room reaches zero, only clocks delayed by freezing can advance
  // further into the past. Rebase them one validated sample at a time.
  rewindAtOrigin() {
    if (this.hasEarlierHistory) this.offset++
  }

  poseAt(tick: number) {
    if (!this.history || this.frozen) return
    let i = this.history.length - 1
    while (i > 0 && this.history[i].tick > tick-this.offset) i--
    return this.history[i]
  }

  rewind(tick: number) {
    if (!this.history || this.frozen) return
    tick -= this.offset
    while (this.history.length > 1 && this.history.at(-1)!.tick > tick) this.history.pop()
    const state = this.history.at(-1)!
    this.body.setBodyType(R.RigidBodyType.KinematicPositionBased, true)
    this.body.setNextKinematicTranslation(state.position)
    this.body.setNextKinematicRotation(state.rotation)
  }

  updateConversion(tick: number, rewinding: boolean) {
    if (this.frozen) return
    tick -= this.offset
    const first = this.history?.[0]
    if (first?.kind !== "conversion") return
    // Keep the event pose until Rapier has applied it, even when 3x playback
    // skips over its exact tick. From here the cube obeys ordinary physics.
    if (rewinding && tick <= first.tick) {
      this.resume()
      this.history = null
      this.coating = 0
    } else {
      this.coating = Math.min(1, (tick-first.tick)*dt/1.35)
    }
  }

  resume() {
    if (!this.history || this.frozen || this.body.isDynamic()) return
    const state = this.history.at(-1)!
    this.body.setBodyType(R.RigidBodyType.Dynamic, true)
    this.body.setLinvel(state.linear, true)
    this.body.setAngvel(state.angular, true)
  }
}

export class Simulation {
  world = new R.World({x:0, y:-15, z:0})
  player = this.world.createRigidBody(R.RigidBodyDesc.dynamic()
    .setTranslation(0,.91,5).lockRotations().setCcdEnabled(true))
  blocks: Block[]
  chamber?: Chamber
  corridor?: Chamber
  level:Level
  get freezeEnabled() { return this.level!==1 }
  platform = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased())
  wall = this.world.createCollider(R.ColliderDesc.cuboid(
    barrier.width/2, barrier.height/2, barrier.depth/2
  ).setTranslation(0, barrier.height/2, barrier.z).setEnabled(false))
  manualWall = false
  pressed = false
  blocker?: R.Collider
  get blocked() { return !!this.blocker }
  // Only stalled periods need storage for a deterministic moving platform.
  private stalls: {start:number,end:number}[] = []
  private liftPose(tick:number): Pose {
    let phase = tick
    for (const {start,end} of this.stalls) phase -= Math.max(0,Math.min(tick,end)-start)
    return {position:liftPosition(phase), rotation:this.platform.rotation()}
  }

  private advanceLift() {
    const solids = solidObstacles(this.world,new Set([this.platform]))
    const next = this.liftPose(this.tick+1)
    if (obstruction(solids,this.platform.collider(0).shape,this.liftPose(this.tick),next)) {
      const last = this.stalls.at(-1)
      if (last?.end === this.tick) last.end++
      else this.stalls.push({start:this.tick,end:this.tick+1})
    }
  }

  get canRewind() {
    return this.tick>0 || this.blocks.some(b=>b.hasEarlierHistory)
  }

  private rewindTimeline() {
    this.blocker = undefined
    const moving = this.blocks.filter(b => b.history && !b.frozen)
    const tracks:Track[] = [

      ...moving.map(b=>({body:b.body, poseAt:(tick:number)=>b.poseAt(tick)!}))
    ]
    if (!this.chamber) tracks.push({body:this.platform, poseAt:tick=>this.liftPose(Math.max(0,tick))})
    const solids = solidObstacles(this.world,new Set(tracks.map(t=>t.body)))
    // Validate all tracks before committing a tick or discarding history.
    for (let i=0; i<rewindSpeed && this.canRewind; i++) {
      this.blocker = rewindObstruction(solids,tracks,this.tick)
      if (this.blocker) break
      if (this.tick===0) {
        for (const b of moving) b.rewindAtOrigin()
        continue
      }
      this.tick--
      while (this.stalls.length && this.stalls.at(-1)!.start >= this.tick) this.stalls.pop()
      const last = this.stalls.at(-1)
      if (last && last.end > this.tick) last.end = this.tick
    }
    for (const b of moving) b.rewind(this.tick)
  }

  private updateWall() {
    this.pressed = this.blocks.some(({body}) => {
      const p = body.translation()
      return contains(plate,p,p.y)
    })
    const raised = this.manualWall || this.pressed
    if (raised === this.wall.isEnabled()) return
    // Wait for the opening to clear so the barrier never spawns inside a body.
    if (raised && [this.player, this.platform, ...this.blocks.map(b => b.body)].some(body =>
      this.wall.intersectsShape(body.collider(0).shape, body.translation(), body.rotation())
    )) return
    this.wall.setEnabled(raised)
    for (const b of this.blocks) b.body.wakeUp()
  }

  held?: Block
  tick = 0
  rewinding = false

  constructor(level:Level = 0) {
    this.level = level
    if (level) {
      const chamber = this.chamber = new Chamber(this.world,level)
      const [x,z] = chamber.spawn
      this.player.setTranslation({x,y:.91,z},true)
      this.blocks = chamber.cubes.map(([x,z])=>new Block(this.world,x,z,true))
      this.platform.setEnabled(false)
      this.wall = chamber.gate
    } else {
      this.blocks = [new Block(this.world,-.46,1.6,true), new Block(this.world,1.7,-.8,false)]
    }
    this.world.timestep = dt
    this.platform.setTranslation(liftPosition(0), true)
    if (!level) this.world.createCollider(R.ColliderDesc.cuboid(lift.width/2,lift.height/2,lift.depth/2), this.platform)
    this.world.createCollider(R.ColliderDesc.capsule(.56,.34).setMass(65).setFriction(0), this.player)
    if (!level) for (const [w,h,d,x,y,z] of room) {
      this.world.createCollider(R.ColliderDesc.cuboid(w/2,h/2,d/2).setTranslation(x,y,z))
    }
    this.world.step()
    for (const b of this.blocks) b.record(0)
  }

  eye() { return new Vector3().copy(this.player.translation()).add(new Vector3(0,.72,0)) }

  aim(direction: Vector3, range = Infinity, beam=true) {
    const hit = this.world.castRay(new R.Ray(this.eye(), direction), range, true,
      undefined, undefined, undefined, this.player,
      beam && this.chamber?.shaft ? c=>!this.chamber!.shaft!.transparentToBeam(c) : undefined)
    if (!hit) return
    const block = this.blocks.find(b => b.body === hit.collider.parent())
    return {block, point:this.eye().addScaledVector(direction,hit.timeOfImpact)}
  }

  target(direction: Vector3) {
    const b = this.aim(direction,3.6,false)?.block
    return b?.frozen ? undefined : b
  }

  fire(direction: Vector3, action: 'impulse' | 'freeze') {
    if (this.held || this.chamber?.purge || (action === 'freeze' && !this.freezeEnabled)) return
    const hit = this.aim(direction)
    if (!hit) return
    const b = hit.block
    if (b && !b.body.isKinematic()) {
      if (action === 'freeze') b.toggleFreeze(this.tick)
      else if (!b.frozen) {
        // Centre hit, independent of aim point, for repeatable puzzle shots.
        b.body.applyImpulse(direction.clone().normalize().multiplyScalar(10*b.body.mass()),true)
      }
    }
    return hit.point
  }

  interact(direction: Vector3) {
    if (this.chamber?.purge) return
    this.held = this.held ? undefined : this.target(direction)
    if (this.held) this.resume()
  }

  convertHeld() {
    if (!this.held || this.held.history) return
    this.held.convert(this.tick)
  }

  resume() {
    for (const b of this.blocks) b.resume()
    this.rewinding = false
    this.blocker = undefined
  }

  private stepWithRiders() {
    // Treat input and rider momentum as relative to the supporting surface.
    // Apply its movement only during the solver step, so a sudden stop
    // doesn't throw the rider off in the direction of travel.
    const supports = new Map<R.RigidBody, {velocity: Vector3, relative: R.Vector}>()
    const riders = [this.player, ...this.blocks.filter(b => b.body.isDynamic() && b !== this.held).map(b => b.body)]
    const surfaces = this.blocks.filter(b => b.body.isKinematic()).map(b => b.body)
    if (!this.chamber) surfaces.push(this.platform)
    if (this.chamber?.shaft) surfaces.push(this.chamber.shaft.deck)
    for (const body of surfaces) {
      const velocity = new Vector3().copy(body.nextTranslation()).sub(body.translation()).divideScalar(dt)
      if (velocity.lengthSq() < 1e-6) continue
      for (const rider of riders) {
        const contact = body.collider(0).contactCollider(rider.collider(0), .02)
        if (!contact || contact.normal1.y <= .8) continue
        const previous = supports.get(rider)
        if (!previous || velocity.y > previous.velocity.y) {
          supports.set(rider, {velocity, relative: rider.linvel()})
        }
      }
    }
    for (const [body, {velocity, relative}] of supports) {
      body.setLinvel({
        x:relative.x + velocity.x,
        y:Math.max(0,relative.y) + velocity.y,
        z:relative.z + velocity.z
      }, true)
    }
    this.world.step()
    for (const [body, {velocity, relative}] of supports) {
      const v = body.linvel()
      // A wall may have absorbed some of the carry. Removing that part
      // again would kick the rider backwards.
      const residual = (actual: number, carry: number, input: number) =>
        carry > 0 ? Math.max(actual-carry, Math.min(0,input)) :
        carry < 0 ? Math.min(actual-carry, Math.max(0,input)) : actual
      body.setLinvel({
        x:residual(v.x, velocity.x, relative.x),
        y:Math.max(0, Math.min(relative.y, v.y-velocity.y)),
        z:residual(v.z, velocity.z, relative.z)
      }, true)
    }
  }

  private walk(move:Vector3,jump:boolean) {
    const v = this.player.linvel()
    const grounded = jump && this.world.castRay(new R.Ray(this.player.translation(),
      {x:0,y:-1,z:0}), .96, true, undefined, undefined, undefined, this.player)
    this.player.setLinvel({x:move.x*4.5, y:grounded ? 6 : v.y, z:move.z*4.5}, true)
  }

  private stepAirlock(move:Vector3, direction:Vector3, jump:boolean) {
    const room=this.chamber!
    room.purge+=dt
    room.animateDoor(dt,false)
    this.walk(move,jump)
    if (this.held) this.carry(direction)
    this.world.step()
    if (room.purge<1.4) return
    this.held=undefined
    for (const cube of this.blocks) this.world.removeRigidBody(cube.body)
    this.blocks=[]
    if (this.level!==1) return
    // Build the adjoining room in the same world behind the sealed panels.
    // The player, camera and their velocities remain untouched.
    this.corridor=room
    const next=this.chamber=new Chamber(this.world,2,true)
    this.level=2
    this.wall=next.gate
    this.tick=0
    this.rewinding=false
    this.blocker=undefined
    this.blocks=next.cubes.map(([x,z])=>new Block(this.world,...next.worldXZ(x,z),true))
    for (const block of this.blocks) block.record(0)
  }

  private carry(direction:Vector3) {
    if (!this.held) return
    const body = this.held.body
    const delta = this.eye().addScaledVector(direction, 2.1).sub(body.translation())
    if (delta.length() > 3) this.held = undefined
    else {
      body.setLinvel(delta.multiplyScalar(12).clampLength(0, 9), true)
      body.setAngvel({x:0,y:0,z:0}, true)
    }
  }

  step(move: Vector3, direction: Vector3, jump: boolean, rewind: boolean) {
    if (this.corridor) {
      const door=this.corridor
      door.purge+=dt
      door.openFront(dt)
    }
    if (this.chamber) {
      if (!this.chamber.purge) this.chamber.update(dt,this.player,this.blocks.map(b=>b.body))
      if (this.chamber.purge) return this.stepAirlock(move,direction,jump)
    } else this.updateWall()
    if (rewind && !this.held) {
      this.rewinding = true
      this.rewindTimeline()
    } else {
      if (this.rewinding) this.resume()
      if (!this.chamber) this.advanceLift()
    }

    this.walk(move,jump)
    this.carry(direction)
    if (!this.chamber) this.platform.setNextKinematicTranslation(this.liftPose(this.rewinding ? this.tick : this.tick+1).position)
    this.stepWithRiders()
    if (!this.rewinding) {
      this.tick++
      for (const b of this.blocks) b.record(this.tick)
    }
    for (const b of this.blocks) b.updateConversion(this.tick, this.rewinding)
  }
}
