import { clamp, ICE } from './course.js'

// No streaming, codecs or sound files. The snow theme and its cave variation
// are played by a few light Web Audio voices after the first real gesture.
const hz=n=>440*Math.pow(2,(n-69)/12)
const phrasing=[
  [72,76,79,81,84,81,79,76],[74,79,83,86,83,79,74,71],
  [72,76,79,84,88,84,79,76],[77,81,84,88,86,84,81,77]
]
const tune=[72,76,79,81,79,76,74,72,74,76,79,83,81,79,76,72]
const chords=[48,43,45,41,48,43,41,43,45,41,48,43,45,41,43,48]
export class Sound {
  constructor(){
    this.muted=false
    this.bar=-1
    this.last=-1
  }
  init(){
    const Type=window.AudioContext||window.webkitAudioContext
    if(!Type||this.muted)return
    try{
      if(!this.ctx){
        const c=this.ctx=new Type()
        this.out=c.createGain();this.out.gain.value=.47
        this.out.connect(c.destination)
        this.motor=c.createOscillator();this.motor.type='triangle'
        this.motorLevel=c.createGain();this.motorLevel.gain.value=0
        this.motor.connect(this.motorLevel).connect(this.out);this.motor.start()
        const len=c.sampleRate*2
        const buffer=c.createBuffer(1,len,c.sampleRate),wave=buffer.getChannelData(0)
        for(let i=0;i<len;i++)wave[i]=Math.random()*2-1
        const src=c.createBufferSource()
        src.buffer=buffer;src.loop=true
        this.air=c.createBiquadFilter();this.air.type='bandpass'
        this.wind=c.createGain();this.wind.gain.value=0
        src.connect(this.air).connect(this.wind).connect(this.out);src.start()
      }
      if(this.ctx.state!=='running')this.ctx.resume().catch(()=>{})
    }catch{this.ctx=null}
  }
  enable(value){
    this.muted=!value
    if(value)this.init()
    if(this.ctx)this.out.gain.setTargetAtTime(value?.47:0,this.ctx.currentTime,.014)
  }
  stop(){
    if(!this.ctx)return
    const now=this.ctx.currentTime
    this.motorLevel.gain.setTargetAtTime(0,now,.04)
    this.wind.gain.setTargetAtTime(0,now,.03)
    this.last=-1
  }
  tone(note,vol=.15,len=.25,delay=0,type='sine',end=0){
    const c=this.ctx
    if(!c||this.muted)return
    const at=c.currentTime+delay
    const g=c.createGain(),osc=c.createOscillator()
    osc.type=type;osc.frequency.value=hz(note)
    if(end){
      osc.frequency.setValueAtTime(hz(note),at)
      osc.frequency.exponentialRampToValueAtTime(hz(end),at+len*.8)
    }
    g.gain.setValueAtTime(0,at);g.gain.linearRampToValueAtTime(vol,at+.009)
    g.gain.exponentialRampToValueAtTime(.0001,at+len)
    osc.connect(g).connect(this.out);osc.start(at);osc.stop(at+len+.025)
  }
  bell(note,delay=0,vol=.18){
    this.tone(note,vol,.72,delay)
    this.tone(note+12,vol*.36,.44,delay+.004)
  }
  phrase(notes,pulse=.09,vol=.18){
    for(let j=0;j<notes.length;j++)this.bell(notes[j],pulse*j,vol)
  }
  cue(key,n){
    if(!this.ctx||this.muted)return
    switch(key){
      case 'tap':this.tone(79,.13,.16,0,'sine',84);break
      case 'countdown':this.tone(71,.24,.27,0,'triangle');break
      case 'go':this.phrase([72,76,79,84]);break
      case 'lap':this.phrase([79,83,86,91,86],.14);break
      case 'pickup':this.phrase([78,86],.1);break
      case 'star':this.phrase(n===6?[72,76,79,84,88,91,96]:[76,81,88],.073);break
      case 'tone':this.bell(tune[clamp(n,0,15)],.012,.23);break
      case 'fly':this.tone(53,.14,.67,0,'sine',84);this.bell(88,.38);break
      case 'land':
      case 'wall':this.tone(52,.21,.19,0,'triangle',32);break
      case 'tier':this.bell(71+n*4,0,.103);break
      case 'driftBoost':
      case 'iceBoost':
      case 'pad':this.tone(49,.12,.6,0,'triangle',78);this.bell(86,.102,.084);break
      case 'respawn':this.phrase([79,74,81]);break
      case 'finish':this.phrase([67,72,76,79,84,76,79,84,88,91,96],.116,.22);break
    }
  }
  tick(run,throttle){
    if(!this.ctx||this.muted||run.time-this.last<.028&&this.last<run.time)return
    this.last=run.time
    const k=run.player,c=this.ctx,at=c.currentTime
    const speed=clamp(Math.abs(k.speed)/k.cruiseSpeed,0,1.4)
    const ice=run.track.kind[k.trackIndex]===ICE
    const boost=k.boostTime>0
    const shift=speed>.83?26:speed>.54?14:0
    this.motor.frequency.setTargetAtTime(58+speed*98+throttle*10-shift+(boost?15:0),at,.075)
    this.motorLevel.gain.setTargetAtTime(.024+speed*.041+throttle*.028,at,.055)
    this.air.frequency.setTargetAtTime((ice?1950:990)+speed*800,at,.1)
    this.wind.gain.setTargetAtTime(speed*(k.drifting?.168:boost?.11:ice?.082:.035),at,.072)
    if(!run.running)return
    const b=Math.floor(run.race.raceTime*4.16)
    if(b===this.bar)return
    this.bar=b
    const j=(b>>3)%chords.length
    const cave=run.track.sectionAt(k.trackIndex).id==='cave'
    const bright=k.lap>0
    const vol=cave?.019:.056
    if(b%4===0)this.tone(chords[j]+(b%8?7:0),vol*1.34,.48,0,'triangle')
    if(!cave&&(b%2===0||bright&&b%8===5)){
      const note=phrasing[[0,1,2,3,0,1,3,1,2,3,0,1,2,3,1,0][j]][b%8]
      this.tone(note-(bright?0:12),vol,.43,0,'triangle')
      if(b%8===0)this.bell(note+12,.11,.027)
    }
  }
}
