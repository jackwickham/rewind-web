import type {Vector3} from 'three'
import {barrier,plate,type Simulation} from './simulation.ts'
import {joinZ} from './chambers.ts'
import {lowerField,upperField,shaftZ,shaftX,shelfY} from './shaft.ts'

type Point={x:number,y:number,z:number}
const violet=392, amber=523, blue=659
type Source='sine'|'triangle'|'noise'

// A mono voice feeds a stereo panner. Short sounds use the position at
// onset, while sustained voices follow both the listener and the source.
export class Sound {
  private ctx=new AudioContext()
  private limiter=this.ctx.createDynamicsCompressor()
  private output=this.ctx.createGain()
  private noise=this.ctx.createBuffer(1,this.ctx.sampleRate*2,this.ctx.sampleRate)
  private ear:Point={x:0,y:0,z:0}
  private yaw=0
  private loops=new Map<string,ReturnType<Sound['voice']>>()
  private states=new Map<string,number>()
  private impacts=new Map<number,number>()
  private muted=false
  private nextSpark=0
  private rewindStart?:number

  constructor(){
    const samples=this.noise.getChannelData(0)
    for(let i=0;i<samples.length;i++) samples[i]=2*Math.random()-1
    this.limiter.threshold.value=-12
    this.limiter.ratio.value=5
    this.output.connect(this.limiter).connect(this.ctx.destination)
  }

  resume(){ void this.ctx.resume() }
  pause(){ void this.ctx.suspend() }
  toggleMute(){
    this.muted=!this.muted
    this.output.gain.setTargetAtTime(this.muted?0:1,this.ctx.currentTime,.012)
    return this.muted
  }
  reset(){
    this.nextSpark=0
    this.rewindStart=undefined
    for(const loop of this.loops.values()) loop.source.stop()
    this.loops.clear()
    this.states.clear()
    this.impacts.clear()
    // Detach any outstanding tails from the old chamber.
    const old=this.output
    this.output=this.ctx.createGain()
    this.output.gain.value=this.muted?0:1
    old.disconnect()
    this.output.connect(this.limiter)
  }

  private voice(kind:Source,hz:number) {
    const c=this.ctx, gain=c.createGain(), pan=c.createStereoPanner()
    gain.gain.value=0
    gain.connect(pan).connect(this.output)
    if(kind==='noise'){
      const source=c.createBufferSource(), filter=c.createBiquadFilter()
      source.buffer=this.noise
      source.loop=true
      filter.type='bandpass'
      filter.Q.value=.75
      filter.frequency.value=hz
      source.connect(filter).connect(gain)
      source.start(0,Math.random()*1.8)
      return {source,gain:gain.gain,pan:pan.pan,pitch:filter.frequency}
    }
    const source=c.createOscillator()
    source.type=kind
    source.frequency.value=hz
    source.connect(gain)
    source.start()
    return {source,gain:gain.gain,pan:pan.pan,pitch:source.frequency}
  }

  private spatial(p?:Point) {
    if(!p) return {pan:0,level:1}
    const x=p.x-this.ear.x,z=p.z-this.ear.z
    const distance=Math.hypot(x,z,p.y-this.ear.y)
    return {pan:.84*(x*Math.cos(this.yaw)-z*Math.sin(this.yaw))/Math.max(1,distance),
      level:1/(1+.055*distance*distance)}
  }

  private hit(kind:Source,hz:number,end:number,volume:number,duration:number,p?:Point,delay=0,attack=.005){
    const {pan,level}=this.spatial(p)
    const v=this.voice(kind,hz), t=this.ctx.currentTime+delay
    v.pan.value=pan
    v.pitch.setValueAtTime(hz,t)
    v.pitch.exponentialRampToValueAtTime(end,t+duration*.8)
    v.gain.setValueAtTime(0,t)
    v.gain.linearRampToValueAtTime(volume*level,t+attack)
    v.gain.exponentialRampToValueAtTime(.00001,t+duration)
    v.source.stop(t+duration+.01)
  }

