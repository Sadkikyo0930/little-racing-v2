import * as T from './three.js'
import { Kart, pilots, makeKart, quality } from './v2/engine.js'
import { loadHeroA, createHeroADriver } from './v2/heroA-DCvrBmCy.js'
import { Clay } from './modeling.js'

// All meshes, joints, seats, paint schemes, acceleration and handling are from V2.
// Do not include account-entitled birthday content or the shop in the playtest.
const regular=i=>({id:pilots[i].id,name:pilots[i].name,index:i,character:pilots[i]})
function special(id,name,body,accent){
  return {id,name,index:1,character:{...pilots[1],body,accent,name},special:true}
}
export const vehicles=[
  regular(1),
  special('turtle','海龟冲浪车',3590543,16765503),
  special('moto','闪电小摩托',2060256,16765503),
  special('tiger-kart','虎啸流星',16754468,2303273),
  special('monster-truck','雷霆巨兽',16762149,3258873),
  special('frag_common','雷霆破晓',8077268,16106818),
  special('frag_rare','秋名疾影',15921906,14826286),
  ...[2,0,3,4,5,6,7].map(regular)
]
export async function modelFor(choice){
  const {id,character}=choice
  if(id==='tiger-kart'||id==='monster-truck'){
    const rig=await import('./v2/rigged-karts.mjs')
    await rig.loadRiggedKart(id)
    return rig.createRiggedKart(id)
  }
  if(id==='moto'){
    const {loadMotoKart,createMotoModel}=await import('./v2/motoKart-DTnXWIau.js')
    if(!await loadMotoKart())throw new Error('Motorcycle unavailable')
    return createMotoModel()
  }
  if(!await loadHeroA())throw new Error('V2 driver unavailable')
  if(id==='turtle'){
    const mod=await import('./v2/turtleKart-BXwXfPDa.js')
    if(!await mod.loadTurtleKart())throw new Error('Turtle kart unavailable')
    return mod.createTurtleModel(createHeroADriver(mod.TURTLE_SEAT))
  }
  if(id==='frag_common'){
    const mod=await import('./v2/fragCarCommon-Bj8cS9q_.js')
    if(!await mod.loadFragCommon())throw new Error('Rocket kart unavailable')
    return mod.createFragCommonModel(createHeroADriver())
  }
  if(id==='frag_rare'){
    const mod=await import('./v2/fragCarRare-DrVln18k.js')
    if(!await mod.loadFragRare())throw new Error('Drift kart unavailable')
    return mod.createFragRareModel(createHeroADriver())
  }
  const model=makeKart(character,1,{driver:createHeroADriver()})
  racingNumber(model,choice.index+1)
  return model
}

// The original kart includes a blank white front number plate. A removable
// event decal labels that plate. No change to the rig, collision shape or GLBs.
function racingNumber(model,no){
  const board=model.body.children.find(part=>part.isMesh&&part.geometry.parameters?.width===.44&&part.geometry.parameters?.height===.3)
  if(!board)return
  const label=document.createElement('canvas')
  label.width=192;label.height=128
  const ctx=label.getContext('2d')
  ctx.fillStyle='#f6fcff';ctx.fillRect(0,0,192,128)
  ctx.fillStyle='#1a396c'
  ctx.fillRect(0,0,192,8);ctx.fillRect(0,120,192,8)
  ctx.fillStyle='#f6961a'
  ctx.fillRect(0,8,12,112);ctx.fillRect(180,8,12,112)
  ctx.textAlign='center';ctx.fillStyle='#101f43'
  ctx.font='italic 1000 128px Arial, sans-serif';ctx.fillText(String(no),92,109)
  const tex=new T.CanvasTexture(label)
  tex.colorSpace=T.SRGBColorSpace
  board.material.map=tex;board.material.needsUpdate=true
}

// Merge V2 opponent triangles by moving part. Wheel pivots, body roll and driver
// lean stay live, including the original steering and suspension transforms.
const fleetMat=new T.MeshStandardMaterial({vertexColors:true,roughness:.59,metalness:.16})
// Collapse local details smaller than a screen pixel. Keep separate colours
// and hard-edge normal groups so tyre sidewalls and number panels stay crisp.
// This only runs once per CPU model. No player geometry goes through this path.
function clustered(src,cell){
  const g=new Clay()
  const ids=new Map(),counts=[],p=src.points,n=src.normals,c=src.colors
  const map=new Uint32Array(p.length/3)
  const inv=1/cell
  for(let j=0,b=0;j<p.length;j+=3,b++){
    const x=Math.round(p[j]*inv)+512,y=Math.round(p[j+1]*inv)+512,z=Math.round(p[j+2]*inv)+512
    const a=Math.abs(n[j]),h=Math.abs(n[j+1]),v=Math.abs(n[j+2])
    const axis=a>h&&a>v?0:h>v?1:2
    const edge=axis*2+(n[j+axis]>0?1:0)
    const paint=Math.round(c[j]*31)*1024+Math.round(c[j+1]*31)*32+Math.round(c[j+2]*31)
    const key=(((x*1024+y)*1024+z)*8+edge)*32768+paint
    let i=ids.get(key)
    if(i===undefined){
      i=counts.length;ids.set(key,i);counts.push(1)
      g.points.push(p[j],p[j+1],p[j+2])
      g.normals.push(n[j],n[j+1],n[j+2])
      g.colors.push(c[j],c[j+1],c[j+2])
    }else{
      counts[i]++
      for(let l=0;l<3;l++){
        g.points[i*3+l]+=p[j+l]
        g.normals[i*3+l]+=n[j+l]
      }
    }
    map[b]=i
  }
  for(let i=0,j=0;i<counts.length;i++,j+=3){
    const len=Math.hypot(g.normals[j],g.normals[j+1],g.normals[j+2])||1
    for(let c=0;c<3;c++){g.points[j+c]/=counts[i];g.normals[j+c]/=len}
  }
  const triangles=src.indices
  for(let j=0;j<triangles.length;j+=3){
    const a=map[triangles[j]],b=map[triangles[j+1]],c=map[triangles[j+2]]
    if(a!==b&&b!==c&&c!==a)g.indices.push(a,b,c)
  }
  return g
}

