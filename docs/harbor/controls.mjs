import {clamp} from './island.mjs'

// Track each finger separately. A released pointer never cancels the other
// finger's throttle and a lost capture cannot leave a pedal held.
export function controls(app){
  const {ui,j}=app,{root,el}=ui
  const pointers=new Map(),keys=new Set(),bindings=[]
  const setup=(node,event,fn,opt=false)=>{
    node.addEventListener(event,fn,opt)
    bindings.push(()=>node.removeEventListener(event,fn,opt))
  }
  const taps=new Map()
  let x=0,y=0,lastTap=null
  function stick(e){
    const r=el.stick.getBoundingClientRect()
    const dx=e.clientX-r.left-r.width*.5,dy=e.clientY-r.top-r.height*.5
    const scale=Math.max(r.width*.279,Math.hypot(dx,dy))
    x=dx/scale;y=dy/scale
    if(Math.hypot(x,y)<.145)x=y=0
    el.stick.firstChild.style.transform='translate('+x*r.width*.26+'px,'+y*r.height*.26+'px)'
  }
  function finish(e){
    const p=pointers.get(e.pointerId)
    if(!p)return
    pointers.delete(e.pointerId)
    if(p.type==='stick'){x=y=0;el.stick.firstChild.style.transform=''}
    p.target.classList.remove('held')
  }
  function reset(){
    for(const id of pointers.keys())finish({pointerId:id})
    taps.clear();keys.clear();x=y=0
  }
  setup(root,'contextmenu',e=>e.preventDefault())
  setup(root,'pointerdown',e=>{
    if(app.blocked||e.button>0)return
    app.sound.unlock()
    const b=e.target.closest('[data-key]'),joy=e.target.closest('#stick')
    if(e.pointerType==='mouse')lastTap=null
    if(e.target.closest('button')&&!b)return
    if(ui.mode&&!['shop','ride'].includes(ui.mode)||e.target.closest('.panel'))return
    const type=b?b.dataset.key:joy?'stick':'look'
    if([...pointers.values()].some(v=>v.type===type))return
    e.preventDefault()
    const target=b||joy||el.look
    pointers.set(e.pointerId,{type,target,x:e.clientX,y:e.clientY})
    try{target.setPointerCapture(e.pointerId)}catch{}
    if(joy)stick(e)
    if(b)b.classList.add('held')
  })
  setup(root,'pointermove',e=>{
    const p=pointers.get(e.pointerId)
    if(!p)return
    if(p.type==='stick')stick(e)
    else if(p.type==='look'){
      app.view.hang(e.clientX-p.x,e.clientY-p.y,ui.mode==='shop')
      p.x=e.clientX;p.y=e.clientY
    }
  })
  for(const type of ['pointerup','pointercancel','lostpointercapture'])setup(root,type,finish)
  // A quick tap after steering or panning can end without a browser click.
  // Use the native touchend, so a tap is resolved before replacing its panel
  // and WebKit cannot retarget a delayed click onto the next screen.
  setup(root,'touchstart',e=>{
    const b=e.target.closest('button[data-do]')
    if(app.blocked||!b||b.dataset.key||b.disabled)return
    for(const t of e.changedTouches)taps.set(t.identifier,{b,x:t.clientX,y:t.clientY})
  },{passive:true})
  function touch(e){
    for(const t of e.changedTouches){
      const p=taps.get(t.identifier)
      if(!p)continue
      const {b}=p,x=t.clientX,y=t.clientY
      const moved=Math.hypot(x-p.x,y-p.y)>13
      if(e.type!=='touchmove'||moved)taps.delete(t.identifier)
      if(e.type!=='touchend'||moved||app.blocked||!b.isConnected||b.disabled)continue
      if(root.elementFromPoint(x,y)?.closest('button')!==b)continue
      if(e.cancelable)e.preventDefault()
      lastTap={target:b,at:e.timeStamp,x,y}
      app.action(b.dataset.do,b.dataset.id)
    }
  }
  setup(root,'touchmove',touch,{passive:true})
  setup(root,'touchcancel',touch,{passive:true})
  setup(root,'touchend',touch,{passive:false})
  setup(root,'click',e=>{
    if(app.blocked)return
    const b=e.target.closest('button[data-do]')
    if(!b||b.dataset.key||b.disabled)return
    e.stopPropagation()
    // WebKit may synthesize a mouse click after pointerup. Keep native
    // keyboard, mouse and assistive-technology activation intact.
    if(lastTap&&e.detail&&Math.abs(e.timeStamp-lastTap.at)<520&&
      (b===lastTap.target||Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<14))return
    app.sound.unlock()
    app.action(b.dataset.do,b.dataset.id)
  })
  setup(window,'keydown',e=>{
    if(app.blocked||e.isComposing||e.altKey||e.metaKey||e.ctrlKey)return
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyA','KeyS','KeyW','KeyD','Escape','Space','KeyF','KeyE','KeyM','KeyH','KeyG','KeyT','Enter','KeyC'].includes(e.code))return
    if((e.code==='Enter'||e.code==='Space')&&root.activeElement?.matches('button:focus-visible'))return
    e.preventDefault();e.stopImmediatePropagation()
    if(e.repeat)return
    app.sound.unlock()
    if(e.code==='Escape'){app.action(ui.mode?'close':'pause');return}
    if(ui.mode){
      if(e.code==='Enter'){
        if(ui.mode==='talk')app.action('take')
        else if(ui.mode==='map')app.action('goPlace')
        else if(ui.mode==='shop')app.action('buy')
        else app.action('close')
      }
      return
    }
    if(app.adv?.active&&['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(e.code)){keys.add(e.code);return}
    const key={KeyT:'book',KeyH:'horn',KeyM:'map',KeyG:'guide',KeyF:j.s.riding?'leave':'car',KeyC:'center',KeyE:'main',Enter:'main',Space:'main'}[e.code]
    if(key)app.action(key)
    else keys.add(e.code)
  },true)
  setup(window,'keyup',e=>keys.delete(e.code),true)
  setup(window,'blur',reset)
  function read(){
    const has=k=>keys.has(k)
    let left=has('ArrowLeft')||has('KeyA'),right=has('ArrowRight')||has('KeyD')
    let gas=has('ArrowUp')||has('KeyW'),brake=has('ArrowDown')||has('KeyS')
    for(const p of pointers.values()){
      if(p.type==='left')left=true
      if(p.type==='right')right=true
      if(p.type==='gas')gas=true
      if(p.type==='brake')brake=true
    }
    const turn=Number(right)-Number(left)
    return {gas,brake,turn,x:clamp(x+turn,-1,1),y:clamp(y+Number(brake)-Number(gas),-1,1)}
  }
  return {reset,read,dispose(){reset();for(const unbind of bindings)unbind()}}
}
