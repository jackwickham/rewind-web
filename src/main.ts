import {Sound} from './audio.ts'
import {islandHalf,joinZ,titles,type Level} from './chambers.ts'
import R from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import { Simulation, dt } from './simulation.ts'
import { renderer, camera, draw, emitter } from './view.ts'

const button = document.querySelector<HTMLButtonElement>('#menu button')!
const status = document.querySelector('#status')!
const keys = new Set<string>()
const canvas = renderer.domElement
const active = () => document.pointerLockElement === canvas
await R.init()
let sim: Simulation
let sound:Sound|undefined
let jump = false
let firstMotion = true
let complete = false
const flash = document.querySelector<HTMLElement>('#flash')!
const choices = [...document.querySelectorAll<HTMLButtonElement>('nav button')]
function reset(level:Level = sim.level) {
  sound?.reset()
  sim?.world.free()
  sim = new Simulation(level)
  camera.rotation.set(level===1 ? -.22 : -.27,level===2 ? -1.31 : 0,0,'YXZ')
  keys.clear()
  jump = complete = false
  document.body.classList.remove('complete')
  updateLevel(level)
}
function updateLevel(level:Level) {
  document.body.classList.toggle('recall',level===1)
  document.body.classList.toggle('sandbox',!level)
  for (const choice of choices) choice.classList.toggle('selected',Number(choice.dataset.level)===level)
  document.title = 'Rewind • '+titles[level]
  button.textContent = level ? 'Enter chamber 0'+level+'  →' : 'Enter sandbox  →'
}
reset(1)
for (const choice of choices) choice.onclick = ()=>reset(Number(choice.dataset.level) as Level)
button.disabled = false
button.onclick = () => {
  if (complete) reset(1)
  canvas.requestPointerLock()
  if(window.AudioContext) {
    sound ??= new Sound()
    sound.resume()
  }
}
document.addEventListener('pointerlockchange', () => {
  if(!active()) sound?.pause()
  firstMotion = true
  document.body.classList.toggle('playing', active())
  button.textContent = complete ? 'Play again  →' : 'Resume  →'
  keys.clear()
  jump = false
})
document.addEventListener('mousemove', e => {
  if (!active()) return
  // Some browsers report a synthetic cursor warp when acquiring pointer lock.
  if (firstMotion) { firstMotion = false; return }
  if (Math.abs(e.movementX) === Math.floor(innerWidth/2) &&
      Math.abs(e.movementY) === Math.floor(innerHeight/2)) return
  camera.rotation.y -= e.movementX * .002
  camera.rotation.x = Math.max(-1.54, Math.min(1.54,camera.rotation.x-e.movementY*.002))
})
const direction = () => camera.getWorldDirection(new Vector3())
document.addEventListener('contextmenu', e => {
  if (active()) e.preventDefault()
})
document.addEventListener('mousedown', e => {
  if (!active() || (e.button !== 0 && e.button !== 2)) return
  const point = sim.fire(direction(), e.button === 2 ? 'freeze' : 'impulse')
  if (point) {
    emitter.fire(point, e.button === 2)
    sound?.shoot(point,e.button===2)
  }
})
document.addEventListener('keydown', e => {
  if (!active() || e.repeat) return
  keys.add(e.code)
  if (e.code === 'KeyM' && sound) {
    document.querySelector('#mute')!.textContent=sound.toggleMute()?'Unmute':'Mute'
  }
  if (e.code === 'Space') jump = true
  if (e.code === 'KeyE') {
    sim.interact(direction())
    if (sim.held) keys.delete('KeyQ')
  }
  if (e.code === 'KeyR') sim.convertHeld()
  if (!sim.level && e.code === 'KeyB') sim.manualWall = !sim.manualWall
  if (!sim.chamber?.purge && e.code === 'KeyX') reset()
})
document.addEventListener('keyup', e => keys.delete(e.code))
window.addEventListener('blur', () => document.exitPointerLock())

const axis = (a:string,b:string) => Number(keys.has(a))-Number(keys.has(b))
let previous = performance.now()
let accumulator = 0
renderer.setAnimationLoop(now => {
  const elapsed = Math.min(.1,(now-previous)/1000)
  previous = now
  let message = ''
  if (active()) {
    accumulator += elapsed
    const movement = new Vector3(axis('KeyD','KeyA'),0,axis('KeyS','KeyW'))
      .normalize().applyAxisAngle(new Vector3(0,1,0),camera.rotation.y)
    while (accumulator >= dt) {
      const previousLevel = sim.level
      sim.step(movement,direction(),jump,keys.has('KeyQ'))
      if (sim.level !== previousLevel) {
        sound?.reset()
        updateLevel(sim.level)
      }
      sound?.update(sim,camera.rotation.y)
      jump = false
      accumulator -= dt
    }
    if (sim.player.translation().y < (sim.level===2 ? -1.6 : -5)) reset()
    if (sim.level===2 && sim.chamber && sim.chamber.purge>=2.4) {
      complete = true
      document.body.classList.add('complete')
      document.exitPointerLock()
    }
    const player = sim.player.translation()
    const aim = sim.aim(direction())
    if (sim.chamber?.purge || (sim.corridor && sim.player.translation().z>joinZ)) message = ''
    else if (sim.held) message = sim.held.history ? 'E   Drop' : 'E   Drop   ·   R   Make rewindable'
    else if (sim.blocked) message = sim.blocker === sim.chamber?.shaft?.shelf ? 'Rewind blocked by shelf' :
      sim.chamber?.shaft && sim.blocker?.parent() === sim.chamber.shaft.deck ? 'Rewind blocked by lift' :
      sim.blocker === sim.wall ? 'Rewind blocked by barrier' :
      sim.blocks.some(b=>b.frozen && b.body.collider(0) === sim.blocker) ? 'Rewind blocked by frozen cube' : 'Rewind blocked'
    else if (aim?.block?.frozen) message = 'Right click   Unfreeze'
    else if (sim.chamber?.shaft?.blocked) message = 'Clear the lift'
    else if (sim.rewinding) message = sim.canRewind ? '◀◀   Rewinding' : 'Start of timeline'
    else if (sim.level===1 && !sim.chamber?.solved && player.z<-.5 && player.z>=-islandHalf && player.y>0)
      message = 'Hold Q to rewind time'
    else if (aim?.block && sim.target(direction())) message = 'E   Pick up'
    else if (aim?.block && sim.level) message = sim.freezeEnabled ? 'Left click   Impulse   ·   Right click   Freeze' : 'Left click   Impulse'
    else if (sim.chamber?.shaft?.captured && !sim.chamber.shaft.completed && sim.chamber.shaft.aboard)
      message = sim.chamber.shaft.captured.isFixed() ? 'Right click   Unfreeze' : 'Hold Q   Rewind'
    else if (sim.level===2 && !sim.chamber?.shaft?.captured && sim.tick<260 && !sim.rewinding) message = 'Right click   Freeze / release'
    else if (!sim.wall.isEnabled() && (sim.manualWall || sim.pressed)) message = 'Clear the barrier path'
    else if (sim.pressed) message = 'Field active'
  }
  const purge = sim.chamber?.purge || (sim.corridor && sim.corridor.purge<2.4 ? sim.corridor.purge : 0)
  document.body.classList.toggle('purge',purge>0)
  flash.style.opacity = String(complete ? 0 : Math.min(1,Math.max(0,(purge-.45)*2),Math.max(0,(2.4-purge)*2)))
  if (status.textContent !== message) status.textContent = message
  draw(sim,now/1000)
})
