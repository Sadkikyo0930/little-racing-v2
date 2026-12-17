// A windowless run of the exact V2 kart, opponent and course code shipped
// to the browser. This file and its stubs are outside the web root.
import assert from 'node:assert/strict'
globalThis.window=globalThis
globalThis.screen={width:844,height:390}
globalThis.location={search:'?quality=mid'}
globalThis.addEventListener=()=>{}
globalThis.document={documentElement:{classList:{add(){}}},createElementNS:()=>({style:{}})}

const {SnowTrack,angle,clamp,ICE}=await import('../build/course.js')
const {Expedition,idle,formatTime}=await import('../build/race.js')
const {Kart,pilots}=await import('../build/v2/engine.js')
const {Scene,Group}=await import('../build/three.js')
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
assert.ok(track.length>1500&&track.length<1530)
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
  for(let i=0;i<135;i++)run.step(dt,gas)
  assert.ok(k.meters>2)
  for(let i=0;i<420;i++)run.step(dt,{...idle,brake:1})
  assert.ok(k.meters<0,JSON.stringify([k.meters,k.speed,k.lap,run.resets]))
  assert.equal(k.lap,0)
  run.restartPosition()
  assert.equal(run.resets,1)
  assert.equal(events.respawn,1)
  assert.equal(k.drifting,false)
  assert.ok(k.forward.dot(track.getTangent(k.trackIndex))>.99)
  for(let i=0;i<194;i++)run.step(dt,gas)
  assert.ok(k.meters>0)
  assert.equal(k.lap,0)
  assert.equal(events.lap,undefined)
  assert.equal(run.stars,0)
}

// The regular V2 hop remains short. Releasing a charged drift gives mini-turbo.
{
  const {k,run,events}=race('normal')
  for(let i=0;i<265;i++)run.step(dt,gas)
  const command={...gas,steer:.265,drift:true}
  run.step(dt,{...command,driftPressed:true})
  assert.ok(k.vy>0)
  for(let i=0;i<75;i++)run.step(dt,{...command,steer:i>2?.075:.265})
  assert.ok(events.drift&&run.driftTime>1)
  run.step(dt,gas)
  assert.ok(events.driftBoost&&k.boostTime>0)
}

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
  assert.equal(events.go,1)
  assert.equal(events.lap,1)
  assert.equal(events.tone,32)
  assert.equal(events.land,2)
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
console.log('PASS  10 sections, track mesh, timer, reverse crossings, recovery, drift, full races')
