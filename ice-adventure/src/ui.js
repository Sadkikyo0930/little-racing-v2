import { clamp } from './course.js'
import { formatTime } from './race.js'

export const $=id=>document.getElementById(id)
const show=(el,visible)=>el.classList.toggle('hidden',!visible)
const button=(id,word,main=false)=>'<button type="button" id="'+id+'" class="gloss '+(main?'primary':'')+'">'+word+'</button>'
const row=(label,id,value)=>'<div class="row"><span>'+label+'</span>'+button(id,value)+'</div>'
const icon=(name,alt='')=>'<img src="./art/'+name+'.webp" alt="'+alt+'">'
const press=(id,cb)=>{$(id).onclick=cb}
const menuWords={kids:'轻松模式',normal:'普通模式'}
function text(el,value){
  const s=String(value)
  if(el.textContent!==s)el.textContent=s
}

class MiniMap {
  constructor(track){
    this.ctx=$('map').getContext('2d')
    this.last=-1
    const shape=document.createElement('canvas')
    shape.width=256;shape.height=134
    const pen=shape.getContext('2d')
    const points=[]
    for(let i=0;i<track.n;i+=8)points.push(track.getPos(i))
    const x=points.map(p=>p.x),z=points.map(p=>p.z)
    const left=Math.min(...x),top=Math.min(...z)
    const width=Math.max(...x)-left,height=Math.max(...z)-top
    this.point=p=>[18+(p.x-left)*220/width,16+(p.z-top)*101/height]
    pen.beginPath()
    points.forEach(p=>pen.lineTo(...this.point(p)))
    pen.closePath();pen.lineJoin='round'
    pen.lineWidth=19;pen.strokeStyle='#091938';pen.stroke()
    pen.lineWidth=12;pen.strokeStyle='#eaf7ff';pen.stroke()
    const [mx,my]=this.point(track.getPos(0))
    pen.fillStyle='#65e5f9';pen.fillRect(mx-3,my-10,6,20)
    this.shape=shape
  }
  draw(run){
    if(run.time-this.last<.06&&run.time>=this.last)return
    this.last=run.time
    const ctx=this.ctx
    ctx.clearRect(0,0,256,134);ctx.drawImage(this.shape,0,0)
    for(let i=run.cars.length-1;i>=0;i--){
      const car=run.cars[i]
      if(car.finished&&!car.isPlayer)continue
      const [x,y]=this.point(car.position)
      ctx.beginPath();ctx.arc(x,y,car.isPlayer?11:5.9,0,Math.PI*2)
      ctx.fillStyle=car.isPlayer?'#ffcb00':'#'+car.character.body.toString(16).padStart(6,'0')
      ctx.fill();ctx.strokeStyle=car.isPlayer?'#fff':'#10294c';ctx.lineWidth=car.isPlayer?3:2;ctx.stroke()
    }
  }
}
export class Interface {
  constructor(actions){
    this.actions=actions
    this.dialog=''
    this.lastSpeed=-1
    this.lastFrame=0
    this.settings={muted:false,music:true,quality:'auto'}
    this.setMode('kids')
    document.querySelectorAll('[data-mode]').forEach(el=>{
      el.onclick=()=>{this.setMode(el.dataset.mode);actions.tap()}
    })
    press('options',()=>this.options())
    press('how',()=>this.help())
    press('close',()=>this.back())
    press('break',actions.pause)
    press('play',actions.play)
    press('next',()=>actions.choose(1))
    press('prev',()=>actions.choose(-1))
    document.querySelectorAll('.sound').forEach(b=>b.onclick=()=>actions.mute())
    $('veil').addEventListener('click',e=>{if(e.target===$('veil')&&['settings','help'].includes(this.dialog))this.back()})
    document.addEventListener('keydown',e=>{
      if(e.code!=='Tab'||!this.dialog)return
      const choices=[...$('dialog').querySelectorAll('button:not([hidden])')]
      const i=choices.indexOf(document.activeElement)
      if(i<0||i===choices.length-1&&!e.shiftKey||i===0&&e.shiftKey){
        e.preventDefault();choices[e.shiftKey?choices.length-1:0].focus()
      }
    })
  }
  setMode(mode){
    this.mode=mode
    for(const el of document.querySelectorAll('[data-mode]'))el.setAttribute('aria-pressed',String(mode===el.dataset.mode))
  }
  setMuted(disabled){
    this.settings.muted=disabled
    for(const b of document.querySelectorAll('.sound')){
      b.setAttribute('aria-label',disabled?'开启声音':'关闭声音')
      b.querySelector('use').setAttribute('href',disabled?'#muted':'#speaker')
    }
    if($('audioSetting'))text($('audioSetting'),disabled?'关':'开')
  }
  notice(words,retry=false){
    const el=$('notice')
    clearTimeout(this.noticeTimer)
    text(el,words);el.hidden=false
    if(retry){
      const b=document.createElement('button')
      b.textContent='重新加载';b.onclick=()=>location.reload();el.appendChild(b)
    }else this.noticeTimer=setTimeout(()=>el.hidden=true,3500)
  }
  showCar(name,ready){
    $('play').disabled=!ready
    $('load').hidden=ready
    text($('name'),name)
    if(ready){
      $('notice').hidden=true
      document.body.dataset.started='yes'
    }
  }
  open(type,heading,html,pinned=false){
    if(!this.dialog)this.returnFocus=document.activeElement
    this.dialog=type
    $('veil').hidden=false
    $('garage').inert=true;$('hud').inert=true
    $('close').hidden=pinned
    text($('heading'),heading)
    $('panel').innerHTML=html
    $('dialog').scrollTop=0
    $('panel').querySelector('button')?.focus({preventScroll:true})
  }
  hide(){
    this.dialog=''
    $('veil').hidden=true
    $('garage').inert=false;$('hud').inert=false
    if(this.returnFocus?.isConnected)this.returnFocus.focus({preventScroll:true})
  }
  back(){
    if(this.dialog==='pause'){this.actions.resume();return}
    if(this.dialog==='result')return
    if(this.backToPause){this.backToPause=false;this.pause();return}
    this.hide()
  }
  options(){
    const active=()=>!!(document.fullscreenElement||document.webkitFullscreenElement)
    const canFull=document.fullscreenEnabled||document.webkitFullscreenEnabled
    const quality={auto:'自动',smooth:'流畅',crisp:'清晰'}
    this.backToPause=this.dialog==='pause'
    this.open('settings','设置',
      row('游戏声音','audioSetting',this.settings.muted?'关':'开')+
      row('音乐 · 雪橇追星曲','musicSetting',this.settings.music?'开':'关')+
      row('画面质量','quality',quality[this.settings.quality])+
      (canFull?row('全屏显示','fullscreen',active()?'退出':'开启'):'')+
      button('done','完成',true))
    press('audioSetting',this.actions.mute)
    press('musicSetting',this.actions.music)
    press('quality',()=>{
      const next={auto:'smooth',smooth:'crisp',crisp:'auto'}[this.settings.quality]
      this.settings.quality=next
      text($('quality'),quality[next]);this.actions.quality(next)
    })
    if(canFull)press('fullscreen',async()=>{
      try {
        if(active())await (document.exitFullscreen||document.webkitExitFullscreen).call(document)
        else {
          const el=document.documentElement
          await (el.requestFullscreen||el.webkitRequestFullscreen).call(el)
        }
        if($('fullscreen'))text($('fullscreen'),active()?'退出':'开启')
      }catch{this.notice('这个浏览器暂不支持全屏')}
    })
    press('done',()=>this.back())
  }
  help(){
    this.backToPause=this.dialog==='pause'
    const tactile=document.documentElement.classList.contains('touch')
    const guide=tactile?[
      ['方向','左手左右滑，右手按住油门。'],
      ['漂移','转弯时松开油门，再马上按住。'],
      ['回正','迷路时点左边的回转箭头。']
    ]:[
      ['驾驶','用方向键或 WASD 转向、加速、刹车。'],
      ['漂移','转弯时按住空格，松开冲刺。'],
      ['回正','按 R 回到赛道，按 Esc 暂停。']
    ]
    const html=guide.map(([a,b])=>'<p><strong>'+a+'</strong><span>'+b+'</span></p>').join('')
    this.open('help','怎么玩',
      '<div class="help">'+html+
      '<p><strong>雪橇</strong><span>听见铃声，绕开雪橇或让它先过。</span></p>'+
      '<p>'+icon('boost')+'<span>捡到冰晶，'+(tactile?'点道具':'按 E')+'加速。</span></p>'+
      '<p>'+icon('star')+'<span>跑完两圈，试试收集六颗大星星！</span></p></div>'+
      button('done','知道了',true))
    press('done',()=>this.back())
  }
  pause(){
    this.open('pause','休息一下',button('resume','继续比赛',true)+
      '<div class="actions">'+button('pauseOptions','设置')+button('pauseHelp','怎么玩')+'</div>'+
      '<div class="actions">'+button('again','重新开始')+button('return','回到选车')+'</div>')
    press('resume',this.actions.resume);press('return',this.actions.home)
    press('again',this.actions.again)
    press('pauseOptions',()=>this.options());press('pauseHelp',()=>this.help())
  }
  prepareAwards(){
    // Keep decoded elements ready through the race, including a network drop.
    if(this.awards)return
    this.awards={}
    for(const name of ['cup','penguin','star']){
      const img=new Image()
      img.decoding='async';img.fetchPriority='low';img.alt=''
      img.src='./art/'+name+'.webp'
      img.decode().catch(()=>{img.hidden=true})
      this.awards[name]=img
    }
  }
  result(run){
    const rank=run.player.finalRank||run.player.rank
    const caption=run.stars===6?'六星闪耀！':rank===1?'冠军小车手！':'冲线成功！'
    this.open('result',caption,
      '<div class="result"><div><b>第 '+rank+' 名</b><p>'+run.stars+' / 6</p>'+
      '<small>'+menuWords[run.mode]+' · '+formatTime(run.race.raceTime)+'</small></div></div>'+
      '<div class="actions">'+button('return','回到选车')+button('again','再跑一次',true)+'</div>',true)
    const result=$('panel').querySelector('.result')
    result.prepend(rank<=3?this.awards.cup:this.awards.penguin)
    result.querySelector('p').prepend(this.awards.star)
    press('again',this.actions.again);press('return',this.actions.home)
  }
  race(run){
    this.prepareAwards()
    this.hide()
    document.body.classList.add('in-race')
    show($('garage'),false);show($('hud'),true)
    this.map??=new MiniMap(run.track)
    this.map.last=-1
    $('stars').classList.remove('full','pulse')
    this.lastFrame=-10;this.lastSpeed=-1
    for(const key of ['toast','location','countdown'])text($(key),'')
    this.locationUntil=0;this.toastUntil=0
    this.counter('3')
    this.update(run)
  }
  home(){
    this.hide()
    document.body.classList.remove('in-race')
    show($('garage'),true);show($('hud'),false)
  }
  counter(n){
    text($('countdown'),n)
    $('countdown').classList.remove('tick')
    void $('countdown').offsetWidth
    $('countdown').classList.add('tick')
  }
  message(run,msg,seconds=1.3,place=false){
    text($(place?'location':'toast'),msg)
    if(place)this.locationUntil=run.time+seconds
    else this.toastUntil=run.time+seconds
  }
  pickup(){
    $('stars').classList.remove('pulse');void $('stars').offsetWidth
    $('stars').classList.add('pulse')
  }
  update(run){
    const k=run.player
    if(run.time-this.lastFrame<1/32&&!k.finished)return
    this.lastFrame=run.time
    this.map.draw(run)
    if(this.locationUntil<=run.time)text($('location'),'')
    if(this.toastUntil<=run.time)text($('toast'),'')
    $('touch').classList.toggle('invite',run.running&&run.race.raceTime>1.2&&k.meters<-.5&&Math.abs(k.speed)<1.6)
    text($('lap'),Math.min(k.lap+1,2))
    text($('rank'),k.rank)
    text($('starCount'),run.stars)
    $('stars').classList.toggle('full',run.stars===6)
    text($('timer'),formatTime(run.race.raceTime))
    for(const id of ['btnItem','desktopItem'])$(id).classList.toggle('ready',!!k.item)
    const kmh=Math.round(Math.abs(k.speed)*3.6)
    if(this.lastSpeed!==kmh){
      text($('kmh'),kmh)
      $('speedArc').style.strokeDashoffset=100-clamp(kmh/(k.cruiseSpeed*4.3)*100,0,100)
      this.lastSpeed=kmh
    }
    $('speed').classList.toggle('fast',k.boostTime>0)
  }
}
