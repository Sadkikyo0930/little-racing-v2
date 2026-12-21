import {quality} from './entry.mjs'
import {World} from './world.mjs'
import {Expedition} from './race.mjs'
import {Effects} from './effects.mjs'
import {Sound} from './audio.mjs?countdown=1'
import {fitCamera, measureTires, simplify} from './vehicles.mjs'
import {wrap} from './course.mjs'

const low=quality.tier==='low'
const el=id=>document.getElementById(id)

// A random start can replace an already rendered course. Release its GPU
// allocations without closing shared image bitmaps or the game renderer.
export function retireScenery(scene) {
  const resources = new Set()
  const texture = value => { if (value?.isTexture) resources.add(value) }
  const material = mat => {
    if (!mat || resources.has(mat)) return
    resources.add(mat)
    for (const value of Object.values(mat)) texture(value)
    for (const uniform of Object.values(mat.uniforms || {})) texture(uniform?.value)
  }
  texture(scene.background)
  texture(scene.environment)
  scene.traverse(node => {
    if (node.geometry) resources.add(node.geometry)
    if (Array.isArray(node.material)) node.material.forEach(material)
    else material(node.material)
    if (node.isInstancedMesh) resources.add(node)
    if (node.shadow) resources.add(node.shadow)
  })
  for (const resource of resources) resource.dispose?.()
  scene.clear()
}

