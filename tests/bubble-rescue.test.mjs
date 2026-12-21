// Offline contracts for the shipped car, purchase path, shared garage and
// island activity. No game credentials, browser storage or network access.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {buildPatch,eventsFromTx,readLocalSave,writeLocalSave} from '../docs/r5/r5-family-sync.mjs'
import {fresh,decode,syncGarage,garageList,equip,switchCar} from '../docs/harbor/town.mjs'
import {Journey} from '../docs/harbor/journey.mjs'
import {Adventure,unlocked,medals} from '../docs/harbor/adventure.mjs'

const id='bubble-rescue'
const bundle=readFileSync(new URL('../docs/assets/index-Cam3Integrated.js',import.meta.url),'utf8')
function chunk(a,b){
  const start=bundle.indexOf(a),end=bundle.indexOf(b,start+a.length)
  assert.ok(start>=0&&end>start)
  return bundle.slice(start,end)
}
function garage(balance){
  const s={coins:balance,current:'red',owned:{},tx:[]}
  const ctx=vm.createContext({
    BIRTHDAY_ID:'birthday-star-6',birthdayOwned:false,_o:()=>s,
    vo(){},So(){},wo(kind,amount,reason,balance,syncEventId){
      s.tx.push({id:'tx_bubble_trial_001',kind,amount,reason,balance,syncEventId})
    }
  })
  vm.runInContext('const '+chunk('df=Object.freeze([','function vf(')+';globalThis.spec=hf("bubble-rescue")',ctx)
  vm.runInContext(chunk('function Ao(','function No('),ctx)
  return {s,ctx}
}
test('one real catalog entry, 2800 coins, race eligibility follows ownership',()=>{
  const {s,ctx:c}=garage(2799)
  assert.equal(c.spec.unlock.price,2800)
  assert.equal(c.spec.unlock.type,'coins')
  assert.equal(c.spec.name,'泡泡消防车')
  assert.equal(c.gf(id),true)
  assert.equal(c._f(id,s),false)
  assert.equal(c.Mo(id,{drivable:true}),false)
  assert.equal(c.Ao(id,c.spec.unlock.price).reason,'not-enough-coins')
  assert.equal(s.coins,2799)
  assert.equal(s.tx.length,0)
  assert.ok(chunk('jp=Object.freeze([',']),Mp=').includes('"'+id+'"'))
  s.coins++
  assert.equal(c.Ao(id,c.spec.unlock.price).ok,true)
  assert.equal(c._f(id,s),true)
  assert.equal(c.Mo(id,{drivable:c.gf(id)}),true)
  assert.equal(s.current,id)
  assert.equal(c.Ao(id,2800).reason,'already-owned')
  assert.equal(s.tx.length,1)
  assert.equal(s.tx[0].syncEventId,'purchase:'+id)
  assert.equal(s.coins,0)
})
test('save adapter retains the car and posts a single normal purchase event',()=>{
  const {s,ctx}=garage(3300)
  ctx.Ao(id,2800);ctx.Mo(id,{drivable:true})
  const local={...s,coins:{coins:s.coins},current:{vehicle:s.current}}
  const patch=buildPatch(local),events=eventsFromTx(local.tx)
  assert.equal(events.length,1)
  assert.equal(events[0].coin_delta,-2800)
  assert.equal(events[0].kind,'purchase')
  assert.equal(patch.current_vehicle,id)
  const map=new Map()
  const storage={setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k)??null,removeItem:k=>map.delete(k)}
  writeLocalSave(storage,{...patch,coins_balance:500})
  const back=readLocalSave(storage)
  assert.equal(back.owned[id].price,2800)
  assert.equal(back.current.vehicle,id)
  assert.equal(back.coins.coins,500)
  assert.equal(ctx._f(id,back),true)
})
function start(s=fresh()){
  const j=new Journey(s),a=new Adventure(j)
  return {s,j,a}
}
function drive(a){
  a.guide()
  for(let i=0;i<60*56&&!a.washing;i++)a.tick(1/60)
  assert.ok(a.washing)
}
function bath(a){
  assert.equal(a.spray(),true)
  assert.equal(a.spray(),false)
  for(let i=0;i<140;i++)a.tick(1/60,{gas:true})
}
function trial(){
  const s=fresh()
  syncGarage(s,garageList([id]),id)
  const v=start(s)
  assert.ok(v.a.start('wash'))
  return v
}
test('the bath is optional and car-specific, even after a save is restored',()=>{
  const {a,s}=start()
  assert.equal(unlocked(s,'wash'),false)
  assert.ok(!a.start('wash'))
  assert.ok(!equip(s,'foam'))
  const v=trial()
  assert.equal(v.a.spray(),true)
  assert.equal(switchCar(v.s,'red',garageList([id])),false)
  const persisted=decode(v.s)
  syncGarage(persisted,garageList([]),id)
  assert.equal(persisted.vehicle,'red')
  assert.equal(persisted.mission,null)
  assert.equal(persisted.coins,0)
  assert.ok(!decode({...s,owned:['foam']}).owned.includes('foam'))
})
test('washing is location gated, can resume, and pays only on the third clean pet',()=>{
  let {s,j,a}=trial()
  assert.equal(a.washing,true)
  bath(a)
  assert.equal(a.stage,1)
  assert.equal(a.spray(),false)
  assert.equal(s.coins,0)
  drive(a);bath(a)
  assert.equal(a.stage,2)
  assert.equal(s.coins,0)
  ;({s,j,a}=start(decode(JSON.parse(JSON.stringify(s)))))
  assert.equal(a.stage,2)
  assert.equal(j.goal.id,19)
  drive(a);bath(a)
  assert.equal(a.active,false)
  assert.equal(a.spray(),false)
  a.finish()
  assert.equal(s.coins,80)
  assert.equal(medals(s),0)
  assert.equal(s.book.wash.rounds,1)
  assert.equal(equip(s,'foam'),true)
  assert.equal(s.coins,80)
  const saved=decode(s)
  assert.equal(saved.builds[id].paint,'foam')
  assert.equal(saved.builds.red.paint,'cherry')
  assert.ok(a.start('wash'))
  bath(a);drive(a);bath(a);drive(a);bath(a)
  assert.equal(s.coins,120)
  assert.equal(s.owned.filter(k=>k==='foam').length,1)
  assert.equal(s.book.wash.rounds,2)
})

