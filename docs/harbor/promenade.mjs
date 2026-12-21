import {Clay,tint,starGeometry,transform} from '../ice/modeling.mjs'
import {ground,hill,nearest} from './island.mjs'
import {seeded,blocked} from './layout.mjs'

const pi=Math.PI,tau=2*pi,indigo=0x1d385c,gold=0xffb62b,shell=0xfff2cc,coral=0xf34b51,
  blue=0x207baa,teal=0x179783,wood=0x8d4b41,star=starGeometry()
const emblem=(m,x,y,z,r,yaw=0)=>m.add(star,transform(x,y,z,yaw,r))

// Silhouettes built from branching limbs, small overlapping crowns and
// clusters of blossoms. The orchard, cherries and palms are instanced.
export function orchard(m,blossom){
  const colors=blossom?[0xbf4773,0xee7290,0xff91af,0xffbbbf,0xffdbcf]:
    [0x16725c,0x20945c,0x46b95b,0x83ce4c,0xb0df57]
  m.cylinder(wood,.065,1.774,0,.274,.479,4.14,7,0,0,-.14)
    .cylinder(0xb46a45,.246,3.055,0,.133,.318,2.571,7,0,0,.209)
  for(let i=0;i<7;i++){
    const a=i*2.4,r=1.419+.362*Math.sin(a*3),x=r*Math.cos(a),z=r*Math.sin(a)
    const h=3.53+(i%3)*.492+r*.24
    m.beam(wood,[.22,1.773+i*.165,0],[x,h,z],.166,5)
      .rock(colors[1+i%2],x,h,z,1.466,1.094,1.533,.07,a,0,i%3===0?1:0)
      .rock(colors[2+i%2],x*1.127,h+.588,z*1.105,1.366,1.032,1.399,.1,a+.442,0)
    const c=blossom?0xffe1dc:0xff8e12
    m.rock(c,x+.97*Math.cos(a),h+.147,z+.944*Math.sin(a),.233,.229,.216)
    if(blossom)m.rock(0xffadd0,x+.66*Math.cos(a),h-.429,z+.77*Math.sin(a),.282,.275,.278)
  }
  m.rock(colors[2],0,4.576,.16,2.533,1.849,2.402,0,.562,0,1)
    .rock(colors[3],-.471,5.605,.106,2.017,1.292,1.927,.135,.323,.067,1)
    .rock(colors[4],.3,6.232,.341,1.14,.709,1.347,0,.75,0)
  for(let i=0;i<4;i++)m.rock(colors[i%2],.508*Math.cos(i*1.63),.158,.47*Math.sin(i*1.63),.414,.431,.463)
}

// Folded, drooping palm fronds use fewer triangles than the old balls.
export function palm(m){
  for(let i=0;i<6;i++){
    const x=.178*i
    m.cylinder(i%2?0xbd7845:0xcf9259,x,.548+i*1.147,0,.322-i*.02,.428-i*.021,1.32,7,0,0,-.163)
  }
  for(let i=0;i<10;i++){
    const a=i*tau/10,s=Math.sin(a),c=Math.cos(a),k=i%2?.81:1
    const pos=(d,w,h)=>[.92+(d*s+c*w)*k,6.66+h+(i%2)*.664,(d*c-s*w)*k]
    const rib=[pos(0,0,0),pos(1.24,0,.887),pos(2.779,0,.627),pos(4.022,0,-.125),pos(4.585,0,-1.143)]
    for(const side of [-1,1]){
      const edge=[rib[0],pos(1,.622*side,.453),pos(2.624,.823*side,.144),pos(3.774,.38*side,-.645),rib[4]]
      const leaf=i%2?(side<0?0x65bd45:0xaddd43):(side<0?0x0e9269:0x28b955)
      m.tri(leaf,rib[0],rib[1],edge[1],side<0)
        .quad(leaf,rib[1],rib[2],edge[2],edge[1],side<0)
        .quad(leaf,rib[2],rib[3],edge[3],edge[2],side<0)
        .tri(leaf,rib[3],rib[4],edge[3],side<0)
    }
    if(i%3===0)m.rock(0xa55524,.841+.466*s,6.217,.461*c,.369,.483,.386)
  }
}

