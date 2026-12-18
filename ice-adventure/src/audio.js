import { clamp, ICE } from './course.js'
import { WinterMusic } from './score.js'

// No streaming, codecs or sound files. The snow theme and its cave variation
// are played by a few light Web Audio voices after the first real gesture.
const hz=n=>440*Math.pow(2,(n-69)/12)
const tune=[74,78,81,83,81,78,76,74,76,78,81,85,83,78,76,74]
export class Sound {
  constructor(){
    this.muted=false
    this.musicOn=true
    this.chime=-1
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
        this.music=new WinterMusic(c,this.out)
        this.music.enabled=this.musicOn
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
  enableMusic(value){
    this.musicOn=value
    if(!this.music)return
    this.music.enabled=value
    if(!value)this.music.stop()
  }
  enable(value){
    this.muted=!value
    if(value)this.init()
    else this.music?.stop()
    if(this.ctx)this.out.gain.setTargetAtTime(value?.47:0,this.ctx.currentTime,.014)
  }
  stop(){
    if(!this.ctx)return
    const now=this.ctx.currentTime
    this.music?.stop()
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
      case 'go':this.phrase([62,66,69,74]);break
      case 'lap':this.phrase([81,85,88,93,88],.14);break
      case 'pickup':this.phrase([78,86],.1);break
      case 'star':this.phrase(n===6?[74,78,81,86,90,93,98]:[78,83,90],.073);break
      case 'tone':this.bell(tune[clamp(n,0,15)],.012,.195);break
      case 'sleigh':
        this.chime=-1
        this.phrase([86,81,90],.157,.139);break
      case 'sleighWind':
        this.tone(79,.126,.313,0,'sine',53)
        this.bell(81,.18,.095);break
      case 'sleighClear':this.phrase([78,81,86,90],.076,.145);break
      case 'fly':this.tone(53,.14,.67,0,'sine',84);this.bell(88,.38);break
      case 'land':
      case 'wall':this.tone(52,.21,.19,0,'triangle',32);break
      case 'tier':this.bell(71+n*4,0,.103);break
      case 'driftBoost':
      case 'iceBoost':
      case 'pad':this.tone(49,.12,.6,0,'triangle',78);this.bell(86,.102,.084);break
      case 'respawn':this.phrase([79,74,81]);break
      case 'finish':this.phrase([69,74,78,81,86,78,81,86,90,93,98],.116,.22);break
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
    this.wind.gain.setTargetAtTime(speed*(k.powderTime>0?.31:k.drifting?.168:boost?.11:ice?.082:.035),at,.072)
    if(!run.running)return
    const cave=run.track.sectionAt(k.trackIndex).id==='cave'
    this.music.tick(run.race.raceTime,run.night,cave)
    const s=run.sleigh
    if(s.active){
      const beat=Math.floor(s.elapsed*4.45)
      if(this.chime!==beat){
        this.chime=beat
        // The team has a travelling set of harness bells independent of
        // the score, audible also when the music preference is off.
        const bell=c.createBufferSource(),level=c.createGain()
        const pan=c.createStereoPanner?.()
        bell.buffer=this.music.bank.bells.b
        bell.playbackRate.value=(beat%2?.993:.797)*(s.elapsed>s.travel?.94:1)
        const offset=clamp((s.x+s.sign*3.4)/23,-1,1)
        level.gain.value=(beat%2?.26:.157)*(1-.72*Math.abs(offset))
        bell.connect(level)
        if(pan){pan.pan.value=offset*.86;level.connect(pan).connect(this.out)}
        else level.connect(this.out)
        bell.start(at)
      }
    }
  }
}
