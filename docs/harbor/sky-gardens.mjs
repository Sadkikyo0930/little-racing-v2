import * as T from '../ice/three.mjs'
import {Clay,transform,starGeometry} from '../ice/modeling.mjs'
import {hill,ground} from './island.mjs'
import {seeded,apron,beachHuts} from './layout.mjs'
import {biplane,propeller} from './toys.mjs'

const pi=Math.PI,tau=2*pi,star=starGeometry(),mint=0x1cc8a6,navy=0x154477,gold=0xffbd3c,
  cream=0xfffbd7,red=0xff5755,blue=0x14a4cb,lemon=0xffdd69
// Streams are entirely over the ocean. The introductory ring corridor at
// x=279 remains clear and all in-bounds roofs sit below cruising altitude.
const gardens=[
  [177,20,18,10,.03,1],[179,99,23,14,pi,2],
  [216,165,17,12,pi*.88,0],[359,161,16,12,pi*.85,1],
  [416,57,21,16,-1.64,2],[425,-44,23,19,-1.315,3],
  [353,-151,22,15,-.66,2],[206,-134,21,13,-.19,0]
]

function isle(r,style,rng){
  const m=new Clay()
  const n=14,groups=[[-1.056,.1],[-.733,.42],[-.562,.663],[-.261,.937],[-.118,1.025],[0,1],[.056,.95]]
  const rings=groups.map(([y,d],j)=>Array.from({length:n},(_,i)=>{
    const a=tau*i/n,k=d*r*(1+.079*Math.cos(a*5)+.03*Math.sin(a*3))
    return [Math.sin(a)*k,y*r+(j<5?r*.148*(rng()-.5):0),Math.cos(a)*k]
  }))
  const c=[0x4b4d92,0x5a79ac,0x88bac3,0x348483,0x22ae72,0x83d746]
  for(let i=0;i<n;i++){
    const j=(i+1)%n
    for(let k=0;k<c.length;k++)m.quad(c[k],rings[k][i],rings[k][j],rings[k+1][j],rings[k+1][i])
    m.tri(0x8bda5a,rings[6][i],rings[6][j],[0,r*.086,0])
    if(i<2||i>n-2)continue
    const [x,,z]=rings[5][i]
    m.rock(0x44c368,x,.296,z,1.776,1.601,1.738)
    const point=v=>[x+.25*Math.sin(v+i),.273-v*1.427,z-.33*Math.cos(v)]
    const b=3+Math.floor(rng()*5)
    m.beam(0x267b66,point(0),point(b),.083,4)
    for(let v=0;v<b;v++)m.rock(v%2?0x189176:0x58be4a,...point(v),.778,.981,.73)
    m.rock(i%2?red:gold,x,1.32,z,.688,.816,.653)
  }
  m.cylinder(0x38ddf6,0,r*.071,r*.516,r*.374,r*.417,.304,18)
  for(const s of [-1,1]){
    const x=s*r*.56
    for(let i=-1;i<=1;i++){
      const z=i*r*.38,k=1.125+rng()*.782
      m.cylinder(0x994547,x,2.351,z,.263,.42,4.361,6)
        .rock(i%2?0x30bf72:0xff6579,x,4.387,z,1.631*k,2.209*k,1.563*k,0,.331,0,1)
        .rock(i%2?0x8dde4a:0xffb48e,x-.365,5.85,z,1.248*k,1.677*k,1.469*k,0,0,0,1)
    }
  }
  if(style>=2){
    const tall=style===3,h=tall?13:8
    m.cylinder(cream,0,h*.53,0,2.244,3.62,h,12)
      .cylinder(navy,0,h+.16,0,3.5,3.693,.527,16)
      .cylinder(0x2588b4,0,h+1.992,0,3.085,3.085,3.634,12)
      .cylinder(gold,0,h+3.834,0,3.684,3.381,.368,14)
      .egg(red,0,h+4.168,0,3.357,2.963,3.357,0,0,0,12)
      .cylinder(gold,0,h+7.417,0,.046,.223,1.471)
      .add(star,transform(0,h+8.534,0,0,1.317))
    for(let j=0;j<12;j++){
      const a=j*pi/6
      m.box(cream,3.066*Math.sin(a),h+2,3.066*Math.cos(a),.191,3.612,.22,0,a)
      if(!(j%2))m.box(navy,3.126*Math.sin(a),h*.45,3.126*Math.cos(a),.852,2.636,.142,0,a)
    }
    if(tall)for(const s of [-1,1]){
      m.cylinder(cream,s*5.536,5.323,.486,1.678,2.477,8.416)
        .cylinder(blue,s*5.536,12.451,.486,.307,2.713,6.106)
        .egg(lemon,s*5.536,15.661,.486,.523,.683,.523)
    }
  }else{
    // A little turbine cottage.
    m.cylinder(cream,0,4.125,0,1.923,3.302,8.59,10)
      .cylinder(red,0,9.87,0,.29,3.075,4.83,10)
      .cylinder(navy,0,6.356,2.12,.91,.91,1.009,10,pi/2)
      .box(blue,0,2.751,2.96,1.493,3.615,.4)
  }
  return m
}
function wheel(){
  const m=new Clay()
  for(let i=0;i<4;i++){
    const a=i*pi*.5
    m.box(navy,2.13*Math.cos(a),2.13*Math.sin(a),0,4.511,.237,.282,0,0,a)
      .box(cream,3.66*Math.cos(a),3.66*Math.sin(a),.22,4.269,1.206,.221,0,0,a)
      .box(gold,5.23*Math.cos(a),5.23*Math.sin(a),.343,.314,1.208,.154,0,0,a)
  }
  return m.egg(red,0,0,.5,.736,.736,.614)
}