export function lamp(m){
  m.cylinder(indigo,0,2.237,0,.094,.151,4.633)
    .cylinder(teal,0,.414,0,.237,.342,.769)
    .cylinder(gold,0,.785,0,.241,.274,.105)
    .cylinder(gold,0,4.411,0,.175,.234,.162)
    .egg(gold,0,4.74,0,.204,.281,.204,0,0,0,7)
    .ring(indigo,0,4.067,.487,.51,.092,0,pi/2,0,12)
    .beam(indigo,[0,4.453,0],[0,4.592,1.258],.088)
    .cylinder(indigo,0,4.461,1.281,.181,.559,.426,6)
    .cylinder(0xffec9d,0,3.961,1.281,.421,.262,.624,6)
    .cylinder(indigo,0,3.608,1.281,.336,.128,.18,6)
    .egg(gold,0,3.425,1.281,.104,.17,.104,0,0,0,6)
  for(const s of [-1,1])m.beam(indigo,[s*.41,4.27,1.281],[s*.25,3.622,1.281],.035,4)
}

export function boulevard(m){
  m.cylinder(indigo,0,2.575,0,.072,.134,5.44)
    .cylinder(gold,0,.37,0,.173,.263,.741)
    .egg(gold,0,5.416,0,.19,.26,.19)
    .box(indigo,0,5.076,.895,.137,.15,2.069)
    .box(0x0d8992,0,3.991,.984,.091,2.143,1.459)
    .box(0xffcd52,0,3.021,.984,.108,.146,1.47)
  for(const s of [-1,1]){
    m.tri(0xffc132,[.058*s,2.977,.244],[.058*s,2.977,1.72],[.058*s,2.512,.984],s<0)
    emblem(m,s*.077,4.095,.984,.67,s*pi/2)
  }
}

function flowers(m,x,y,z,k,c,amount=5){
  for(let i=0;i<amount;i++){
    const a=i*2.04
    const u=x+k*(i-(amount-1)*.5)*.408,v=y+k*(.25+.12*Math.cos(a)),w=z+k*.116*Math.sin(a)
    m.rock(i%2?0x19975d:0x59b141,u,v-.19*k,w,.414*k,.302*k,.459*k,0,a,0)
      .rock(i%3===2?0xffecaa:c,u,v+.084*k,w+.194*k,.201*k,.226*k,.196*k)
  }
}
function boxOfFlowers(m,x,y,z,k,c){
  m.box(0x945040,x,y+.176*k,z,2.38*k,.483*k,.753*k)
    .box(0xe58c59,x,y+.42*k,z,2.53*k,.17*k,.84*k)
  flowers(m,x,y+.473*k,z,k,c)
}
export function front(m,b,ht,roof){
  const {type,w,d,id}=b,z=d*.5
  // A shaded arcade, decorative shutters and an enamel hanging shop sign.
  for(const s of [-1,1]){
    m.box(0xf4deac,s*(w*.5-.22),ht*.5,-z-.093,.39,ht,.233)
    if(type==='bakery'||type==='clock')for(let i=0;i<3;i++){
      const u=s*(w*.5+.16),v=1.95+i*3.14
      for(let j=-1;j<=1;j+=2){
        m.box(roof,u,v,j*d*.24-1.188,.216,1.94,.513,0,.114)
          .box(roof,u,v,j*d*.24+1.188,.216,1.94,.513,0,-.114)
          .box(shell,u,v-1.058,j*d*.24,.57,.25,2.178)
        if(i===1)for(let l=-1;l<=1;l++){
          m.rock(0x29965b,u+s*.188,v-.88,j*d*.24+l*.546,.366,.396,.446)
            .rock(id%2?coral:gold,u+s*.377,v-.606,j*d*.24+l*.546,.193,.176,.184)
        }
      }
    }
    m.box(tint(roof,.539),0,ht+.338,s*d*.538,w+1.282,.134,.226)
    m.box(0xf5dfae,0,ht-.347,s*(z+.124),w+.78,.139,.116)
    for(let i=-2;i<=2;i++)m.box(wood,i*w*.224,ht-.227,s*(z+.24),.151,.353,.669,.23*s)
    m.box(tint(roof,.684),s*(w*.5-.376),ht*.475,z+.096,.122,ht-.568,.161)
    boxOfFlowers(m,s*(w*.5-1.288),.093,z+.635,.841,s===1?0xff548b:gold)
  }
  if(type==='clock'||type==='hotel'){
    for(let j=0;j<2;j++){
      const y=ht+4.984+j*1.775
      if(type==='clock')m.box(j?0x246188:shell,0,y,0,j?4.63:6.269,.166,j?4.626:6.266)
    }
  }
  m.box(0xb15a39,0,.194,z+.451,3.142,.26,.852)
    .box(shell,0,.167,z+.974,3.61,.128,.428)
    .box(roof,0,2.776,z+.423,2.251,.428,.154)
  for(let i=-2;i<=2;i++)m.egg(gold,i*.381,2.78,z+.524,.068,.061,.057,0,0,0,5)
  const u=w*.5-.572
  m.beam(indigo,[u,4.338,z],[u,4.338,z+2.331],.087)
    .beam(indigo,[u,3.575,z],[u,4.316,z+.85],.066)
    .cylinder(roof,u,3.407,z+1.708,.913,.913,.233,12,0,0,pi/2)
    .ring(gold,u,3.407,z+1.708,.863,.078,0,pi*.5,0,14)
  for(const s of [-1,1])emblem(m,u+.146*s,3.407,z+1.708,.639,s*pi/2)
}

