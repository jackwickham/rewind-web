import {field,marker,violet} from './fieldView.ts'
import * as T from 'three'
import {islandHalf,bank} from './chambers.ts'
import {buildChamber} from './chamberView.ts'
import {createEmitter} from './emitter.ts'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { barrier, lift, plate, room, size, type Simulation } from './simulation.ts'

export const renderer = new T.WebGLRenderer({ antialias: true })
export const camera = new T.PerspectiveCamera(65, 1, .04, 60)
const scene = new T.Scene()
const sandbox = new T.Group()
scene.add(sandbox)
export const emitter = createEmitter(scene,camera)
scene.background = new T.Color(0xf8faff)
scene.fog = new T.Fog(0xf4f7ff, 6, 28)
document.body.prepend(renderer.domElement)
function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}
resize()
window.addEventListener('resize', resize)

// Soft ambient shading baked into the architecture, without light sources.
function box(w:number,h:number,d:number,x:number,y:number,z:number) {
  const geo = new T.BoxGeometry(w,h,d,12,4,12)
  const {position, normal} = geo.attributes
  const colors = []
  for (let i=0; i<position.count; i++) {
    const height = y + position.getY(i)
    const color = new T.Color(normal.getY(i) > .5 ? 0xf2f4f8 :
      normal.getX(i) ? 0xd8dfe9 : 0xe9edf4)
    const distance = Math.min(8-Math.abs(x+position.getX(i)),10-Math.abs(z+position.getZ(i)))
    const ambient = normal.getY(i) > .5 ? 1 - .19*Math.exp(-distance) :
      .76 + .4 * Math.min(1, height/5)
    colors.push(...color.multiplyScalar(ambient).toArray())
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({vertexColors:true}))
  mesh.position.set(x,y,z)
  sandbox.add(mesh)
}
for (const [w,h,d,x,y,z] of room) box(w,h,d,x,y,z)
function plane(w:number,h:number,x:number,y:number,z:number,color:number, opacity=1) {
  const mesh = new T.Mesh(new T.PlaneGeometry(w,h),
    new T.MeshBasicMaterial({color,transparent:true,opacity}))
  mesh.position.set(x,y,z)
  sandbox.add(mesh)
  return mesh
}
for (const [r,c] of [[3.86,0xc0cad8],[3.83,0xffffff],[3.55,0xb0bbcc],[3.48,0xdce2ec],[3.15,0xfefefe],[3.1,0xf1f5fa]]) {
  const disk = new T.Mesh(new T.CircleGeometry(r,128), new T.MeshBasicMaterial({color:c}))
  disk.position.set(0,3.95,-9.65-r*.075)
  sandbox.add(disk)
}

const canvas = document.createElement('canvas')
canvas.width = canvas.height = 512
const ctx = canvas.getContext('2d')!
ctx.fillStyle = '#8995a8'
ctx.textAlign = 'center'
ctx.font = 'bold 240px sans-serif'
ctx.fillText('01',256,310)
ctx.font = '500 26px sans-serif'
ctx.fillText('S  A  N  D  B  O  X',256,373)
const sign = plane(4,4,0,3.95,-9.6,0xffffff)
sign.material.map = new T.CanvasTexture(canvas)
sign.material.map.colorSpace = T.SRGBColorSpace

const shade = document.createElement('canvas')
shade.width = shade.height = 128
const brush = shade.getContext('2d')!
const gradient = brush.createRadialGradient(64,64,0,64,64,64)
gradient.addColorStop(0,'#263451aa')
gradient.addColorStop(1,'#26345100')
brush.fillStyle = gradient
brush.fillRect(0,0,128,128)
const shadow = new T.CanvasTexture(shade)
function contact(w:number,d:number,x:number,z:number) {
  const mesh = plane(w,d,x,.006,z,0xffffff)
  mesh.rotation.x = -Math.PI/2
  mesh.material.map = shadow
  mesh.material.depthWrite = false
  return mesh
}
for(const s of [-1,1]) {
  contact(6,17,s*6,-5)
  contact(4,5,s*7.3,2)
}
contact(23,4,0,-10)

