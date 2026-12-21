import {test} from 'node:test'
import assert from 'node:assert/strict'
import {places,place,shop,roads,distance,nearest,pathFrom,onPath,roadDistance,point,startCar,ticket,wheel,rideLength,gondola,hill} from '../docs/harbor/island.mjs'
import {clear} from '../docs/harbor/layout.mjs'
import {fresh,offer,fare,friends,parts,accept,equip,collect,complete,loadProfile,saveProfile,decode} from '../docs/harbor/town.mjs'
import {Journey,walkLine} from '../docs/harbor/journey.mjs'

test('each street has a continuous, unobstructed centre and both approaches to every stop are reachable',()=>{
  for(const r of roads)for(const p of r.pts)assert.ok(clear(p,1.5))
  for(const p of places)for(const end of [p.shell,p.npc]){
    assert.ok(clear(end,1.2))
    assert.ok(walkLine(p,end).length)
  }
})
test('drive all 380 directed routes at 60 Hz, including the bridges and tunnel',()=>{
  assert.equal(places.length,20)
  assert.equal(roads.length,54)
  for(const a of places)for(const b of places)if(a!==b){
    const events=[],s=fresh()
    s.riding=true;s.car={x:a.x,z:a.z,h:3}
    const j=new Journey(s,(...e)=>events.push(e))
    j.navigate(b.id);j.guide()
    let t=0
    while(j.auto&&t++<(a.id<16&&b.id<16?3000:5100))j.tick(1/60)
    assert.ok(distance(j.focus,b)<1.5,[a.name,b.name,t,...events].join(' '))
    assert.equal(j.speed,0)
    assert.ok(events.some(e=>e[0]==='visit'))
  }
})
test('walk from the initial street to each NPC, all 20 souvenirs and the dealership',()=>{
  for(const dest of [...places.flatMap(p=>[p.npc,p.shell]),shop]){
    const j=new Journey(fresh())
    assert.ok(j.walkTo(dest))
    for(let i=0;i<6000&&j.foot;i++)j.tick(1/60)
    assert.ok(distance(j.focus,dest)<.6,JSON.stringify({pos:j.focus,dest}))
  }
})
test('ride, reload en route, stop and pay exactly once, then change paint at 4S',()=>{
  const storage=new Map(),db={getItem:key=>storage.get(key),setItem:(k,v)=>storage.set(k,v)}
  const j=new Journey(fresh(),undefined,s=>saveProfile(db,s))
  assert.equal(j.closest(),0)
  assert.ok(j.take(0))
  assert.equal(j.take(1),false)
  assert.equal(j.goal.id,4)
  assert.ok(j.board())
  assert.equal(j.finish(),undefined)
  j.guide()
  for(let i=0;i<380;i++)j.tick(1/60)
  const s=loadProfile(db),v=new Journey(s)
  assert.ok(s.riding&&s.job&&s.job.who===0)
  const reward=fare(s)
  assert.ok(v.guide())
  for(let i=0;i<1300&&v.auto;i++)v.tick(1/60)
  assert.ok(v.canFinish)
  assert.equal(v.finish().reward,reward)
  assert.equal(v.finish(),undefined)
  assert.equal(s.coins,reward)
  assert.equal(s.positions[0],4)
  assert.equal(s.trips,1)
  assert.equal(v.buy('lagoon'),false)
  v.navigate(0);v.guide()
  for(let i=0;i<1300&&v.auto;i++)v.tick(1/60)
  assert.ok(v.leave()&&v.walkTo(shop))
  for(let i=0;i<600&&v.foot;i++)v.tick(1/60)
  assert.ok(v.buy('lagoon'))
  assert.ok(v.buy('cherry')&&v.buy('lagoon'))
  assert.equal(s.coins,reward-20)
  assert.equal(s.build.paint,'lagoon')
  assert.equal(v.buy('turbo'),false)
  assert.equal(v.buy('pearl'),false)
  saveProfile(db,s)
  assert.equal(loadProfile(db).build.paint,'lagoon')
})
test('manual controls override guidance, moving car cannot eject or collect coins',()=>{
  const s=fresh(),j=new Journey(s)
  j.take(0);j.board();j.guide()
  for(let i=0;i<180;i++)j.tick(1/60)
  assert.equal(j.leave(),false)
  assert.equal(collect(s,place(0)),false)
  j.tick(1/60,{turn:1})
  assert.equal(j.auto,null)
  j.halt();assert.ok(j.leave())
  assert.ok(s.job)
  assert.ok(j.board())
  j.cancelJob()
  assert.equal(s.job,null)
  assert.equal(s.coins,0)
})
test('destinations remain unique and payable for 1,000 subsequent dispatches',()=>{
  const s=fresh()
  for(let i=0;i<1000;i++){
    const who=(i*7)%friends.length
    s.riding=false;Object.assign(s.hero,place(s.positions[who]).npc)
    assert.ok(accept(s,who)&&!s.positions.includes(s.job.to))
    s.riding=true;Object.assign(s.car,place(s.job.to))
    assert.equal(complete(s,3),false)
    assert.ok(complete(s,0))
    assert.equal(new Set(s.positions).size,friends.length)
  }
})
test('souvenirs are unique, unlock pearl paint once and survive bad or disabled storage',()=>{
  const s=fresh()
  for(const p of places){
    Object.assign(s.hero,p.shell)
    assert.ok(collect(s,p))
    assert.equal(collect(s,p),false)
    if(s.shells.length===11)assert.equal(s.coins,110)
    assert.equal(s.owned.includes('pearl'),s.shells.length>=11)
  }
  assert.equal(s.coins,200)
  assert.ok(equip(s,'pearl'))
  assert.equal(decode(s).build.paint,'pearl')
  const corrupt=decode({...s,positions:[],shells:[8,8,999],coins:-3,build:{paint:'stock'},job:{who:20,to:50}})
  assert.deepEqual(corrupt.shells,[8])
  assert.equal(corrupt.coins,0)
  assert.equal(corrupt.job,null)
  assert.equal(corrupt.build.paint,'cherry')
  assert.equal(saveProfile(null,s),false)
  assert.deepEqual(loadProfile(null),fresh())
})

