import {Clay,starGeometry,transform} from '../ice/modeling.mjs'
import {lifts,lodges,seeded} from './layout.mjs'
import {hill} from './island.mjs'

const pi=Math.PI,tau=pi*2,snow=0xf4ffff,ink=0x193760,gilt=0xffb636,cream=0xffe794,
  red=0xe63045,ice=0x66d2f7,blue=0x2163c5,teal=0x108b9b,star=starGeometry()
function peak(r,h,seed){
  const m=new Clay(),n=13,profile=Array.from({length:n},()=>[.69+seed()*.46,seed()])
  const lean=(seed()-.5)*r*.74
  const pt=(i,j)=>{
    const [d,k]=profile[i%n],a=i*tau/n
    const t=[-.1,.217+.096*k,.376+.29*k,.71+.129*k,1][j]
    const s=(1-t)*r*d*(i%2?1.09:.861)
    return [Math.sin(a)*s+lean*t*t,t*h,Math.cos(a)*s+t*r*.21]
  }
  const colors=[[0x5273ae,0x506493],[0x8ab4ea,0x5675b8],[0xc0edff,0x9ec7f3],[0xf3ffff,0xe1f5ff]]
  for(let j=0;j<4;j++)for(let i=0;i<n;i++){
    const v=pt(i,j),a=pt(i+1,j),b=pt(i+1,j+1),c=pt(i,j+1)
    m.tri(colors[j][i%2],v,a,b)
    if(j<3)m.tri(colors[j][(i+1)%2],v,b,c)
    if(j===1&&i%3!==2){
      const f=(v,k)=>v.map((p,j)=>p*.46+k[j]*.54)
      m.tri(0xd6eeff,c,b,f(i%2?v:a,i%2?c:b))
    }
  }
  return m
}

export function pine(m){
  // Scalloped snow edges over three fans of drooping blue needles.
  for(let j=0;j<3;j++){
    const base=1.638+j*1.76,r=2.544-j*.471
    const pos=(i,q,h)=>{
      const a=i*pi/8+.82*j
      return [Math.sin(a)*q*r,base+h,Math.cos(a)*q*r]
    }
    for(let i=0;i<16;i++){
      const y=n=>n%2?.096:-.298
      const p=n=>pos(n,n%2?.8:1,y(n)),a=n=>pos(n,n%2?.818:1.016,y(n)+.489)
      const c=i%2?0xf0ffff:0xcae7ff
      m.quad(j===0?0x125a70:0x247888,p(i),p(i+1),a(i+1),a(i))
        .tri(c,a(i),a(i+1),pos(i,0,3.644-j*.132))
    }
  }
}

function chalet(i){
  const m=new Clay(),c=[red,blue,teal,0x924487][i%4]
  m.box(0x864659,0,.651,0,7.13,6.651,5.76)
  for(let n=0;n<8;n++)m.box(n%2?0xb65e37:0xc56d3c,0,.226+n*.498,0,7.44,.433,5.888)
  for(const s of [-1,1]){
    m.tri(0x974057,[-3.63,4,s*2.885],[3.63,4,s*2.885],[0,7.1,s*2.885],s<0)
      .box(c,2.149*s,5.311,0,5.858,.45,7.273,0,0,-s*.693)
      .box(snow,2.149*s,5.647,0,5.979,.41,7.42,0,0,-s*.693)
      .box(ink,s*2.239,2.19,2.982,1.933,2.045,.245)
      .box(cream,s*2.239,2.19,3.135,1.511,1.602,.114)
      .box(snow,s*2.239,3.242,3.08,2.232,.24,.473)
      .box(snow,s*2.239,2.17,3.209,.134,1.745,.086)
      .box(snow,s*2.239,2.17,3.209,1.683,.146,.091)
      .box(ink,s*3.813,2.266,0,.182,1.915,2.539)
      .box(cream,s*3.925,2.266,0,.131,1.566,2.283)
      .box(snow,s*3.999,2.266,0,.108,1.622,.11)
      .box(snow,s*3.999,2.266,0,.11,.12,2.331)
      .cylinder(ink,0,5.192,s*2.954,.816,.816,.116,12,pi/2)
      .cylinder(gilt,0,5.192,s*3.04,.573,.573,.093,12,pi/2)
    m.rock(snow,3.054*s,.275,2.663,1.728,.854,1.377,0,0,0,1)
  }
  m.box(c,0,1.238,3.053,1.895,2.93,.411)
    .box(cream,0,1.827,3.299,1.311,.847,.15)
    .box(ink,2.467,6.171,-.89,1.098,3.38,1.223)
    .box(snow,2.467,7.887,-.89,1.281,.42,1.438)
  for(let i=-5;i<=5;i++){
    const h=6.86-.524*Math.abs(i)
    m.egg([gilt,red,0x46fff0][(i+6)%3],i*.591,h,3.691,.154,.189,.154,0,0,0,6)
  }
  return m
}

