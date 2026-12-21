import {orchard,palm,lamp,boulevard,front,serviceBay,promenade} from './promenade.mjs'
import {pine} from './alpine.mjs'
import {verges,fronds} from './valley.mjs'
import {aquarium,cloudFerry} from './sea-parade.mjs'
import {tidePool} from './reef.mjs'
import {districts3D} from './districts.mjs'
import {harborLife} from './harbor-life.mjs'
import * as T from '../ice/three.mjs'
import {Clay,transform,tint,starGeometry} from '../ice/modeling.mjs'
import {lots,street,seeded,flora,blocked} from './layout.mjs'
import {wheel,ground,hill,nearest} from './island.mjs'
const pi=Math.PI,W=0xfff7db,white=0xfffefd,gold=0xffb619,red=0xfa4947,
  blue=0x2374ce,sky=0x70dcf6,deep=0x204b76,navy=0x243759,wood=0x985743,mint=0x20b995
const roofs=[0xe55548,0x32b79e,0x3f88dd,0xff9a32,0xe45477,0x36afbe]
const walls=[0xffca79,0xfff1c7,0xffb595,0xffe195,0x9be4ce,0xf7c9d2]
const emblem=starGeometry()
function star(m,x,y,z,r){m.add(emblem,transform(x,y,z,0,r))}
const tw=(m,x,y,z,r)=>m.box(W,x,y,z,r*.94,r*.94,.1,0,0,.785)
function windowPane(m,x,y,z,w,h,yaw=0,flower=false){
  function b(c,u,v,f,a,r,d=.128){m.box(c,x+Math.cos(yaw)*u+Math.sin(yaw)*f,y+v,z-Math.sin(yaw)*u+Math.cos(yaw)*f,a,r,d,0,yaw)}
  b(W,0,0,0,w+.264,h+.246)
  b(0x39769c,0,0,.077,w,h,.072)
  b(0x71c3d8,0,-h*.109,.124,w*.94,h*.725,.052)
  b(W,0,0,.163,.114,h,.081)
  b(W,0,h*.188,.164,w,.119,.091)
  if(flower){
    b(0xbf5840,0,-h*.482,.257,w+.261,.4,.501)
    b(0x4fa642,0,-h*.347,.26,w+.138,.331,.351)
    for(let i=-2;i<=2;i++)b(i%2?gold:red,i*w*.174,-h*.23,.304,.228,.22,.253)
  }
}
function awning(m,x,y,z,width,c,num=9){
  for(let i=0;i<num;i++){
    const u=x+width*((i+.5)/num-.5),r=i%2===1?W:c
    m.box(r,u,y,z+.76,width/num+.014,.237,1.81,.225)
      .box(r,u,y-.39,z+1.582,width/num+.01,.453,.182)
  }
}
function cottage(b){
  const {type,id,w,d,height:h}=b
  const hotel=type==='hotel',clock=type==='clock',bakery=type==='bakery'
  const m=new Clay(),z=d/2
  const wall=hotel?0xffd184:clock?0xffe197:bakery?0xffca73:walls[(3*id+Math.floor(id/5))%6]
  const roof=bakery?red:clock?0x2a91bd:roofs[id%6]
  const floors=hotel?4:clock?3:h<6?1:h<9?2:3,ht=floors*3.14+.349
  m.box(wall,0,(ht-4)/2,0,w,ht+4,d)
    .box(0xe4a075,0,-.417,0,w+.32,2.35,d+.3)
    .box(W,0,ht-.071,0,w+.64,.412,d+.68)
  for(const a of [-1,1]){
    m.box(W,a*(w*.5-.244),ht*.5,z,.45,ht,.25)
    m.box(roof,0,ht+1.244,a*d*.263,w+1.262,.49,d*.624,a*.358)
    for(let i=0;i<2;i++)m.box(tint(roof,.81),0,ht+.687+i*.609,a*d*(.423-.165*i),w+1.21,.234,.211,a*.358)
    m.tri(wall,[a*w*.5,ht,-z],[a*w*.5,ht+2.266,0],[a*w*.5,ht,z])
    m.box(W,a*(w*.5+.053),ht+.024,0,.148,.223,d)
    for(let y=0;y<floors;y++){
      for(let q=-1;q<=1;q+=2)windowPane(m,a*w*.5,1.96+3.14*y,q*d*.24,1.617,1.712,a*pi/2)
    }
  }
  m.box(tint(roof,1.09),0,ht+2.387,0,w+1.46,.347,.585)
  m.box(0xbe6a56,w*.32,ht+1.59,-d*.28,1.38,3.4,1.432)
    .box(W,w*.32,ht+3.346,-d*.28,1.663,.337,1.66)
  for(let y=1;y<floors;y++){
    const n=hotel?6:3
    for(let a=0;a<n;a++)windowPane(m,((a+.5)/n-.5)*w,1.887+y*3.14,z,1.884,1.869,0,y===1&&a%2===0)
  }
  m.box(W,0,1.527,z,2.564,3.23,.278)
    .box(deep,0,1.481,z+.167,2.116,2.991,.206)
    .box(sky,0,1.73,z+.287,1.823,1.846,.139)
    .box(W,0,1.37,z+.38,.104,2.742,.133)
  for(const a of [-1,1])windowPane(m,a*w*.298,1.794,z,w*.28,1.986,0,!bakery)
  awning(m,0,3.309,z,w*.91,roof,hotel?15:9)
  front(m,b,ht,roof)
  if(bakery){
    m.egg(0xe78837,0,ht+3.183,0,4.68,1.67,1.8)
      .egg(0xffb845,0,ht+3.463,.057,4.436,1.636,1.822)
    for(let i=-1;i<=1;i++)m.egg(0xffe79e,i*1.828,ht+4.317,1.07,.371,.92,.627,.644,0,-.26)
    for(const i of [-1,1])m.egg(0x70311f,i*.757,ht+3.326,1.841,.157,.24,.109)
    m.ring(0x6d371f,0,ht+3.329,1.794,.315,.068,0,0,0,12)
      .box(0xffad47,0,ht+3.587,1.819,.921,.515,.198)
  }
  if(clock){
    m.box(0xfab848,0,ht+1.439,0,5.39,6.92,5.14)
      .box(W,0,ht+4.914,0,6.11,.58,6.1)
      .cylinder(roof,0,ht+6.85,0,.437,4.363,3.42,4,0,.786)
      .egg(gold,0,ht+8.68,0,.697,.697,.697)
    dial(m,0,ht+2.65,2.636,1.723)
    dial(m,0,ht+2.65,-2.636,1.723,pi)
  }
  return m
}
function dial(m,x,y,z,r,yaw=0){
  const s=Math.cos(yaw)
  m.cylinder(deep,x,y,z,r,r,.364,20,pi/2)
    .cylinder(W,x,y,z+.207*s,r*.851,r*.851,.144,20,pi/2)
  m.beam(navy,[x,y,z+.304*s],[x-r*.471,y+r*.272,z+.304*s],r*.078)
    .beam(navy,[x,y,z+.304*s],[x+r*.37,y+r*.488,z+.304*s],r*.072)
    .egg(red,x,y,z+.35*s,.134*r,.134*r,.146)
}
function garage(b){
  const m=new Clay(),{w,d}=b,z=d/2
  m.box(blue,0,2,0,w,9,d)
    .box(0x0784be,0,6.843,0,w+.576,1.5,d+.3)
    .box(white,0,7.71,0,w+1.04,.535,d+1.094)
    .box(0x174679,0,6.498,z+.47,w+.4,.669,.54)
    .box(gold,0,5.802,z+.67,w+1,.404,2.174)
    .box(0x134175,-2.615,2.54,z+.1,9.37,5.216,.469)
    .box(0x6996ae,-2.615,.162,z+2.565,9.33,.245,5.23)
  for(const a of [-1,1]){
    m.box(white,a*(w/2-.41),3.21,z,.73,6.64,.831)
    for(let i=-1;i<=1;i++)windowPane(m,a*w/2,3.025,i*4,3.78,4,a*pi/2)
    m.box(gold,-2.6+a*4.64,2.6,z+.381,.236,5.321,.242)
  }
  for(let i=0;i<6;i++)m.box(0x418ba9,-2.6,4.008+i*.23,z+.435,8.96,.173,.135)
  for(const x of [3.57,6.21])windowPane(m,x,2.67,z+.241,2.444,4.42)
  m.round(blue,0,8.321,z+.65,9.22,3.298,.57,.201)
  const c=white,y=8.34,f=z+1.003
  for(const [x,v,a,b]of [[-2.244,.407,.344,1.336],[-1.552,-.126,1.758,.32],[-.921,0,.369,2.169],[1.24,.935,1.75,.36],[.536,.476,.34,.93],[1.24,0,1.705,.34],[1.947,-.482,.338,1],[1.24,-.924,1.745,.361]])m.box(c,x,y+v,f,a,b,.207)
  for(let i=0;i<2;i++)for(let j=0;j<6;j++)m.box((i+j)%2?navy:white,-5.668+j*1.247,.306,z+3.851+i*.817,1.25,.053,.827)
  serviceBay(m,z)
  const logo=new Clay()
  logo.cylinder(0x008de1,0,9.1,0,3.19,3.19,.826,20,pi/2)
    .ring(W,0,9.1,.464,2.779,.213)
    .beam(W,[-1.2,7.951,.694],[.989,10.15,.694],.36)
    .ring(W,-1.128,7.972,.691,.45,.199)
    .ring(W,1.031,10.22,.691,.727,.261)
    .box(0x008de1,1.629,10.84,.714,.88,1.1,.704,0,0,.7)
  m.add(logo.geometry(),transform(0,3.733,2.18,0,.871))
  for(let i=0;i<4;i++){
    const x=-6.11+i*2.1
    m.box(0x1d5480,x,1.983,z+.345,1.891,3.917,.071)
    m.box(0x1a6c98,x,1.767,z+.391,1.799,3.233,.039)
    m.box(0x81cee2,x,2.547,z+.434,1.522,1.197,.116)
    m.box(0xb9f5ff,x-.112,2.691,z+.497,.173,1.003,.025,0,0,-.5)
    m.box(0x164171,x,.851,z+.423,1.526,.264,.102)
  }
  for(const a of [-1,1]){
    const x=-2.631+a*4.5
    m.box(0x142945,x,.55,z+.864,.383,1.271,.416)
    for(let i=0;i<3;i++)m.box(gold,x,.262+i*.364,z+1.094,.387,.172,.051,0,0,.26)
    m.cylinder(red,x,1.232,z+.882,.203,.222,.226,9)
  }
  return m
}

