// A windowless run of the exact V2 kart, opponent and course code shipped
// to the browser. This file and its stubs are outside the web root.
import assert from 'node:assert/strict'
globalThis.window=globalThis
globalThis.screen={width:844,height:390}
globalThis.location={search:'?quality=mid'}
globalThis.addEventListener=()=>{}
globalThis.document={documentElement:{classList:{add(){}}},createElementNS:()=>({style:{}})}

// Exercise the shipped kart implementation and actual Three.js classes,
// without initializing the DOM, renderer, family session or prize system.
import {readFileSync} from 'node:fs'
import {bind} from '../docs/ice/entry.mjs'
const assets=new URL('../docs/assets/',import.meta.url)
const src=readFileSync(new URL('index-Cam3Integrated.js',assets),'utf8')
function part(begin,end){
  const a=src.indexOf(begin),b=src.indexOf(end,a+begin.length)
  assert.ok(a>=0&&b>a&&src.lastIndexOf(begin)===a,'bad engine boundary '+begin)
  return src.slice(a,b)
}
const engine=[
  part('import{$n as e,','import{a as Ct,').replaceAll('from"./','from"'+assets.href),
  part('function qs(e,t,n,r){let i=n.length-1','_buildRoad(){')+part('_buildCheckpoints(){this.checkpoints=', 'function Zs('),
  part('var mu={kids:',',wu=`')+';',
  'var '+part('Wu={INTRO:', 'function Ku('),
  part('var qu=class{constructor(', ',Ju=1.609344')+';',
  part('function Nm(','function Pm('),
  'export {Xs as Track,Gu as Race,Wu as Phase,qu as WrongWay,gu as profile,vu as tuning,Nm as collide,yu as Kart,St as pilots,_t as quality}'
].join('\n')
const api=await import('data:text/javascript;base64,'+Buffer.from(engine).toString('base64'))
bind(api)
const {Kart,pilots}=api
const {SnowTrack,angle,clamp,ICE}=await import('../docs/ice/course.mjs')
const {Expedition,idle,formatTime}=await import('../docs/ice/race.mjs')
const {Scene,Group}=await import('../docs/ice/three.mjs')

const track=new SnowTrack(),dt=1/60
const gas={...idle,throttle:1}

function race(mode='kids',idx=1){
  const scene=new Scene()
  const field=[pilots[idx],...pilots.filter((_,i)=>i!==idx)]
  const cars=field.map((ch,index)=>new Kart(scene,ch,{
    mode,index,isPlayer:index===0,course:track.course,model:{group:new Group()}
  }))
  const events={}
  const run=new Expedition(track,cars,mode,key=>{events[key]=(events[key]??0)+1})
  return {run,k:run.player,events}
}

assert.equal(track.sections.length,10)
assert.equal(track.course.laps,2)
assert.ok(track.length>1780&&track.length<1840)
let high=-Infinity,low=Infinity,climb=0,gradeMax=0,gradeMin=0
const bends=[]
for(let i=0;i<track.n;i++){
  const y=track.getPos(i).y,f=track.getTangent(i),prev=track.getTangent(i-1)
  high=Math.max(high,y);low=Math.min(low,y)
  climb+=Math.max(0,y-track.getPos(i-1).y)
  const grade=f.y/Math.hypot(f.x,f.z)
  gradeMax=Math.max(gradeMax,grade);gradeMin=Math.min(gradeMin,grade)
  const delta=angle(Math.atan2(f.x,f.z)-Math.atan2(prev.x,prev.z))
  if(!bends.length||Math.sign(delta)!==Math.sign(bends.at(-1)))bends.push(0)
  bends[bends.length-1]+=delta
}
assert.ok(high-low>64&&climb>88)
assert.ok(gradeMax>.18&&gradeMax<.25&&gradeMin<-.18&&gradeMin>-.25)
assert.ok(bends.filter(b=>Math.abs(b)>Math.PI/10).length>=14)
assert.equal(track.kind[track.at(7)],ICE)
assert.ok(track.course.surfaceLateral[ICE]<track.course.surfaceLateral[0])
assert.deepEqual(track.getPos(0),track.getPos(track.n))
assert.equal(formatTime(59.9999),'01:00.00')
const [base,lip]=track.ramp
assert.equal(track.rampRise(base,0),0)
assert.ok(track.rampRise(lip-.1,0)>2.38)
assert.equal(track.rampRise(lip-.1,7),0)
for(let i=0;i<track.n;i++){
  const pos=track.pointAt(i,0),segment=track.sectionAt(i)
  assert.ok(segment&&track.width[i]>=9)
  assert.ok(Math.abs(track.getUp(i).dot(track.getTangent(i)))<1e-5)
  assert.ok(track.getPos(i).distanceTo(track.getPos(i+1))<1)
  const hit=track.surfaceAt(pos,i)
  assert.ok(Number.isFinite(hit.y)&&hit.normal.y>.85)
  assert.ok(Math.abs(hit.y-pos.y-track.y(i,0))<.09,'Surface mismatch at '+i)
}