// The inset slot marks where the temporary wall will rise.
const slot = plane(barrier.width,barrier.depth,0,.008,barrier.z,0x9ba9ba)
slot.rotation.x = -Math.PI/2
const wallMaterial = new T.MeshBasicMaterial({color:0x829bbc, transparent:true, opacity:.44, depthWrite:false})
const wall = new T.Mesh(new RoundedBoxGeometry(barrier.width,barrier.height,barrier.depth,4,.06),wallMaterial)
wall.position.set(0,barrier.height/2,barrier.z)
sandbox.add(wall)
const edge = new T.Mesh(new T.BoxGeometry(barrier.width,.045,barrier.depth),new T.MeshBasicMaterial({color:0x829bbc}))
edge.position.y = barrier.height/2-.035
wall.add(edge)
const sandboxField=field(sandbox,plate,violet)
for(const side of [-1,1]) marker(sandbox,violet,0,.02,barrier.z+side*.42)

const chambers = new Map<number,ReturnType<typeof buildChamber>>()
const film = new T.ShaderMaterial({
  uniforms: { burn:{value:0}, frozen:{value:false}, blocked:{value:false}, time:{value:0}, coating:{value:1}, origin:{value:new T.Vector3()} },
  vertexShader: `
    varying vec3 p, n, eye;
    void main(){
      p = position;
      n = normalMatrix * normal;
      vec4 v = modelViewMatrix * vec4(position,1.);
      eye = -v.xyz;
      gl_Position = projectionMatrix * v;
    }`,
  fragmentShader: `
    varying vec3 p, n, eye;
    uniform bool frozen, blocked;
    uniform float time, coating, burn;
    uniform vec3 origin;
    float hash(vec3 q) {
      q = fract(q * vec3(.1031,.1030,.0973));
      q += dot(q, q.yxz + 33.33);
      return fract((q.x + q.y) * q.z);
    }
    // Interpolate random lattice values in object space across all six faces.
    float noise(vec3 q) {
      vec3 i = floor(q), f = fract(q);
      f = f*f*(3.-2.*f);
      vec3 x = vec3(1,0,0), y = x.zxy, z = x.yzx;
      return mix(mix(mix(hash(i),hash(i+x),f.x),mix(hash(i+y),hash(i+y+x),f.x),f.y),
                 mix(mix(hash(i+z),hash(i+z+x),f.x),mix(hash(i+z+y),hash(i+z+y+x),f.x),f.y),f.z);
    }
    void main(){
      vec3 N = normalize(n);
      float edge = 1. - max(0.,dot(N,normalize(eye)));
      vec3 q = 2.2*p + vec3(.22,-.16,.32)*time;
      vec3 flow = vec3(noise(q),noise(q.yzx+7.),noise(q.zxy-5.));
      vec3 uvw = q + 1.25*flow;
      float phase = 11.*noise(uvw) + 2.4*noise(uvw*2.3) + 3.*edge;
      vec3 tint = .52 + .48*cos(phase + vec3(0.,2.,4.2));
      tint = mix(tint,vec3(.92,.97,1.),.14+.38*smoothstep(.35,.85,flow.y));
      tint *= .76 + .23*N.y + .12*N.x;
      tint = mix(tint,vec3(1.),pow(edge,3.));
      if (coating < 1.) {
        // A rippled wet edge spreads from the near face, across the corners.
        float radius = 2.65*coating - .31;
        float front = radius - length(p-origin) + .36*(flow.x-.5) + .13*(noise(uvw*3.)-.5);
        vec3 base = vec3(.49,.55,.64)*(.5+.3*N.y);
        tint = mix(base,tint,smoothstep(-.055,.055,front));
        tint += vec3(.52,.8,1.)*(1.-smoothstep(0.,.04,abs(front)));
      }
      if (frozen) {
        vec3 a = abs(p);
        vec2 uv = a.x > max(a.y,a.z) ? p.zy : a.y > a.z ? p.xz : p.xy;
        vec2 d = abs(uv);
        float rim = smoothstep(.46,.55,max(d.x,d.y));
        vec3 ice = vec3(.075,.36,.78)*(.88+.24*N.y);
        tint = mix(ice,tint,.16) + rim*vec3(.38,.66,.82);
        if (abs(d.x-.066)<.032 && d.y<.135) tint = vec3(1.);
        if (blocked) tint = mix(tint,vec3(1.,.23,.1),.7);
      }
      if (burn>0.) {
        float front = p.y + .8 - 1.7*burn + .4*(noise(p*9.)-.5);
        if (front<0.) discard;
        tint = mix(vec3(2.,.36,.015),tint,smoothstep(0.,.2,front));
      }
      gl_FragColor = vec4(tint,1.);
      #include <colorspace_fragment>
    }`
})
const deck = new T.Mesh(new RoundedBoxGeometry(lift.width,lift.height,lift.depth,5,.075),film)
const deckShadow = contact(4.6,4.4,0,0)
scene.add(deck)
const geometry = new RoundedBoxGeometry(size,size,size,5,.065)
function makeModel() {
  const material = film.clone()
  const mesh = new T.Mesh(geometry,material)
  scene.add(mesh)
  const patch=contact(3.1,3.1,0,0)
  scene.add(patch)
  return {mesh, patch}
}
const models: ReturnType<typeof makeModel>[] = []

