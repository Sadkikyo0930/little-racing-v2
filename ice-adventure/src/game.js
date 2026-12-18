import * as T from './three.js'
import { Renderer, ChaseCamera, Input, TouchControls, quality, mobile, tactile } from './v2/engine.js'
import { World } from './world.js'
import { Expedition } from './race.js'
import { Garage } from './garage.js'
import { modelFor, driverField, vehicles, releaseModel, fitCamera } from './vehicles.js'
import { Interface, $ } from './ui.js'
import { Effects } from './effects.js'
import { Sound } from './audio.js'
import { wrap } from './course.js'

const low=quality.tier==='low'
const touchDevice=mobile||matchMedia('(pointer:coarse)').matches||
  (tactile&&/iPhone|iPad|iPod|Android|Macintosh/.test(navigator.userAgent))
const showTouch=()=>document.documentElement.classList.contains('touch')
const fixed=quality.fixedStep
const sound=new Sound(),fleet=new Map()
const actions={
  tap(){sound.init();sound.cue('tap')},
  mute(){
    ui.setMuted(!ui.settings.muted);sound.enable(!ui.settings.muted)
    if(!ui.settings.muted)sound.cue('tap')
  },
  music(){
    ui.settings.music=!ui.settings.music
    sound.enableMusic(ui.settings.music)
    if(ui.settings.music&&ui.settings.muted)actions.mute()
    else actions.tap()
    $('musicSetting').textContent=ui.settings.music?'开':'关'
  },
  quality(){scale=1;resize();actions.tap()},
  choose(delta){if(!run&&!ui.dialog){actions.tap();choose(delta)}},
  play(){if(!run&&!ui.dialog&&!$('play').disabled)start()},
  again(){start()},
  pause(){
    if(!run||run.player.finished||ui.dialog)return
    clearInput();sound.stop();ui.pause()
  },
  resume(){
    if(!run||run.player.finished)return
    clearInput();touch.show(true);ui.hide();last=0;sound.init()
  },
  home(){
    sound.stop();clearInput()
    leave();ui.home();garage.pose(model);last=0
    resize()
  }
}
const ui=new Interface(actions)
let renderer,garage,world,fx,model,run,rig,input,touch
let index=0,request=0,displayed=-1,failed=false,queuedItem=false
let scale=1,tally=0,frames=0,last=0,time=0,idleFrame=0,acc=0,finishFor=0
const camera=new T.PerspectiveCamera(62,innerWidth/innerHeight,.17,475)
const canvas=$('scene')
const fail=(err,words)=>{
  console.error(err)
  failed=true
  sound.stop()
  ui.notice(words,true)
}

