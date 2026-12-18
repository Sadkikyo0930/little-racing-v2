import { randomSource } from './course.mjs'

// 雪橇追星曲 · written for Starwhale Valley. D major, two dotted-quarter beats
// per bar. Each cell is an eighth note. A dash ties it, a dot takes a breath.
// Small letters are the pickup notes below the upper tonic.
const sections=[
  // Leaving the village. A three-note call answered by the bells.
  ['D G D A Bm G Em A', '3-5356 4-2-1- a-1231 2--.23 6-5365 4-21-b 2342-b a--.12'],
  ['D G D A Bm G A D', '3-5356 4-2-1- a-1353 2--.35 6-8531 4-6465 2-32-c 1--.a1'],
  // The wind takes the tune over the lake.
  ['G A F#m Bm Em D G A','b-1246 5---32 3-5-7- 6--.53 2-421b a-3-1- b124-3 2--.ab'],
  ['G A F#m Bm Em G A A','1-4-64 5-72-- 3-5-75 6--865 4-2-12 b-1643 2-5-7- 5--.32'],
  // A lower, dancing middle section, with a little space for the cave.
  ['Bm F#m G D Em Bm G A','b.1b-3 a-35-3 b.1b-4 3--.a1 2.42-b 1-36-5 4-3124 2--.3-'],
  ['Bm F#m G D Em G A A','b13-61 c23-5a b14-6b 1--.31 2-421b 4-6-86 5.7.52 c--.12'],
  // Climbing to the observatory, then back down to the festival.
  ['D G D A Bm G Em A', '3-5356 4-2-1- a-1351 2--.35 6-8-65 4-6243 2-b4-3 5--.65'],
  ['D G F#m Bm Em A G D','8-5-31 4-6-54 3-5-73 6--.53 4-2-1b 2-5-72 1-b41b 1---a2']
]
const score=sections.flatMap(([chords,notes])=>{
  const bars=notes.split(' ')
  return chords.split(' ').map((chord,i)=>({chord,melody:bars[i]}))
})
const pitch={a:69,b:71,c:73,1:74,2:76,3:78,4:79,5:81,6:83,7:85,8:86}
const harmony={
  D: [38,54,57,62,66], G: [43,55,59,62,67], A: [45,52,57,61,64],
  Bm:[35,54,59,62,66], Em:[40,52,55,59,64], 'F#m':[42,54,57,61,66]
}
export const pulse=60/(124*3)
const rate=24000,tau=Math.PI*2
const freq=n=>440*Math.pow(2,(n-69)/12)

// A small original sample bank. Synthesize once, reuse at different pitches.
// No audio files, codec negotiation or network requests during the race.
function instruments(ctx){
  const noise=randomSource(122415)
  const bank={}
  const add=(name,note,length,voice)=>{
    const b=ctx.createBuffer(1,Math.ceil(rate*length),rate)
    const v=b.getChannelData(0),w=tau*freq(note)
    for(let j=0;j<v.length;j++){
      const t=j/rate
      v[j]=voice(t,w*t,noise()*2-1)*Math.min(1,j/62,(v.length-j)/320)
    }
    bank[name]={b,note}
  }
  const sin=Math.sin,exp=Math.exp
  add('celesta',79,1.66,(t,x,n)=>
    .65*sin(x+.54*exp(-t*23)*sin(x*2.01))*exp(-t*3.4)+
    .19*sin(2.003*x)*exp(-t*6.9)+.14*sin(3.983*x)*exp(-t*5.6)+
    .057*sin(6.71*x)*exp(-t*14)+.064*n*exp(-t*157))
  add('pluck',62,.91,(t,x,n)=>{
    const short=exp(-14*t)
    return (.42*sin(x)+.201*sin(x*1.997)+.18*sin(x*3.017))*exp(-5.7*t)+
      short*(.19*sin(x*4.04)+.068*sin(x*6.01)+.065*sin(x*7.019))+.17*n*exp(-153*t)
  })
  add('bass',40,1.42,(t,x,n)=>{
    const y=x+.104*(1-exp(-t*42))
    return (.56*sin(y)+.26*sin(2*y)+.158*sin(3.005*y))*exp(-t*3.82)+
      .22*sin(4.033*y)*exp(-t*7.76)+.073*n*exp(-t*101)
  })
  add('flute',77,1.84,(t,x,n)=>{
    const y=x+.096*sin(t*33.1)*Math.min(1,t*6.7)+.31*exp(-t*46)
    return (.746*sin(y)+.158*sin(y*2)+.085*sin(y*3)+.032*sin(y*5)+n*.009)*
      Math.min(1,t*33)*(.92+.06*sin(t*32))+.071*n*exp(-t*54)
  })
  add('bow',62,2.06,(t,x)=>{
    const v=.085*sin(t*32.6)
    const y=x+v
    return Math.min(1,t*7.9)*(.246*sin(y)+.214*sin(x*1.004-v)+.131*sin(x*.995+v)+
      .08*sin(2*y)+.061*sin(x*2.986)+.049*sin(4*y)+.043*sin(x*5.003))*(.91+.07*sin(t*5.9))
  })
  add('kick',60,.39,(t,x,n)=>.89*sin(tau*(54*t+2.12*(1-exp(-t*36))))*exp(-t*14)+n*.114*exp(-t*138))
  let memory=0
  add('brush',60,.24,(t,x,n)=>{
    memory=memory*.72+n*.28
    return (n-memory)*.62*exp(-28*t)+.42*sin(tau*197*t)*exp(-39*t)
  })
  add('bells',60,.45,(t,x,n)=>{
    const y=t*tau
    const strike=exp(-t*13)+.71*exp(-Math.abs(t-.032)*90)+.34*exp(-Math.abs(t-.071)*82)
    return strike*(.106*sin(y*3224)+.086*sin(y*3705)+.089*sin(y*3910)+
      .137*sin(y*5191)+.133*sin(y*6229)+.086*sin(y*6842)+n*.1)
  })
  return bank
}

