import * as T from './three.mjs'
import { quality } from './entry.mjs'
import { Clay } from './modeling.mjs'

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
export function simplify(model){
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

export function measureTires(model){
  const {group,wheels=[]}=model
  group.updateWorldMatrix(true,true)
    const points=wheels.map(w=>group.worldToLocal(w.pivot.getWorldPosition(new T.Vector3())))
    if(!points.length)for(const z of [.95,-.95])for(const x of [-.74,.74])points.push(new T.Vector3(x,.36,z))
    // Measure the rest pose in model space, before any race lean or suspension.
    // The motorcycle has one contact patch. Wide karts leave wider powder trails.
    const rear=points.filter(v=>v.z<-.02)
    const axle=rear.length?rear:points
    const span=Math.max(...axle.map(v=>Math.abs(v.x)))
    const behind=axle.reduce((a,v)=>a+v.z,0)/axle.length
    const half=Math.max(.075,Math.min(.165,axle[0].y*.285))
    model.snowTires={
      behind,
      offsets:span<.082?[-half,half,0,0]:[-span-half,-span+half,span-half,span+half],
      centers:span<.082?[0]:[-span,span],
    }
}
