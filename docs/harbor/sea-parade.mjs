import * as T from '../ice/three.mjs'
import {Clay,starGeometry,transform} from '../ice/modeling.mjs'
import {hill} from './island.mjs'
import {seeded} from './layout.mjs'

const pi=Math.PI,navy=0x10254d,azure=0x195cd6,turquoise=0x24cade,snow=0xf1ffff,gold=0xffb522,scarlet=0xf34643
const badge=starGeometry()
const eye=(m,x,y,z,k)=>{
  m.egg(navy,x,y,z,k,k*1.17,k*.828)
    .egg(snow,x*.975,y+k*.481,z+k*.733,k*.353,k*.353,k*.268,0,0,0,7)
}

// A little passenger vessel that sails above the rooftops. The whole model
// fits into a single draw, with a separate pair of moving flippers.
function skyFerry(){
  const m=new Clay()
  m.egg(azure,0,0,1.07,5.391,4.41,9.926,0,0,0,18)
    .egg(0x55d9f6,0,-.737,1.792,5.376,3.897,9.435,0,0,0,16)
    .egg(0xfff4cf,0,-1.417,2.347,5.083,3.432,8.921,0,0,0,16)
    .egg(azure,0,.966,-7.518,2.479,2.11,6.881,.418,0,0,12)
  for(const a of [-1,1]){
    m.egg(azure,2.621*a,3.578,-13.298,4.276,.779,2.052,.294,.226*a,.321*a)
      .egg(turquoise,2.71*a,3.398,-12.778,3.993,.644,1.749,.285,.258*a,.351*a)
      .egg(0xff9f8a,4.11*a,-.832,7.438,.817,.316,.66,0,a*.43)
    eye(m,3.754*a,.172,8.171,.774)
    for(let i=0;i<5;i++){
      const z=-4.89+i*2.036,x=a*(5.22-.058*(z-1.237)**2)
      m.cylinder(gold,x,.747,z,.56,.56,.233,12,0,0,pi/2)
        .cylinder(navy,x+.136*a,.747,z,.427,.427,.102,12,0,0,pi/2)
        .egg(0x94ffff,x+.233*a,.798,z,.083,.216,.281,0,0,0,7)
    }
    m.add(badge,transform(a*4.893,.941,5.875,pi*.5*a,1.013))
    for(let i=0;i<6;i++){
      const y=4.214+i*.401
      m.box(i%2?0xf34f38:0xfff8d9,a*2.193,y,-1.487,2.58-.3*i,.425,4.39)
    }
  }
  for(let i=-4;i<4;i++){
    const pt=n=>[n*.582,-.647+n*n*.061,11.048-n*n*.057]
    m.beam(navy,pt(i),pt(i+1),.132)
  }
  // Upper deck and the little observatory carrying the town's letters.
  m.round(0x99503f,0,3.803,-.648,7.479,.676,9.074,.203)
    .round(gold,0,4.13,-.648,7.657,.224,9.193,.198)
    .cylinder(snow,0,5.771,1.159,2.363,2.765,3.492,12)
    .cylinder(gold,0,7.626,1.159,2.899,2.824,.468,12)
    .egg(0xf3494b,0,7.843,1.159,2.603,2.065,2.635)
    .cylinder(gold,0,10.196,1.159,.085,.118,2.008,7)
    .tri(scarlet,[0,11.133,1.159],[0,10.25,1.159],[0,10.836,-1.782])
    .cylinder(0x662e42,0,6.134,-3.966,.801,.975,4.152,8)
    .cylinder(gold,0,8.152,-3.966,1.135,1.111,.486,8)
  for(let i=0;i<10;i++){
    const a=i*pi*.2
    m.box(0x1b567d,2.559*Math.sin(a),6.167,1.159+2.559*Math.cos(a),1.018,1.568,.246,0,a)
      .box(0xffd967,2.701*Math.sin(a),6.011,1.159+2.701*Math.cos(a),.688,.901,.121,0,a)
  }
  for(let i=0;i<4;i++)m.egg(snow,0,8.989+i*1.158,-4.359-i*1.226,.729+i*.16,.658+i*.147,.883+i*.193,0,0,0,7)
  return m
}
export function cloudFerry(scene,add){
  const hull=add(scene,skyFerry(),-12,23,-53,(m,t)=>{
    const a=t*.068-.57
    m.position.set(40*Math.sin(a),21.9+1.646*Math.sin(.714*t),-22-31*Math.cos(a))
    m.rotation.set(.062*Math.cos(.71*t),pi*.5-a,.068*Math.sin(.714*t))
    m.scale.setScalar(.966)
  })
  const fins=new Clay()
  for(const a of [-1,1])fins.egg(azure,a*5.28,-.51,-.535,4.72,.766,1.864,.15,-a*.732,-a*.236)
    .egg(turquoise,a*5.384,-.929,-.662,4.613,.654,1.581,.15,-a*.732,-a*.236)
    .egg(gold,a*7.636,-1.309,1.368,1.162,.397,1.576,0,-a*.732,-a*.236)
  add(hull,fins,0,-.871,2.416,(o,t)=>{o.rotation.x=.24*Math.sin(t*1.44);o.rotation.z=.068*Math.sin(t)})
}

