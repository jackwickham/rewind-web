export type Field = {x:number,y:number,z:number,w:number,h:number,d:number}

export function groundField(x:number,z:number,width=2.3) {
  return {x,y:.65,z,w:width,h:1.3,d:width,active:false}
}

export function contains(f:Field, p:{x:number,z:number}, y:number) {
  return Math.abs(p.x-f.x)<f.w/2 && Math.abs(p.z-f.z)<f.d/2 && Math.abs(y-f.y)<f.h/2
}
