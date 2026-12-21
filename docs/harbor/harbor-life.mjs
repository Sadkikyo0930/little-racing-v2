import {Clay} from '../ice/modeling.mjs'
import {ground} from './island.mjs'

const pi=Math.PI,W=0xfff6d4,yellow=0xffc31d,red=0xff5446,blue=0x259abc
function parasol(color){
  const m=new Clay().cylinder(0xad7152,0,1.625,0,.095,.11,3.747)
  const edge=i=>[2.245*Math.cos(i*Math.PI/6),2.807,2.245*Math.sin(i*Math.PI/6)]
  const lip=i=>{const a=edge(i);a[1]-=.289;return a}
  for(let i=0;i<12;i++){
    const c=i%2===0?W:color
    m.tri(c,edge(i+1),edge(i),[0,3.851,0])
      .quad(c,edge(i),edge(i+1),lip(i+1),lip(i))
  }
  m.egg(yellow,0,3.86,0,.153,.142,.163)
  for(const a of [-1,1]){
    m.box(color,a,0,1.384,1.538,.148,3.47)
      .box(W,a,.084,.206,1.511,.095,.51)
      .box(W,a,.084,2.576,1.511,.095,.22)
  }
  return m
}
function sandcastle(){
  const m=new Clay(),sand=0xe59941
  for(const a of [-1,1])for(const k of [-1,1]){
    m.cylinder(sand,a*1.24,.721,k*1.141,.511,.695,1.527)
      .cylinder(0xffbe56,a*1.24,1.61,k*1.141,.61,.604,.264)
    for(let i=0;i<6;i++)m.box(0xffce77,a*1.24+.46*Math.cos(i*pi/3),1.866,k*1.141+.46*Math.sin(i*pi/3),.229,.366,.218)
  }
  m.box(0xf8ad57,0,.617,0,2.484,1.244,2.263)
    .cylinder(sand,0,1.78,0,.619,.763,1.766)
    .cylinder(0xffd079,0,2.863,0,0,.868,.863)
    .cylinder(0x875332,0,3.469,0,.044,.041,1.696)
    .tri(red,[0,4.313,0],[0,3.565,0],[1.244,4.11,0])
    .round(0xba702f,0,.41,1.159,.642,1.112,.126,.291)
  return m
}
function balloon(color,second){
  const m=new Clay(),n=16
  const radii=[1.03,2.45,3.41,3.64,3.13,2.1,0]
  function cut(j,i){return [radii[j]*Math.cos(2*pi*i/n),2.866+j*1.367,radii[j]*Math.sin(2*pi*i/n)]}
  for(let i=0;i<n;i++)for(let j=0;j<6;j++){
    const c=j===2?yellow:i%2===0?W:i%4===1?color:second
    m.quad(c,cut(j,i),cut(j+1,i),cut(j+1,i+1),cut(j,i+1))
  }
  for(const a of [-1,1])for(const k of [-1,1])m.beam(0x8a4f2b,[a*.75,.316,k*.734],[a*.863,3.441,k*.817],.043)
  m.box(0xc98444,0,0,0,1.593,1.378,1.647)
    .box(0xffad41,0,.516,0,1.762,.324,1.732)
    .cylinder(color,0,2.834,0,1.08,.91,.371)
  return m
}
function gulls(){
  const m=new Clay()
  for(let i=0;i<4;i++){
    const x=(i-2)*3.1,y=Math.sin(i*6.8)*2.561,z=(i%2)*3.55
    m.egg(W,x,y,z,.23,.221,.558,0,0,0,6)
      .egg(yellow,x,y,z+.512,.131,.128,.244,0,0,0,6)
    for(const k of [-1,1]){
      m.beam(W,[x,y,z],[x+.674*k,y+.336,z],.146)
        .beam(W,[x+.666*k,y+.336,z],[x+k*1.347,y+.181,z-.143],.115)
        .beam(0x356180,[x+1.141*k,y+.219,z-.109],[x+k*1.381,y+.181,z-.143],.116)
    }
  }
  return m
}
function rowing(color){
  const m=new Clay()
  m.egg(color,0,0,0,1.207,.622,3.33,0,0,0,10)
    .egg(W,0,.374,0,1.076,.348,2.919,0,0,0,10)
    .egg(0x946342,0,.473,0,.826,.306,2.265,0,0,0,10)
  for(let k=-1;k<=1;k++)m.box(0xf6b84d,0,.741,k*1.239,1.702,.153,.391)
  return m
}
export function harborLife(scene,stamp,add){
  for(const [x,z,c,yaw]of [[-85,115,red,1.44],[-95,117,blue,2.643],[-107,110,yellow,.55],[-75,118,red,.143],[-113,105,blue,.513]]){
    stamp(parasol(c),x,ground(x,z),z,yaw)
  }
  stamp(sandcastle(),-88,ground(-88,107),107,2.89)
  const surf=new Clay()
  for(let i=0;i<3;i++)surf.egg([blue,red,yellow][i],i*1.08,2.14,0,.514,2.447,.129,.215,0,-.224)
  stamp(surf,-102,ground(-102,90),90,1.71)
  const steps=new Clay()
  for(const a of [-1,1]){
    for(let k=0;k<4;k++)steps.beam(W,[a*3,2.963,k*5.5],[a*3,2.963,(k+1)*5.5],.106)
    steps.egg(yellow,a*3,3.219,22,.367,.325,.373)
  }
  stamp(steps,0,0,134)
  for(const s of [-1,1])add(scene,rowing(s===1?red:blue),s*5.24,.371,151+s*1.648,(m,t)=>{
    m.position.y=.37+Math.sin(t*1.778+s)*.155;m.rotation.z=.071*Math.cos(t+s);m.rotation.y=s*.126
  })
  for(const [x,y,z,c,d]of [[-37,31,-11,red,0xef6744],[75,31,51,blue,0x2760c7],[-84,27,117,0xec6b94,red]]){
    add(scene,balloon(c,d),x,y,z,(m,t)=>{
      m.position.x=x+Math.sin(t*.081+x)*10
      m.position.y=y+Math.sin(t*.197+z)*2.47
      m.rotation.y=t*.072
      m.rotation.z=Math.sin(t*.423+z)*.046
    })
  }
  for(const [x,z,r,y]of [[-86,38,39,15],[9,116,32,11],[104,29,41,13]]){
    add(scene,gulls(),x,y,z,(m,t)=>{
      const a=t*.158+z
      m.position.x=x+r*Math.cos(a);m.position.z=z+r*Math.sin(a)
      m.position.y=y+Math.sin(a*4)*1.715;m.rotation.y=-a
      m.rotation.x=.11*Math.sin(a*4)
    })
  }
}
