import * as T from './three.mjs'
import { SnowTrack, wrap } from './course.mjs'
import { Weather } from './weather.mjs'
import { texture, Scenery } from './modeling.mjs'
import { buildRibbon } from './ribbon.mjs'
import { villageKit, populate } from './village.mjs'
import { glaciers } from './glacier.mjs'
import { skyWhale } from './whale.mjs'
import { SleighShow } from './sleigh.mjs'

// Small studio reflection probe for the original metallic karts. No extra network
// requests or per-frame scene copies. The renderer prefilters this texture once.
let probe
export function lightProbe(){
  if(probe)return probe
  const pixels=new Uint8Array(128*64*4)
  for(let y=0;y<64;y++)for(let x=0;x<128;x++){
    const sky=y>32,band=y>28&&y<35
    const lit=(x>29&&x<41||x>74&&x<100)&&y>38&&y<54
    const rgb=lit?[255,255,250]:band?[33,55,95]:sky?[110,155,218]:[166,192,230]
    pixels.set([...rgb,255],4*(y*128+x))
  }
  probe=new T.DataTexture(pixels,128,64)
  probe.mapping=303
  probe.colorSpace=T.SRGBColorSpace
  probe.needsUpdate=true
  return probe
}

const breathe=()=>new Promise(done=>setTimeout(done,0))
export class World {
  static async load(tier){
    const tex={}
    await Promise.all(['groom','snow','crystal','lake','sky','boost','star'].map(async key=>{
      tex[key]=await texture(key,!['boost','star'].includes(key))
    }))
    const map=new World()
    const scene=map.scene=new T.Scene(),track=map.track=new SnowTrack()
    const weather=map.weather=new Weather(scene,tex.sky,tier)
    const set=new Scenery(scene,weather.mat)
    map.assets=tex
    map.actors=[]
    buildRibbon(scene,track,weather,tex,set)
    await breathe()
    const kit=villageKit()
    populate(scene,track,set,kit,weather.mat,map.actors)
    await breathe()
    map.glow=glaciers(scene,track,set,kit,weather,tex,map.actors)
    map.whale=skyWhale(scene,track,weather.tint)
    map.sleigh=new SleighShow(scene,track)
    set.commit()
    map.scenery=set
    scene.environment=lightProbe()
    scene.environmentIntensity=.75
    return map
  }
  update(camera,player,dt,time,stars,night,immediate=false){
    const t=this.track
    const d=t.meters(player.trackIndex)
    this.weather.update(camera,t,player,dt,time,night,immediate)
    this.scenery.cull(camera)
    for(const fn of this.actors)fn(time,d,camera.position)
    this.glow(d,time)
    this.whale(d>t.length-26 && player.lap===0 ? d-t.length :d,time,stars)
  }
}