export function serviceBay(m,z){
  for(const s of [-1,1]){
    const x=4.313*s
    m.box(0xf98929,x,8.412,z+.568,2.425,.554,.482)
      .box(shell,x+s*.551,7.861,z+.563,2.844,.233,.462)
    for(let i=0;i<3;i++)m.cylinder(i%2?gold:indigo,7.269*s,.318+.406*i,z+.902,.71,.71,.417,14)
    for(let i=-3;i<=3;i++)m.box(0x63d7fb,8.508*s,5.58,i*1.851,.134,.212,1.688)
  }
  for(let i=0;i<12;i++)m.box(i%2?gold:shell,-7.108+i*1.29,5.974,z+1.814,.788,.163,.115)
  for(let i=0;i<4;i++){
    const x=-5.951+i*2.261
    m.box(0xf8d78d,x,4.856,z+.664,1.298,.147,.444)
  }
  const y=8.374
  for(const s of [-1,1])for(let i=0;i<3;i++)m.egg(gold,s*(2.876+i*.427),y,z+1,.122,.122,.122,0,0,0,6)
}

function rosette(){
  const m=new Clay()
  const point=(r,i,y)=>[r*Math.cos(i*pi/16),y,r*Math.sin(i*pi/16)]
  for(let i=0;i<32;i++){
    const p=point(3.85,i,.164),q=point(3.85,i+1,.164)
    m.tri(0x386187,[0,.164,0],q,p)
      .quad(i%4<2?0xfed576:0x4394af,p,q,point(4.067,i+1,.167),point(4.067,i,.167))
    if(i%4===0){
      const c=i%8?0x7db0c3:0xf4d386
      m.tri(c,point(1.231,i-1,.167),point(1.231,i+1,.167),point(3.511,i,.167))
    }
  }
  const shape=star.clone()
  shape.rotateX(-pi/2);shape.scale(1,.017,1)
  m.add(shape,transform(0,.168,0,0,1.323))
  shape.dispose()
  return m
}

// A ring of pocket gardens around the duck pond, and benches
// facing the bakery. Keep all curbs clear for drivers and mission routes.
export function promenade(stamp){
  stamp(rosette(),0,hill(0,24),24)
  const seat=new Clay()
  for(const s of [-1,1]){
    seat.box(indigo,s*.944,.311,0,.146,.621,.562)
      .box(indigo,s*.944,.765,-.324,.137,1.075,.118,-.17)
    boxOfFlowers(seat,2.147*s,.034,0,.667,s===1?0xff4374:gold)
  }
  for(let i=-1;i<=1;i++)seat.box(0xb86533,0,.601,.207*i,2.669,.141,.192)
    .box(0xe59544,0,1.026+.213*i,-.384-.033*i,2.669,.19,.094,-.165)
  for(const [x,z,a] of [[13.55,13.78,-.77],[27.49,9.273,pi],[40.4,7.16,-2.32],[-61.893,9.426,1.364],[-83.741,-18.217,.89]]){
    if(!blocked({x,z},1.2))stamp(seat,x,ground(x,z),z,a)
  }
  const rng=seeded(900)
  for(let i=0;i<34;i++){
    const a=i*tau/34,x=32+Math.cos(a)*14.268,z=-4+Math.sin(a)*11.859
    const p={x,z}
    if(nearest(p).dist<7.33||blocked(p,.922))continue
    const m=new Clay()
    m.rock(0xf09e73,0,-.276,0,1.63,.71,1.096,0,0,0,0)
    if(i%4)flowers(m,0,.3,0,.878,i%3?0xfb689f:0xffcb36)
    stamp(m,x,ground(x,z),z,pi/2-a)
  }
  for(const [x,z,w,d,c] of [[14.79,10.8,4.32,3.301,0xff5482],[9.89,6.86,1.691,4.666,gold],[-10.51,8.544,1.554,3.853,coral],[-69,-1,7,2,gold],[-77.12,-91.66,6,4,0xf55e9d]]){
    const m=new Clay()
    for(let i=0;i<12;i++){
      const u=Math.cos(i*2.4)*w*(.46+.55*rng()),v=Math.sin(i*2.4)*d*(.51+.46*rng())
      flowers(m,u,.096,v,.436+rng()*.41,i%3?c:shell,3)
    }
    stamp(m,x,ground(x,z),z)
  }
}
