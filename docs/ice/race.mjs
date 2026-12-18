import { Race, Phase, profile, tuning, collide, WrongWay } from './entry.mjs'
import { clamp, damp, angle, smooth, lerp, wrap, stations, turboSpots, boosterSpots, ICE } from './course.mjs'
import { padLane } from './ribbon.mjs'
import { SleighPass } from './crossing.mjs'

export const idle=Object.freeze({throttle:0,brake:0,steer:0,drift:false,driftPressed:false,item:false})
export const formatTime=s=>{
  const value=Math.max(0,Math.round(s*100))
  return [Math.floor(value/6000),Math.floor(value%6000/100),value%100].map(x=>String(x).padStart(2,'0')).join(':').replace(/:(\d\d)$/,'.$1')
}

// Use the travel integral rather than a raw array index. The starting grid is
// behind zero. Backing up through the timing stripe can never award an extra lap.
class AdventureRace extends Race {
  constructor(t,cars,notify){
    super(t,cars,{laps:t.course.laps,onEvent:notify,introDuration:0})
    this.state=Phase.COUNTDOWN
    this.countdown=3
    this._lastCount=3
    for(const car of cars){
      car.meters=(car.trackIndex-t.n)*t.step
      car.progressTotal=car.meters/t.length
      car.lastIndex=car.trackIndex
      car.pastPads=new Set()
      car.jumpCount=0;car.wrongSeconds=0
    }
    this.updateRanks()
  }
  updateProgress(){
    const track=this.track
    for(const k of this.karts){
      if(k.finished)continue
      const delta=wrap(k.trackIndex-k.lastIndex+track.n/2,track.n)-track.n/2
      k.lastIndex=k.trackIndex
      k.meters+=delta*track.step
      k.progressTotal=k.meters/track.length
      if(k.progressTotal>=k.lap+1-1e-7) {
        k.lap++
        k.lapTimes.push(this.raceTime-k.lastLapAt)
        k.lastLapAt=this.raceTime
        if(k.lap>=this.laps)this.finish(k)
        else this.onEvent('lap',k)
      }
    }
  }
  _checkDnf(){} // No timeout for a child exploring the snow.
  respawn(k){
    k._lastGoodLat=0
    super.respawn(k)
    k.position.y+=this.track.rampRise(this.track.meters(k.trackIndex),0)
    k.drifting=false;k.driftCharge=0;k.driftTier=0;k._driftWanted=false;k._hopSteerLatch=false
    k._brakeHeld=0;k._driftStraightT=0;k._driftArmedT=0;k.justBoosted=0
    k.airTime=0;k.grounded=false;k._steerSmooth=0;k._counterT=0
    k.boostTime=0;k.boostPower=0;k.wrongSeconds=0;k.driftDir=0
    k.jumpPending=false;k.landed=false;k.roadGrade=0;k.powderTime=0
    k._surfaceNormal.copy(this.track.getUp(k.trackIndex))
  }
}

// Preserve deliberate steering. Kids mode eases toward a safe heading on bends
// and gently lines up the big jump if the steering pad is at rest.
function assist(t,k,cmd){
  if(k.speed<3||cmd.drift||k.drifting||cmd.brake||k._brakeHeld||k._driftArmedT>0||!k.grounded)return cmd
  const i=k.trackIndex,loc=t.locate(k.position,i),speed=Math.abs(k.speed)
  const toLip=t.ramp[1]-t.meters(i)
  const approach=(1-smooth(48,85,toLip))*smooth(-10,6,toLip)
  const look=lerp(clamp(10+speed*.69,13,28),7+speed*.52,approach)
  const inside=t.pointAt(i+Math.round(look/t.step),loc.lat*.43*(1-approach)).sub(k.position)
  const error=angle(k.yaw-Math.atan2(inside.x,inside.z))
  if(Math.abs(error)>1.72)return cmd
  const edge=clamp(Math.abs(loc.lat)/loc.width,0,1)
  const correction=clamp(error*2.5-t.curvature[i]*speed*.21,-1,1)
  const handsOff=1-smooth(.045,.38,Math.abs(cmd.steer))
  const needed=smooth(.036,.18,Math.abs(error))
  const headingOut=loc.lat*cmd.steer>0
  const outer=headingOut?smooth(.69,.98,edge):0
  const bend=smooth(.004,.021,Math.abs(t.curvature[t.sampleAt(i+Math.round(look/t.step))]))
  const follow=needed*(.105+.11*bend+.73*smooth(.24,.73,edge))
  const help=clamp(Math.max(outer*.94,handsOff*approach*.86,handsOff*follow,handsOff*smooth(.64,.91,edge)),0,.94)
  return {...cmd,steer:lerp(cmd.steer,correction,help)}
}