  private loop(id:string,kind:Source,hz:number,volume:number,p?:Point){
    let v=this.loops.get(id)
    const t=this.ctx.currentTime
    if(!volume){
      if(v){
        v.gain.setTargetAtTime(0,t,.035)
        v.source.stop(t+.22)
        this.loops.delete(id)
      }
      return
    }
    const {pan,level}=this.spatial(p)
    if(!v){
      v=this.voice(kind,hz)
      this.loops.set(id,v)
    }
    v.pitch.setTargetAtTime(hz,t,.09)
    v.pan.setTargetAtTime(pan,t,.03)
    v.gain.setTargetAtTime(volume*level,t,.05)
  }

  shoot(point:Point,freeze:boolean){
    if(freeze){
      this.hit('noise',3600,1200,.09,.16)
      return
    }
    this.hit('triangle',245,39,.36,.43)
    this.hit('noise',2400,110,.48,.31)
    this.hit('sine',850,92,.095,.18)
    this.hit('noise',750,160,.28,.21,point,.045)
  }

  private change(id:string,value:number){
    const before=this.states.get(id)
    this.states.set(id,value)
    return value-(before??value)
  }

  private chime(p:Point,hz:number,on:boolean,level=1){
    const end=on?hz:hz*.67
    this.hit('sine',on?hz*.92:hz,end,.11*level,.68,p,0,.012)
    this.hit('sine',hz*2.01,end*2,.033*level,.46,p,.018)
  }

  private barrierSound(gate:Point,near:number){
    const now=this.ctx.currentTime
    this.loop('current','sine',112+3*Math.sin(now*9),.007*near,gate)
    if(!near || now<this.nextSpark) return
    // Brief, irregular arcs with a softer second discharge.
    const hz=650+Math.random()*530
    this.hit('triangle',hz,135,.016*near,.105,gate,0,.002)
    this.hit('sine',hz*.58,hz*1.4,.006*near,.065,gate,.036,.003)
    this.nextSpark=now+.32+Math.random()*.95
  }

  private rewindSound(active:boolean){
    const now=this.ctx.currentTime
    if(active) this.rewindStart??=now
    else this.rewindStart=undefined
    const t=now-(this.rewindStart??now)
    // Two near-unison tones beat slowly against each other. A higher
    // overtone swells into a short fade, like a sound played backwards.
    const pitch=139+36*Math.exp(-4*t)+4*Math.sin(t*1.8)
    const phase=(t*.84)%1
    const swell=phase<.88 ? (phase/.88)**2 : (1-phase)/.12
    this.loop('drone','sine',pitch,active ? .039 : 0)
    this.loop('drift','sine',pitch+1.6+.75*Math.sin(t*2.7),active ? .024 : 0)
    this.loop('swell','sine',pitch*3.08+43*swell,active ? .003+.018*swell : 0)
  }

  private motor(id:string,p:Point,position:number,hz:number,lift=false){
    const delta=this.change(id,position)
    const moving=!!delta
    const edge=this.change(id+'-moving',Number(moving))
    if(edge>0) this.hit('sine',hz,hz,.075,.55,p,.055)
    if(edge<0){
      this.hit('triangle',125,45,lift ? .32:.2,.32,p)
      this.hit('noise',1100,240,.23,.14,p)
    }
    const pitch=lift ? 78+Math.min(1,Math.abs(delta)*32)*35 : 136
    if(lift && edge>0) {
      // Spin up even when the deck starts immediately at cruising speed.
      this.loop(id,'triangle',64,.11,p)
    }
    this.loop(id,'triangle',pitch,moving ? (lift ? .11 : .042) : 0,p)
    this.loop(id+'-air','noise',lift?395:800,moving ? .095:0,p)
  }

