import {field,marker,violet,amber,blue,live} from './fieldView.ts'
import * as T from 'three'
import {shaftX,shaftZ,shaftWidth,shaftDepth,shelfY,exitHeight,lowerField,upperField,type Shaft} from './shaft.ts'

export function buildShaft(group:T.Group) {
  const w=shaftWidth, d=shaftDepth, z=shaftZ, x=shaftX
  const dark=0x253750, ready=live
  function box(width:number,height:number,depth:number,px:number,py:number,pz:number,color:number,opacity=1) {
    const mat=new T.MeshBasicMaterial({color,transparent:opacity<1,opacity,depthWrite:opacity===1,fog:false})
    const m=new T.Mesh(new T.BoxGeometry(width,height,depth),mat)
    m.position.set(px,py,pz)
    group.add(m)
    return m
  }
  function frame(cx:number,y:number,color:number) {
    return [-1,1].flatMap(s=>[
      box(.065,.045,d,cx+s*(w/2-.04),y,z,color),
      box(w,.045,.065,cx,y,z+s*(d/2-.04),color)
    ])
  }
  box(w*2,.08,d,x/2,-8.95,z,0x152335)
  frame(x,.015,dark)
  frame(0,.015,dark)
  box(.035,8.9,d,x/2,-4.5,z,0xa3dbff,.12)
  box(w,.04,d,0,-.22,z,0xb7dbff,.11)
  for(const s of [-1,1]) {
    box(.085,9,.085,x*1.5-.06,-4.5,z+s*(d/2-.06),dark)
    box(.1,exitHeight,.1,s*(w/2-.05),exitHeight/2,z-d/2+.06,dark)
  }
  const shelf=box(w,.18,d,x,shelfY-.09,z,0xc2cfda)
  const deck=box(w-.04,.18,d-.04,0,0,z,0x73b5e5,.26)
  const trim=frame(0,0,blue)
  const arrows=[-1,1].flatMap(s=>[-.3,.3].map(offset=>{
    const m=box(.72,.022,.12,s*.29,0,z+offset,blue)
    m.rotation.y=-s*.52
    return m
  }))
  const low=field(group,lowerField,amber), high=field(group,upperField,blue)
  // The shelf retracts into this side of the shaft.
  marker(group,violet,x+w/2+.24,.02,z)
  marker(shelf,violet,w/2-.32,.095,0)
  const back=z-d/2+.14
  function chevron(px:number,dir:number,...colors:number[]) {
    colors.forEach((color,i)=>marker(group,color,px+dir*.53,1.7+((colors.length-1)/2-i)*.4,back,true))
    for(const y of [1.5,1.9]) for(const s of [-1,1]) {
      const m=box(.41,.08,.06,px+s*.15,y,back,dark)
      m.rotation.z=-s*dir*.68
    }
  }
  chevron(-.88,-1,amber,violet)
  chevron(.88,1,blue)
  return (state:Shaft)=>{
    const called=!!state.captured
    low(called,state.lower)
    high(state.completed,state.upper)
    shelf.position.x=x+state.opening*w
    shelf.visible=state.opening<1
    deck.position.y=state.height-.09
    for(const m of [...trim,...arrows]) {
      m.position.y=state.height+.01
      m.material.color.set(state.completed?ready:state.captured?blue:dark)
    }
  }
}
