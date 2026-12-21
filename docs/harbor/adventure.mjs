import {orders} from './sundae.mjs'
import {place,reefs,edge,point,distance,ahead,bearing,wrap,mix,clamp,hill,onPath} from './island.mjs'

// The six commissions are independently playable. The lighthouse is a finale,
// never a prerequisite for driving, talking, boarding, or visiting the shop.
export const missions=[
  ['nest','恐龙蛋回家','dino','#278851',19,8,65,'步行寻宝','小恐龙找不到妈妈啦！找齐三颗花斑蛋，带宝宝们走回大窝。','小恐龙跟班'],
  ['rescue','小海豹救援','boat','#047fbc',14,11,85,'快艇救援','开船靠近三只小海豹，再把它们一起送回蓝色浮标。','自由航海'],
  ['rally','雪岭穿旗赛','snow','#5864cf',21,3,95,'驾驶挑战','开自己的车穿过所有金色旗门。按住油门，弯道可以自己转向。','雪花车漆'],
  ['flight','穿云小飞侠','plane','#eb5942',28,10,100,'飞机闯关','小飞机自己向前飞。推摇杆上下左右移动，钻过八个金色星环！','自由飞行'],
  ['chime','冰晶音乐会','note','#8654d1',25,9,70,'听音记忆','看冰晶亮起来，听完后按同样的顺序弹琴。记不清可以再听。','音乐喇叭'],
  ['photo','神奇摄影师','camera','#db6834',18,4,75,'风景摄影','拖动画面，找到长颈龙、大雪人和鲸鱼。等取景框变绿就拍照！','旅行相册'],
  ['lights','点亮星灯塔','spark','#6656c2',9,1,125,'星光庆典','送给每座岛一朵烟花。点亮灯塔，星光就会跟着你的车！','流星尾迹'],
  ['sundae','冰淇淋巡游','cone','#df447a',1,1,90,'流动小店','从面包小屋开车出发，给三位小伙伴做甜筒。按照图案从左到右选口味，最后递给他们！','甜筒车饰'],
  ['wash','小恐龙泡泡浴','soap','#087fab',16,8,80,'消防车出动','三只小恐龙滚了一身泥。开泡泡消防车去找它们，靠近后点吹泡泡，帮它们洗干净！','泡泡糖车漆']
].map(([id,name,icon,color,place,who,reward,type,intro,prize])=>({id,name,icon,color,place,who,reward,type,intro,prize}))
export const chapter=id=>missions.find(m=>m.id===id)
export const cards=missions.slice(0,6)
export const medals=s=>cards.filter(m=>s.book[m.id]?.stars).length
export const stars=s=>Object.values(s.book).reduce((sum,v)=>sum+v.stars,0)
export const unlocked=(s,id)=>!!chapter(id)&&(id!=='lights'||medals(s)===6)&&(id!=='wash'||s.vehicle==='bubble-rescue')
export const reward=(s,id)=>s.book[id]?Math.ceil(chapter(id).reward/2):chapter(id).reward
export const eggs=[point(-275,65),point(-241,91),point(-233,57)]
export const nest=point(-260,86)
export const washStops=[16,18,19].map(place)
export const bathTime=2.25
export const animals=['橙橙','豆沙','小青']
export const rescues=[point(-53,201),point(11,269),point(89,212),point(4,172)]
// Fly a continuous figure eight over the landmarks. Heights are above sea
// level, with a second clearance constraint for the rising mountain terrain.
export const tour=[9,2,4,19,18,16,21,25,24,8,28,29,26,14,0].map(place)
export const planeStart=point(279,-75)
export const rings=[[0,23],[-13,27],[-2,20],[12,26],[7,35],[-10,37],[1,29],[15,34]]
  .map(([x,y],i)=>({x:x+planeStart.x,y,z:1+i*33}))
