import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { express } from '../tools/course-music/express.mjs'
import { bay } from '../tools/course-music/bay.mjs'

const base = new URL('../docs/',import.meta.url)
const assets = new URL('assets/',base)
const bundle = readFileSync(new URL('index-Cam3Integrated.js',assets),'utf8')
const manifest = JSON.parse(readFileSync(new URL('production-sha256.json',base)))
const songs = {expreso:'music-expreso-skyline.mp3', beach:'music-beach-crab.mp3'}
const home = 'music-home-BBegVvGU.mp3'
const city = 'music-race-BfTxsXqn.mp3'
const digest = data => createHash('sha256').update(data).digest('hex')

// Test the actual selector and lazy-loading player in the shipped bundle.
// A fake Audio records src assignments. No DOM, network or family data.
function player(id, enabled=true) {
  const seen = []
  class Audio {
    setAttribute() {}
    listeners = {}
    addEventListener(event,callback) { this.listeners[event]=callback }
    emit(event) { this.listeners[event]?.() }
    async play() { this.plays=(this.plays || 0)+1; this.paused=false }
    set src(s) { this.url=s; seen.push(new URL(s).pathname.split('/').pop()) }
    get src() { return this.url || '' }
  }
  const start = bundle.indexOf('function courseSong(')
  const end = bundle.indexOf(',ls=`',start)
  assert.ok(start>0 && end>start)
  const js = bundle.slice(start,end).replaceAll('import.meta.url','base')+'; new cs(id)'
  const music = runInNewContext(js,{
    id,Audio,URL,base:assets.href,Ga:new URL(city,assets).href,
    Wa:new URL(home,assets).href,ss:()=>({enabled,volume:1}),
    es:{home:.35,race:.45},os:x=>x
  })
  return {music,seen}
}

test('course resolution precedes audio selection, with the original city fallback',()=>{
  assert.ok(bundle.includes('lp=new cs(tp.id)'))
  for (const id of ['viejo','unknown',undefined]) {
    const {music,seen}=player(id)
    assert.deepEqual(seen,[home])
    music.unlock()
    assert.deepEqual(seen,[home,city])
  }
  assert.equal(digest(readFileSync(new URL(city,assets))),
    '2d19a96d6cf7bfdbf5753e164a58ddc181e968187e9636b86fd533742abd5be3')
  assert.equal(digest(readFileSync(new URL(home,assets))),
    '5807314cb4ab7ba7aadf2dccdbf4cf91d077bf2dc6d0dbcd0d3acce47ec68339')
})

// The real scheduler must start before GO even with raceTime frozen at 0.
// No synthetic engine or UI event is needed to prime it.
test('snow countdown starts one score and honours saved music and mute settings',()=>{
  // Load just the audio classes, without instantiating a Three.js renderer.
  const source=file=>readFileSync(new URL('ice/'+file+'.mjs',base),'utf8')
    .replace(/^import .*$/gm,'').replace(/^export /gm,'')
  const clamp=(n,low,high)=>Math.min(high,Math.max(low,n))
  const {Sound,WinterMusic}=runInNewContext(
    source('score')+'\n'+source('audio')+'\n;({Sound,WinterMusic})',{clamp})
  const ctx={currentTime:1}
  const sound=new Sound()
  const steps=[]
  let begins=0,stops=0
  // Use the production scheduling loop, replacing only the synthesizer.
  sound.music=Object.assign(Object.create(WinterMusic.prototype),{
    ctx,
    begin(time){begins++; this.mix={}; this.origin=ctx.currentTime; this.index=0; assert.equal(time,0)},
    playStep(index,at,night,cave){steps.push([index,at,cave])},
    stop(){stops++;this.mix=null},
  })
  const gain={setTargetAtTime(value){this.value=value}}
  sound.ctx=ctx
  sound.out={gain:{setTargetAtTime(){}}}
  sound.fader={gain}
  const settings={enabled:true,volume:.35},audio={ctx,ready:true,muted:false}
  const run={time:0,race:{raceTime:0},running:false,player:{trackIndex:0},track:{sectionAt:()=>({id:'cave'})}}
  const render=()=>{
    sound.sync(audio,settings,true)
    sound.tick(run)
    ctx.currentTime+=.15;run.time+=.15
  }
  render()
  assert.equal(gain.value,.35)
  assert.equal(steps[0][0],0)
  assert.equal(steps[0][2],false)
  const countdown=steps.length
  run.running=true;run.sleigh={active:false}
  render()
  assert.equal(begins,1)
  assert.ok(steps.length>countdown&&steps.at(-1)[2])
  assert.equal(steps.at(-1)[0],steps.length-1)
  run.running=false
  settings.enabled=false
  render()
  assert.equal(stops,1)
  assert.equal(sound.music.mix,null)
  settings.enabled=true;audio.muted=true
  render()
  assert.equal(begins,1)
  audio.muted=false
  render()
  assert.equal(begins,2)
  assert.equal(gain.value,.35)
})

