import {Clay,starGeometry,transform} from '../ice/modeling.mjs'

const pi=Math.PI,tau=2*pi,star=starGeometry()
const jet=0x142035,graphite=0x273956,chrome=0xbbd5ed,ivory=0xfff0c4,amber=0xffb945
// Dimensions in assembled vehicle space. Each wing has its own footprint,
// span and centre clearance. Rack and exhaust mounts are independent.
export const fittings={
  // wing: foot X, Y, Z, tip X, centre cutout, lift
  // rack: X, Y, Z, scale   jets: X, Y, Z, scale   lights: X, Y, Z, scale
  red:{wing:[.52,1.12,-1.41,.96,0,.29],rack:[.53,1.059,-1.36,.89],jets:[.57,.85,-1.59,.91],lights:[.4,.235,-1.515,.89]},
  'tiger-kart':{wing:[.637,1.111,-1.236,1.089,.344,.236],rack:[.76,1.107,-1.222,.81],jets:[.66,.856,-1.395,.84],lights:[.316,.288,-1.268,.86]},
  'monster-truck':{wing:[.677,1.983,-1.089,1.052,0,.228],rack:[.68,1.992,-1.039,1.06],jets:[.782,1.355,-1.156,1.05],lights:[.345,.721,-1.188,.96]},
  turtle:{wing:[.35,.96,-1.368,.943,0,.201],rack:[.342,1.089,-1.248,.811],jets:[.478,.742,-1.352,.875],lights:[.231,.432,-1.376,.862]},
  moto:{wing:[.094,.893,-.781,.344,0,.159],rack:[.107,.827,-.784,.51],jets:[.166,.797,-.82,.517],lights:[.099,.809,-.937,.391]},
  frag_common:{wing:[.616,1.116,-1.267,1.03,0,.309],rack:[.699,1.104,-1.309,.879],jets:[.648,.647,-1.63,.97],lights:[.197,.313,-1.477,.72]},
  frag_rare:{wing:[.49,.757,-1.559,.865,0,.284],rack:[.526,.786,-1.535,.754],jets:[.52,.454,-1.717,.718],lights:[.225,.315,-1.734,.722]},
  'birthday-star-6':{wing:[.714,1.185,-1.889,1.103,0,.218],rack:[.832,1.164,-1.946,.898],jets:[.618,.454,-2.032,.911],lights:[.316,.241,-2.036,.826]},
  'bubble-rescue':{wing:[.774,1.281,-1.593,1.066,.481,.266],rack:[.898,1.437,-1.405,.896],jets:[.823,.904,-1.721,.875],lights:[.457,.417,-1.808,.791]}
}

export function wheelTrim(type,r,side){
  const m=new Clay(),blue=type==='aqua',pink=type==='ruby',sun=type==='gold'
  const enamel=blue?0x1ee2ee:pink?0xf44779:sun?amber:chrome
  const metal=blue?0x98effa:pink?0xffcbaa:sun?0xffd37e:0xb9d2e6
  const disk=(c,x,d,h,n=20)=>m.cylinder(c,side*x*r,0,0,d*r,d*r,h*r,n,0,0,pi/2)
  // A recessed charcoal barrel, machined lip and swept spokes leave the tyre
  // visible. The inner face overlaps the original rim by 3% of the radius.
  disk(graphite,-.018,.593,.075)
  disk(jet,.022,.544,.022)
  m.ring(enamel,side*r*.028,0,0,.553*r,.036*r,0,pi/2,0,20)
  const count=blue?3:sun?7:5
  const pt=(a,k,x)=>[side*r*x,r*k*Math.cos(a),r*k*Math.sin(a)]
  for(let i=0;i<count;i++){
    const a=tau*i/count+pi*.05,b=a+.22*side
    m.quad(metal,pt(a-.37,.112,.075),pt(a+.31,.112,.075),
      pt(b+.14,.527,.041),pt(b-.11,.527,.041),side<0)
    if(blue||sun)m.quad(enamel,pt(a+.09,.186,.076),pt(a+.22,.241,.074),
      pt(b+.28,.506,.047),pt(b+.136,.524,.048),side<0)
  }
  disk(graphite,.071,pink?.259:.194,.065,12)
  disk(enamel,.106,pink?.216:.127,.024,12)
  if(pink)m.add(star,transform(side*r*.123,0,0,side*pi/2,.176*r))
  else disk(ivory,.126,.063,.025,6)
  return m
}

function blade(m,[foot,h,z,w,gap,lift]){
  const k=Math.min(1,w*1.19),y=h+lift,back=z-.126*k
  for(const s of [-1,1]){
    m.box(graphite,s*foot,h+lift*.44,z-.057*k,.095*k,lift+.091*k,.163*k,-.463)
      .box(chrome,s*foot,h+.071*k,z-.034*k,.124*k,.056*k,.222*k,-.159)
    // Swept, tapered aerofoil. Separate blades clear the tiger tail and the
    // rescue car's bubble wand. No support struts through the rear fenders.
    const pt=(u,t,b=0)=>[s*(gap+u*(w-gap)),y+(.053*u+.028*t+b)*k,back+k*(.178-.141*u-t*(.375-.113*u))]
    const quad=(c,a,b,d,e)=>m.quad(c,a,b,d,e,s<0)
    quad(graphite,pt(0,0),pt(1,0),pt(1,1),pt(0,1))
    quad(jet,pt(0,0,-.061),pt(0,1,-.061),pt(1,1,-.061),pt(1,0,-.061))
    quad(chrome,pt(0,0),pt(0,0,-.061),pt(1,0,-.061),pt(1,0))
    quad(amber,pt(0,1),pt(1,1),pt(1,1,-.061),pt(0,1,-.061))
    quad(jet,pt(0,0),pt(0,1),pt(0,1,-.061),pt(0,0,-.061))
    quad(amber,pt(.672,0,.004),pt(.79,0,.004),pt(.63,1,.004),pt(.515,1,.004))
    quad(ivory,pt(.825,0,.004),pt(.887,0,.004),pt(.725,1,.004),pt(.663,1,.004))
    m.round(jet,s*w,y+.069*k,back-.093*k,.055*k,.195*k,.371*k,.167,-.221)
      .box(amber,s*(w+.031*k),y+.119*k,back-.102*k,.016*k,.038*k,.282*k,-.221)
  }
}

