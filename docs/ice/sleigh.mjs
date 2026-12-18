import * as T from './three.mjs'
import { Clay, starGeometry, transform, tint } from './modeling.mjs'
import { smooth, randomSource } from './course.mjs'
import { team } from './crossing.mjs'

const cream=0xfff7e3,ice=0xf7fbff,gold=0xffbe29,lemon=0xffea82
const cherry=0xed1638,cranberry=0x991333,navy=0x172140,rose=0xff6458
const brass=0xc26613,strap=0x512033,pine=0x00b684,pi=Math.PI
// All local dimensions are metres. +X is travel along the sleigh's runners,
// +Z points to approaching drivers. Mirror the *whole* rig on the return lap.
function cord(g,color,coords,radius){
  for(let i=1;i<coords.length;i++)g.beam(color,coords[i-1],coords[i],radius,7)
}

function wayStation(scene,track,material,star){
  // A pair of peppermint poles behind the crossing leaves the entire road
  // open. The sleigh floats in over the bridge rails, above the valley.
  const g=new Clay(),d=track.crossing+5.1
  for(let sign of [-1,1]){
    const pole=new Clay()
    for(let j=0;j<14;j++){
      pole.cylinder(j%2?cream:cherry,0,.52*j+.26,0,.203,.203,.526,8)
    }
    pole.cylinder(pine,0,.514,0,.38,.57,1.12,9)
    for(const y of [.21,.96,5.03,7.24])pole.cylinder(gold,0,y,0,.362,.362,.131,10)
    pole.egg(lemon,0,7.623,0,.465,.5,.464)
    pole.ring(pine,0,5.92,.133,1.21,.34,0,0,0,18)
    for(let j=0;j<14;j++){
      const a=j/7*pi
      pole.egg(j%2?gold:cherry,1.19*Math.cos(a),5.92+1.19*Math.sin(a),.432,.139,.138,.139,0,0,0,6)
    }
    pole.add(star,transform(0,5.94,.358,0,.778))
    for(const x of [-1,1])pole.egg(cherry,.384*x,4.734,.53,.566,.361,.175,0,0,.211*x,8)
    pole.egg(gold,0,4.734,.692,.197,.18,.156)
    const p=track.pose(d,sign*(track.width[track.index(d)]+.44))
    g.add(pole.geometry(),transform(p.pos.x,p.pos.y,p.pos.z,p.yaw+pi))
    // Painted snowflakes on the shoulders indicate a crossing without
    // suggesting another turbo pad or a second timing stripe.
    for(let j=0;j<3;j++){
      const mark=d-j*4.8
      const x=sign*(track.width[track.index(mark)]-1.8)
      const pt=(a,b)=>track.position(mark+a,x+b,.118).toArray()
      g.quad(j%2?0xef3f43:gold,pt(1.18,0),pt(0,-.83),pt(-1.18,0),pt(0,.83))
    }
  }
  const poles=g.mesh(material)
  scene.add(poles)
}

function sparkles(root,star){
  const g=new T.IcosahedronGeometry(1,0)
  const count=90
  const flakes=new T.InstancedMesh(g,new T.MeshBasicMaterial({transparent:true,opacity:.81,depthWrite:false}),count)
  const motes=new T.InstancedMesh(star,new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true}),24)
  const m=new T.Matrix4(),v=new T.Vector3(),rot=new T.Quaternion(),s=new T.Vector3(),e=new T.Euler()
  const rng=randomSource(2437)
  const seeds=Array.from({length:count+24},(_,j)=>{
    if(j<count)flakes.setColorAt(j,new T.Color(j%7===2?0xffd660:j%3?0xffffff:0xace7ff))
    return [rng(),rng(),rng(),rng()]
  })
  for(const batch of [flakes,motes]){
    batch.frustumCulled=false
    batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
    root.add(batch)
  }
  return pass=>{
    const age=pass.elapsed,alt=pass.height
    const center=pass.x*pass.sign
    for(let i=0;i<count+24;i++){
      const [a,b,c,f]=seeds[i],flurry=i<count
      const p=(a+age*(flurry?1.46:.81))%1
      const size=Math.sin(p*pi)*(flurry?.135+.333*c:.072+.131*c)
      if(flurry){
        // Powder, unlike the airborne train, runs along the snow surface.
        const x=center+team.back+(team.front-team.back)*b-1.18*p
        const onSnow=1-smooth(12.1,14,Math.abs(x))
        v.set(x,.22+Math.sin(p*2.16)*(.32+1.05*f),2.94*(c-.42)*p)
        s.setScalar(size*onSnow)
      }else{
        v.set(center-2.41-p*14,alt+.63+3.48*b+.67*Math.cos(6*p+c*2),(f-.5)*2.26)
        s.setScalar(size)
      }
      rot.setFromEuler(e.set(f*4,p*5,b*4+age))
      ;(flurry?flakes:motes).setMatrixAt(flurry?i:i-count,m.compose(v,rot,s))
    }
    flakes.instanceMatrix.needsUpdate=motes.instanceMatrix.needsUpdate=true
  }
}