test('ice keeps WinterMusic and creates no competing race player',()=>{
  const {music,seen}=player('aurora')
  music.unlock()
  assert.deepEqual(seen,[home])
  assert.equal(music.tracks.race,undefined)
  assert.match(bundle,/if \(snowCircuit\) lp\.stop\(true\);\s*else lp\.play\("race"\)/)
  assert.match(readFileSync(new URL('ice/audio.mjs',base),'utf8'),/new WinterMusic\(/)
})

for (const score of [express,bay]) {
  const id = score.name
  test(id+': wait for confirmed, audible start and assign one looping race song',()=>{
    const {music,seen}=player(id,false)
    music.unlock()
    music.prefs.enabled=true
    music.muted=true
    music.unlock()
    music.muted=false
    music.prefs.volume=0
    music.unlock()
    assert.deepEqual(seen,[home])
    music.prefs.volume=1
    music.unlock()
    music.unlock()
    assert.deepEqual(seen,[home,songs[id]])
    assert.equal(music.tracks.race.loop,true)
    assert.equal(music.tracks.race.playsInline,true)
    assert.equal(music.tracks.home.src,new URL(home,assets).href)
  })

  test(id+': indexed 44.1 kHz stereo MP3, duration agrees with the score',()=>{
    const file=songs[id], mp3=readFileSync(new URL(file,assets))
    assert.equal(digest(mp3),manifest['assets/'+file])
    assert.equal(mp3.toString('ascii',0,3),'ID3')
    const first = 10 + [...mp3.subarray(6,10)].reduce((n,x)=>128*n+x,0)
    assert.equal(mp3.readUInt16BE(first) >> 1,0x7ffd) // MPEG-1 Layer III
    assert.equal(mp3[first+2] >> 4,8) // CBR 112 kbit/s
    assert.equal((mp3[first+2] >> 2)&3,0)
    assert.notEqual(mp3[first+3] >> 6,3)
    const index = first + 36
    assert.match(mp3.toString('ascii',index,index+4),/^(Info|Xing)$/)
    const length = mp3.readUInt32BE(index+8)*1152/44100
    assert.ok(Math.abs(length-score.bars*240/score.bpm)<.09)
    assert.ok(mp3.length<1500000)
  })
}

test('a paused native loop resumes once, respecting mute, visibility and exits',()=>{
  const {music}=player('expreso')
  const song=music.tracks.race
  music.unlock()
  music.wanted=music.current='race'
  song.duration=93.38
  function rewind(from,paused=true) {
    song.currentTime=from
    song.emit('timeupdate')
    song.currentTime=.023
    song.paused=paused
    song.emit('seeked')
  }
  rewind(21)
  rewind(93,false)
  assert.equal(song.plays,undefined)
  rewind(93)
  song.emit('seeked')
  assert.equal(song.plays,1)
  for(const key of ['muted','hidden']){
    music[key]=true
    rewind(93)
    music[key]=false
  }
  music.prefs.enabled=false
  rewind(93)
  music.prefs.enabled=true
  music.wanted='home'
  rewind(93)
  music.wanted=null
  rewind(93)
  assert.equal(song.plays,1)
  assert.equal(song.paused,true)
})

test('winter bells keep headroom across the shared motor, boost and pre-fader send',()=>{
  const start=bundle.indexOf('let u=.08+i*.082+s*.04;')
  const end=bundle.indexOf('this._coquiTimer-=',start)
  assert.ok(start>0 && end>start)
  const motor=bundle.slice(start,end)
  assert.doesNotMatch(motor,/tiger-kart|model\?\./)
  const lp={tracks:{},enabled:true,muted:false,volume:1}
  function levels(snowCircuit,i,s,finished=false){
    const mix={}
    const tap=k=>({gain:{setTargetAtTime:v=>{mix[k]=v}}})
    runInNewContext(motor,{t:{finished},s,i,n:{currentTime:0},lp,tp:{id:snowCircuit?'aurora':'viejo'},
      snowCircuit,r:{out:tap('direct'),send:tap('wet')}})
    return mix
  }
  for(const i of [0,.5,1,1.4])for(const s of [0,1]){
    const normal=levels(false,i,s),snow=levels(true,i,s)
    assert.equal(normal.direct,.08+i*.082+s*.04)
    assert.equal(normal.wet,1)
    assert(snow.direct>0 && snow.direct<=normal.direct*(s?.07:.09))
    assert(snow.wet>0 && snow.wet<=snow.direct*.4)
    assert(levels(true,i,s,true).direct<snow.direct)
  }
})

test('only an audible new theme trims the engine, including on slow starts',()=>{
  const start=bundle.indexOf('const raceSong = lp.tracks.race;')
  const end=bundle.indexOf('const level = (t.finished',start)
  assert.ok(start>0 && end>start)
  const song={paused:false, readyState:0, volume:.45}
  const lp={current:'race', enabled:true, muted:false, tracks:{race:song}, volume:1}
  const trim=(id,boost=0)=>runInNewContext(bundle.slice(start,end)+'trim',{tp:{id},lp,s:boost})
  assert.equal(trim('expreso'),1)
  song.readyState=4
  assert.equal(trim('expreso'),.52)
  assert.ok(Math.abs(trim('beach',1)-.445)<1e-9)
  assert.equal(trim('viejo'),1)
  assert.equal(trim('aurora'),1)
  song.volume=0
  assert.equal(trim('beach'),1)
  song.volume=.45
  song.paused=true
  assert.equal(trim('expreso'),1)
})
