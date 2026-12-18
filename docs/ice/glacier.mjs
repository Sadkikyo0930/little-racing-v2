import * as T from './three.mjs'
import { Clay, stripGeometry, transform, tint } from './modeling.mjs'
import { randomSource, lerp, smooth, wrap } from './course.mjs'
import { placeAt } from './village.mjs'

const PI=Math.PI,white=0xfcfeff
const iceTones=[0x42c7df,0x297ec6,0x569edf,0xcefcff,0x7ccfff,0x16c4ef]

function crystal(size=1,col=0){
  const g=new Clay(),base=iceTones[col]
  const points=(i,h,r)=>[Math.cos(i*PI/3)*r,h,Math.sin(i*PI/3)*r]
  for(let j=0;j<6;j++){
    const a=points(j,-.24,.94),b=points(j+1,-.24,.94)
    const u=points(j,2.87,.74),v=points(j+1,2.87,.74)
    g.tri(tint(base,.7),a,u,b)
    g.tri(base,u,v,b)
    g.tri(tint(base,1.49),u,[.21,4.33,.18],v)
  }
  return g.geometry()
}
function berg(){
  const m=new Clay()
  m.rock(0x399dcd,0,.13,0,3.14,1.72,2.61,0,.24,-.14)
  m.rock(0xbcefff,0,.64,0,3.07,1.51,2.41,.15,.11,.14)
  m.rock(white,0,1.18,.11,2.76,1.01,2.29,0,.15,0)
  return m.geometry()
}
function canyon(scene,t,scenery,tex,mat,kit,actors){
  const rand=randomSource(328)
  const crystals=iceTones.map((_,j)=>crystal(1,j)),iceberg=berg()
  const perch=new Clay()
  perch.cylinder(0x7acfea,0,-.32,0,3.7,4.01,.97,9)
  perch.cylinder(white,0,.18,0,3.89,3.88,.26,9)
  const island=perch.geometry()
  const skaters=[]
  for(const s of [-1,1]){
    for(let j=0;j<13;j++){
      const d=t.m(4.86)+j*17
      const x=s*(23+rand()*9)
      if(j%3===0){
        const a=t.position(d,x)
        scenery.repeat(island,transform(a.x,3.48,a.z,rand()*3,1.1))
        for(let k=0;k<3;k++)skaters.push({x:a.x+1.72*(k-1),z:a.z-.64*(k-1),phase:rand()*PI*2,yaw:t.pose(d).yaw+s*1.74})
      }else{
        const p=t.position(d,x+s*rand()*26)
        scenery.repeat(iceberg,transform(p.x,3.07,p.z,rand()*6,.86+rand()*1.71))
      }
    }
    for(let j=0;j<26;j++){
      const d=t.m(8.42)+j*6.87
      const p=t.pose(d,s*(t.width[t.index(d)]+9+rand()*6),-1.6)
      const size=(1+smooth(t.m(8.72),t.m(10.33),d))*(1.36+rand()*1.76)
      const m=transform(p.pos.x,p.pos.y,p.pos.z,p.yaw,size)
      m.multiply(new T.Matrix4().makeRotationX((rand()-.38)*.4))
      m.multiply(new T.Matrix4().makeRotationZ((rand()-.48)*.43))
      scenery.repeat(crystals[j%6],m)
      placeAt(t,scenery,iceberg,d,s*(p.width+7),-1,rand()*5,1+rand()*1.43)
    }
  }
  const animated=new T.InstancedMesh(kit.birds[0],mat,skaters.length)
  animated.frustumCulled=false;scene.add(animated)
  actors.push((time,d,eye)=>{
    animated.visible=d>t.m(2.6)&&d<t.m(10.3)
    if(!animated.visible)return
    let drawn=0
    for(let i=0;i<skaters.length;i++){
      const p=skaters[i],a=time*3.1+p.phase
      if((p.x-eye.x)**2+(p.z-eye.z)**2>81**2)continue
      const m=transform(p.x,3.808+Math.max(0,Math.sin(a))*.53,p.z,p.yaw+.33*Math.sin(a*.61),1.16)
      m.multiply(new T.Matrix4().makeRotationZ(.19*Math.sin(a)))
      animated.setMatrixAt(drawn++,m)
    }
    animated.count=drawn;animated.instanceMatrix.needsUpdate=true
  })
  // A frozen cascade breaks the skyline at the exit from the lake.
  const f=t.pose(t.m(9.68),t.width[t.at(9.68)]+30,-2)
  const body=new Clay()
  for(let j=-14;j<=14;j++){
    const h=23+rand()*16+Math.cos(j*.24)*8
    const x=j*2.69
    body.cylinder(iceTones[(j+15)%6],x,h*.48,rand()*3,2.45,2.77,h,6,0,0,0,.27,true)
    body.rock(white,x,h-.91,1.14,3.75,3.12,3.15)
    body.cylinder(0xb3ffff,x,h*.73,4.33,1.08,.07,h*.48,6)
  }
  const fall=body.mesh(mat)
  fall.position.copy(f.pos);fall.rotation.y=f.yaw+PI/2;scene.add(fall)
  // Faceted, high-clearance glacial arch, with a bank on either side.
  for(const gate of [9.62,10.23,10.83,15.01]){
    const p=t.pose(t.m(gate))
    const arc=new Clay()
    for(let j=0;j<=18;j++){
      const a=j/18*PI,x=19.6*Math.cos(a),y=17.82*Math.sin(a)
      arc.rock(iceTones[(j+1)%5],x,y,0,4.62,4.1,4.48,.04,j*.3,-.26)
      if(j>1&&j<17)arc.rock(white,x,y+2.24,0,4.36,2.41,4.1,0,0,-.1)
      if(j>4&&j<14&&j%2===0)arc.cylinder(0xc2f8ff,x,y-3.78,-2.21,1.12,.05,3.8+rand()*2.37,6,.06,0,.04)
    }
    const g=arc.mesh(mat);g.castShadow=true;g.position.copy(p.pos);g.rotation.y=p.yaw;scene.add(g)
  }
  const top=trackCave(t,scene,tex,scenery,crystals,mat,rand)
  return top
}

