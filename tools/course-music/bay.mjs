// 小螃蟹跳跳舞 · Shell Bay. F major, 116 BPM.
// A steel pan takes two steps sideways, a whistle answers, then the
// whole band tiptoes onto the wooden bridge.
import { phrase, scale } from './phrases.mjs'
import { studio } from './studio.mjs'

const pitch = scale(65)
const chords = {
  F:[41,57,60,65,69], C:[36,55,60,64,67], C7:[36,58,60,64,67],
  Bb:[34,58,62,65,70], Am:[33,57,60,64,67], Dm:[38,57,62,65,69],
  Gm:[31,58,62,65,67], A7:[33,57,61,64,67], Eb:[39,58,63,67,70],
  F6:[41,57,60,62,65], Cs:[36,55,60,65,67]
}
const crab = phrase('F C Bb F Gm Am Bb C7', [
  '5-.3 .1-. .3-5 --..', '2--. .a-2 --.. 2-3-',
  '4-.6 .4-. .1-b --..', '3--. ..5- 3--1 --.a',
  'b-.2 .4-. .6-- .4-2', '3-.5 .3-. .a-- .1-3',
  '4-4. .6-- 5-4. .1-.', '2--- ..a- 2-3. .4-.'
])
const sand = phrase('F C Bb F Gm C7 F C7', [
  '5-.3 .1-. .3-5 --..', '2--. .a-2 --.. 3-5-',
  '6-.4 .1-. .4-6 --..', '5--- .3-1 --.. a-1-',
  '2-.4 .6-. .4-2 --.1', 'c-.2 .4-. .5-. .2-.',
  '1--- .a-1 --.. .3-.', '2--- .... a-c. .2-.'
])
const bridge = phrase('Dm Am Bb F Gm Dm Eb C7', [
  'b-1. .3-- --.1 .b-.', 'a-c. .3-- --.. 5-3-',
  'b-1. .4-- .1-. .b-.', 'a--. .1-- ..3. .5-.',
  '6-.4 .2-. .b-2 --.4', '3-.1 .b-. .1-3 --..',
  '4--2 --4. .2-4 --..', '5--- .4-. .2-. a-c-'
])
const jump = phrase('Bb C Am Dm Gm C7 F F6', [
  '4--6 --.8 --6. .4-.', '5--2 --.. .a-2 --3-',
  '5--3 --.2 --3. .5-.', '6--- .3-. .1-. b-1-',
  '2--4 --6. .4-2 --..', '5-.4 .2-. .a-2 --..',
  '3--5 --.8 --5. .3-.', '1--- ..a. .1-. .3-.'
])
const wave = phrase('F C Bb F Gm Am Bb C7', [
  '5-.3 .1-. .3-5 --..', '2--. .a-2 --.. 2-3-',
  '4-.6 .4-. .1-b --..', '3--. .1-3 --5. .8-.',
  '6--. .4-2 --.b --..', '5--. .3-1 --.a --..',
  '4-4. .6-- 5-4. .1-.', '2--- ..a- 2-3. .4-.'
])
const turn = phrase('Bb C A7 Dm Gm C7 F Cs', [
  '6-.6 .4-. .1-4 --..', '5-.5 .2-. .a-2 --..',
  '3-.3 .5-. .7-5 --..', '6-.5 .3-. .1-b --..',
  'b-2. .4-- .6-4 --..', '2-4. .5-- .4-2 --..',
  '1--. .3-. .5-8 --..', '5--. ..2- .... a-2-'
])
const song=[...crab,...sand,...bridge,...jump,...wave,...turn]

export const bay = {
  title:'小螃蟹跳跳舞', name:'beach', bars:song.length, bpm:116,
  seed:7624, swing:.115, space:.83, echo:.75
}