export class SleighShow {
  constructor(scene,track){
    const star=starGeometry()
    const mat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
    const light=this.light={value:0}
    mat.onBeforeCompile=shader=>{
      shader.uniforms.holidayDusk=light
      shader.vertexShader='uniform float holidayDusk;\n'+shader.vertexShader.replace('#include <color_vertex>',`
        #include <color_vertex>
        vec3 n=normalize(mat3(modelMatrix)*normal);
        float sheen=.65+.23*n.y+.31*max(0.,dot(n,normalize(vec3(-.62,.65,.43))));
        vec3 lit=mix(vec3(.99,1.,1.07),vec3(.87,.82,1.15),holidayDusk);
        vec3 warm=step(.72,color.r)*step(.34,color.g)*(1.-step(.25,color.b))*vec3(.52,.28,.045);
        vColor.rgb=vColor.rgb*lit*sheen+warm;
      `)
    }
    wayStation(scene,track,mat,star)
    const root=this.root=new T.Group()
    const point=track.pose(track.crossing)
    root.position.copy(point.pos).y+=.157
    root.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(point.side,point.up,point.dir.clone().negate()))
    const train=this.train=new T.Group()
    const coach=this.coach=new T.Mesh(buildCoach(star),mat)
    const rider=this.rider=new T.Mesh(fatherChristmas(),mat)
    const hand=this.hand=new T.Mesh(mitten(),mat)
    hand.position.set(-.484,2.561,.502)
    rider.add(hand);coach.add(rider);train.add(coach)
    this.trot=teamRig(train,mat)
    root.add(train)
    this.shadow=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({
      map:T.shadowTexture(),color:0x164177,transparent:true,opacity:.55,depthWrite:false
    }))
    this.shadow.rotation.x=-pi/2
    root.add(this.shadow)
    this.sparkles=sparkles(root,star)
    scene.add(root)
    root.visible=false
  }
  update(pass,night){
    const on=this.root.visible=pass.active
    if(!on)return
    const a=pass.elapsed,beat=a*9.8
    this.light.value=night
    this.root.scale.x=pass.sign
    const x=pass.x*pass.sign
    this.train.position.set(x,pass.height,0)
    this.coach.position.y=.101*Math.sin(beat-.8)
    this.coach.rotation.z=.036*Math.sin(beat*.5)+.014*pass.lift
    this.rider.rotation.z=.038*Math.sin(beat+.17)
    this.hand.rotation.z=.146+.442*Math.sin(a*8.66)
    this.trot(beat)
    this.sparkles(pass)
    this.shadow.position.set(x+2.12,.041,0)
    this.shadow.scale.set(17,4.83,1)
    this.shadow.material.opacity=(1-smooth(9.7,17.6,Math.abs(x+2.12)))*(.67-pass.height*.069)
  }
}
function parcel(g,x,y,z,w,h,d,color,band){
  g.box(color,x,y,z,w,h,d)
  g.box(tint(color,1.31),x,y+h*.38,z,w+.057,h*.27,d+.054)
  g.box(band,x,y,z,w+.07,h+.05,d*.19)
  g.box(band,x,y,z,w*.18,h+.06,d+.08)
  for(const s of [-1,1])g.egg(band,x+s*.17,y+h*.5+.11,z,.218,.089,.11,0,0,s*.42,7)
}
function buildCoach(star){
  const m=new Clay()
  m.round(0x762037,-.21,.68,0,4.54,.29,1.91,.1)
  m.box(0x701631,-.24,1.19,-.12,4.12,.81,1.34)
  m.round(cherry,-2.26,1.4,0,.33,1.85,2,.16,0,0,.19)
  m.round(cherry,1.9,1.35,0,.33,1.3,2,.22,0,0,-.25)
  for(const s of [-1,1]){
    const z=s*.83
    const runner=[[-2.8,.38,z],[-2.46,.13,z],[-2.13,.1,z],[1.86,.1,z],[2.35,.19,z],[2.71,.46,z],[2.86,.81,z],[2.81,1.09,z],[2.64,1.23,z],[2.49,1.1,z]]
    cord(m,brass,runner,.113)
    cord(m,gold,runner.map(([x,y,z])=>[x,y+.048,z+s*.055]),.086)
    m.egg(lemon,2.49,1.13,z,.144,.144,.144)
    for(const x of [-1.5,1.26]){
      m.beam(brass,[x,.07,z],[x+.24,.73,z],.108)
      m.beam(gold,[x-.42,.65,z],[x,.1,z],.082)
    }
    const side=[[-2.49,2.21],[-2.28,2.22],[-1.81,1.83],[-1.38,1.54],[-.82,1.44],[.6,1.44],[1.36,1.57],[1.81,1.84],[2.18,2.08]]
    const lip=side.map(([x,y])=>[x,y,s*.98])
    for(let j=0;j<lip.length-1;j++){
      const base=i=>[lip[i][0]*.86,.68,z*1.115]
      m.quad(cherry,base(j),base(j+1),lip[j+1],lip[j],s<0)
    }
    cord(m,gold,lip,.092)
    cord(m,cream,lip.map(([x,y,z])=>[x,y+.075,z]),.046)
    m.beam(gold,[-2.17,.68,z*1.16],[1.9,.68,z*1.16],.071)
    for(const x of [-1.44,-.76,.74,1.38]){
      m.add(star,transform(x,1.09,s*1.007,0,.182))
    }
    m.egg(cranberry,-.02,1.12,s*1.012,.49,.5,.09)
    m.ring(gold,-.02,1.12,s*1.074,.432,.057)
    m.add(star,transform(-.02,1.12,s*1.156,0,.354))
    m.egg(lemon,2.19,2.08,s*.98,.176,.183,.176)
  }
  m.egg(cranberry,-1.43,2.14,-.28,.96,.89,.71,0,0,.22)
  m.egg(0xff4137,-1.91,2.98,-.24,.44,.32,.39,0,0,.48)
  m.egg(gold,-1.81,2.77,-.21,.425,.096,.37,0,0,.42)
  parcel(m,-1.75,2.01,.41,.84,.71,.78,0x08b3a9,lemon)
  parcel(m,-1.28,2.71,.17,.84,.63,.83,0x5752d3,gold)
  parcel(m,-2,3.06,-.21,.66,.62,.76,gold,cherry)
  return m.geometry()
}
function fatherChristmas(){
  const m=new Clay(),skin=0xffbb86
  m.egg(0xea1028,.19,2.22,0,1.032,1.034,.854,0,0,.07,14)
  m.cylinder(navy,.19,1.823,0,.974,.878,.23,16)
  m.box(gold,.38,1.848,.922,.47,.339,.085)
  m.box(strap,.38,1.848,.976,.27,.154,.041)
  m.beam(cherry,[.74,2.59,.08],[1.32,2.11,.28],.31,10)
  m.beam(cherry,[1.28,2.13,.27],[1.61,2.3,.22],.269,10)
  m.egg(ice,1.46,2.23,.27,.225,.317,.315,0,0,.46)
  m.egg(pine,1.72,2.32,.27,.269,.24,.202)
  m.egg(pine,1.64,2.51,.31,.127,.145,.106)
  m.egg(cream,.176,3.32,-.128,1.018,1.014,.84,0,0,0,16)
  m.egg(skin,.23,3.355,.16,.89,.897,.796,0,0,0,16)
  for(const s of [-1,1]){
    m.egg(skin,.22+s*.905,3.31,.07,.199,.247,.196)
    m.egg(cream,.22+s*.895,3.33,.31,.174,.44,.253,0,0,-s*.105)
    m.egg(rose,.275+s*.52,3.218,.812,.179,.117,.04,0,s*.5,0,8)
    m.egg(navy,.302+s*.328,3.46,.904,.093,.14,.056,0,0,0,10)
    m.egg(ice,.324+s*.33,3.501,.957,.028,.04,.024,0,0,0,6)
    m.egg(cream,.29+s*.356,3.702,.844,.19,.072,.073,0,s*.14,-s*.18)
  }
  // Layered beard, rosy nose and handlebar moustache keep the smile legible at speed.
  m.egg(ice,.24,2.854,.602,.857,.635,.417,0,0,0,14)
  for(let i=-3;i<=3;i++){
    m.egg(i%2?cream:ice,.212+i*.226,2.46+i*i*.058,.76-Math.abs(i)*.032,.292,.349,.285,0,0,-i*.128)
  }
  m.egg(0x58203c,.344,2.851,1.026,.253,.192,.076)
  m.egg(0xff626b,.37,2.77,1.076,.137,.066,.035)
  for(const s of [-1,1]){
    m.egg(cream,.344+s*.296,3.039,1.014,.393,.157,.178,.05,0,s*.228)
  }
  m.egg(0xff8161,.332,3.227,1.053,.195,.146,.154)
  m.egg(0xffb792,.359,3.285,1.178,.071,.026,.024)
  m.cylinder(cherry,.065,4.319,-.062,.55,1.04,.865,16,0,0,.31)
  m.egg(cherry,-.336,4.62,-.076,.642,.445,.557,0,0,-.18,14)
  m.egg(cherry,-.815,4.483,-.088,.412,.264,.378,0,0,.64)
  m.egg(ice,-1.112,4.195,.013,.336,.335,.331,0,0,0,12)
  m.cylinder(cream,.158,3.948,.009,1.01,1.054,.325,18,0,0,.071)
  m.ring(ice,.164,3.944,.028,.883,.208,pi*.5,0,0,24)
  return m.geometry()
}
function mitten(){
  const a=new Clay()
  a.beam(cherry,[0,0,0],[-.44,-.108,.042],.237,9)
  a.egg(cherry,-.386,.005,.061,.261,.237,.228)
  a.beam(cherry,[-.421,-.045,.051],[-.67,.421,.118],.228,10)
  a.egg(cream,-.643,.433,.13,.291,.142,.282,0,0,.51)
  a.egg(pine,-.785,.694,.132,.239,.332,.19,0,0,.49)
  a.egg(0x009272,-.537,.631,.164,.133,.17,.132,0,0,-.36)
  a.egg(gold,-.771,.696,.308,.066,.078,.026)
  return a.geometry()
}

