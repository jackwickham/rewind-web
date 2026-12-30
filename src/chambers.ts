import {contains,groundField} from './fields.ts'
import {Shaft, exitHeight, shaftBack, shaftFront, shaftDepth, shaftZ, shaftWidth} from './shaft.ts'
import R from '@dimforge/rapier3d-compat'

export type Level = 0 | 1 | 2
export type Box = [number,number,number,number,number,number]
export const titles = ['Sandbox','Recall','Out of Sync']
export const islandHalf = 4.5
export const bridgeLength = 5.5
export const bridgeWidth = 3.6
export const bank = islandHalf + bridgeLength
export const firstEnd = bank + 7
export const airlockLength = 7
export const joinZ = -firstEnd - airlockLength


function solid(world:R.World,[w,h,d,x,y,z]:Box) {
  return world.createCollider(R.ColliderDesc.cuboid(w/2,h/2,d/2).setTranslation(x,y,z))
}

export class Chamber {
  shell:Box[]
  shaft?:Shaft
  exitY:number
  linked:boolean
  front:R.Collider[] = []
  level:1|2
  frontOpen = 0
  // The second room's west entrance faces the first room's north exit.
  // Standalone play and level design use the room's local coordinates.
  worldXZ(x:number,z:number):[number,number] {
    return this.linked ? [z-6.5,joinZ-8-x] : [x,z]
  }
  position(p:R.Vector) {
    return this.linked ? {x:joinZ-8-p.z,z:p.x+6.5} : p
  }
  private worldBox([w,h,d,x,y,z]:Box):Box {
    const [wx,wz]=this.worldXZ(x,z)
    return this.linked ? [d,h,w,wx,y,wz] : [w,h,d,x,y,z]
  }
  pads:ReturnType<typeof groundField>[]
  spawn: [number,number]
  cubes:[number,number][]
  divider:Box
  glass?:Box
  gate:R.Collider
  door:R.Collider
  exitZ:number
  bridges:{z:number,body:R.Collider}[] = []
  extension = 0
  doorOpen = 0
  purge = 0
  get solved() { return this.shaft ? this.shaft.completed : this.pads[0].active }

  constructor(world:R.World, level:1|2,linked=false) {
    this.level=level
    this.linked=linked
    const first = level===1
    const end = first ? firstEnd : 10
    this.exitZ = -end
    const y=this.exitY=first ? 0 : exitHeight
    this.spawn = first ? [0,end-1] : [-6,6.5]
    this.cubes = first ? [[-.45,end-4.3]] : [[-2.6,5],[-2.6,7.7]]
    this.pads = first ? [groundField(2.25,end-4.4)] :
      [groundField(4.6,4.6)]
    this.shell = [
      [1,24,2*end,-8.5,-2,0],[1,24,2*end,8.5,-2,0],
      [16,10,1,0,5,end+.5],
      // Leave a three metre opening in the end wall for the airlock.
      [6.5,10,1,-4.75,5,-end-.5],[6.5,10,1,4.75,5,-end-.5],
      [3,6-y,1,0,7+y/2,-end-.5],[3,1,7,0,y-.5,-end-3.5],
      [1,4,6,-2,y+2,-end-4],[1,4,6,2,y+2,-end-4],
      [3,1,7,0,4.5+y,-end-3.5]
    ]
    if (first) {
      this.shell.push([16,14,7,0,-7,bank+3.5],[16,14,islandHalf*2,0,-7,0],[16,14,7,0,-7,-bank-3.5])
      this.front=[-1,1].map(s=>solid(world,[1.5,4,.14,.75*s,2,joinZ+.09]))
      for (const z of [islandHalf+bridgeLength/2,-islandHalf-bridgeLength/2]) {
        solid(world,[16,1,bridgeLength,0,-13,z])
        const body = solid(world,[bridgeWidth,.32,bridgeLength,0,-.16,z])
        body.setEnabled(false)
        this.bridges.push({z,body})
      }
    } else {
      const left=-shaftWidth/2, right=shaftWidth*1.5
      this.shell.push(
        [16,10,end-shaftFront,0,-5,(end+shaftFront)/2],
        [8+left,10,shaftDepth,(left-8)/2,-5,shaftZ],
        [8-right,10,shaftDepth,(right+8)/2,-5,shaftZ],
        [16,10,end+shaftBack,0,-5,(shaftBack-end)/2],
        [16,y,end+shaftBack,0,y/2,(shaftBack-end)/2],
        [16,1,shaftDepth,0,-9.5,shaftZ],
        [3,4,1,0,y+2,-end-7.5])
      this.shaft=new Shaft(world,box=>this.worldBox(box))
      if (linked) {
        // The airlock already supplies both jambs and the ceiling.
        this.shell.splice(0,1,[1,10,14,-8.5,5,-3],[1,10,1,-8.5,5,9.5],[1,5,5,-8.5,7.5,6.5])
      }
      this.glass = [8,10,.2,4,5,0]
      solid(world,this.worldBox(this.glass))
    }
    this.divider = [first?16:8,10,.24,first?0:-4,5,0]
    this.gate = solid(world,this.worldBox(this.divider))
    this.gate.setEnabled(false)
    this.door = solid(world,this.worldBox([3,4,.2,0,y+2,-end]))
    for (const box of this.shell) solid(world,this.worldBox(box))
  }

  // Mechanisms react to the present, even when bodies are travelling backwards.
  update(dt:number, player:R.RigidBody, cubes:R.RigidBody[]) {
    for (const pad of this.pads) {
      pad.active = cubes.some(body=>{
        const p = body.translation()
        const local=this.position(p)
        return contains(pad,local,p.y)
      })
    }
    const powered=this.pads[0].active
    this.shaft?.update(dt,powered,player,cubes,p=>this.position(p))
    const on = powered || !!this.shaft?.lower
    const clear = (c:R.Collider) => [player,...cubes].every(body=>
      !c.intersectsShape(body.collider(0).shape,body.translation(),body.rotation()))
    if (!on || (!this.gate.isEnabled() && clear(this.gate))) this.gate.setEnabled(on)
    const extend = Math.min(1, Math.max(0,this.extension + (on?1:-1)*dt*1.6))
    if (extend !== this.extension) {
      this.extension = extend
      for (const {body,z} of this.bridges) {
        body.setEnabled(extend>0)
        body.setHalfExtents({x:bridgeWidth/2,y:.16,z:Math.max(.001,bridgeLength*extend/2)})
        body.setTranslation({x:0,y:-.16,z:z+bridgeLength*(1-extend)/2})
      }
      for (const cube of cubes) cube.wakeUp()
    }
    if (this.doorOpen===1 && this.position(player.translation()).z < this.exitZ-1.2) this.purge = dt
    this.animateDoor(dt, !this.purge && (this.solved || (this.doorOpen===1 && !clear(this.door))))
  }

  openFront(dt:number) {
    if (this.frontOpen===1) return
    this.frontOpen=Math.min(1,this.frontOpen+dt*1.4)
    this.front.forEach((panel,i)=>{
      panel.setTranslation({x:(i?1:-1)*(.75+1.53*this.frontOpen),y:2,z:joinZ+.09})
    })
  }

  animateDoor(dt:number, open:boolean) {
    this.doorOpen = Math.max(0,Math.min(1,this.doorOpen+(open?1:-1)*dt*2))
    this.door.setEnabled(this.doorOpen<1)
  }
}
