// Bubble rescue kart. All dimensions are in V2 wheel-rig units (+Z forward).
// The two rigid body batches, steering wheel and tyre assemblies are shared
// by the racing, turntable and free-roam versions, including the bonnet paint.
import * as T from '../ice/three.mjs'
import {Clay} from '../ice/modeling.mjs'
import {bubbleKit} from './bubble-soap.mjs'

const pi=Math.PI, half=pi/2
const cream=0xffefcf, white=0xfffcf5, gold=0xffbd0b, honey=0xff9909, lemon=0xffdc38
const navy=0x2f3452, dark=0x15162a, rim=0x494869, steel=0xa6bad8, silver=0xe6edf6
const ruby=0xf31b32, cherry=0xa41123, turquoise=0x1cdaf4, teal=0x0388b2
const sides=[-1,1], R=.461, axle=1.012
export const rescueSeat=[1.158,.063,1.888]
export const rescueRed=0xef2031
const name=(o,id)=>{o.name=id;return o}
const put=(o,x,y,z)=>{o.position.set(x,y,z);return o}

// Revolve a cross-section along the wheel axle. Adjacent profile rows share
// normals, so the tyres and the dished wheel hubs have continuous highlights.
function lathe(rows,n=24,start=0,end=2*pi){
  const points=[],normals=[],indices=[]
  for(let k=0;k<rows.length;k++){
    const [x,r]=rows[k],a=rows[Math.max(0,k-1)],b=rows[Math.min(k+1,rows.length-1)]
    const dx=a[1]-b[1],dr=b[0]-a[0],l=Math.hypot(dx,dr)||1
    for(let i=0;i<=n;i++){
      const angle=start+i*(end-start)/n,c=Math.cos(angle),s=Math.sin(angle)
      points.push(x,r*c,r*s)
      normals.push(dx/l,dr*c/l,dr*s/l)
      const p=k*(n+1)+i
      if(k&&i)indices.push(p-n-2,p-n-1,p,p-n-2,p,p-1)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  g.setIndex(indices)
  return g
}

// True constant-radius corner fillets on the longer panels. Bake a soft
// underside tint, keeping the paint independent of the equipment colours.
function panel(m,c,x,y,z,w,h,d,r,rx=0,ry=0,rz=0,steps=1){
  const g=new T.RoundedBoxGeometry(w,h,d,steps,r)
  const pos=g.attributes.position,f=m.points.length
  m.part(g,c,x,y,z,1,1,1,rx,ry,rz)
  for(let i=0;i<pos.count;i++){
    const k=.91+.19*pos.getY(i)/h
    for(let b=0;b<3;b++)m.colors[f+i*3+b]*=k
  }
  g.dispose()
}

function wheel(){
  const m=new Clay()
  const tire=lathe([[-.196,.26],[-.222,.295],[-.219,.36],[-.19,.421],[-.134,.454],
    [-.083,.46],[.083,.46],[.134,.454],[.19,.421],[.219,.36],[.222,.295],[.196,.26]],28)
  m.part(tire,0x222037,0,0,0,1,1,1)
  // Shallow tread blocks with alternating cuts make movement readable at speed.
  for(let i=0;i<22;i++){
    const a=i*pi/11
    const b=a+.057
    m.box(0x1b1727,.176,.425*Math.cos(b),.425*Math.sin(b),.045,.011,.015,b,0,-.67,0)
    m.box(0x302e42,0,.451*Math.cos(a),.451*Math.sin(a),.31,.021,.088,a,i%2?.14:-.14,0,0)
  }
  m.cylinder(0x302737,0,0,0,.285,.285,.421,24,0,0,half)
    .ring(0x141522,.214,0,0,.294,.008,0,half,0,24)
    .ring(honey,.218,0,0,.25,.032,0,half,0,24)
    .ring(lemon,.239,0,0,.242,.02,0,half,0,24)
    .cylinder(gold,.224,0,0,.221,.216,.025,24,0,0,half)
    .ring(0xeb8708,.241,0,0,.135,.012,0,half,0,20)
    .egg(lemon,.239,0,0,.061,.121,.121,0,0,0,14)
  for(let i=0;i<5;i++){
    const a=2*pi*i/5
    m.cylinder(0xffe472,.24,.173*Math.sin(a),.173*Math.cos(a),.017,.018,.014,6,0,0,half)
  }
  return m.geometry()
}

function cab(paint,m){
  panel(m,navy,0,.392,0,1.887,.265,3.17,.099)
  panel(paint,white,0,.74,0,1.944,.795,3.23,.151,0,0,0,2)
  panel(paint,white,0,1.094,1.113,1.946,.575,1.025,.145,0,0,0,2)
  panel(paint,white,0,1.092,-1.075,1.951,.61,1.078,.135,0,0,0,2)
  for(const s of sides){
    panel(paint,white,s*.822,1.084,.015,.323,.559,2.48,.086)
    panel(m,cream,s*.685,1.344,.071,.055,.037,1.259,.017)
    panel(m,gold,s*.958,.673,0,.07,.148,2.901,.028)
    panel(m,gold,0,.671,s*1.59,1.819,.147,.069,.033)
    panel(m,navy,0,.456,s*1.612,2.14,.368,.248,.096)
    panel(m,cream,0,.486,s*1.672,1.925,.276,.201,.074)
    for(const side of sides)
      panel(m,gold,side*.574,.484,s*1.71,.233,.369,.204,.058)
  }
  // Cockpit bucket with padded seat and a two-pane wind deflector.
  panel(m,dark,0,1.071,.033,1.321,.166,1.448,.075)
  panel(m,gold,0,1.322,-.287,1.052,.678,.234,.111,-.13)
  panel(m,0x382631,0,1.334,-.22,.945,.59,.209,.098,-.13)
  panel(m,gold,0,1.346,1.213,1.248,.104,.784,.051)
  for(const s of sides){
    m.round(cream,s*.286,1.467,1.163,.581,.242,.107,.203,-.406,s*.064)
      .round(teal,s*.285,1.484,1.211,.495,.171,.037,.261,-.406,s*.064)
      .round(0x50dbef,s*.284,1.484,1.226,.475,.156,.033,.238,-.406,s*.064)
      .round(0xaffafa,s*.286,1.541,1.21,.385,.02,.023,.215,-.406,s*.064)
  }

  // Recessed grille and round headlamps.
  m.round(cherry,0,1.002,1.619,.897,.577,.06,.174)
    .round(steel,0,1.006,1.653,.844,.529,.1,.196)
    .round(0x4a263b,0,1.002,1.691,.704,.392,.048,.159)
  for(const y of [.928,1.087])panel(m,silver,0,y,1.717,.763,.065,.072,.029)
  for(const s of sides){
    const x=.674*s
    m.cylinder(steel,x,.998,1.638,.201,.205,.089,22,half)
      .ring(white,x,.998,1.681,.176,.02)
      .ring(honey,x,.998,1.694,.148,.016)
    const lit=m.colors.length
    m.egg(0xffef9f,x,.998,1.701,.142,.142,.047,0,0,0,16)
      .egg(white,x,.998,1.724,.12,.12,.029,0,0,0,14)
    for(let i=lit;i<m.colors.length;i++)m.colors[i]*=2.08
    m.round(honey,x,1.28,1.61,.269,.15,.091,.246)
      .round(lemon,x,1.283,1.648,.222,.104,.051,.291)
      .round(0xfff7ae,x,1.29,1.674,.129,.056,.025,.356)
  }
}

function details(m,paint){
  const liner=lathe([[.073,.56],[.073,.392]],18,-1.665,1.665)
  const arch=lathe([[-.132,.494],[-.135,.544],[-.091,.592],[.061,.597],[.127,.561],[.138,.52],[.115,.497]],18,-1.722,1.722)
  const stripe=lathe([[.127,.562],[.135,.541]],18,-1.669,1.669)
  for(const s of sides){
    for(const z of [-axle,axle]){
      m.part(arch,navy,s*.989,R,z,1,1,1,0,s<0?pi:0)
        .part(stripe,rim,s*.989,R,z,1,1,1,0,s<0?pi:0)
        .cylinder(dark,s*.728,R,z,.441,.441,.383,20,0,0,half)
        .part(liner,0x121329,s*.989,R,z,1,1,1,0,s<0?pi:0)
    }
    // The ladder sits outside the door and clears the tops of the wheel arches.
    const x=s*1.018
    for(const y of [1.05,1.342])
      panel(m,cream,x,y,-.051,.121,.108,1.757,.051)
    for(const z of [-.33,-.062,.206])
      panel(m,white,x,1.19,z,.089,.287,.086,.032)
    for(const z of [-.671,.556]){
      panel(m,gold,x,1.193,z,.189,.463,.153,.074)
      m.cylinder(lemon,x+s*.088,1.211,z,.046,.046,.03,10,0,0,half)
    }
    // Red and blue dome beacons have a bright inner lens, no screen flashes.
    const bx=s*.819,z=.262
    m.cylinder(cherry,bx,1.366,z,.199,.203,.052,16)
      .cylinder(cream,bx,1.427,z,.151,.19,.113,16)
      .cylinder(white,bx,1.478,z,.154,.158,.056,16)
      .cylinder(s<0?ruby:0x204fff,bx,1.534,z,.132,.135,.101,16)
      .egg(s<0?0xff203d:0x196aff,bx,1.593,z,.132,.123,.132,0,0,0,14)
      .egg(white,bx-.059,1.654,z+.084,.024,.038,.024)
    // Marker lights and a chunky rescue bumper at the rear.
    const x2=s*.744
    m.cylinder(dark,x2,1.03,-1.61,.17,.17,.076,18,half)
      .ring(silver,x2,1.03,-1.651,.139,.017)
      .egg(0xff092c,x2,1.03,-1.669,.125,.125,.044,0,0,0,12)
      .egg(0xffab5e,x2,1.03,-1.696,.071,.071,.031)
      .egg(white,x2+.011,1.053,-1.728,.029,.027,.007)
    panel(paint,white,s*.836,1.378,-1.192,.226,.209,.489,.091)
    m.cylinder(cream,s*.857,1.497,-1.34,.105,.121,.075,14)
      .egg(s>0?ruby:0x264bfc,s*.857,1.562,-1.34,.093,.113,.093)
  }
  // Clip the reflective herringbone markings at the edges of the back panel.
  m.round(cherry,0,1.021,-1.618,1.143,.517,.099,.144)
    .round(ruby,0,1.021,-1.659,1.061,.435,.04,.084)
  for(const sign of sides)for(const start of [-.164,.151,.466]){
    let poly=[[start,0],[start+.152,0],[start+.418,.401],[start+.266,.401]]
    for(const x of [0,.505]){
      const chopped=[]
      for(let i=0;i<poly.length;i++){
        const a=poly[i],b=poly[(i+1)%poly.length],inside=p=>x?p[0]<=x:p[0]>=x
        if(inside(a))chopped.push(a)
        if(inside(a)!==inside(b))chopped.push([x,a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0])])
      }
      poly=chopped
    }
    const pts=poly.map(([x,y])=>[x*sign,1.223-y,-1.684])
    for(let i=2;i<pts.length;i++)m.tri(lemon,pts[0],pts[i-1],pts[i],sign<0)
  }
}
function tank(m){
  for(const s of sides){
    m.ring(teal,s*.611,1.453,-1.055,.445,.034,0,half,0,28)
      .ring(turquoise,s*.598,1.453,-1.055,.458,.022,0,half,0,28)
      .ring(0xe7ffff,s*.075,1.453,-1.055,.462,.02,0,half,0,28)
  }
  m.cylinder(cream,0,1.453,-1.055,.483,.483,.145,28,0,0,half)
    .cylinder(teal,0,1.935,-1.073,.145,.147,.094,18)
    .cylinder(gold,0,1.994,-1.073,.135,.155,.09,18)
    .beam(gold,[0,1.973,-1.064],[0,2.153,-1.189],.071,12)
    .ring(gold,0,2.315,-1.249,.215,.064,.306,0,0,28)
    .ring(lemon,0,2.335,-1.307,.215,.017,.306,0,0,28)
  return lathe([[-.795,0],[-.785,.133],[-.747,.331],[-.7,.406],[-.626,.44],[-.55,.457],
    [.55,.457],[.626,.44],[.7,.406],[.747,.331],[.785,.133],[.795,0]],32)
}