// A new driver can wait on the grid, reverse, cross the stripe back and forth,
// or use rescue without being credited a lap or consuming a star.
{
  const {k,run,events}=race('normal')
  for(let i=0;i<180;i++)run.step(dt,gas)
  assert.equal(k.speed,0)
  for(let i=0;i<118;i++)run.step(dt,gas)
  assert.ok(k.meters>2)
  for(let i=0;i<600&&k.meters>-5;i++)run.step(dt,{...idle,brake:1})
  assert.ok(k.meters<0,JSON.stringify([k.meters,k.speed,k.lap,run.resets]))
  assert.equal(k.lap,0)
  run.restartPosition()
  assert.equal(run.resets,1)
  assert.equal(events.respawn,1)
  assert.equal(k.drifting,false)
  assert.ok(k.forward.dot(track.getTangent(k.trackIndex))>.99)
  for(let i=0;i<88;i++)run.step(dt,gas)
  assert.ok(k.meters>0)
  assert.equal(k.lap,0)
  assert.equal(events.lap,undefined)
  assert.equal(run.stars,0)
}

// Deterministic driver input on an unobstructed plane. The actual course
// (including the bridge, airborne jump and real contacts) is tested below.
for(const hz of [60,120])for(const mode of ['kids','normal']){
  const init=()=>{
    const {k}=race(mode)
    k.position.set(0,0,0);k.yaw=0;k.speed=23
    const floor={kind:[0],course:{},getTangent:()=>k.forward,getRight:()=>k.right,
      surfaceAt:()=>({loc:{index:0,lat:0,width:100},normal:track.getUp(0),y:0}),progress:()=>0}
    return {k,floor,drive:(seconds,steer,brake=0,throttle=1)=>{
      for(let i=0;i<Math.round(seconds*hz);i++)
        k.update(1/hz,{...gas,steer,brake,throttle},floor)
    }}
  }
  for(const [duration,steer,speed] of [[.08,0,23],[.36,.9,23],[.1,.85,5]]){
    const {k,drive}=init()
    k.speed=speed;drive(duration,steer,1);drive(.1,steer)
    assert.equal(k.drifting,false)
  }
  {
    const {k,drive}=init()
    drive(.16,.85);drive(.08,.85,0,0);drive(.12,.85)
    assert.equal(k.drifting,false,'old gas gesture')
    drive(.1,.85,1);drive(.05,.85)
    assert.ok(k.grounded&&k.vy===0&&k.drifting)
    drive(.94,.77)
    assert.equal(k.driftTier,1)
    drive(2.3,.77)
    assert.equal(k.driftTier,mode==='kids'?1:3)
    drive(.55,0)
    assert.ok(!k.drifting&&k.justBoosted&&k.boostTime>0)
    assert.equal(k.profile.topKph,mode==='kids'?112:180)
    drive(6,0)
    assert.ok(k.speed*3.6<=k.profile.topKph+.0001)
  }
  {
    const {k,drive}=init()
    drive(.1,-.9,1);drive(.7,-.9)
    assert.ok(k.drifting)
    const dir=k.driftDir
    drive(.5,.9)
    if(mode==='normal')assert.ok(k.drifting&&k.driftDir===-dir&&k.driftTier===0)
    else assert.equal(k.drifting,false)
  }
  {
    const {k,drive,floor}=init()
    drive(.1,-.8,1);drive(1.05,-.8)
    assert.ok(k.drifting&&k.driftTier>0)
    floor.getRight=()=>k.forward
    const surface=floor.surfaceAt()
    surface.loc.lat=104
    floor.surfaceAt=()=>surface
    drive(1/hz,-.8)
    assert.ok(!k.drifting&&!k.justBoosted&&!k.boostTime,'wall cancels charge')
  }
}

