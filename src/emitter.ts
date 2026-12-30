import * as T from 'three'

// The pulse enters from offscreen and stays aimed at the original world hit.
export function createEmitter(scene:T.Scene, camera:T.PerspectiveCamera) {
  const beam = new T.Mesh(new T.CylinderGeometry(.009,.002,1,12),
    new T.MeshBasicMaterial({transparent:true,depthWrite:false}))
  const wave = new T.Mesh(new T.TorusGeometry(1,.038,8,60),beam.material)
  scene.add(beam,wave)
  const point = new T.Vector3()
  const up = new T.Vector3(0,1,0)
  let fired = -Infinity

  function fire(target:T.Vector3, freeze:boolean) {
    point.copy(target)
    fired = performance.now()/1000
    beam.material.color.set(freeze ? 0x459bff : 0x00e4d5)
  }

  function draw(time:number, active:boolean) {
    const age = Math.max(0,time-fired)
    const flash = Math.max(0,1-age/.23)
    beam.visible = wave.visible = active && flash>0
    if (!beam.visible) return
    const depth = camera.near * 3
    const halfHeight = depth * Math.tan(camera.fov*Math.PI/360)
    const start = camera.localToWorld(new T.Vector3(.65*halfHeight*camera.aspect,-1.12*halfHeight,-depth))
    const delta = point.clone().sub(start)
    beam.position.copy(start).lerp(point,.5)
    beam.scale.y = delta.length()
    beam.quaternion.setFromUnitVectors(up,delta.normalize())
    beam.material.opacity = flash
    wave.position.copy(point).lerp(camera.position,.008)
    wave.quaternion.copy(camera.quaternion)
    wave.scale.setScalar(.05+.56*(1-flash))
  }
  return {draw,fire}
}