test('four rolling joints, sealed paint and isolated, bounded soap batches',async()=>{
  globalThis.window=globalThis
  globalThis.screen={width:844,height:390}
  globalThis.location={search:'?quality=mid'}
  globalThis.addEventListener=()=>{}
  globalThis.document={documentElement:{classList:{add(){}}},createElementNS:()=>({style:{}})}
  const {buildRescue,rescueSeat}=await import('../docs/assets/bubble-rescue.mjs')
  const T=await import('../docs/ice/three.mjs')
  const {root,attach}=buildRescue()
  const clone=root.clone(true),bounds=new T.Box3().setFromObject(root,true)
  const a=attach(root),b=attach(clone)
  assert.equal(root.getObjectByName('DriverMount').scale.x,rescueSeat[2])
  assert.notEqual(root.getObjectByName('Equipment').material,root.getObjectByName('RescuePaint').material)
  assert.ok(bounds.min.y>-.01&&bounds.min.y<.01)
  assert.ok(bounds.max.y<2.78)
  assert.ok(bounds.equals(new T.Box3().setFromObject(root,true)))
  for(const code of ['FL','FR','RL','RR']){
    const spin=root.getObjectByName('Wheel_'+code)
    assert.equal(spin.parent.name,(code[0]==='F'?'Steer_':'Axle_')+code)
    assert.ok(Math.abs(spin.parent.position.y-spin.userData.radius)<.001)
  }
  assert.notEqual(a.tank.material,b.tank.material)
  const attr=a.trail.geometry.attributes
  let draw=0,triangles=0,active=0
  root.traverse(o=>{if(o.isMesh){draw++;triangles+=o.geometry.index.count/3}})
  assert.ok(draw<=10&&triangles<32000)
  for(let i=0;i<360;i++){
    if(i%4===0)a.burst()
    a.update(1/60,{speed:44,steer:.83,drift:true,boost:true})
    active=Math.max(active,a.trail.geometry.drawRange.count/6)
  }
  assert.ok(active>7&&active<=14)
  assert.ok(attr.bubble.array.every(Number.isFinite))
  assert.ok(a.tank.material.uniforms.tilt.value>.1)
  assert.equal(b.tank.material.uniforms.tilt.value,0)
  assert.equal(b.trail.visible,false)
})
