import * as T from '../ice/three.mjs'
import {Clay,starGeometry,transform} from '../ice/modeling.mjs'
import {heroActor} from './hero.mjs'
import {redKart,importedCar} from './fleet.mjs'
import {modelAsset} from './assets.mjs'
import {friends} from './town.mjs'
import {floor,nearest,distance,bearing} from './island.mjs'

const pi=Math.PI,cream=0xfff3d6,dark=0x272442,pink=0xff857b,gold=0xffc52b,navy=0x18448d,blue=0x268bea,white=0xfffef8
const star=starGeometry()
function emblem(m,x,y,z,k){
  m.add(star,transform(x,y,z,0,k))
}
function eyes(m,k=1,front=.48){
  for(const a of [-1,1]){
    const x=a*.192
    m.egg(dark,x,.035,front,.062*k,.091*k,.039,0,0,0,8)
      .egg(white,x-.016,.065,front+.035,.021,.024,.012,0,0,0,6)
      .egg(pink,a*.321,-.075,front-.06,.07,.034,.03,0,a*.51,0,7)
  }
}
function smile(m,z,y=-.114,w=.105){
  for(let i=-3;i<3;i++)m.beam(dark,[w*i/3,y+.0055*i*i,z-.002*i*i],[w*(i+1)/3,y+.0055*(i+1)**2,z-.002*(i+1)**2],.012)
}
function animal(m,f){
  const {kind:k,fur:c,shirt:s}=f
  const bird=k==='chick'||k==='penguin',panda=k==='panda',rabbit=k==='rabbit'
  const ear=panda?dark:c
  for(const a of [-1,1]){
    if(k==='cat'||k==='fox'){
      m.cylinder(c,a*.363,.405,0,.028,.224,.496,5,0,0,-a*.32)
        .cylinder(0xff9780,a*.369,.46,.12,.012,.134,.265,5,0,0,-a*.32)
    }else if(rabbit){
      m.egg(c,a*.24,.535,0,.16,.415,.134,0,0,-a*.24)
        .egg(0xff998f,a*.24,.561,.063,.095,.329,.09,0,0,-a*.24)
    }else if(k==='dog'){
      m.egg(0x754232,a*.518,.043,-.021,.158,.358,.21,-.19,0,a*.22)
    }else if(k==='koala'){
      m.egg(c,.488*a,.241,0,.274,.281,.19).egg(cream,.493*a,.236,.073,.218,.211,.134)
    }else if(!bird&&k!=='rex'&&k!=='seal'){
      m.egg(ear,a*.397,.34,0,.203,.203,.144)
        .egg(panda?0x463951:0xec9779,a*.4,.36,.07,.128,.134,.103)
    }
  }
  m.egg(c,0,0,0,.551,.505,.489,0,0,0,14)
  if(k==='penguin'){
    for(const i of [-1,1])m.egg(white,i*.155,.037,.314,.301,.35,.221,0,i*.07)
    m.egg(s,0,.441,0,.487,.214,.441)
      .ring(cream,0,.378,0,.427,.061,pi/2)
      .egg(gold,0,.632,0,.14,.124,.146)
  }
  if(!bird)m.egg(cream,0,-.154,.179,.464,.32,.34,0,0,0,12)
  if(k==='cat')for(let i=-1;i<=1;i++)m.egg(0xb14e24,i*.15,.314,.346-Math.abs(i)*.031,.04,.114,.05,-.65,0,-i*.18)
  for(const a of [-1,1]){
    if(panda||k==='dog'&&a===-1)m.egg(panda?0x493b4a:0x754232,a*.218,.041,.425,.142,.181,.063,0,.23*a,-a*.46)
    if(k==='cat'||k==='otter')for(let i=0;i<2;i++)m.beam(0x6f4c41,[a*.32,-.119-i*.041,.439],[a*.557,-.098-i*.103,.421],.009)
  }
  eyes(m,1.04,k==='penguin'?.538:panda||k==='dog'?.487:.465)
  if(k==='penguin')m.egg(gold,0,-.071,.546,.129,.059,.117)
  else if(k==='koala')m.egg(dark,0,-.038,.522,.083,.124,.069)
  else if(bird){
    m.egg(0xff7621,0,-.062,.489,.139,.067,.106)
      .egg(0xffa819,0,.497,0,.061,.125,.08,.18,0,-.25)
  }else{
    m.egg(rabbit||k==='cat'?0xe46265:dark,0,-.065,.516,.069,.042,.032)
    smile(m,.519,-.173,.104)
  }
  if(k==='cat'||rabbit){
    const x=k==='cat'?.405:-.377
    for(let j=-1;j<=1;j+=2)m.egg(rabbit?0xfc5286:s,x+j*.08,.355,.306,.108,.081,.052,0,0,j*.25)
    m.egg(gold,x,.355,.36,.055,.055,.038)
  }else if(panda){
    m.cylinder(white,0,.509,0,.293,.262,.243,10)
    for(let i=-1;i<=1;i++)m.egg(white,i*.173,.64,0,.166,.161,.225)
  }else if(k==='fox'){
    for(const a of [-1,1])m.ring(0x5a3c54,a*.203,.041,.491,.145,.018,0,0,0,12)
    m.beam(0x5a3c54,[-.07,.061,.49],[.07,.061,.49],.022)
  }else if(k==='rex'){
    for(let i=-1;i<=1;i++)m.cylinder(0xff8934,i*.272,.491-.084*i*i,0,.036,.15,.338,6,0,0,-i*.61)
  }else if(k==='koala'){
    for(const i of [-1,1])m.egg(0x18345c,.206*i,.315,.316,.183,.134,.111).egg(0x85efff,.206*i,.329,.376,.151,.109,.093)
  }else if(k==='seal'){
    for(const i of [-1,1])for(let d=0;d<2;d++)m.beam(navy,[.234*i,-.092-.061*d,.512],[.551*i,-.064-.165*d,.456],.009)
    m.cylinder(blue,0,.465,0,.295,.285,.123,12)
      .egg(white,0,.556,0,.389,.143,.332)
    emblem(m,0,.549,.329,.102)
  }else if(!bird){
    const hat=k==='bear'?gold:k==='otter'?white:s
    m.egg(hat,0,.421,0,.427,.216,.42)
      .egg(k==='bear'?gold:navy,0,.371,.331,.446,.041,.286)
    emblem(m,0,.492,.407,.095)
  }
}
function person(mat,f){
  const group=new T.Group(),torso=new T.Group(),shirt=f.shirt
  const headClay=new Clay(),suit=new Clay()
  animal(headClay,f)
  const head=headClay.mesh(mat)
  head.position.y=.823
  suit.round(shirt,0,.197,0,.639,.632,.467,.263)
    .cylinder(cream,0,.39,0,.287,.306,.139,11)
    .round(cream,0,.057,0,.654,.101,.482,.176)
    .box(white,0,.209,.24,.032,.263,.021)
  suit.egg(f.shirt,0,.321,.245,.138,.09,.049)
  torso.add(suit.mesh(mat),head);group.add(torso)
  const legs=[],arms=[]
  for(const i of [-1,1]){
    const leg=new Clay().cylinder(0x33496e,0,-.139,0,.119,.119,.272)
      .round(0x4a3d42,0,-.306,.038,.246,.212,.361,.26)
      .round(white,0,-.387,.041,.258,.071,.37,.17).mesh(mat)
    const arm=new Clay().egg(shirt,0,-.155,0,.121,.246,.128)
      .cylinder(cream,0,-.293,0,.137,.127,.095,9)
      .egg(f.kind==='panda'?dark:f.fur,0,-.392,.026,.135,.149,.14).mesh(mat)
    arm.position.set(i*.334,.339,.014);leg.position.set(i*.157,.003,0)
    torso.add(arm,leg);legs.push(leg);arms.push(arm)
  }
  const base=1.12
  function pose(t,{sit=false,pace=0,gait=0,wave=false,look=0}={}){
    const bob=Math.sin(t*3.14+(f?.id||0))
    torso.position.y=(sit?.06:.437)+.018*bob+Math.abs(Math.sin(gait))*.085*pace
    torso.rotation.z=pace*.06*Math.sin(gait)
    torso.rotation.x=pace*.11
    head.rotation.set(bob*.041,look,Math.sin(t*1.8)*.046)
    for(let i=0;i<2;i++){
      const sign=i?1:-1
      const a=sign*Math.sin(gait)*pace
      arms[i].rotation.z=sign*(wave&&i===1?2.32+.29*Math.sin(t*9):.2)
      arms[i].rotation.x=sit?-.78:.65*a-.08
      legs[i].rotation.x=sit?-1.25:-.73*a
    }
    group.scale.setScalar(sit?.73:base)
  }
  pose(0)
  return {group,pose,head,f}
}
function passengerPod(mat){
  // A removable sidecar keeps every passenger visible on single-seat vehicles.
  const m=new Clay()
  m.round(0x173970,-.5,.328,0,1.51,.15,.22,.19)
    .round(0x147dc8,0,.465,0,.95,.52,1.53,.35)
    .round(gold,0,.644,.013,1,.18,1.54,.25)
    .round(navy,0,.669,0,.853,.19,1.4,.213)
    .round(0xfef2df,0,.674,-.562,.828,.892,.243,.17,.14)
    .egg(0xfc5138,0,.52,-.811,.139,.081,.044)
    .egg(white,0,.56,.78,.167,.134,.061)
  for(const z of [-.43,.43])m.cylinder(dark,.426,.292,z,.28,.28,.188,12,0,0,pi/2)
    .cylinder(gold,.532,.292,z,.178,.178,.074,12,0,0,pi/2)
  return m.mesh(mat)
}
function releaseTextures(group,shared){
  const resources=new Set()
  group.traverse(o=>{
    if(o.geometry)resources.add(o.geometry)
    if(!o.material||o.material===shared)return
    resources.add(o.material)
    for(const v of Object.values(o.material))if(v?.isTexture&&v!==T.shadowTexture())resources.add(v)
  })
  for(const item of resources){
    if(item.isTexture)item.image?.close?.()
    item.dispose()
  }
}
export function cast(scene,mat,j,assets){
  const hero=heroActor(assets.standing),people=[],driver=assets.driver,sidecar=passengerPod(mat)
  driver.traverse(o=>{if(o.isMesh)o.material.metalness=.06})
  const storage=new Map()
  function make(id,body){
    const ride=id==='red'?redKart(mat):importedCar(mat,id,body)
    storage.set(id,ride)
    return ride
  }
  let ride=make(j.s.vehicle,assets.body),disposed=false
  scene.add(hero.group,ride.car.group)
  ride.mount.add(driver,sidecar)
  ride.fit(j.s.build)
  async function select(id,isCurrent){
    if(disposed)return
    let next=storage.get(id)
    if(!next){
      const model=await modelAsset(id)
      if(disposed||!isCurrent())return false
      next=make(id,model)
    }
    if(!isCurrent())return false
    const parent=ride.car.group.parent
    ride.car.group.removeFromParent()
    ride=next
    storage.delete(id);storage.set(id,ride)
    ride.mount.add(driver,sidecar)
    parent.add(ride.car.group)
    // Only the active car and its two most recent neighbours stay decoded.
    if(storage.size>3){
      const [old,unused]=storage.entries().next().value
      releaseTextures(unused.car.group,mat)
      storage.delete(old)
    }
    return true
  }
  function clear(){
    disposed=true
    for(const o of storage.values())releaseTextures(o.car.group,mat)
    releaseTextures(hero.group,mat)
    storage.clear()
  }
  const shade=new T.MeshBasicMaterial({map:T.shadowTexture(),transparent:true,opacity:.65,depthWrite:false})
  const blobs=[hero,...friends].map(()=>{
    const mesh=new T.Mesh(new T.PlaneGeometry(2.14,1.77),shade)
    mesh.rotation.x=-pi/2
    scene.add(mesh)
    return mesh
  })

  function actor(p,pos,h,t,settings,visible=true){
    const b=blobs[p.f?p.f.id+1:0]
    const g=p.group
    if(g.parent!==scene)scene.add(g)
    b.visible=g.visible=visible
    if(!visible)return
    const y=floor(pos.x,pos.z)+(nearest(pos).dist<6.95?.169:.065)
    g.position.set(pos.x,y,pos.z)
    g.rotation.y=pi-h
    b.position.set(pos.x,y+.012,pos.z)
    p.pose(t,settings)
  }
  function seated(p,t,x,y,z){
    const g=p.group
    if(g.parent!==ride.mount)ride.mount.add(g)
    g.visible=true
    g.position.set(x,y,z)
    g.rotation.y=0
    blobs[p.f?p.f.id+1:0].visible=false
    p.pose(t,{sit:true,look:-j.turn*.42})
  }
  function move(t,shop,chat,low){
    const s=j.s
    ride.move(j,t,shop)
    const aboard=s.riding&&!shop
    driver.visible=aboard&&!!ride.seat
    const pod=aboard&&s.job&&s.vehicle!=='red'
    sidecar.visible=!!pod
    if(pod)sidecar.position.set(ride.span+.576,0,-.31)
    if(driver.visible){
      const [y,z,scale]=ride.seat
      driver.position.set(s.job&&!pod?-.217:0,y,z)
      driver.scale.setScalar(scale)
      driver.rotation.z=-j.turn*.074
    }
    if(shop||s.riding)hero.group.visible=blobs[0].visible=false
    else actor(hero,s.hero,s.hero.h,t,{pace:j.walking,gait:j.stride})
    for(const f of friends){
      const id=f.id,following=s.job?.who===id,pt=j.passenger(id),d=distance(pt,j.focus)
      if(shop||(!following&&d>(low?31:41))){
        if(people[id])people[id].group.visible=false
        blobs[id+1].visible=false
        continue
      }
      if(!people[id])people[id]=person(mat,f)
      const p=people[id]
      if(following&&s.riding){seated(p,t,pod?ride.span+.576:.43,pod?.584:.887,pod?-.31:-.553);continue}
      let h=following&&j.walking?j.follow.h:bearing(pt,j.focus)
      if(d>13&&!following)h=bearing(pt,nearest(pt))
      actor(p,pt,h,t,{wave:!following&&d<13||id===chat,pace:following?j.walking:0,gait:j.stride+.9})
    }
  }
  return {get car(){return ride.car},tail:null,fit(build){this.tail=build.tail;ride.fit(build)},select,clear,move,hero,people,driver}
}
