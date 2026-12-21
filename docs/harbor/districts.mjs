import {Clay,starGeometry,transform} from '../ice/modeling.mjs'
import {gardensOfMist} from './sky-gardens.mjs'
import {palace,highlands} from './alpine.mjs'
import {overgrowth,valley} from './valley.mjs'
import {hill,ground,nearest,bank} from './island.mjs'
import {seeded,wildLots,blocked,gates} from './layout.mjs'

const pi=Math.PI,milk=0xfffbeb,navy=0x182955,white=0xffffff,cheek=0xff8895,
  poppy=0xf84246,gold=0xffb719,lagoon=0x24c3db,blue=0x2375c7,wood=0xaa573b
const badge=starGeometry()
const star=(m,x,y,z,r)=>m.add(badge,transform(x,y,z,0,r))
function face(m,w,y,z,scale=1){
  const k=scale
  for(const a of [-1,1]){
    const x=w*a
    m.egg(navy,x,y,z,.126*k,.175*k,.074*k)
      .egg(white,x-.024*k,y+.062*k,z+.069*k,.049*k,.05*k,.029*k)
      .egg(cheek,x*1.36,y-.185*k,z-.012*k,.145*k,.075*k,.073*k)
  }
}
function arch(color,secondary,r=7.6){
  const m=new Clay()
  for(const a of [-1,1]){
    const x=a*r
    m.cylinder(color,x,1.928,0,.43,.65,4.856)
      .cylinder(white,x,.423,0,.92,1.07,1.181)
      .cylinder(gold,x,3.803,0,.71,.71,.49)
    for(let j=0;j<3;j++){
      const z=(j-1)*.798,h=4.44+Math.sin(j*2)
      m.egg([poppy,gold,lagoon][j],x+a*j*.49,h,z,.78,1.049,.772)
        .beam(white,[x,2.31,0],[x+a*j*.49,h-.95,z],.032)
    }
  }
  for(let i=0;i<26;i++){
    const pt=(n,d)=>[(r+d)*Math.cos(n*pi/26),3.68+(r+d)*.86*Math.sin(n*pi/26),0]
    m.beam(i%2===0?color:secondary,pt(i,0),pt(i+1,0),.47,8)
      .beam(gold,pt(i,-.61),pt(i+1,-.61),.135,6)
    if(i%2===0)m.egg(white,...pt(i,-.625),.213,.203,.221)
  }
  m.cylinder(blue,0,3.7+r*.86,.27,1.728,1.728,.653,18,pi/2)
    .ring(milk,0,3.7+r*.86,.65,1.587,.114)
  star(m,0,3.7+r*.86,.697,1.32)
  return m
}
export function hatchling(body=0x48c99c,spines=0xf8853d){
  const m=new Clay()
  for(const x of [-.248,.248]){
    m.egg(body,x,.246,.036,.226,.217,.346)
      .egg(body,x*1.568,.529,.108,.131,.136,.334,-.31,0,-x)
  }
  m.egg(body,0,.596,-.076,.463,.526,.493)
    .egg(milk,0,.589,.153,.369,.431,.337)
    .egg(body,0,.443,-.572,.232,.196,.615,.214)
    .egg(body,0,1.205,.085,.655,.583,.61)
    .egg(milk,0,1.003,.441,.567,.292,.4)
  for(let i=-1;i<=1;i++)m.cylinder(spines,i*.29,1.751-.091*Math.abs(i),.001,.017,.164,.387,6,0,0,-i*.47)
  for(const a of [-1,1])m.egg(0x417166,.161*a,1.092,.822,.037,.033,.024)
  face(m,.26,1.302,.639,.78)
  for(let i=0;i<4;i++)m.rock(spines,0,1.34-i*.213,-.397-i*.152,.14,.231,.153)
  return m
}
function bronto(){
  const green=0x36be94,light=0x88de8c,spine=0xff9653,m=new Clay()
  for(const a of [-1,1])for(const b of [-1,1]){
    m.cylinder(green,2.48*a,1.831,2.414*b,1.01,1.209,5.02,9)
      .egg(light,2.48*a,.414,2.414*b,1.35,.61,1.218)
    for(let i=-1;i<=1;i++)m.egg(milk,2.48*a+i*.597,.562,2.414*b+1.079,.294,.415,.377)
  }
  m.egg(green,0,4.769,-.118,4.542,3.337,6.36,0,0,0,14)
    .egg(light,0,3.861,1.314,4.125,2.63,5.45,0,0,0,14)
    .egg(green,0,7.726,4.104,1.787,5.97,1.781,.164,0,0,12)
    .egg(light,0,7.868,4.55,1.537,5.83,1.664,.183)
    .egg(green,0,12.882,5.146,2.774,2.806,3.145,0,0,0,14)
    .egg(light,0,12.081,7.253,2.927,1.684,2.073,0,0,0,14)
  for(let i=-2;i<=2;i++)m.rock(spine,.841*i,15.527-.29*i*i,4.715,.727,1.185,.831,.12,0,-.452*i)
  for(const a of [-1,1]){
    m.egg(navy,1.832*a,13.167,7.243,.495,.681,.407,0,.541*a)
      .egg(white,1.758*a,13.444,7.593,.17,.208,.134)
      .egg(cheek,2.326*a,12.389,8.361,.397,.207,.154,0,.653*a)
      .egg(0x378883,.81*a,12.53,9.156,.146,.146,.102)
    for(let i=0;i<6;i++)m.egg(0x96e890,4.11*a,5.41+Math.sin(i*2),i-2.86,.294,.422,.411)
  }
  for(let i=0;i<5;i++)m.rock(spine,0,7.849-i*i*.143,1.863-i*1.678,1,1.468,1.05)
  m.egg(green,1.854,4.34,-7.369,1.41,1.404,5.9,.114,-.404)
  for(let i=-3;i<3;i++)m.beam(navy,[i*.437,11.597+i*i*.038,9.244-i*i*.021],[(i+1)*.437,11.597+(i+1)**2*.038,9.244-(i+1)**2*.021],.075)
  return m
}
function volcano(){
  const m=new Clay()
  const points=[]
  for(let i=0;i<16;i++)points.push(1+.067*Math.sin(i*5.871))
  const layers=[[36,-8],[28,7],[22,13],[16.7,23],[13.1,31],[10.7,34],[8.6,33]]
  for(let j=0;j<6;j++){
    const v=(k,i)=>{const [r,y]=layers[k],a=i*pi/8,w=points[i%16]
      return [r*Math.cos(a)*w,y+(w-1)*22,r*Math.sin(a)*w]}
    for(let i=0;i<16;i++){
      const c=[0xa94934,0xd36737,0x94393a,0x743548,0x492e43,0xf44c27][j]
      m.quad(c,v(j,i),v(j+1,i),v(j+1,i+1),v(j,i+1))
      if(i%3===0&&j>=i%4){
        const a=v(j,i),b=v(j+1,i)
        m.beam(0xff641b,a,b,1.489,6).beam(0xffb51c,[a[0]*1.042,a[1],a[2]*1.042],[b[0]*1.063,b[1],b[2]*1.063],.918)
      }
    }
  }
  m.cylinder(0xffb821,0,32.401,0,9.774,9.774,1.81,16)
  return m
}
function tent(){
  const m=new Clay()
  m.box(0xff8b28,0,1.25,0,8,3.059,6.857)
    .box(0x622c36,0,1.262,3.536,3.155,3.523,.09)
  for(const a of [-1,1]){
    m.box(0xffba4a,a*2.316,4.609,0,6.148,.361,8.442,0,0,-a*.67)
      .beam(wood,[a*4.61,-.25,4.09],[a*4.61,2.917,4.09],.159)
      .egg(milk,a*1.17,4.988,4.265,.481,.477,.35)
      .egg(milk,a*1.17,4.315,4.265,.481,.477,.35)
  }
  m.beam(milk,[-1.167,4.63,4.265],[1.167,4.63,4.265],.311)
    .cylinder(wood,0,7.687,0,.12,.138,4.281)
    .tri(poppy,[0,9.817,0],[0,7.221,0],[3.623,9.116,0])
  return m
}
function snowPal(){
  const m=new Clay()
  m.egg(0xe6f9ff,0,3.923,0,5.381,5.412,5.381,0,0,0,15)
    .egg(white,0,10.748,0,4.07,3.729,4.002,0,0,0,16)
    .cylinder(0xe53543,0,8.088,0,3.775,3.845,1.414,18)
    .ring(0xff912b,0,8.607,0,3.728,.23,pi/2)
    .box(poppy,-1.1,6.57,4.447,1.394,4.037,.382,.421,0,-.23)
    .box(gold,-1.45,5,5.129,1.454,.523,.419,.424,0,-.23)
    .cylinder(0xff8117,0,10.478,4.346,.031,.591,2.739,9,pi/2)
    .egg(blue,0,13.972,0,4.123,2.548,4.123,0,0,0,13)
    .ring(0x03c4d8,0,13.008,0,3.955,.581,pi/2)
    .egg(white,0,16.337,0,1.193,1.19,1.193)
  star(m,0,14.22,4.144,.821)
  face(m,1.34,11.305,3.634,2.861)
  for(const a of [-1,1]){
    m.beam(wood,[a*3.141,4.456,0],[a*8.45,8.407,0],.31)
      .egg(poppy,a*8.625,8.648,0,1.1,1.807,1.317,0,0,-a*.714)
      .egg(poppy,a*7.524,9.128,.294,.524,.905,.629)
  }
  for(let i=-2;i<=2;i++)m.egg(navy,i*.51,9.326+i*i*.101,3.706-i*i*.008,.143,.142,.142)
  for(let i=0;i<2;i++)m.egg(navy,0,4.552-i*1.632,5.291,.42,.416,.335)
  return m
}
function iceHome(){
  const m=new Clay().egg(white,0,0,0,6.193,6.193,6.193,0,0,0,14)
    .cylinder(0xbceaff,0,.98,5.31,2.897,2.897,3.787,12,pi/2)
    .cylinder(0x3470aa,0,.88,7.211,2.16,2.16,.234,16,pi/2)
  for(let i=0;i<4;i++)m.ring(0x87c6ea,0,i*1.361+.527,0,Math.sqrt(38.34-(i*1.361+.527)**2),.126,pi/2)
  return m
}
export function blueWhale(){
  const m=new Clay().egg(0x218dc8,0,-.785,0,6.61,5.383,11.58,0,0,0,16)
    .egg(0xdcffff,0,-2.611,1.151,6.282,4.094,10.884,0,0,0,15)
    .egg(0x1b7baf,0,.262,-10.722,2.88,2.56,7.783,.521)
  for(const a of [-1,1]){
    m.egg(0x2198cf,3.031*a,4.018,-16.69,4.862,.931,2.455,.466,.166*a,.447*a)
      .egg(0x208ec4,6.581*a,-.663,1.03,4.777,1.067,1.782,.112,-a*.644,-a*.23)
      .egg(navy,4.537*a,1.148,7.411,.847,.961,.788,0,a*.71)
      .egg(white,a*4.498,1.591,7.992,.259,.277,.253)
      .egg(cheek,a*5.153,.146,6.568,1.145,.374,.613,0,a*.764)
  }
  for(let i=-4;i<4;i++){
    const pos=k=>[k*.81,.182+.081*k*k,11.624-.155*k*k]
    m.beam(navy,pos(i),pos(i+1),.152)
  }
  return m
}
function hangar(){
  const m=new Clay().box(0xe1f8ff,0,3.41,0,14.31,7.397,10.881)
    .cylinder(0x2986c4,0,6.121,0,7.535,7.535,11.781,16,pi/2)
    .box(0x20456a,0,3.291,6.026,12.438,7.279,.37)
    .ring(white,0,10.07,5.993,2.245,.334)
  star(m,0,10.07,6.136,1.974)
  for(const a of [-1,1])m.box(poppy,a*5.681,3.122,6.342,1.134,7.461,.387)
  for(let i=-3;i<=3;i++)m.box(milk,0,5.482,i*1.627,14.454,.49,.335)
  return m
}
function radioTower(){
  const m=new Clay()
  for(let i=0;i<6;i++)m.cylinder(i%2?poppy:milk,0,1.548+i*3.15,0,2.978,2.98,3.164,10)
  m.cylinder(blue,0,18.926,0,5.653,3.366,1.958,10)
    .cylinder(0x346181,0,21.31,0,5.514,4.259,3.64,10,0,0,0,.2,true)
    .cylinder(white,0,23.351,0,5.969,5.969,.611,10)
    .cylinder(blue,0,24.291,0,3.208,5.73,1.489,10)
    .cylinder(milk,0,25.575,0,.147,.217,5.791)
    .egg(poppy,0,28.65,0,.742,.712,.747)
  for(let i=0;i<10;i++){
    const a=i*pi/5
    m.beam(white,[4.218*Math.cos(a),19.71,4.218*Math.sin(a)],[5.63*Math.cos(a),23.314,5.63*Math.sin(a)],.142)
  }
  return m
}
function dock(){
  const m=new Clay()
  for(const a of [-1,1])m.cylinder(wood,3.378*a,3.391,0,.294,.358,8.827)
  m.box(lagoon,0,5.536,0,8.556,3.484,.711)
    .ring(milk,0,5.681,.545,2.212,.658)
  for(let i=0;i<4;i++)m.cylinder(poppy,2.211*Math.cos(i*pi/2),5.681+2.211*Math.sin(i*pi/2),.566,.716,.716,1.296,10,0,0,i*pi/2)
  return m
}
function nestBed(){
  const m=new Clay()
  for(let i=0;i<14;i++){
    const a=i*pi/7
    m.egg(i%2?0xcb6934:0xf5942e,3.377*Math.sin(a),.423,3.377*Math.cos(a),1.756,.571,.727,.265,a,.17,7)
  }
  m.cylinder(0xffc12b,0,.32,0,3.628,3.63,.691,16)
  for(let i=-1;i<=1;i++)m.egg(milk,1.47*i,1.141,.55*i*i,.751,1.224,.771,-.1,0,.23*i)
  return m
}
function flareTree(c){
  const m=new Clay().cylinder(wood,0,1.679,0,.31,.41,4.17,7)
  for(let j=0;j<3;j++)m.rock(c,j*1.31-1.29,4.615+j%2*1.13,0,1.986,2.571,2.234,0,0,j,1)
  return m
}
export function districts3D(scene,stamp,add,mat){
  gardensOfMist(scene,stamp,add,mat)
  const seed=seeded(56984),put=(m,x,z,h=0)=>stamp(m,x,ground(x,z),z,h)
  for(const lot of wildLots){
    const {kind,x,y,z}=lot
    if(kind==='neck'){
      add(scene,bronto(),x,y,z,(o,t)=>{
        o.rotation.y=.699+Math.sin(t*.69)*.086
        o.rotation.x=.03*Math.sin(t*1.93)
      })
    }else if(kind==='volcano'){
      stamp(volcano(),x,y,z)
      for(let i=0;i<4;i++){
        const puff=new Clay().rock(0xffd2b7,0,0,0,3.867,3.838,4.8,0,0,0,1)
          .rock(0xfff2e1,2.636,1.2,0,2.65,2.46,2.785,0,0,0,1)
        add(scene,puff,x,y+31,z,(m,t)=>{
          const k=(t*.18+i*.25)%1
          m.position.set(x-10*k,y+33+26*k,z+Math.sin(t*.3+i)*3)
          m.rotation.y=t*.3+i;m.scale.setScalar(Math.sin(k*pi)*1.43)
        })
      }
    }else{
      const [make,yaw]={
        tent:[tent,-2.1],nest:[nestBed,pi],snowman:[snowPal,-.729],igloo:[iceHome,-.83],
        hangar:[hangar,-1.57],tower:[radioTower,0],crystal:[palace,0],
        dock:[dock,1.811],whale:[dock,-1.326]
      }[kind]
      stamp(make(),x,y,z,yaw)
    }
  }
  // Star festival promenade and a small duck pond in the town centre.
  put(arch(0xff5359,0xff9a28),0,-11)
  for(let i=0;i<6;i++){
    const duck=new Clay().egg(gold,0,0,0,.59,.414,.862).egg(0xffdb59,0,.614,.57,.484,.53,.462)
      .egg(poppy,0,.49,1,.344,.106,.323)
    for(const a of [-1,1])duck.egg(navy,a*.241,.714,.931,.057,.063,.056)
    add(scene,duck,32,0,-4,(o,t)=>{
      const a=t*.318-i*.36
      o.position.set(32+Math.cos(a)*6,.165+.088*Math.sin(t*3+i),-4+Math.sin(a)*4)
      o.rotation.y=-a;o.scale.setScalar(i===0?1.3:.65)
    })
  }
  // Stone arches and giant rib bones on the volcanic island.
  for(const [x,z,yaw] of gates){
    const m=new Clay()
    for(const side of [-1,1]){
      for(let i=0;i<7;i++)m.rock(i%2?0xbf5837:0xdd7442,side*(8.859+.264*Math.cos(i)),i*1.596,0,2.321,2.148,2.314,0,.267*i,0,1)
      m.rock(0xf28f49,side*6.8,11.245,0,4.6,1.964,2.73,0,.05,side*-.19,1)
    }
    m.rock(0xffa23e,0,12.035,0,5.871,2.16,2.774,0,0,0,1)
    overgrowth(m,seed)
    star(m,0,12.29,2.79,1.687)
    put(m,x,z,yaw)
  }
  valley(scene,stamp,add,hatchling)
  highlands(scene,stamp,add)
  const shard=new Clay()
  for(let i=-2;i<=2;i++){
    const h=7.61-1.38*Math.abs(i)
    shard.cylinder(i%2?0x5edfff:0x8caffc,i*1.161,h*.35,0,.843,1.057,h,5,0,i,-i*.26,.31,true)
    shard.cylinder(0xe6ffff,i*1.956,h*.8,0,.001,.911,1.882,5,0,i,-i*.26)
  }
  for(let i=0;i<90;i++){
    const p={x:-127+seed()*252,z:-349+seed()*175}
    if(Math.abs(p.x)<22&&p.z<-233||nearest(p).dist<12||blocked(p,7)||bank(p.x,p.z)<5)continue
    put(shard,p.x,p.z,i)
  }
  // An actual take-off strip runs between the hangars, with aiming arrows.
  const airstrip=new Clay()
  for(let i=-85;i<79;i+=4){
    const v=(u,z,h=.163)=>[279+u,hill(279+u,z)+h,z]
    const patch=(c,l,r,h)=>airstrip.quad(c,v(l,i,h),v(l,i+4,h),v(r,i+4,h),v(r,i,h))
    patch(0x54789a,-13,13)
    if((i+85)%12===0)patch(milk,-.25,.25,.203)
    for(const k of [-1,1]){
      patch(i%3===0?poppy:milk,11.68*k,12.666*k,.207)
      if((i+85)%16===0)airstrip.egg(gold,...v(k*13.77,i,.26),.391,.47,.391)
    }
  }
  stamp(airstrip,0,0,0)
  for(const [x,z]of [[249,59],[349,49],[330,-26],[256,-64]]){
    const wind=new Clay().cylinder(blue,0,5.212,0,.109,.161,11.23)
    for(let i=0;i<6;i++)wind.cylinder(i%2?poppy:milk,0,10.478,i*.913,1.184-i*.136,1.312-i*.136,.929,10,pi/2)
    put(wind,x,z,1.08)
  }
  const leap=(cam,t)=>{
    // Keep the wildlife camera target stable when close to the photo perch.
    const s=Math.min(1,Math.max(0,(Math.hypot(cam.position.x-417,cam.position.z-10)-33)/19))
    return 9.32*s*s*(3-2*s)*(.5+.5*Math.sin(t*.743-1.432))**3
  }
  add(scene,blueWhale(),417,2.5,10,(o,t,ride,cam)=>{
    const lift=leap(cam,t)
    o.position.y=2.253+.579*Math.sin(t*1.513)+lift
    o.rotation.set(.114*Math.sin(t)-.044*lift,-1.179+.112*Math.sin(t*.62),.096*Math.cos(t))
  })
  const spray=new Clay()
  for(let i=0;i<22;i++){
    const a=i*2.4,r=1+seed()*3,s=.184+seed()*.236
    spray.egg(i%3?milk:lagoon,Math.cos(a)*r,3.27-r*.674+seed()*3,Math.sin(a)*r,s,s*1.782,s)
  }
  spray.cylinder(0xd3fcff,0,1.35,0,.661,.254,3.22,8)
  add(scene,spray,417,6.448,10,(o,t,ride,cam)=>{
    const r=.4+.63*Math.max(0,Math.sin(t*1.51))
    o.scale.set(r,r,r);o.rotation.y=t;o.position.y=6.57+.579*Math.sin(t*1.513)+leap(cam,t)
  })
  for(const [x,z,c]of [[-35,15,0xf9994e],[-25,34,0xff919b],[22,29,0xff88a1],[43,11,0xff846f],[18,-2,0xf59938]]){
    if(nearest({x,z}).dist>8&&!blocked({x,z},1.6))put(flareTree(c),x,z)
  }
}
