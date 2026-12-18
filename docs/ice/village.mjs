import * as T from './three.mjs'
import { Clay, transform, tint, starGeometry } from './modeling.mjs'
import { randomSource, lerp, smooth } from './course.mjs'

const PI=Math.PI,half=PI/2,white=0xfffcff,snow=0xf7faff
const timber=0x8f4626,wood=0xc2763c,dark=0x512b3b,gold=0xffbc27
const paint=[0xd92f3e,0x139eaa,0xe88621,0x2c78bf,0xe95132,0x455ea1]

function chalet(variant){
  const c=new Clay()
  const body=paint[variant%paint.length],floor=0x703834,beam=0x783835
  const h=variant%3===0?5.45:4.48, gable=h+3.85,wide=4.5
  c.box(0x5d5e75,0,.12,0,9.3,1.26,8.3)
  c.box(body,0,h*.5,0,9,h,8)
  for(const s of [-1,1]){
    c.tri(body,[-wide,h,s*4],[wide,h,s*4],[0,gable,s*4],s<0)
    c.box(beam,0,h-.05,s*4,9.3,.3,.32)
    c.box(beam,0,h+1.61,s*4, .27,3.15,.24)
    for(const a of [-1,1]){
      c.box(beam,a*4.43,h*.5,s*3.93,.3,h,.3)
      c.beam(beam,[a*2.53,h,s*4.03],[a*.91,h+2.34,s*4.03],.23,6,true)
    }
    const slope=Math.atan(3.85/4.5)
    c.box(0x773842,s*2.53,h+1.72,0,7.13,.55,9.6,0,0,-s*slope)
    c.box(snow,s*2.58,h+2.16,0,7.43,.62,9.9,0,0,-s*slope)
    c.box(0xb56635,s*2.53,h+1.72,4.83,7.14,.45,.18,0,0,-s*slope)
    c.box(timber,s*4.42,h-.24,0,.38,.28,8.94)
    for(let j=1;j<h-.5;j+=.58)c.box(tint(body,.78),0,j,s*4.01,8.8,.035,.045)
    for(let k=0;k<3;k++){
      const z=-3.1+2.8*k
      c.rock(white,s*5.13,h+.08,z, .48,.46,1.44,0,s*.22,0)
    }
  }
  // Solid ridge cap, layered white eaves, stone chimney.
  c.box(white,0,gable+.38,0,.95,.53,9.92)
  c.box(0xa84a38,2.4,gable-.4,-2.2,1.09,3.28,1.15)
  c.box(0x613034,2.4,gable+1.14,-2.2,1.4,.45,1.49)
  c.box(white,2.4,gable+1.39,-2.2,1.5,.24,1.56)
  function window(x,y,z,w,h,side=0){
    const plane=(col,dx,dy,dz,a,b,l)=>c.box(col,x+(side?dz*side:dx),y+dy,z+(side?dx:dz),side?l:a,b,side?a:l)
    plane(dark,0,0,.075,w+.39,h+.4,.2)
    plane(0xffc452,0,0,.19,w,h,.11)
    plane(beam,0,0,.26,.11,h+.15,.12)
    plane(beam,0,0,.27,w+.15,.12,.14)
    plane(timber,0,-h*.5-.22,.21,w+.63,.19,.58)
    plane(white,0,-h*.5-.09,.24,w+.65,.17,.63)
  }
  window(0,h+1.54,4.05,1.42,1.36)
  for(const s of [-1,1]){
    window(s*2.8,2.58,4,1.47,1.74)
    window(4.5*s,2.57,-2,1.4,1.6,s)
    window(4.5*s,2.57,1.6,1.4,1.6,s)
  }
  c.box(floor,0,1.74,4.1,1.82,3.48,.38)
  c.box(wood,0,1.66,4.32,1.38,3.02,.1)
  c.box(0xffae2b,0,2.24,4.41,.71,.89,.1)
  c.box(timber,0,.47,4.86,3.54,.33,1.85)
  c.box(timber,0,.22,5.56,3.85,.36,1.22)
  c.box(beam,0,3.83,4.91,4.65,.32,2.3,.19)
  c.box(white,0,4.09,4.95,4.79,.34,2.43,.19)
  for(const s of [-1,1]){
    c.box(wood,s*1.58,2.04,5.62,.25,3.42,.25)
    c.box(0xf2a637,s*1.32,3.19,5.55,.29,.53,.28)
    c.box(0x5b2635,s*1.32,3.51,5.55,.47,.12,.46)
  }
  for(let i=0;i<8;i++){
    const x=-4.22+i*1.21
    c.cylinder(0xace8ff,x,gable+.33-Math.abs(x)*.85,4.94,.11,.017,.41+(i%3)*.16,5)
  }
  return c.geometry()
}
function fir(variant=0,cheap=false){
  const g=new Clay(),rand=randomSource(750+variant)
  const color=[0x065966,0x007966,0x20476c,0x276b66][variant%4]
  const n=cheap?5:8
  g.cylinder(0x673944,0,1.1,0,.27,.39,2.3,6)
  const tiers=cheap?3:4
  for(let k=0;k<tiers;k++){
    const y=1.37+k*(cheap?2.1:1.67)
    const r=(3.1-.54*k)*(1+(rand()-.5)*.16),h=cheap?3.61:3.37
    const ring=(angle,radius,high)=>[Math.sin(angle)*radius,high,Math.cos(angle)*radius]
    const phase=k*1.64+rand(),pts=[]
    for(let j=0;j<n;j++){
      const a=phase+j*2*PI/n,rr=r*(.91+rand()*.16)
      const offset=(.5-rand())*.57
      pts.push([ring(a,.94*rr,y+offset),ring(a,rr*.84,y+.74+offset*.81),ring(a,rr*.93,y+.77+offset*.86),ring(a,rr*.76,y+1.21+offset*.58)])
    }
    for(let j=0;j<n;j++){
      const a=pts[j],b=pts[(j+1)%n]
      const shade=tint(color,.86+rand()*.25)
      g.quad(shade,a[0],b[0],b[1],a[1])
      if(!cheap){
        g.tri(0x11475b,[0,y-.24,0],b[0],a[0])
        g.quad(0xb2c6ed,a[1],b[1],b[2],a[2])
        g.quad(white,a[2],b[2],b[3],a[3])
      }
      g.tri(k===tiers-1?white:snow,a[cheap?1:3],b[cheap?1:3],[.11,y+h,0])
    }
  }
  return g.geometry()
}

