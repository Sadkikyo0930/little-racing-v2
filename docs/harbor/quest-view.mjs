import * as T from '../ice/three.mjs'
import {Clay,starGeometry,transform} from '../ice/modeling.mjs'
import {floor,hill,wrap,clamp,bearing,distance,ahead,mix} from './island.mjs'
import {eggs,nest,rings,rescues,flags,tones,photoAnchor} from './adventure.mjs'
import {bubbleBath} from './bubble-bath.mjs'
import {hatchling} from './districts.mjs'
import {launch,biplane,propeller,seal,ring,flagGate,dinoEgg} from './toys.mjs'

const pi=Math.PI,colors=[0xff812b,0xdf5c94,0x2dd599]
const star=starGeometry()
function sparks(parent){
  const mat=new T.MeshBasicMaterial({vertexColors:true,fog:false})
  const geo=new Clay().rock(0xffffff,0,0,0,.52,1.08,.52).geometry()
  const particles=new T.InstancedMesh(geo,mat,840)
  particles.frustumCulled=false
  parent.add(particles)
  const obj=new T.Object3D(),palette=[0xff657e,0xffdf66,0x35fff1,0xbe8aff].map(c=>new T.Color(c))
  return (a)=>{
    let n=0
    const bursts=a.fireworks
    for(const {i,time}of bursts){
      const dt=a.q.elapsed-time
      if(dt>2.21)continue
      const dx=[-23,-9,8,21][i],height=[30,38,35,29][i]
      for(let k=0;k<78&&n<840;k++){
        const v=k/78*2-1,d=Math.sqrt(1-v*v),phi=k*2.4
        const r=11.5*(1-Math.exp(-2.64*Math.max(0,dt-.32)))
        const x=dx+r*d*Math.sin(phi),y=height*clamp(dt/.32,0,1)+r*v-3.78*dt*dt
        const z=r*d*Math.cos(phi)
        if(dt<.32&&k>4)continue
        obj.position.set(144+x*.677,4+y,-43-x*.75+z)
        obj.rotation.z=-phi
        obj.scale.setScalar((1-dt/2.22)*(.79+.33*Math.sin(k+dt*7.31)))
        obj.updateMatrix();particles.setMatrixAt(n,obj.matrix);particles.setColorAt(n++,palette[k%4?i:(i+1)%4])
      }
    }
    particles.count=n;particles.visible=!!n
    if(n){particles.instanceMatrix.needsUpdate=true;particles.instanceColor.needsUpdate=true}
  }
}
function seaWake(group,mat){
  const glimmer=new Clay()
  for(const k of [-1,1])for(let i=0;i<15;i++){
    glimmer.rock(i%2?0xffffff:0x9dfcff,k*(1.162+i*.216),0,-1.351-i*.731,.348,.143,.857,0,-.34*k)
  }
  const foam=glimmer.mesh(mat)
  group.add(foam)
  return (v,t)=>{
    foam.visible=v>.4
    foam.position.y=.195+Math.sin(t*11)*.051
    foam.scale.z=clamp(v*.056,.32,1)
  }
}
function ray(group,mat){
  const beacon=new Clay().ring(0xffb128,0,.164,0,4.92,.164,pi/2,0,0,32)
    .ring(0xfffca3,0,.147,0,4.57,.082,pi/2,0,0,32)
    .cylinder(0xffbc16,0,3.386,0,.542,.004,.831,5)
  beacon.add(star,transform(0,4.617,0,0,1.069))
  const o=beacon.mesh(mat)
  group.add(o)
  return o
}
export class QuestView{
  constructor(scene,mat,cast,adv){
    this.a=adv;this.mat=mat;this.cast=cast;this.root=new T.Group()
    scene.add(this.root);this.groups=new Map()
    this.marker=ray(this.root,mat)
    this.last='';this.yaw=0;this.snap=true
    this.followers=[];this.time=0
  }
  make(kind){
    const g=new T.Group(),m=this.mat,hero=this.cast.driver
    const put=(clay,p,y=0,material=m)=>{
      const o=clay.mesh(material)
      if(p)o.position.set(p.x,y,p.z)
      g.add(o)
      return o
    }
    this.root.add(g);this.groups.set(kind,g)
    if(kind==='wash')this.bath=bubbleBath(g,m,this.cast.car)
    if(kind==='rally'){
      const gate=put(flagGate())
      this.gates=[gate,gate.clone(),gate.clone()]
      g.add(this.gates[1],this.gates[2])
      this.signs=this.gates.map(()=>put(new Clay().add(star,transform(0,0,0,0,1.51))))
    }
    if(kind==='nest'){
      this.eggMeshes=eggs.map((p,i)=>put(dinoEgg(colors[i]),p,floor(p.x,p.z)+.229))
    }
    if(kind==='rescue'){
      this.ship=put(launch())
      const rider=hero.clone(true)
      rider.visible=true
      rider.position.set(0,1.156,.174);rider.scale.setScalar(1.43)
      this.ship.add(rider)
      this.wake=new T.Group();g.add(this.wake)
      this.foam=seaWake(this.wake,m)
      this.seals=[0xfdf5e3,0xbbeaff,0xffd7cf].map(c=>put(seal(c)))
      const bu=new Clay().cylinder(0x155aba,0,.49,0,.601,.827,1.63,10)
        .cylinder(0xffffff,0,1.41,0,.471,.58,.461,10)
        .cylinder(0x178dec,0,1.924,0,.338,.48,.72,10)
        .egg(0xffcf19,0,2.48,0,.348,.376,.342)
      for(const k of [-1,1])put(bu,{x:rescues[3].x+k*6.5,z:rescues[3].z})
      for(let i=0;i<25;i++){
        const v=i<13
        const p=v?{x:-162+27*i,z:332}:{x:i%2?172:-172,z:173+Math.floor((i-13)/2)*28}
        put(bu,p,-.45).scale.setScalar(.76)
      }
    }
    if(kind==='flight'){
      this.plane=put(biplane())
      const rider=hero.clone(true)
      rider.visible=true
      rider.position.set(0,.659,-.247);rider.scale.setScalar(1.18)
      this.prop=propeller().mesh(m);this.prop.position.set(0,.117,2.582)
      this.plane.add(rider,this.prop)
      const gate=put(ring())
      this.rings=rings.map((r,i)=>{
        const o=i?gate.clone():gate
        if(i)g.add(o)
        o.position.set(r.x,r.y,r.z);return o
      })
    }
    if(kind==='chime'){
      this.crystals=tones.map((c,i)=>{
        const stone=new Clay().cylinder(c,0,2.092,0,1.628,1.697,4.241,6,0,0,0,.23,true)
          .cylinder(c,0,4.97,0,.019,1.628,1.55,6,0,0,0,.16,true)
          .cylinder(0xf6ffff,0,.341,0,1.747,1.81,.481,6)
        starBadge(stone,2.298,.845)
        const shape=put(stone)
        shape.position.set(-3+(i-1.5)*4.14,hill(-3,-262),-262)
        return shape
      })
    }
    if(kind==='lights'){
      this.bursts=sparks(g)
      const glow=new T.MeshBasicMaterial({vertexColors:true,fog:false})
      const garland=new Clay()
      for(let k=1;k<66;k++){
        const a=k*.486
        garland.egg(k%3===0?0xffecd2:0xffb918,144+3.8*Math.cos(a),hill(144,-43)+k*.347,-43+3.8*Math.sin(a),.214,.227,.232,0,0,0,6)
      }
      for(let k=0;k<230;k++){
        const a=k*1.721,r=74+Math.sin(k)*20
        garland.rock(k%2?0xffde7b:0xccffff,148+Math.sin(a)*r,24+Math.sin(k*3.456)*49,-43+Math.cos(a)*r,.104,.146,.104)
      }
      put(garland,null,0,glow)
    }
  }
  buddies(active,t,j,dt){
    const nestRun=active==='nest'
    const enabled=nestRun||(!active&&j.s.buddy&&!j.s.riding)
    for(let i=0;i<3;i++){
      const visible=enabled&&(nestRun?this.a.q.taken&(1<<i):i===2)
      let f=this.followers[i]
      if(!visible){if(f)f.visible=false;continue}
      if(!f){
        f=this.followers[i]=hatchling(colors[i]).mesh(this.mat)
        f.scale.setScalar(.76);f.visible=false;this.root.add(f)
      }
      const hero=j.s.hero,k=nestRun?i-1:1,goal=ahead(hero,hero.h+pi+k*.873,1.67+.41*(i%2))
      if(!f.visible||distance(f.position,goal)>7.4)f.position.set(goal.x,0,goal.z)
      f.visible=true
      const rate=1-Math.exp(-dt*6.8)
      f.position.x=mix(f.position.x,goal.x,rate);f.position.z=mix(f.position.z,goal.z,rate)
      f.position.y=Math.max(floor(f.position.x,f.position.z),floor(hero.x,hero.z)-.35)+.192+Math.abs(Math.sin(t*7+i))*.153
      f.rotation.set(0,pi-bearing(f.position,hero),Math.sin(t*8+i)*.148)
    }
  }
  update(view,t,dt,mode){
    const {a,cast}=this,{j,camera:cam}=view,{kind:k,stage:i,actor:p}=a
    const narrow=cam.aspect<1
    if(k!==this.last){
      if(this.last==='sundae'||k==='sundae')cast.fit(k==='sundae'?{...j.s.build,tail:'cone'}:j.s.build)
      if(k&&k!=='sundae'&&!this.groups.has(k))this.make(k)
      for(const [key,o]of this.groups)o.visible=key===k
      if(this.last||k){
        view.pan=view.pitch=0;view.yaw=j.focus.h;view.snap=true
        this.yaw=p?.h||0
      }
      this.last=k
    }
    this.buddies(k,t,j,dt)
    this.marker.visible=false
    this.trail(t,j,k)
    if(!k||k==='sundae')return false
    if(k==='wash'){
      if(a.washing)return this.bath(view,t,a)
      this.marker.visible=true
      this.marker.position.set(a.point.x,floor(a.point.x,a.point.z),a.point.z)
      this.marker.rotation.y=t*1.74
      return this.bath(view,t,a)
    }
    if(k==='nest'){
      this.eggMeshes.forEach((o,id)=>{
        o.visible=!(a.q.taken&(1<<id));o.rotation.y=t*1.336
        o.rotation.z=Math.sin(t*4.256+id)*.086
      })
      if(i===3){
        this.marker.visible=true
        this.marker.position.set(nest.x,floor(nest.x,nest.z),nest.z)
        this.marker.rotation.y=t*1.72
      }
      return false
    }
    if(k==='rally'){
      this.gates.forEach((o,k)=>{
        const p=flags[i+k],s=this.signs[k]
        o.visible=!!p;s.visible=!k
        if(!p)return
        o.position.set(p.x,hill(p.x,p.z),p.z)
        const l=ahead(p,p.h-pi/2,5),r=ahead(p,p.h+pi/2,5)
        o.rotation.set(0,-p.h,Math.atan2(hill(r.x,r.z)-hill(l.x,l.z),10),'YXZ')
        s.position.set(p.x,o.position.y+4.828+.268*Math.cos(t*3),p.z)
        s.rotation.y=t*1.556
      })
      return false
    }
    cast.hero.group.visible=cast.car.group.visible=false
    if(k==='rescue'){
      const o=this.ship
      o.position.set(p.x,.236+.106*Math.sin(t*3.86),p.z)
      o.rotation.set(-.064+Math.sin(t*3.45)*.045,pi-p.h,-a.roll*.181,'YXZ')
      this.wake.position.set(p.x,0,p.z);this.wake.rotation.y=pi-p.h
      this.foam(a.velocity,t)
      this.seals.forEach((f,n)=>{
        const seated=i>n
        f.visible=!a.q.free
        const parent=seated?o:this.groups.get(k)
        if(f.parent!==parent)parent.add(f)
        if(seated){
          f.position.set((n-1)*.836,1.383+.039*Math.sin(t*3.86+n),-1.54+n%2*.378)
          f.rotation.y=pi;f.scale.setScalar(.569)
        }else{
          const b=rescues[n]
          f.position.set(b.x,.868+.247*Math.sin(4*t+n),b.z)
          f.rotation.y=pi-bearing(b,p);f.scale.setScalar(1.69)
        }
      })
      if(!a.q.free){
        this.marker.visible=true
        this.marker.position.set(a.point.x,.061,a.point.z)
        this.marker.rotation.y=t*1.52
      }
      this.yaw=wrap(this.yaw+wrap(p.h-this.yaw)*(1-Math.exp(-dt*7)))
      const eye=ahead(p,this.yaw,narrow?-11.3:-9.68),look=ahead(p,this.yaw,6.523)
      cam.position.set(eye.x,narrow?6.43:5.069,eye.z)
      cam.lookAt(look.x,.714,look.z);cam.fov=narrow?71:59
    }else if(k==='flight'){
      const free=a.q.free,o=this.plane
      o.position.set(p.x,p.y+.08*Math.cos(t*3.86),p.z)
      o.rotation.set(-a.lift*.164,pi-p.h,-a.roll*.426,'YXZ')
      this.prop.rotation.z=t*29.44
      for(let n=0;n<this.rings.length;n++)this.rings[n].visible=!free&&n>=i&&n<=i+2
      const behind=narrow?14.28:10.7
      const eye=ahead(p,p.h,free?-18:-behind),look=ahead(p,p.h,free?32:14)
      const onStrip=!i&&!free&&p.z<-24,up=onStrip?3.42:free?14.91:3.64
      const target=a.point
      cam.position.set(eye.x,p.y+up,eye.z)
      cam.lookAt(look.x*.97+.03*(target?.x??p.x),p.y+(onStrip?4.88:free?-20.9:1.77),look.z)
      cam.fov=narrow?79:61
    }else if(k==='chime'){
      this.crystals.forEach((o,n)=>{
        const lit=a.highlight===n&&a.flash>0
        o.scale.set(1,lit?1.455:1,1)
        o.rotation.y=lit?Math.sin(a.flash*10)*.218:0
      })
      const y=hill(-3,-262)
      cam.position.set(-3,y+6.21,narrow?-237:-247)
      cam.lookAt(-3,y+(narrow?2.62:2.482),-263);cam.fov=narrow?69:49
    }else if(k==='photo'){
      const q=photoAnchor(i),h=q.yaw+a.pan
      cam.position.set(q.x,q.y,q.z)
      cam.lookAt(q.x+Math.sin(h),q.y+Math.tan(q.tilt+a.pitch),q.z-Math.cos(h))
      cam.fov=narrow?65:48
    }else if(k==='lights'){
      const x=144,z=-43,h=-2.271+.111*Math.sin(t*.153)
      cam.position.set(x+Math.sin(h)*(narrow?77:54),20,z+Math.cos(h)*(narrow?77:54))
      cam.lookAt(x,27,z);cam.fov=narrow?66:56
      this.bursts(a)
    }
    return true
  }
  trail(t,j,k){
    const visible=j.s.riding&&j.s.glow&&(!k||k==='rally')&&Math.abs(j.speed)>1
    if(!visible){
      if(this.trails)this.trails.visible=false
      return
    }
    if(!this.trails){
      const geo=starGeometry().clone()
      geo.deleteAttribute('color')
      this.trails=new T.InstancedMesh(geo,new T.MeshBasicMaterial({side:2}),28)
      this.trails.frustumCulled=false
      this.tmp=new T.Object3D();this.rgb=new T.Color();this.root.add(this.trails)
    }
    const o=this.trails
    o.visible=true
    for(let i=0;i<28;i++){
      const phase=(t*1.642+i/28)%1
      const v=ahead(j.s.car,j.s.car.h+pi,1.526+phase*5.079)
      const p=ahead(v,j.s.car.h+pi/2,(i%2?1:-1)*(.89+phase*.446))
      this.tmp.position.set(p.x,floor(p.x,p.z)+.615+Math.sin(t*14.3+i)*.187+phase*.653,p.z)
      this.tmp.scale.setScalar(.199*(1-phase))
      this.tmp.rotation.set(0,-j.s.car.h,t*2.61+phase*5)
      this.tmp.updateMatrix()
      o.setMatrixAt(i,this.tmp.matrix);o.setColorAt(i,this.rgb.setHSL(phase,.97,.556))
    }
    o.instanceMatrix.needsUpdate=true;o.instanceColor.needsUpdate=true
  }
}
function starBadge(m,y,r){
  m.add(star,transform(0,y,1.654,0,r))
}