function bake(node,keep){
  const g=new Clay()
  node.updateWorldMatrix(true,true)
  const inverse=node.matrixWorld.clone().invert()
  const parts=[]
  node.traverse(child=>{
    if(!child.isMesh||!child.visible||child.material.transparent||!child.geometry.attributes.normal)return
    if(keep.some(branch=>branch.getObjectById(child.id)))return
    const m=new T.Matrix4().multiplyMatrices(inverse,child.matrixWorld)
    g.add(child.geometry,m,child.material.color||0xffffff)
    parts.push(child)
  })
  if(!parts.length)return
  parts.forEach(item=>item.removeFromParent())
  const simple=quality.tier!=='high'&&g.indices.length>11000
  const obj=(simple?clustered(g,quality.tier==='low'?.057:.039):g).mesh(fleetMat)
  node.add(obj)
}
function simplify(model){
  const {body,steering,wheels,driver}=model
  bake(body,[driver,steering,...wheels.map(w=>w.pivot)].filter(Boolean))
  bake(driver,[])
  for(const w of wheels)bake(w.spin,[])
  if(steering)steering.visible=false
  for(const f of model.flames)f.visible=false
  model.group.updateWorldMatrix(true,true)
  const far=new Clay()
  body.traverseVisible(o=>{
    if(o.isMesh&&o.material===fleetMat)far.add(o.geometry,o.matrixWorld)
  })
  const distant=model.distant=clustered(far,.126).mesh(fleetMat)
  distant.visible=false;model.group.add(distant)
  model.group.traverse(o=>{o.castShadow=false})
  return model
}

export function driverField(scene,choice,model,mode,course,fleet){
  const all=[new Kart(scene,choice.character,{isPlayer:true,index:0,model,mode,course})]
  pilots.filter((_,i)=>i!==choice.index).forEach((c,i)=>{
    if(!fleet.has(c))fleet.set(c,simplify(makeKart(c,i+2)))
    const car=new Kart(scene,c,{index:i+1,model:fleet.get(c),mode,course})
    car.object.visible=true
    car.model.distant.visible=false;car.model.body.visible=true
    all.push(car)
  })
  return all
}

// Basis is always V2's per-vehicle chase rig. On inclined sections look up or
// down the tangent and keep a little space between the camera and the snow.
export function fitCamera(cam,vehicle,track,dt,back){
  const camera=cam.camera
  const forward=vehicle.forward
  const tangent=track.getTangent(vehicle.trackIndex)
  const direction=forward.dot(tangent)
  const pitch=tangent.y*direction*(back?-1:1)
  const ahead=track.sampleAt(vehicle.trackIndex+Math.round(17*direction/track.step))
  const drop=track.tan[ahead*3+1]*direction
  const crest=T.MathUtils.smoothstep(pitch-drop,.018,.132)
  const down=T.MathUtils.smoothstep(-drop,.046,.203)
  // Raise the viewpoint just before a crest. Keep a visible horizon so
  // children can see both the next bend and the change in elevation.
  const lift=vehicle.grounded?Math.max(.85*crest,1.22*down):0
  cam.hillView=T.MathUtils.damp(cam.hillView??lift,lift,4.9,dt)
  cam.pitchOffset=T.MathUtils.damp(cam.pitchOffset||0,pitch,6,dt)
  const slope=cam.pitchOffset
  const extra=vehicle.model.camShort&&innerHeight<481?vehicle.model.camShort:vehicle.model.cam
  if(!back){
    camera.position.y+=cam.hillView-slope*(extra?.dist??7)*.45
    const target=cam.look.clone()
    target.y+=slope*(extra?.lookAhead??6.5)*.36
    // Slightly higher follow angle keeps the reverse spoiler and the road readable.
    camera.position.y+=extra?.height?0:.42
    camera.lookAt(target);camera.rotateZ(cam._roll||0)
  }
  const local=track.locate(camera.position,vehicle.trackIndex)
  const maxX=track.width[local.index]+(local.kind===2?1.2:1.66)
  const spill=Math.abs(local.lat)-maxX
  if(spill>0){
    camera.position.addScaledVector(track.getRight(local.index),-Math.sign(local.lat)*spill)
    camera.lookAt(cam.look)
  }
}
export function releaseModel(model){
  if(!model)return
  model.group.removeFromParent()
  model.cFlame?.dispose?.()
  model.group.traverse(o=>{
    if(!o.isMesh||o.userData.sharedAsset)return
    o.geometry.dispose()
    if(o.material!==fleetMat)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{
      for(const k of ['map','normalMap','alphaMap'])if(m[k]&&m[k]!==T.shadowTexture())m[k].dispose()
      m.dispose()
    })
  })
}
