import { Track } from './entry.mjs'
import { Vector3, MathUtils } from './three.mjs'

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
// Station numbers stay in landmark space, so the road, chevrons, pickups and
// camera share the same arc distances. Round the survey points before passing
// them to V2. Each anchor contributes six evenly spaced spline samples.
// [east, elevation, south, half-width, road material]
const survey=[
  [-120,18,158,11.4,SNOW],[-59,18,164,11.4,SNOW],[-3,28,126,11,SNOW],
  [47,27,195,11.5,POWDER],[111,12,204,11.6,POWDER],
  [153,4,149,14.1,ICE],[219,4,156,15,ICE],[238,4,87,14.7,ICE],
  [186,4,27,14.3,ICE],[198,4,-29,12.7,POWDER],[253,18,-66,12.1,POWDER],
  [243,28,-128,11.6,GLACIER],[188,24,-163,11.9,GLACIER],
  [138,17,-113,12,GLACIER],[88,17,-114,11.7,GLACIER],
  [38,28,-164,11.5,BRIDGE],[-23,38,-176,14,BRIDGE],[-86,42,-183,14.6,BRIDGE],
  [-136,53,-253,11.7,SNOW],[-210,67,-227,12,SNOW],[-216,73,-153,12.2,SNOW],
  [-164,61,-93,12.4,SNOW],[-96,50,-91,12.6,SNOW],[-85,37,-19,12.8,SNOW],
  [-145,28,35,11.8,POWDER],[-211,39,-18,11.7,POWDER],[-264,39,42,11.9,POWDER],
  [-188,28,103,11.7,SNOW],[-198,18,158,11.4,SNOW]
]
const resolution=6
function surveyPoint(j){
  const i=Math.floor(j/resolution),u=j/resolution-i,v=1-u
  const p=survey[wrap(i-1,survey.length)],a=survey[i]
  const b=survey[wrap(i+1,survey.length)],q=survey[wrap(i+2,survey.length)]
  const pt=[]
  for(let c=0;c<4;c++){
    // Cubic B-spline with continuous grade and curvature across crests.
    pt.push((p[c]*v**3+a[c]*(4-6*u*u+3*u**3)+b[c]*(4-6*v*v+3*v**3)+q[c]*u**3)/6)
  }
  pt.push(a[4])
  return pt
}
const controls=Array.from({length:survey.length*resolution},(_,i)=>surveyPoint(i))

// The timing line is on a straight. Heading is +X. Positive offsets are camera right.
export const course = {
  id:'aurora', name:'冰雪大冒险', subtitle:'星鲸雪谷', laps:2, intro:'铃铛雪村',
  surface:'snow', scenery:'aurora', borders:'snowbank', arcScalars:true, multiSurface:true,
  surfaceGrips:[1,.99,.975,1,.95], surfaceLateral:[.92,.24,.55,1,.81], offroadFactor:.77,
  control:controls,
  sections:[
    ['village','铃铛雪村',0,3,SNOW],['spruce','松果下坡',3,5,POWDER],
    ['lake','星鲸冰湖',5,9,ICE],['falls','冰瀑峡谷',9,11,POWDER],
    ['cave','音乐水晶洞',11,15,GLACIER],['viaduct','云上长桥',15,18,BRIDGE],
    ['ridge','摘星山顶',18,21,SNOW],['jump','飞雪大跳台',21,24,SNOW],
    ['forest','企鹅弯道',24,27,POWDER],['finish','暖灯归途',27,29,SNOW]
  ].map(([id,name,from,to,kind])=>({id,name,from:from*resolution,to:to*resolution,kind})),
}
// These coordinates use control-point space, so art and gameplay track edits stay together.
export const stations = [
  {at:1.42, lanes:[1.3,-5.7]},
  {at:7.32, lanes:[5.8,-5.3]},
  {at:13.32,lanes:[-3.4,4.1]},
  {at:17.46,lanes:[3.7,-.6]},
  {at:21.82,lanes:[0,0]},
  {at:26.64,lanes:[-4.2,-2.8]},
]
export const boosterSpots = [2.55,5.42,9.25,12.14,14.45,18.65,22.95,27.72]
export const turboSpots = [3.28,8.22,14.98,17.86,20.8,24.55,28.33]
export const crossingAt=16.55
export const rampStart=21.17, rampEnd=21.53
export const crown=(lat,width)=>.14*Math.cos(clamp(lat/width,-1,1)*Math.PI*.5)
export class SnowTrack extends Track {
  // Xs builds its default mesh in super(). The snow ribbon and banks replace it.
  _buildRoad(){}
  _buildBorders(){}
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
    this.crossing=this.m(crossingAt)
    this.sectionAt=i=>this.sections[this.sectionOwner[this.sampleAt(i)]]
  }
  m(c){
    c*=resolution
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
    return 2.96*f*f*(1-smooth(3.5,5.8,Math.abs(x)))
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