function resize(){
  if(!renderer)return
  const w=Math.max(innerWidth,1),h=Math.max(innerHeight,1)
  const {quality:q}=ui.settings
  const pixels=q==='crisp'?2.8e6:q==='smooth'?.52e6:low?.69e6:touchDevice?1.08e6:2.1e6
  const ratio=q==='smooth'?1:q==='crisp'?2:low?1.17:touchDevice?1.54:2
  const max=Math.min(devicePixelRatio||1,ratio,Math.sqrt(pixels/(w*h)))
  renderer.setPixelRatio(max*(q==='auto'?scale:1))
  renderer.setSize(w,h,false)
  camera.aspect=w/h;camera.updateProjectionMatrix()
  renderer.shadowMap.enabled=!low&&q!=='smooth'
  if(!run)garage?.resize()
  tally=0;frames=0;idleFrame=-1
  if(run&&ui.dialog)renderRace(0)
}
function govern(dt){
  if(ui.settings.quality!=='auto'||dt>.128||run.time<2)return
  tally+=dt;frames++
  if(tally<2.5)return
  const fps=frames/tally
  frames=0;tally=0
  // Hysteresis prevents repeated framebuffer reallocation around 30/60 Hz.
  const next=fps<33?Math.max(.62,scale-.147):fps>57?Math.min(1,scale+.038):scale
  if(next!==scale){scale=next;resize()}
}
function clearInput(){
  queuedItem=false
  touch.show(false)
  touch._heldLongEnough=false;touch._gasUpAt=-1e9
  $('touch').classList.remove('steering')
  $('touch').querySelectorAll('button').forEach(b=>b.classList.remove('on','armed','drift'))
  $('steerKnob').style.transform=''
  input.keys.clear();input.update()
}
async function choose(delta){
  const token=++request
  index=wrap(index+delta,vehicles.length)
  const choice=vehicles[index]
  ui.showCar(choice.name,false)
  try {
    const next=await modelFor(choice)
    if(!next)throw Error('Model unavailable')
    if(token!==request){releaseModel(next);return}
    releaseModel(model)
    model=next;displayed=index;garage.pose(model);idleFrame=-1
    ui.showCar(choice.name,!!world&&!failed)
  }catch(error){
    if(token!==request)return
    console.warn('选车',error)
    ui.notice('赛车加载失败，可换一辆车试试。',true)
  }
}
function notify(key,value){
  const k=run.player
  sound.cue(key,value)
  switch(key){
    case 'countdown':ui.counter(value);break
    case 'go':ui.counter('出发！');break
    case 'place':ui.message(run,value.name,1.8,true);break
    case 'star':
      fx.burst(k,key);ui.pickup()
      if(value===6)ui.message(run,'集齐六颗星！',2.1)
      break
    case 'sleigh':ui.message(run,'圣诞雪橇来了！',1.56,true);break
    case 'sleighWind':fx.burst(k,'land');break
    case 'sleighClear':fx.burst(k,'star');ui.message(run,'躲过雪橇，加速！',1.4,true);break
    case 'lap':ui.message(run,'最后一圈 · 极光来了！',2.65);fx.burst(k,'star');break
    case 'pickup':
      fx.burst(k,key)
      if(!run.used)ui.message(run,showTouch()?'点冰晶，加速！':'按 E 用冰晶加速！',1.65)
      break
    case 'iceBoost':
    case 'driftBoost':
    case 'pad':fx.burst(k,key);break
    case 'land':fx.burst(k,key);rig.addShake(.34);break
    case 'wall':rig.addShake(Math.min(.36,value*.34));break
    case 'touch':rig.addShake(Math.min(.094,value));break
    case 'respawn':rig._init=false;ui.message(run,'回到赛道啦！',1.1);break
    case 'wrong':ui.message(run,showTouch()?'反啦，点回转箭头':'反啦，按 R 回正',1.8);break
    case 'finish':
      sound.stop();fx.burst(k,'star');ui.counter('冲线！')
      clearInput();finishFor=1.24
      break
  }
}
function leave(){
  if(run)for(const k of run.cars)k.object.removeFromParent()
  run=null
}
function start(){
  sound.init();clearInput();leave()
  const cars=driverField(world.scene,vehicles[index],model,ui.mode,world.track.course,fleet)
  run=new Expedition(world.track,cars,ui.mode,notify)
  rig=new ChaseCamera(camera)
  camera.fov=62
  fx.start()
  acc=0;time=0;finishFor=0;last=0
  ui.race(run);touch.show(true)
  renderRace(.016,true)
  sound.cue('countdown')
}
function resetPosition(){
  if(run&&!ui.dialog)run.restartPosition()
}
function renderRace(dt,instant=false){
  const player=run.player
  const back=input.state.look&&!player.finished
  for(const k of run.cars){
    if(!k.isPlayer){
      const rel=k.meters-player.meters
      const d=Math.abs(wrap(rel+world.track.length*.5,world.track.length)-world.track.length*.5)
      k.object.visible=!k.finished&&d<(low?87:119)
      // Keep joints moving nearby. The far shell follows the same tilt and
      // position, avoiding six draws per tiny car beyond a few car lengths.
      const far=d>(low?11.5:touchDevice?19:28)+(k.model.distant.visible?0:2)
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
  fitCamera(rig,player,world.track,dt,back)
  if(back){
    const target=player.position.clone().addScaledVector(player.forward,-5)
    target.y+=1.35;camera.lookAt(target)
  }
  // Keep the whole kart and both sides of approaching turns in a portrait viewport.
  // Camera.zoom is independent of V2's steering, speed and boost FOV springs.
  const portrait=Math.min(1,Math.max(0,(1.06-camera.aspect)*1.65))
  const zoom=1-portrait*.31
  if(camera.zoom!==zoom){camera.zoom=zoom;camera.updateProjectionMatrix()}
  world.update(camera,player,dt,time,run.stars,run.night,instant)
  world.sleigh.update(run.sleigh,world.weather.night)
  fx.tick(run,dt,time,canvas.height)
  renderer.render(world.scene,camera)
  ui.update(run)
}
function frame(now){
  if(failed)return
  requestAnimationFrame(frame)
  if(document.hidden)return
  const delta=last?Math.max(0,(now-last)*.001):.016
  last=now
  if(!run){
    if(model&&(idleFrame<0||!ui.dialog&&now-idleFrame>=1000/30-1)){
      idleFrame=now;garage.render(renderer,now*.001)
    }
    return
  }
  if(ui.dialog)return
  // Some in-app browsers throttle the page without emitting visibilitychange.
  if(delta>1.35&&run.running&&!run.player.finished){actions.pause();return}
  const dt=Math.min(delta,.1)
  acc+=dt;time+=dt
  if(!run.player.finished){
    while(acc+1e-10>=fixed&&!run.player.finished){
      touch.update(fixed);input.update()
      run.step(fixed,{...input.state,driftPressed:input.driftPressed,item:queuedItem||input.itemPressed})
      queuedItem=false
      acc-=fixed
    }
    if(!run.player.finished)sound.tick(run,input.state.throttle)
  }else {
    finishFor-=dt
    if(finishFor<0){ui.result(run);return}
  }
  renderRace(dt)
  govern(delta)
}

function shortcuts(e){
  if(e.repeat||e.ctrlKey||e.metaKey||e.altKey)return
  if(!touchDevice&&['ArrowUp','ArrowDown','ArrowRight','ArrowLeft','KeyW','KeyA','KeyS','KeyD'].includes(e.code)){
    document.documentElement.classList.remove('touch')
  }
  if(e.code==='Space'&&(!run||ui.dialog)&&document.activeElement.matches('button')){
    document.activeElement.click();return
  }
  switch(e.code){
    case 'KeyE':case 'KeyQ':case 'ControlLeft':queueItem();break
    case 'KeyM':actions.mute();break
    case 'Escape':case 'KeyP':
      if(ui.dialog)ui.back()
      else actions.pause()
      break
    case 'KeyR':resetPosition();break
    case 'ArrowRight':if(!run)actions.choose(1);break
    case 'ArrowLeft':if(!run)actions.choose(-1);break
    case 'Enter':if(!document.activeElement.matches('button'))actions.play();break
  }
}
function queueItem(){
  // An especially short tap can begin and end between two physics steps.
  if(run?.running&&run.player.item&&!ui.dialog)queuedItem=true
}
function background(){
  actions.pause()
  sound.stop()
  sound.ctx?.suspend().catch(()=>{})
}
function foreground(){
  last=0
  resize()
}
async function init(){
  document.documentElement.classList.toggle('touch',!!touchDevice)
  renderer=new Renderer({canvas,antialias:!low,alpha:true,powerPreference:'high-performance',stencil:false})
  renderer.setClearColor(0x000000,0)
  renderer.shadowMap.type=1
  garage=new Garage()
  input=new Input()
  touch=new TouchControls(input,document);touch.onReset=resetPosition
  clearInput();resize()
  addEventListener('keydown',shortcuts)
  addEventListener('resize',resize)
  addEventListener('orientationchange',()=>setTimeout(resize,230))
  $('btnItem').addEventListener('pointerdown',queueItem)
  addEventListener('blur',actions.pause)
  addEventListener('pagehide',background)
  addEventListener('pageshow',foreground)
  document.addEventListener('freeze',background)
  document.addEventListener('resume',foreground)
  document.addEventListener('visibilitychange',()=>document.hidden?background():foreground())
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fail('GPU context lost','画面已暂停。')})
  document.addEventListener('contextmenu',e=>e.preventDefault())
  // iOS unlocks the sound session in a user activation callback.
  document.addEventListener('pointerdown',e=>{
    if(e.pointerType==='touch')document.documentElement.classList.add('touch')
    if(sound.ctx?.state!=='running')sound.init()
  },{passive:true})
  document.addEventListener('keydown',()=>sound.init(),{once:true,passive:true})
  requestAnimationFrame(frame)
  choose(0)
  world=await World.load(quality.tier)
  fx=new Effects(world,low)
  if(model&&!failed&&displayed===index)ui.showCar(vehicles[index].name,true)
}
init().catch(error=>fail(error,renderer?'雪谷加载失败，请检查网络。':'请用支持 WebGL 2 的浏览器打开。'))
