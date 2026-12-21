import {Clay,transform,starGeometry} from '../ice/modeling.mjs'
import {seeded,outcrops,blocked,gates,ribWay} from './layout.mjs'
import {roads,area,ground,hill,bank,nearest,places,distance} from './island.mjs'
const pi=Math.PI,tau=2*pi,gold=0xffba28,ivory=0xffefce,clay=0xb75635,navy=0x25324d
const star=starGeometry()

function meadow(m,leaves,seed){
  for(let i=0;i<9;i++){
    const a=i*2.4,s=Math.sin(a),c=Math.cos(a),h=.763+seed()*1.26
    const point=(r,y,w=0)=>[r*c-w*s,h*y,r*s+w*c]
    const root=point(0,0),bend=point(.69,.79),peak=point(1.272,1.11)
    for(const side of [-1,1]){
      const p=point(.521,.639,.278*side)
      const color=leaves[2*(i%2)+(side===1?1:0)]
      m.tri(color,root,bend,p,side<0).tri(color,bend,peak,p,side<0)
    }
  }
}

// Detail clusters are instanced and culled with the village's existing batches.
export function fronds(type,m){
  if(type==='fern'){
    meadow(m,[0x087460,0x24ad62,0x6ec541,0xc3da45],seeded(78))
    for(let i=0;i<3;i++)m.rock(i%2?gold:0xff692e,.512*Math.cos(2*i),1.292+i*.091,.522*Math.sin(2*i),.254,.438,.282,.28,i,.24)
  }else if(type==='coral'){
    meadow(m,[0x169e93,0x40c2ae,0x2f8ccc,0x429dcc],seeded(52))
    for(let i=-1;i<2;i++)m.rock(i%2?0xff6e84:0xffbf4e,.589*i,1.194,.463,.464,.44,.413)
      .rock(0xffefd7,.589*i,1.564,.461,.243,.193,.246)
  }else if(type==='berm'){
    m.rock(0x89bded,0,.036,0,1.98,.85,1.45,0,0,0,1)
      .rock(0xf6ffff,-.18,.311,.05,1.876,.811,1.41,0,0,0,1)
    for(let i=-1;i<=1;i++){
      const h=.815+(1-Math.abs(i))*.473
      m.cylinder(i===0?0x43dce7:0x638aff,.533*i,.815+h*.371,0,.186,.277,h,5,0,i,-.356*i)
        .cylinder(0xe5fdff,.719*i,.815+h*.93,0,0,.23,.447,5,0,i,-.356*i)
    }
  }else return false
  return true
}
export function verges(detail){
  const rng=seeded(33212)
  for(const r of roads){
    if(r.crossing||!area(r.from))continue
    for(let i=3;i<r.pts.length-2;i+=1+Math.floor(3*rng())){
      const p=r.pts[i],q=r.pts[i+1],a=Math.atan2(q.x-p.x,p.z-q.z)
      for(const side of [-1,1]){
        const d=7.942+rng()**2*10.8,x=p.x+side*d*Math.cos(a),z=p.z+side*d*Math.sin(a)
        const v={x,z}
        if(bank(x,z)<5||nearest(v).dist<7.516||blocked(v,.7))continue
        if(x<-211&&x>-289&&z>40||x>251&&x<307&&Math.abs(z)<87)continue
        if(places.some(j=>distance(j.shell,v)<3.7||distance(j.npc,v)<3.5))continue
        const type=area(r.from)===1?'fern':area(r.from)===2?'berm':'coral'
        const k=(.58+rng()*.627)*(d<10?.879:1.21)
        detail.push({x,z,type,k,y:ground(x,z)-.082,yaw:6*rng(),shade:.99})
      }
    }
  }
}

