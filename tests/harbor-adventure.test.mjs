import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fresh,decode,equip,accept,fleet,friends,garageList,switchCar,syncGarage} from '../docs/harbor/town.mjs'
import {Journey} from '../docs/harbor/journey.mjs'
import {Adventure,cards,missions,tour,medals,stars,unlocked,readBook} from '../docs/harbor/adventure.mjs'
import {orders} from '../docs/harbor/sundae.mjs'
import {place,distance,hill,reefs} from '../docs/harbor/island.mjs'
import {clear} from '../docs/harbor/layout.mjs'

const dt=1/60
function play(state=fresh()){
  let latest,adv
  const history=[]
  function notify(k,p){
    history.push([k,p])
    if(k==='visit')adv.arrive()
  }
  const j=new Journey(state,notify,s=>{latest=JSON.stringify(s)})
  adv=new Adventure(j,notify)
  return {s:state,j,a:adv,history,reload:()=>play(decode(JSON.parse(latest)))}
}
const record=()=>({stars:3,rounds:1,best:261})
function full(){
  const s=fresh()
  for(const m of cards)s.book[m.id]=record()
  return s
}
function reach(j,until){
  for(let i=0;i<5700&&!until();i++)j.tick(dt)
  assert.ok(until(),'did not arrive')
}

test('an eight-friend save keeps the fare, shells, red vehicle build and its original parts',()=>{
  const s=fresh()
  s.owned.push('rocket','lagoon')
  const legacy={version:1,positions:s.positions.slice(0,8),job:{who:1,to:19},coins:41,
    trips:17,owned:s.owned,shells:[0,1,2,4,6,8,9,10,12,14,15],build:{paint:'lagoon',tail:'rocket'}}
  const now=decode(legacy)
  assert.equal(now.positions.length,friends.length)
  assert.equal(new Set(now.positions).size,friends.length)
  assert.ok(!now.positions.includes(19))
  assert.deepEqual(now.job,legacy.job)
  assert.ok(now.owned.includes('pearl'))
  assert.equal(now.build.tail,'rocket')
  assert.equal(now.build.paint,'lagoon')
  assert.equal(now.coins,41)
  assert.deepEqual(decode(now),now)
})

test('only owned cars are selectable, each build survives a reload, parts are not billed twice',()=>{
  const s=fresh(),cars=garageList(fleet.map(v=>v.id))
  assert.equal(cars.length,9)
  assert.deepEqual(garageList(['scholar','moto','unknown','moto']).map(c=>c.id),['red','moto'])
  syncGarage(s,cars,'monster-truck')
  assert.equal(s.vehicle,'monster-truck')
  s.coins=300
  for(const car of cars){
    assert.ok(switchCar(s,car.id,cars))
    assert.strictEqual(s.build,s.builds[car.id])
    for(const item of ['lagoon','aqua','wing','turbo'])assert.ok(equip(s,item))
    assert.equal(s.coins,110)
  }
  assert.ok(switchCar(s,'tiger-kart',cars))
  assert.ok(equip(s,'lemon'))
  assert.equal(s.coins,90)
  const loaded=decode(s)
  syncGarage(loaded,cars,'monster-truck')
  assert.equal(loaded.vehicle,'tiger-kart')
  assert.equal(loaded.build.paint,'lemon')
  syncGarage(loaded,cars,'moto')
  assert.equal(loaded.build.paint,'lagoon')
  assert.equal(loaded.build.kit,'turbo')
  syncGarage(loaded,garageList([]),'moto')
  assert.equal(loaded.vehicle,'red')
  assert.equal(switchCar(loaded,'moto',garageList([])),false)
  assert.equal(switchCar(loaded,'__proto__',cars),false)
})

test('a ride, a mission, and a dealer switch cannot overwrite one another',()=>{
  const {s,j,a}=play(),cars=garageList(['turtle'])
  assert.ok(j.take(0))
  assert.ok(!a.start('flight')&&!switchCar(s,'turtle',cars))
  assert.equal(decode({...s,mission:{id:'rescue'}}).mission,null)
  j.cancelJob()
  assert.ok(a.start('photo'))
  assert.ok(!accept(s,0)&&!switchCar(s,'turtle',cars)&&!a.start('chime'))
  assert.ok(!a.capture())
  assert.ok(!s.coins)
  a.abandon()
  assert.equal(s.mission,null)
  assert.ok(clear(s.car,1.16)&&clear(s.hero,.43)&&j.nearCar)
})

