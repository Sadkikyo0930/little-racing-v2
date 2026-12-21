import {Clay,starGeometry,transform} from '../ice/modeling.mjs'
const pi=Math.PI,W=0xfffae6,gold=0xffba18,red=0xf13b3b,navy=0x173659,blue=0x247bd1,cyan=0x62efff,star=starGeometry()

export function biplane(){
  const m=new Clay()
  // Cockpit between the broad lower wing and the narrower upper wing.
  m.egg(red,0,.114,-.137,.76,.714,2.694,0,0,0,16)
    .egg(gold,0,.15,-1.421,.52,.49,1.836)
    .egg(navy,0,.745,-.15,.522,.13,.621)
    .ring(W,0,.767,-.176,.503,.086,pi/2)
    .cylinder(gold,0,.114,1.897,.68,.751,.779,16,pi/2)
    .cylinder(navy,0,.114,2.364,.435,.574,.305,14,pi/2)
    .egg(red,0,.114,2.63,.291,.302,.441)
    .egg(red,0,.241,-2.625,1.535,.118,.651,0,0,0,14)
    .egg(gold,0,.779,-2.788,.126,.947,.58,-.348)
    .egg(red,0,.782,-2.732,.128,.753,.465,-.348)
    .round(cyan,0,.855,.48,1.004,.575,.106,.28,-.41)
  for(const s of [-1,1]){
    for(const j of [0,1]){
      const r=j===0?-1:1,y=.462+r*.769,z=.671+(j?0:.223)
      m.round(red,2.181*s,y,z,4.682,.212,1.438,.252,-.037)
        .round(W,3.29*s,y,z,.584,.228,1.45,.131,-.037)
        .round(gold,4.219*s,y,z,.759,.256,1.456,.281,-.037)
      if(j)m.add(star,transform(1.054*s,.255,-2.422,pi,.359))
    }
    for(const v of [-1,1])m.beam(navy,[s*2.776,-.222,.94+.467*v],[s*2.829,1.236,.671+.437*v],.058)
    m.beam(navy,[s*.61,.116,.551],[s*1.16,1.17,.57],.049)
      .beam(0x6b2a24,[s*.346,-.21,.671],[s*.804,-.934,.676],.091)
      .cylinder(navy,s*.83,-.866,.681,.349,.349,.209,13,0,0,pi/2)
      .cylinder(gold,s*.946,-.866,.681,.217,.217,.045,12,0,0,pi/2)
      .add(star,transform(s*.141,.996,-2.811,pi/2*s,.237))
  }
  return m
}
export function propeller(){
  const m=new Clay()
  for(const a of [-1,1])m.egg(navy,0,a*.672,0,.168,.798,.073)
    .egg(gold,0,a*1.33,0,.154,.225,.084)
  return m
}
export function launch(){
  const m=new Clay()
  m.egg(0x134a97,0,.018,.324,1.534,.748,3.174)
    .round(red,0,.435,-.841,3.098,.761,3.732,.292)
    .egg(red,0,.438,.801,1.61,.574,2.625)
    .round(W,0,.819,-.882,3.159,.299,3.646,.266)
    .egg(W,0,.821,.763,1.58,.299,2.622)
    .round(0x297fc7,0,1,-.57,2.571,.17,3.409,.314)
    .round(cyan,0,1.334,1.015,2.211,.558,.131,.156,-.312)
    .round(gold,0,1.056,2.04,.772,.089,1.613,.143,.115)
    .box(navy,0,1.216,.729,1.632,.373,.434)
  for(const k of [-1,1]){
    m.round(navy,k*.686,.674,-2.77,.501,1.282,.46,.22)
      .round(0xd9e4eb,k*.686,1.283,-2.788,.534,.285,.452,.217)
      .beam(W,[k*1.33,.82,-2.074],[k*1.33,1.374,-2.074],.067)
      .beam(W,[k*1.33,1.374,-2.074],[k*1.33,1.374,.803],.059)
      .beam(W,[k*1.33,1.374,.803],[k*1.33,.805,.803],.062)
      .add(star,transform(k*1.566,.436,-.361,pi/2*k,.316))
  }
  return m
}
export function seal(c){
  const m=new Clay()
  m.egg(c,0,0,0,.791,.642,.841)
    .egg(0xfffeeb,0,-.142,.382,.703,.517,.561)
    .egg(navy,0,.041,.925,.145,.099,.098)
    .ring(0xff662a,0,-.431,0,.799,.199,pi/2)
  for(const k of [-1,1]){
    m.egg(navy,k*.316,.133,.742,.091,.135,.062)
      .egg(W,k*.316,.162,.808,.03,.035,.02)
      .egg(0xff8b89,k*.503,-.043,.789,.124,.077,.044)
      .egg(c,k*.706,-.286,.085,.221,.092,.393,.054,k*.524,-.205)
    for(const a of [0,1])m.beam(navy,[k*.218,-.113-a*.087,.869],[k*.503,-.084-a*.192,.884],.014)
  }
  return m
}
export function ring(){
  const m=new Clay()
  m.ring(0xff861b,0,0,0,6.49,.417,0,0,0,38)
    .ring(0xffe64a,0,0,0,6.245,.303,0,0,0,38)
    .ring(W,0,0,0,5.83,.114,0,0,0,38)
  for(let i=0;i<12;i++){
    const a=i*pi/6
    m.egg(i%3?W:gold,6.476*Math.cos(a),6.476*Math.sin(a),0,.526,.526,.47,0,0,0,7)
  }
  m.add(star,transform(0,6.33,-.471,pi,1.785))
  return m
}
export function flagGate(){
  const m=new Clay()
  for(const i of [-1,1]){
    m.cylinder(0xff5c12,i*5.3,2.67,0,.148,.193,6.26)
      .cylinder(0xffac13,i*5.3,.638,0,.398,.451,2.134)
      .egg(W,i*5.3,5.914,0,.311,.331,.311)
      .box(0xff8327,i*4.397,4.173,.214,1.789,2.482,.12)
    m.add(star,transform(i*4.39,4.5,.308,0,.771))
      .add(star,transform(i*4.39,4.5,.118,pi,.771))
  }
  for(let i=-10;i<=10;i++)m.box(i%2?W:navy,.491*i,.216,0,.493,.044,.491)
    .box(i%2?navy:W,.491*i,.216,.491,.493,.044,.491)
  return m
}
export function dinoEgg(c){
  const m=new Clay().egg(0xfff8e2,0,.926,0,.824,1.153,.843,0,0,0,12)
  for(let i=0;i<11;i++){
    const a=i*2.41,y=i*.153-.74,r=.813*Math.sqrt(1-y*y/1.33)
    m.egg(c,r*Math.sin(a),y+.926,r*Math.cos(a),.223,.235,.061,-y*.721,a)
  }
  m.add(star,transform(0,2.78,0,0,.611))
    .ring(0xffbf13,0,.067,0,1.371,.074,pi/2)
  return m
}
