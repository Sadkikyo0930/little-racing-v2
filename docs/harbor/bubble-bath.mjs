import * as T from '../ice/three.mjs'
import {Clay,starGeometry,transform} from '../ice/modeling.mjs'
import {hatchling} from './districts.mjs'
import {bathTime} from './adventure.mjs'
import {clamp,floor,mix,nearest} from './island.mjs'

const pi=Math.PI
const smooth=v=>{v=clamp(v,0,1);return v*v*(3-2*v)}
const local=new T.Vector3(),aim=new T.Vector3(),eye=new T.Vector3()

function splashes(){
  const m=new Clay()
  const dirt=0x975336,sand=0xc77748
  // Paired splats stay off the eyes and nose.
  for(const [x,y,z,r]of [[-.33,1.08,.76,.126],[.48,1.17,.534,.115],[.03,.587,.474,.12],
    [-.285,1.568,.471,.16],[.135,1.626,.444,.075],[-.254,.322,.307,.134],[.243,.29,.34,.086]]){
    m.egg(dirt,x,y,z,r,r*.85,r*.52)
      .egg(dirt,x+r*.61,y-r*.49,z-.008,r*.41,r*1.14,r*.47)
      .egg(sand,x-r*.33,y+r*.36,z+r*.424,r*.31,r*.19,r*.15)
  }
  return m
}

// A dedicated close-up while parked. The car remains the actual, customised
// vehicle. Every airborne bubble and sparkle is drawn in just two batches.
export function bubbleBath(root,mat,car){
  const pets=[[0xff9e29,0x09abac],[0xf97ea0,0xffda57],[0x31ceaa,0xff7926]].map(([body,spines])=>{
    const o=hatchling(body,spines).mesh(mat)
    root.add(o)
    return o
  })
  const spot=splashes().mesh(mat)
  const foam=new Clay(),spark=new Clay(),star=starGeometry()
  for(let i=0;i<17;i++){
    const a=i*2.4,r=.125+.033*(i%3)
    foam.egg([0xe3ffff,0xc9f1fc,0xfffaff][i%3],.49*Math.sin(a),1.64+.122*Math.cos(a*.465),.389+.139*Math.cos(a),r,r,r)
  }
  for(let i=0;i<6;i++){
    const a=i*.938-.742
    spark.add(star,transform(Math.cos(a)*1.15,1.227+Math.sin(a)*1.27,.15,0,i%2?.158:.117),i%2?0xffd32a:0xfffbe6)
  }
  const suds=foam.mesh(mat),stars=spark.mesh(mat),group=new T.Group()
  const trail=car.rescue.makeSpray(),geo=trail.geometry,{bubble,life}=geo.attributes
  group.add(spot,suds,stars);root.add(group,trail)
  const shade=new T.Mesh(new T.PlaneGeometry(2.73,2.02),new T.MeshBasicMaterial({
    map:T.shadowTexture(),transparent:true,depthWrite:false,opacity:.68
  }))
  shade.rotation.x=-pi/2
  root.add(shade)
  const count=bubble.count/4
  geo.setDrawRange(0,count*6)
  let prev=false
  return (view,t,a)=>{
    const {camera:cam,j}=view,{stage,bath,washing}=a
    const animal=pets[stage],pos=j.s.car
    pets.forEach(o=>o.visible=o===animal)
    group.visible=trail.visible=shade.visible=washing
    if(!washing){
      if(prev){view.snap=true;view.yaw=pos.h}
      prev=false
      root.position.set(a.point.x,floor(a.point.x,a.point.z)+.14,a.point.z)
      root.rotation.y=Math.atan2(pos.x-a.point.x,pos.z-a.point.z)
      animal.scale.setScalar(1.27)
      animal.position.set(0,.073*Math.sin(4*t),0)
      animal.rotation.set(0,0,0)
      return false
    }
    prev=true
    root.position.copy(view.actors.car.group.position)
    root.rotation.y=pi-pos.h
    root.updateMatrixWorld(true)
    const time=bath>0?bathTime-bath:0
    const bounce=Math.sin(pi*clamp((time-1.33)/.79,0,1))
    const pulse=Math.sin(t*4)
    local.set(3.28,0,1.08).applyMatrix4(root.matrixWorld)
    const ground=floor(local.x,local.z)+(nearest(local).dist<7?.18:.07)-root.position.y
    animal.position.set(3.28,ground+.022+.57*bounce+.021*pulse,1.08)
    shade.position.set(3.28,ground+.028,1.08)
    shade.material.opacity=.81-.33*bounce
    animal.rotation.set(0,-.87,.081*pulse+.153*bounce)
    animal.scale.set(1.36,1.34+.05*pulse+.082*bounce,1.36)
    group.position.copy(animal.position);group.rotation.copy(animal.rotation);group.scale.copy(animal.scale)
    spot.visible=time<1.08
    spot.position.y=-.45*smooth((time-.726)/.37)
    const crown=smooth((time-.41)/.457)*(1-smooth((time-1.11)/.399))
    suds.visible=crown>.01
    suds.scale.setScalar(crown)
    suds.position.y=1.77*(1-crown)
    stars.visible=time>1.2
    stars.scale.setScalar(smooth((time-1.2)/.246))
    for(let i=0;i<count;i++){
      const f=clamp((time-i*.062)/.89,0,1)
      const g=clamp((time-i*.062-.89)/.54,0,1)
      const phase=i*2.39
      const r=(.17+.083*(i%3))*(.36+.64*f)*(1-g*.43)
      const x=3.28*f+Math.cos(phase)*(.95+.48*g)*f
      const y=mix(2.31,1.38+Math.sin(phase)*.827,f)+1.78*Math.sin(pi*f)+g*1.43
      const z=mix(-1.26,1.387+.83*Math.sin(i*1.7),f)
      const alpha=smooth(f*6)*(1-smooth(g))
      for(let corner=0;corner<4;corner++){
        bubble.setXYZW(i*4+corner,x,y,z,r)
        life.setXY(i*4+corner,alpha,t+phase)
      }
    }
    bubble.needsUpdate=life.needsUpdate=true
    trail.visible=time>0
    // Frame the duo on phones in either orientation. Centre the arc, leave
    // enough headroom for the title and room below for the single action.
    const portrait=cam.aspect<1
    aim.set(1.24,1.496,.12)
    eye.set(-2.91,3.15,6.53)
    const dist=eye.distanceTo(aim)
    const height=Math.max(6.172,8.62/cam.aspect)
    cam.fov=2*Math.atan(height/(2*dist))*180/pi
    if(portrait)cam.fov=Math.min(cam.fov,99)
    local.copy(eye).applyMatrix4(root.matrixWorld)
    cam.position.copy(local)
    cam.lookAt(aim.applyMatrix4(root.matrixWorld))
    return true
  }
}