// Uneven horizontal strata with undercut shelves, caprock, fern crowns
// and rough hexagonal faces. Each formation shares the nearby scenery tile.
function mesa(r,h,variant){
  const m=new Clay(),rng=seeded(233+Math.floor(variant*997))
  const levels=[[-5,1.04],[h*.144,.873],[h*.267,.813],[h*.304,.881],[h*.483,.717],[h*.537,.674],
    [h*.69,.752],[h*.749,.711],[h*.813,.948],[h*.963,.931],[h,.84]]
  const color=[0x8a3738,0xa54536,0xfba45d,0xc95939,0xe8864c,0xb84d39,0x873f44,0x693444,0xdb6641,0xffaf57]
  const sectors=9,edge=Array.from({length:sectors},()=>.828+.23*rng())
  const point=(j,i)=>{
    const a=i*tau/sectors,s=edge[i%sectors],k=r*s*levels[j][1]
    const y=levels[j][0]
    return [Math.sin(a)*k+y*.052,y+.657*Math.sin(a*2+variant*6)+.333*Math.sin(a+j*.626),Math.cos(a)*k]
  }
  for(let i=0;i<sectors;i++){
    for(let j=0;j<levels.length-1;j++)m.quad(color[j],point(j,i),point(j,i+1),point(j+1,i+1),point(j+1,i))
    m.tri(variant>.31?0x9db841:0xffb953,point(10,i),point(10,i+1),[h*.052,h+.414,0])
  }
  if(variant>.31){
    m.rock(0x42a14c,h*.05,h+.25,0,r*.79,r*.313,r*.724,0,.328,0,1)
    for(let i=0;i<5;i++)m.rock(i%2?0x238359:0x81bc36,h*.05+.518*r*Math.cos(2*i),h+.342,.481*r*Math.sin(2*i),r*.438,1.165+rng(),r*.417)
    for(let j=0;j<5;j++){
      const a=.331+j*1.029
      const p=n=>[Math.sin(a)*r*.832+h*.052,h-.952*n,Math.cos(a)*r*.834-.127*Math.sin(n)]
      m.beam(0x326b48,p(0),p(4),.081)
      for(let i=1;i<4;i++)m.rock(i%2?0x40a554:0x84bc36,...p(i),.581,.829,.422)
    }
  }
  return m
}

export function overgrowth(m,rng){
  for(const s of [-1,1]){
    m.rock(0x338757,s*7.714,12.45,0,3.699,1.431,2.421,0,0,0,1)
    for(let i=0;i<12;i++){
      const x=s*(4.33+rng()*6.548),z=-1.6+4*rng()
      m.rock(i%2?0x6ebc45:0x2b9d57,x,13.02+Math.sin(i),z,1.254,.71+rng(),1.173)
    }
    for(let i=0;i<7;i++){
      const x=s*(5.212+i*.764)
      const point=n=>[x+.28*Math.sin(n*.847),12.97-n,2.51]
      const steps=2+Math.floor(rng()*3.6)
      m.beam(0x426b32,point(0),point(steps),.081,4)
      for(let n=0;n<steps;n++)m.rock(n%2?0x55b947:0x2c9455,...point(n),.474,.755,.292,0,0,Math.sin(i+n)*.52)
      m.rock(i%2?0xe82c41:gold,...point(steps),.274,.393,.279)
    }
    // Ammonite fossil medallions, one on each side of the arch.
    const pos=i=>{
      const a=i*.421,r=.069+i*.039
      return [s*(8.79+r*Math.cos(a)),5.36+r*Math.sin(a),2.382]
    }
    m.cylinder(0x843849,s*8.79,5.42,2.151,1.599,1.597,.397,10,pi/2)
    for(let i=0;i<31;i++)m.beam(ivory,pos(i),pos(i+1),.136,5)
  }
}