  private cubes(sim:Simulation){
    sim.blocks.forEach(({body,frozen},i)=>{
      const id='cube'+i,p=body.translation()
      const change=this.change(id,Number(!!frozen))
      if(change){
        for(const ratio of [1,1.51,2.07]){
          this.hit('sine',(frozen?1340:960)*ratio,(frozen?960:1340)*ratio,
            .054/ratio,.58,p,0,frozen ? .004:.14)
        }
      }
      this.loop(id,'sine',963+3*Math.sin(this.ctx.currentTime*3),frozen ? .012:0,p)
      if(!body.isDynamic() || body.isSleeping() || this.ctx.currentTime<(this.impacts.get(i)??0)) return
      let impulse=0
      const cube=body.collider(0)
      sim.world.contactPairsWith(cube,other=>{
        if(other.parent()===sim.player) return
        sim.world.contactPair(cube,other,m=>{
          for(let j=0;j<m.numContacts();j++) impulse+=m.contactImpulse(j)
        })
      })
      const speed=impulse/body.mass()
      if(speed<1.15) return
      this.impacts.set(i,this.ctx.currentTime+.11)
      const level=Math.min(.32,.033*speed)
      this.hit('triangle',159,59,level,.24,p)
      this.hit('noise',1350,280,level,.16,p)
    })
  }

  // Sample each physics tick so a brief sensor crossing during 3x rewind
  // still produces one cue, even when several ticks share a rendered frame.
  update(sim:Simulation,yaw:number){
    this.ear=sim.eye()
    this.yaw=yaw
    const room=sim.chamber, shaft=room?.shaft
    const at=(x:number,y:number,z:number)=>{
      const [wx,wz]=room?room.worldXZ(x,z):[x,z]
      return {x:wx,y,z:wz}
    }
    const sensor=room?.pads[0]??plate
    const active=room?.pads[0].active??sim.pressed
    if(this.change('violet',+active)) this.chime(at(sensor.x,sensor.y,sensor.z),violet,active)
    const local=room?.position(this.ear)??this.ear
    const [width,,,center,,z]=room?.divider??[barrier.width,0,0,0,0,barrier.z]
    const gate=at(Math.max(center-width/2,Math.min(center+width/2,local.x)),this.ear.y,z)
    const raised=sim.wall.isEnabled()
    if(this.change('barrier',+raised)) this.chime(gate,shaft?.lower?amber:violet,raised,.3)
    const near=raised?Math.max(0,1-Math.hypot(gate.x-this.ear.x,gate.z-this.ear.z)/4):0
    this.barrierSound(gate,near)
    this.rewindSound(sim.rewinding && sim.canRewind && !sim.blocked)
    if(this.change('blocked',+sim.blocked)>0){
      for(const delay of [0,.068,.136]) this.hit('triangle',143,62,.2,.09,undefined,delay)
    }
    this.cubes(sim)
    if(!room){
      const p=sim.platform.translation()
      this.motor('platform',p,p.z,violet,true)
      return
    }
    this.motor('door'+room.level,at(0,room.exitY+1.4,room.exitZ),room.doorOpen,shaft?blue:violet)
    if(sim.corridor) this.motor('entry',{x:0,y:1.4,z:joinZ},sim.corridor.frontOpen,violet)
    room.bridges.forEach(({z},i)=>this.motor('bridge'+i,at(0,0,z),room.extension,violet))
    if(shaft){
      if(this.change('amber',+shaft.lower)) this.chime(at(shaftX,lowerField.y,shaftZ),amber,shaft.lower)
      // The initial fall crosses blue without powering the exit.
      if(this.change('blue',+shaft.completed)>0) this.chime(at(shaftX,upperField.y,shaftZ),blue,true)
      this.motor('shelf',at(shaftX,shelfY,shaftZ),shaft.opening,violet)
      this.motor('lift',at(0,shaft.height,shaftZ),shaft.height,shaft.completed?blue:amber,true)
    }
  }
}