function reefSide(m,x,z,seed){
  const y=hill(x,z)
  for(let j=-2;j<=2;j++){
    const h=1.15+seed()*2.483,w=z+j*.479
    const c=[0x26ca7e,0x9ee058,0x34cdba][Math.floor(seed()*3)]
    const p=[x,y+.44,w],l=[x*.971,y+h*.44,w-.247],r=[x*.944,y+h*.472,w+.205]
    m.tri(c,p,r,l).tri(c,r,[x*1.021,y+h,w+.465],l)
  }
  const color=seed()>.5?0xff7167:0xf18fd5
  const branch=(a,b)=>m.beam(color,a,b,.108,5)
  branch([x,y,z],[x*.932,y+2.12,z])
  for(let k=0;k<3;k++){
    const v=.73+k*.373,u=k%2?1:-1
    const p=[x*.935,y+v+.279,z+.451*u],q=[x*.942,y+v+.687,z+.54*u]
    branch([x*.967,y+v,z],p);branch(p,q)
    m.rock(0xffbfc1,...q,.144,.168,.144)
  }
  for(let n=0;n<4;n++)m.rock([0x5159aa,0x478ec6,0x664098,0x157c82][n],x*.994,y+.512,z+.573*n-.972,.679,.47+seed()*.469,.693)
}

function shoal(c,k){
  const m=new Clay()
  for(let j=0;j<4;j++){
    const z=j*1.852,y=Math.cos(j*2.61)*.846,x=.319*Math.sin(j*5.214),s=j===0?1.35:.86
    m.egg(c,x,y,z,.263*s,.522*s,.917*s,0,0,0,8)
      .egg(snow,x,y,z+.125*s,.28*s,.475*s,.149*s,0,0,0,7)
      .egg(snow,x,y,z-.39*s,.247*s,.413*s,.119*s,0,0,0,7)
      .tri(c,[x,y,z-.667*s],[x,y-.485*s,z-1.217*s],[x,y+.443*s,z-1.237*s])
      .tri(c,[x,y+.37*s,z-.42*s],[x,y+.79*s,z-.293*s],[x,y+.369*s,z+.439*s])
    m.egg(navy,x-k*.201*s,y+.138*s,z+.461*s,.103*s,.139*s,.123*s,0,0,0,6)
      .egg(snow,x-k*.272*s,y+.184*s,z+.517*s,.041,.053,.045,0,0,0,5)
  }
  return m
}

export function aquarium(scene,stamp,add,mat){
  const reef=new Clay(),tank=new Clay(),rng=seeded(713)
  const pt=(z,j,r)=>[r*Math.cos(j*pi/16),hill(0,z)+.671+r*Math.sin(j*pi/16),z]
  for(let i=0;i<20;i++){
    const a=-54-2*i,b=a-2
    for(let j=0;j<16;j++){
      tank.quad(0xffffff,pt(a,j,8.42),pt(a,j+1,8.42),pt(b,j+1,8.42),pt(b,j,8.42))
      if(i%4===0){
        reef.beam(0x184685,pt(a,j,6.617),pt(a,j+1,6.617),.207,5)
          .beam(0x7efbff,pt(a,j,6.387),pt(a,j+1,6.387),.066,5)
      }
    }
    for(const k of [-1,1]){
      reef.beam(0x185b88,[k*5.91,hill(0,a)+.58,a],[k*5.91,hill(0,b)+.58,b],.424,4,true)
        .beam(0x45f3e5,[k*5.883,hill(0,a)+.823,a],[k*5.883,hill(0,b)+.823,b],.108,4,true)
      if(i%2===1)reefSide(reef,k*(6.461+rng()*.774),a-.547,rng)
      if(i%4===0)reef.cylinder(gold,k*6.38,hill(0,a)+1.286,a,.476,.513,.334,8)
      if(i%3===2)for(let j=0;j<6;j++){
        const x=k*(5.733+rng()*.24),y=hill(0,a)+1.59+j*.48,z=a+rng(),r=rng()*.158+.067
        reef.ring(0x8efbff,x,y,z,r,.022,0,pi/2,0,8)
      }
    }
  }
  // Coral is inside the arched tunnel. Keep the exterior visible farther away.
  stamp(reef,0,0,0,0,47)
  const glass=new T.Mesh(tank.geometry(),new T.ShaderMaterial({
    side:T.DoubleSide,uniforms:{time:mat.uniforms.time},
    vertexShader:`varying vec3 p;
      void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 p;
      uniform float time;
      void main(){
        float h=1.-abs(p.x)*.117;
        float y=p.y+.716*p.x,z=p.z*.7+time*.46;
        float u=sin(2.1*z+.747*y+sin(3.72*y-time));
        float v=sin(2.697*y-z+sin(z*1.247+time));
        float ray=pow(.5+.5*sin(z*2.93+y*.487+1.242*sin(.51*z-time*.71)),7.);
        vec3 c=mix(vec3(.009,.039,.267),vec3(.005,.616,.933),.157+h*.842);
        c+=vec3(.014,.197,.22)*ray;
        c+=vec3(.079,.329,.261)*smoothstep(1.23,1.74,u+v)*h;
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`
  }))
  scene.add(glass)
  for(const k of [-1,1])for(let i=0;i<3;i++){
    const base=-61-12*i
    const school=add(scene,shoal([0xff8640,0xffd833,0xfc6ca8][(i+(k>0?1:0))%3],k),k*6,8,base,(o,t)=>{
      const u=t*.46+i*2.85+k
      const z=base+Math.sin(u)*3.71
      o.position.set(k*(6.072+.369*Math.sin(u)),hill(0,z)+3.721+.592*Math.cos(2.4*u),z)
      o.rotation.set(.279*Math.sin(u*2.78)-.27,.188*Math.cos(u*2.19),.074*Math.sin(u*3.69))
      o.scale.setScalar(.674+.049*i)
    })
    school.userData.range=59
  }
}
