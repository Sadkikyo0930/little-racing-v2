import {Clay} from '../ice/modeling.mjs'
import {reefs} from './island.mjs'
const pi=Math.PI,white=0xfffcf4,gold=0xffc43b,navy=0x1c3857
function cay(r,i){
  const m=new Clay()
  m.egg(0x24c6a6,0,-.92,0,r*1.29,1.36,r*1.2,0,0,0,16)
    .egg(0xffdb78,0,-.738,0,r*1.18,2.65,r*1.07,0,0,0,16)
    .egg(0x9ace47,.5,.627,0,r*.844,2.031,r*.774)
  for(const a of [-1,1]){
    const x=a*r*.42,y=8+3.477*Math.sin(a+i)
    m.beam(0xa85a35,[x,1,0],[x+a*2,y*.58,0],.513)
      .beam(0xbc7247,[x+a*2,y*.58,0],[x+a*1.3,y,0],.35)
    for(let j=0;j<9;j++){
      const t=j*pi*2/9
      m.egg(j%2?0x26bb60:0x9ce141,x+a*1.3+2.33*Math.sin(t),y+j%2*.62,2.33*Math.cos(t),1.21,.31,3.272,.37,t,0,8)
    }
  }
  for(let n=0;n<6;n++){
    const a=2.399*n
    m.rock(n%2?0xd18c51:0xc27947,r*.859*Math.sin(a),.643,r*.796*Math.cos(a),1.376,1.11,1.34)
  }
  if(i%2===0){
    m.cylinder(navy,0,5.375,0,.14,.217,7.63)
      .tri(0xfd5447,[0,7,0],[0,9.188,0],[3.941,8.47,0])
      .cylinder(0xff572e,0,3.61,0,2.481,2.745,1.805,14)
      .cylinder(gold,0,4.51,0,0,2.327,.587,14)
  }
  return m
}
function dolphin(){
  const m=new Clay()
  m.egg(0x378ae9,0,.172,.013,.654,.733,1.873,0,0,0,12)
    .egg(0xeafcff,0,-.091,.199,.623,.573,1.72)
    .egg(0x2288e5,0,.115,1.626,.293,.187,.869)
    .egg(0x2982b7,0,.922,-.393,.093,.732,.37,-.371)
  for(const s of [-1,1]){
    m.egg(0x275599,s*.558,.042,-1.899,.738,.107,.311,0,s*.534)
      .egg(navy,s*.443,.267,1.306,.129,.171,.137)
      .egg(white,s*.457,.309,1.433,.044,.046,.021)
      .egg(0x2873ba,s*.831,.027,-.015,.791,.108,.314,0,s*.514,s*-.282)
  }
  return m
}
function coralArch(){
  const m=new Clay(),palette=[0xff5b52,0xffab12,0xffe26b,0x30e4bd,0x438ff9,0x936adf]
  for(let k=0;k<6;k++){
    const p=i=>[(20.4-k*.984)*Math.cos(i*pi/20),1.57+(20.4-k*.984)*Math.sin(i*pi/20),0]
    for(let i=0;i<20;i++)m.beam(palette[k],p(i),p(i+1),1.09,4,true)
  }
  for(const a of [-1,1])for(let k=0;k<7;k++)m.egg(white,a*(19+Math.sin(k*2.68)*3.16),1+Math.cos(k*.77)*2.66,Math.cos(k*3.714)*2,3.24,2.79,2.813)
  return m
}
export function tidePool(scene,stamp,add){
  for(const [i,p]of reefs.entries())stamp(cay(p.r,i),p.x,0,p.z,.823*i)
  stamp(coralArch(),-24,0,231,.717)
  for(let i=0;i<6;i++){
    const anchor=i<3?[-62,225]:[58,215]
    add(scene,dolphin(),anchor[0],.1,anchor[1],(o,t)=>{
      const a=t*.354+i*.816,phase=a*4.81
      const x=anchor[0]+Math.cos(a)*26,z=anchor[1]+Math.sin(a)*27
      o.position.set(x,Math.sin(phase)*3.813-.226,z)
      o.rotation.set(-.636*Math.cos(phase),-a,.078*Math.sin(a))
    })
  }
}
