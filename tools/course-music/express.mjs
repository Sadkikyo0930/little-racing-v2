// 追风天际线 · Seaside Expressway. A major, 144 BPM.
// The three-note call on the first overpass returns above the city.
import { phrase, scale } from './phrases.mjs'
import { studio } from './studio.mjs'

const pitch = scale(69)
const chords = { // bass and close-position upper parts
  A: [33,52,57,61,64], Gs:[32,52,56,59,64], Fm:[30,52,57,61,66],
  D: [38,54,57,62,64], Cs:[37,52,57,61,64], Bm:[35,54,57,59,62],
  E: [40,52,56,59,64], Cm:[37,52,56,59,61], G:[31,50,55,59,62],
  Es:[40,52,57,59,64], D6:[38,54,57,59,62]
}
const hook = phrase('A Gs Fm D Cs Bm D E', [
  '3--. 2-1- a--b --1-', '2--- --.c --2- 5---',
  '3--. 2-1- b--1 --3-', '4--- 3-2- 1--- ..a-',
  'a-1- 3--5 --3- -2-1', '2--. b-2- 4--3 --2-',
  '1--. 6-5- 4--3 --1-', '2--- ---a 2--- ..12'
])
const lane = phrase('Fm Cm D A Bm Cs D E', [
  'b-.b ..1- 3--- .1-2', 'c--- -a-. ..3- 2-1-',
  'b-.b ..1- 4--- -3-2', '1--- -a-. ..1- --a-',
  '2--1 -b-. 2--4 --3-', '1--. a-1- 3--- .2-1',
  'b-1- 2-4- --3- 2-1-', 'c--- -2-- -5-- ..23'
])
const lift = phrase('D Cs Bm E Fm Cm D Es', [
  '4--- -3-2 1--- --.b', '1-3- --2- 1--. a-1-',
  '2--4 --b- 2--4 --6-', '5--- --.2 --5- --7-',
  '8--. 7-6- 5--6 --3-', '5--- 3--2 --1- --a-',
  'b-1- 2--4 --3- 4-6-', '5--- ---- --.. 1-2-'
])
const high = phrase('A Gs Fm D Cs Bm D E', [
  '3--. 2-1- a--b --1-', '2--- --.c --2- 5---',
  '3--. 2-1- b--1 --3-', '4--- 3-2- 1--- 2-4-',
  '5--. 5-3- 1--3 --5-', '6--. 4-2- b--2 --4-',
  '6--5 --4- 3--2 --1-', '2--- --.5 --7- --52'
])
const tunnel = phrase('Fm D A E Bm D6 G Es', [
  'b--- ---- ..ab 1-3-', '4--- ---3 --2- 1---',
  'a--- .1-- --3- ---5', '2--- ---- ..2- c-a-',
  'b--- 2--b --4- --3-', '2--- 1--b --1- 4-6-',
  '5--- 4--- 2--- 1-2-', '5--- --.2 .5.2 .5.7'
])
const last = phrase('A Gs Fm D Bm Cs D E', [
  '8--. 7-5- 3--5 --8-', '7--- --.5 --2- 5---',
  '6--. 5-3- 1--3 --6-', '4--- 3-2- 1--- .1-3',
  '2--. 4-6- 4--2 --b-', '1--. 3-5- 3--1 --a-',
  'b-1- 2-4- --3- 4-6-', '5--- --2- --.. a-2-'
])
const song = [...hook, ...lane, ...lift, ...high, ...tunnel, ...lift, ...last]

export const express = {
  title: '追风天际线', name:'expreso', bars:song.length, bpm:144,
  seed:510283, swing:.014, space:1.035, echo:.75
}

