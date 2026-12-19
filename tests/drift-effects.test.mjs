// node --test tests/drift-effects.test.mjs
// Tests real V2 transforms and the vertex buffers without booting a page.
import assert from 'node:assert/strict'
import test from 'node:test'
import {G as Group, zn as Scene, dr as Vector3} from '../docs/assets/BufferGeometryUtils-B1nfbDRm.js'
import {createDriftEffects, onTires, surfaceFor, TireSound} from '../docs/assets/drift-effects.mjs'

function fixture(vehicle = 'kart', low = false, id = 'aurora') {
  const scene = new Scene(), group = new Group(), body = new Group()
  const position = group.position, wheels = []
  group.name = vehicle
  scene.add(group)
  group.add(body)
  for (let dir of [-1,1]) {
    const pivot = new Group()
    if (vehicle === 'fragCarCommon') continue
    if (vehicle === 'birthday-star-6') {
      pivot.name = dir > 0 ? 'wheel_rl_pivot' : 'wheel_rr_pivot'
      pivot.position.set(dir*.94,.398,-1.44)
    } else {
      if (vehicle === 'moto' && dir < 0) continue
      pivot.position.set(vehicle === 'moto' ? 0 : dir*1.07,.4,-.82)
      wheels.push({pivot, steer:false})
    }
    body.add(pivot)
  }
  const car = {model:{group,body,wheels,wheelRadius:.39}, position, trackIndex:0,
    charge:0, profile:{id:'kids',driftLateralMax:5.5}, speed:24, lateral:2,
    forward:new Vector3(0,0,1), drifting:true, grounded:true, driftDir:1,
    visualYaw:0, driftTier:1, airTime:0, vy:0}
  const h = (x,z) => .18*z + .07*x
  const normal = new Vector3(-.07,1,-.18).normalize()
  const track = {course:{id}, kind:[0], surfaceAt(p){return {y:h(p.x,p.z), normal}}}
  const audio = {ready:false}
  const fx = createDriftEffects(scene,track,audio,low)
  const update = (z,dt=1/60) => {
    position.z = z
    position.y = car.groundY = h(0,z)
    fx.player(car,dt)
    fx.update(dt)
  }
  const lines = scene.getObjectByName('Drift · tracks'), fog = scene.getObjectByName('Drift · smoke')
  return {fx, car, scene, lines, fog, update, h, track}
}

test('Real rear positions follow road grade and bank, including baked wheels',()=>{
  for(const [vehicle,n,span,back] of [['kart',2,1.07,.82],['moto',1,0,.82],
    ['birthday-star-6',2,.94,1.44],['fragCarCommon',2,1.03,.89]]) {
    const {fx,lines,update,h} = fixture(vehicle)
    update(0)
    update(.8,1/30)
    const data=fx.snapshot()
    assert.equal(data.wheels,n)
    assert.equal(data.segments,n)
    assert(data.smoke>0)
    assert(Math.abs(Math.abs(data.mark.ax)-span)<1e-5)
    assert(Math.abs(data.mark.az+back)<1e-5)
    const p=lines.geometry.attributes.position
    for(let i=0;i<4*n;i++){
      assert(Math.abs(p.getY(i) - h(p.getX(i),p.getZ(i)) - .029)<1e-5,vehicle)
    }
  }
})

test('Drift detection tolerates surface sampling gaps but rejects jumps and spins',()=>{
  const {car}=fixture()
  car.groundY=0
  car.grounded=false
  car.position.y=.005
  car.airTime=.035
  car.vy=-.1
  assert(onTires(car))
  for(const state of [{vy:6},{airTime:.27},{groundY:-2},{speed:2},{finished:true},
    {drifting:false},{spinTime:.5}]) assert(!onTires({...car,...state}))
})

test('A reset, a real jump and a teleport cannot join unrelated tyre contact points',()=>{
  const {fx,car,update,lines,fog}=fixture()
  update(0);update(.6)
  const first=fx.snapshot()
  car.grounded=false;car.vy=6
  update(1.2)
  assert(!fx.snapshot().active)
  car.grounded=true;car.vy=0
  update(1.8)
  assert.equal(fx.stats.segments,first.segments)
  update(88)
  assert.equal(fx.stats.segments,first.segments)
  update(88.7)
  assert.equal(fx.stats.segments,first.segments+2)
  fx.reset()
  assert(!lines.visible&&!fog.visible)
  assert.equal(fx.snapshot().live,0)
  assert.equal(fx.stats.smoke,0)
  update(310)
  assert.equal(fx.stats.segments,0)
})

