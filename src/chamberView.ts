import {field,violet,amber,blue,live} from './fieldView.ts'
import * as T from 'three'
import {buildShaft} from './shaftView.ts'
import {bridgeLength,bridgeWidth,joinZ,titles,type Chamber} from './chambers.ts'

const ink = 0x36485e, idle = 0x879ab0, orange = 0xff831f
const white = 0xf6f9ff

export function buildChamber(c:Chamber, level:number) {
  const group = new T.Group()
  if (c.linked) {
    group.rotation.y=Math.PI/2
    group.position.set(-6.5,0,joinZ-8)
  }
  function mesh(geometry:T.BufferGeometry,x:number,y:number,z:number,color:number,opacity=1) {
    const m = new T.Mesh(geometry,new T.MeshBasicMaterial({color,opacity,
      transparent:opacity<1,depthWrite:opacity===1}))
    m.material.fog=false
    m.position.set(x,y,z)
    group.add(m)
    return m
  }
  function box(w:number,h:number,d:number,x:number,y:number,z:number,color:number,opacity=1) {
    return mesh(new T.BoxGeometry(w,h,d),x,y,z,color,opacity)
  }
  function floor(w:number,d:number,x:number,z:number,color:number) {
    const m = mesh(new T.PlaneGeometry(w,d),x,.012,z,color)
    m.rotation.x = -Math.PI/2
    return m
  }
  function label(text:string,x:number,y:number,z:number,width:number,color:number) {
    const canvas = document.createElement('canvas')
    canvas.width=768
    canvas.height=256
    const ctx=canvas.getContext('2d')!
    ctx.textAlign='center'
    ctx.textBaseline='middle'
    ctx.fillStyle='white'
    ctx.font='bold 204px Arial'
    ctx.fillText(text,384,137,712)
    const m=mesh(new T.PlaneGeometry(width,width/3),x,y,z,color,.99)
    m.material.map=new T.CanvasTexture(canvas)
    m.material.map.anisotropy=8
    m.material.side=T.FrontSide
    return m
  }

  const end = c.exitZ
  const updateShaft=c.shaft ? buildShaft(group) : undefined
  // Fade the pit faces to charcoal and keep the walkable surfaces light.
  for (const [w,h,d,x,y,z] of c.shell) {
    const geo = new T.BoxGeometry(w,h,d,8,12,8)
    const {position,normal} = geo.attributes
    const colors = []
    for (let i=0;i<position.count;i++) {
      const height = y+position.getY(i)
      const top = normal.getY(i)>.5
      const shade = new T.Color(top ? white : normal.getX(i) ? 0xd7dfeb : 0xe4eaf3)
      const side = Math.abs(x+position.getX(i))
      const ambient = top ? 1-.17*Math.exp(Math.min(0,side-8)) :
        height<0 ? .24*Math.exp(height*.65) : .74+.36*Math.min(1,height/6)
      colors.push(...shade.multiplyScalar(ambient).toArray())
    }
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    const m = mesh(geo,x,y,z,0xffffff)
    m.material.vertexColors = true
  }
  function markerRow(length:number,...colors:number[]) {
    const count=Math.round(length/.3)
    const dots=new T.InstancedMesh(new T.CircleGeometry(.072,24),
      new T.MeshBasicMaterial({fog:false}),count)
    const matrix=new T.Matrix4()
    for(let i=0;i<count;i++) {
      dots.setMatrixAt(i,matrix.makeTranslation(((i+.5)/count-.5)*length,0,0))
      dots.setColorAt(i,new T.Color(colors[i%colors.length]))
    }
    group.add(dots)
    return dots
  }
  function floorMarkers(x:number,z:number,length:number,...colors:number[]) {
    const row=markerRow(length,...colors)
    row.rotation.x=-Math.PI/2
    row.position.set(x,.019,z)
  }
  const bridges = c.bridges.map(({z})=>{
    box(16,1,bridgeLength,0,-13,z,0x182339).material.fog=false
    for(const side of [-1,1]) {
      const edgeZ = z + side*(bridgeLength/2+.07)
      floor(16,.12,0,edgeZ,ink)
      // The positive-Z end stays fixed as the bridge extends.
      if(side===1) floorMarkers(0,edgeZ+.18,bridgeWidth,violet)
    }
    const deck=box(bridgeWidth,.32,bridgeLength,0,-.16,z,0xc8d5e3)
    for (const side of [-1,1]) {
      const stripe = new T.Mesh(new T.BoxGeometry(.07,.025,bridgeLength),
        new T.MeshBasicMaterial({color:live}))
      stripe.position.set(side*(bridgeWidth/2-.08),.16,0)
      deck.add(stripe)
    }
    return deck
  })
  const [width,,,x] = c.divider
  const gate = box(...c.divider,orange,.34)
  const gateBase = floor(width,.28,x,0,ink)
  if (c.glass) {
    box(...c.glass,0x569bc3,.21)
    for(const y of [.06,1.24,1.35,3.7]) box(8,.035,.21,4,y,0,0x89b3ce)
    box(.1,10,.24,0,5,0,ink)
    for(let i=0;i<16;i++) box(.13,.14,.212,.25+i*.5,1.29,0,0xdaf5ff)
  }
  const fields=c.pads.map(sensor=>field(group,sensor,violet))
  const gateColors=c.shaft ? [violet,amber] : [violet]
  const doorColor=c.shaft ? blue : violet
  for(const side of [-1,1]) {
    floorMarkers(x,side*.27,width,...gateColors)
    const jamb=markerRow(4.2,doorColor)
    jamb.rotation.z=Math.PI/2
    jamb.position.set(side*1.77,c.exitY+2.1,end+.025)
  }
  markerRow(3.54,doorColor).position.set(0,c.exitY+4.2,end+.025)
  const threshold=markerRow(3.54,doorColor)
  threshold.rotation.x=-Math.PI/2
  threshold.position.set(0,c.exitY+.019,end+.22)
  if (level===2 && !c.linked) {
    box(.1,4,3,-7.95,2,6.5,ink)
    box(.12,4,.04,-7.94,2,6.5,idle)
  }
  label('0'+level,0,level===2 ? 9.03 : 7.3,end+.03,level===2 ? 5 : 9,0x8192a9)
  label(titles[level].toUpperCase(),0,level===2 ? 8.02 : 5.78,end+.04,level===2 ? 1.9 : 2.5,ink)
  const y=c.exitY
  const panels = [-1,1].map(s=>box(1.5,4,.15,s*.75,y+2,end-.23,ink))
  const frame = [-1,1].map(s=>box(.1,4,.26,1.54*s,y+2,end,idle))
  const seam = box(.035,4,.68,0,y+2,end,0xffbb62)
  const seams = [-1,1].flatMap(s=>[
    box(.055,4,.68,1.47*s,y+2,end,0xffd97d),
    box(1.5,.025,.68,.75*s,y+2.7+.35*s,end,0xffa129)
  ])
  const glow = box(2.96,3.99,.71,0,y+2,end,0xff7221,.001)
  const front = level===1 ? [-1,1].map(s=>{
    const panel = box(1.5,4,.14,s*.75,2,joinZ+.09,ink)
    const strip = box(.045,4,.15,s*.055,2,joinZ+.09,idle)
    return {panel,strip,s}
  }) : []
  if(level===2) {
    box(2.99,3.98,.05,0,y+2,end-6.95,0xd0dce9)
    label('✓',0,y+1.85,end-6.88,3,ink)
    label('COMPLETE',0,y+1.15,end-6.88,1.8,ink)
  }
  function update(state:Chamber) {
    if(state.shaft) updateShaft!(state.shaft)
    bridges.forEach((deck,i)=>{
      deck.visible=state.extension>0
      deck.scale.z=state.extension
      deck.position.z=state.bridges[i].z+bridgeLength*(1-state.extension)/2
    })
    gate.visible = state.gate.isEnabled()
    gateBase.material.color.set(gate.visible?orange:ink)
    fields.forEach((updateField,i)=>updateField(state.pads[i].active))
    for(const {panel,strip,s} of front) {
      const slide=state.frontOpen*1.53
      panel.position.x=s*(.75+slide)
      strip.position.x=s*(.055+slide)
      strip.material.color.set(slide>0?live:idle)
    }
    panels.forEach((panel,i)=>panel.position.x=(i?1:-1)*(.75+state.doorOpen*1.52))
    const hot=state.purge>.49 && state.purge<2.6
    frame.forEach(m=>m.material.color.set(hot?0xff8738:state.solved?live:idle))
    seam.visible=glow.visible=hot
    for(const crack of seams) crack.visible=hot
    glow.material.opacity=.16+.08*Math.sin(state.purge*21)
  }
  return {group,update}
}
