import {districts,places,place,shop,ticket,distance,bearing,clamp} from './island.mjs'
import {loadActors} from './assets.mjs'
import {garageList,syncGarage,switchCar,friends,localKey,saveProfile,loadProfile} from './town.mjs'
import {Adventure,chapter} from './adventure.mjs'
import {Journey} from './journey.mjs'
import {controls} from './controls.mjs'
import {HarborSound} from './sound.mjs'

export async function prepareTown({owned,current='red',preview=false}={}){
  const garage=garageList(owned)
  const key=preview?localKey+'.preview':localKey
  let db,warning=false
  try{db=window.localStorage}catch{}
  const data=loadProfile(db,key)
  syncGarage(data,garage,current)
  // Fetch the selected GLB alongside the maps, shader code and interface.
  // Nothing here is requested during an ordinary race or garage visit.
  const [assets,{View},{Interface}]=await Promise.all([
    loadActors(data.vehicle),import('./view.mjs'),import('./ui.mjs')
  ])
  return options=>openTown({...options,db,data,key,garage,assets,preview,warning,View,Interface})
}
function openTown({renderer,exit,audio,muted=false,volume=1,setMute,isLocked,db,data,key,garage,assets,preview,warning,View,Interface}){
  const save=s=>{
    if(!saveProfile(db,s,key)&&!warning){
      warning=true
      app.ui?.toast('当前浏览器无法保存，进度只在这次游玩有效。','flag',6)
    }
  }
  function locked(){
    return document.hidden||!!isLocked?.()
  }
  const j=new Journey(data,notify,save)
  const sound=new HarborSound(audio,muted,volume)
  const adv=new Adventure(j,notify)
  const view=new View(j,renderer,assets,adv)
  const photos=new Map()
  const albumKey=n=>key+'.photo.'+n
  for(let i=0;i<3;i++){
    try{
      const blob=db?.getItem(albumKey(i))
      if(blob&&blob.length<320000&&/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(blob))photos.set(i,blob)
    }catch{}
  }
  let blocked=false,disposed=false,firstFrame=true
  const app={integrated:!preview,adv,photos,garage,j,view,sound,action,get blocked(){return blocked||disposed||locked()}}
  const ui=app.ui=new Interface(app),input=app.input=controls(app)
  function watch(){
    const state=locked()
    if(state!==blocked){
      blocked=state;input.reset();sound.silence(blocked)
      if(blocked){j.halt();j.change()}
    }
    return state
  }
  const saveNow=()=>j.change()
  const resize=()=>{app.still=null;firstFrame=true;ui.resize()}
  window.addEventListener('resize',resize)
  window.addEventListener('pagehide',saveNow)
  document.addEventListener('visibilitychange',watch)
  if(!preview)sound.unlock()
  if(!db)save(data)
  function notify(key,p){
    if(key==='note'){sound.crystal(p);return}
    if(key==='burst'){sound.play('burst');return}
    if(key==='photo'){
      try{
        const shot=view.snapshot()
        photos.set(p,shot);db?.setItem(albumKey(p),shot)
      }catch{ui.toast('照片暂时保存在这次旅行里','camera')}
      return
    }
    if(key==='award'){
      sound.play('fanfare');ui.journal.award(p);return
    }
    if(key==='gate'){if(adv.kind!=='chime')sound.play('shell');return}
    if(key==='board'){
      sound.play(key);view.center()
      ui.el.chime.hidden=true
      if(!j.goal){
        if(data.vehicle==='bubble-rescue')ui.toast('点吹泡泡试试！任务里能给小恐龙洗澡','soap',3.6)
        else ui.toast('左手转向，右手按油门','car')
      }
    }else if(key==='leave'){
      view.center();sound.play(key)
    }else if(key==='recall'){
      view.center();sound.play('horn')
      ui.toast(data.riding?'回到路上啦':'车在附近的路上等你','car')
    }else if(key==='shell'){
      sound.play('shell')
      ui.toast(data.shells.length===11?'已解锁极光贝车漆，金币 +10':'金贝壳 '+data.shells.length+'/'+places.length+'　金币 +10','shell',3.05)
    }else if(key==='bump')sound.play('bump')
    else if(key==='blocked')ui.toast('这里有点挤，换个方向试试','rotate')
    else if(key==='talk')ui.talk(p)
    else if(key==='shop')action('garage')
    else if(key==='ride')action('ride')
    else if(key==='stop'){
      sound.play('visit');ui.toast('安全到站！点「送达」收车费','flag')
    }else if(key==='fare'){
      sound.play('coin');ui.reward(p)
    }else if(key==='visit'){
      sound.play('visit')
      if(adv.kind==='sundae'||adv.kind==='wash')return
      if(adv.arrive()){
        view.center();input.reset();ui.actions()
        return
      }
      if(p.id===0){
        if(data.riding)j.leave()
        j.walkTo(shop,'shop')
      }else{
        const id=data.positions.indexOf(p.id)
        if(id!==-1){
          if(data.riding)j.leave()
          j.walkTo(j.passenger(id),'talk',id)
        }else ui.toast('到达'+p.name+'，下车去找金贝壳吧！','pin')
      }
    }
  }
  function go(id){
    if(!data.job)j.navigate(id)
    if(!data.riding&&distance(data.car,data.hero)>34)j.recall()
    j.guide()
  }
  let switching=0,selection=0
  async function swap(id){
    if(ui.mode!=='fleet'||!garage.some(v=>v.id===id)||!j.atShop||data.job)return
    if(data.vehicle===id)return ui.shop()
    switching=++selection
    const token=selection
    const valid=()=>token===switching&&!app.blocked&&ui.mode==='fleet'
    ui.fleet(id)
    const limit=setTimeout(()=>{
      if(disposed||switching!==token)return
      switching=0;ui.fleet()
      ui.toast('等得有点久，可以再试一次','rotate')
    },18000)
    try{
      if(!await view.actors.select(id,valid)){
        if(!disposed&&switching===token)ui.fleet()
        return
      }
      if(valid()&&switchCar(data,id,garage)){
        j.change()
        ui.shop()
        sound.play('shop')
      }
    }catch{
      if(valid()){
        ui.fleet()
        ui.toast('这辆车没加载好，点一下重试','rotate',3)
      }
    }finally{
      clearTimeout(limit)
      if(token===switching)switching=0
    }
  }
  function bubbleHorn(){
    if(!data.riding||!view.actors.car.rescue||ui.mode)return
    view.actors.car.rescue.burst()
    sound.play('soap')
  }
  function action(k,id){
    if(app.blocked||switching&&k!=='close')return
    if(k==='close')switching=0
    if(k==='exit'){exit();return}
    if(k==='mute'){setMute?.(sound.toggle());if(adv.q)ui.journal.options();else ui.pause();return}
    if(k==='close'&&ui.mode==='stall')k='pause'
    if(k==='close'&&ui.mode!=='fleet'){ui.close();return}
    if(adv.q){
      if(k==='pause'||k==='book'){ui.journal.options();return}
      if(k==='quit'&&ui.mode==='stop'){
        adv.abandon();view.center();ui.close();return
      }
      if(k==='steering'&&ui.mode==='stop'){adv.assist=!adv.assist;ui.journal.options();return}
      if(adv.active){
        if(ui.mode==='stall'){
          if(k==='scoop')ui.journal.stall(adv.scoop(Number(id))?'scoop':'retry')
          if(k==='serve'&&adv.serving){
            const who=adv.order.who
            if(adv.serve()&&adv.active){
              ui.close()
              ui.toast(friends[who].name+'说「真好吃，谢谢！」','heart',2.7)
              sound.talk('真好吃，谢谢！',who)
            }
          }
          return
        }
        if(ui.mode)return
        if(k==='dock'&&adv.q.free){adv.abandon();view.center();ui.close();return}
        if(k==='main')k=adv.washing?'horn':adv.kind==='photo'?'shutter':'help'
        if(k==='horn'&&adv.kind==='wash'&&!adv.bath){
          bubbleHorn()
          if(!adv.spray())adv.status('再靠近小恐龙一点')
          return
        }
        if(k==='help'||k==='guide'){adv.guide();sound.play('tap')}
        if(k==='press')adv.press(Number(id))
        if(k==='fire')adv.fire(Number(id))
        if(k==='shutter'){
          view.frame(0,'',null)
          if(adv.capture(view.camera.aspect))sound.play('visit')
        }
        return
      }
      if(!['main','car','board','guide','horn','center','leave'].includes(k))return
      if(k==='main')k='guide'
    }
    if(k==='book'){ui.journal.menu();return}
    if(k==='brief'){ui.journal.brief(id);return}
    if(k==='album'){ui.journal.album();return}
    if(k==='toggle'){
      if(id==='buddy'&&data.book.nest||id==='glow'&&data.book.lights){
        data[id]=!data[id];j.change();ui.journal.album()
      }
      return
    }
    if(k==='listen'){
      const m=ui.journal.selected
      if(m)sound.talk(ui.message,m.who)
      return
    }
    if(k==='begin'||k==='journey'||k==='free'){
      if(ui.mode!=='brief'||!chapter(id)||!adv.start(id,k==='journey',k==='free'))return
      ui.close();view.center()
      sound.play('accept')
      if(k==='journey'){
        if(!data.riding&&distance(data.car,data.hero)>34)j.recall()
        j.guide()
      }
      return
    }
    if(k==='fleet'){if(ui.mode==='shop')ui.fleet();return}
    if(k==='swap'){swap(id);return}
    if(k==='close'&&ui.mode==='fleet'){ui.shop();return}
    const n=Number(id)
    if(!['horn','pick','close'].includes(k))sound.play('tap')
    if(k==='main'){
      if(j.canFinish)return action('finish')
      if(!data.job&&j.atShop)return action('garage')
      if(!data.riding&&!data.job&&j.closest()!=null)return action('talk')
      if(j.goal)return action('guide')
      return action(data.riding?'leave':'car')
    }
    if(k==='pause'){ui.pause();return}
    if(k==='center'){view.center();return}
    if(k==='recall'){ui.close();j.recall();return}
    if(k==='cancel'){
      if(data.job)j.cancelJob()
      else j.navigate(null)
      ui.close();ui.toast('可以自由探索啦','compass')
      return
    }
    if(k==='map'){ui.map();return}
    if(k==='overview'){ui.map(-1);return}
    if(k==='region'){ui.map(districts[n].home);return}
    if(k==='selectPlace'){ui.map(n);return}
    if(k==='goPlace'||k==='to-shop'){
      const dest=k==='to-shop'?0:ui.selected
      if(dest<0){ui.map();return}
      ui.close();go(dest);return
    }
    if(k==='guide'){
      if(j.canFinish)j.finish()
      else if(!j.goal&&!j.autoMoving)ui.map()
      else j.guide()
      return
    }
    if(k==='friend'||k==='talk'){
      const who=k==='friend'?n:j.closest()
      if(who==null||!friends[who])return
      if(data.job){ui.toast('先送'+friends[data.job.who].name+'去'+j.goal.name+'吧','flag');return}
      if(data.riding){
        if(!j.canExit){ui.toast('先停下车，再和小伙伴聊天','car');return}
        j.leave()
      }
      if(distance(j.passenger(who),data.hero)>6.35)j.walkTo(j.passenger(who),'talk',who)
      else ui.talk(who)
      return
    }
    if(k==='more'){ui.talk(ui.who,!ui.more);return}
    if(k==='read'){sound.talk(ui.message,ui.who);return}
    if(k==='take'){
      if(j.take(ui.who)){
        ui.close();sound.play('accept')
        ui.toast('接到乘客啦！点上车或带路','car')
      }
      return
    }
    if(k==='finish'){j.finish();return}
    if(k==='car'||k==='board'){
      if(j.nearCar)j.board()
      else{
        if(distance(data.hero,data.car)>35)j.recall()
        j.walkTo(data.car,'board')
      }
      return
    }
    if(k==='horn'&&data.vehicle==='bubble-rescue')return bubbleHorn()
    if(k==='horn'){sound.play(data.book.chime?'trill':'horn');return}
    if(k==='leave'){
      if(!j.canExit){ui.toast('松开油门，停稳再下车','person');return}
      j.leave();return
    }
    if(k==='wheel'||k==='ride'){
      if(!j.byWheel||data.job)return
      if(!j.canExit){ui.toast('停稳再去坐摩天轮吧','wheel');return}
      ui.close()
      if(data.riding&&!j.leave())return
      if(distance(data.hero,ticket)>2.1)j.walkTo(ticket,'ride')
      else{
        j.navigate(null);j.change()
        view.yaw=bearing(data.hero,place(4))
        ui.ride()
      }
      return
    }
    if(k==='garage'){
      if(data.job){ui.toast('先把乘客送到目的地吧','flag');return}
      if(!j.canExit){ui.toast('先停好车，再去改装','car');return}
      if(!j.atShop){
        if(data.riding)j.leave()
        j.walkTo(shop,'shop')
        return
      }
      j.navigate(null)
      if(j.parkAtDealer())view.yaw=-1.624
      sound.play('shop');ui.shop();return
    }
    if(k==='tab'){ui.shop(id);return}
    if(k==='pick'){ui.shop(ui.slot,id);sound.play('tap');return}
    if(k==='buy'){
      if(j.buy(ui.picked)){
        ui.shop(ui.slot,ui.picked);sound.play('buy')
        ui.toast('已装好！','check',1.24)
      }
    }
  }
  const baseRatio=renderer.getPixelRatio()
  const initial={shadows:renderer.shadowMap.enabled,tone:renderer.toneMapping,exposure:renderer.toneMappingExposure}
  renderer.shadowMap.enabled=false;renderer.toneMapping=0;renderer.toneMappingExposure=1
  let budget=0,frames=0,slow=0,phase=0,elapsed=0,lastMode=null
  function quality(dt){
    if(ui.mode||dt<=0||dt>.25)return
    budget+=dt;frames++
    if(budget<2.15)return
    const fps=frames/budget
    if(fps<34)slow++
    else slow=0
    if(slow>=2){
      view.low=true
      const ratio=renderer.getPixelRatio()
      if(ratio>1.03)renderer.setPixelRatio(Math.max(1,Math.round(ratio*8)/10))
      slow=0
    }
    frames=budget=0
  }
  const api={
    get scene(){return view.scene},
    get camera(){return view.camera},
    fixed(dt){
      if(disposed||watch()||ui.mode)return
      if(adv.active)adv.tick(dt,input.read(),view.yaw)
      else j.tick(dt,input.read(),view.yaw)
    },
    frame(dt){
      if(disposed||watch())return
      const still=['book','brief','stop','album','pause','map','fleet'].includes(ui.mode)
      if(still&&app.still===ui.mode&&!firstFrame)return
      app.still=still?ui.mode:''
      const moving=adv.active||j.autoMoving||j.walking>0||Math.abs(j.speed)>.02||view.remaining>0||ui.mode==='ride'
      const gap=moving?1/60:1/30
      elapsed+=dt;phase+=dt
      if(phase+.0005<gap&&!firstFrame&&lastMode===ui.mode)return
      // Preserve simulation time and steering responsiveness on 90/120 Hz
      // displays. The fixed step still runs independently of draw frequency.
      phase=clamp(phase-gap,-.0005,gap-.0005)
      if(firstFrame){firstFrame=false;ui.resize()}
      lastMode=ui.mode
      if(moving)quality(elapsed)
      const step=clamp(elapsed,0,.08)
      elapsed=0
      view.frame(step,ui.mode,ui.who)
      ui.update(step);sound.tick(adv.actor?adv.velocity*.56:j.speed,ui.mode|| (adv.kind==='chime'?'chime':''))
    },
    dispose(){
      if(disposed)return
      j.change();disposed=true;input.dispose()
      window.removeEventListener('resize',resize)
      window.removeEventListener('pagehide',saveNow)
      document.removeEventListener('visibilitychange',watch)
      sound.dispose();ui.dispose();view.dispose()
      renderer.shadowMap.enabled=initial.shadows;renderer.toneMapping=initial.tone
      renderer.toneMappingExposure=initial.exposure
      if(renderer.getPixelRatio()!==baseRatio)renderer.setPixelRatio(baseRatio)
    }
  }
  return api
}