test('No wheel contact on straights, no repeated draws after fade; storage is bounded',()=>{
  for(const low of [true,false]) {
    const {fx,car,update,lines,fog,scene}=fixture('kart',low)
    car.drifting=false
    update(0);update(.6)
    assert(!fx.stats.smoke&&!fx.stats.segments&&!lines.visible&&!fog.visible)
    car.drifting=true
    for(let i=0;i<1200;i++){
      const yaw=.12*Math.sin(i*.014)
      car.model.group.rotation.y=car.visualYaw=yaw
      update(.8*i,1/30)
    }
    const snap=fx.snapshot()
    assert(snap.segments>1900&&snap.live>0&&snap.live<=(low?352:512))
    assert(snap.partsActive>0&&snap.partsActive<=(low?60:108))
    assert.equal(scene.children.length,3)
    for(const mesh of [lines,fog]) {
      assert(mesh.visible)
      assert(mesh.geometry.drawRange.count<=mesh.geometry.index.count)
      for(const attr of Object.values(mesh.geometry.attributes)) assert(attr.array.every(Number.isFinite))
    }
    car.drifting=false
    for(let i=0;i<30;i++)update(1000+i,1/30)
    assert(lines.visible&&!fog.visible)
    for(let i=0;i<85;i++)fx.update(1/30)
    assert.equal(fx.snapshot().live,0)
    assert(!lines.visible&&!fog.visible)
    const version=lines.geometry.attributes.position.version
    fx.update(1/30)
    assert.equal(lines.geometry.attributes.position.version,version)
  }
})

test('Soft surfaces and timber use their own contact profiles',()=>{
  const {car,track}=fixture()
  for(const [id,names] of [['aurora',['snow','ice','ice','wood','snow']],
    ['beach',['sand','sand','wood','wood','sand']],['viejo',['road']],['expreso',['road']]]){
    track.course.id=id
    names.forEach((name,index)=>{
      track.kind[0]=index
      assert.equal(surfaceFor(track,car).name,name)
    })
  }
})

test('One tyre voice follows slip, softens on snow and releases both channels on mute',()=>{
  const {car,track} = fixture()
  let nodes = 0
  const param = () => ({
    value:0,
    setValueAtTime(v) { this.value = v },
    setTargetAtTime(v) { this.value = v }
  })
  const node = () => {
    nodes++
    return {connect:n=>n, start(){}, gain:param(), Q:param(), frequency:param()}
  }
  const ctx = {currentTime:0, sampleRate:24000,
    createBuffer:(_,size)=>({getChannelData:()=>new Float32Array(size)}),
    createBufferSource:node, createGain:node, createOscillator:node, createBiquadFilter:node}
  const audio = {ctx, master:node(), enabled:true, muted:false}
  const voice = new TireSound(audio)
  const count = nodes
  const powder=surfaceFor(track,car)
  track.course.id='viejo'
  const road=surfaceFor(track,car)
  voice.slide(road,.45,17,0)
  ctx.currentTime=.5
  voice.slide(road,.45,17,0)
  const low = voice.squeal.gain.value
  ctx.currentTime=1
  voice.slide(road,.94,29,2)
  const high = voice.squeal.gain.value
  assert(high>low && voice.target.active)
  ctx.currentTime=1.5
  voice.slide(powder,.94,29,2)
  assert(voice.squeal.gain.value>0 && voice.squeal.gain.value<high)
  audio.muted=true
  voice.slide(powder,.94,29,2)
  assert(!voice.target.active && voice.squeal.gain.value===0 && voice.gain.gain.value===0)
  audio.muted=false
  for(let i=0;i<100;i++){
    ctx.currentTime+=.05
    voice.slide(road,.72,25,1)
    voice.stop()
  }
  assert.equal(nodes,count)
  assert(!voice.target.active && voice.squeal.gain.value===0 && voice.gain.gain.value===0)
})
