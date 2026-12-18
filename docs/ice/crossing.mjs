import {clamp, smooth} from './course.mjs'

// Offsets in metres along the team, with Santa's seat at zero. Both the
// visual rig and the moving snow wake use these limits, including in reverse.
export const team={back:-2.8,front:9.63,deer:[4.84,8.04]}
const crossingTime=speed=>clamp(61.2/speed,2.68,3.6)
export class SleighPass {
  constructor(track){
    this.at=track.crossing
    this.lap=-1
    this.active=false
    this.affected=new Set()
    this.outcome=''
    this.lift=0
  }
  start(lap,speed){
    this.lap=lap
    this.sign=lap===0?1:-1
    this.travel=crossingTime(speed)
    this.velocity=34.1/this.travel
    this.x=-this.sign*32
    this.elapsed=0
    this.lift=0
    this.height=7;this.depart=0
    this.active=true
    this.affected.clear()
    this.outcome=''
  }
  intersects(lat,seconds=0){
    const x=(lat-this.x)*this.sign-this.velocity*seconds
    return x>team.back-1.08&&x<team.front+1.08
  }
  update(run,dt){
    const t=run.track,p=run.player
    const d=this.at-t.meters(p.trackIndex)
    const forward=p.speed>2&&p.forward.dot(t.getTangent(p.trackIndex))>.5
    if(p.lap>this.lap&&d>0&&d<114&&forward){
      // Only the *start* is timed to the approaching driver. After that the
      // team has its own clock. Letting off the throttle lets it pass first.
      const top=p.cruiseSpeed*.93
      const speed=top+clamp(p.speed-top,-8,6)*.45
      if(d<=crossingTime(speed)*speed){
        this.start(p.lap,speed)
        run.notify('sleigh',this.sign)
      }
    }
    if(!this.active)return
    this.elapsed+=dt
    this.x=this.sign*(this.elapsed*this.velocity-32)
    const along=this.sign*this.x
    let leap=0
    for(const k of run.cars){
      if(k.finished)continue
      const gap=this.at-t.meters(k.trackIndex)
      if(gap>37||gap< -14)continue
      const {lat,fwd}=t.locate(k.position,k.trackIndex)
      const left=gap-fwd
      const eta=clamp(left/Math.max(3,Math.abs(k.speed)),0,.54)
      // The runners skip safely over approaching helmets. Only the powder
      // under the team can brush the car. A touch never spins or traps it.
      if(this.intersects(lat,eta)||this.intersects(lat)){
        const up=1-smooth(3.9,7.2+Math.abs(k.speed)*.31,Math.abs(left))
        leap=Math.max(leap,up)
      }
      if(this.affected.has(k)||Math.abs(left)>2.65||Math.abs(k.speed)<1)continue
      if(!this.intersects(lat)||k.position.y-k.groundY>1.4)continue
      this.affected.add(k)
      k.speed*=run.easy?.79:.69
      k.powderTime=run.easy?.36:.5
      if(k===p&&!this.outcome){
        this.outcome='snow'
        run.notify('sleighWind')
      }
    }
    this.lift=leap>this.lift?Math.min(leap,this.lift+dt*8.5):Math.max(leap,this.lift-dt*2.8)
    // Gain enough altitude to clear the following camera, even if the
    // player accelerated directly underneath the sleigh at the last moment.
    if(d<0&&forward)this.depart=Math.max(this.depart,smooth(0,9,-d))
    const glide=1-smooth(-32,-7,along)+smooth(5,28,along)
    const clearance=Math.max(this.depart*5.9,this.lift*2.32+glide*5.8)
    this.height=.68+clearance+.11*Math.sin(this.elapsed*6)
    if(!this.outcome&&d< -3&&d> -40&&forward){
      this.outcome='clear'
      p.applyBoost(4.8,.89)
      run.notify('sleighClear')
    }
    if(along>41)this.active=false
  }
}
