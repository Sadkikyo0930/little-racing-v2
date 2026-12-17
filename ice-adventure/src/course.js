import { Track } from './v2/engine.js'
import { Vector3, MathUtils } from './three.js'

export const {clamp, damp, lerp, smoothstep} = MathUtils
export const wrap = (x,n=1) => (x%n+n)%n
export const angle = x => Math.atan2(Math.sin(x),Math.cos(x))
export const smooth = (a,b,t) => smoothstep(t,a,b)
export function randomSource(seed) {
  return () => {
    seed |= 0
    seed = seed + 0x6d2b79f5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

export const SNOW=0, ICE=1, GLACIER=2, BRIDGE=3, POWDER=4
// Same [x,y,z,halfWidth,surface] and arc-mapped section format as V2 chapter 2.
// The timing line is on a straight. Heading is +X. Positive offsets are camera right.
export const course = {
  id:'aurora', name:'冰雪大冒险', subtitle:'星鲸雪谷', laps:2, intro:'铃铛雪村',
  surface:'snow', scenery:'aurora', borders:'snowbank', arcScalars:true, multiSurface:true,
  surfaceGrips:[1,.99,.975,1,.95], surfaceLateral:[.92,.24,.55,1,.81], offroadFactor:.77,
  control:[
    [-120,15,158,11.4,0],[-55,15,158,11.4,0],[0,14,165,11,0],
    [55,10,185,10.6,4],[115,6,188,11.4,4],[166,4,169,14.5,1],
    [196,4,133,15,1],[205,4,84,14,1],[193,4,35,15,1],
    [198,5,-13,12.5,4],[225,9,-65,11.5,4],[226,14,-117,11,2],
    [199,18,-155,11.6,2],[150,21,-170,11.2,2],[96,22,-156,11,2],
    [40,25,-150,10.2,3],[-10,31,-165,10,3],[-53,40,-199,10,3],
    [-104,48,-207,11.2,0],[-155,54,-182,11.5,0],[-181,57,-139,11.8,0],
    [-172,54,-90,11.8,0],[-144,46,-50,12.6,0],[-136,39,-6,12.2,0],
    [-158,33,28,11,4],[-199,30,48,11,4],[-226,27,81,11.2,4],
    [-220,23,122,11.5,0],[-184,18,149,11.4,0]
  ],
  sections:[
    ['village','铃铛雪村',0,3,SNOW],['spruce','松果下坡',3,5,POWDER],
    ['lake','星鲸冰湖',5,9,ICE],['falls','冰瀑峡谷',9,11,POWDER],
    ['cave','音乐水晶洞',11,15,GLACIER],['viaduct','云上长桥',15,18,BRIDGE],
    ['ridge','摘星山顶',18,21,SNOW],['jump','飞雪大跳台',21,24,SNOW],
    ['forest','企鹅弯道',24,27,POWDER],['finish','暖灯归途',27,29,SNOW]
  ].map(([id,name,from,to,kind])=>({id,name,from,to,kind})),
}
// These coordinates use control-point space, so art and gameplay track edits stay together.
export const stations = [
  {at:1.42, lanes:[1.3,-5.7]},
  {at:7.32, lanes:[5.8,-5.3]},
  {at:13.32,lanes:[-3.4,4.1]},
  {at:16.28,lanes:[3.7,-.6]},
  {at:21.82,lanes:[0,0]},
  {at:26.64,lanes:[-4.2,-2.8]},
]
export const boosterSpots = [2.55,5.42,9.25,12.14,15.52,18.46,22.95,27.72]
export const turboSpots = [3.28,8.22,14.56,17.36,20.8,24.55,28.33]
export const rampStart=21.12, rampEnd=21.53
export const crown=(lat,width)=>.14*Math.cos(clamp(lat/width,-1,1)*Math.PI*.5)
export class SnowTrack extends Track {
  constructor(){
    super(course)
    this.step = this.length/this.n
    this.clearance={limitAt:(i)=>this.width[i]+(this.kind[i]===BRIDGE?-.82:.28)}
    // Keep the wide lake level and the horizon comfortable for younger players.
    const tangent=new Vector3(),right=new Vector3(),up=new Vector3()
    for(let i=0;i<this.n;i++){
      const f=this.getTangent(i,tangent)
      this.bank[i]*=(this.kind[i]===ICE?0:.38)
      up.set(0,1,0).applyAxisAngle(f,-this.bank[i])
      right.crossVectors(f,up).normalize()
      up.crossVectors(right,f).normalize()
      right.toArray(this.right,i*3);up.toArray(this.up,i*3)
    }
    this.ramp=[this.m(rampStart),this.m(rampEnd)]
    this.sectionAt=i=>this.sections[this.sectionOwner[this.sampleAt(i)]]
  }
  m(c){
    const end=course.control.length
    if(c===end)return this.length
    c=wrap(c,end)
    const n=Math.floor(c)
    return lerp(this.controlU[n],this.controlU[n+1],c-n)*this.length
  }
  index(d){return this.sampleAt(Math.round(d/this.step))}
  at(c){return this.index(this.m(c))}
  meters(i){return this.sampleAt(i)*this.step}
  position(d,x=0,y=0){
    const k=d/this.step,i=Math.floor(k)
    const pos=this.pointAt(i,x).lerp(this.pointAt(i+1,x),k-i)
    pos.y+=y
    return pos
  }
  pose(d,x=0,y=0){
    const i=this.index(d),t=this.getTangent(i)
    return {pos:this.position(d,x,y),yaw:Math.atan2(t.x,t.z),slope:Math.asin(t.y),i,
      side:this.getRight(i),dir:t,up:this.getUp(i),width:this.width[i]}
  }
  // A real ramp, not a forced animation. Its apron tapers to the bypass lanes.
  rampRise(d,x){
    const [base,lip]=this.ramp
    if(d<base||d>lip)return 0
    const f=(d-base)/(lip-base)
    return 2.45*f*f*(1-smooth(3.5,5.8,Math.abs(x)))
  }
  y(i,x){return crown(x,this.width[i])+this.rampRise(this.meters(i),x)}
  surfaceAt(position,hint=-1){
    const hit=super.surfaceAt(position,hint)
    const {lat,fwd,index}=hit.loc
    const d=this.meters(index)+fwd
    const lift=this.rampRise(d,lat)
    if(lift>0){
      hit.y+=lift
      const rise=2*lift/Math.max(.1,d-this.ramp[0])
      hit.normal.addScaledVector(this.getTangent(index),-rise).normalize()
    }
    // The two banks stay flush with the rendered verge.
    if(Math.abs(lat)>hit.loc.width)hit.y+=.14*(Math.abs(lat)-hit.loc.width)
    return hit
  }
}