// V2 physics handles grip, acceleration and drift. The gentle apron here adds
// a small carry of sideways momentum on the lake, keeping brakes authoritative.
function drive(t,k,dt,cmd){
  const old=k.trackIndex,before=t.meters(old),wasGrounded=k.grounded,air=k.airTime
  // Project gravity along the direction of travel. The motor's sustainable
  // speed changes smoothly with grade, even on full throttle. Flat ice, a
  // stopped kart and braking retain the original V2 behaviour.
  const dot=k.forward.dot(t.getTangent(old)),cap=k.speedCap
  const grade=wasGrounded?t.tan[old*3+1]*dot:0
  k.roadGrade=damp(k.roadGrade??0,grade,5.5,dt)
  if(wasGrounded&&!cmd.brake&&Math.abs(k.speed)>2){
    k.speed-=9.81*grade*smooth(2,6,Math.abs(k.speed))*dt
  }
  if(k.speed>0)k.speedCap=cap*(1-clamp(.63*k.roadGrade,-.132,.128))
  if(k.powderTime>0){
    k.powderTime=Math.max(0,k.powderTime-dt)
    k.speedCap*=1-.21*smooth(0,.31,k.powderTime)
  }
  const hit=k.update(dt,cmd,t)
  k.speedCap=cap
  const d=t.meters(k.trackIndex)
  if(wasGrounded&&k.vy<=0&&k.position.y-hit.y<.29&&k.position.y>=hit.y){
    k.position.y=hit.y;k.grounded=true;k.airTime=0;k.vy=0
  }
  if(before<t.ramp[1]&&d>=t.ramp[1]&&d-before<3&&Math.abs(hit.loc.lat)<4.98&&k.speed>8){
    const center=1-smooth(3.6,5,Math.abs(hit.loc.lat))
    // At 180 km/h the road is already dropping away quickly below the lip.
    k.vy=(5.68+Math.min(k.speed,30)*.065-1.75*smooth(30,50,k.speed))*center
    k.grounded=false;k.airTime=0;k.jumpCount++
    k.jumpPending=true
    k.applyBoost(5,1)
  }
  if(k.grounded&&!k.drifting&&hit.loc.kind===ICE&&Math.abs(k.speed)>5){
    k.lateral=clamp(k.lateral+cmd.steer*k.speed*dt*.35,-11,11)
  }
  if(k.grounded&&k.jumpPending&&air>.19){
    k.jumpPending=false;k.landed=true
  }
  return hit
}