function tower(type){
  const m=new Clay()
  if(type==='light'){
    m.cylinder(0xb1988a,0,-1,0,5.16,6.7,6,12)
    for(let i=0;i<5;i++)m.cylinder(i%2?red:W,0,4+4*i,0,3.85-i*.27,4.12-i*.27,4.02,14)
    m.cylinder(0xe34042,0,22,0,3.96,3.26,1.38,14)
      .cylinder(deep,0,22.86,0,3.99,3.99,.426,14)
      .cylinder(0xffdd5d,0,24.87,0,2.269,2.269,3.76,14)
      .cylinder(red,0,27.8,0,.093,3.567,2.53,14)
      .egg(gold,0,29.25,0,.56,.56,.56)
    for(let i=0;i<8;i++)m.cylinder(deep,Math.sin(i*.7854)*2.31,24.831,Math.cos(i*.7854)*2.31,.131,.131,3.87)
    for(let i=0;i<4;i++)m.cylinder(deep,0,4+4*i,3.958-.27*i,.751,.751,.44,10,pi/2)
    m.round(blue,0,1.68,4.158,2.1,3.875,.62,.22)
    return m
  }
  if(type==='mill'){
    m.cylinder(0xffe6b4,0,5,0,3.245,5.114,16,11)
      .cylinder(red,0,15.172,0,.435,5.23,5.41,11)
      .cylinder(wood,0,5.814,0,5.082,5.121,.599,12)
      .cylinder(W,0,6.909,0,5.09,5.09,.19,12)
    for(let i=0;i<12;i++)m.cylinder(W,4.97*Math.sin(i*pi/6),6.34,4.97*Math.cos(i*pi/6),.097,.101,1.484)
    m.round(blue,0,1.957,4.828,2.11,4.38,.468,.246)
    windowPane(m,0,8.31,3.93,1.78,2.03)
    return m
  }
  m.cylinder(0x7478c9,0,1.468,0,7.141,7.565,8.91,16)
    .cylinder(W,0,5.517,0,7.62,7.49,.828,16)
    .egg(0x4d77c9,0,5.661,0,6.91,6.91,6.91,0,0,0,18)
    .ring(gold,0,6.493,.076,6.911,.189,pi/2)
    .beam(deep,[0,6.4,3.92],[0,13.43,10.889],1.811,14)
    .beam(W,[0,11.886,9.41],[0,14.195,11.71],2.15,14)
    .beam(sky,[0,14.137,11.68],[0,14.47,12.027],1.827,14)
  for(let i=0;i<12;i++)m.cylinder(0x68d7f9,Math.sin(i*pi/6)*7.24,3.112,Math.cos(i*pi/6)*7.24,.781,.781,.515,10,pi/2,i*pi/6)
  m.round(navy,0,2,7.473,3.09,4.496,.446,.233)
  star(m,0,9.075,6.14,1.655)
  return m
}
function attractions(b,anchor,add){
  const {type}=b,m=new Clay()
  if(type==='mill'){
    const r=new Clay()
    for(let i=0;i<4;i++){
      const a=i*pi/2
      const f=(c,x,y,w,h,d)=>r.box(c,x*Math.cos(a)-y*Math.sin(a),y*Math.cos(a)+x*Math.sin(a),0,w,h,d,0,0,a)
      f(wood,0,5,.41,10.12,.36)
      f(W,.962,6.519,2.056,7.217,.23)
      for(let j=0;j<6;j++)f(0xd6934d,.92,3.851+j*1.14,2.242,.126,.357)
    }
    r.cylinder(gold,0,0,0,1,1,.821,12,pi/2)
    add(anchor,r,0,12.13,4.825,(o,t)=>o.rotation.z=t*.393)
    return tower(type)
  }
  if(type==='wheel'){
    const r=new Clay(),cabs=[],colors=[red,gold,mint,blue,0x9a5ddd,0xf76f9b,0xfe8338,0x16c6d0]
    for(const i of [-1,1]){
      m.beam(W,[i*8,-1,2.63],[0,16,2.63],.592)
        .beam(red,[i*8,-1,-2.63],[0,16,-2.63],.636)
      r.ring(red,0,0,i*1.34,13.2,.36,0,0,0,32)
        .ring(W,0,0,i*1.34,11.51,.25,0,0,0,32)
    }
    m.cylinder(red,0,16,0,2.17,2.17,6.46,14,pi/2)
      .box(mint,0,-.358,0,19.751,1.518,8.762)
      .box(W,0,.359,0,20.174,.179,9)
    for(let i=0;i<3;i++)m.box(0xe5ae69,0,.367-i*.147,4.9+i*.836,7.6,.224,.875)
    for(const side of [-1,1]){
      for(let i=0;i<4;i++)m.cylinder(blue,side*(4.1+i*1.68),1.132,3.76,.088,.11,1.656)
      m.box(gold,6.609*side,1.933,3.76,5.237,.182,.191)
      m.cylinder(red,side*3.63,1.19,7.199,.339,.339,2.387,10)
      m.egg(gold,side*3.63,2.452,7.199,.42,.431,.415)
    }
    star(m,0,16,3.334,1.742)
    for(let i=0;i<8;i++){
      const a=i*pi/4,x=13*Math.cos(a),y=13*Math.sin(a)
      r.beam(blue,[0,0,0],[x,y,0],.272)
        .beam(gold,[x,y,-1.625],[x,y,wheel.offset+.11],.206)
      const c=new Clay().round(colors[i],0,-1.81,0,3.497,1.288,2.956,.213)
        .round(colors[i],0,.404,0,3.719,.531,3.128,.23)
      for(const k of [-1,1]){
        for(const z of [-1.28,1.28])c.box(W,k*1.554,-.461,z,.146,1.816,.143)
        c.box(W,0,-1.129,k*1.268,3.211,.157,.243)
          .box(W,k*1.562,-1.129,0,.187,.157,2.604)
          .box(colors[i],k*1.568,.125,0,.151,.178,2.628)
          .box(0xffdb37,0,.143,1.308*k,3.217,.201,.144)
      }
      for(let j=-1;j<=1;j++)c.egg(0xffe26a,j*.757,.054,1.28,.092,.092,.093,0,0,0,6)
      cabs.push(c)
    }
    const rotor=add(anchor,r,0,16,0,(o,t,ride)=>o.rotation.z=ride??t*.171)
    for(const [i,cab]of cabs.entries())add(rotor,cab,Math.cos(i*pi/4)*13,Math.sin(i*pi/4)*13,wheel.offset,(o,t,ride)=>o.rotation.z=-(ride??t*.171))
    return m
  }
  if(type==='fountain'){
    m.cylinder(W,0,.137,0,5.46,5.797,1.421,18)
      .cylinder(0x26c9ec,0,.828,0,5.052,5.009,.283,18)
      .cylinder(0xffd894,0,2,0,.672,1.569,2.883,11)
      .cylinder(W,0,3.194,0,2.941,1.471,.72,15)
      .cylinder(sky,0,3.563,0,2.667,2.553,.235,15)
    const spray=new Clay()
    for(let i=0;i<8;i++){
      const u=Math.cos(i*pi/4),v=Math.sin(i*pi/4)
      for(let j=0;j<5;j++){
        const r=2.629+.304*j
        spray.beam(0x77e7ff,[u*r,3.61-.11*j*j,v*r],[u*(r+.304),3.61-.11*(j+1)**2,v*(r+.304)],.164)
      }
      spray.egg(0xddffff,4.181*u,1.12,4.181*v,.43,.302,.44,0,0,0,6)
    }
    spray.cylinder(0x7debfe,0,4.72,0,.22,.54,2.946)
    star(spray,0,6.47,0,1.334)
    add(anchor,spray,0,0,0,(o,t)=>{o.rotation.y=t*.88;o.scale.y=1+Math.sin(t*4)*.054})
    return m
  }
  return tower(type)
}