function penguin(scarf,pose){
  const p=new Clay(),navy=0x182b55
  p.egg(navy,0,.89,0,.72,.89,.62,0,0,0,14)
  p.egg(white,0,.93,.18,.62,.78,.53,0,0,0,12)
  p.egg(navy,0,1.64,0,.687,.654,.623,0,0,0,14)
  for(const sign of [-1,1]){
    p.egg(white,sign*.197,1.59,.316,.413,.496,.335,0,0,0,12)
    p.egg(0xff9915,sign*.293,.119,.186,.237,.14,.364,-.051,sign*.21,0)
    p.egg(0xff96a0,sign*.377,1.523,.616,.109,.056,.045,.11,sign*.31,0,8)
    const wave=pose||sign===1
    p.egg(navy,sign*.776,wave?1.371:1.01,.012,.192,.534,.201,0,0,sign*(wave?-.88:.71))
    const x=sign*.235
    const eye=(a,b)=>p.beam(0x111734,[x+.103*Math.cos(a),1.695+.089*Math.sin(a),.655],[x+.103*Math.cos(b),1.695+.089*Math.sin(b),.655],.026)
    for(let i=0;i<5;i++)eye(i*PI/5,(i+1)*PI/5)
  }
  p.egg(0xff9612,0,1.524,.691,.147,.085,.137,0,0,0,8)
  p.egg(0xf7640c,0,1.424,.66,.105,.06,.134,0,0,0,8)
  p.ring(scarf,0,1.27,.023,.641,.112,half,0,.12,16)
  p.round(scarf,-.314,1.017,.701,.242,.61,.128,.14,0,.22,-.21)
  p.egg(scarf,-.202,1.257,.685,.224,.143,.141,0,0,.27)
  return p.geometry()
}
function snowman(){
  const p=new Clay()
  p.egg(snow,0,1.41,0,1.47,1.55,1.4,0,0,0,14)
  p.egg(white,0,3.32,0,1.16,1.09,1.072,0,0,0,14)
  p.ring(0xf3414e,0,2.54,0,1.076,.192,half,0,0,16)
  p.round(0xf3414e,-.574,1.94,1.235,.433,1.43,.168,.13,-.16,0,-.168)
  p.cylinder(0x18365b,0,4.192,0,1.46,1.46,.18,16,0,0,.1)
  p.cylinder(0x27537a,-.077,4.725,0,.96,.913,1.14,16,0,0,.1)
  p.cylinder(0xeba638,-.04,4.436,0,.976,.97,.184,16,0,0,.1)
  p.cylinder(0xff9016,0,3.27,1.364,0,.186,.8,8,half)
  for(const s of [-1,1]){
    p.egg(0x152543,s*.402,3.56,.978,.11,.14,.09)
    p.beam(timber,[s,1.62,0],[s*2.71,3.06,.05],.092)
    p.beam(timber,[s*2.19,2.64,0],[s*2.39,3.38,-.118],.083)
    p.egg(0xff98a2,s*.671,3.205,.869,.166,.086,.067,0,s*.5)
  }
  for(let i=-2;i<=2;i++)p.egg(0x253154,.168*i,2.955+i*i*.039,.998,.056,.056,.056,0,0,0,6)
  for(let i=0;i<3;i++)p.egg(0x32405f,.069,1.977-i*.453,1.402,.139,.139,.102)
  return p.geometry()
}
function lamp(){
  const p=new Clay()
  p.cylinder(0x245080,0,2.37,0,.1,.161,4.74,7)
  p.cylinder(0x14365b,0,.47,0,.24,.42,.958,7)
  p.cylinder(0x184475,0,4.3,0,.37,.23,.32,6)
  p.cylinder(0xffc342,0,4.856,0,.455,.32,.862,6)
  p.cylinder(0x113453,0,5.498,0,.128,.674,.49,6)
  p.cylinder(white,0,5.583,0,.147,.67,.488,6)
  p.egg(gold,0,5.847,0,.156,.156,.156,0,0,0,6)
  for(let k=0;k<4;k++){
    const a=k*PI/2
    p.beam(0x382439,[Math.cos(a)*.308,4.376,Math.sin(a)*.308],[Math.cos(a)*.43,5.353,Math.sin(a)*.43],.045)
  }
  return p.geometry()
}
function gondola(){
  const p=new Clay()
  p.round(0xe82635,0,-.68,0,3.76,1.48,2.79,.22)
  p.round(0x175185,0,.356,0,3.71,1.665,2.713,.13)
  p.round(0xec3542,0,1.218,0,3.81,.38,2.834,.26)
  p.round(snow,0,1.451,0,3.68,.236,2.664,.26)
  for(const a of [-1,1]){
    p.box(0x77ceef,0,.69,a*1.358,3.411,.49,.026)
    p.box(0xf32f36,0,.375,a*1.37,.12,1.63,.116)
    for(const b of [-1,1])
      p.box(0xff3942,b*1.705,.33,a*1.242,.208,1.61,.206)
  }
  p.beam(0x274475,[0,1.47,0],[0,2.92,.621],.129)
  p.box(0x153b63,0,2.92,.615,1.3,.222,.32)
  return p.geometry()
}
function arrow(dir){
  // Local +X is screen right when a sign faces the approaching kart.
  const a=new Clay()
  a.box(0x234178,0,1.23,0,.156,2.47,.19)
  a.box(0xfff6d5,0,2.88,0,3.76,2.04,.216)
  a.box(0x183368,0,2.88,.058,3.54,1.86,.157)
  a.box(white,0,3.928,0,3.887,.172,.374)
  for(const dx of [-.667,.667])for(const s of [-1,1]){
    a.beam(0xffbf22,[dx-dir*.269,2.88+s*.722,.16],[dx+dir*.37,2.88,.16],.335,4,true)
  }
  return a.geometry()
}