export const keys=['红','黄','绿','蓝']
export const tones=[0xff5d74,0xffb717,0x12cc9b,0x3182fc]
export const shots=[
  {label:'长颈龙',x:-341,z:-73,y:10.9,eye:point(-332,-46),rise:4.6},
  {label:'大雪人',x:83,z:-313,y:10.2,eye:point(63,-293),rise:4.6},
  {label:'蓝鲸',x:417,z:10,y:3.85,eye:point(386,16),rise:3.92}
]
export function photoAnchor(index){
  const p=shots[index],e=p.eye
  const tx=p.x,ty=p.y+(index===2?0:hill(tx,p.z)),tz=p.z
  const x=e.x,z=e.z,y=hill(x,z)+p.rise
  return {x,y,z,yaw:bearing(e,p),tilt:Math.atan2(ty-y,distance(e,p)),tx,ty,tz}
}
function course(){
  const loop=[21,23,24,22,25,21],pts=[]
  let total=0
  for(let i=1;i<loop.length;i++){
    const a=loop[i-1],r=edge(a,loop[i])
    const section=r.from===a?r.pts:r.pts.slice().reverse()
    for(const p of section){
      const d=pts.length?distance(pts.at(-1),p):0
      if(!d&&pts.length)continue
      total+=d;pts.push({...p,s:total})
    }
  }
  return {pts,total}
}
export const circuit=course()
export const flags=Array.from({length:18},(_,i)=>({...onPath(circuit,(i+1)*circuit.total/18),s:(i+1)*circuit.total/18}))
export const totals={nest:4,rescue:4,rally:flags.length,flight:rings.length,chime:3,photo:3,lights:4,sundae:3,wash:washStops.length}
const countBits=n=>(n&1)+((n>>1)&1)+((n>>2)&1)
const valid=(n,limit)=>Number.isInteger(n)&&n>=0&&n<=limit?n:0
export function readBook(s){
  const book={}
  for(const {id}of missions){
    const b=s?.[id]
    if(!b||!valid(b.stars,3)||!valid(b.rounds,99999))continue
    book[id]={stars:b.stars,rounds:b.rounds,best:valid(b.best,9999999)}
  }
  if(medals({book})<6)delete book.lights
  return book
}
export function readMission(s,v){
  const q=s?.mission
  if(!q||v.job||!unlocked(v,q.id))return null
  const id=q.id,stage=valid(q.stage,totals[id]-1)
  const taken=valid(q.taken,id==='lights'?15:7)
  if(id==='nest'&&stage!==countBits(taken))return null
  if(id==='sundae'&&taken>orders(v)[stage].scoops.length)return null
  if(id==='lights'&&taken===15)return {id,stage:3,taken:7,elapsed:0,used:0,free:false,travel:false}
  if(id==='lights'&&stage!==countBits(taken)+(taken>>3))return null
  return {id,stage,taken,travel:q.travel===true,used:valid(q.used,1000),
    elapsed:Number.isFinite(q.elapsed)?clamp(q.elapsed,0,9999):0,
    free:!!v.book[id]&&['flight','rescue'].includes(id)&&q.free===true}
}
const pose=(p,h=0)=>({x:p.x,z:p.z,h})
const routeHeading=s=>onPath(circuit,s).h
const approach=(a,b,r)=>a+clamp(b-a,-r,r)
export class Adventure{
  constructor(j,notify=()=>{}){
    this.j=j;this.s=j.s;this.notify=notify
    this.reset()
    if(this.q){
      if(this.q.travel)j.navigate(this.info.place)
      else this.spawn(true)
    }
  }
  get q(){return this.s.mission}
  get info(){return chapter(this.q?.id)}
  get active(){return !!this.q&&!this.q.travel}
  get kind(){return this.active?this.q.id:''}
  get stage(){return this.q?.stage||0}
  get point(){
    if(this.kind==='nest'){
      if(this.stage===3)return nest
      let best,dist=Infinity
      for(let i=0;i<3;i++)if(!(this.q.taken&(1<<i))){
        const r=distance(eggs[i],this.s.hero)
        if(r<dist){dist=r;best=eggs[i]}
      }
      return best
    }
    if(this.kind==='rescue'&&!this.q.free)return rescues[this.stage]
    if(this.kind==='flight'&&!this.q.free)return rings[this.stage]
    if(this.kind==='rally')return flags[this.stage]
    if(this.kind==='sundae')return this.order.stop
    if(this.kind==='wash')return washStops[this.stage]
  }
  get order(){return this.stalls?.[this.stage]}
  get washing(){return this.kind==='wash'&&!this.j.goal&&distance(this.s.car,this.point)<8.6}
  get serving(){return this.kind==='sundae'&&!this.j.goal&&distance(this.s.car,this.point)<8.6}
  get focus(){return this.actor||this.j.focus}
  get isDriving(){return this.kind==='rally'||this.kind==='rescue'||this.kind==='sundae'||this.kind==='wash'}
  get available(){return !this.s.job&&!this.q}
  reset(){
    this.bath=0;this.tourIndex=-1;this.stalls=null;this.actor=null;this.velocity=0;this.lift=0;this.roll=0;this.assist=true
    this.flash=0;this.message='';this.timer=0;this.highlight=-1
    this.playback=null;this.echo=[];this.hits=[];this.pan=0;this.pitch=0;this.countdown=0
    this.away=0;this.steady=0;this.lastBurst=-1;this.fireworks=[];this.finale=0;this.wait=0
  }
  start(id,travel=false,free=false){
    if(!this.available||!unlocked(this.s,id))return false
    if(free&&(!this.s.book[id]||!['flight','rescue'].includes(id)))return false
    this.j.halt();this.j.navigate(null)
    this.s.mission={id,stage:0,taken:0,travel,free,used:0,elapsed:0}
    if(travel)this.j.navigate(this.info.place)
    else this.spawn()
    this.j.change()
    return true
  }
  arrive(){
    if(!this.q?.travel||distance(this.s.car,place(this.info.place))>9)return false
    this.q.travel=false;this.spawn();this.j.change()
    return true
  }
  spawn(resume=false){
    const {j,s,q}=this
    this.reset()
    j.halt();j.navigate(null)
    const p=place(this.info.place)
    if(!s.visited.includes(p.id))s.visited.push(p.id)
    if(q.id==='wash'){
      if(!resume)s.car=pose(p,bearing(p,washStops[1]))
      s.riding=true
      this.toBath()
      return
    }
    if(q.id==='sundae'){
      this.stalls=orders(s)
      if(!resume)s.car=pose(p)
      s.riding=true
      this.dispatch()
      if(!resume)s.car.h=onPath(j.route,2).h
      return
    }
    s.riding=false;s.car=pose(p);s.hero=pose(ahead(p,bearing(p,p.npc),3.77),bearing(p,p.npc))
    if(q.id==='nest'){
      s.car=pose(point(-250,71),1.18)
      s.hero=pose(point(-258,74),-.7)
      s.hero.h=bearing(s.hero,this.point)
    }else if(q.id==='rally'){
      s.riding=true
      this.onCourse()
    }else if(q.id==='rescue'){
      this.actor=pose(q.stage?rescues[q.stage-1]:point(0,174))
      this.actor.h=q.free?Math.PI:bearing(this.actor,this.point)
    }else if(q.id==='flight'){
      const prior=rings[q.stage-1]
      this.actor={...pose(prior||planeStart,Math.PI),y:prior?prior.y:hill(planeStart.x,planeStart.z)+1.09}
      if(q.free)Object.assign(this.actor,{z:9,y:61,h:-1.5})
    }else if(q.id==='chime'){
      this.listen()
    }else if(q.id==='photo'){
      this.frameShot()
    }
    j.follow={...s.hero}
  }
  toBath(){
    this.j.halt()
    this.j.navigate(distance(this.s.car,this.point)<8.6?null:this.point.id)
  }
  spray(){
    if(!this.washing||this.bath||!this.s.riding||!unlocked(this.s,'wash'))return false
    this.j.halt()
    this.bath=bathTime
    return true
  }
  wash(dt,input,yaw){
    if(this.bath>0){
      this.bath=Math.max(0,this.bath-dt)
      if(!this.bath){
        this.advance()
        if(this.kind==='wash')this.toBath()
      }
      return
    }
    if(this.washing)return
    this.j.tick(dt,input,yaw)
    // Stop gently at the little one even if the child holds the pedal down.
    if(distance(this.s.car,this.point)<8.6){
      this.j.halt()
      if(this.j.goal)this.j.navigate(null)
      this.j.change()
    }
  }
  dispatch(){
    this.j.halt()
    this.j.navigate(this.order.stop.id)
    if(this.j.atGoal)this.j.navigate(null)
  }
  scoop(n){
    if(!this.serving||this.q.taken>=this.order.scoops.length)return false
    if(n!==this.order.scoops[this.q.taken]){
      this.failSoft()
      return false
    }
    this.q.taken++
    this.j.change();this.notify('note',n)
    return true
  }
  serve(){
    if(!this.serving||this.q.taken!==this.order.scoops.length)return false
    this.q.taken=0
    this.advance()
    if(this.kind==='sundae')this.dispatch()
    return true
  }
  onCourse(){
    const s=this.stage?flags[this.stage-1].s:0
    this.progress=s
    this.s.car=pose(onPath(circuit,s),routeHeading(s+2))
    this.j.halt()
  }
  abandon(){
    if(!this.q)return
    this.j.halt();this.j.navigate(null)
    if(this.kind==='photo'){
      const p=place([18,24,29][Math.min(this.stage,2)])
      this.s.hero=pose(ahead(p,bearing(p,p.npc),3.6),bearing(p,p.npc))
      this.s.car=pose(p)
    }
    this.s.mission=null;this.reset();this.j.change()
  }
  status(text,time=1.35){
    this.message=text;this.timer=time
  }
  failSoft(){
    this.q.used=Math.min(1000,this.q.used+1)
  }
  advance(){
    const {q}=this
    if(!q||this.finale)return
    q.stage++
    if(q.stage===totals[q.id]){
      if(q.id==='lights'){q.stage--;this.finale=3.4;return}
      this.finish();return
    }
    this.j.change();this.notify('gate',q.stage)
  }
  finish(){
    const {q,s}=this
    if(!q||q.free||q.travel||q.id!=='lights'&&q.stage!==totals[q.id]||q.id==='lights'&&q.taken!==15)return
    const id=q.id,old=s.book[id]
    const pay=reward(s,id),time=Math.max(1,Math.round(q.elapsed*10))
    const target={rally:47,rescue:54,flight:32,nest:44}[id]
    const rating=q.used>3?1:q.used||q.elapsed>target?2:3
    const best=old?.best?Math.min(time,old.best):time
    const record=s.book[id]={rounds:Math.min(99999,(old?.rounds||0)+1),stars:Math.max(old?.stars||0,rating),best}
    s.coins+=pay
    if(id==='nest'&&!old)s.buddy=true
    if(id==='rally'&&!s.owned.includes('frost'))s.owned.push('frost')
    if(id==='sundae'&&!s.owned.includes('cone'))s.owned.push('cone')
    if(id==='wash'&&!s.owned.includes('foam'))s.owned.push('foam')
    if(id==='lights'&&!old)s.glow=true
    this.abandon()
    this.notify('award',{id,pay,rating,time,first:!old,record})
  }
  listen(){
    if(this.kind!=='chime')return
    const shift=(this.s.book.chime?.rounds||0)%4
    this.echo=[[0,2],[1,2,3],[0,3,2,1]][this.stage].map(k=>(k+shift)%4)
    this.hits=[]
    this.playback={i:0,remaining:.48};this.highlight=-1
  }
  press(i){
    if(this.kind!=='chime'||this.playback||this.wait>0||!Number.isInteger(i)||i<0||i>3)return
    this.notify('note',i);this.highlight=i;this.flash=.27
    if(i!==this.echo[this.hits.length]){
      this.failSoft();this.listen();this.status('再听一次，试试看！',.91)
      this.playback.remaining=1.1
      return
    }
    this.hits.push(i)
    if(this.hits.length===this.echo.length){
      this.status('对啦！',.71);this.wait=.66
    }
  }
  music(dt){
    const p=this.playback
    if(this.flash<=0)this.highlight=-1
    if(this.wait>0){
      this.wait-=dt
      if(this.wait<=0){this.advance();this.listen()}
    }else if(p){
      p.remaining-=dt
      if(p.remaining<=0){
        if(p.i===this.echo.length){this.playback=null;return}
        this.highlight=this.echo[p.i++];this.flash=.45;p.remaining=.706
        this.notify('note',this.highlight)
      }
    }
  }
  frameShot(){
    const p=shots[this.stage]
    this.pan=this.stage===1?-.531:.48
    this.pitch=this.stage===0?-.193:.17
    this.s.hero=pose(p.eye,bearing(p.eye,p))
  }
  aim(dx,dy){
    if(this.kind!=='photo')return
    this.pan=clamp(this.pan+dx,-1.17,1.17)
    this.pitch=clamp(this.pitch+dy,-.57,.57)
  }
  inFocus(aspect=1){
    return this.kind==='photo'&&Math.abs(this.pan)<Math.min(.21,.31*aspect)&&Math.abs(this.pitch)<.158
  }
  capture(aspect=1){
    if(!this.inFocus(aspect)){this.status('把目标移到圆圈里');return false}
    this.notify('photo',this.stage)
    this.advance()
    if(this.kind==='photo'){this.frameShot();this.status('拍到了！',.8)}
    return true
  }
  fire(i){
    if(this.kind!=='lights'||this.finale||this.flash>0||!Number.isInteger(i)||i<0||i>3)return
    if(this.q.taken&(1<<i))return
    this.q.taken|=1<<i;this.burst(i);this.flash=.28;this.advance()
  }
  burst(i){
    this.fireworks.push({i,time:this.q.elapsed})
    this.notify('burst',i)
  }
  guide(){
    if(!this.active)return
    if(this.kind==='wash'){if(!this.washing)this.j.guide();return}
    if(this.kind==='sundae'){if(!this.serving)this.j.guide();return}
    if(this.kind==='nest'){
      this.j.walkTo(this.point)
    }else if(this.kind==='rally'){
      this.onCourse()
      this.assist=true
    }else if(this.kind==='rescue'){
      this.actor.h=this.q.free?bearing(this.actor,point(0,166)):bearing(this.actor,this.point)
      this.assist=true
    }else if(this.kind==='flight'){
      if(this.q.free){
        if(this.tourIndex>=0)this.tourIndex=-1
        else{
          // Prefer the nearest sight in front of us over a U-turn.
          const cost=p=>distance(this.actor,p)+76*Math.abs(wrap(bearing(this.actor,p)-this.actor.h))
          let next=0
          for(let i=1;i<tour.length;i++)if(cost(tour[i])<cost(tour[next]))next=i
          this.tourIndex=next
        }
        return
      }
      this.steady=4.2
    }else if(this.kind==='photo'){
      this.pan=0;this.pitch=0
    }else if(this.kind==='chime')this.listen()
    if(!this.q.free)this.failSoft()
  }
  forage(dt,input,yaw){
    const {s,q,j}=this
    j.tick(dt,input,yaw)
    if(this.stage===3){
      if(distance(s.hero,nest)<2.63)this.advance()
      return
    }
    for(let i=0;i<eggs.length;i++){
      if(q.taken&(1<<i)||distance(s.hero,eggs[i])>2.34)continue
      q.taken|=1<<i
      this.status(animals[i]+'孵出来啦！')
      this.advance()
    }
  }
  race(dt,input){
    const {j,s}=this
    const last=this.stage?flags[this.stage-1].s:0,end=this.point.s
    let best=Infinity,seek=last
    for(let at=Math.max(0,last-6);at<end+.8;at+=1.1){
      const p=onPath(circuit,at),d=distance(p,s.car)
      if(d<best){best=d;seek=at}
    }
    this.progress=seek
    const lead=onPath(circuit,Math.min(circuit.total,end+1,seek+5.1+Math.abs(j.speed)*.294))
    const turn=wrap(bearing(s.car,lead)-s.car.h)
    const steer=this.assist&&!input.turn?clamp(2.18*turn,-1,1):input.turn
    if(this.assist&&!input.turn&&input.gas){
      // Smooth the two hairpins without ever pressing the pedal for the player.
      const top=Math.abs(turn)>.5?7.1:13.97
      if(j.speed>top)j.speed=approach(j.speed,top,dt*17)
    }
    j.tick(dt,{...input,turn:steer},0)
    if(distance(s.car,this.point)<5.51){
      this.status('穿过旗门！',.7)
      this.advance()
    }else if(best>11||Math.abs(turn)>2.32){
      this.away+=dt
      if(this.away>1.05)this.status('偏离赛道了，点「回正」',1)
    }else this.away=0
  }
  sail(dt,input){
    const a=this.actor,q=this.q,steer=input.turn||0
    const goal=this.point
    let turn=steer
    if(goal&&this.assist&&!steer&&input.gas){
      let h=bearing(a,goal),near=distance(a,goal)
      for(const r of reefs){
        const d=distance(a,r),delta=wrap(bearing(a,r)-h)
        if(d>=near||Math.abs(delta)>1.53)continue
        const angle=Math.asin(Math.min(1,(r.r+5)/d))
        if(Math.abs(delta)<angle){
          h=bearing(a,r)+(delta<0?1:-1)*(angle+.042)
          near=d
        }
      }
      turn=clamp(wrap(h-a.h)*1.35,-1,1)
    }
    this.roll=mix(this.roll,turn,1-Math.exp(-dt*6))
    a.h=wrap(a.h+this.roll*dt*1.87)
    const aim=goal&&Math.abs(wrap(bearing(a,goal)-a.h))>1.15&&this.assist?4:16.8
    this.velocity=approach(this.velocity,input.brake?-5:input.gas?aim:0,dt*(input.brake?17:10))
    const next=ahead(a,a.h,this.velocity*dt)
    for(const reef of reefs){
      const d=distance(next,reef),r=reef.r+2.1
      if(d>=r)continue
      const angle=bearing(reef,next)
      Object.assign(next,ahead(reef,angle,r))
      this.velocity*=.84
    }
    a.x=clamp(next.x,-167,167);a.z=clamp(next.z,167,326)
    if(Math.abs(a.x)>166||a.z<167.1||a.z>325.9)this.status('到海湾边啦，转个弯吧',1)
    if(goal&&distance(a,goal)<6.79){
      this.velocity=0;this.roll=0
      this.status('小海豹上船啦！',1.18);this.advance()
    }
  }
  fly(dt,input){
    const {actor:a,q}=this,x=input.x||0,y=input.y||0
    if(q.free){
      if(x||y)this.tourIndex=-1
      const target=tour[this.tourIndex]
      let steer=x,altitude=-y,cruise=24
      if(target){
        const angle=wrap(bearing(a,target)-a.h)
        steer=clamp(angle*1.73,-1,1)
        altitude=clamp((hill(target.x,target.z)+49-a.y)*.094,-.88,.88)
        cruise=Math.abs(angle)>.62?14:22
        if(distance(a,target)<34)this.tourIndex=(this.tourIndex+1)%tour.length
      }
      this.velocity=approach(this.velocity,cruise,dt*18)
      this.lift=mix(this.lift,altitude,1-Math.exp(-dt*5))
      this.roll=mix(this.roll,steer,1-Math.exp(-dt*4))
      a.h=wrap(a.h+dt*this.roll*1.29)
      const p=ahead(a,a.h,this.velocity*dt)
      a.x=clamp(p.x,-417,417);a.z=clamp(p.z,-386,344)
      if(a.x!==p.x||a.z!==p.z){a.h=bearing(a,point(0,0));this.status('回到群岛上空！')}
      a.y=clamp(a.y+this.lift*dt*11,Math.max(47,hill(a.x,a.z)+32),90)
      return
    }
    const g=this.point
    this.steady-=dt
    const approachRing=g.z-a.z
    const targetX=this.steady>0?clamp((a.x-g.x)*.235,-1,1):x
    const targetY=this.steady>0?clamp((a.y-g.y)*.318,-1,1):y
    this.roll=mix(this.roll,targetX,1-Math.exp(-dt*11))
    this.lift=mix(this.lift,-targetY,1-Math.exp(-dt*10))
    a.x=clamp(a.x-this.roll*dt*15.1,255,303)
    const takeoff=clamp((-a.z-17)/55,0,1)
    const glide=23-15.93*takeoff
    a.y=this.stage?clamp(a.y+this.lift*dt*11.7,13,45):glide
    const dist=Math.hypot(a.x-g.x,a.y-g.y)
    const miss=approachRing<6&&dist>5.03
    const target=miss?0:approachRing<13&&dist>6.2?6:14.5
    this.velocity=approach(this.velocity,target,dt*21)
    a.z=Math.min(g.z-(miss?4.4:0),a.z+this.velocity*dt)
    if(approachRing<.3&&dist<=5.03){
      this.status('漂亮！',.61);this.steady=0;this.advance()
    }else if(miss){
      this.status(Math.abs(a.x-g.x)>3?(a.x<g.x?'向左推摇杆':'向右推摇杆'):(a.y<g.y?'向上推摇杆':'向下推摇杆'),.44)
    }
  }
  tick(dt,input={},yaw=0){
    const q=this.q
    if(!this.active)return
    q.elapsed+=dt
    this.timer-=dt;this.flash-=dt
    if(this.kind==='wash')this.wash(dt,input,yaw)
    else if(this.kind==='sundae'){
      if(!this.serving)this.j.tick(dt,input,yaw)
    }else if(this.kind==='nest')this.forage(dt,input,yaw)
    else if(this.kind==='rally')this.race(dt,input)
    else if(this.kind==='rescue')this.sail(dt,input)
    else if(this.kind==='flight')this.fly(dt,input)
    else if(this.kind==='chime')this.music(dt)
    else if(this.kind==='photo')this.aim(-(input.x||0)*dt,(input.y||0)*dt)
    else if(this.kind==='lights'&&this.finale>0){
      this.finale-=dt
      const n=Math.floor(this.finale*3)
      if(this.lastBurst!==n){this.lastBurst=n;this.burst(n%4)}
      if(this.finale<=0)this.finish()
    }
  }
}
