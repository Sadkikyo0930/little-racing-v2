import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bank,bridges,clamp,coastline,ground,hill,nearest} from '../docs/harbor/island.mjs'
import {blocked,blocks,clear,gates,lifts,outcrops,ribWay} from '../docs/harbor/layout.mjs'
import {decode,equip,fleet,fresh,garageList,looks,part,switchCar} from '../docs/harbor/town.mjs'

test('the three gates and six fossil arches leave both driving lanes open',()=>{
  assert.equal(gates.length,3)
  assert.equal(ribWay.length,6)
  for(const [x,z,yaw] of [...gates,...ribWay]){
    assert.ok(nearest({x,z}).dist<.15)
    for(const d of [-3.5,0,3.5]){
      const p={x:x+d*Math.cos(yaw),z:z-d*Math.sin(yaw)}
      assert.ok(clear(p,1.37),JSON.stringify(p))
    }
  }
  assert.ok(outcrops.length>0)
  for(const p of outcrops)assert.ok(nearest(p).dist>=p.r+10)
  for(const [x,z] of lifts)assert.ok(blocked({x,z},.8,true))
  const pylons=blocks.filter(b=>b.cameraOnly)
  assert.equal(pylons.length,4*bridges.length)
  for(const p of pylons){
    assert.ok(blocked(p,.3,true))
    assert.ok(!blocked(p,.3)?.cameraOnly)
  }
})

test('the navigation chart and surf share the coastline, including dry hills and submerged depths',()=>{
  const raster=coastline()
  assert.equal(coastline(),raster)
  const {w,h,b}=raster
  assert.equal(b.length,w*h*4)
  let wet=0,dry=0
  for(let j=0;j<h;j+=7)for(let i=0;i<w;i+=7){
    const x=(i+.5)/w*888-444,z=(j+.5)/h*748-398
    if(z>151)continue // coral reefs south of the road network
    const d=bank(x,z)
    assert.equal(b[(j*w+i)*4],Math.round(255*clamp((6-d)/42,0,1)))
    if(d<=-2){assert.equal(ground(x,z),-1.48);wet++}
    if(d>=5){assert.equal(ground(x,z),hill(x,z));dry++}
  }
  assert.ok(wet>50&&dry>50)
})

test('each car has a matching paint, rim and tail. Recommendations never spend or bypass ownership',()=>{
  const ids=fleet.map(v=>v.id)
  assert.deepEqual(Object.keys(looks).sort(),ids.slice().sort())
  const s=fresh(),garage=garageList(ids)
  assert.equal(switchCar(s,'tiger-kart',garageList([])),false)
  s.coins=1000
  const paid=new Set(s.owned)
  let left=s.coins
  for(const id of ids){
    assert.ok(switchCar(s,id,garage))
    const [name,...choices]=looks[id]
    assert.ok(name)
    assert.deepEqual(choices.map(k=>part(k).tab),['paint','wheel','tail'])
    assert.equal(s.coins,left)
    for(const key of choices){
      if(!paid.has(key)){left-=part(key).cost;paid.add(key)}
      equip(s,key)
      assert.equal(s.build[part(key).tab],key)
      assert.equal(equip(s,key),false)
      assert.equal(s.coins,left)
    }
    assert.equal(equip(s,'foam'),false)
  }
  const saved=decode(JSON.parse(JSON.stringify(s)))
  for(const id of ids){
    assert.ok(switchCar(saved,id,garage))
    assert.deepEqual([saved.build.paint,saved.build.wheel,saved.build.tail],looks[id].slice(1))
    assert.equal(saved.build.kit,'eco')
  }
  assert.equal(saved.coins,left)
})