// V2 owns the game loop, vehicle selection, controller, HUD, session and
// finish transaction. A course supplies its scenery and race-specific rules.
export class SnowCircuit {
  static async create(engine){
    return (await SnowCircuit.prepare(engine)).activate()
  }
  // Build off-screen so cancellation or a failed download keeps the menu intact.
  static async prepare(engine){
    return new SnowCircuit(engine,await World.load(quality.tier))
  }
  activate(){
    const {engine,world}=this
    engine.scene=world.scene
    engine.useWorld()
    engine.camera.near=.17
    engine.camera.far=475
    engine.camera.updateProjectionMatrix()
    return this
  }
  constructor(engine,world){
    this.engine=engine
    this.world=world
    this.track=world.track
    this.fx=new Effects(world,low)
    this.sound=new Sound()
    this.time=0
    this.gate={...this.track.startPose(0),trackIndex:0,lap:0}
    this.world.update(engine.camera,this.gate,0,0,0,0,true)
  }
  // Snow lighting is authored for direct sRGB output. The garage and story
  // stages keep the original composer and filmic lighting on this page.
  render(){
    const {renderer,scene,camera}=this.engine
    const tone=renderer.toneMapping,shadows=renderer.shadowMap
    const enabled=shadows.enabled,type=shadows.type
    renderer.toneMapping=0
    shadows.enabled=!low
    shadows.type=1
    try{renderer.render(scene,camera)}
    finally{renderer.toneMapping=tone;shadows.enabled=enabled;shadows.type=type}
  }
  update(dt){
    this.time+=dt
    this.world.update(this.engine.camera,this.gate,dt,this.time,0,0)
  }
  mount(game,home){
    this.game=game
    document.documentElement.classList.add('snow-course')
    el('hud').insertAdjacentHTML('beforeend',
      '<div id="snowStars" aria-label="星星"><span>★</span> <b>0</b> / 6</div>'+
      '<button id="snowPause" aria-label="暂停比赛" type="button">Ⅱ</button>'+
      '<div id="snowCue" role="status"></div>')
    this.stars=el('snowStars').querySelector('b')
    this.itemButton=el('btnItem')
    this.cue=el('snowCue')
    const dialog=this.dialog=document.createElement('dialog')
    dialog.id='snowBreak'
    dialog.innerHTML='<h2>暂停比赛</h2><p>转弯时轻点刹车，回正方向就能出弯！</p>'+
      '<button type="button" id="snowResume">继续比赛</button><button type="button" id="snowHome">返回首页</button>'
    el('app').appendChild(dialog)
    el('snowPause').onclick=()=>this.pause()
    el('snowResume').onclick=()=>this.resume()
    el('snowHome').onclick=()=>{dialog.close();home()}
    dialog.addEventListener('cancel',e=>{e.preventDefault();this.resume()})
    addEventListener('keydown',e=>{
      if(e.repeat||game.state!=='race'||game.storyRun||game.hud.musicOpen)return
      if(e.code==='KeyP')this.paused?this.resume():this.pause()
      if(e.code==='Escape')this.paused?this.resume():this.pause()
    })
    // iOS can leave Web Audio interrupted after backgrounding. A tap on
    // any race control is enough to resume, without touching the user's prefs.
    addEventListener('pointerup',()=>{
      const {ctx,muted}=game.audio
      if(game.state==='race'&&!muted&&ctx&&(ctx.state==='interrupted'||ctx.state==='suspended')){
        ctx.resume().catch(()=>{})
      }
    },{capture:true,passive:true})
    addEventListener('blur',()=>this.pause())
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.pause()})
    el('btnItem').addEventListener('pointerdown',()=>{
      if(this.run?.running&&game.player.item&&!this.paused)this.itemQueued=true
    })
  }
  clear(){
    const {touch,input,player}=this.game
    this.itemQueued=false
    input.keys.clear()
    touch?.show(false)
    if(touch){
      touch.root.classList.remove('steering')
      for(const button of touch.root.querySelectorAll('button'))button.classList.remove('on')
      touch.knob.style.transform=''
    }
    if(player)player._brakeHeld=player._driftArmedT=0
  }
  pause(){
    const g=this.game
    if(this.paused||g.state!=='race'||g.player.finished||g.storyRun)return
    this.paused=true
    this.clear()
    this.sound.stop()
    g.audio.setIdle(true)
    // Keep the R5 timer and any server-imposed stop overlay above the pause UI.
    this.dialog.show()
    el('snowResume').focus()
  }
  resume(){
    if(!this.paused)return
    this.dialog.close()
    this.clear()
    const g=this.game
    g.touch?.show(true)
    g.audio.resume()
    g.audio.setIdle(false)
    this.paused=false
  }
  leave(){
    this.sound.stop()
    this.clear()
    this.dialog.close()
    this.paused=false
    this.run=null
    this.engine.camera.zoom=1
    this.engine.camera.updateProjectionMatrix()
    for(const k of this.game.karts)k.object.visible=false
    this.fx.group.visible=false
    this.world.sleigh.update({active:false},0)
    this.world.update(this.engine.camera,this.gate,0,this.time,0,0,true)
  }
  start(onRaceEvent){
    const g=this.game
    this.clear()
    this.paused=false
    this.event=onRaceEvent
    this.stars.textContent='0'
    this.cue.textContent=''
    this.cueTime=0
    this.first=true
    this.time=0
    this.fx.group.visible=true
    this.fx.start()
    this.sound.stop()
    this.run=new Expedition(this.track,g.karts,g.mode,(type,val)=>this.notify(type,val))
    g.race=this.run.race
    g.rig._init=false
    g.rig.pitchOffset=0
    g.rig.hillView=0
    g.hud.countdown(3)
    this.hint('冰雪大冒险',2.3)
  }
  prepare(model,player){
    if(player)measureTires(model)
    else simplify(model)
  }
  hint(text,time=1.48){
    this.cueTime=time
    this.cue.textContent=text
  }
  notify(key,val){
    const g=this.game,k=g.player
    if(['countdown','go','rocketStart','lap','respawn','finish','raceOver'].includes(key)){
      this.event(key,val)
    }else this.sound.cue(key,val)
    switch(key){
      case 'go':this.hint('转弯时轻点刹车，试试漂移！',2.7);break
      case 'place':if(this.cueTime<=0)this.hint(val.name,1.35);break
      case 'star':
        this.fx.burst(k,key)
        this.stars.textContent=String(this.run.stars)
        if(val===6)this.hint('集齐六颗星！',2)
        break
      case 'sleigh':this.hint('圣诞雪橇来了！',1.6);break
      case 'sleighWind':this.fx.burst(k,'land');break
      case 'sleighClear':this.fx.burst(k,'star');this.hint('躲过雪橇，加速！');break
      case 'lap':this.hint('极光来了！',2);this.fx.burst(k,'star');break
      case 'pickup':
        this.fx.burst(k,key)
        if(!this.run.used)this.hint(g.touch?'点道具，冰晶加速！':'按 E 用冰晶加速！')
        break
      case 'tier':g.audio.drift();break
      case 'iceBoost':case 'driftBoost':case 'pad':this.fx.burst(k,key);break
      case 'land':this.fx.burst(k,key);g.rig.addShake(.34);break
      case 'wall':g.rig.addShake(Math.min(.36,val*.34));break
      case 'touch':g.rig.addShake(Math.min(.094,val));break
      case 'respawn':g.rig._init=false;break
      case 'wrong':g.hud.wrongWay(true);g.voice.playWrongWay();break
      case 'finish':
        this.sound.stop()
        this.fx.burst(k,'star')
        this.hint('冲线！',1.38)
        this.clear()
        break
    }
  }
  step(dt){
    if(this.paused||!this.run||this.game.player.finished)return
    const {input}=this.game
    this.run.step(dt,{...input.state,driftPressed:input.driftPressed,item:this.itemQueued||input.itemPressed})
    this.itemQueued=false
  }
  frame(dt,driftFx){
    if(this.paused||!this.run)return
    const run=this.run,g=this.game,player=run.player,rig=g.rig
    const camera=this.engine.camera,back=g.input.state.look&&!player.finished
    const length=this.track.length
    this.time+=dt
    if(this.cueTime>0&&(this.cueTime-=dt)<=0)this.cue.textContent=''
    for(const k of g.karts){
      if(!k.isPlayer){
        const d=Math.abs(wrap(k.meters-player.meters+length*.5,length)-length*.5)
        k.object.visible=!k.finished&&d<(low?87:119)
        const far=d>(low?11.5:g.touch?19:28)+(k.model.distant.visible?0:2)
        k.model.distant.visible=far;k.model.body.visible=!far
      }
      if(k.object.visible){
        k.syncVisual(dt)
        if(k.model.distant?.visible)k.model.distant.quaternion.copy(k.model.body.quaternion)
      }
    }
    if(!!rig.back!==back){rig._init=false;rig.back=back}
    if(!rig._init)rig.look.copy(player.position).addScaledVector(player.forward,6).y+=1.35
    rig.update(dt,player,{lookBack:back})
    fitCamera(rig,player,this.track,dt,back)
    if(back){
      const target=player.position.clone().addScaledVector(player.forward,-5)
      target.y+=1.35;camera.lookAt(target)
    }
    const zoom=1-.31*Math.min(1,Math.max(0,(1.06-camera.aspect)*1.65))
    if(zoom!==camera.zoom){camera.zoom=zoom;camera.updateProjectionMatrix()}
    this.world.update(camera,player,dt,this.time,run.stars,run.night,this.first)
    this.first=false
    this.world.sleigh.update(run.sleigh,this.world.weather.night)
    this.fx.tick(run,dt,this.time,this.engine.canvas.height)
    if(!player.finished){
      driftFx.player(player,dt)
      g.audio.update(dt,player)
      this.sound.sync(g.audio,g.music,true)
      this.sound.tick(run)
    }
    driftFx.update(dt)
    g.particles.update(dt)
    g.hud.update(dt,g)
    if(this.hasIce!==!!player.item){
      this.hasIce=!!player.item
      this.itemButton.classList.toggle('has',this.hasIce)
      this.itemButton.textContent=this.hasIce?'加速':'道具'
    }
  }
}
