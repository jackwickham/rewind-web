import R from '@dimforge/rapier3d-compat'
import {Vector3} from 'three'

export type Pose = {
  position: R.Vector
  rotation: R.Rotation
  contacts?: Map<number,number>
}

const tolerance = .005
const zero = {x:0,y:0,z:0}

// Rapier can briefly compress resting contacts, especially on landing.
// Preserve only actual deep contacts so replaying a drop onto the original
// floor is legal without allowing penetration into a newly closed door.
export function recordedContacts(world:R.World, collider:R.Collider) {
  let contacts: Map<number,number> | undefined
  // The pair cache can lag the integrated pose by one step on impact.
  // Query the pose we actually save, including newly touching solids.
  world.forEachCollider(other => {
    if (other === collider || !other.isEnabled() || other.isSensor() || other.parent()?.isEnabled() === false) return
    const contact = collider.contactCollider(other,0)
    if (contact && contact.distance < -tolerance) {
      contacts ??= new Map()
      contacts.set(other.handle,contact.distance)
    }
  })
  return contacts
}

// Fixed geometry (including parentless colliders), frozen bodies and external
// kinematics obstruct playback. Dynamic bodies are pushed by the solver.
export function solidObstacles(world:R.World, moving: Set<R.RigidBody>) {
  const solids:R.Collider[] = []
  world.forEachCollider(c => {
    const body = c.parent()
    if (!c.isEnabled() || c.isSensor() || body && (!body.isEnabled() || body.isDynamic() || moving.has(body))) return
    solids.push(c)
  })
  return solids
}

export function obstruction(solids:R.Collider[], shape:R.Shape, from:Pose, to:Pose) {
  const delta = new Vector3().copy(to.position).sub(from.position)
  for (const solid of solids) {
    const contact = solid.contactShape(shape,to.position,to.rotation,0)
    const allowed = to.contacts?.get(solid.handle) ?? 0
    if (contact && contact.distance < allowed - tolerance) return solid
    // Sweep long translations as well, so even a thin wall between samples
    // blocks a fast launch. Cast from both ends with their own orientations:
    // a rolling corner extrapolated at one fixed angle can hit the floor
    // even when the actual path is clear.
    if (delta.lengthSq() > .01 && !contact &&
        !solid.intersectsShape(shape,from.position,from.rotation) &&
        solid.castShape(zero,shape,from.position,from.rotation,delta,0,1,true) &&
        solid.castShape(zero,shape,to.position,to.rotation,delta.clone().negate(),0,1,true)) return solid
  }
}

export type Track = {body:R.RigidBody, poseAt:(tick:number)=>Pose}

// Check one shared instant. Freeze can shift one track relative to another,
// so their recorded poses may no longer fit together after release.
export function rewindObstruction(solids:R.Collider[], tracks:Track[], tick:number) {
  const next = tracks.map(track => track.poseAt(tick-1))
  for (let i=0; i<tracks.length; i++) {
    const collider = tracks[i].body.collider(0)
    const to = next[i]
    const hit = obstruction(solids,collider.shape,tracks[i].poseAt(tick),to)
    if (hit) return hit
    for (let j=0; j<i; j++) {
      const other = tracks[j].body.collider(0)
      const pose = next[j]
      const contact = collider.shape.contactShape(to.position,to.rotation,
        other.shape,pose.position,pose.rotation,0)
      const allowed = Math.min(to.contacts?.get(other.handle) ?? 0,
        pose.contacts?.get(collider.handle) ?? 0)
      if (contact && contact.distance < allowed-tolerance) return other
    }
  }
}