function gradeSign(uphill){
  const g=new Clay(),ink=0x163569
  g.box(ink,0,1.73,0,.19,3.63,.19)
  g.box(white,0,3.5,0,3.02,3.02,.22,0,0,PI/4)
  g.box(ink,0,3.5,.116,2.89,2.89,.094,0,0,PI/4)
  g.box(0xffc233,0,3.5,.164,2.66,2.66,.061,0,0,PI/4)
  const a=uphill?.464:-.464
  const at=(x,y,z=.241)=>[x*Math.cos(a)-y*Math.sin(a),3.5+y*Math.cos(a)+x*Math.sin(a),z]
  g.beam(ink,at(-1.18,-.49),at(1.18,-.49),.142,4,true)
  g.box(ink,...at(-.01,-.052),1.571,.338,.067,0,0,a)
  g.box(ink,...at(-.082,.223),.965,.35,.074,0,0,a)
  g.box(0xffe17d,...at(.009,.223,.286),.65,.198,.041,0,0,a)
  for(const x of [-.492,.492]){
    g.egg(ink,...at(x,-.204,.27),.191,.196,.048,0,0,0,8)
    g.egg(white,...at(x,-.204,.313),.089,.094,.026,0,0,0,7)
  }
  g.box(white,...at(.687,-.03,.284),.147,.102,.033,0,0,a)
  return g.geometry()
}