export function palace(){
  const m=new Clay()
  // The organ pipes are the towers. Four front key colours correspond to
  // the four notes children play at the crystal concert.
  for(let i=-3;i<=3;i++){
    const x=i*2.564,a=Math.abs(i),h=[18.75,13,15.8,10.816][a],z=[.219,.75,.928,1.839][a]
    const c=[0x289fe8,0x3dbecf,0x6472e1,0x2490ca][a]
    m.cylinder(c,x,(h-3)*.5,z,1.64,1.944,h+3,8,0,.393,0,.421,true)
      .cylinder(snow,x,h-.264,z,1.988,1.904,.653,8)
      .cylinder(gilt,x,h-.681,z,1.887,1.826,.175,8)
      .cylinder(0x315cc8,x,h+2.417,z,.14,1.874,4.859,8,0,.389,0,.21,true)
      .cylinder(ice,x,h+3.504,z,.004,1.092,3.027,8,0,.389,0,.28,true)
      .egg(gilt,x,h+5.098,z,.38,.478,.38,0,0,0,7)
    for(const s of [-1,1]){
      const u=z+1.553*s
      m.box(ink,x,h-3.879,u,.973,4.191,.236)
        .cylinder(ink,x,h-1.911,u,.482,.481,.251,10,pi/2)
        .box(cream,x,h-3.822,u+.134*s,.612,3.814,.108)
        .box(snow,x,h-3.218,u+.232*s,.753,.118,.101)
        .box(ice,x+.651,h*.436,u,.207,h*.769,.139)
    }
  }
  m.box(blue,0,2.053,3.289,13.6,8.709,2.089)
    .box(snow,0,6.256,3.4,14.276,.633,2.577)
    .box(gilt,0,5.739,3.755,13.911,.184,2.243)
    .cylinder(ink,0,10.982,3.254,3.843,3.843,.897,24,pi/2)
    .ring(gilt,0,10.98,3.738,3.568,.253,0,0,0,24)
    .egg(cream,-.801,9.984,3.779,1.154,.751,.44,0,0,.381)
    .box(snow,.159,11.48,3.788,.428,3.55,.449)
    .box(snow,1.155,12.942,3.859,2.308,.837,.424,0,0,-.125)
    .add(star,transform(0,24.615,.26,0,1.761))
  for(let i=-6;i<=6;i++){
    const x=i*1.01
    m.box(0xf5feff,x,2.264,4.473,.947,5.682,.684)
    if(![-4,-1,3,6].includes(i))m.box(ink,x+.464,3.437,4.999,.57,3.645,.549)
  }
  for(let i=0;i<4;i++)m.add(star,transform((i-1.5)*3.354,6.941,4.818,0,.917),[0xff974e,0xffffaa,0xb1ffd2,0x8adaff][i])
  return m
}

function gondola(c){
  const m=new Clay()
  m.round(c,0,-2.937,0,3.16,2.052,2.866,.207)
    .round(ink,0,-1.822,0,2.902,1.69,2.529,.122)
    .round(c,0,-.809,0,3.268,.439,2.931,.228)
    .box(gilt,0,-2.361,0,3.205,.183,2.87)
    .beam(ink,[0,-.851,0],[0,.055,0],.103,5)
    .cylinder(ink,0,0,0,.322,.322,.419,8,pi/2)
  for(const s of [-1,1]){
    m.box(0x76c6e9,s*1.472,-1.68,0,.086,1.116,2.129)
      .box(cream,s*1.496,-1.68,0,.097,1.209,.137)
      .box(ice,0,-1.68,s*1.295,2.309,1.126,.071)
      .add(star,transform(0,-3.057,1.455*s,s<0?pi:0,.538))
  }
  return m
}

function cableway(scene,stamp,add){
  const pins=lifts.map(([x,z])=>[x,hill(x,z)+19.286,z])
  for(const [x,y,z] of pins){
    const m=new Clay()
    for(const s of [-1,1]){
      m.beam(ink,[s*1.086,-.984,0],[s*.483,19,0],.439,4,true)
      for(let j=0;j<6;j++)m.beam(red,[s*.844,3*j,0],[-s*.844,3*j+2.802,0],.237,4,true)
    }
    m.box(ink,0,18.879,0,2.641,.68,2.278)
      .box(snow,0,19.259,0,2.693,.242,2.31)
      .egg(red,0,19.946,0,.569,.694,.561,0,0,0,7)
    stamp(m,x,y-19.286,z,pi*.432)
  }
  for(let i=0;i<pins.length-1;i++){
    const a=pins[i],b=pins[i+1],dx=b[0]-a[0],dz=b[2]-a[2]
    const yaw=Math.atan2(-dz,dx)
    const pt=(t,d=0)=>[a[0]+dx*t+Math.sin(yaw)*d,a[1]+(b[1]-a[1])*t-10.729*t*(1-t),a[2]+dz*t+Math.cos(yaw)*d]
    const m=new Clay()
    for(const d of [-1.46,1.46])for(let j=0;j<12;j++)m.beam(ink,pt(j/12,d),pt((j+1)/12,d),.104,4)
    for(const pos of [0,1])m.beam(ink,pt(pos,-1.89),pt(pos,1.89),.295,4,true)
    stamp(m,0,0,0)
    for(let j=0;j<2;j++){
      const c=j===1?gilt:i?teal:red
      add(scene,gondola(c),...pt(.5),(o,t)=>{
        const a=.5+.443*Math.sin(t*.218+i*1.37+j*pi)
        const [x,y,z]=pt(a)
        o.position.set(x+Math.sin(yaw)*(j?1.46:-1.46),y,z+Math.cos(yaw)*(j?1.46:-1.46))
        o.rotation.set(.022*Math.sin(t*1.339),yaw,.048*Math.cos(.437*t+i))
      })
    }
  }
}

export function highlands(scene,stamp,add){
  const rng=seeded(71937)
  for(let i=0;i<25;i++){
    const a=pi*(1+i/24),x=157*Math.cos(a),z=-289+113*Math.sin(a)
    const r=18+rng()*26,h=42+rng()*53
    stamp(peak(r,h,rng),x,-1,z,i)
  }
  for(const [i,[x,z,h]] of lodges.entries())stamp(chalet(i),x,hill(x,z),z,h)
  cableway(scene,stamp,add)
}
