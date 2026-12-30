import * as T from 'three'
import type {Field} from './fields.ts'

export const violet=0x7842db, blue=0x007be8, amber=0xf48a10, live=0x00b99c

// Small flush colour keys stay the same hue as their field, even under power.
export function marker(group:T.Object3D,color:number,x:number,y:number,z:number,vertical=false) {
  const dot=new T.Mesh(new T.CircleGeometry(.145,32),new T.MeshBasicMaterial({color,fog:false}))
  dot.position.set(x,y,z)
  if(!vertical) dot.rotation.x=-Math.PI/2
  group.add(dot)
}

const canvas=document.createElement('canvas')
canvas.width=canvas.height=32
const ctx=canvas.getContext('2d')!
ctx.fillStyle='white'
ctx.beginPath()
ctx.arc(16,16,15,0,Math.PI*2)
ctx.fill()
const disc=new T.CanvasTexture(canvas)

export function field(group:T.Group,{x,y,z,w,h,d}:Field,color:number) {
  const vertices=new Float32Array(3*Math.ceil(w*d*h*58))
  for(let i=0;i<vertices.length;i+=3) {
    vertices[i]=(Math.random()-.5)*w
    vertices[i+1]=Math.random()*h
    vertices[i+2]=(Math.random()-.5)*d
  }
  const positions=new T.BufferAttribute(vertices.slice(),3)
  const sparks=new T.Points(new T.BufferGeometry().setAttribute('position',positions),
    new T.PointsMaterial({color,map:disc,size:.052,transparent:true,depthWrite:false,fog:false}))
  sparks.position.set(x,y-h/2,z)
  group.add(sparks)
  return (active:boolean,occupied=active)=>{
    sparks.material.opacity=occupied || active ? 1 : .76
    sparks.material.size=active ? .072 : .052
    const offset=performance.now()*.00022
    for(let i=1;i<vertices.length;i+=3) positions.array[i]=(vertices[i]+offset)%h
    positions.needsUpdate=true
  }
}