function shops(b){
  const m=new Clay(),{type,w,d}=b,z=d/2
  if(type==='market'){
    m.box(0xffeca0,0,1,0,w,8.673,d)
      .box(mint,0,5.557,0,w+.817,.557,d+1.442)
    awning(m,0,4.76,z,w,red,13)
    for(let i=-1;i<=1;i++){
      windowPane(m,i*5.763,2.528,z,4.53,3.062)
      m.box(wood,i*5.763,.682,z+1.636,5.171,1.545,2.262)
      for(let k=0;k<12;k++)m.egg([gold,red,mint][i+1],i*5.763+k%6*.753-1.921,1.581,z+1.195+Math.floor(k/6)*.913,.498,.53,.487,0,0,0,6)
    }
    for(const i of [-1,1])m.egg(red,i*.722,7.435,0,2.034,2.134,1.988)
    m.egg(0x48ab57,1.251,9.931,0,1.747,.562,.72,0,0,.5)
      .beam(wood,[0,8,0],[.312,10.383,0],.216)
  }else if(type==='station'){
    m.box(0xffda66,0,1.833,0,w,9.124,d)
      .box(0x2ca5ac,0,6.578,0,w+1.431,.82,d+1.726)
      .box(0xfbbf33,0,8.643,.73,6.128,7.89,6.956)
      .cylinder(0x259cae,0,13.666,.73,.56,5.588,3.172,4,0,pi/4)
      .box(red,0,4.689,z+.963,w+1,.708,3.471,.136)
    dial(m,0,9.323,4.317,2.189)
    for(const i of [-2,-1,0,1,2])windowPane(m,i*4.326,2.432,z+.158,3.211,3.892)
    for(let i=-2;i<=2;i++)m.box(white,i*5.29,2.088,z+2.136,.331,4.32,.409)
  }else{
    const r=type==='beach'?0xffad3e:0x409bdf
    m.box(0xc97d4e,0,1,0,w,6.418,d)
    for(const a of [-1,1]){
      m.box(r,0,5.298,a*.273*d,w+1.889,.693,d*.697,.351*a)
      windowPane(m,a*w*.31,2.653,z,w*.242,2)
    }
    m.box(deep,0,1.732,z+.12,2.652,3.67,.294)
    awning(m,0,3.96,z,w,r)
    if(type==='pier')m.ring(red,0,5.886,z+.86,1.231,.232)
  }
  return m
}
function plant(k){
  const m=new Clay()
  if(fronds(k,m))return m.geometry()
  if(k==='palm')palm(m)
  else if(k==='lamp')lamp(m)
  else if(k==='banner')boulevard(m)
  else if(k==='bush'){
    m.rock(0x68c044,-.486,.662,0,.943,.934,.95)
      .rock(0x51ad4b,.495,.515,0,.926,.776,.987)
    for(let i=-1;i<=1;i++)m.rock(i%2?W:gold,i*.566,1.044,.491,.232,.214,.191)
  }else if(k==='flowers'){
    for(let i=-2;i<=2;i++){
      const a=i*4.31
      m.cylinder(0x419743,i*.492,.43,Math.sin(a)*.776,.068,.063,.989,4)
        .rock(white,i*.492,1.015,Math.sin(a)*.776,.291,.324,.302)
        .rock(gold,i*.492,1.049,Math.sin(a)*.776+.22,.113,.123,.122)
    }
  }else{
    m.cylinder(0x986038,0,1.793,0,.216,.441,4.562,7)
    if(k==='snowpine')pine(m)
    else if(k==='pine')for(let j=0;j<3;j++)m.cylinder([0x208866,0x21a065,0x54bb6d][j],0,3.27+j*1.693,0,.131,2.458-.432*j,4.452- j*.257,8,0,j,0,.22,true)
    else if(k==='poplar')m.rock(0x6fc74e,0,4.444,0,1.576,3.677,1.724,0,0,0,1)
    else orchard(m,k==='blossom')
  }
  return m.geometry()
}