// Race opponents take separate lines and slow down for severe bends. Steering
// uses exactly the same kart.update path as the player. No position teleporting.
function cpu(t,k,time,player,kids,cars){
  const i=k.trackIndex,s=k.index
  const lane=[0,3.8,-4.4,1.2,-1.7,4.8,-5.3,2.1][s]
  const pace=[1,1.065,.976,1.02,1.081,.964,.91,.995][s]+(kids?-.016:.024)
  let offset=lane+1.54*Math.sin(k.meters*.021+s)+.43*Math.sin(time*.58+s*4)
  if(Math.abs(t.meters(i)-t.ramp[1])<51)offset*=.61
  const forward=k.forward,right=k.right
  for(const o of cars){
    if(o===k||o.finished)continue
    const dx=o.position.x-k.position.x,dz=o.position.z-k.position.z
    const lead=dx*forward.x+dz*forward.z,lat=dx*right.x+dz*right.z
    if(lead>0&&lead<8&&Math.abs(lat)<2.1)offset+=(lat>0?1:-1)*(8-lead)*.51
  }
  offset=clamp(offset,-t.width[i]*.66,t.width[i]*.66)
  const look=Math.round((7+.44*Math.abs(k.speed))/t.step)
  const target=t.pointAt(i+look,offset).sub(k.position)
  const err=angle(k.yaw-Math.atan2(target.x,target.z))
  const steer=clamp(err*3.12-t.curvature[i]*k.speed*.21,-1,1)
  const curve=Math.max(Math.abs(t.curvature[t.sampleAt(i+look)]),Math.abs(t.curvature[i]))
  const gap=k.meters-player.meters
  const ahead=clamp(gap/44,-1,1)
  const settings=profile(kids?'kids':'normal')
  const cruise=tuning.maxSpeed*settings.speed
  const stretch=1-smooth(1.76,1.96,player.progressTotal)
  const chase=smooth(8,48,-gap)*stretch
  k.speedCap=cruise*(1+.195*chase)
  const targetSpeed=Math.min(cruise,settings.topKph/3.6)*(kids?.88:1)*
    (pace-ahead*(kids?.13:.115)*stretch+.06*chase)*(1-.091*smooth(.012,.022,curve))
  const excess=k.speed-targetSpeed
  return {...idle,steer,throttle:excess>.1?0:1,brake:excess>3?.38:0}
}