test('all missions support driving to the start, stopping en route, resuming and returning to town',()=>{
  for(const m of missions){
    const v=play(full())
    if(m.id==='wash')syncGarage(v.s,garageList(['bubble-rescue']),'bubble-rescue')
    assert.ok(v.a.start(m.id,true))
    assert.equal(v.j.goal.id,m.place)
    assert.ok(v.j.guide())
    for(let i=0;i<177;i++)v.j.tick(dt)
    v.j.halt();v.j.change()
    const {j,a,s}=v.reload()
    assert.equal(j.goal.id,m.place)
    assert.ok(j.guide())
    reach(j,()=>a.active)
    assert.equal(a.kind,m.id)
    assert.ok(s.visited.includes(m.place))
    a.abandon()
    assert.equal(s.coins,0)
    assert.ok(clear(s.car,1.16)&&clear(s.hero,.43))
    j.navigate(0)
    assert.ok(j.guide())
    reach(j,()=>!j.goal)
    assert.ok(distance(s.car,place(0))<1.6)
  }
})

test('invalid or premature unlocks, forged equipment and impossible partial progress are rejected',()=>{
  const invalid={version:1,owned:['pearl','frost','cone'],build:{paint:'frost',tail:'cone'},glow:true,buddy:true,
    book:{lights:record(),rally:{...record(),stars:4},sundae:{...record(),rounds:0}},mission:{id:'lights'}}
  const s=decode(invalid)
  assert.deepEqual(s.book,{})
  assert.ok(!s.mission&&!s.glow&&!s.buddy)
  for(const id of ['pearl','frost','cone'])assert.ok(!s.owned.includes(id)&&!equip(s,id))
  for(const mission of [{id:'constructor'},{id:'nest',stage:2,taken:1},{id:'sundae',stage:0,taken:3}]){
    assert.equal(decode({...invalid,mission}).mission,null)
  }
  assert.deepEqual(readBook(null),{})
  const {a}=play(s)
  assert.ok(!a.start('lights')&&!a.start('flight',false,true)&&!a.start('rescue',false,true))
})

function playToEnd(a){
  let last=-1
  for(let i=0;i<6000&&a.active;i++){
    if(a.kind==='nest'&&!a.j.foot||a.kind==='flight'&&last!==a.stage){
      last=a.stage;a.guide()
    }
    if(a.kind==='chime'&&!a.playback&&a.wait<=0)a.press(a.echo[a.hits.length])
    if(a.kind==='photo'){a.guide();assert.ok(a.capture())}
    if(a.kind==='lights')a.fire(a.stage)
    if(a.kind==='rescue'){
      for(const r of reefs)assert.ok(distance(r,a.actor)>=r.r+2.09)
    }
    a.tick(dt,{gas:a.isDriving})
  }
  assert.equal(a.q,null)
}

test('six different badges unlock a single final celebration, correctly rewarded even after a reload',()=>{
  const {s,a,history}=play()
  let sum=0
  for(const [n,m]of cards.entries()){
    assert.equal(medals(s),n)
    assert.equal(unlocked(s,'lights'),false)
    assert.ok(a.start(m.id))
    playToEnd(a)
    assert.equal(s.book[m.id].rounds,1)
    sum+=m.reward
    assert.equal(s.coins,sum+s.shells.length*10)
    assert.ok(s.book[m.id].stars>=1)
    assert.ok(s.book[m.id].best>0)
    assert.ok(clear(s.car,1.16))
  }
  assert.ok(s.buddy&&s.owned.includes('frost'))
  assert.ok(stars(s)>=6&&medals(s)===6&&unlocked(s,'lights'))
  assert.equal(history.filter(([k])=>k==='photo').length,3)
  assert.ok(a.start('lights'))
  const before=s.coins
  for(const i of [2,3,0,1]){
    const was=a.stage
    a.fire(i);a.fire(i)
    assert.equal(a.stage,Math.min(was+1,3))
    for(let k=0;k<23;k++)a.tick(dt)
  }
  assert.equal(s.coins,before)
  const resumed=play(decode(JSON.parse(JSON.stringify(s))))
  assert.equal(resumed.a.stage,3)
  playToEnd(resumed.a)
  assert.ok(resumed.s.glow)
  assert.equal(resumed.s.coins,before+125)
  assert.equal(resumed.history.filter(([k])=>k==='award').length,1)
  assert.equal(decode(resumed.s).mission,null)
  resumed.a.finish()
  assert.equal(resumed.s.coins,before+125)
})

test('resuming each chapter from a mid-mission checkpoint cannot double the prize',()=>{
  for(const m of cards){
    const v=play()
    assert.ok(v.a.start(m.id))
    for(let i=0;i<1500&&!v.a.stage;i++){
      if(m.id==='nest'&&!v.j.foot)v.a.guide()
      if(m.id==='chime'&&!v.a.playback)v.a.press(v.a.echo[v.a.hits.length])
      if(m.id==='photo'){v.a.guide();v.a.capture()}
      v.a.tick(dt,{gas:v.a.isDriving})
    }
    assert.equal(v.a.stage,1,m.id)
    const {s,a,history}=v.reload()
    assert.equal(a.kind,m.id)
    assert.equal(a.stage,1)
    playToEnd(a)
    assert.equal(history.filter(([k])=>k==='award').length,1)
    assert.equal(s.coins,m.reward+s.shells.length*10)
    const best=s.book[m.id].best,rank=s.book[m.id].stars
    assert.ok(a.start(m.id))
    playToEnd(a)
    assert.equal(s.coins,m.reward+Math.ceil(m.reward/2)+s.shells.length*10)
    assert.equal(s.book[m.id].rounds,2)
    assert.ok(s.book[m.id].best<=best&&s.book[m.id].stars>=rank)
  }
})

