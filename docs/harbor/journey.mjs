import {places,place,shop,ticket,point,start,clamp,mix,distance,wrap,bearing,ahead,nearest,pathFrom,onPath} from './island.mjs'
import {clear,step} from './layout.mjs'
import {friends,stats,collect,accept,complete,equip} from './town.mjs'

const half=Math.PI/2
const stopped=(v,amount)=>Math.sign(v)*Math.max(0,Math.abs(v)-amount)
function validLine(a,b,r){
  const steps=Math.ceil(distance(a,b)/.55)
  for(let i=1;i<=steps;i++)if(!clear(point(mix(a.x,b.x,i/steps),mix(a.z,b.z,i/steps)),r))return false
  return true
}
// Local pedestrian paths can go around a house, palms and the channel. Roads
// are preferred for longer walks. No grid cost is incurred in the render loop.
export function walkLine(a,b){
  if(distance(a,b)<91)return localPath(a,b)
  const start=nearest(a),end=nearest(b)
  const first=localPath(a,start),last=localPath(end,b)
  if(!first.length||!last.length)return []
  const near=end.road.from,far=end.road.to
  const r1=pathFrom(start,near),r2=pathFrom(start,far)
  const via=r1.total+end.s<r2.total+end.road.length-end.s?near:far
  const trunk=(via===near?r1:r2).pts.concat(pathFrom(end,via).pts.reverse(),last)
  // Cut redundant waypoints only if the chord is actually walkable, including
  // the approach to piers and narrow bridge decks.
  const result=first.slice()
  for(let i=0;i<trunk.length;){
    let k=Math.min(trunk.length-1,i+10)
    while(k>i&&!validLine(result.at(-1),trunk[k],.48))k--
    if(!validLine(result.at(-1),trunk[k],.43))return localPath(a,b)
    if(k===trunk.length-1||distance(result.at(-1),trunk[k])>.05)result.push(trunk[k])
    i=k+1
  }
  return result
}
function localPath(a,b){
  if(validLine(a,b,.44))return [b]
  const size=1.65, key=(x,z)=>x+z*1024
  const seen=new Map(),open=[]
  function add(i,j,cost,prev){
    const id=key(i,j),other=seen.get(id)
    if(other&&other.cost<=cost)return
    const pos=point(a.x+i*size,a.z+j*size)
    if(prev&&(!clear(pos,.51)||!validLine(prev.pos,pos,.44)))return
    const d=distance(pos,b),rank=cost+d*1.08
    const n={i,j,cost,pos,rank,prev}
    seen.set(id,n)
    let k=open.length
    while(k&&open[k-1].rank<rank)k--
    open.splice(k,0,n)
  }
  add(0,0,0,null)
  for(let count=0;count<4200&&open.length;count++){
    const n=open.pop()
    if(seen.get(key(n.i,n.j))!==n)continue
    if(distance(n.pos,b)<3.5&&validLine(n.pos,b,.44)){
      const result=[b]
      for(let t=n;t.prev;t=t.prev)if(!validLine(t.prev.pos,result[0],.44))result.unshift(t.pos)
      return result
    }
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)if(i||j)add(n.i+i,n.j+j,n.cost+size*Math.hypot(i,j),n)
  }
  return []
}
export class Journey {
  constructor(data,notify=()=>{},save=()=>{}){
    this.s=data;this.tell=notify;this.save=save
    const spawn=start()
    for(const k of ['car','hero'])if(!clear(data[k],k==='car'?1.17:.43))data[k]=spawn[k]
    this.speed=0;this.turn=0;this.rolling=0;this.stride=0;this.walking=0
    this.waypoint=null;this.route=null;this.auto=null;this.foot=null
    this.elapsed=0;this.lastRoute=-1;this.sinceSave=0
    this.bounce=0;this.cooldown=0;this.savedPos=point(this.focus.x,this.focus.z)
    this.follow={...data.hero}
    this.repath()
  }
  get focus(){return this.s.riding?this.s.car:this.s.hero}
  get goal(){return place(this.s.job?.to??this.waypoint)}
  get atShop(){return distance(this.focus,shop)<(this.s.riding?6.7:5.2)}
  get byWheel(){return !this.s.job&&distance(this.focus,ticket)<32}
  get canExit(){return Math.abs(this.speed)<4}
  get atGoal(){return this.goal&&distance(this.s.car,this.goal)<8.6}
  get canFinish(){return this.s.job&&this.s.riding&&this.atGoal&&Math.abs(this.speed)<=2.8}
  get nearCar(){return distance(this.s.hero,this.s.car)<5.35}
  get autoMoving(){return !!(this.auto||this.foot)}
  passenger(who){
    const s=this.s
    if(s.job?.who===who)return s.riding?s.car:this.follow
    return place(s.positions[who]).npc
  }
  closest(range=6.35){
    let best=range,id=null
    for(const f of friends){
      if(f.id===this.s.job?.who)continue
      const d=distance(this.focus,this.passenger(f.id))
      if(d<best){id=f.id;best=d}
    }
    return id
  }
  change(){this.save(this.s);this.sinceSave=0;this.savedPos=point(this.focus.x,this.focus.z)}
  repath(){
    this.lastRoute=this.elapsed
    this.route=this.goal?pathFrom(this.s.car,this.goal.id):null
  }
  cancelGuide(){this.foot=null;this.auto=null}
  halt(){this.speed=0;this.turn=0;this.walking=0;this.cancelGuide()}
  navigate(id){
    if(this.s.job||id!=null&&!place(id))return false
    this.cancelGuide()
    this.waypoint=id
    this.repath()
    return true
  }
  take(who){
    if(!accept(this.s,who))return false
    this.cancelGuide()
    this.follow={...place(this.s.positions[who]).npc,h:0}
    this.waypoint=null
    this.repath();this.change()
    return true
  }
  cancelJob(){
    if(!this.s.job)return
    this.s.job=null;this.cancelGuide();this.repath();this.change()
  }
  buy(id){
    if(!this.atShop||!this.canExit||!equip(this.s,id))return false
    this.change()
    return true
  }
  parkAtDealer(){
    if(this.s.job||!this.atShop||!this.canExit)return false
    this.halt()
    this.s.riding=false
    this.s.car={x:-7.74,z:18.15,h:1.07}
    this.s.hero={x:-9.86,z:14.49,h:2.545}
    this.repath();this.change()
    return true
  }
  finish(){
    const j=complete(this.s,this.speed)
    if(!j)return
    this.halt();this.repath();this.change()
    this.tell('fare',j)
    return j
  }
  board(){
    if(this.s.riding||!this.nearCar)return false
    this.halt();this.s.riding=true
    this.repath();this.change()
    this.tell('board')
    return true
  }
  leave(){
    if(!this.s.riding||!this.canExit)return false
    const car=this.s.car
    const closest=this.closest(17),p=closest!=null?this.passenger(closest):this.atShop?shop:null
    const start=p?bearing(car,p):car.h+half
    for(const r of [2.65,3.4,4.2])for(const off of [0,1,-1,2,-2,3,-3,4]){
      const pos=ahead(car,start+off*half/2,r)
      if(clear(pos,.5)&&validLine(car,pos,.43)){
        this.halt()
        this.s.riding=false
        this.s.hero={...pos,h:p?bearing(pos,p):car.h}
        this.follow={...car};this.change()
        this.tell('leave');return true
      }
    }
    this.tell('blocked')
    return false
  }
  recall(){
    const car=this.s.car,here=nearest(this.focus)
    const h=Math.abs(wrap(here.h-this.focus.h))>half?wrap(here.h+Math.PI):here.h
    this.halt()
    Object.assign(car,{x:here.x,z:here.z,h})
    this.repath();this.change();this.tell('recall')
  }
  walkTo(pos,action='',id=null){
    if(this.s.riding)return false
    const pts=walkLine(this.s.hero,pos)
    if(!pts.length){this.tell('blocked');return false}
    this.foot={pts,action,id}
    return true
  }
  guide(){
    if(this.autoMoving){this.cancelGuide();this.speed=0;return false}
    if(!this.s.riding){
      if(this.s.job||this.goal){
        if(this.nearCar){this.board();return this.guide()}
        return this.walkTo(this.s.car,'drive')
      }
      const id=this.closest(400)
      if(id!=null)return this.walkTo(this.passenger(id),'talk',id)
      return false
    }
    if(!this.goal)return false
    if(this.atGoal){this.speed=0;this.arrived();return true}
    const n=nearest(this.s.car)
    if(n.dist>5.5||!validLine(this.s.car,n,1.17))this.recall()
    this.repath()
    this.auto={path:this.route,s:0}
    this.speed=0
    return true
  }
  arrived(){
    this.halt()
    if(this.s.job){this.tell('stop',this.goal);return}
    const dest=this.goal
    this.waypoint=null;this.repath()
    this.tell('visit',dest)
  }
  autoDrive(dt){
    const a=this.auto,car=this.s.car,left=a.path.total-a.s
    const next=onPath(a.path,Math.min(a.path.total,a.s+Math.min(4,left*.7)))
    const delta=wrap(bearing(car,next)-car.h)
    car.h=wrap(car.h+clamp(delta,-dt*3.65,dt*3.65))
    this.turn=clamp(delta*1.75,-1,1)
    const max=Math.min(14.4,Math.sqrt(Math.max(0,left)*11),Math.abs(delta)>1.32?0:Math.abs(delta)>.55?6:18)
    this.speed=clamp(max,this.speed-17*dt,this.speed+8*dt)
    a.s=Math.min(a.path.total,a.s+dt*this.speed)
    const p=onPath(a.path,a.s)
    if(!clear(p,1.16)){this.halt();this.tell('blocked');return}
    car.x=p.x;car.z=p.z
    if(a.path.total-a.s<1.25)this.arrived()
  }
  drive(dt,input){
    const {car,build}=this.s
    if(this.auto){this.autoDrive(dt);return}
    const {speed,accel,brake}=stats(build.kit)
    const onStreet=nearest(car).dist<6.75
    const top=speed*(onStreet?1:.62)
    const axis=input.turn||0
    this.turn=mix(this.turn,axis,1-Math.exp(-10*dt))
    if(input.brake){
      if(this.speed>.3)this.speed=Math.max(0,this.speed-brake*dt)
      else this.speed=Math.max(-6.4,this.speed-accel*dt*.64)
    }else if(input.gas)this.speed+=dt*accel*(this.speed<0?2:1-.36*Math.max(0,this.speed)/top)
    else this.speed=stopped(this.speed,dt*(onStreet?4.9:7.5))
    if(this.speed>top)this.speed=Math.max(top,this.speed-dt*10)
    const v=Math.abs(this.speed)
    const rate=Math.min(1,v/2.8)*(2.08-.67*clamp(v/21,0,1))
    car.h=wrap(car.h+this.turn*rate*dt*Math.sign(this.speed))
    const dx=Math.sin(car.h)*this.speed*dt,dz=-Math.cos(car.h)*this.speed*dt
    if(v>.01){
      const ratio=step(car,dx,dz,1.16)
      if(ratio<1){
        if(v>3&&this.cooldown<=0){this.bounce=1;this.cooldown=1;this.tell('bump')}
        this.speed*=ratio?Math.pow(.16,dt):0
      }
    }
    if(this.goal&&this.atGoal&&Math.abs(this.speed)<2.75&&!this.s.job)this.arrived()
  }
  walk(dt,input,yaw){
    const hero=this.s.hero
    const x=input.x||0,y=input.y||0
    let intensity=Math.min(1,Math.hypot(x,y)),h=yaw+Math.atan2(x,-y)
    if(this.foot){
      const {pts,action,id}=this.foot,pt=pts[0],last=pts.length===1
      const tolerance=last?(action==='talk'?2.9:action==='drive'||action==='board'?2.3:action==='shop'?2.6:.48):.26
      if(distance(hero,pt)<tolerance){
        pts.shift()
        if(!last)return
        this.foot=null;this.walking=0
        if(action==='drive'){if(this.board())this.guide()}
        if(action==='board')this.board()
        if(action==='talk'||action==='shop'||action==='ride')this.tell(action,id)
        return
      }
      h=bearing(hero,pt);intensity=1
    }
    const speed=intensity*6.45
    this.walking=intensity
    if(intensity>.03){
      hero.h=wrap(hero.h+wrap(h-hero.h)*(1-Math.exp(-16*dt)))
      const moved=step(hero,Math.sin(h)*speed*dt,-Math.cos(h)*speed*dt,.43)
      if(!moved&&this.foot){this.cancelGuide();this.tell('blocked')}
      this.stride+=speed*dt*2.15*moved
    }
    if(this.s.job&&!this.s.riding){
      const d=distance(this.follow,hero),ang=bearing(this.follow,hero)
      if(d>1.85){
        const r=Math.min(d-1.85,dt*(d>5?9:6.85))
        this.follow.h=ang
        if(!step(this.follow,Math.sin(ang)*r,-Math.cos(ang)*r,.41)||d>11)Object.assign(this.follow,hero)
      }
    }
    for(const p of places){
      if(collect(this.s,p)){this.change();this.tell('shell',p)}
    }
  }
  tick(dt,input={},yaw=0){
    this.elapsed+=dt
    this.sinceSave+=dt
    this.bounce=Math.max(0,this.bounce-dt*4)
    this.cooldown-=dt
    if(this.autoMoving&&(input.x||input.y||input.gas||input.brake||input.turn))this.cancelGuide()
    if(this.s.riding){
      this.drive(dt,input)
      this.rolling+=this.speed*dt
      if(this.goal&&this.elapsed-this.lastRoute>.36)this.repath()
    }else this.walk(dt,input,yaw)
    for(const p of places)if(!this.s.visited.includes(p.id)&&distance(this.focus,p)<12){
      this.s.visited.push(p.id)
      this.change()
    }
    if(this.sinceSave>6&&distance(this.focus,this.savedPos)>2)this.change()
  }
}
