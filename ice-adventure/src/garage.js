import * as T from './three.js'
import { lightProbe } from './world.js'

// Photograph the playable V2 rig directly in front of the snow-village plate.
// Project actual vertices once per vehicle. A bike and a monster truck both fit
// the available gap between the title, the whale, and the name selector.
export class Garage {
  constructor(){
    const scene=this.scene=new T.Scene()
    this.camera=new T.PerspectiveCamera(33,1,.1,60)
    this.camera.position.set(0,.32,1).normalize()
    this.camera.lookAt(0,0,0)
    scene.environment=lightProbe()
    scene.environmentIntensity=.72
    scene.add(new T.HemisphereLight(0xfff5fa,0x9caecc,1.48))
    const lamp=(tint,level,x,y,z)=>{
      const sun=new T.DirectionalLight(tint,level)
      sun.position.set(x,y,z);scene.add(sun)
    }
    lamp(0xffebdc,2.22,-5,7,5)
    lamp(0xabd1ff,.82,5,2,3)
    lamp(0xfff7d3,2.55,6,6,-5)
    // Shadow receivers belong only to the preview scene, even on low tier.
    const shade=this.shade=new T.Group()
    const mesh=new T.PlaneGeometry(1,1)
    mesh.rotateX(-Math.PI/2)
    const tex=T.shadowTexture()
    const shadows=this.shadows=[]
    for(let n=0;n<6;n++){
      const mat=new T.MeshBasicMaterial({map:tex,color:0x0b2962,transparent:true,depthWrite:false,opacity:n===0?.76:1})
      const o=new T.Mesh(mesh,mat)
      o.renderOrder=-3
      shade.add(o);shadows.push(o)
    }
    scene.add(shade)
    this.yaw=-.52
    this.sway=matchMedia('(prefers-reduced-motion: reduce)').matches?0:.074
  }
  pose(model){
    this.model=model
    const {group,body,driver,steering,wheels,blob,flames}=model
    this.scene.add(group)
    group.visible=true;group.position.set(0,0,0)
    group.rotation.set(0,this.yaw,0)
    body.rotation.set(0,0,0)
    if(model.lean)body.position.y=0
    for(const w of wheels)if(w?.pivot){
      w.pivot.position.y=w.restY
      if(w.steer)w.pivot.rotation.y=0
      w.spin.rotation.x=0
    }
    driver.rotation.z=0;driver.rotation.x=0
    if(steering)steering.rotation.y=0
    blob.material.opacity=.85;blob.position.y=.03;blob.scale.setScalar(1)
    for(const f of flames)f.material.opacity=0
    model.cFlame?.setEnv(0);model.cFlame?.update(.04,0)
    const verts=this.verts=[]
    const p=new T.Vector3(),inverse=this.camera.quaternion.clone().invert()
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
    const halfWidth=Math.max(...points.map(v=>Math.abs(v.x)+v.y))
    const halfLength=Math.max(...points.map(v=>Math.abs(v.z)+v.y))
    this.shadows[0].scale.set(halfWidth*4.25,1,halfLength*3.62)
    this.shadows[0].position.set(.19,0,.01)
    this.shadows[1].scale.set(halfWidth*2.91,1,halfLength*2.9)
    this.shadows.slice(2).forEach((o,i)=>{
      const a=points[i]
      o.visible=!!a
      if(!a)return
      o.position.set(a.x,.017,a.z)
      o.scale.set(a.y*3.53,1,a.y*3.56)
    })
    group.traverseVisible(o=>{
      if(!o.isMesh||o===blob||flames.includes(o)||o.material?.isShaderMaterial||o.material?.opacity<.2)return
      const a=o.geometry.attributes.position
      if(!a)return
      for(let j=0;j<a.count;j+=Math.ceil(a.count/900)){
        p.fromBufferAttribute(a,j).applyMatrix4(o.matrixWorld).applyQuaternion(inverse)
        verts.push(p.x,p.y,p.z)
      }
    })
    this.resize()
  }
  resize(){
    if(!this.model)return
    const w=innerWidth,h=innerHeight,camera=this.camera,portrait=h>=w
    const cutoff=document.getElementById('switcher').getBoundingClientRect().top/h
    const logo=document.querySelector('h1').getBoundingClientRect().bottom/h
    const base=clampCutoff(cutoff-.026,portrait)
    const cw=portrait?.88:.414
    const ch=portrait?Math.min(.333,Math.max(.16,base-logo-.025)):.623
    const unit=Math.tan(camera.fov*Math.PI/360)
    const extents=(d)=>{
      let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity
      const v=this.verts
      for(let j=0;j<v.length;j+=3){
        const inv=1/(2*unit*(d-v[j+2]))
        const x=v[j]*inv*h/w,y=v[j+1]*inv
        left=Math.min(left,x);right=Math.max(right,x)
        bottom=Math.min(bottom,y);top=Math.max(top,y)
      }
      return {height:top-bottom,width:right-left,x:(left+right)*.5,y:(top+bottom)*.5}
    }
    let low=3,high=29
    for(let i=0;i<12;i++){
      const mid=(low+high)*.5,b=extents(mid)
      if(b.width>cw||b.height>ch)low=mid
      else high=mid
    }
    const box=extents(high)
    const cx=portrait?.5:.704
    const cy=portrait?base-box.height*.5-.025:base-box.height*.5
    camera.position.set(0,.32,1).normalize().multiplyScalar(high)
    camera.setViewOffset(w,h,(.5-cx+box.x)*w,(.5-cy-box.y)*h,w,h)
    camera.updateProjectionMatrix()
  }
  render(renderer,time){
    if(!this.model)return
    this.shade.rotation.y=this.model.group.rotation.y=this.yaw+this.sway*Math.sin(time*.78)
    renderer.render(this.scene,this.camera)
  }
}
function clampCutoff(c,portrait){
  return Math.min(portrait?.71:.848,c>0?c:.83)
}