function tunnel(){
  const m=new Clay()
  for(let i=0;i<20;i++){
    const a=-53.96-i*2,b=a-2
    const cross=(z,index,r)=>[r*Math.cos(index*pi/12),hill(0,z)+1.068+r*Math.sin(index*pi/12),z]
    for(const s of [-1,1]){
      const y=hill(0,a-1)
      m.box(deep,s*7.128,y+.09,a-1,1.662,1.226,2.141)
      m.rock(i%2?0x41a18a:0x2a7a6f,s*10.77,y+1.188,a-1,2.443,7.911,3.374)
    }
    for(let j=0;j<12;j++)m.quad(0x3f9c92,cross(a,j,9.08),cross(a,j+1,9.08),cross(b,j+1,9.08),cross(b,j,9.08))
    if(i%4===2)m.rock(0x74b75a,0,hill(0,b)+12.456,b,7.491,2.641,5.412,0,0,0,1)
  }
  for(const z of [-53.86,-94.11]){
    for(let j=0;j<13;j++){
      const a=j*pi/12
      m.box(j%2?0x83f5f4:0x1888c3,7.443*Math.cos(a),hill(0,z)+1.032+7.443*Math.sin(a),z,2.263,2.052,1.287,0,0,a)
    }
    for(const k of [-1,1])m.box(deep,7.504*k,hill(0,z)+.591,z,2.383,1.837,1.469)
  }
  return m
}
function boat(k){
  const m=new Clay()
  m.round(W,0,0,0,3.222,1.528,7.633,.324)
    .round(k,0,.623,0,3.354,.598,7.538,.283)
    .box(wood,0,.916,0,2.732,.177,6.88)
    .cylinder(W,0,4.431,0,.076,.116,8.189,6)
    .tri(k,[0,8.344,0],[0,1.69,0],[0,1.69,3.475])
    .tri(W,[0,7.833,-.224],[0,2.179,-.224],[0,2.179,-3.229])
    .tri(red,[0,8.872,0],[0,8.247,0],[0,8.539,-1.227])
  return m
}
function train(){
  const m=new Clay()
  for(let j=0;j<3;j++){
    const z=-j*6.3
    m.box(navy,0,.95,z,2.758,.633,6.4)
    for(const side of [-1,1])for(const i of [-1,1])m.cylinder(0x46425a,side*1.284,.673,z+i*1.86,.668,.668,.417,10,0,0,pi/2)
    if(j){
      m.box(j===2?0x24a9bf:gold,0,2.51,z,2.711,2.741,5.98)
        .box(W,0,3.987,z,3.034,.366,6.136)
      for(let i=-1;i<=1;i++)m.box(sky,0,2.943,z+i*1.946,2.786,1.34,1.454)
    }else m.box(red,0,2.799,-1.827,2.751,3.04,2.582)
      .box(sky,0,3.29,-1.992,2.879,1.436,1.476)
      .box(W,0,4.419,-1.82,3.167,.373,3.132)
      .cylinder(blue,0,2,1.229,1.194,1.194,3.673,12,pi/2)
      .cylinder(navy,0,3.56,2.281,.554,.356,1.276,8)
      .cylinder(gold,0,2.03,3.23,.691,.691,.439,12,pi/2)
  }
  return m
}
// Pack a tile directly into the final GPU buffers. A placement only rotates
// around Y, so there is no temporary BufferGeometry or normal matrix per house.
function tileGeometry(parts){
  if(parts.length===1&&!parts[0].placed)return parts[0].m.geometry()
  let length=0,count=0
  for(const {m} of parts){length+=m.points.length;count+=m.indices.length}
  const xyz=new Float32Array(length),normals=new Float32Array(length),colors=new Float32Array(length)
  const indices=length>=3*65535?new Uint32Array(count):new Uint16Array(count)
  let q=0,k=0
  for(const {m,x,y,z,yaw} of parts){
    const c=Math.cos(yaw),s=Math.sin(yaw),p=m.points,n=m.normals
    const base=q/3
    colors.set(m.colors,q)
    for(let i=0;i<m.indices.length;i++)indices[k++]=base+m.indices[i]
    for(let i=0;i<p.length;i+=3,q+=3){
      xyz[q]=x+c*p[i]+s*p[i+2];xyz[q+1]=y+p[i+1];xyz[q+2]=z-s*p[i]+c*p[i+2]
      normals[q]=c*n[i]+s*n[i+2];normals[q+1]=n[i+1];normals[q+2]=-s*n[i]+c*n[i+2]
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(xyz,3))
  g.setAttribute('normal',new T.BufferAttribute(normals,3))
  g.setAttribute('color',new T.BufferAttribute(colors,3))
  g.setIndex(new T.BufferAttribute(indices,1))
  return g
}

// Static scenery is spatially batched. Only flowers, trees and street lights
// share instanced geometry. Update their visible lists after a camera move.
export function village(scene,mat){
  const rng=seeded(1392),tiles=new Map(),moving=[]
  function stamp(m,x,y,z,yaw=0,range=0){
    // World-coordinate structures (tunnel, rails, runway, cables) must not
    // share a tile centred at the world origin. Each has its own bounds.
    const placed=!!(x||y||z||yaw)
    const key=placed?Math.floor(x/37)+','+Math.floor(z/37):'fixed'+tiles.size
    if(!tiles.has(key))tiles.set(key,[])
    tiles.get(key).push({m,x,y,z,yaw,placed,range})
  }
  function add(parent,kit,x,y,z,fn){
    const mesh=kit.mesh(mat)
    mesh.position.set(x,y,z);parent.add(mesh)
    moving.push({mesh,fn})
    return mesh
  }
  for(const b of lots){
    let kit
    if(['house','hotel','clock','bakery'].includes(b.type))kit=cottage(b)
    else if(b.type==='garage')kit=garage(b)
    else if(['market','station','beach','pier'].includes(b.type))kit=shops(b)
    else{
      const g=new T.Group();g.position.set(b.x,b.y,b.z);g.rotation.y=b.yaw
      scene.add(g);kit=attractions(b,g,add)
    }
    stamp(kit,b.x,b.y,b.z,b.yaw)
  }
  stamp(tunnel(),0,0,0)
  aquarium(scene,stamp,add,mat)
  cloudFerry(scene,add)
  for(let i=0;i<10;i++){
    const x=i<5?-70+i*32:i<8?173:-173,z=i<5?155+i%2*8:-97+(i-5)*56
    add(scene,boat(roofs[i%6]),x,.3,z,(m,t)=>{
      m.position.y=.376+.326*Math.sin(i+t*1.61)
      m.rotation.y=t*.033+i*2.17
      m.rotation.z=.107*Math.sin(t+i)
    })
  }
  const dock=new Clay()
  for(let i=0;i<17;i++)dock.box(i%2?0xcc9457:0xa97b48,0,1.531,i*1.414,6.1,.479,1.359)
  for(const a of [-1,1])for(let k=0;k<5;k++)dock.cylinder(wood,3*a,.611,5.5*k,.357,.462,4.7)
  stamp(dock,0,0,134)
  const rail=new Clay()
  for(let i=-32;i<=37;i+=2){
    rail.box(wood,152,hill(152,i)+.06,i,3.657,.214,.281)
    for(const a of [-1,1])rail.beam(navy,[152+a,hill(152,i)+.16,i],[152+a,hill(152,i+2)+.16,i+2],.152,4,true)
  }
  stamp(rail,0,0,0)
  add(scene,train(),152,1.726,0,(m,t)=>{
    m.position.z=13+19*Math.sin(t*.202)
    m.position.y=hill(152,m.position.z-5)+.329
    m.rotation.x=Math.atan2(hill(152,m.position.z-12)-hill(152,m.position.z+2),14)
  })
  const line=new Clay()
  for(let k=0;k<2;k++){
    const z=k===0?-4:48
    const pos=i=>[i,hill(i,z)+6.43+i*i*.024,z]
    for(let i=-7;i<7;i++){
      line.beam(wood,pos(i),pos(i+1),.036)
      const p=pos(i+.5)
      line.tri(roofs[(i+12)%6],pos(i),pos(i+1),[p[0],p[1]-1.19,z])
    }
    for(const a of [-1,1])line.cylinder(0x478c99,7*a,hill(7*a,z)+3.919,z,.095,.159,7.922)
  }
  stamp(line,0,0,0)
  promenade(stamp)
  harborLife(scene,stamp,add)
  districts3D(scene,stamp,add,mat)
  tidePool(scene,stamp,add)
  const batches=[]
  for(const source of tiles.values()){
    const mesh=new T.Mesh(tileGeometry(source),mat)
    mesh.userData.range=source[0].range
    source.length=0
    mesh.matrixAutoUpdate=false
    mesh.geometry.computeBoundingSphere()
    scene.add(mesh);batches.push(mesh)
  }
  tiles.clear()
  const detail=[...flora,...street].map(p=>p.type==='tree'&&(p.shade<.367||p.x>10&&p.x<20&&p.z>5&&p.z<15)?{...p,type:'blossom',k:p.k*.876}:p)
  for(let i=0;i<230;i++){
    const x=-109+66*rng(),z=-113+55*rng()
    if(nearest({x,z}).dist<8||blocked({x,z},1.1))continue
    detail.push({type:'flowers',x,z,y:ground(x,z),yaw:0,k:.6+rng()*.42,shade:rng()})
  }
  verges(detail)
  const repeated=[]
  for(const type of new Set(detail.map(p=>p.type))){
    const data=detail.filter(p=>p.type===type).map(p=>{
      const color=type==='flowers'?[0xff736b,gold,0xffafe2,0xfff3d9][Math.floor(rng()*4)]:
        type==='banner'||type==='lamp'||type==='blossom'?white:p.shade<.32?0xe2faff:p.shade<.67?0xffedba:white
      return {...p,m:transform(p.x,p.y,p.z,p.yaw,p.k||1),color:new T.Color(color)}
    })
    const mesh=new T.InstancedMesh(plant(type),mat,data.length)
    mesh.frustumCulled=false
    scene.add(mesh)
    const close=['bush','flowers','coral','fern','berm'].includes(type)
    const radius=close?1.136:type==='palm'?1.343:type==='banner'||type==='lamp'?1.779:2.822
    repeated.push({data,mesh,close,radius,range:close?(type==='flowers'?51:65):101})
  }
  const pos=new T.Vector3(1000,1000,1000),last=new T.Vector3(),dir=new T.Vector3()
  let aspect=-1
  return function update(t,cam,low,ride){
    for(const {mesh,fn}of moving){
      if(mesh.parent===scene){
        const max=mesh.userData.range||(ride!=null?215:low?113:148)
        mesh.visible=mesh.position.distanceToSquared(cam.position)<max*max
        if(!mesh.visible)continue
      }
      fn(mesh,t,ride,cam)
    }
    const eye=cam.position
    cam.getWorldDirection(dir)
    if(aspect===cam.aspect&&eye.distanceToSquared(pos)<1.81&&last.dot(dir)>.994)return
    aspect=cam.aspect;last.copy(dir);pos.copy(eye)
    const cutoff=Math.cos(Math.atan(Math.tan(cam.fov*pi/360)*aspect)+.23)
    for(const {data,mesh,close,radius,range}of repeated){
      let count=0,changed=false
      const far=range*range*(low?(close?.31:.52):1)
      for(const v of data){
        const dx=v.x-eye.x,dz=v.z-eye.z,h=dx*dx+dz*dz
        const along=dx*dir.x+dz*dir.z
        if(h>far||along<Math.sqrt(h)*cutoff-13){v.slot=-1;continue}
        // Cull leaves between the lens and player instead of snapping the
        // chase camera forward when it brushes the edge of a crown.
        if(h<84&&along<6.6&&eye.y-v.y<9.3){
          const width=radius*(v.k||1)+.373
          if(h<width*width||!close&&along>0&&Math.abs(dx*dir.z-dz*dir.x)<width){
            v.slot=-1;continue
          }
        }
        if(v.slot!==count){
          mesh.setMatrixAt(count,v.m);mesh.setColorAt(count,v.color)
          v.slot=count;changed=true
        }
        count++
      }
      mesh.count=count;mesh.visible=!!count
      if(count&&changed){
        for(const attr of [mesh.instanceMatrix,mesh.instanceColor]){
          attr.clearUpdateRanges()
          attr.addUpdateRange(0,count*attr.itemSize)
          attr.needsUpdate=true
        }
      }
    }
    const horizon=ride!=null?173:low?86:133
    for(const b of batches){
      const {center,radius}=b.geometry.boundingSphere
      const far=radius+(b.userData.range||horizon)
      b.visible=eye.distanceToSquared(center)<far*far
    }
  }
}