export class Expedition {
  constructor(track,cars,mode,notify){
    this.track=track;this.cars=cars;this.player=cars[0]
    this.mode=mode;this.easy=mode==='kids';this.notify=notify
    this.wrong=new WrongWay({holdSeconds:1.15,cooldownSeconds:4})
    this.time=0;this.stars=0;this.coins=new Set();this.crystals=new Set();this.resets=0
    this.race=new AdventureRace(track,cars,(type,k)=>{
      if(type==='countdown'||type==='go'||k===cars[0]&&['lap','finish','respawn','raceOver','rocketStart'].includes(type))notify(type,k)
    })
    this.map={player:this.player,karts:cars,race:this.race}
    this.pads=turboSpots.map((a,j)=>({d:track.m(a),x:padLane(j)}))
    this.stations=stations.map((entry,i)=>({...entry,id:i,d:track.m(entry.at)}))
    this.items=boosterSpots.map((a,j)=>({id:j,d:track.m(a)}))
    this.lastSection=null;this.lastNote=-1
    this.sleigh=new SleighPass(track)
    // Count one tap per contact, not one camera shove per overlapping physics step.
    this.lastContact=-1
    this.rig={addShake:power=>{
      if(this.time-this.lastContact>.52)notify('touch',power)
      this.lastContact=this.time
    }}
    this.hits=0;this.driftTime=0;this.used=0;this.padsHit=0
  }
  get running(){return this.race.running}
  get night(){return Math.min(1,this.player.lap)}
  restartPosition(){
    if(!this.running||this.player.finished)return
    this.race.respawn(this.player);this.wrong.reset();this.resets++
  }
  useItem(){
    const k=this.player
    if(!this.running||!k.item)return
    k.item=null;k.applyBoost(12.7,1.82);this.notify('iceBoost');this.used++
  }
  pickups(hit){
    const k=this.player,t=this.track,d=t.meters(k.trackIndex),lap=k.lap
    if(k.speed<=0)return
    const sec=t.sectionAt(k.trackIndex)
    if(sec!==this.lastSection){
      if(this.lastSection&&sec.id!=='village'&&sec.id!=='finish')this.notify('place',sec)
      this.lastSection=sec
    }
    if(sec.id==='cave'){
      const tone=clamp(Math.round((d-sec.d0-6)/(sec.len-11)*15),0,15)
      if(tone!==this.lastNote){this.lastNote=tone;this.notify('tone',tone)}
    }
    if(this.stars<6)for(const slot of this.stations){
      const key=lap*6+slot.id
      if(this.coins.has(key))continue
      const x=slot.lanes[lap]
      const magnet=this.easy?3.89:2.92
      if(Math.abs(slot.d-d)<2.74&&Math.abs(hit.loc.lat-x)<magnet){
        this.coins.add(key);this.stars++;k.applyBoost(5.1,.68)
        this.notify('star',this.stars)
      }
    }
    for(const b of this.items){
      const key=lap*8+b.id
      if(k.item||this.crystals.has(key)||Math.abs(d-b.d)>2.2)continue
      if(Math.abs(hit.loc.lat)<7.74){
        this.crystals.add(key);k.item='ice';this.notify('pickup')
      }
    }
  }
  pad(k,hit){
    if(k.speed<3||!k.grounded)return
    const d=this.track.meters(k.trackIndex)
    for(let j=0;j<this.pads.length;j++){
      const {d:pad,x}=this.pads[j],key=j+8*k.lap
      if(k.pastPads.has(key)||d<pad||d>pad+8.43||Math.abs(hit.loc.lat-x)>3.64)continue
      k.pastPads.add(key);k.applyBoost(k.isPlayer?10:6,1.04)
      if(k.isPlayer){this.padsHit++;this.notify('pad')}
    }
  }
  step(dt,cmd){
    const t=this.track,p=this.player,r=this.race
    if(p.finished)return
    this.time+=dt
    const waiting=!r.running
    r.update(dt)
    if(!r.running)return
    if(waiting){
      this.cars[1].applyBoost(9,1.7)
      this.cars[3].applyBoost(8,1.45)
      return
    }
    if(cmd.item)this.useItem()
    const drifting=p.drifting,tier=p.driftTier,jumps=p.jumpCount
    const hit=drive(t,p,dt,this.easy?assist(t,p,cmd):cmd)
    if(p.jumpCount!==jumps)this.notify('fly')
    if(p.landed){this.notify('land');p.landed=false}
    if(!drifting&&p.drifting)this.notify('drift')
    if(p.drifting)this.driftTime+=dt
    if(p.driftTier>tier)this.notify('tier',p.driftTier)
    if(p.justBoosted){this.notify('driftBoost',p.justBoosted);p.justBoosted=0}
    if(p.wallHit>.12&&this.time-(this.lastBump||0)>.48){
      this.lastBump=this.time;this.hits++;this.notify('wall',p.wallHit)
    }
    this.pad(p,hit);this.pickups(hit)
    for(const k of this.cars.slice(1)){
      if(k.finished)continue
      const control=cpu(t,k,this.time,p,this.easy,this.cars)
      const surface=drive(t,k,dt,control)
      this.pad(k,surface)
      const d=t.meters(k.trackIndex)
      const routeKey=k.lap*8
      for(const b of this.items){
        if(Math.abs(d-b.d)<1.6 && k.lastCrystal!==routeKey+b.id && Math.abs(surface.loc.lat)<7.2){
          k.lastCrystal=routeKey+b.id
          if((k.index+b.id)%3||!this.easy)k.applyBoost(11,1.65)
        }
      }
      k.justBoosted=0
      if(k.stuck)this.race.respawn(k)
      k.wrongSeconds=k.forward.dot(t.getTangent(k.trackIndex))<-.25?k.wrongSeconds+dt:0
      if(k.wrongSeconds>1.6)this.race.respawn(k)
    }
    this.sleigh.update(this,dt)
    // A real aerial pass should not push a kart on the road below.
    const road=this.cars.filter(k=>!k.finished&&k.position.y-(k.groundY??k.position.y)<1.1)
    this.map.karts=road
    collide(this.map,this.rig,()=>{})
    if(this.wrong.update(dt,p,t))this.notify('wrong')
    if(p.stuck||this.easy&&this.wrong.held>2.9)this.restartPosition()
  }
}