export function villageKit(){
  return {
    houses:paint.map((_,i)=>chalet(i)), trees:[fir(0),fir(1),fir(2),fir(3)],far:fir(1,true),
    birds:[penguin(0xf32542,true),penguin(0x267bfa,false),penguin(0xff8d17,true)],
    snowman:snowman(),lamp:lamp(),gondola:gondola(),arrow:[arrow(-1),arrow(1)],
    star:starGeometry()
  }
}
export function placeAt(t,scenery,g,d,x,y=0,yaw=0,scale=1){
  const p=t.pose(d,x,y)
  const m=transform(p.pos.x,p.pos.y,p.pos.z,p.yaw+yaw,scale)
  scenery.repeat(g,m)
  return m
}
function lift(scene,scenery,t,kit,mat,start,end,count,actors){
  const diff=end.clone().sub(start)
  const rot=Math.atan2(-diff.z,diff.x)
  const path=u=>start.clone().lerp(end,u).add(new T.Vector3(0,-3.6*Math.sin(u*PI),0))
  const wires=new Clay()
  for(let j=0;j<26;j++){
    const a=path(j/26),b=path((j+1)/26)
    wires.beam(0x1c345d,a.toArray(),b.toArray(),.091)
  }
  for(const p of [start,end]){
    wires.cylinder(0x7487a8,p.x,p.y-12,p.z,.338,.762,24.5,8)
    wires.box(0x365780,p.x,p.y-.156,p.z,1.365,.46,4.036,0,rot)
    wires.box(white,p.x,p.y+.126,p.z,1.483,.274,4.155,0,rot)
  }
  scene.add(wires.mesh(mat))
  const cars=new T.InstancedMesh(kit.gondola,mat,count)
  cars.castShadow=true;cars.frustumCulled=false;scene.add(cars)
  actors.push(time=>{
    for(let j=0;j<count;j++){
      const progress=(time*.017+j/count)%1
      const now=path(progress)
      const m=transform(now.x,now.y,now.z,rot,1)
        .multiply(new T.Matrix4().makeRotationZ(Math.sin(time*1.4+j)*.045))
        .multiply(new T.Matrix4().makeTranslation(0,-2.92,-.615))
      cars.setMatrixAt(j,m)
    }
    cars.instanceMatrix.needsUpdate=true
  })
}
function startArch(scene,t,mat,kit){
  const c=new Clay(),p=t.pose(0),bar=8.47,w=12.36
  for(const s of [-1,1]){
    c.box(0x204683,w*s,4.176,0,1.16,8.452,1.36)
    c.box(0xe42647,w*s,1.14,0,1.79,2.64,1.79)
    for(let j=0;j<4;j++)c.box(white,w*s,2.26+j*1.34,0,1.21,.52,1.42)
    c.box(gold,w*s,6.826,0,1.66,.24,1.66)
    c.cylinder(timber,w*s,10.22,0,.081,.081,3.15,6)
    c.tri(0xf92946,[w*s,11.782,0],[w*s,10.111,0],[(w+2.265)*s,11.23,0])
  }
  c.box(0x163b85,0,bar,0,w*2+1.895,2.31,1.24)
  c.box(white,0,bar+1.284,0,w*2+2.12,.38,1.39)
  c.box(0xffb321,0,bar-1.03,0,w*2+1.94,.226,1.36)
  for(const s of [-1,1]){
    for(let i=0;i<15;i++)for(let j=0;j<3;j++){
      c.box((i+j)%2?white:0x1d3259,s*(2.62+i*.648),bar-.522+j*.614,-.63,.653,.617,.15)
    }
    c.box(0x154793,0,bar,s*.4,4.27,2.47,.8)
    c.add(kit.star,transform(0,bar+.118,s*1.05,0,1.873))
    for(const a of [-1,1])c.add(kit.star,transform(a*1.58,bar,s*.92,0,.566))
  }
  const g=c.mesh(mat);g.position.copy(p.pos);g.rotation.y=p.yaw;g.castShadow=true
  scene.add(g)
}
export function bunting(t,scenery,d,h=9){
  const p=t.pose(d)
  const m=transform(p.pos.x,p.pos.y,p.pos.z,p.yaw)
  const g=scenery.tile('bunting'+Math.floor(d/110))
  const kit=new Clay(),w=p.width+2.9
  const pos=x=>[x,h+2.1*Math.pow(x/w,2),0]
  for(const sign of [-1,1]){
    kit.cylinder(timber,sign*w,(h+2)*.5,0,.09,.18,h+3,6)
    kit.egg(gold,sign*w,h+2.61,0,.233,.233,.233,0,0,0,6)
  }
  for(let i=0;i<22;i++){
    const l=w*(2*i/22-1),r=w*(2*(i+1)/22-1)
    const a=pos(l),b=pos(r)
    kit.beam(0x493353,a,b,.041,4)
    const f=pos((l+r)*.5)
    kit.tri([0xfd3934,0xffc311,0x0476cf,0xfefef4][i%4],a,b,[f[0],f[1]-1.116,.28])
  }
  g.add(kit.geometry(),m)
}
export function populate(scene,t,scenery,kit,mat,actors){
  const rng=randomSource(962)
  startArch(scene,t,mat,kit)
  for(const c of [2.22,18.83,27.78])bunting(t,scenery,t.m(c),c===.81?10.8:9.5)
  for(const s of [-1,1]){
    const to=t.m(3.12)
    for(let j=0,d=-95+s*6;d<to;j++,d+=17+rng()*6){
      if(Math.abs(d)<9)continue
      const p=t.pose(d),x=s*(p.width+10+rng()*4)
      placeAt(t,scenery,kit.houses[(j*5+(s>0?4:1))%6],d,x,-1.08,s*half+s*.22+rng()*.13,.96+rng()*.4)
      placeAt(t,scenery,kit.trees[j%4],d+9,s*(p.width+6),-.44,0,.85+rng()*.76)
      placeAt(t,scenery,kit.lamp,d,s*(p.width+2.75),.17,s*half)
      if(j%3===0)placeAt(t,scenery,kit.houses[j%6],d+6,s*(p.width+30),-.14,s*half,.97+rng()*.81)
    }
    for(const [from,to]of [[-.1,4.85],[18.1,21.08],[23.42,28.96]]){
      const a=from<0?-6:t.m(from),b=t.m(to)
      for(let d=a;d<b-2.62;d+=3.6){
        const offset=(trackD)=>t.width[t.index(trackD)]+2.23
        const pt=(trackD,h)=>t.position(trackD,s*offset(trackD),h)
        const p=pt(d,0),g=scenery.tile('rail'+Math.floor(d/63)+s)
        g.box(0x915439,p.x,p.y+.967,p.z,.369,2.144,.369)
        g.rock(snow,p.x,p.y+2.063,p.z,.354,.21,.356)
        for(const [y,w,c]of [[1.49,.221,wood],[.846,.159,timber],[1.656,.155,white]])
          g.beam(c,pt(d,y).toArray(),pt(d+3.64,y).toArray(),w,6,true)
      }
    }
    for(const [from,to]of [[2.53,4.86],[9.15,10.76],[17.68,s>0?18.88:20.83],[21.18,28.75]]){
      for(let d=t.m(from);d<t.m(to);d+=4.2+3.1*rng()){
        const p=t.pose(d)
        const x=5.5+rng()*3
        placeAt(t,scenery,kit.trees[Math.floor(rng()*4)],d,s*(p.width+x),-.73,rng()*3,.67+rng()*.89)
      }
    }
  }
  const warning=[gradeSign(false),gradeSign(true)]
  for(const [c,side,rise] of [[2.49,1,0],[8.78,-1,1],[17.77,1,1],[20.48,1,0],[24.23,1,1],[26.38,-1,0]]){
    const d=t.m(c)
    placeAt(t,scenery,warning[rise],d,side*(t.width[t.index(d)]+2.91),.15,PI-side*.326,.941)
  }
  // A curve reads before it is reached. Signs go on the outside of each bend.
  for(const c of [.94,1.94,3.83,4.99,5.98,6.91,8.01,9.11,10.13,10.94,11.87,12.93,13.9,15.1,17.16,18.1,19.1,20.16,21.88,22.96,23.87,24.97,25.87,27.06,27.94]){
    const i=t.at(c),dir=-Math.sign(t.curvature[i])
    if(!dir)continue
    for(let j=-1;j<=1;j+=2){
      const d=t.m(c)+j*6.75
      placeAt(t,scenery,kit.arrow[dir>0?1:0],d,-dir*(t.width[t.index(d)]+1.78),0,PI+dir*.28,1.04)
    }
  }
  for(const [c,s,k,size]of [[.39,-1,0,1.73],[.61,1,1,1.52],[1.31,-1,1,1.11],[2.71,1,0,1.52],[3.92,-1,2,1.64],[7.16,-1,0,1.19],[10.37,1,1,1.38],[15.16,-1,2,1.42],[18.45,1,0,1.41],[20.42,-1,1,1.44],[21.09,1,2,1.23],[23.44,-1,2,1.2],[24.51,1,0,1.63],[27.63,1,0,1.33],[28.74,-1,2,1.33]]){
    const d=t.m(c),p=t.pose(d)
    placeAt(t,scenery,kit.birds[k],d,s*(p.width+1.68),p.i>=t.at(5)&&p.i<t.at(9)?.15:.55,s*2.34,size)
  }
  for(const [c,s,size]of [[1.78,1,1.25],[3.78,-1,1.82],[4.81,1,1.26],[18.5,-1,1.37],[23.9,1,1.64],[27.84,-1,1.2]]){
    placeAt(t,scenery,kit.snowman,t.m(c),s*(t.width[t.at(c)]+5.4),.22,s*2.23,size)
  }
  lift(scene,scenery,t,kit,mat,t.position(0,-28,20),t.position(t.m(3.87),17,24),8,actors)
  lift(scene,scenery,t,kit,mat,t.position(t.m(18.25),32,22),t.position(t.m(21.67),-32,21),7,actors)
}