export function draw(sim:Simulation, time:number) {
  camera.position.copy(sim.eye())
  sandbox.visible = deck.visible = deckShadow.visible = !sim.chamber
  for (const view of chambers.values()) view.group.visible=false
  for (const room of [sim.corridor,sim.chamber]) {
    if (!room) continue
    const level = room.level
    const key = room.linked ? 3 : level
    let view = chambers.get(key)
    if (!view) {
      view=buildChamber(room,level)
      chambers.set(key,view)
      scene.add(view.group)
    }
    view.group.visible=true
    view.update(room)
  }
  wall.visible = sim.wall.isEnabled()
  wallMaterial.color.set(sim.blocker === sim.wall ? 0xff795b : 0x829bbc)
  edge.material.color.copy(wallMaterial.color)
  sandboxField(sim.pressed)
  film.uniforms.time.value = time * .65
  deck.position.copy(sim.platform.translation())
  deckShadow.position.set(deck.position.x,.007,deck.position.z)
  deckShadow.material.opacity = .85 - .4*deck.position.y
  models.forEach(({mesh,patch})=>{mesh.visible=patch.visible=false})
  sim.blocks.forEach(({body, coating, frozen},i)=>{
    const {mesh,patch} = models[i] ??= makeModel()
    const pos = body.translation()
    mesh.visible=true
    const pit = Math.abs(pos.z)>islandHalf && Math.abs(pos.z)<bank
    patch.visible = pos.y>0 && !(sim.level===1 && pit)
    mesh.position.copy(pos)
    mesh.quaternion.copy(body.rotation())
    const uniforms = mesh.material.uniforms
    uniforms.burn.value = Math.max(0,((sim.chamber?.purge ?? 0)-.5)/.8)
    uniforms.frozen.value = !!frozen
    uniforms.blocked.value = sim.blocker === body.collider(0)
    if (!frozen) uniforms.time.value = film.uniforms.time.value
    uniforms.coating.value = coating
    if (coating === 0) {
      const origin = mesh.worldToLocal(uniforms.origin.value.copy(camera.position))
      origin.multiplyScalar(size/2 / Math.max(Math.abs(origin.x),Math.abs(origin.y),Math.abs(origin.z),.001))
    }
    patch.position.set(pos.x,.009,pos.z)
    patch.material.opacity = Math.max(0,1-uniforms.burn.value)*Math.min(1,.5/Math.max(.1,pos.y))
  })
  emitter.draw(time,document.pointerLockElement === renderer.domElement)
  renderer.render(scene,camera)
}