test('walking to the Ferris wheel after the first fare does not lose a car, ticket or payment',()=>{
  const s=fresh(),events=[],j=new Journey(s,(k,id)=>events.push(k))
  assert.ok(j.take(0));j.board();j.guide()
  for(let i=0;i<1600&&j.auto;i++)j.tick(1/60)
  assert.equal(j.finish().reward,45)
  assert.ok(j.byWheel&&j.leave())
  assert.ok(j.walkTo(ticket,'ride'))
  for(let i=0;i<900&&j.foot;i++)j.tick(1/60)
  assert.ok(events.includes('ride'))
  const a=gondola(0),b=gondola(rideLength/2),c=gondola(rideLength)
  assert.ok(distance(a,c)<.001&&Math.abs(a.y-c.y)<.001)
  assert.ok(Math.abs(b.y-a.y-26)<.001)
  assert.ok(b.y>hill(wheel.x,wheel.z)+28)
  assert.ok(j.byWheel&&!s.riding&&s.coins===45)
  assert.ok(j.walkTo(s.car,'board'))
  for(let i=0;i<790&&j.foot;i++)j.tick(1/60)
  assert.ok(s.riding&&s.coins===45)
})
test('boardwalk reaches the water but keeps the player out of the sea',()=>{
  const s=fresh(),j=new Journey(s)
  Object.assign(s.hero,place(14))
  assert.ok(j.walkTo(point(0,156)))
  for(let i=0;i<980&&j.foot;i++)j.tick(1/60)
  assert.ok(j.focus.z>155&&clear(j.focus))
  for(let i=0;i<300;i++)j.tick(1/60,{x:0,y:1})
  assert.ok(j.focus.z<157&&clear(j.focus))
  assert.ok(!clear(point(4,152)))
})
test('4S parks a modified car at the door and keeps the driver within reach',()=>{
  const s=fresh()
  Object.assign(s.hero,shop);s.coins=65
  const j=new Journey(s)
  assert.ok(j.parkAtDealer())
  assert.ok(j.buy('boost'))
  assert.equal(s.coins,10)
  assert.ok(j.nearCar&&j.board())
  j.tick(1/60,{gas:true})
  assert.ok(j.speed>7.5/60)
  assert.ok(clear(s.car,1.16))
})
test('all friends can pick up a new assignment after any delivery',()=>{
  for(let who=0;who<friends.length;who++){
    const s=fresh(),j=new Journey(s)
    Object.assign(s.hero,j.passenger(who))
    assert.equal(j.closest(),who)
    assert.ok(j.take(who))
    const q=place(s.positions[who])
    Object.assign(s.car,{x:q.x,z:q.z})
    assert.ok(j.guide())
    for(let i=0;i<3600&&j.autoMoving;i++)j.tick(1/60)
    assert.ok(j.canFinish)
    assert.ok(j.finish()&&s.trips===1)
    assert.ok(j.leave())
    assert.ok(j.walkTo(j.passenger(who),'talk',who))
    for(let i=0;i<720&&j.foot;i++)j.tick(1/60)
    assert.ok(j.take(who))
  }
})
