import {n as createKart} from '../assets/model-MAgXfVWW.js'
import * as T from '../ice/three.mjs'
import {Clay,starGeometry,transform} from '../ice/modeling.mjs'
import {part} from './town.mjs'
import {coat} from './coachwork.mjs'
import {wheelTrim,accessory,diffuser} from './fittings.mjs'
import {floor,nearest,ahead} from './island.mjs'
const pi=Math.PI,white=0xfffef8,navy=0x18448d,gold=0xffc52b,star=starGeometry()

function candy(c,t){return c.setHSL(.723+.155*Math.sin(t*1.12),.72,.704)}
// Scale, fitting height, tail attachment, accessory size and rear span.
const mounts={
  'bubble-rescue':[1,1.018,-1.513,1,1.214],
  'tiger-kart':[3.07,1.218,-1.08,1,1.23],
  'monster-truck':[3.28,1.69,-1.06,1.11,1.31],
  turtle:[1.24,1.17,-1.16,1,1.08],
  moto:[1.42,.846,-.796,.48,.42],
  frag_common:[3.4442,1.065,-1.267,1.12,1.2],
  frag_rare:[1,.808,-1.413,.81,.83],
  'birthday-star-6':[1,1.124,-1.83,1,1.01]
}
const seats={turtle:[.74*1.24,-.05*1.24,1.05*1.24],frag_common:[.52,-.1,1.18],'birthday-star-6':[.655,-.045,.81]}
export function importedCar(mat,id,body){
  const group=new T.Group(),mount=new T.Group(),chassis=new T.Group()
  const [scale,top,rear,size,span]=mounts[id]
  const rescue=id==='bubble-rescue'?body:null
  if(rescue)body=rescue.root
  group.name=id
  group.add(chassis);chassis.add(body,mount)
  body.scale.multiplyScalar(scale)
  if(id==='frag_common')body.position.y=.7209
  const solo=body.getObjectByName('HeroADriving')||body.getObjectByName('hero_a_riding')
  const paint={value:new T.Vector4(1,1,1,0)},lining={value:new T.Color()}
  const wheels=[],hub=[],extras=new Map()
  body.updateMatrixWorld(true)
  body.traverse(o=>{
    if(o.isMesh){
      // Rescue paint has its own material, no texture masking needed.
      if(rescue)return
      const m=o.material=o.material.clone()
      m.metalness=Math.min(.27,m.metalness||0)
      coat(id,o,paint,lining)
      o.castShadow=o.receiveShadow=false
    }
    // Different native rigs use two pairs of pivots, a single front fork,
    // or baked wheel meshes with just an axle reference.
    if(!/^Wheel_[FR][RL]$|^wheel_[fr][lr]?_pivot$/.test(o.name))return
    const pivot=o.name.startsWith('Wheel_')?o.parent:o
    const p=o.getWorldPosition(new T.Vector3())
    const box=new T.Box3().setFromObject(o,true)
    const axis=Math.sign(p.x),front=p.z>0
    const baked=box.isEmpty()
    const r=baked?.399:(box.max.y-box.min.y)*.5
    const outer=baked?1.015:Math.max(Math.abs(box.min.x),Math.abs(box.max.x))
    if(!baked)wheels.push({pivot,spin:o,front,r})
    for(const side of axis?[axis]:[-1,1])hub.push({x:side*(outer+.003),cx:p.x,y:p.y,z:p.z,side,front:front&&!baked,r})
  })
  if(id==='frag_common')for(const side of [-1,1])for(const front of [true,false]){
    hub.push({x:side*1.17,y:.345,z:front?1.025:-.952,front:false,r:.34,side})
  }
  if(rescue){
    for(const code of ['FL','FR','RL','RR']){
      const spin=body.getObjectByName('Wheel_'+code),pivot=spin.parent
      const side=Math.sign(pivot.position.x),front=code[0]==='F',r=spin.userData.radius
      wheels.push({pivot,spin,front,r})
      hub.push({x:pivot.position.x+side*.301,cx:pivot.position.x,y:pivot.position.y,z:pivot.position.z,side,front,r})
    }
  }
  const effects=rescue?.attach(body)
  const lacquer=rescue&&body.getObjectByName('RescuePaint').material
  const shadow=new T.Mesh(new T.PlaneGeometry(span*2.9,id==='moto'?2.9:id==='birthday-star-6'?5.6:4.42),
    new T.MeshBasicMaterial({map:T.shadowTexture(),transparent:true,opacity:.78,depthWrite:false}))
  shadow.rotation.x=-pi/2;shadow.position.y=.026;shadow.renderOrder=-1;group.add(shadow)
  let fitted,trim=[]
  function show(key,create){
    if(!extras.has(key)){
      const o=create()
      chassis.add(o)
      extras.set(key,o)
    }
    const result=extras.get(key)
    result.visible=true
    return result
  }
  function tint(c,enabled){
    if(lacquer){
      if(enabled)lacquer.color.copy(c)
      else lacquer.color.setHex(rescue.rescueRed)
    }else paint.value.set(c.r,c.g,c.b,+enabled)
  }
  const pigment=new T.Color()
  function fit(build){
    fitted=build
    lining.value.setHex(part(build.paint).trim)
    tint(pigment.setHex(part(build.paint).rgb),build.paint!=='factory')
    for(const item of extras.values())item.visible=false
    trim=[]
    if(build.wheel!=='stock')for(const [i,p]of hub.entries()){
      const o=show(build.wheel+i,()=>wheelTrim(build.wheel,p.r,p.side).mesh(mat))
      o.position.set(p.x,p.y,p.z)
      trim.push({o,p})
    }
    if(build.tail!=='classic')show(build.tail,()=>accessory(id,build.tail).mesh(mat))
    if(build.kit!=='eco')show(build.kit,()=>diffuser(id,build.kit).mesh(mat))
  }
  let last=0
  function move(j,t,shop){
    if(effects){
      effects.update(t-last,{speed:j.speed,steer:j.turn,studio:shop})
      last=t
    }
    attitude(group,chassis,j)
    if(solo)solo.visible=j.s.riding&&!shop
    if(id==='moto')chassis.rotation.z-=j.turn*j.speed*.014
    if(fitted.paint==='foam')tint(candy(pigment,t),true)
    if(fitted.paint==='pearl')tint(pigment.setHSL((t*.077)%1,.74,.565),true)
    for(const w of wheels){
      if(w.front)w.pivot.rotation.y=-j.turn*.398
      w.spin.rotation.x=j.rolling/w.r
    }
    for(const {o,p}of trim){
      const yaw=p.front?-j.turn*.398:0
      if(p.front){
        const dx=p.x-p.cx
        o.position.set(p.cx+dx*Math.cos(yaw),p.y,p.z-dx*Math.sin(yaw))
      }
      o.rotation.set(j.rolling/p.r,yaw,0,'YXZ')
    }
  }
  return {car:{group,body:chassis,rescue:effects},mount,fit,move,
    seat:rescue?.rescueSeat||seats[id],span,size,top,rear}
}
export function attitude(group,body,j){
  const {car}=j.s,{x,z,h}=car,road=nearest(car)
  const sample=a=>{const p=ahead(car,h+a,1.05);return floor(p.x,p.z)}
  const slope=Math.atan2(sample(pi)-sample(0),2.1)
  const tilt=Math.atan2(sample(pi/2)-sample(-pi/2),2.1)
  group.position.set(x,floor(x,z)+(road.dist<7?.18:.07),z)
  group.rotation.set(slope,pi-h,tilt,'YXZ')
  body.rotation.z=-j.turn*j.speed*.002
  body.rotation.x=j.bounce*.044
}
export function redKart(mat){
  const mount=new T.Group()
  const car=createKart({body:0xfc3944,accent:0xffe18a},1,{driver:mount})
  const extras=new Map()
  car.group.traverse(o=>{if(o.material&&!o.isGroup){
    if(o.material!==car.paint&&o.material!==car.accent)o.material=o.material.clone()
    if(o.material.metalness>.55)o.material.metalness=.32
    o.castShadow=false;o.receiveShadow=false
  }})
  const seat=new Clay().round(navy,.454,.786,-.609,.75,.22,.75,.147)
    .round(navy,.454,1.025,-.943,.741,.584,.163,.143,.145)
    .round(gold,.454,1.159,-.903,.717,.105,.185,.126,.14).mesh(mat)
  car.body.add(seat)
  seat.visible=false
  // A removable taxi body kit covers the open race nose and axle ends. Keep
  // the original chassis, wheel pivots, paint material and steering assembly.
  const hood=new T.Mesh(new T.RoundedBoxGeometry(1.244,.493,.977,2,.183),car.paint)
  hood.position.set(0,.393,1.366)
  hood.rotation.x=.093
  car.body.add(hood)
  const trim=new Clay()
  trim.round(navy,0,.216,1.868,1.51,.192,.195,.23)
    .round(0x183553,0,.394,1.841,.447,.171,.056,.163)
    .round(0x789abe,0,.416,1.879,.309,.031,.019,.236)
    .round(0x789abe,0,.366,1.879,.293,.022,.021,.241)
    .round(0x122841,0,.481,-1.241,1.281,.399,.234,.19)
    .round(0xffc627,0,.523,-1.369,.498,.206,.058,.135)
    .round(navy,0,.259,-1.412,1.282,.158,.256,.217)
  for(let i=0;i<3;i++)trim.box(navy,-.124+i*.124,.521,-1.41,.06,.123,.015)
  for(const a of [-1,1]){
    trim.egg(navy,a*.434,.453,1.818,.164,.124,.045,0,a*.34,0,10)
      .egg(0xffed9d,a*.434,.46,1.84,.117,.083,.043,0,a*.34,0,10)
      .egg(white,a*.414,.478,1.868,.069,.052,.024,0,a*.34,0,8)
      .round(0xff453b,a*.488,.538,-1.379,.246,.147,.067,.21)
      .round(0xffcb96,a*.483,.566,-1.422,.178,.026,.016,.219)
      .cylinder(0x303149,a*.319,.86,-1.684,.073,.073,.044,12,1.28,0,a*.1)
      .box(white,a*.379,.631,1.341,.091,.037,.65,.092)
  }
  trim.cylinder(navy,0,.668,1.319,.221,.23,.039,16,.093)
    .cylinder(gold,0,.69,1.319,.196,.201,.021,16,.093)
  const badge=star.clone();badge.rotateX(-pi*.5+.093)
  trim.add(badge,transform(0,.701,1.318,0,.161))
  car.body.add(trim.mesh(mat))
  function show(parent,k,factory,enabled,x=0){
    if(!enabled)return
    if(!extras.has(k)){
      const mesh=factory().mesh(mat)
      mesh.position.x=x
      parent.add(mesh);extras.set(k,mesh)
    }
    extras.get(k).visible=true
  }
  let paint=''
  function fit(build){
    const p=part(build.paint)
    paint=p.id
    car.paint.color.setHex(p.id==='factory'?0xe02b16:p.rgb)
    car.accent.color.setHex(p.trim)
    car.paint.metalness=.18;car.paint.roughness=.28
    for(const m of extras.values())m.visible=false
    for(const [i,w]of car.wheels.entries()){
      const sign=Math.sign(w.x)
      show(w.spin,build.wheel+i,()=>wheelTrim(build.wheel,w.r,sign),true,sign*(w.w*.5+.012))
    }
    show(car.body,build.tail,()=>accessory('red',build.tail),build.tail!=='classic')
    show(car.body,build.kit,()=>diffuser('red',build.kit),build.kit!=='eco')
  }
  function move(j,t,inShop){
    attitude(car.group,car.body,j)
    car.steering.rotation.z=j.turn*.62
    for(const w of car.wheels){
      if(w.steer)w.pivot.rotation.y=-j.turn*.447
      w.spin.rotation.x=j.rolling/w.r
    }
    seat.visible=!!j.s.job&&j.s.riding&&!inShop
    if(paint==='foam')candy(car.paint.color,t)
    if(paint==='pearl'){
      car.paint.color.setHSL((t*.077)%1,.74,.565)
      car.accent.color.setHSL((t*.077+.17)%1,.74,.795)
    }
  }
  return {car,mount,fit,move,seat:[.655,-.045,1]}
}