// Approach the bridge with the actual kart controller. Keeping to the
// passing side or braking must change the outcome. A stopped car must not
// keep Santa trapped in the lane. Mirror the same cases for the second lap.
function cross(lap,choice){
  const {run,k,events}=race('normal')
  for(let i=0;i<185;i++)run.step(dt,idle)
  const sign=lap===0?1:-1
  const lane=choice==='side'?-sign*8.1:0
  const i=k.trackIndex=k.lastIndex=track.index(track.crossing-126)
  k.placeAt(track.pointAt(i,lane),track.getTangent(i))
  k.position.y+=track.y(i,lane)
  k.groundY=k.position.y;k.grounded=true;k.speed=31
  k.lap=lap;k.meters=track.meters(i)+lap*track.length
  k.progressTotal=k.meters/track.length
  const s=run.sleigh
  let struck=0,passed=false,before=false,after=false
  for(let frame=0;frame<60*12;frame++){
    const gap=track.crossing-track.meters(k.trackIndex)
    const goal=track.pointAt(k.trackIndex+Math.round((7+Math.abs(k.speed)*.49)/track.step),lane).sub(k.position)
    const steer=clamp(angle(k.yaw-Math.atan2(goal.x,goal.z))*3.1,-1,1)
    const yieldNow=choice==='wait'&&s.active&&s.elapsed<1.54
    const previous=k.speed
    run.step(dt,yieldNow?{...idle,steer,brake:k.speed>3?1:0}:{...gas,steer})
    if(k.powderTime>0)struck=Math.max(struck,previous-k.speed)
    if(s.active){
      assert.equal(s.sign,sign)
      assert.ok(Number.isFinite(s.height+s.x)&&s.height>0)
      if(sign*s.x< -16)before=true
      if(sign*s.x>16)after=true
    }
    if(gap< -8)passed=true
    if(passed&&after)break
  }
  assert.ok(before&&after&&passed)
  assert.equal(events.sleigh,1)
  assert.equal(s.outcome,choice==='center'?'snow':'clear')
  assert.equal(events.sleighWind||0,choice==='center'?1:0)
  assert.equal(events.sleighClear||0,choice==='center'?0:1)
  assert.equal(k.spinTime,0)
  assert.ok(choice==='center'?struck>3:struck===0)
  assert.equal(run.resets,0)
}
for(const lap of [0,1])for(const path of ['center','side','wait'])cross(lap,path)

function drive(mode,idx,hz,assist){
  const {run,k,events}=race(mode,idx)
  const locations=new Set()
  let maxAir=0
  for(let step=0;step<225*hz&&!k.finished;step++){
    let cmd=gas
    if(assist){
      const i=k.trackIndex
      const target=track.pointAt(i+Math.round((7+k.speed*.51)/track.step),0).sub(k.position)
      const diff=angle(k.yaw-Math.atan2(target.x,target.z))
      cmd={...gas,steer:clamp(diff*3.06-track.curvature[i]*k.speed*.19,-1,1),item:!!k.item}
    }
    run.step(1/hz,cmd)
    assert.ok(k.speed*3.6<=k.profile.topKph+.001,'speed cap '+k.speed*3.6)
    const pos=k.position
    assert.ok(Number.isFinite(pos.x+pos.y+pos.z+k.speed+k.meters+k.yaw))
    maxAir=Math.max(maxAir,pos.y-(k.groundY??pos.y))
    locations.add(track.sectionAt(k.trackIndex).id)
  }
  assert.equal(locations.size,10)
  assert.equal(k.finished,true)
  assert.equal(k.lap,2)
  assert.equal(k.lapTimes.length,2)
  assert.equal(events.finish,1)
  assert.equal(events.raceOver,1)
  assert.equal(events.go,1)
  assert.equal(events.lap,1)
  assert.equal(events.tone,32)
  assert.equal(events.land,2)
  assert.equal(events.sleigh,2)
  assert.equal((events.sleighWind||0)+(events.sleighClear||0),2)
  assert.equal(k.jumpCount,2)
  assert.ok(maxAir>2&&maxAir<10)
  assert.ok(k.finalRank>=1&&k.finalRank<=8)
  assert.equal(run.resets,0)
  assert.ok(run.stars>=1&&run.stars<=6)
  if(assist){
    assert.ok(run.used>8)
    assert.equal(run.stars,6)
    assert.ok(run.padsHit>0)
  }
  const end=run.race.raceTime
  for(let i=0;i<20;i++)run.step(dt,gas)
  assert.equal(run.race.raceTime,end)
  assert.equal(events.finish,1)
  console.log([k.name,mode,hz,assist?'steered':'throttle',formatTime(end),k.finalRank,run.stars+' stars',k.jumpCount+' jumps'].join('  '))
  return end
}
const mobile=drive('kids',1,60,false)
const pc=drive('kids',1,120,false)
assert.ok(Math.abs(mobile-pc)<1)
drive('kids',1,60,true)
for(const hz of [60,120])drive('normal',1,hz,true)
if(process.argv.includes('--fleet'))for(let idx=0;idx<pilots.length;idx++){
  if(idx===1)continue
  for(const hz of [60,120]){
    drive('kids',idx,hz,false)
    drive('normal',idx,hz,true)
  }
}
console.log('PASS  hill grades, bends, sleigh, yielding, 10 sections, track mesh, timer, reverse crossings, recovery, drift, full races')