export function renderBay() {
  const { hit, finish, random }=studio(bay)
  for (let i=0; i<song.length; i++) {
    const section=i>>3, m=i%8, bar=i*16
    const {chord,events}=song[i], [root,...keys]=chords[chord]
    const bridge=section===2, jumping=section===3, last=section===5
    const small=bridge && m<4, breakBar=m===7 && [1,3,5].includes(section)
    const whistle=section===1 || jumping && m<4
    const jitter=()=>random()*.005
    const play=(voice,k,key,d,vol,pan=0,wet=.1,delay=0,v=0,human=0)=>
      hit(voice,bar+k,key,d,vol,pan,wet,delay,v,human)

    // Thumb and upstroke have opposite pick orders. Leave a space at the
    // end of the phrase so the rim and conga can answer the melody.
    const strokes=small?[2,10]:[2,6,10,14,...(m%2===0?[7]:[11])]
    for (const k of strokes) {
      if (breakBar && k>=6) continue
      const up=k%4!==2
      for (let j=0; j<4; j++) {
        const key=keys[up?3-j:j], loud=up?.091:k===6||k===14?.179:.151
        play('nylon',k,key,up?.68:1.27,loud,-.37+.046*j,.142,0,+up,.004+j*.009+jitter())
      }
    }
    if (!small) {
      for (let j=0; j<3; j++) {
        const key=keys[j]
        play('reed',0,key,4.1,.048,.29,.185)
        if (m%2 && !breakBar) play('reed',8,key,2.1,.06,.31,.191)
      }
    }
    const pattern=small ? [[0,0,5],[6,7,2],[12,12,2]] :
      m%2===0 ? [[0,0,3.7],[5,7,1.25],[7,12,2.45],[10,7,2.75],[14,0,1.5]] :
      [[0,0,4.2],[6,7,1.65],[8,12,1.45],[10,0,3.29],[14,7,1.4]]
    for (const [k,shift,d] of pattern) {
      if (breakBar && k>6) continue
      play('round',k,root+shift,d,(shift?.348:.435)*(small?.86:1),0,.046,0,0,.008+jitter())
    }
    for (const [j,{pos:k,length:d,token}] of events.entries()) {
      const key=pitch[token], accent=(d===1?.76:d>=3?1:.94)*(1+.04*random())
      const duration = d-.16
      if (whistle) {
        play('whistle',k,key+12,duration,(key>=74?.196:key>=70?.239:.266)*accent,-.04,.238,.102,+(j===0))
        if (j===0 || d>=3) play('pan',k,key,duration,.196*accent,.145,.123)
      } else if (bridge) {
        play('wood',k,key,duration,.419*accent,.01,.185,.13)
        if (d>=3) play('reed',k,key,duration,.153,-.1,.22,.1,0,.021)
      } else {
        play('pan',k,key,duration,.418*accent,.04,.183,.119,+(j===0))
        if (section>=3 && d>=2) play('wood',k,key-12,duration,.143,-.21,.124,0,0,.013)
      }
    }
    // Little replies on alternate bars. The last return inverts the call.
    if (section===0 || section===4) {
      if (m===0||m===2) {
        const tones=m===0?[69,72]:[65,70]
        for (let k=0;k<2;k++)
          play('whistle',13+1.55*k,tones[k]+12,1.39,.166,.23,.23,.157,+(k===0))
      } else if (m===1 || m===5) {
        for (const k of [3,7,10]) play('wood',k,keys[(k+2)%4],1.2,.156,.4,.154)
      }
    }
    if (whistle || last || bridge && m>=4) {
      for (const [j,k] of [0,3,6,9,12,14].entries()) {
        if (breakBar && k>=6) continue
        const key=keys[[0,2,1,3,2,0][j]]
        play('wood',k,key,1.31,.129,.39,.152,.083,0,jitter())
      }
    }
    if (last && m<4) {
      for (const [j,k] of [13,14.5].entries())
        play('whistle',k,keys[2+j]+12,1.19,.161,-.12,.24,.1,+!j)
    }

    for (const k of small?[0,10]:m%2===0?[0,6,8,13]:[0,5,8,14]) {
      if (!breakBar || k<6) play('kick',k,60,0,k===0?.393:.301,0,.047,0,1)
    }
    for (const k of small?[4,12]:[4,12,...(m%2===0?[7]:[15])]) {
      if (breakBar && k>=6) continue
      play('rim',k,60,0,k%4?.129:.244,-.147,.167,0,+(k%4!==0),.009+jitter())
      if (jumping && k%4===0) play('snare',k,60,0,.136,.13,.151,0,1,.012)
    }
    const skins=m===7 ? [[3,57,1],[6,51,0],[8,57,0],[9,57,1],[11,53,0],[12,51,0],[14,48,0]] :
      m%2 ? [[3,57,1],[6,52,0],[10,57,1],[11,55,1],[14,50,0]] :
      [[2,55,1],[5,50,0],[9,55,1],[10,57,0],[14,52,0]]
    for (const [k,key,mute] of skins)
      if (!small || k>7) play('skin',k,key,0,(mute?.131:.212)*(m===7?1.2:1),key>=55?.263:-.29,.211,0,mute,jitter())
    for (let k=0;k<16;k++) {
      if ((small && k%2) || (breakBar&&k>7)) continue
      play('sand',k,60,0,[.108,.062,.174,.076][k%4]*(.96+.09*random()),
        k%2?.487:-.29,.096,0,+(k%4===2),jitter())
    }
    if (m===0 && !small) play('metal',0,60,0,.114,.126,.205,0,2)
    if (m===7) {
      play('rush',0,60,24,.32,-.65,.202,0,1)
      play('rush',7,60,20,.31,.65,.202)
    }
  }
  return finish(-12.74)
}
