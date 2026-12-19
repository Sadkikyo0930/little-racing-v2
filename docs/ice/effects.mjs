import * as T from './three.mjs'
import { Festival } from './festival.mjs'
import { clamp, wrap, randomSource, smooth, crown, ICE } from './course.mjs'

const vertex=`
  attribute float aLife;
  attribute float aScale;
  attribute vec3 tint;
  uniform float pixels;
  varying vec4 col;
  void main(){
    vec4 v=modelViewMatrix*vec4(position,1.);
    gl_Position=projectionMatrix*v;
    gl_PointSize=clamp(pixels*aScale*(1.1-aLife*.35)/(-v.z),.1,45.);
    col=vec4(tint,aLife);
  }`
const fragment=`
  varying vec4 col;
  void main(){
    vec2 d=abs(gl_PointCoord-.5);
    float a=1.-smoothstep(.13,.48,length(d));
    float b=1.-smoothstep(.02,.052,d.x*d.y*4.);
    gl_FragColor=vec4(col.rgb,col.a*max(a,.69*b));
  }`
class Powder {
  constructor(group,limit){
    this.limit=limit
    this.next=0
    this.motion=new Float32Array(limit*4)
    this.timeLeft=new Float32Array(limit)
    const geo=new T.BufferGeometry()
    for(const [key,stride] of [['position',3],['tint',3],['aScale',1],['aLife',1]]){
      const attr=new T.BufferAttribute(new Float32Array(limit*stride),stride)
      attr.setUsage(T.DynamicDrawUsage);geo.setAttribute(key,attr)
      this[key]=attr
    }
    this.points=new T.Points(geo,new T.ShaderMaterial({uniforms:{pixels:{value:1}},
      vertexShader:vertex,fragmentShader:fragment,transparent:true,depthWrite:false}))
    this.points.frustumCulled=false;this.points.renderOrder=7
    group.add(this.points)
  }
  add(x,y,z,dx,dy,dz,c,life,scale){
    const i=this.next++%this.limit
    this.position.setXYZ(i,x,y,z)
    this.motion.set([dx,dy,dz,life],4*i)
    this.timeLeft[i]=life
    this.tint.setXYZ(i,...c)
    this.aScale.setX(i,scale)
  }
  clear(){this.timeLeft.fill(0);this.aLife.array.fill(0)}
  tick(dt,px){
    this.points.material.uniforms.pixels.value=px
    const m=this.motion,p=this.position.array
    for(let i=0;i<this.limit;i++){
      if(this.timeLeft[i]<=0)continue
      this.timeLeft[i]-=dt
      p[i*3]+=m[i*4]*dt;p[i*3+1]+=m[i*4+1]*dt;p[i*3+2]+=m[i*4+2]*dt
      m[i*4+1]-=dt*5
      this.aLife.array[i]=Math.max(0,this.timeLeft[i]/m[i*4+3])
    }
    for(const a of [this.aScale,this.position,this.tint,this.aLife])a.needsUpdate=true
  }
}
class TireLines {
  constructor(group){
    this.points=[]
    const g=new T.BufferGeometry(),idx=[]
    const len=32
    for(let i=0;i<len-1;i++)for(const j of [0,2]){
      const b=i*4+j
      idx.push(b,b+4,b+1,b+1,b+4,b+5)
    }
    this.arr=new Float32Array(len*3*4)
    this.colors=new Float32Array(len*4*4)
    g.setAttribute('position',new T.BufferAttribute(this.arr,3).setUsage(T.DynamicDrawUsage))
    g.setAttribute('color',new T.BufferAttribute(this.colors,4).setUsage(T.DynamicDrawUsage))
    g.setIndex(idx)
    this.mesh=new T.Mesh(g,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,depthWrite:false}))
    this.mesh.frustumCulled=false;this.mesh.renderOrder=1
    group.add(this.mesh)
  }
  tick(car,track){
    // A drift lays down its own lasting, surface-specific tread. Don't overlay
    // the ordinary snow wake or connect its ends across the slide.
    if(car.drifting){
      this.points.length=0
      this.mesh.visible=false
      return
    }
    const p=car.position
    const last=this.points[0]
    if(!car.grounded||car.speed<1.5||last&&last.center.distanceToSquared(p)>10)this.points.length=0
    if(car.grounded&&car.speed>2&&(!this.points.length||last.center.distanceToSquared(p)>.32)){
      const forward=car.forward,side=car.right,points=[]
      const {offsets,behind}=car.model.snowTires
      for(const x of offsets){
        const v=p.clone().addScaledVector(side,x).addScaledVector(forward,behind)
        const h=track.surfaceAt(v,car.trackIndex)
        v.y=h.y+.036;points.push(v)
      }
      this.points.unshift({center:p.clone(),points})
      if(this.points.length>32)this.points.length=32
    }
    this.mesh.visible=this.points.length>1
    if(!this.mesh.visible)return
    const ice=track.kind[car.trackIndex]===ICE
    const c=car.boostTime>0?[1,.64,.04]:ice?[.88,1,1]:[.17,.29,.57]
    const a=car.boostTime>0?.71:ice?.62:.22
    this.points.forEach((frame,i)=>{
      for(let j=0;j<4;j++){
        frame.points[j].toArray(this.arr,(i*4+j)*3)
        const off=(i*4+j)*4
        this.colors[off]=c[0];this.colors[off+1]=c[1];this.colors[off+2]=c[2]
        this.colors[off+3]=a*(1-i/this.points.length)
      }
    })
    const g=this.mesh.geometry
    g.setDrawRange(0,(this.points.length-1)*12)
    g.attributes.position.needsUpdate=true;g.attributes.color.needsUpdate=true
  }
}
function sprite(tex,size){
  const g=new T.Sprite(new T.SpriteMaterial({map:tex,transparent:true,depthWrite:false,fog:true}))
  g.scale.set(size,size,1);g.renderOrder=4
  return g
}
function pool(scene,tex,n,size){
  return Array.from({length:n},()=>{
    const s=sprite(tex,size)
    scene.add(s)
    return s
  })
}
export class Effects{
  constructor(world,low){
    const {scene,assets}=world
    this.group=new T.Group()
    scene.add(this.group)
    this.powder=new Powder(this.group,low?132:310)
    this.lines=new TireLines(this.group)
    this.festival=new Festival(this.group,world.track,low)
    this.stars=pool(this.group,assets.star,6,3.26)
    this.guides=pool(this.group,assets.star,6,.63)
    this.items=pool(this.group,assets.boost,3,2.18)
    this.rand=randomSource(778)
    this.time=0
    this.glitter=0
  }
  start(){
    this.powder.clear();this.lines.points.length=0
    this.group.visible=true;this.glitter=0
  }
  burst(car,kind){
    const src=car.position,random=this.rand
    const side=car.right,front=car.forward
    const palette=kind==='star'?[[1,.79,.05],[1,.95,.7],[1,.49,.08]]:kind==='land'?[[1,1,1],[.55,.91,1]]:[[.15,.96,1],[.26,.58,1],[1,1,1]]
    for(let i=0;i<54;i++){
      const angle=random()*Math.PI*2,speed=2+random()*6
      const dx=side.x*Math.sin(angle)*speed+front.x*car.speed*.68
      const dz=side.z*Math.sin(angle)*speed+front.z*car.speed*.68
      this.powder.add(src.x,src.y+.38,src.z,dx,.56+random()*6,dz,palette[i%palette.length],.32+random()*.75,.081+random()*.185)
    }
    if(kind==='star')this.glitter=1.62
  }
  tick(run,dt,time,px){
    const t=run.track,k=run.player,d=t.meters(k.trackIndex)
    const lap=Math.min(1,k.lap)
    const ahead=m=>wrap(m-d+10,t.length)-10
    for(const s of this.stars)s.visible=false
    for(const s of this.guides)s.visible=false
    for(const s of this.items)s.visible=false
    let j=0
    for(const slot of run.stations){
      const dist=ahead(slot.d)
      if(dist>147||dist<-6||run.coins.has(lap*6+slot.id)||run.stars>=6)continue
      const lateral=slot.lanes[lap]
      const star=this.stars[slot.id]
      star.position.copy(t.position(slot.d,lateral,2.04+.21*Math.sin(time*3+slot.id)))
      star.visible=true
      star.scale.setScalar(3.5*(1+.06*Math.sin(time*3.6)))
      star.material.rotation=.12*Math.cos(time*2)
      for(let i=0;i<3&&j<6;i++){
        const pin=this.guides[j++]
        pin.visible=true
        pin.position.copy(t.position(slot.d-5-i*5,lateral*(1-.058*i),.66+.1*Math.cos(time*3+i)))
        pin.scale.setScalar(.64-.084*i)
      }
    }
    for(const row of run.items){
      const dist=ahead(row.d)
      if(dist>145||dist<-5||run.crystals.has(lap*8+row.id)||k.item)continue
      for(let i=0;i<3;i++){
        const q=this.items[i]
        q.position.copy(t.position(row.d,(i-1)*5.3,1.68+.24*Math.sin(time*3+i*.69)))
        q.visible=true;q.material.rotation=.104*Math.sin(time*3+i)
      }
      break
    }
    this.festival.tick(run,time)
    this.lines.tick(k,t)
    const rand=this.rand
    this.glitter-=dt
    if(k.grounded&&Math.abs(k.speed)>3){
      const tire=k.right,back=k.forward,loc=k.position
      const boost=k.boostTime>0,drift=k.drifting,ice=t.kind[k.trackIndex]===ICE
      const count=Math.floor(dt*(boost||drift?89:ice?25:42)+rand())
      const sparkle=this.glitter>0||run.stars===6
      const {centers,behind}=k.model.snowTires
      for(let j=0;j<count;j++)for(const x of centers){
        const offset=x+(rand()-.5)*.28
        const p=loc.clone().addScaledVector(back,behind-.18).addScaledVector(tire,offset)
        const c=boost||sparkle&&rand()>.52?[1,.42+rand()*.55,.12]:ice||drift?[.42,.94,1]:[.96,.98,1]
        const dx=offset*(1+rand()*2)*tire.x-back.x*rand()*3
        const dz=offset*(1+rand()*2)*tire.z-back.z*rand()*3
        this.powder.add(p.x,p.y+.16,p.z,dx,rand()*1.8+.63,dz,c,.21+.25*rand(),.061+rand()*(boost?.192:.116))
      }
    }
    this.powder.tick(dt,px)
  }
}
