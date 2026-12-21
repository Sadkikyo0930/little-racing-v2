import { clamp } from './course.mjs'
import { WinterMusic } from './score.mjs'

const hz=n=>440*Math.pow(2,(n-69)/12)
const tune=[74,78,81,83,81,78,76,74,76,78,81,85,83,78,76,74]
export class Sound {
  constructor(){
    this.muted=false
    this.chime=-1
    this.last=-1
  }
  // One AudioContext for the motor, tyres, music and cues. The music fader
  // never hides the crossing bell and the global mute covers every voice.
  sync(audio,settings,active){
    const c=audio.ctx
    if(!c||!audio.ready)return
    if(this.ctx!==c){
      this.ctx=c
      this.out=c.createGain()
      this.out.gain.value=0
      this.out.connect(c.destination)
      this.fader=c.createGain()
      this.fader.connect(this.out)
      this.music=new WinterMusic(c,this.fader)
    }
    const muted=!!audio.muted||!active
    if(muted!==this.muted||this.volume==null){
      this.muted=muted
      this.out.gain.setTargetAtTime(muted?0:.47,c.currentTime,.012)
    }
    if(this.volume!==settings.volume){
      this.volume=settings.volume
      this.fader.gain.setTargetAtTime(clamp(this.volume,0,1),c.currentTime,.023)
    }
    this.music.enabled=!muted&&settings.enabled
    if(!this.music.enabled&&this.music.mix)this.music.stop()
  }
  stop(){
    this.music?.stop()
    this.muted=true
    if(this.ctx)this.out.gain.setTargetAtTime(0,this.ctx.currentTime,.012)
    this.chime=this.last=-1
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
  tick(run){
    if(!this.ctx||this.muted||run.time-this.last<.028&&this.last<run.time)return
    this.last=run.time
    const k=run.player,c=this.ctx,at=c.currentTime
    // Start on the countdown. The score follows the audio clock across GO.
    const cave=run.running&&run.track.sectionAt(k.trackIndex).id==='cave'
    this.music.tick(run.race.raceTime,run.night,cave)
    if(!run.running)return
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
