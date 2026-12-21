import {Journal} from './journal.mjs'
import {missions,medals} from './adventure.mjs'
import {questStyle} from './quests-style.mjs'
import {style} from './style.mjs'
import {icon,button,disc} from './icons.mjs'
import {drawMap} from './map.mjs'
import {assetURL} from './assets.mjs'
import {vehicleSpec,friends,part,parts,looks,tabs,fare,offer,stats} from './town.mjs'
import {area,district,districts,places,place,shop,ticket,gondola,hill,wheel,rideLength,distance} from './island.mjs'
const btn=button
const purse=n=>'<span class="coin">'+icon('coin',26)+'<b>'+n+'</b></span>'
const close=()=>btn('close','','x','round quiet','aria-label="关闭"')
const head=(title,extra='')=>'<div class="head"><h2>'+title+'</h2><div class="row">'+extra+close()+'</div></div>'
const extraId=id=>'data-id="'+id+'"'
const mini=(action,title,k,cls='round')=>btn(action,'',k,cls,'aria-label="'+title+'" title="'+title+'"')
const color=n=>'#'+n.toString(16).padStart(6,'0')
function swatchFor(t){
  const {id,tab}=t
  if(tab==='paint'){
    const gradient=id==='pearl'?'linear-gradient(120deg,#05ccde,#cc80f0,#ffb785)':id==='foam'?
      'linear-gradient(130deg,#83cfff,#ca92ff,#ff9fdb)':color(t.rgb)
    return '<span class="swatch finish" style="--choice:'+gradient+';--accent:'+color(t.trim)+'"></span>'
  }
  if(tab==='wheel'){
    const count=({gold:7,aqua:3,ruby:5})[id]||5
    const spokes=Array.from({length:count},(_,i)=>
      '<path transform="rotate('+i*360/count+' 24 24)" d="M22 23l1-13 4-1-1 14z" fill="'+(id==='gold'?'#ffe49e':'#cbdbf1')+'"/>').join('')
    return '<svg aria-hidden="true" width="42" height="42" viewBox="0 0 48 48"><circle cx="24" cy="24" r="22" fill="#142644" stroke="#3c5271" stroke-width="2"/>'+
      '<circle cx="24" cy="24" r="15" fill="#243353" stroke="'+color(t.rgb)+'" stroke-width="2.7"/>'+spokes+
      '<circle cx="24" cy="24" r="6.5" fill="'+color(t.rgb)+'"/><path d="M24 19l1.6 3.1 3.3.6-2.4 2.4.5 3.3-3-1.6-3 1.6.5-3.3-2.4-2.4 3.3-.6z" fill="#fffac4"/></svg>'
  }
  const symbol=['flag','cone','rocket','wing'].includes(id)?id:tab
  return '<span class="swatch" style="--choice:'+color(t.rgb)+'">'+icon(symbol,25)+'</span>'
}
const driveBtn=(action,title,k,cls='')=>btn(action,title,k,cls,'data-key="'+action+'" aria-label="'+(title||action)+'"')
const html=integrated=>`
<div id="look"></div><div id="pins"></div>
<div id="hud" class="${integrated?'integrated':''}">
  <button id="mapBtn" data-do="map" aria-label="打开星贝群岛地图"><canvas id="radar"></canvas><i>${icon('map',19)}</i></button>
  <div id="prompt"></div>
  <button id="questBtn" class="gold" data-do="book">${icon('book',21)}任务</button>
  <button id="dealerBtn" class="ocean" data-do="to-shop">${icon('garage',21)}改装</button>
  <div id="taskLayer" hidden></div>
  <div class="tools"><div id="wallet"></div>${mini('pause','暂停','pause')}</div>
  <div id="call">
    <div class="stick" id="stick"><i>${icon('person',25)}</i></div>
    <div id="turns" class="row">${driveBtn('left','','left')}${driveBtn('right','','right')}</div>
  </div>
  <div id="foot"></div>
  <div id="pedals">${driveBtn('brake','刹车','pedal','rose')}${driveBtn('gas','油门','pedal','aqua')}</div>
  <div id="vehicle"></div>
  <div id="speed"><b>0</b><small>km/h</small></div>
  <div id="hud-actions"></div>
</div>
<div id="modal" hidden></div><div id="chime" role="status" hidden></div>`
export class Interface {
  constructor(app){
    this.app=app;this.j=app.j;this.s=this.j.s;this.view=app.view
    const host=this.host=document.createElement('div')
    host.id='harbor'
    const root=this.root=host.attachShadow({mode:'open'})
    root.innerHTML='<style>'+style+questStyle+'</style>'+html(app.integrated)
    document.body.append(host)
    this.el=Object.fromEntries([...root.querySelectorAll('[id]')].map(e=>[e.id,e]))
    this.t=0;this.radarAt=-1;this.lastHud=-1;this.hideAt=0
    this.mode='';this.who=null;this.slot='paint';this.picked=null;this.pinList=[]
    this.current=new Map()
    this.journal=new Journal(this)
    this.makePins()
    this.resize()
  }
  set(id,markup){
    if(this.current.get(id)===markup)return
    this.current.set(id,markup)
    this.el[id].innerHTML=markup
  }
  resize(){
    const {clientWidth:w,clientHeight:h}=this.host
    if(w&&h)this.view.resize(w,h)
    if(this.mode==='map')this.chart()
    this.radarAt=-1
  }
  makePins(){
    const add=(action,id,text,k,c,anchor,y,r)=>{
      const pin=document.createElement('button')
      pin.dataset.do=action;pin.dataset.id=id;pin.type='button'
      pin.style.background=c;pin.innerHTML=icon(k,17)+text;pin.hidden=true
      this.pinList.push({pin,id,action,anchor,y,r})
      this.el.pins.append(pin)
    }
    for(const f of friends)add('friend',f.id,f.name,'chat','#117bb2',()=>this.j.passenger(f.id),f.kind==='rabbit'?3.01:2.75,30)
    for(const m of missions)add('brief',m.id,m.type,m.icon,m.color,()=>place(m.place),4.55,43)
    add('wheel',0,'坐摩天轮','wheel','#d14b77',()=>ticket,2.59,32)
    add('garage',0,'改装','garage','#136ccc',()=>shop,2.53,36)
    add('car',0,'上车','car','#215993',()=>this.s.car,1.76,34)
    add('guide',0,'到这里','flag','#df7020',()=>this.j.goal,5.8,77)
  }
  pins(){
    const j=this.j,s=this.s
    const near=j.closest()
    for(const o of this.pinList){
      const p=o.anchor(),d=p?distance(j.focus,p):Infinity
      const hide=d>o.r||s.mission&&o.action!=='guide'&&o.action!=='car'||
        o.action==='brief'&&(!!s.job||d<3||o.id==='lights'&&medals(s)<6)||o.action==='wheel'&&!j.byWheel||o.action==='friend'&&(o.id===s.job?.who||s.riding&&d<3.5)||
        o.action==='car'&&(s.riding||d<6||s.job&&d<5.36)||o.action==='guide'&&(j.atGoal||!s.riding)
      if(hide){if(!o.pin.hidden)o.pin.hidden=true;continue}
      const pt=this.view.project(p,o.y)
      const ok=pt.visible&&!(pt.x<166&&pt.y<225)&&pt.y>(this.view.width<this.view.height?165:64)&&pt.y<this.view.height-65
      if(o.pin.hidden===ok)o.pin.hidden=!ok
      if(ok){
        o.pin.classList.toggle('hot',o.action==='friend'&&near===o.id&&!s.riding&&!s.job)
        const x=Math.round(pt.x),y=Math.round(pt.y)
        if(x!==o.screenX||y!==o.screenY){
          o.screenX=x;o.screenY=y
          o.pin.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-100%)'
        }
      }
    }
  }
  prompt(){
    const j=this.j,s=this.s,p=j.goal,near=j.closest(),friend=friends[near]
    let top='',bottom='',mark='',act='map',label='地图',symbol='map'
    if(p){
      mark=disc(p)
      top=s.job?'送'+friends[s.job.who].name+'去'+p.name:'去'+p.name
      if(s.riding){
        bottom=j.atGoal?(j.canFinish?'停好啦，送乘客下车':'松开油门，慢慢停下'):'还剩 '+Math.ceil(j.route.total)+' 米'+(s.job?' · 车费 '+fare(s):'')
      }else bottom=j.nearCar?'上车就能出发':'走到车旁或点一下带路'
      if(j.canFinish){act='finish';label='送达';symbol='check'}
      else{act='guide';label=j.autoMoving?'停下':'带路';symbol=j.autoMoving?'pause':'route'}
    }else if(!s.riding&&friend){
      top=friend.name+'在招手';bottom=s.trips?'聊聊下一站去哪儿':'和小伙伴聊一聊'
      mark='<i class="ht-disc">'+icon('chat')+'</i>'
      act='talk';label='对话';symbol='chat'
    }else if(j.byWheel&&!j.foot&&!s.job&&!s.riding){
      top='彩虹摩天轮';bottom='从空中看看星贝镇'
      mark=disc(place(4));act='wheel';label='坐一圈';symbol='wheel'
    }else if(j.atShop){
      top='星贝车行';bottom='试试新颜色和零件'
      mark=disc(place(0));act='garage';label='进店';symbol='garage'
    }else if(j.foot){
      top='正在走过去';bottom='摇杆可以自己控制';act='guide';label='停下';symbol='pause'
    }else{
      let nearestPlace=places[0]
      for(const q of places)if(distance(j.focus,q)<distance(j.focus,nearestPlace))nearestPlace=q
      top=distance(j.focus,nearestPlace)<19?nearestPlace.name:district(j.focus).name+' · 自由探索'
      bottom=s.riding&&friend?'停车下车，和'+friend.name+'聊天':s.trips?'已送达 '+s.trips+' 次 · 金贝壳 '+s.shells.length+'/'+places.length:'找招手的朋友，载客赚金币'
      mark='<i class="ht-disc">'+icon(s.trips?'shell':'compass')+'</i>'
    }
    const key=[top,act,label,mark].join('/')
    if(key!==this.promptKey){
      this.el.prompt.innerHTML=mark+'<span class="tip"><b>'+top+'</b><small></small></span>'+btn(act,label,symbol,'gold')
      this.promptKey=key
    }
    const small=this.el.prompt.querySelector('small')
    if(small.textContent!==bottom)small.textContent=bottom
  }
  actions(){
    this.el.dealerBtn.hidden=!!(this.s.mission||this.j.goal||this.j.atShop||this.j.autoMoving)
    if(this.journal.hud())return
    const j=this.j,s=this.s,e=this.el,ride=s.riding
    const horn=s.vehicle==='bubble-rescue'?btn('horn','吹泡泡','soap','aqua'):mini('horn','按喇叭','horn')
    e.stick.hidden=e.foot.hidden=ride
    e.turns.hidden=e.pedals.hidden=e.vehicle.hidden=e.speed.hidden=!ride
    this.set('wallet',purse(s.coins))
    if(s.mission){
      this.set('vehicle',ride?horn+btn('leave','下车','person','ocean'):'')
      this.set('foot',ride?'':btn('car','上车','car','ocean'))
      this.set('hud-actions','')
      e.speed.hidden=true;this.prompt()
      return
    }
    if(ride){
      const n=String(Math.round(Math.abs(j.speed)*3.6))
      if(n!==this.prevKmh){e.speed.firstChild.textContent=n;this.prevKmh=n}
      this.set('vehicle',horn+btn('leave','下车','person','ocean'))
      this.set('hud-actions',j.canFinish?btn('finish','送达 +'+fare(s),'flag','gold'):
        j.atShop&&!s.job&&j.canExit?btn('garage','进车行','garage','gold'):'')
      e.speed.hidden=!!this.current.get('hud-actions')
    }else{
      const id=j.closest(),f=friends[id]
      const main=j.atShop&&!s.job?btn('garage','进车行','garage','gold'):
        f&&!s.job?btn('talk','和'+f.name+'聊','chat','gold'):j.byWheel&&!j.foot?btn('wheel','坐一圈','wheel','gold'):''
      const carBtn=j.nearCar?btn('board','上车','car',main?'ocean':'gold'):btn('car','找车','car','ocean')
      this.set('foot',carBtn+main)
      this.set('hud-actions','')
    }
    this.prompt()
  }
  toast(message,k='',duration=2.24){
    this.hideAt=this.t+duration
    const chime=this.el.chime;chime.hidden=false
    chime.innerHTML=(k?icon(k):'')+'<span>'+message+'</span>'
  }
  update(dt){
    this.t+=dt
    if(this.t>this.hideAt&&!this.el.chime.hidden)this.el.chime.hidden=true
    if(this.mode==='ride'){
      const time=this.view.rideTime
      const height=Math.round(gondola(time).y-hill(wheel.x,wheel.z))
      const r=this.el.modal.querySelector('b')
      r.textContent=height+' 米'
      this.el.modal.querySelector('i').style.width=(100*time/rideLength)+'%'
      if(time>=rideLength){
        this.close()
        this.toast('到站啦，继续探索小镇吧！','wheel')
      }
    }
    if(this.mode)return
    if(this.app.adv.serving){this.journal.stall();return}
    if(this.app.adv.active){
      if(this.t-this.lastHud>=.036){this.lastHud=this.t;this.actions()}
      return
    }
    this.pins()
    if(this.t-this.lastHud>=.073){
      this.lastHud=this.t;this.actions()
    }
    if(this.t-this.radarAt>=.146){
      this.radarAt=this.t;drawMap(this.el.radar,this.j)
    }
  }
  open(mode,markup){
    this.app.input?.reset()
    this.j.halt()
    this.mode=mode
    this.el.hud.hidden=!!mode
    this.el.pins.hidden=!!mode||this.app.adv.active
    this.el.modal.hidden=!mode;this.el.modal.dataset.mode=mode
    this.el.modal.innerHTML=markup||''
    this.el.chime.hidden=true
    this.lastHud=this.radarAt=-1
  }
  close(){
    if(this.mode==='shop')this.view.actors.fit(this.s.build)
    this.who=null
    this.app.sound.stopVoice()
    this.open('')
    this.actions()
  }
  talk(who,more=false){
    const {s,j}=this,f=friends[who]
    if(!f||s.riding||s.job||s.mission||distance(j.focus,j.passenger(who))>6.35)return
    const job=offer(s,who)
    if(!job)return
    const p=place(job.to)
    const mission=missions.find(m=>m.who===who&&m.place===s.positions[who])||missions.find(m=>m.who===who)||missions.find(m=>m.place===s.positions[who])
    const msg=more?f.chat+'  '+p.story:
      (s.trips&&who===0?'好久不见，一起去兜风吧。':f.welcome)+' 能送我去'+p.name+'吗？'
    this.who=who
    this.open('talk','<section class="panel talk"><div class="head"><div class="row"><span class="name" style="background:'+color(f.shirt)+'">'+f.name+'</span>'+
      mini('read','听一听','audio','quiet round')+'</div>'+close()+'</div><div class="inside"><p>'+msg+'</p>'+
      (mission?btn('brief',mission.name+'  ›',mission.icon,'invite',extraId(mission.id)):'')+
      '<div class="bar job"><div class="row">'+disc(p)+'<b>'+p.name+'</b></div><strong>'+icon('coin')+'+'+fare(s,job)+'</strong></div>'+
      '<div class="dialog-actions">'+btn('more',more?'问去哪儿':'再聊聊','chat','quiet')+btn('take','好呀，出发','car','gold')+'</div></div></section>')
    this.more=more;this.message=msg
    this.app.sound.talk(msg,who)
  }
  confetti(){
    for(let i=0;i<32;i++){
      const a=document.createElement('i'),k=i*.71,r=21+i%7*4
      a.className='spark'
      a.style.cssText='--a:'+Math.sin(k)*r+'vw;--b:'+Math.cos(k)*r+'vh;--c:'+Math.sin(k)*(r+8)+'vw;--d:54vh;background:'+['#1cdada','#f45a89','#ffd231','#8e6dff'][i%4]+';animation-delay:'+i*.009+'s'
      this.el.modal.append(a)
    }
  }
  reward(job){
    const f=friends[job.who],p=place(job.to)
    this.open('reward','<section class="panel reward">'+disc(p,39)+'<h2>到达'+p.name+'！</h2><p>'+f.name+'说「谢谢你送我一程！」</p><b class="value">'+icon('coin',39)+'+'+job.reward+'</b><div class="dialog-actions">'+btn('close','继续探索','','quiet')+btn('to-shop','去改车','garage','gold')+'</div></section>')
    if(job.to===4)this.el.modal.querySelector('.reward').insertAdjacentHTML('beforeend',btn('wheel','坐一圈摩天轮','wheel','aqua'))
    this.confetti()
    this.app.sound.talk('到达'+p.name+'。谢谢你，收好车费！',job.who)
  }

  ride(){
    this.open('ride','<div class="ride-top"><div class="row">'+icon('wheel')+'彩虹摩天轮　<b>2 米</b></div><div class="progress"><i></i></div></div>'+btn('close','回到地面','leave','ocean'))
    this.app.sound.play('visit')
  }
  pause(){
    const {s}=this
    this.open('pause','<section class="panel pause">'+head(icon('compass')+'星贝群岛')+
      '<div class="inside"><div class="summary"><span>'+icon('flag')+'送达 <b>'+s.trips+'</b></span><span>'+icon('shell')+'金贝壳 <b>'+s.shells.length+'/'+places.length+'</b></span></div>'+
      '<p class="how">点小伙伴就能走过去聊天。接客后上车，跟着金箭头开，或点「带路」。下车后靠近金贝壳可得 10 枚金币。</p>'+
      '<div class="row">'+btn('mute',this.app.sound.muted?'打开声音':'关闭声音',this.app.sound.muted?'mute':'audio','quiet')+
      btn('recall','叫车回路上','car','quiet')+'</div>'+
      (s.job?btn('cancel','取消这趟接送','x','quiet'):this.j.goal?btn('cancel','取消导航','x','quiet'):'')+
      '<div class="row">'+btn('exit',this.app.integrated?'回首页':'回封面','home','quiet')+btn('close','继续探索','go','gold')+'</div></div></section>')
  }
  map(id){
    const {s,j}=this
    if(id==null){
      id=j.goal?.id??[...places].sort((p,q)=>distance(p,j.focus)-distance(q,j.focus))[0].id
    }
    this.selected=id
    const overlook=id===-1,zone=overlook?-1:area(id)
    const marks=overlook?districts.map(d=>btn('region',disc(d,21)+'<b>'+d.name+'</b>','','',extraId(d.id))).join(''):
      places.filter(p=>area(p.id)===zone).map(p=>btn('selectPlace',disc(p,18)+'<b>'+p.name+'</b>'+
      (s.positions.includes(p.id)&&p.id!==s.positions[s.job?.who]?'<i class="wave"></i>':''),'',id===p.id?'on':'',extraId(p.id))).join('')
    const strip=btn('overview','全图','map',overlook?'on':'')+
      districts.map(d=>btn('region',d.name,'',d.id===zone?'on':'',extraId(d.id))).join('')
    const p=place(id),who=s.positions.indexOf(id),f=s.job?.who===who?null:friends[who]
    const action=s.job?'带路去'+j.goal.name:id===0?'去车行':'去这里'
    this.open('map','<section class="panel chart">'+head(icon('map',24)+'星贝群岛 · '+s.visited.length+'/'+places.length,purse(s.coins))+
      '<div class="regions">'+strip+'</div><div class="chart-body"><div id="chart-canvas" class="'+(overlook?'overview':'')+'"><canvas></canvas>'+marks+'</div>'+
      (overlook?'':
      '<div class="map-info"><div class="row">'+disc(p)+'<div><h3>'+p.name+'</h3><small>'+(f?f.name+'在等车':'可以自由游玩')+'</small></div></div>'+
      '<p>'+p.story+'</p><div class="row how">'+icon('shell',19)+(s.shells.includes(id)?'金贝壳已找到':'找找'+p.hint)+'</div>'+
      btn('goPlace',action,'route','gold')+(s.job?'':j.goal?btn('cancel','取消导航','','quiet','id="cancelNav"'):'')+'</div>')+'</div></section>')
    this.chart()
  }
  chart(){
    drawMap(this.el.modal.querySelector('#chart-canvas canvas'),this.j,this.selected,true)
  }
  fleet(loading=''){
    const cars=this.app.garage.map(v=>{
      const z=v.slot,id=v.id
      const caption=id===loading?'开来啦…':v.name
      const photo=id==='bubble-rescue'?'background:center/contain no-repeat url(\''+assetURL('garage/bubble-rescue-mini.webp')+'\')':
        'background-position:'+(z%3*50)+'% '+Math.floor(z/3)*50+'%'
      return btn('swap','<span style="'+photo+'"></span><b>'+caption+'</b>'+
        (id===this.s.vehicle?icon('check',19):''),'',id===this.s.vehicle?'on':'',extraId(id)+(loading?' disabled':''))
    }).join('')
    this.open('fleet','<section class="panel fleet">'+head(icon('car')+'我的赛车 · '+this.app.garage.length)+
      '<div class="cars">'+cars+'</div><small>每辆车独立保存搭配，买过的零件都能共用。</small></section>')
    this.el.modal.querySelector('.cars').style.setProperty('--cars','url("'+assetURL('garage/fleet.webp')+'")')
  }
  shop(tab='paint',selected=this.s.build[tab]){
    if(!this.j.atShop||!this.j.canExit)return
    const {s}=this
    if(this.mode!=='shop'||tab!==this.slot)this.view.previewPart(tab)
    this.slot=tab;this.picked=selected
    const p=part(selected),fitted=s.build[tab]===selected,bought=s.owned.includes(p.id)
    const locked=['pearl','frost','foam'].includes(p.id)&&!bought
    const money=bought?0:p.cost
    const values=stats(p.id)
    const info=locked?p.hint:
      tab==='kit'?p.hint+' · '+Math.round(values.speed*3.6)+' km/h':fitted?'正在使用':bought?'已拥有 · 免费切换':'可先预览，再决定购买'
    const [theme,...matches]=looks[s.vehicle]
    const tabsHtml=Object.keys(tabs).map(k=>btn('tab',tabs[k],k==='wheel'?'tire':k,k===tab?'on':'',extraId(k))).join('')
    const list=parts.filter(t=>t.tab===tab&&t.id!=='factory'&&t.id!=='frost'&&t.id!=='foam'&&(t.id!=='cone'||s.owned.includes('cone'))).map(t=>{
      const badge=s.build[tab]===t.id?'<small>使用中</small>':s.owned.includes(t.id)?'<small>已拥有</small>':
        '<i>'+(t.id==='pearl'?icon('shell',13)+'11 枚':icon('coin',14)+t.cost)+'</i>'
      const swatch=swatchFor(t)
      const tip=matches.includes(t.id)?'<em class="favorite" aria-label="推荐">'+icon('star',14)+'</em>':''
      return btn('pick',tip+swatch+'<b>'+t.name+'</b>'+badge,'',t.id===selected?'on':'',extraId(t.id))
    }).join('')
    const desc=fitted?'已装备':locked?'集齐解锁':s.coins<money?'还差 '+(money-s.coins):bought?'换上':'购买 '+money
    this.view.actors.fit({...s.build,[tab]:locked?s.build[tab]:p.id})
    this.open('shop','<section class="panel tune">'+head(icon('garage')+'星贝车行',purse(s.coins))+
      '<div class="inside"><div class="tabs">'+tabsHtml+'</div><div class="catalog'+(tab==='tail'&&s.owned.includes('cone')?' extended':'')+'" data-tab="'+tab+'">'+list+'</div>'+
      '<div class="selection"><span><strong>'+p.name+'</strong><small>'+info+'</small></span>'+
      btn('buy',desc,fitted?'check':locked?'shell':money?'coin':'check',fitted?'aqua':'gold',fitted||s.coins<money||locked?'disabled':'')+
      '</div></div></section><div class="fleet-controls">'+btn('fleet',vehicleSpec(s.vehicle).name+'  ›','car','ocean')+
      (tab==='paint'?btn('pick','原厂色','rotate',selected==='factory'?'gold':'quiet',extraId('factory'))+
        (s.owned.includes('foam')?btn('pick','泡泡','soap',selected==='foam'?'gold':'quiet',extraId('foam')):'')+
        (s.owned.includes('frost')?btn('pick','雪花','snow',selected==='frost'?'gold':'quiet',extraId('frost')):''):'')+
      '</div><div class="shop-note row">'+(tab==='kit'?icon('rotate',18)+'拖动车辆转一转':icon('star',17)+theme+'搭配 · 拖动旋转')+'</div>')
  }
  dispose(){this.host.remove()}
}
