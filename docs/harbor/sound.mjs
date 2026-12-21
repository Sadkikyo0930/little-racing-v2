// A quiet, locally synthesised island tune and short action cues. The
// transport is driven by the game's own frame loop, never by a background timer.
const chords=[
  [50,57,61,66,69],[47,54,57,62,66],[43,50,57,59,62],[45,52,55,59,64],
  [50,57,61,66,69],[47,54,57,62,66],[43,50,55,59,62],[45,52,57,61,64],
  [43,50,55,59,62],[45,52,57,61,64],[42,49,57,61,64],[47,54,59,62,66],
  [40,47,55,59,62],[45,52,55,59,64],[50,57,62,66,69],[45,52,55,61,64]
]
const song=[
  [0,69,0,73,74,0,73,0],[71,0,66,0,0,62,66,0],[67,0,71,0,69,67,0,66],[64,0,0,61,62,64,0,0],
  [0,66,69,0,73,0,74,0],[78,0,0,74,71,69,0,66],[67,0,71,0,74,0,0,71],[69,0,0,0,0,0,0,0],
  [74,0,0,71,67,0,69,71],[73,0,69,0,64,0,0,0],[69,0,73,76,0,0,73,0],[71,0,66,0,62,0,0,0],
  [0,67,71,0,74,0,71,0],[73,0,0,69,64,0,61,0],[62,0,66,0,69,0,74,0],[0,0,0,0,64,0,66,67]
]
const hz=midi=>440*2**((midi-69)/12)
export class HarborSound {
  constructor(audio,muted=false,volume=1){
    this.volume=volume
    this.audio=audio;this.muted=muted;this.owns=!audio?.ctx
    this.ctx=audio?.ctx||null;this.step=0;this.next=0
    this.voices=window.speechSynthesis
    this.voices?.getVoices()
  }
  unlock(){
    try{
      if(!this.ctx){
        const Audio=window.AudioContext||window.webkitAudioContext
        if(!Audio)return
        this.ctx=new Audio()
      }
      const c=this.ctx
      if(c.state==='suspended'||c.state==='interrupted')c.resume()?.catch(()=>{})
      if(this.bus)return
      this.bus=c.createGain()
      this.bus.gain.value=this.muted?0:.55
      this.bus.connect(this.audio?.master||c.destination)
      this.band=c.createGain()
      this.band.connect(this.bus)
      this.motor=c.createOscillator()
      this.motor.type='triangle'
      this.rpm=c.createGain()
      this.rpm.gain.value=0
      this.motor.connect(this.rpm);this.rpm.connect(this.bus);this.motor.start()
    }catch{}
  }
  note(freq,t,len,gain,wave='sine',target=null,to=0){
    if(!this.bus||this.muted)return
    const c=this.ctx,node=c.createOscillator(),volume=c.createGain()
    node.type=wave;node.frequency.setValueAtTime(freq,t)
    if(to)node.frequency.exponentialRampToValueAtTime(to,t+len)
    volume.gain.setValueAtTime(.00001,t)
    volume.gain.linearRampToValueAtTime(gain,t+Math.min(.018,len*.2))
    volume.gain.exponentialRampToValueAtTime(.00015,t+len)
    node.connect(volume);volume.connect(target||this.bus)
    node.start(t);node.stop(t+len+.01)
  }
  play(key){
    if(!this.bus||this.muted)return
    const t=this.ctx.currentTime
    if(key==='bump'){this.note(131,t,.15,.17,'triangle',null,55);return}
    if(key==='soap'){
      if(t<(this.nextBubble||0))return
      this.nextBubble=t+.47
      // A soft two-note whistle followed by three rising, rounded pops.
      this.note(392,t,.235,.097,'triangle',null,521)
      this.note(587,t+.156,.251,.095,'triangle',null,661)
      for(const [i,f]of [494,659,784].entries())this.note(f,t+.22+i*.117,.117,.085,'sine',null,f*1.84)
      return
    }
    if(key==='horn'){
      for(const v of [466,587])for(const d of [0,.186])this.note(v,t+d,d?.31:.15,.077,'triangle')
      return
    }
    const seq={fanfare:[67,72,76,79,84],burst:[64,71,79],trill:[76,79,83,88],board:[57,64],leave:[64,57],shell:[76,83,88],coin:[74,78,81,86,90],accept:[69,76,81],shop:[62,69,73,78],visit:[76,81,83],buy:[66,73,81,85],tap:[81]}[key]||[74]
    seq.forEach((pitch,i)=>this.note(hz(pitch),t+i*.084,key==='tap'?.101:.402,.14))
  }
  crystal(i){
    if(this.muted||!this.bus||!Number.isInteger(i))return
    const f=hz([72,74,76,79][i]),t=this.ctx.currentTime
    this.note(f,t,.744,.27)
    this.note(f*2,t,.413,.13)
    this.note(f*3,t,.193,.052)
  }
  talk(msg,id){
    if(this.muted||!this.bus)return
    this.stopVoice()
    try{
      const voice=this.voices?.getVoices().find(v=>v.localService&&/^zh[-_](Hans|CN)/i.test(v.lang))
      if(voice&&typeof SpeechSynthesisUtterance!=='undefined'){
        const u=new SpeechSynthesisUtterance(msg)
        u.voice=voice;u.lang=voice.lang;u.rate=.96;u.pitch=1.14+(id%4)*.06;u.volume=.8
        this.utterance=u
        u.onend=u.onerror=()=>{if(this.utterance===u)this.utterance=null}
        this.voices.speak(u)
        return
      }
    }catch{}
    for(let i=0;i<4;i++){
      const pitch=hz(71+id%5+[0,3,7,4][i])
      this.note(pitch,this.ctx.currentTime+i*.109,.144,.103,'triangle',null,pitch*(i%2?.94:1.12))
    }
  }
  stopVoice(){
    if(this.utterance){this.voices.cancel();this.utterance=null}
  }
  silence(yes){
    if(yes)this.stopVoice()
    if(this.bus)this.bus.gain.setTargetAtTime(yes||this.muted?0:.55,this.ctx.currentTime,.017)
  }
  toggle(){
    this.muted=!this.muted
    this.silence(false)
    if(this.muted)this.stopVoice()
    return this.muted
  }
  tick(speed,mode){
    if(!this.bus||this.muted||this.ctx.state!=='running')return
    const c=this.ctx,t=c.currentTime
    this.rpm.gain.setTargetAtTime(mode?0:Math.min(.047,Math.abs(speed)*.0058),t,.085)
    this.motor.frequency.setTargetAtTime(62+Math.abs(speed)*4,t,.085)
    this.band.gain.setTargetAtTime(this.volume*(mode==='pause'||mode==='chime'?0:mode==='talk'||mode==='reward'||mode==='stall'||mode==='brief'?.19:.66),t,.16)
    if(mode==='pause')return
    if(this.next<t-.1)this.next=t+.015
    while(this.next<t+.23){
      const when=Math.max(t,this.next),n=this.step%8,bar=Math.floor(this.step/8)%16
      const chord=chords[bar],lead=song[bar][n]
      const pluck=(pitch,d,gain,wave='sine')=>this.note(hz(pitch),when,d,gain,wave,this.band)
      if(n===0||n===4)pluck(chord[n===0?0:1]-12,.666,.157,'triangle')
      if(n===0||n===3||n===6){
        for(const midi of chord.slice(2))pluck(midi,.377,n===3?.052:.035,'triangle')
      }
      if(lead){
        pluck(lead,.55,.129)
        pluck(lead+12,.24,.019)
      }
      if(n%2===1)this.note(1600,when,.044,.014,'sine',this.band,610)
      if(n===0||n===4)this.note(127,when,.153,.099,'sine',this.band,47)
      this.step=(this.step+1)%128
      this.next+=n%2?.269:.331
    }
  }
  dispose(){
    this.stopVoice();this.motor?.stop()
    this.bus?.disconnect()
    if(this.ctx&&this.owns)this.ctx.close()?.catch(()=>{})
  }
}