function antlers(g){
  for(const side of [-1,1]){
    const arm=(x,y,z)=>[x,y,z*side],dark=0x652838
    const stem=[arm(-.16,.39,.19),arm(-.356,.772,.35),arm(-.676,1.02,.49),arm(-.91,1.42,.54)]
    cord(g,dark,stem,.09)
    for(const [a,b] of [[stem[1],arm(-.172,1.236,.473)],[stem[2],arm(-1.168,1.098,.55)],[stem[3],arm(-.836,1.619,.525)]]){
      g.beam(dark,a,b,.073)
      g.egg(dark,...b,.077,.088,.073,0,0,0,6)
    }
  }
}
function deerHead(){
  const m=new Clay(),fur=0xc86c2a
  m.egg(fur,0,0,0,.686,.612,.56,0,0,-.14,13)
  for(const s of [-1,1]){
    m.egg(fur,-.5,.287,s*.417,.39,.163,.24,0,.17*s,-.41)
    m.egg(0xffaf88,-.542,.315,s*.575,.247,.076,.121,0,.11*s,-.37)
    m.egg(cream,.21,.061,s*.469,.183,.217,.098,0,.22*s,-.18,10)
    m.egg(0x26172d,.255,.076,s*.549,.111,.162,.068)
    m.egg(ice,.291,.136,s*.608,.043,.056,.036,0,0,0,7)
    m.egg(0x693535,.128,.338,s*.426,.137,.041,.06,0,.18*s,-.082)
    m.egg(rose,.027,-.173,s*.493,.13,.061,.039)
  }
  m.egg(0xffefca,.508,-.226,0,.489,.306,.442,0,0,-.109,12)
  m.egg(navy,.926,-.133,0,.21,.16,.259,0,0,0,12)
  m.egg(ice,1.034,-.061,.129,.035,.025,.048)
  m.egg(fur,-.026,.525,.007,.208,.216,.246,0,0,-.41)
  antlers(m)
  return m.geometry()
}
function deerBody(c){
  const m=new Clay(),brown=0xb85a22
  m.egg(brown,0,0,0,1.051,.607,.483,0,0,0,13)
  m.egg(0xffda97,.174,-.195,0,.783,.434,.443)
  m.egg(cream,-1.023,.277,-.019,.349,.195,.157,0,0,-.34)
  m.egg(0xc97730,.653,.522,0,.468,.884,.41,0,0,-.415,12)
  m.egg(0xffebbc,.906,.447,0,.235,.793,.319,0,0,-.282)
  m.egg(c,.746,.685,0,.579,.212,.546,0,0,-.43,13)
  m.beam(c,[.43,.86,.23],[-.54,.736,.218],.174,5,true)
  m.beam(c,[-.54,.736,.218],[-1.026,.89,.226],.173,5,true)
  m.ring(gold,1.204,.423,.085,.137,.036)
  m.cylinder(gold,1.211,.334,.121,.109,.18,.209,8)
  m.egg(lemon,1.216,.215,.111,.101,.081,.106)
  m.ring(strap,-.19,0,0,.579,.07,0,pi*.5,0,15)
  for(const s of [-1,1]){
    for(const [x,y]of [[-.68,.189],[-.57,.335],[-.46,.19]])m.egg(cream,x,y,s*.381,.069,.067,.066,0,0,0,6)
    m.egg(gold,-.187,0,s*.582,.12,.119,.041)
  }
  return m.geometry()
}
// Two articulated joints per hoof. Opposite phases and a shorter return
// stroke let the legs tuck while the reins and the body rise on each bound.
function legs(){
  const thigh=new Clay(),calf=new Clay()
  thigh.egg(0xb95d25,.014,-.207,0,.193,.392,.169,0,0,.039,8)
  thigh.egg(0x9b471c,0,-.535,0,.128,.144,.122,0,0,0,7)
  calf.beam(0xbb6025,[0,0,0],[.08,-.524,0],.099)
  calf.egg(cream,.064,-.428,0,.12,.12,.122,0,0,0,7)
  calf.egg(0x392132,.13,-.589,0,.18,.147,.124,0,0,.12,8)
  return [thigh.geometry(),calf.geometry()]
}
function teamRig(train,material){
  const head=deerHead(),[top,lower]=legs()
  const pair=team.deer.map((x,i)=>{
    const root=new T.Group(),face=new T.Mesh(head,material)
    const body=new T.Mesh(deerBody(i?cherry:pine),material)
    face.position.set(.99,1.235,.066)
    root.add(body,face)
    const joints=[]
    for(const side of [-1,1])for(const end of [-1,1]){
      const knee=new T.Mesh(top,material),hoof=new T.Mesh(lower,material)
      knee.position.set(.605*end,-.277,side*.272)
      hoof.position.set(0,-.524,0)
      knee.add(hoof);root.add(knee)
      joints.push({side,end,knee,hoof})
    }
    root.position.set(x,1.55,i?-.24:.21)
    train.add(root)
    return {root,face,joints}
  })
  const lines=new Clay()
  for(const s of [-1,1]){
    const z=.6*s
    cord(lines,strap,[[1.64,2.34,.276],[2.84,1.66,z],[4.02,1.52,z+.15],[4.72,1.64,z+.18],[6.37,1.41,z],[7.89,1.63,z-.25]],.041)
    for(const x of [2.49,2.94,3.41,6.11,6.57])lines.egg(gold,x,x<3?1.756:1.51,z,.082,.099,.099,0,0,0,6)
  }
  train.add(lines.mesh(material))
  return a=>{
    for(let i=0;i<2;i++){
      const {root,face,joints}=pair[i]
      const b=a+i*2.146
      root.position.y=1.65+.144*Math.sin(b)
      root.rotation.z=.076*Math.cos(b)
      face.rotation.set(.02, -.39-.119*Math.sin(b*.4), .024+.095*Math.cos(b),'YXZ')
      for(const {end,side,knee,hoof} of joints){
        const beat=b+(side>0?.784:0)+(end>0?0:pi*.83)
        knee.rotation.z=.589*Math.sin(beat)+end*.184
        hoof.rotation.z=-end*(.248+.854*Math.max(0,Math.cos(beat)))
      }
    }
  }
}