function pennant(m,rack,cone){
  const [side,h,z,k]=rack,x=-side
  m.cylinder(graphite,x,h+.039*k,z,.054*k,.089*k,.209*k,9)
    .cylinder(amber,x,h+.122*k,z,.048*k,.054*k,.069*k,9)
    .cylinder(graphite,x,h+.581*k,z,.017*k,.026*k,k,8)
  if(cone){
    m.cylinder(0xce6821,x,h+1.04*k,z,.205*k,.039*k,.501*k,10)
      .cylinder(0xffad4b,x,h+1.062*k,z,.191*k,.036*k,.467*k,10,0,.32)
      .cylinder(0xffdf81,x,h+1.284*k,z,.239*k,.231*k,.092*k,10)
      .egg(0x20cab2,x,h+1.371*k,z,.253*k,.174*k,.253*k)
      .egg(0xff779d,x,h+1.539*k,z,.207*k,.204*k,.203*k)
      .egg(0xda2542,x,h+1.764*k,z,.083*k,.081*k,.081*k)
      .beam(0x248051,[x,h+1.79*k,z],[x+.096*k,h+1.907*k,z],.014*k)
    for(let i=0;i<10;i++){
      const a=i*pi*.2
      m.egg(i%2?ivory:amber,x+.195*k*Math.cos(a),h+(1.53+.049*Math.sin(3*a))*k,z+.196*k*Math.sin(a),.023*k,.035*k,.021*k,0,0,.47,6)
    }
  }else{
    m.egg(amber,x,h+1.265*k,z,.048*k,.048*k,.048*k)
      .cylinder(chrome,x,h+1.088*k,z,.017*k,.019*k,.293*k,7)
    const at=(u,t)=>[x-.061*k*Math.sin(6.1*u),h+k*(1.195-.097*u-.401*t*(1-.54*u)),z-.715*k*u]
    for(let i=0;i<6;i++){
      const u=i/6,v=(i+1)/6
      m.quad(i===4?ivory:i===5?amber:0xf73540,at(u,0),at(v,0),at(v,.868),at(u,.868))
        .quad(amber,at(u,.868),at(v,.868),at(v,1),at(u,1))
    }
    for(const s of [-1,1])m.add(star,transform(x+k*(-.051+.019*s),h+.996*k,z-.202*k,s*pi/2,.146*k))
  }
}
function nozzles(m,[offset,y,z,k]){
  for(const s of [-1,1]){
    const x=s*offset
    m.beam(jet,[.66*x,y-.079*k,z+.36*k],[x,y,z-.015*k],.132*k,6,true)
    const can=(c,l,r,r2,h)=>m.cylinder(c,x,y,z+k*l,r*k,r2*k,k*h,12,pi/2)
    can(graphite,.004,.137,.184,.386)
    can(chrome,.17,.055,.149,.241)
    can(amber,-.134,.192,.192,.067)
    can(chrome,-.237,.139,.181,.128)
    can(jet,-.301,.158,.159,.016)
    can(0xee472c,-.315,.121,.12,.019)
    can(0xffba38,-.341,.085,.059,.047)
    can(ivory,-.366,.05,.042,.009)
    m.box(jet,x+s*.144*k,y+.034*k,z-.067*k,.068*k,.046*k,.318*k,0,-s*.17)
  }
}

export function accessory(id,type){
  const m=new Clay(),a=fittings[id]
  if(type==='wing')blade(m,a.wing)
  if(type==='flag'||type==='cone')pennant(m,a.rack,type==='cone')
  if(type==='rocket')nozzles(m,a.jets)
  return m
}

export function diffuser(id,kit){
  const m=new Clay(),[x,y,z,k]=fittings[id].lights,turbo=kit==='turbo'
  for(const s of [-1,1]){
    m.round(jet,s*x,y,z+.194*k,.428*k,.145*k,.548*k,.22)
      .box(graphite,s*x,y-.062*k,z-.054*k,.432*k,.031*k,.089*k)
    for(let i=0;i<(turbo?3:2);i++){
      const d=(i-(turbo?1:.5))*.116*k
      m.box(turbo?0xff6325:0x1acbde,s*(x+d),y,z-.093*k,.061*k,.112*k,.026*k,0,0,s*.29)
        .box(turbo?0xffd685:0x89fcff,s*(x+d),y+.019*k,z-.107*k,.031*k,.054*k,.012*k,0,0,s*.29)
    }
  }
  return m
}