export function renderExpress() {
  const { hit, finish, random } = studio(express)
  for (let i=0; i<song.length; i++) {
    const { chord, events }=song[i]
    const section=i>>3, m=i%8, bar=i*16
    const [root, ...keys]=chords[chord]
    const quiet=section===4 && m<6, chorus=[3,6].includes(section)
    const rise=section===2 || section===5
    const fill=m===7 || (m===3 && section!==2)
    const jitter=()=>random()*.004
    const play=(voice,k,key,d,vol,pan=0,wet=.1,delay=0,v=0,human=0)=>
      hit(voice,bar+k,key,d,vol,pan,wet,delay,v,human)

    // Wide, short chord attacks answer a pedal bass. The tunnel keeps only
    // a sustained pad and a descending electric-piano figure at first.
    for (const [j, key] of keys.entries()) {
      const pan=[-.53,.32,-.2,.52][j]
      if (quiet || rise || chorus || i<2 || m===7)
        play('poly',0,key,15.5,quiet?.116:.071,pan,.205,0,1,jitter())
      if (!quiet) {
        const chops = rise ? [0,3,6,10,14] : section===1 ? [2,6,11,14] : [0,6,10,14]
        for (const k of chops) {
          if (m===7 && k>=12) continue
          play('poly',k,key,k===0?3.2:1.32,k===0?.136:.104,pan,.107,0,0,jitter())
        }
      }
    }
    const line = quiet ? [[0,0,6],[7,12,2],[10,7,3]] :
      rise && m>3 ? [[0,0,2],[2,12,1],[4,0,1.8],[6,12,2],[8,0,2],[10,12,1.7],[12,0,1.5],[14,12,1.5]] :
      [[0,0,2.74],[3,0,.9],[6,12,1.66],[8,0,2.4],[11,7,.84],[12,12,1.6],[14,7,1.48]]
    for (const [k,offset,d] of line) {
      if (m===7 && k>10) continue
      const bass = ['Gs','Cs'].includes(chord) && offset===7 ? root+8 : root+offset
      play('turbo',k,bass,d,(quiet?.285:.369)*(offset?.81:1),0,.019,0,+(k===0))
    }
    // Moving city lights to the sides of the melodic centre.
    const arp=quiet ? [3,2,1,0,1,2,0,1] : [0,2,3,1,0,1,3,2]
    for (let j=0; j<8; j++) {
      if ((i<4||section===1) && j%2===0 || (m===7&&j>5)) continue
      const tone=keys[arp[j]]+12
      play('spark',j*2,tone,1.1,quiet?.108:chorus?.082:.067,j%2?.54:-.47,.13,.115,0,jitter())
    }
    for (const [j,{ pos:k,length:d,token }] of events.entries()) {
      const key=pitch[token]
      const accent = d>=3 ? 1 : d===1 ? .77 : .91
      const length = d - (d>=3?.27:.19)
      const scoop = +(j===0 && (m%2===0 || section===6))
      const voice=quiet || (section===1 && m<4) ? 'spark' : 'comet'
      play(voice,k,key,length,(quiet?.39:.342)*accent,0,.17,quiet?.27:.178,scoop)
      if (voice==='spark') play('poly',k,key-12,length,.122,.13,.26,0,1)
      if (chorus || section===5) {
        play('comet',k,key-12,length,.107*accent,-.16,.16,0,0,.008)
        if (d>3) play('spark',k,key+12,2.1,.059,.25,.25,.12)
      }
      if (d>=5 && !quiet) {
        const harmony = [...keys, ...keys.map(n=>n+12)].filter(n=>n<key-2 && n>=key-9)
        if (harmony.length) play('poly',k+.12,Math.max(...harmony),length-.23,.132,.23,.185)
      }
    }

    // Ascending glass notes mark the exit from the tunnel and the two
    // lifts, leaving clear room for the opening of the next phrase.
    if (m===7 && [2,4,5].includes(section)) {
      for (const [j,key] of [64,68,71,76,80,83].entries())
        play('spark',10+j,key,1.44,.127+j*.006,-.39+.14*j,.238,.106)
    }
    const kicks = quiet ? (m<2?[0]:[0,7,10]) : section===1?[0,3,6,8,11]:[0,4,8,12]
    for (const k of kicks) if (!(m===7&&k===12)) play('kick',k,60,0,quiet?.316:.482,0,.027)
    for (const k of quiet?[8]:[4,12]) {
      if (m===7&&k===12) continue
      play('snare',k,60,0,quiet?.27:.365,0,.195,0,quiet?1:0,.002)
      if (chorus || rise) play('snare',k,60,0,.117,.26,.29,0,1,.013)
    }
    for (let k=0;k<16;k+=2) {
      if (m===7 && k>10 || quiet && (m<2||k%4===0)) continue
      const open = !quiet && k%4===2 && (k===6 || k===14 || chorus)
      play('metal',k,60,0,(open?.124:k%4?.129:.087)*(quiet?.71:1.073),k%4?-.266:.23,.102,0,+open,jitter())
      if (rise && m>4 && k<12) play('metal',k+1,60,0,.058,.31,.09,0,0,jitter())
    }
    if (m===0 || (chorus && m===4)) play('metal',0,60,0,.175,-.27,.24,0,2)
    if (fill && !quiet) {
      for (const k of (m===7?[10,11,12,14,15]:[14,15])) {
        if (k<=11) play('snare',k,60,0,.19+(k-10)*.061,.09,.13,0,1)
        else play('skin',k,[52,50,47,43][k-12],0,.319-.025*(k-12),.13*(k-13.5),.138)
      }
    }
    if (m===7) {
      play('rush',0,60,16,.33,-.18,.17,0,1)
      play('rush',16,60,10.5,.231,.25,.18)
    }
  }
  return finish(-12.6)
}