function winged(){
  const m=new Clay()
  m.egg(0xeb6d35,0,0,0,.568,.544,1.471)
    .egg(0xffae49,0,.442,1.311,.611,.539,1.088)
    .cylinder(0xffb933,0,.334,2.607,.018,.409,1.659,8,pi/2)
    .cylinder(0xc63636,0,1.119,.614,.02,.353,1.514,8,-.862)
  for(const s of [-1,1]){
    m.egg(navy,s*.416,.572,1.762,.177,.239,.206)
    m.egg(ivory,s*.51,.646,1.891,.077,.087,.049)
    m.egg(0xc34536,s*.261,-.151,-1.058,.129,.123,.653,.18)
  }
  return m
}
function wing(){
  const m=new Clay()
  const u=[.09,0,.249],v=[1.84,.394,1.077],w=[4.863,.547,-.939]
  m.beam(0xff8a26,u,v,.173).beam(0xff9928,v,w,.105)
    .tri(0xfc6d39,u,v,[.424,0,-1.169],true)
    .tri(0xe54e34,v,[2.516,.11,-.291],[.424,0,-1.169],true)
    .tri(0xff8c37,v,w,[2.516,.11,-.291],true)
  return m
}
export function valley(scene,stamp,add,hatchling){
  for(const p of outcrops)stamp(mesa(p.r,p.height,p.variant),p.x,p.y,p.z,p.variant*tau)
  for(const [x,z,y,w,h]of [[-414,-131,-1,33,53],[-420,-80,0,26,66],[-408,15,-3,23,54],[-396,76,-5,24,48],[-377,136,-3,28,31],[-305,167,-2,34,42],[-341,165,-7,19,56],[-416,-42,-5,21,31]]){
    stamp(mesa(w,h,.337+.24*Math.sin(z)),x,y,z)
  }
  const mound=new Clay()
  mound.rock(0x249456,0,0,0,5.12,1.577,2.677,0,0,0,1)
  for(let i=0;i<14;i++){
    const edge=(j,high)=>{
      const a=j*pi/7
      return [Math.cos(a)*(high?2.546:1.854),high?2.516+1.332*(j%2):.618,Math.sin(a)*(high?2.546:1.854)]
    }
    mound.quad(i%3?ivory:0xffcc7a,edge(i,0),edge(i,1),edge(i+1,1),edge(i+1,0))
  }
  for(const [x,z,h] of [gates[0],gates[2]]){
    const y=hill(x,z)+13.667
    stamp(mound,x,y,z,h)
    const baby=add(scene,hatchling(0x40d782,0xff952f),x,y,z,(o,t)=>{
      const k=1.29+t*1.037
      o.rotation.set(.041*Math.sin(k),h+.257*Math.sin(k),.081*Math.cos(k))
      o.position.y=y+.809+.591*Math.sin(k)
    })
    baby.scale.setScalar(3.049)
  }
  // A fossil gallery spanning the road. The arch feet stay outside the kerb.
  for(let i=0;i<6;i++){
    const [x,z,h]=ribWay[i]
    const m=new Clay(),s=1-i*.044
    for(const k of [-1,1]){
      const p=j=>[k*(8.58*Math.cos(j*pi/16)+.17),1.12+10.293*Math.sin(j*pi/16)*s,0]
      for(let j=0;j<8;j++)m.beam(ivory,p(j),p(j+1),.711-.042*j,7)
      m.rock(clay,...p(0),1.963,2.535,1.617)
        .rock(gold,k*8.141,3.476,0,.624,.671,.738)
    }
    m.rock(ivory,0,1.1+10.13*s,0,1.236,.927,1.092)
    if(i===0)m.add(star,transform(0,1.153+10.058*s,.941,0,1.236))
    stamp(m,x,hill(x,z),z,h)
  }
  for(let i=0;i<3;i++){
    const body=add(scene,winged(),-292,25,-36,(o,t)=>{
      const a=t*.221+.47*i
      o.position.set(-292+63*Math.sin(a),29.86+i*3.673+1.44*Math.cos(2.4*t+i),-49+55*Math.cos(a))
      o.rotation.set(.059*Math.sin(a*9),a+pi*.5,-.231)
    })
    body.scale.setScalar(1.576-i*.21)
    for(const k of [-1,1]){
      const fin=add(body,wing(),0,0,0,(o,t)=>{o.rotation.z=k*(.157+.311*Math.sin(t*2.85+i))})
      fin.scale.x=k
    }
  }
}
