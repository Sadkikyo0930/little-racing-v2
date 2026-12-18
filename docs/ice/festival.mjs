import * as T from './three.mjs'
import { randomSource, smooth, wrap } from './course.mjs'
import { starGeometry, transform } from './modeling.mjs'

// A six-star finish opens three golden arches. They are entirely above the
// racing line. Paper snow starts at the sidelines and falls under gravity.
const colors=[0xff6a46,0xffcf24,0x51e9ff,0xee5b9e,0x59f9da,0xffffff]
export class Festival {
  constructor(group,track,low){
    this.track=track
    const mat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
    const sky=new T.InstancedMesh(starGeometry(),mat,45)
    sky.visible=false;sky.frustumCulled=false
    group.add(sky)
    this.arch=sky
    this.anchors=[]
    for(const offset of [-62,-43,-24]){
      const pose=track.pose(offset)
      for(let j=0;j<15;j++){
        const a=Math.PI*(j+1)/16
        const x=(pose.width+1)*Math.cos(a)
        const y=1.65+8.61*Math.sin(a)
        this.anchors.push({p:track.position(offset,x,y),yaw:pose.yaw,phase:a*2+offset,r:j===7?.94:.51})
      }
    }
    const pieces=low?126:264
    const random=randomSource(3812)
    const stream=new T.InstancedMesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({side:T.DoubleSide}),pieces)
    stream.frustumCulled=false;stream.visible=false;stream.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.stream=stream
    group.add(stream)
    this.confetti=[]
    for(let j=0;j<pieces;j++){
      const side=j%2?1:-1,dd=(j%4<2?-18:7)+random()*12,p=track.pose(dd,side*11.4,1.6)
      const dx=(4+random()*7.3)*-side,dz=random()*8-2
      this.confetti.push({
        src:p.pos,dx:p.side.x*dx+p.dir.x*dz,dy:7.33+random()*6,dz:p.side.z*dx+p.dir.z*dz,
        scale:.106+random()*.142,phase:random()*2.11,toss:random()*13+3
      })
      stream.setColorAt(j,new T.Color(colors[j%colors.length]))
    }
    this.m=new T.Matrix4()
  }
  tick(run,time){
    const k=run.player,t=this.track,remain=t.length*2-k.meters
    const open=run.stars===6&&remain<150
    this.arch.visible=open
    if(open){
      const scale=1-smooth(116,150,remain)
      let j=0
      for(const {p,yaw,phase,r} of this.anchors){
        const a=time*2+phase
        const m=transform(p.x,p.y+.18*Math.sin(a),p.z,yaw+.23*Math.sin(a),r*scale)
        m.multiply(this.m.makeRotationZ(.137*Math.cos(a)))
        this.arch.setMatrixAt(j++,m)
      }
      this.arch.instanceMatrix.needsUpdate=true
    }
    this.stream.visible=remain<54&&k.lap>0
    if(!this.stream.visible)return
    const growth=1-smooth(41,54,remain)
    let i=0
    for(const {src,dx,dy,dz,scale,phase,toss} of this.confetti){
      const s=wrap(time+phase,2.11),a=scale*growth
      const m=this.m.makeRotationY(time*3.38+toss)
      const b=s*toss,c=Math.cos(b),sn=Math.sin(b)
      const e=m.elements
      e[0]*=a;e[2]*=a
      e[4]=e[8]*sn*a*1.41;e[5]=c*a*1.41;e[6]=e[10]*sn*a*1.41
      m.setPosition(src.x+dx*s,src.y+dy*s-6.84*s*s,src.z+dz*s)
      this.stream.setMatrixAt(i++,m)
    }
    this.stream.instanceMatrix.needsUpdate=true
  }
}