test('driving, braking, recovery and both steering settings work before the first race gate',()=>{
  for(const kit of ['eco','boost','turbo']){
    const {a,j,s}=play()
    s.build.kit=kit
    a.start('rally')
    a.assist=false
    const before={...s.car}
    for(let i=0;i<60;i++)a.tick(dt,{gas:true,turn:.4})
    assert.ok(distance(before,s.car)>2&&Math.abs(before.h-s.car.h)>.01)
    const v=j.speed
    a.tick(dt,{brake:true})
    assert.ok(j.speed<v)
    a.guide()
    assert.equal(j.speed,0)
    assert.ok(a.assist)
    playToEnd(a)
    assert.ok(s.book.rally)
  }
})

test('manual flight waits for missed gates, all 15 landmarks can be toured and manual input takes over',()=>{
  const {a,s}=play()
  assert.ok(a.start('flight'))
  for(let i=0;i<720;i++)a.tick(dt)
  assert.equal(a.stage,1)
  const hold={...a.actor}
  for(let i=0;i<70;i++)a.tick(dt)
  assert.equal(a.actor.z,hold.z)
  for(let i=0;i<3600&&a.active;i++){
    const {x,y}=a.actor,target=a.point
    const axis=d=>Math.abs(d)<1?0:Math.sign(d)
    a.tick(dt,{x:axis(x-target.x),y:axis(y-target.y)})
  }
  assert.equal(a.q,null)
  const before=s.coins
  a.start('flight',false,true)
  a.guide()
  const sights=new Set()
  for(let i=0;i<6360;i++){
    a.tick(dt);sights.add(a.tourIndex)
    assert.ok(a.actor.y>=hill(a.actor.x,a.actor.z)+32-.001)
  }
  assert.equal(sights.size,tour.length)
  a.tick(dt,{x:1})
  assert.equal(a.tourIndex,-1)
  a.abandon()
  assert.equal(s.coins,before)
})

test('a moving boat neither clips a reef nor escapes the bay, and free sailing cannot pay a fee',()=>{
  const {a,s}=play(full())
  assert.ok(a.start('rescue',false,true))
  for(let i=0;i<7200;i++){
    a.tick(dt,{gas:true,turn:(i%510)<94?.68:0})
    assert.ok(Math.abs(a.actor.x)<=167&&a.actor.z>=167&&a.actor.z<=326)
    for(const reef of reefs)assert.ok(distance(a.actor,reef)>=reef.r+2.09)
  }
  assert.equal(s.coins,0)
  assert.equal(a.stage,0)
  a.abandon()
  assert.equal(s.book.rescue.rounds,1)
})

test('the ice cream route follows the actual NPCs, remembers scoops and unlocks a usable car part',()=>{
  let v=play()
  assert.ok(!equip(v.s,'cone'))
  assert.ok(v.a.start('sundae'))
  assert.equal(v.a.scoop(0),false)
  assert.equal(v.a.serve(),false)
  const first=orders(v.s)
  for(const [k,{who,stop,scoops}]of first.entries()){
    assert.equal(v.s.positions[who],stop.id)
    v.a.guide()
    for(let i=0;i<5800&&!v.a.serving;i++)v.a.tick(dt)
    assert.ok(v.a.serving)
    assert.ok(!v.a.scoop((scoops[0]+1)%4))
    assert.equal(v.a.q.taken,0)
    assert.equal(v.a.serve(),false)
    for(const [n,i]of scoops.entries()){
      assert.ok(v.a.scoop(i))
      if(!n){v=v.reload();assert.ok(v.a.serving&&v.a.q.taken===1)}
    }
    assert.equal(v.a.stage,k)
    assert.ok(v.a.serve())
    assert.ok(!v.a.serve())
  }
  assert.equal(v.s.coins,90)
  assert.equal(v.s.trips,0)
  assert.equal(medals(v.s),0)
  assert.ok(!unlocked(v.s,'lights')&&equip(v.s,'cone'))
  assert.equal(decode(v.s).build.tail,'cone')
  assert.notDeepEqual(orders(v.s),first)
  for(let i=1;i<=24;i++){
    v.s.book.sundae.rounds=i
    assert.equal(new Set(orders(v.s).map(o=>o.who)).size,3)
  }
})