function trackCave(t,scene,tex,scenery,crystals,mat,rng){
  const section=t.sectionById.get('cave')
  const walls=[],colors=[],uv=[],n=16
  for(let k=section.i0-8;k<=section.i1+6;k+=5){
    const d=k*t.step
    const phase=Math.sin(d*.057)
    for(let j=0;j<=n;j++){
      const a=(j/n*1.14-.07)*PI,r=Math.cos(a)
      const side=(17.4+phase*1.35+rng()*2.8)*r
      const height=Math.sin(a)*(17.69+2.3*Math.cos(d*.046)+rng()*3.32)
      const p=t.pointAt(k,side)
      walls.push(p.x,p.y+height,p.z)
      uv.push(j/7+.07*rng(),d/41+.045*rng())
      const hue=.27+.16*Math.sin(d*.121+a*4)
      colors.push(hue+.21,.57+.19*phase,.86+.14*rng())
    }
  }
  const g=stripGeometry(walls,uv,colors,n+1)
  const iceMat=new T.MeshBasicMaterial({map:tex.crystal,side:T.DoubleSide,vertexColors:true})
  const mesh=new T.Mesh(g,iceMat)
  scene.add(mesh)
  // Outer ice cap, closed shoulders prevent seeing daylight through the shell.
  const cover=new Clay()
  for(let k=section.i0+17;k<section.i1-9;k+=21){
    const p=t.pose(k*t.step)
    for(const s of [-1,1]){
      const x=t.pointAt(k,s*28.3)
      cover.rock(0x4a95d3,x.x,x.y+8,x.z,11.81,19,12,0,p.yaw)
      cover.rock(white,x.x,x.y+16.7,x.z,12,12.94,12.35,0,p.yaw)
    }
    cover.rock(0xbedffd,p.pos.x,p.pos.y+29.1,p.pos.z,25.62,8.4,13.32,0,p.yaw)
    cover.rock(white,p.pos.x,p.pos.y+33.2,p.pos.z,28.44,7.2,14.71,0,p.yaw)
  }
  scene.add(cover.mesh(mat))
  for(let k=section.i0;k<section.i1;k+=4){
    const p=t.pose(k*t.step)
    const x=(rng()-.5)*22,h=12.92+4.56*rng()
    const point=t.pointAt(k,x)
    const s=.41+rng()*1.02
    const ici=transform(point.x,point.y+h+2.9,point.z,p.yaw,s)
    ici.multiply(new T.Matrix4().makeRotationZ(PI+rng()*.18-.08))
    scenery.repeat(crystals[k%6],ici)
  }
  const prism=new T.MeshBasicMaterial({side:T.DoubleSide})
  prism.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>',`
      #include <color_vertex>
      float lit=.70+.36*dot(normalize(normal),normalize(vec3(.48,.5,.51)));
      vColor.rgb*=lit*(.53+.27*position.y);
      vColor.rgb+=vec3(.02,.09,.16)*max(0.,position.y-1.5);
      if(position.y>3.)vColor.rgb+=vec3(.51,.48,.6);
    `)
  }
  const count=16,columns=new T.InstancedMesh(crystals[0],prism,count*6)
  const baseColors=[0x56a9fb,0xb477ff,0x51dcc8,0x618aff,0xf19bff,0x66f5ff,0x6b80ef,0xa55fed]
  const resonators=[]
  columns.frustumCulled=false
  for(let j=0;j<count;j++){
    const d=lerp(section.d0+6,section.d1-5,j/(count-1))
    const p=t.pose(d)
    resonators.push({d,idx:j,fade:0,hue:new T.Color(baseColors[j%8])})
    for(let k=0;k<6;k++){
      const side=k<3?1:-1,offset=k%3-1
      const pt=t.position(d+offset*1.9,(p.width+2.48+Math.abs(offset)*1.24)*side,-.24)
      const m=transform(pt.x,pt.y,pt.z,p.yaw,offset===0?1.72:1.12)
      m.multiply(new T.Matrix4().makeRotationX(.19*offset))
      columns.setMatrixAt(j*6+k,m);columns.setColorAt(j*6+k,resonators[j].hue)
    }
  }
  scene.add(columns)
  const tint=new T.Color(),active=new T.Color(0xe6ffff)
  const glow=new T.InstancedMesh(new T.PlaneGeometry(15,12),new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,
    vertexShader:`
      varying vec3 hue;
      varying vec2 vUv;
      void main(){
        hue=instanceColor;
        vUv=uv;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 hue;
      varying vec2 vUv;
      void main(){
        vec2 p=2.*vUv-1.;
        float w=max(0.,1.-dot(p,p));
        gl_FragColor=vec4(hue,.54*w*w);
      }`,
  }),count*2)
  for(const {idx,d,hue} of resonators){
    const p=t.pose(d)
    for(let side of [-1,1]){
      const pos=t.position(d,side*(p.width-.7),.151)
      const m=transform(pos.x,pos.y,pos.z,p.yaw,1)
      m.multiply(new T.Matrix4().makeRotationX(-PI/2-p.slope))
      const i=idx*2+(side+1)/2
      glow.setMatrixAt(i,m);glow.setColorAt(i,hue)
    }
  }
  glow.renderOrder=2;scene.add(glow)
  return (d,time)=>{
    columns.visible=d>section.d0-95&&d<section.d1+52
    glow.visible=columns.visible
    if(!columns.visible)return
    for(const {d:x,idx,hue} of resonators){
      const diff=x-d,pulse=Math.exp(-diff*diff/59)
      tint.copy(hue).multiplyScalar(.66+.25*Math.sin(time*3+idx*.69)).lerp(active,pulse)
      for(let j=0;j<6;j++)columns.setColorAt(idx*6+j,tint)
      glow.setColorAt(idx*2,tint);glow.setColorAt(idx*2+1,tint)
    }
    glow.instanceColor.needsUpdate=true;columns.instanceColor.needsUpdate=true
  }
}

function snowFields(scene,t,scenery,kit,mat){
  const rand=randomSource(281)
  // A second forest line well outside the drivable strip. Avoid the lake and viaduct.
  for(let x=-315;x<=307;x+=10.1){
    for(let z=-285;z<282;z+=11){
      const p=new T.Vector3(x+rand()*9,0,z+rand()*8)
      const loc=t.locate(p)
      const k=loc.index,dist=p.distanceTo(t.getPos(k))
      const flat=Math.hypot(p.x-t.pos[k*3],p.z-t.pos[k*3+2])
      if(flat<loc.width+14||dist>170||t.kind[k]===2||t.kind[k]===3)continue
      if(Math.hypot((p.x-172)*.77,p.z-83)<139)continue
      const high=t.pos[k*3+1]
      const hd=Math.sin(.047*p.x)+Math.cos(.05*p.z)+Math.cos((p.x+p.z)*.094)
      const outer=smooth(235,395,Math.hypot(p.x,p.z))
      const y=lerp(high-3.4,4+hd*2.2+(34+hd*9)*outer,smooth(17,54,flat))
      if(Math.abs(p.x+25)<58&&p.z<-70)continue
      const s=.59+rand()*1.5
      scenery.repeat(kit.far,transform(p.x,y-3.9,p.z,rand()*PI,s),[0xd4e8ff,0xf4feff,0xcae1ef][Math.floor(rand()*3)])
    }
  }
  const m=new Clay()
  for(let i=0;i<62;i++){
    const a=i/62*PI*2,dist=352+rand()*72
    const x=Math.sin(a)*dist,z=Math.cos(a)*dist*.98,h=18+rand()*52
    if(Math.abs(x)<78&&z<0)continue
    const r=20+rand()*29
    m.cylinder(0x718dc1,x,9,z,2,r*1.43,h*1.67,7,.02,a,.09,.23,true)
    m.cylinder(white,x,9+h*.47,z,.06,r*.725,h*.93,7,.02,a,.09,.16,true)
  }
  scene.add(m.mesh(mat))
}
function summit(scene,t,scenery,kit,mat,actors){
  // The far end of the bridge now climbs above the valley. Carry the
  // snow shelf under every tree and chalet until it meets the high bank.
  const shelf=new Clay()
  for(const s of [-1,1]){
    for(let j=0;j<10;j++){
      const d=t.m(17.724+j*.126),w=t.width[t.index(d)]
      const p=t.position(d,s*(w+13.2),-.54)
      const h=p.y+4
      shelf.cylinder(j%2?0x6c98ca:0x92b8df,p.x,p.y-h/2-1,p.z,12.6,16.5,h,9,0,j*1.12,0,.54,true)
      shelf.cylinder(0xd3eaff,p.x,p.y-2,p.z,12.43,13,3.28,10,0,j*.38,0,.26,true)
      shelf.cylinder(white,p.x,p.y-.4,p.z,12.54,12.64,1.04,11,0,j*.4)
      const q=t.position(d,s*(w+3.4),-1.66)
      shelf.rock(0xd8eaff,q.x,q.y,q.z,3.2,2.08,5.52,.04,0,.13)
    }
  }
  scene.add(shelf.mesh(mat))
  // Brass observatory and turning telescope on the last ridge.
  const tower=new Clay(),r=7.2
  tower.cylinder(0x395784,0,4,0,r,r+2.6,16,14)
  tower.cylinder(0xfc9463,0,15,0,r,r,13.22,14)
  for(const y of [8.5,17.7,20.6,21.6]){
    tower.cylinder(y===20.6?0x2b4a73:white,0,y,0,r+.96,r+.93,.66,16)
  }
  for(let k=0;k<14;k++){
    const a=k*PI/7
    tower.box(0x262e53,r*Math.sin(a),13.2,r*Math.cos(a),2.45,4.69,.35,0,a)
    tower.box(0xffbc57,(r+.1)*Math.sin(a),13.2,(r+.1)*Math.cos(a),1.86,4.13,.43,0,a)
  }
  tower.egg(0x2c75b5,0,21.41,0,r,6.87,r,0,0,0,20)
  tower.ring(white,0,21.64,0,r,.41,PI*.5,0,0,26)
  tower.egg(0x95c7e1,0,24,0,r*.88,4.56,r*.88,0,0,0,16)
  tower.rock(white,0,28.03,0,3.08,1.1,3.1)
  const point=t.pose(t.m(19.77),32,-5)
  const obs=tower.mesh(mat)
  obs.position.copy(point.pos);obs.rotation.y=point.yaw;scene.add(obs)
  const scope=new Clay()
  scope.cylinder(0xff9b19,0,6,0,2.52,1.7,11.46,16)
  for(const y of [6.99,10.88,11.79])scope.cylinder(0x163b69,0,y,0,2.73,2.71,.95,16)
  scope.cylinder(0x23bef2,0,12.3,0,2.33,2.33,.15,16)
  const moving=scope.mesh(mat)
  moving.position.copy(point.pos).y+=22.99;scene.add(moving)
  actors.push(time=>moving.rotation.set(.91+.129*Math.cos(time*.64),point.yaw+1.95+.45*Math.sin(time*.37),0,'YXZ'))
  for(let j=0;j<6;j++){
    const s=(j%2?1:-1),d=t.m(17.91+j*.482)
    placeAt(t,scenery,kit.houses[(j+2)%6],d,s*(t.width[t.index(d)]+14),-1,s*PI/2,1.04)
  }
  const balloon=new Clay()
  balloon.egg(0xfb4f38,0,0,0,5.91,7.22,5.91,0,0,0,18)
  balloon.cylinder(0xef923c,0,-6,0,4.28,1.63,3.63,14)
  balloon.cylinder(0xf7bb49,0,-10.51,0,1.56,1.24,1.39,10)
  for(let s of [-1,1]){
    for(let j of [-1,1])balloon.beam(0x70423e,[s,-7.41,j],[s,-9.9,j],.068)
    balloon.add(kit.star,transform(0,.29,s*5.9,0,2.64))
  }
  balloon.cylinder(white,0,.43,0,5.99,5.99,1.68,18)
  const hot=balloon.geometry()
  for(let j=0;j<4;j++){
    const b=new T.Mesh(hot,mat),p=t.position(t.m(15.99+j*1.38),j%2?90:-84,23+j*5.7)
    b.position.copy(p);b.rotation.y=1.57;b.scale.setScalar(.78+.24*j)
    scene.add(b)
    actors.push(time=>{b.position.y=p.y+4*Math.cos(time*.46+j*3);b.rotation.y=1.29+.25*Math.sin(time*.24+j)})
  }
  // Gently moving wind turbines sit behind the bridge, outside the snow banks.
  const tripod=new Clay()
  tripod.cylinder(0xdffaff,0,13.72,0,.692,1.35,27.44,9)
  tripod.cylinder(0x3380b4,0,1.72,0,1.29,1.52,3.45,9)
  tripod.egg(0xff6d3e,0,27.33,0,1.08,1.1,2.65)
  const blade=new Clay()
  for(let j=0;j<3;j++){
    const a=j*PI*2/3
    const pt=(x,y)=>[x*Math.cos(a)-y*Math.sin(a),y*Math.cos(a)+x*Math.sin(a),0]
    blade.quad(white,pt(-.36,.35),pt(-.94,4.12),pt(-.2,13),pt(.27,13))
    blade.tri(white,pt(-.36,.35),pt(.27,13),pt(.48,1.1))
    blade.quad(0xff392a,pt(-.2,12.86),pt(-.17,14.17),pt(.19,14.17),pt(.27,12.86))
  }
  blade.egg(0x164466,0,0,0,1.12,1.12,1.31)
  const blades=blade.geometry(),pole=tripod.geometry()
  for(let j=0;j<3;j++){
    const p=t.position(t.m(16.89+j*.7),-44, -7.1)
    const mill=new T.Mesh(pole,mat),fan=new T.Mesh(blades,mat)
    mill.position.copy(p);mill.rotation.y=1.14
    fan.position.set(0,27.32,2.8)
    mill.add(fan);scene.add(mill)
    actors.push(time=>fan.rotation.z=time*.48+j*2.1)
  }
}
export function glaciers(scene,t,scenery,kit,weather,tex,actors){
  const mat=weather.mat
  snowFields(scene,t,scenery,kit,mat)
  summit(scene,t,scenery,kit,mat,actors)
  return canyon(scene,t,scenery,tex,mat,kit,actors)
}
