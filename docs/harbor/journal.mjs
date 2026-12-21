import {flavors} from './sundae.mjs'
import {icon,button as btn,disc} from './icons.mjs'
import {place,wrap,distance,bearing} from './island.mjs'
import {friends} from './town.mjs'
import {tour,chapter,animals,cards,medals,reward,unlocked,totals,keys,tones,shots,stars} from './adventure.mjs'

const attribute=id=>'data-id="'+id+'"'
const close=()=>btn('close','','x','round quiet','aria-label="关闭"')
const rank=n=>'<span class="rank" aria-label="'+n+' 星">'+[1,2,3].map(i=>'<i class="'+(i<=n?'full':'')+'">'+icon('star',18)+'</i>').join('')+'</span>'
const header=(m,right='')=>'<div class="head"><h2>'+m+'</h2><div class="row">'+right+close()+'</div></div>'
const swatch=n=>'#'+n.toString(16).padStart(6,'0')
const time=v=>(v/10).toFixed(1)+' 秒'
const coin=v=>'<b class="prize">'+icon('coin',19)+'+'+v+'</b>'
const levels=['1','2','3','4']
const heading=(name,k)=>icon(k,23)+name
const keyClass=(n)=>'style="--hue:'+swatch(tones[n])+'" '
const drawings={
  wash:'<path d="M36 62 20 54l17-8-9-16 19 4 6-17 9 15" fill="#ffac36" stroke="#df6636" stroke-width="3"/><path d="M40 94V69Q19 43 54 32q27-8 33 16c29-3 27 29 1 28H69q-1 16-15 21" fill="#61e7b0" stroke="#166c65" stroke-width="4"/><path d="M54 49q3-9 9 0m9 14q9 10 17 0" fill="none" stroke="#28505a" stroke-width="4"/><ellipse cx="57" cy="59" rx="6" ry="4" fill="#f59776"/><g stroke="#fff" stroke-width="3"><g fill="#9aeaff" fill-opacity=".8"><circle cx="26" cy="80" r="12"/><circle cx="92" cy="90" r="18"/><circle cx="94" cy="29" r="10"/><circle cx="63" cy="91" r="7"/></g><path d="m20 78 3-4m58 15 4-6m4-54 3-4"/></g>',
  sundae:'<path d="M44 58h49L71 108Q68 116 64 108Z" fill="#ffb12f"/><path d="M52 73l20 22m9-22L62 95M61 73l15 16m-4-16L57 89" stroke="#de7627" stroke-width="3"/><circle cx="53" cy="50" r="23" fill="#58ecbb"/><circle cx="84" cy="50" r="23" fill="#ffe879"/><circle cx="68" cy="30" r="25" fill="#ff91ab"/><circle cx="58" cy="20" r="6" fill="#ffeff5"/><path d="M51 68H86" stroke="#ffdb80" stroke-linecap="round" stroke-width="10"/>',
  nest:'<path d="M0 94Q18 43 47 89Q89 57 134 85V115H0" fill="#48b876"/><ellipse cx="69" cy="88" rx="51" ry="20" fill="#b96329"/><ellipse cx="69" cy="83" rx="50" ry="16" fill="#f99433"/><path d="M39 59C50 25 75 13 92 46S98 90 67 90Q25 89 39 59" fill="#fffcde"/><g fill="#53ca93"><ellipse cx="47" cy="66" rx="8" ry="12"/><circle cx="71" cy="48" r="10"/><circle cx="87" cy="76" r="9"/></g><path d="M24 82q46 21 89 0" fill="none" stroke="#ffc642" stroke-width="7"/>',
  rescue:'<path d="M0 75q16-12 34 0t34 0 33 0 33 0v38H0" fill="#31c6e6"/><ellipse cx="66" cy="84" rx="46" ry="16" fill="#fd6734"/><path d="M33 78a34 34 0 1 1 67 0q-31 14-67 0" fill="#fff3d6"/><ellipse cx="66" cy="69" rx="25" ry="14" fill="#fff"/><path d="M41 56h.1M89 56h.1M65 65h3" stroke="#172442" stroke-width="8"/><path d="M62 72q4 4 9 0" fill="none" stroke="#172442" stroke-width="3"/><path d="M34 91l12 6m42 0 12-6" stroke="white" stroke-width="9"/>',
  rally:'<path fill="#ecfaff" d="M0 80 34 25l23 36 25-46 52 67v30H0"/><path fill="#aadcfb" d="M34 25l-6 42 29-6zM82 15v57l41 1z"/><path d="M53 106 78 60H43L21 106" fill="#729dc7"/><path d="m33 87 8-49m46 50L79 36" stroke="#263967" stroke-width="5"/><path d="M41 40h37l3 16-43 1" fill="#ec413c"/><path d="m43 44 28 0m-24 8h34" stroke="white" stroke-width="5" stroke-dasharray="6 9"/>',
  flight:'<g transform="rotate(-19 64 62)"><path d="M65 56 35 20H17l15 38" fill="#fabc1b"/><path d="M9 31h17l12 20q73-18 74 6 2 20-49 14L15 62Z" fill="#f74843"/><path d="m51 60-29 33h24l34-31" fill="#ffbf24"/><path d="m57 48q0-23 17-16 7 3 12 14" fill="#2468a0"/><path d="M101 45v23" stroke="#ffdc4d" stroke-width="10"/><path d="M115 35v46" stroke="#294871" stroke-width="6"/><circle cx="115" cy="58" r="6" fill="#ff8621"/></g>',
  chime:'<path d="M16 95 8 59l11-20 15 18 8 39" fill="#79deff"/><path d="M32 95 27 38l14-20 15 20 4 57" fill="#c0fbff"/><path d="m77 97 13-56 17-15 8 22-13 48" fill="#91b5ff"/><path d="M62 78V33l38-9v42" fill="none" stroke="#ffe057" stroke-width="8"/><g fill="#ffc12b"><ellipse cx="52" cy="78" rx="15" ry="11"/><ellipse cx="90" cy="66" rx="15" ry="11"/></g>',
  photo:'<rect x="41" y="27" width="49" height="28" rx="8" fill="#294275"/><rect x="19" y="39" width="94" height="57" rx="13" fill="#293764"/><rect x="19" y="34" width="94" height="52" rx="11" fill="#ffc427"/><circle cx="65" cy="63" r="25" fill="#fff"/><circle cx="65" cy="63" r="19" fill="#1172bb"/><circle cx="60" cy="56" r="8" fill="#acfcff"/><circle cx="99" cy="47" r="5" fill="#ed524b"/>',
  lights:'<path d="m44 97 12-54h21l12 54" fill="white"/><path d="M50 73h34m-28-21h22" stroke="#fd513e" stroke-width="11"/><path d="M42 31 65 10l26 21" fill="#ff5656"/><path d="M51 31h30v13H51z" fill="#ffcf31"/><path d="M51 35 9 22v31zm30 0 42-13v31z" fill="#fff3ae"/>'
}
function art(m){
  return '<svg class="art" aria-hidden="true" viewBox="0 0 132 112" stroke-linejoin="round" stroke-linecap="round"><circle cx="67" cy="59" r="48" fill="#fff" opacity=".21"/><path d="m112 19 2 6 7 3-7 2-2 7-2-7-7-2 7-3zm-91-6 2 5 5 2-5 2-2 6-2-6-5-2 5-2z" fill="#fff"/>'+drawings[m.id]+'</svg>'
}
export class Journal{
  constructor(ui){
    this.ui=ui;this.a=ui.app.adv;this.s=this.a.s
  }
  menu(){
    const s=this.s,progress=medals(s)
    const list=cards.map(m=>{
      const score=s.book[m.id]?.stars||0
      return btn('brief',art(m)+'<span><b>'+m.name+'</b><small>'+m.type+'</small>'+(score?rank(score):coin(m.reward))+'</span>','','case',attribute(m.id)+' style="--tint:'+m.color+'"')
    }).join('')
    const earned=progress===6
    const soap=s.vehicle==='bubble-rescue'?btn('brief','恐龙泡泡浴','soap','wash-call',attribute('wash')):''
    const prize=btn('brief',icon(earned?'spark':'lock')+'点亮星灯塔 <b>'+progress+' / 6</b>'+(earned?icon('go'):''),'','crescent '+(earned?'ready':''),attribute('lights'))
    this.ui.open('book','<section class="panel logbook">'+header(heading('冒险任务','book'),
      soap+'<b class="stars">'+icon('star',17)+stars(s)+'</b>')+'<div class="board">'+list+'</div><div class="shelf">'+
      btn('brief',icon('cone',24)+'冰淇淋巡游'+(s.book.sundae?'<b>'+icon('check',16)+'</b>':''),'','vending',attribute('sundae'))+prize+btn('album','相册','camera','quiet')+'</div></section>')
  }
  brief(id){
    const s=this.s,m=chapter(id)
    if(!m)return
    this.selected=m
    const record=s.book[id],ok=unlocked(s,id)
    if(id==='wash'&&!ok)return
    const line=ok?m.intro:'先完成上面的六个冒险任务，再和伙伴们一起点亮星灯塔吧。'
    const alternatives=s.job?'载客中，先把小伙伴送到目的地吧。':s.mission?'正在执行任务，完成后再来吧。':''
    const play=!ok?btn('book','去集徽章','star','gold'):alternatives?
      btn('close',s.job?'继续接送':'继续任务','go','gold'):
      (record&&['flight','rescue'].includes(id)?btn('free',m.prize,m.icon,'aqua',attribute(id)):'')+
        btn('journey','开车去','route','quiet',attribute(id))+btn('begin',record?'再玩一次':'马上开始','go','gold',attribute(id))
    this.ui.message=line
    this.ui.open('brief','<section class="panel brief" style="--tint:'+m.color+'">'+
      '<div class="story-art">'+art(m)+'<b>'+icon('pin',17)+place(m.place).name+'</b></div>'+
      '<div class="story"><div class="head">'+btn('book','任务册','back','quiet')+close()+'</div>'+
      '<div class="story-copy"><h2>'+m.name+'</h2><div class="row">'+btn('listen',friends[m.who].name,'audio','listen')+'<p>'+line+'</p></div>'+
      '<div class="benefits">'+coin(reward(s,id))+'<b>'+icon('gem',17)+(record?'已获得 ':'解锁 ')+m.prize+'</b></div>'+
      (record?'<div class="row best">'+rank(record.stars)+'最佳 '+time(record.best)+' · 完成 '+record.rounds+' 次</div>':'')+
      (alternatives?'<small>'+alternatives+'</small>':'')+
      '</div><div class="story-actions">'+play+'</div></div></section>')
    this.ui.app.sound.talk(line,m.who)
  }
  album(){
    const s=this.s
    const list=shots.map((p,i)=>{
      const img=this.ui.app.photos.get(i)
      const picture=img?'<img alt="'+p.label+'" src="'+img+'">':icon('camera',32)
      return '<figure><div>'+picture+'</div><figcaption>'+p.label+'</figcaption></figure>'
    }).join('')
    const toggle=(id,k,name,kind)=>s.book[id]?btn('toggle',(s[k]?'收起':'带上')+name,kind,'quiet',attribute(k)):''
    this.ui.open('album','<section class="panel albums">'+header(heading('旅行相册','camera'),btn('book','任务册','book','quiet'))+
      '<div class="postcards">'+list+'</div><div class="shelf">'+
      toggle('nest','buddy','小恐龙','dino')+toggle('lights','glow','流星','spark')+btn('brief','去拍照','camera','gold',attribute('photo'))+'</div></section>')
  }
  award({id,pay,rating,time:stamp,record,first}){
    const m=chapter(id),final=medals(this.s)===6&&!this.s.book.lights
    const call=final?btn('brief','去点灯','spark','aqua',attribute('lights')):btn('book','任务册','book','aqua')
    this.ui.open('award','<section class="panel award" style="--tint:'+m.color+'">'+close()+
      '<div class="rosette">'+icon(m.icon,38)+'</div><h2>'+m.name+' · 完成！</h2>'+rank(rating)+
      '<div class="earned">'+coin(pay)+'<strong>'+icon('gem',19)+(first?'解锁 '+m.prize:'最佳 '+time(record.best))+'</strong></div>'+
      '<p>'+friends[m.who].name+'说「太棒啦！」　用时 '+time(stamp)+'</p>'+
      '<div class="story-actions">'+btn('close','去探索','','quiet')+call+btn('to-shop','改装','garage','gold')+'</div></section>')
    this.ui.confetti()
    this.ui.app.sound.talk('太棒啦！'+(first?'解锁了'+m.prize:'又多了一枚徽章'),m.who)
  }
  stall(state=''){
    const {a,ui}=this,{who,scoops}=a.order,customer=friends[who]
    ui.who=who
    const n=a.q.taken,ready=n===scoops.length
    const label=state==='retry'?'再看看下一个图案！':ready?'做好啦！':'从左往右放冰淇淋'
    const sequence=scoops.map((c,i)=>{
      const f=flavors[c],active=i===n?' current':i<n?' filled':''
      return '<span class="taste'+active+'" style="--base:'+f.base+';--shade:'+f.shade+'">'+icon(i<n?'check':f.symbol,24)+'</span>'
    }).join(icon('right',14))
    const choices=flavors.map((f,i)=>btn('scoop',icon(f.symbol,23)+f.name,'','flavor',attribute(i)+
      ' style="--base:'+f.base+';--shade:'+f.shade+'"')).join('')
    const stack=scoops.slice(0,n).map((c,i)=>{
      const f=flavors[c],y=82-26*i
      return '<g transform="translate(50 '+y+')"><ellipse rx="28" ry="22" fill="'+f.shade+'"/><ellipse cy="-4" rx="27" ry="21" fill="'+f.base+'"/><ellipse cx="-12" cy="-12" rx="9" ry="5" fill="white" opacity=".4"/><path d="M-20 4l6 2M2-14l5 5M15-4l-4 5" stroke="#fff6bb" stroke-width="4" stroke-linecap="round"/></g>'
    }).join('')
    const cone='<svg class="dessert" viewBox="0 0 100 154"><path d="M25 88h50L53 148q-3 6-6 0Z" fill="#f7a53b"/><path d="M33 103l22 25m-13-25 17 16m8-16-22 25m13-25-17 16" fill="none" stroke="#cd6e20" stroke-width="2.6"/><rect x="22" y="88" width="56" height="12" rx="6" fill="#ffce65"/>'+stack+'</svg>'
    ui.open('stall','<section class="panel talk stall"><div class="head"><h2>'+icon('cone',24)+customer.name+'的甜筒</h2><div class="row">'+
      '<b>'+(a.stage+1)+' / 3</b>'+btn('pause','','pause','round quiet','aria-label="暂停"')+'</div></div>'+
      '<div class="inside"><div class="recipe">'+cone+'<div><b>'+label+'</b><div class="steps">'+sequence+'</div></div></div>'+
      '<div class="mixture">'+(ready?btn('serve','递给'+customer.name,'heart','gold'):choices)+'</div></div></section>')
    if(!state)ui.app.sound.talk('我想要'+scoops.map(i=>flavors[i].name).join('、')+'口味的甜筒！',who)
    if(state==='retry')ui.app.sound.play('bump')
  }
  options(){
    const {q,info:m}=this.a
    if(!q)return
    const racing=m.id==='rescue'&&!q.free||m.id==='rally'
    const text=q.free?(m.id==='flight'?'推摇杆转弯、升高或降低。':'按住油门出海，左右转弯，松手就停。'):m.intro
    this.ui.open('stop','<section class="panel pause">'+header(disc(m)+(q.free?m.prize:m.name))+
      '<div class="inside"><p class="how">'+text+'</p><div class="row">'+
      btn('mute',this.ui.app.sound.muted?'打开声音':'关闭声音',this.ui.app.sound.muted?'mute':'audio','quiet')+
      (racing?btn('steering',this.a.assist?'辅助转向 · 开':'辅助转向 · 关','tire','quiet'):'')+
      btn('exit',this.ui.app.integrated?'回首页':'回封面','home','quiet')+
      '</div><div class="row">'+btn('quit',q.free?(m.id==='flight'?'降落机场':'返回码头'):'退出任务','leave','quiet')+btn('close','继续','go','gold')+'</div></div></section>')
  }
  // Build the buttons once per activity. Only progress, orientation and key
  // highlights change during a tick. A held touch never loses its target.
  hud(){
    const {a,ui}=this,{el:e}=ui,k=a.kind,step=a.stage
    const q=a.q,info=a.info,task=e.taskLayer
    const key=k+(q?.free?'Free':'')+(a.washing?'bath':'')
    if(key!==this.key){
      this.key=key
      e.hud.dataset.quest=k
      task.hidden=!k
      e.questBtn.hidden=!!k
      e.mapBtn.hidden=e.prompt.hidden=e.wallet.hidden=!!k
      e.pins.hidden=!!k
      if(!k){
        e.stick.firstChild.innerHTML=icon('person',25)
        e['hud-actions'].hidden=false
        task.innerHTML=''
        return false
      }
      const guide=(label,cls='ocean')=>btn('help',label,'aim',cls)
      const active=!!q.free,fly=k==='flight',drive=a.isDriving,stick=fly||k==='nest'
      e.turns.hidden=e.pedals.hidden=!drive
      e.stick.hidden=!stick
      e.speed.hidden=e.vehicle.hidden=e.foot.hidden=e['hud-actions'].hidden=true
      const symbol=k==='nest'?'person':fly?'plane':'car'
      e.stick.firstChild.innerHTML=icon(symbol,25)
      const tag=active?info.prize:info.name
      const needle=k==='nest'||drive&&!active?'<div class="pointer"><i>'+icon('route',25)+'</i><b></b></div>':''
      const aim=k==='photo'?'<div class="lens"><i></i></div>':''
      const badges=['dino','snow','plane','garage']
      const keyboard=k==='chime'||k==='lights'?'<div class="keys">'+tones.map((t,i)=>btn(k==='chime'?'press':'fire',
        k==='chime'?'<b>'+levels[i]+'</b>'+keys[i]:icon(badges[i],29),'','key',keyClass(i)+attribute(i))).join('')+'</div>':''
      const extra=active?btn('dock',fly?'降落':'上岸','leave','ocean')+guide(fly?'环岛观光':'对准码头','gold'):k==='chime'?'<div class="notes"></div>'+btn('help','再听一次','audio','ocean'):
        k==='photo'?guide('对准')+btn('shutter','拍照','camera','gold'):
        k==='wash'?(a.washing?btn('horn','吹泡泡','soap','gold'):btn('help','带路','route','gold')):
        k==='lights'?'':k==='sundae'?btn('help','带路','route','gold'):k==='nest'?guide('帮我找','gold'):drive?guide(k==='rally'?'回正':'对准'):guide('帮我飞','gold')
      task.innerHTML='<div class="objective">'+disc(info)+'<div><b>'+tag+'</b><small></small></div>'+
        (active?'':'<strong></strong>')+'</div>'+needle+aim+keyboard+'<div class="aids">'+extra+'</div>'
      if(a.washing)task.querySelector('.aids').classList.add('bath')
      this.small=task.querySelector('small')
      this.num=task.querySelector('strong')
      this.pointer=task.querySelector('.pointer')
      this.keys=task.querySelectorAll('.key')
      this.hints=task.querySelector('.notes')
      this.lens=task.querySelector('.lens')
      this.lights=''
    }
    if(!k)return false
    let hint=''
    if(this.num)this.num.textContent=(a.finale?4:step)+' / '+totals[k]
    if(this.pointer){
      const h=k==='nest'?ui.view.yaw:a.focus.h
      this.pointer.firstChild.style.transform='rotate('+wrap(bearing(a.focus,a.point)-h)+'rad)'
      this.pointer.lastChild.textContent=Math.ceil(distance(a.focus,a.point))+' 米'
    }
    if(k==='nest')hint=step===3?'带宝宝回窝':'靠近花斑蛋，孵出小恐龙'
    else if(k==='wash'&&a.washing){
      hint=a.bath?(a.bath>.79?'泡泡冲掉小泥点':'洗干净啦！'):'帮'+animals[step]+'洗掉泥巴'
      const b=task.querySelector('[data-do=horn]')
      b.disabled=!!a.bath
      if(this.pointer)this.pointer.hidden=true
      e.turns.hidden=e.pedals.hidden=true
    }
    else if(k==='sundae'||k==='wash'){
      hint=k==='wash'?'去'+a.point.name+'找'+animals[step]:'去'+a.order.stop.name+'找'+friends[a.order.who].name
      const b=task.querySelector('[data-do=help]'),on=a.j.autoMoving
      if(b.dataset.guided!==String(on)){
        b.dataset.guided=String(on);b.innerHTML=icon(on?'pause':'route')+(on?'停下':'带路')
      }
    }
    else if(k==='rally')hint='按住油门穿旗门 · '+q.elapsed.toFixed(1)+' 秒'
    else if(k==='rescue')hint=q.free?'按油门出海，左右转向':step===3?'回到蓝色浮标':'开进光圈，接小海豹'
    else if(k==='flight'){
      if(q.free){
        const next=tour[a.tourIndex],b=task.querySelector('[data-do=help]')
        hint=next?'飞向'+next.name+' · 摇杆接管':'摇杆控制高度和转弯'
        if(b.dataset.guided!==String(!!next)){
          b.dataset.guided=String(!!next);b.innerHTML=icon(next?'plane':'compass')+(next?'自己飞':'环岛观光')
        }
      }
      else{
        const dx=a.point.x-a.actor.x,dy=a.point.y-a.actor.y
        hint=Math.abs(dx)>3.5?dx>0?'向左飞':'向右飞':dy>3.5?'向上飞':dy<-3.5?'向下飞':'保持方向，穿过星环'
        if(!step&&a.actor.z<-17)hint='飞机起飞啦！'
      }
    }else if(k==='photo'){
      const focus=a.inFocus(ui.view.camera.aspect)
      this.lens.classList.toggle('focused',focus)
      hint=shots[step].label+' · '+(focus?'可以拍了！':Math.abs(a.pan)>.158?a.pan>0?'往右拖画面':'往左拖画面':a.pitch<0?'往下拖画面':'往上拖画面')
    }else if(k==='chime'){
      hint=a.playback?'看亮起的琴键，听一听':'轮到你啦，按顺序弹'
      const change=step+'-'+a.hits.length+'-'+!!a.playback
      if(this.lights!==change){
        this.lights=change
        this.hints.innerHTML=a.echo.map((n,i)=>'<b '+keyClass(n)+'class="'+(a.hits.length>i?'played':'')+'">'+(a.hits.length>i?icon('check',15):n+1)+'</b>').join('')
      }
      this.keys.forEach((n,i)=>{
        n.classList.toggle('lit',a.highlight===i)
        n.disabled=!!a.playback||a.wait>0
      })
    }else if(k==='lights'){
      hint=a.finale?'星光庆典开始啦！':'点亮四座岛的烟花'
      this.keys.forEach((n,i)=>{
        const done=q.taken&(1<<i)
        if(!n.disabled&&done)n.innerHTML=icon('check',27)
        n.disabled=!!done
      })
    }
    this.small.textContent=a.timer>0?a.message:hint
    return true
  }
}
