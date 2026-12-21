import * as T from '../ice/three.mjs'
import {Clay,starGeometry,transform} from '../ice/modeling.mjs'
import {places,wheel,gondola,rideLength,clamp,wrap,distance,bearing,ahead,onPath,hill,floor,tunnel,mix} from './island.mjs'
import {blocked} from './layout.mjs'
import {daylight,land} from './land.mjs'
import {village} from './village.mjs'
import {QuestView} from './quest-view.mjs'
import {cast} from './cast.mjs'
const pi=Math.PI
function prizes(scene,mat){
  const token=new Clay()
  for(let i=-3;i<=3;i++){
    const a=i*.313
    token.egg(i%2===0?0xffd932:0xffac20,.353*Math.sin(a),.351*Math.cos(a)-.217,0,.163,.505,.174,0,0,-a)
  }
  token.round(0xffae1c,0,-.306,0,.749,.188,.276,.21)
    .add(starGeometry(),transform(0,-.081,.222,0,.186))
  const geo=token.geometry()
  const coins=new T.InstancedMesh(geo,mat,places.length)
  coins.frustumCulled=false
  scene.add(coins)
  const shimmer=new Clay()
  shimmer.rock(0xfff5b2,0,.93,0,.076,.193,.074)
    .rock(0xfffcde,.677,.291,0,.086,.156,.066)
    .rock(0xffee85,-.74,.485,0,.115,.214,.086)
  const sparks=new T.InstancedMesh(shimmer.geometry(),mat,places.length)
  sparks.frustumCulled=false;scene.add(sparks)
  const marker=new Clay()
  for(const a of [-1,1])marker.box(0xffb400,.475*a,.026,0,1.265,.109,.396,0,a*.588)
    .box(0xffef8d,.473*a,.096,.061,1.272,.044,.326,0,a*.588)
  const arrows=new T.InstancedMesh(marker.geometry(),mat,17)
  arrows.frustumCulled=false;scene.add(arrows)
  const halo=new Clay().ring(0xffbb13,0,0,0,5.243,.127,pi/2,0,0,38)
    .ring(0xfff7a1,0,.02,0,4.973,.066,pi/2,0,0,38).mesh(mat)
  const beacon=new Clay()
  beacon.add(starGeometry(),transform(0,0,0,0,.977))
    .cylinder(0xffb51f,0,-1.29,0,.503,.046,.698,5)
  const star=beacon.mesh(mat)
  scene.add(star,halo)
  const temp=new T.Object3D()
  function update(j,t){
    let i=0
    for(const p of places){
      const {x,z}=p.shell
      if(j.s.shells.includes(p.id)||distance(p.shell,j.focus)>67)continue
      const y=floor(x,z)+1.234+.169*Math.sin(t*2+p.id)
      temp.position.set(x,y,z);temp.rotation.set(0,t*1.87+p.id,0);temp.updateMatrix()
      coins.setMatrixAt(i,temp.matrix)
      temp.rotation.y=-t*2.49
      temp.updateMatrix();sparks.setMatrixAt(i++,temp.matrix)
    }
    for(const item of [coins,sparks]){
      item.count=i;item.visible=!!i
      if(i)item.instanceMatrix.needsUpdate=true
    }
    const p=j.goal
    star.visible=halo.visible=!!p
    if(p){
      halo.position.set(p.x,hill(p.x,p.z)+.246,p.z)
      halo.rotation.x=Math.atan((hill(p.x,p.z-4)-hill(p.x,p.z+4))/8)
      halo.rotation.z=Math.atan((hill(p.x+4,p.z)-hill(p.x-4,p.z))/8)
      star.position.set(p.x,halo.position.y+4.216+.241*Math.sin(t*2),p.z)
      star.rotation.y=t*1.716
    }
    let count=0
    if(j.route&&j.s.riding&&!j.atGoal){
      const end=Math.min(65,j.route.total-2.35)
      for(let s=3.6+(t*2.442)%3.65;s<end&&count<17;s+=3.65){
        const pos=onPath(j.route,s)
        if(distance(j.focus,pos)<2.4)continue
        const a=ahead(pos,pos.h,1),b=ahead(pos,pos.h,-1)
        const slope=Math.atan((floor(b.x,b.z)-floor(a.x,a.z))*.5)
        temp.position.set(pos.x,floor(pos.x,pos.z)+.263,pos.z)
        temp.rotation.set(slope,pi-pos.h,0,'YXZ')
        temp.updateMatrix();arrows.setMatrixAt(count++,temp.matrix)
      }
    }
    arrows.count=count;arrows.visible=count>0
    if(count)arrows.instanceMatrix.needsUpdate=true
  }
  return update
}
// A satin turntable in a curved studio. One draw, no cubemap, mirror pass
// or extra lights. All highlights are fixed to the room while orbiting.
function showroom(scene){
  const surface=new T.ShaderMaterial({
    side:T.DoubleSide,
    vertexShader:`
      varying vec3 room;
      void main(){
        room=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(room,1.);
      }`,
    fragmentShader:`
      varying vec3 room;
      const vec3 ice=vec3(.32,.89,.99);
      float edge(float x,float w){
        float a=max(.002,fwidth(x)*.65);
        return 1.-smoothstep(w-a,w+a,abs(x));
      }
      void main(){
        vec2 p=room.xz;
        float r=length(p),h=room.y;
        float a=atan(p.x,p.y);
        float lamps=pow(max(0.,cos(a*9.)),6.);
        vec3 c;
        if(h>.02){
          c=mix(vec3(.073,.23,.399),vec3(.013,.038,.117),smoothstep(0.,5.1,h));
          c+=vec3(.085,.18,.26)*lamps;
          c+=ice*(.59*edge(h-.71,.054)+.24*edge(h-.91,.013));
          c+=ice*edge(cos(a*9.),.044)*smoothstep(.95,1.52,h)*.46;
        }else{
          c=vec3(.10,.249,.43)+lamps*vec3(.05,.133,.21);
          c+=ice*(.5*edge(r-4.36,.022)+.24*edge(r-5.82,.034));
          c*=.51+.49*smoothstep(3.16,4.24,r);
          c=mix(c,vec3(.025,.086,.166),1.-smoothstep(3.31,3.335,r));
          vec3 floorColor=mix(vec3(.753,.884,.976),vec3(.334,.557,.763),smoothstep(1.53,3.27,r));
          floorColor*=.71+.29*smoothstep(.11,1.47,length(p*vec2(1.12,.84)));
          floorColor+=vec3(.25)*edge(r-3.,.008);
          floorColor-=vec3(.115)*edge(r-2.74,.015);
          c=mix(c,floorColor,1.-smoothstep(3.08,3.125,r));
          c+=ice*edge(r-3.25,.038);
          c+=vec3(.71,.407,.108)*edge(r-3.16,.022)*smoothstep(.11,.25,cos(a*6.));
        }
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`
  })
  const stage=new T.Mesh(new T.CylinderGeometry(9,9,14,56),surface)
  stage.position.y=7
  scene.add(stage)
  return stage
}
export class View {
  constructor(j,renderer,assets,adv){
    this.j=j;this.r=renderer
    this.camera=new T.PerspectiveCamera(59,1,.09,345)
    const scene=this.scene=new T.Scene(),world=this.world=new T.Group()
    const sun=new T.DirectionalLight(0xffefce,2.42)
    sun.position.set(-12,21,16)
    scene.add(new T.HemisphereLight(0xfffefb,0xd5e5ff,2.15),sun,world)
    scene.fog=new T.Fog(0xd3f0ff,21,148)
    scene.background=new T.Color(0x9bdeff)
    this.mat=daylight()
    this.sea=land(world,this.mat)
    this.town=village(world,this.mat)
    this.items=prizes(world,this.mat)
    this.actors=cast(world,this.mat,j,assets)
    this.adv=adv;this.tasks=new QuestView(world,this.mat,this.actors,adv)
    this.studio=showroom(scene)
    this.time=0;this.pan=0;this.pitch=0;this.yaw=j.s.riding?j.s.car.h:-.139
    this.remaining=0;this.orbit=.789;this.pivot=new T.Vector3()
    this.last='';this.back=0;this.snap=true
    this.low=renderer.getPixelRatio()<.96;this.rideTime=0;this.rideYaw=0
  }
  resize(width,height){
    if(!this.width&&!this.j.s.riding&&width<height)this.yaw=.31
    this.width=width;this.height=height
    this.camera.aspect=width/height;this.camera.updateProjectionMatrix()
  }
  hang(dx,dy,shop){
    if(this.adv.kind==='photo'){this.adv.aim(-dx*.004,dy*.004);return}
    if(this.adv.active&&!['rally','nest','sundae','wash'].includes(this.adv.kind))return
    if(this.last==='ride'){
      this.rideYaw=clamp(this.rideYaw+dx*.003,-.637,.637)
      return
    }
    if(shop){this.previewAngle=null;this.orbit+=dx*.012;this.remaining=3;return}
    this.pitch=clamp(this.pitch+dy*.005,-.19,.54)
    if(this.j.s.riding){
      this.pan=wrap(this.pan-dx*.007)
      this.remaining=1.51
    }else{this.yaw=wrap(this.yaw-dx*.007);this.remaining=.35}
  }
  previewPart(slot){
    this.previewAngle=({paint:.885,wheel:1.288,tail:2.346,kit:2.701})[slot]
    this.remaining=3.1
  }
  center(){
    this.pan=0;this.pitch=0
    this.yaw=this.j.focus.h
    this.snap=true
  }
  project(p,height){
    const v=this.pivot.set(p.x,floor(p.x,p.z)+height,p.z)
    v.project(this.camera)
    const x=(.5+.5*v.x)*this.width,y=(.5-.5*v.y)*this.height
    return {x,y,visible:v.z>-1&&v.z<1&&x>13&&x<this.width-13&&y>15&&y<this.height-17}
  }
  frame(dt,mode='',who=null){
    this.time+=dt;this.remaining-=dt
    const {camera:cam,actors,world,studio,j,time:t}=this
    const atShop=mode==='shop'||mode==='fleet',talk=mode==='talk'||mode==='stall',riding=mode==='ride'
    let ride
    const narrow=this.width<this.height
    const focus=j.focus,drive=j.s.riding,car=actors.car.group
    const speed=Math.abs(j.speed)
    if(mode!==this.last){
      if(this.last==='shop'||this.last==='fleet'||this.last==='talk'||this.last==='stall')cam.clearViewOffset()
      this.snap=true
      if(atShop){this.orbit=.836;this.remaining=2.35}
      if(riding){this.rideTime=0;this.rideYaw=0}
      this.last=mode
    }
    studio.visible=atShop
    world.visible=!atShop
    if(car.parent!==(atShop?this.scene:world))(atShop?this.scene:world).add(car)
    const fixed=this.adv.active&&!['nest','rally','sundae','wash'].includes(this.adv.kind)
    actors.move(t,atShop||fixed,talk?who:null,this.low||riding)
    if(talk){
      actors.hero.group.visible=false
      car.visible=mode!=='stall'&&distance(j.passenger(who),j.s.car)>7
    }else car.visible=true
    if(this.tasks.update(this,t,dt,mode)){
      // Mission cameras own their view until arrival, completion or pause.
    }else if(atShop){
      car.position.set(0,.033,0)
      car.rotation.set(0,0,0)
      if(this.previewAngle!=null){
        const delta=wrap(this.previewAngle-this.orbit)
        this.orbit+=delta*(1-Math.exp(-9*dt))
        if(Math.abs(delta)<.008)this.previewAngle=null
      }else if(this.remaining<0)this.orbit+=dt*.163
      const panel=narrow?0:clamp(this.width*.42,284,438)
      const width=narrow?this.width:this.width-panel
      const depth=narrow?this.height*.48:this.height
      const size=(j.s.vehicle==='moto'?.65:j.s.vehicle==='monster-truck'?1.079:j.s.vehicle==='bubble-rescue'?1.036:j.s.vehicle==='birthday-star-6'?1.054:.966)*(j.s.build.tail==='cone'||this.actors.tail==='cone'?1.085:1)
      const span=Math.max(4.23,4.679*this.height/width,3.44*this.height/depth)*size
      const r=Math.min(8.08,span/ .709)
      const baseHeight=j.s.vehicle==='moto'?.61:1.02
      cam.position.set(Math.sin(this.orbit)*r,baseHeight+r*.32,Math.cos(this.orbit)*r)
      cam.lookAt(0,(j.s.vehicle==='monster-truck'||j.s.vehicle==='bubble-rescue'?1.07:.77)*size,0);cam.fov=360/pi*Math.atan(span/(2.124*r))
      cam.setViewOffset(this.width,this.height,panel*.5,narrow?this.height*.225:0,this.width,this.height)
    }else if(riding){
      this.rideTime=Math.min(rideLength,this.rideTime+dt)
      ride=gondola(this.rideTime)
      actors.hero.group.visible=false
      const angle=wheel.yaw+this.rideYaw
      const pitch=.083+.241*(1+Math.sin(ride.angle))*.5
      cam.position.set(ride.x,ride.y,ride.z)
      cam.lookAt(ride.x+Math.sin(angle),ride.y-pitch,ride.z+Math.cos(angle))
      cam.fov=narrow?61:55
    }else if(talk){
      const p=j.passenger(who),h=bearing(p,focus)
      const r=narrow?6.35:4.42
      const eye=ahead(p,h,r)
      const y=floor(p.x,p.z)
      cam.position.set(eye.x,y+2.105,eye.z)
      cam.fov=narrow?47:42
      cam.lookAt(p.x,y+(narrow?.715:1.018),p.z)
      cam.setViewOffset(this.width,this.height,narrow?0:this.width*.218,narrow?this.height*.123:0,this.width,this.height)
    }else{
      if(drive){
        if(this.remaining<0){
          this.pan*=Math.exp(-dt*3.83)
          this.pitch*=Math.exp(-dt*3.83)
        }
        this.yaw=wrap(this.yaw+wrap(focus.h-this.yaw)*(1-Math.exp(-dt*8.75)))
      }else if(j.foot){
        this.yaw=wrap(this.yaw+wrap(focus.h-this.yaw)*(1-Math.exp(-dt*3.24)))
      }
      const h=wrap(this.yaw+(drive?this.pan:0))
      let back=drive?7.58+.051*speed:7.84
      if(narrow)back*=drive?1.12:1.271+clamp((.565-cam.aspect)*1.22,0,.246)
      const rescue=drive&&j.s.vehicle==='bubble-rescue'
      if(rescue)back+=.83
      let lift=(drive?(rescue?4.53:3.377):narrow?5.61:3.06)+back*this.pitch
      const y=floor(focus.x,focus.z)
      let eye=ahead(focus,h,-back)
      for(let d=1.02;d<=back;d+=.41){
        const p=ahead(focus,h,-d)
        const block=blocked(p,1.02,true)
        if(block){
          back=Math.max(1.378,d-.52)
          eye=ahead(focus,h,-back)
          lift=Math.max(3.218,lift)
          break
        }
      }
      if(!this.snap&&back>this.back){
        back=mix(this.back,back,1-Math.exp(-dt*6.3))
        eye=ahead(focus,h,-back)
      }
      this.back=back;this.snap=false
      const wall=tunnel(eye.x,eye.z)||tunnel(focus.x,focus.z)
      let camY=Math.max(y+lift,floor(eye.x,eye.z)+2.45)
      if(wall)camY=Math.min(camY,hill(eye.x,eye.z)+4.54)
      const look=ahead(focus,h,drive?3.32:1.46)
      cam.position.set(eye.x,camY,eye.z)
      if(narrow&&!drive){
        const v=clamp((5.62-distance(j.s.car,focus))*.3,0,.654)
        look.x+=(j.s.car.x-focus.x)*v
        look.z+=(j.s.car.z-focus.z)*v
      }
      const front=floor(look.x,look.z)
      cam.lookAt(look.x,mix(y,Math.max(front,y-1),.67)+(drive?(rescue?1.96:1.766):1.666),look.z)
      cam.fov=narrow?67:drive?61+.128*speed:59
    }
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
    if(!atShop){
      const fly=this.adv.kind==='flight'
      this.sea(t,cam,this.low,riding||fly,this.adv.kind==='lights')
      this.town(t,cam,this.low,ride?.angle??(fly?0:undefined));this.items(j,t)
    }
    this.r.render(this.scene,cam)
  }
  snapshot(){
    // Read a single rendered frame only on a successful shutter press. The
    // browser camera is never opened. The thumbnail stays on this device.
    const c=document.createElement('canvas'),src=this.r.domElement
    c.width=480;c.height=300
    const d=Math.min(src.width/c.width,src.height/c.height)
    const w=c.width*d,h=c.height*d
    // Render an independent postcard crop. Portrait captures must not clip
    // the head of a tall animal when shown later in the landscape album.
    const r=this.r,cam=this.camera,viewport=r.getViewport(new T.Vector4()),ratio=r.getPixelRatio()
    const {aspect,fov}=cam
    try{
      r.setViewport((src.width-w)/ratio/2,(src.height-h)/ratio/2,w/ratio,h/ratio)
      cam.aspect=c.width/c.height;cam.fov=51
      cam.updateProjectionMatrix()
      r.render(this.scene,cam)
      c.getContext('2d').drawImage(src,(src.width-w)/2,(src.height-h)/2,w,h,0,0,c.width,c.height)
    }finally{
      r.setViewport(viewport)
      cam.aspect=aspect;cam.fov=fov;cam.updateProjectionMatrix()
      r.render(this.scene,cam)
    }
    return c.toDataURL('image/jpeg',.78)
  }
  dispose(){
    this.actors.clear()
    const resources=new Set()
    this.scene.traverse(o=>{
      if(o.geometry)resources.add(o.geometry)
      if(o.isInstancedMesh)resources.add(o)
      if(o.material){
        for(const u of Object.values(o.material.uniforms||{}))if(u.value?.isTexture)resources.add(u.value)
        resources.add(o.material)
      }
    })
    for(const r of resources)r.dispose()
    this.scene.clear()
  }
}