export function buildRescue(){
  const root=name(new T.Group(),'BubbleRescue')
  const paint=new Clay(),m=new Clay()
  cab(paint,m)
  details(m,paint)
  const glass=tank(m)
  const trim=new T.MeshStandardMaterial({vertexColors:true,roughness:.32,metalness:.083})
  const lacquer=new T.MeshStandardMaterial({vertexColors:true,color:rescueRed,roughness:.247,metalness:.1})
  root.add(name(paint.mesh(lacquer),'RescuePaint'),name(m.mesh(trim),'Equipment'))
  const holder=put(name(new T.Group(),'DriverMount'),0,rescueSeat[0],rescueSeat[1])
  holder.scale.setScalar(rescueSeat[2])
  const wheelM=new Clay()
  wheelM.ring(dark,0,0,0,.271,.061,0,0,0,24)
    .cylinder(navy,0,0,0,.104,.099,.109,14,half)
    .cylinder(gold,0,0,-.056,.071,.072,.021,14,half)
  for(const s of sides)wheelM.beam(navy,[0,0,0],[.244*s,.067,0],.044,6)
  wheelM.beam(navy,[0,0,0],[0,-.26,0],.044)
  const handle=put(name(wheelM.mesh(trim),'SteeringRing'),0,1.466,.73)
  handle.rotation.x=.604
  handle.scale.setScalar(1.136)
  root.add(handle,holder)
  const geo=wheel()
  const rubber=new T.MeshStandardMaterial({vertexColors:true,roughness:.54,metalness:.072})
  for(const front of [true,false])for(const s of sides){
    const code=(front?'F':'R')+(s>0?'L':'R')
    const axleNode=put(name(new T.Group(),(front?'Steer_':'Axle_')+code),s*.936,R,front?axle:-axle)
    const spin=name(new T.Mesh(geo,rubber),'Wheel_'+code)
    if(s<0)spin.scale.x=-1
    spin.userData.radius=R
    axleNode.add(spin);root.add(axleNode)
  }
  // The glass and bubbles are installed per instance, after measuring the
  // chassis. Their placement never changes the garage framing or car shadow.
  const mount=put(name(new T.Group(),'TankMount'),0,1.453,-1.055)
  root.add(mount)
  return {root,attach:instance=>bubbleKit(instance,glass)}
}