export class WinterMusic {
  constructor(ctx,master){
    this.ctx=ctx
    this.master=master
    this.bank=instruments(ctx)
    this.enabled=true
    this.notes=new Set()
  }
  begin(time){
    const c=this.ctx,now=c.currentTime
    this.mix=c.createGain()
    this.mix.gain.setValueAtTime(0,now)
    this.mix.gain.linearRampToValueAtTime(1,now+.066)
    this.mix.connect(this.master)
    this.lanes=[-.32,0,.32].map(pan=>{
      if(!c.createStereoPanner)return this.mix
      const panNode=c.createStereoPanner()
      panNode.pan.value=pan;panNode.connect(this.mix)
      return panNode
    })
    this.room=c.createGain()
    this.room.gain.value=.155
    const soften=c.createBiquadFilter()
    soften.type='lowpass';soften.frequency.value=4200
    const echo=c.createDelay(.5);echo.delayTime.value=pulse*1.5
    this.room.connect(soften).connect(echo).connect(this.lanes[2])
    this.index=Math.ceil(Math.max(0,time-.062)/pulse)
    this.origin=now+Math.max(.025,this.index*pulse-time)-this.index*pulse
  }
  stop(){
    if(!this.mix)return
    const now=this.ctx.currentTime
    this.mix.gain.cancelScheduledValues(now)
    this.mix.gain.setTargetAtTime(0,now,.012)
    for(const node of this.notes)node.stop(now+.076)
    this.notes.clear()
    this.mix=null;this.lanes=null;this.room=null
  }
  note(key,note,at,volume,lane=1,length=0){
    const c=this.ctx,{b,note:root}=this.bank[key]
    const src=c.createBufferSource(),env=c.createGain()
    src.buffer=b
    src.playbackRate.value=Math.pow(2,(note-root)/12)
    const end=b.duration/src.playbackRate.value
    const dur=length?Math.min(end,length):end
    const release=Math.min(dur*.49,key==='bow'?.209:key==='flute'?.069:.048)
    env.gain.setValueAtTime(volume,at)
    env.gain.setValueAtTime(volume,at+dur-release)
    env.gain.linearRampToValueAtTime(0,at+dur)
    src.connect(env).connect(this.lanes[lane])
    if(key==='celesta'||key==='flute')env.connect(this.room)
    this.notes.add(src)
    src.onended=()=>{this.notes.delete(src);src.disconnect();env.disconnect()}
    src.start(at);src.stop(at+dur+.005)
  }
  playStep(index,at,night,cave){
    const j=Math.floor(index/6)%score.length,step=index%6
    const {chord,melody}=score[j],ch=harmony[chord]
    const middle=j>=32&&j<48,soaring=j>=16&&j<32
    const accent=step===0||step===3
    const peak=j>=48,settle=j%8===7
    const vol=cave?.32:1
    const pitchNow=pitch[melody[step]]
    const second=step===3
    if(pitchNow&&!cave){
      let ties=1
      while(melody[step+ties]==='-')ties++
      const vel=(accent?1:.83)*(settle?.93:1)
      const flute=soaring||middle===!!night
      const low=middle&&!night?-12:0
      if(flute)this.note('flute',pitchNow+low,at+.006,.181*vel,1,(ties-.06)*pulse+.033)
      this.note('celesta',pitchNow+low,at,(flute?.117:.258)*vel,0)
      if(!flute&&accent)this.note('pluck',pitchNow-12,at+.016,.128,2)
      if(night&&(step===0||peak&&step===3))this.note('celesta',pitchNow+12,at+.018,.063,2)
    }
    // The second lap brings in strings and a higher answering figure.
    if(step===0&&(night||soaring||peak)){
      for(const k of [1,2,3])this.note('bow',ch[k],at,.083*vol,k-1,pulse*6.46)
    }
    if(accent){
      const bass=second&&!settle?ch[0]+(j%4===2?12:7):ch[0]
      this.note('bass',bass,at,vol*(second?.204:.279),1,pulse*2.89)
      if(!second||!middle)this.note('kick',60,at,vol*(second?.098:.185))
      if(second)this.note('brush',61,at+.009,vol*.122,2)
    }
    if(step===1||step===4){
      const k=step===1?1:2
      this.note('pluck',ch[k],at+.01,.128*vol,0)
      this.note('pluck',ch[k+2],at+.023,.11*vol,2)
    }
    if((step===2||step===5)&&!settle&&!cave){
      this.note('pluck',ch[step===2?3:2]+(middle?0:12),at,.071,2)
    }
    if(night&&step%2===1&&!cave){
      this.note('celesta',ch[1+(step>>1)]+12,at+.012,.07,2)
    }
    if(accent||step===5||middle&&step===2){
      this.note('bells',step===0?58:61,at+.009,(accent?.078:.049)*vol,second?2:0)
    }
    if(settle&&step>=4&&!cave)this.note('brush',step===4?64:68,at,.087,0)
  }
  tick(time,night,cave){
    if(!this.enabled)return
    if(!this.mix)this.begin(time)
    const now=this.ctx.currentTime
    // Schedule on the audio clock ahead of rendering. A delayed frame must
    // never cause a flurry of overdue notes on a phone returning to the page.
    if(this.origin+this.index*pulse<now-.02)this.index=Math.ceil((now-this.origin)/pulse)
    while(this.origin+this.index*pulse<now+.19){
      const when=Math.max(now+.003,this.origin+this.index*pulse)
      this.playStep(this.index++,when,night,cave)
    }
  }
}
