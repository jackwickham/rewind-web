import R from '@dimforge/rapier3d-compat'
import {contains,type Field} from './fields.ts'
import type {Box} from './chambers.ts'

export const shaftX=3.4, shaftZ=-5.6, shaftWidth=3.4, shaftDepth=4
export const shelfY=-3.6, lowerY=shelfY+.6, upperY=-.85, exitHeight=3.5
const band={x:shaftX,z:shaftZ,w:shaftWidth,h:1.14,d:shaftDepth}
export const lowerField={...band,y:lowerY}, upperField={...band,y:upperY}
export const shaftFront=shaftZ+shaftDepth/2, shaftBack=shaftZ-shaftDepth/2

// Local XZ coordinates are shared by standalone and walk-through rooms.
export class Shaft {
  shelf:R.Collider
  window:R.Collider
  face:R.Collider
  deck:R.RigidBody
  opening=0
  height=exitHeight
  lower=false
  upper=false
  captured?:R.RigidBody
  completed=false
  aboard=false
  blocked=false
  private returning=false
  private pending?:R.RigidBody
  private lastY=0

  constructor(world:R.World, transform:(box:Box)=>Box) {
    function collider(box:Box, mobile=false) {
      const [w,h,d,x,y,z]=transform(box)
      const shape=R.ColliderDesc.cuboid(w/2,h/2,d/2)
      if (!mobile) return world.createCollider(shape.setTranslation(x,y,z))
      const body=world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x,y,z))
      return world.createCollider(shape,body)
    }
    this.shelf=collider([shaftWidth,.18,shaftDepth,shaftX,shelfY-.09,shaftZ])
    this.window=collider([shaftWidth,.12,shaftDepth,0,-.28,shaftZ])
    this.deck=collider([shaftWidth-.04,.18,shaftDepth-.04,0,exitHeight-.09,shaftZ],true).parent()!
    // A glass face keeps cubes in the shaft. The freeze beam passes through it.
    this.face=collider([.06,9,shaftDepth,shaftWidth/2,-4.5,shaftZ])
  }

  transparentToBeam(c:R.Collider) {
    return c===this.face || c===this.window || c.parent()===this.deck
  }

  update(dt:number, powered:boolean, player:R.RigidBody, cubes:R.RigidBody[],
         local:(v:R.Vector)=>{x:number,z:number}) {
    const inShaft=(body:R.RigidBody)=>{
      const p=local(body.translation())
      return Math.abs(p.x-shaftX)<shaftWidth/2 && Math.abs(p.z-shaftZ)<shaftDepth/2
    }
    const inBand=(body:R.RigidBody,f:Field)=>contains(f,local(body.translation()),body.translation().y)
    const low=cubes.find(b=>inBand(b,lowerField))
    this.lower=!!low
    this.upper=cubes.some(b=>inBand(b,upperField))

    // The shelf remains withdrawn once the lift is called. A short pulse
    // from a cube falling past the lower field cannot call it.
    // At 3x playback the field signal may be shorter than the shelf animation.
    // Remember it only while the same frozen cube stays in the lower band.
    if (!low?.isFixed() || low!==this.pending) this.pending=undefined
    if (powered && low?.isFixed()) this.pending=low
    const retract=powered || !!this.pending || !!this.captured
    // Leave a return path for anything that fell through. Test the actual
    // shape at the lip so a tilted corner cannot get caught on closure.
    const obstructed=[player,...cubes].some(b=>inShaft(b) &&
      (b.translation().y<shelfY || this.shelf.intersectsShape(b.collider(0).shape,b.translation(),b.rotation())))
    if (retract || !obstructed || this.shelf.isEnabled()) {
      this.opening=Math.max(0,Math.min(1,this.opening+(retract?1:-1)*dt*1.8))
    }
    if (this.shelf.isEnabled() !== (this.opening===0)) {
      this.shelf.setEnabled(this.opening===0)
      for(const b of cubes) b.wakeUp()
    }
    if (!this.captured && this.pending && this.opening===1) {
      this.captured=this.pending
      this.lastY=this.pending.translation().y
    }
    if (!this.captured) return
    const y=this.captured.translation().y
    if (this.captured.isKinematic() && inBand(this.captured,upperField) && y>this.lastY) this.completed=true
    this.lastY=y

    const p=local(player.translation())
    const above=Math.abs(p.x)<shaftWidth/2 && Math.abs(p.z-shaftZ)<shaftDepth/2
    this.aboard=above && Math.abs(player.translation().y-this.height-.9)<.12
    if(this.completed && this.aboard) this.returning=true
    // Call the empty deck back if the rider steps off early.
    if(!above && player.translation().y<exitHeight) this.returning=false
    const target=this.returning ? exitHeight : 0
    const next=Math.max(this.height-dt*1.85, Math.min(this.height+dt*1.85,target))
    const position=this.deck.translation()
    const destination={...position,y:next-.09}
    const blocked=[player,...cubes].some(body=>{
      const hit=body.collider(0).contactShape(this.deck.collider(0).shape,destination,this.deck.rotation(),0)
      return hit && hit.distance<-.005 && (body.isFixed() || body.translation().y < position.y)
    })
    this.blocked=blocked && next!==this.height
    if(!blocked) this.height=next
    this.deck.setNextKinematicTranslation({...position,y:this.height-.09})
  }
}