function falls(m,h,r){
  const width=r*.243
  const point=(i,j)=>{
    const d=j/14,a=i*.641,s=.87+.048*Math.cos(a)+d*.16
    return [i/4*width*s,h*(1-d*d)+.769*(1-d),r*(.694+.794*d)+.134*Math.cos(a)]
  }
  for(let i=-4;i<4;i++)for(let j=0;j<14;j++){
    m.quad(0x90f7ff,point(i,j),point(i+1,j),point(i+1,j+1),point(i,j+1))
  }
  // Thin satellite rivulets make the silhouette read from the side.
  for(const k of [-1,1])for(let j=0;j<11;j++){
    const pt=i=>[k*(width+1.749+.64*Math.sin(i*.49)),(h-.7)*(1-(i/11)**2),r*(1+.28*i/11)]
    m.beam(0xe0fbff,pt(j),pt(j+1),.433,6)
  }
}
function rainbow(scene,x,y,z,r,yaw){
  const m=new Clay()
  const colors=[red,0xff9546,lemon,0x35efa6,0x28c7fa,0x9d7cfc]
  const point=(i,d)=>[(r-d)*Math.cos(i*pi/40),(r-d)*Math.sin(i*pi/40)*.808,0]
  for(let j=0;j<6;j++){
    const a=j*r*.035,b=(j+1)*r*.035
    for(let i=0;i<40;i++)m.quad(colors[j],point(i,a),point(i+1,a),point(i+1,b),point(i,b))
  }
  const o=m.mesh(new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,opacity:.693,depthWrite:false}))
  o.position.set(x,y,z);o.rotation.y=yaw
  scene.add(o)
}

function seaFoam(m,r,rng){
  const z=r*1.477
  for(let i=0;i<22;i++){
    const t=i*2.4,k=1.019+rng()*1.617
    m.egg(i%4?0xf1ffff:0x98ecff,Math.sin(t)*r*.326,.274+rng()*1.15,z+Math.cos(t)*2.039,k,k*.864,k,0,0,0,6)
  }
  for(let i=0;i<2;i++)m.ring(i?0x88ebff:0xf3fffb,0,.115+i*.026,z,r*(.48+.204*i),.177,pi/2,0,0,23)
}

export function gardensOfMist(scene,stamp,add,mat){
  const rng=seeded(791)
  const water=new T.ShaderMaterial({
    side:T.DoubleSide,
    uniforms:{time:mat.uniforms.time,night:mat.uniforms.night},
    vertexShader:`
      varying vec3 p;varying float haze;
      void main(){
        p=position;
        vec4 v=modelViewMatrix*vec4(position,1.);
        haze=smoothstep(37.,139.,-v.z);
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`
      varying vec3 p;varying float haze;uniform float time,night;
      void main(){
        float u=p.x+.055*sin(p.y*.7+time*4.);
        float band=.5+.5*sin(u*4.+sin(u*2.2));
        float v=p.y*.956+time*8.55+sin(u*3.)*3.;
        float foam=smoothstep(.64,1.,sin(v))*(1.-smoothstep(.11,.67,band));
        vec3 c=mix(vec3(.036,.573,.954),vec3(.417,.951,1.),band);
        c+=vec3(.69,.54,.326)*(foam+1.-smoothstep(.02,3.9,p.y));
        gl_FragColor=vec4(mix(c,vec3(.629,.925,.98),haze)*mix(vec3(1.),vec3(.243,.54,.74),night),1.);
        #include <colorspace_fragment>
      }`
  })
  for(const [x,z,y,r,yaw,kind]of gardens){
    stamp(isle(r,kind,rng),x,y,z,yaw)
    const foam=new Clay(),stream=new Clay()
    falls(stream,y,r);seaFoam(foam,r,rng)
    const flow=stream.mesh(water)
    flow.position.set(x,0,z);flow.rotation.y=yaw
    scene.add(flow)
    stamp(foam,x,0,z,yaw)
    if(kind<2){
      add(scene,wheel(),x+Math.sin(yaw)*3.294,y+6.511,z+Math.cos(yaw)*3.294,
        (o,t)=>o.rotation.set(0,yaw,.593*t,'YXZ'))
    }
  }
  rainbow(scene,179,0,60,39,1.901)
  rainbow(scene,427,0,5,56,1.641)

  // Beach huts and an open maintenance apron west of the hangar.
  const spare=biplane()
  spare.add(propeller().geometry(),transform(0,.117,2.582))
  for(const [x,z,yaw] of apron)stamp(spare,x,hill(x,z)+1.089,z,yaw)
  for(const [i,[x,z,yaw]]of beachHuts.entries()){
    const c=[red,blue,mint,gold,red,mint][i]
    const m=new Clay()
    m.box(cream,0,1,0,5.76,6.099,4.466)
      .box(c,0,3.639,2.272,6.071,.791,.341)
      .box(navy,0,1.531,2.279,1.456,3.152,.249)
    for(let i=-3;i<=3;i++)m.box(i%2?cream:c,i*.87,3.136,3.017,.871,.249,1.648,.33)
    for(const k of [-1,1]){
      m.box(c,k*1.644,4.914,0,4.003,.394,5.467,0,0,-.491*k)
        .box(blue,k*1.752,1.947,2.369,1.28,1.375,.183)
        .box(c,k*2.666,1.745,2.255,.303,3.784,.304)
    }
    m.tri(cream,[-2.791,3.86,2.215],[2.791,3.86,2.215],[0,5.78,2.215])
      .add(star,transform(0,4.487,2.29,0,.636))
    stamp(m,x,ground(x,z),z,yaw)
  }
}
