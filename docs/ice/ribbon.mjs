import * as T from './three.mjs'
import { Clay, stripGeometry, transform } from './modeling.mjs'
import { SNOW, ICE, GLACIER, BRIDGE, POWDER, crown, lerp, clamp, smooth, randomSource, rampEnd, rampStart, turboSpots } from './course.mjs'

const white=0xfffdff
function paint(tex,roughness=.91,metalness=0){
  return new T.MeshStandardMaterial({map:tex,vertexColors:true,roughness,metalness,envMapIntensity:.085})
}
function layer(group,g,mat,shadows=true){
  const m=new T.Mesh(g,mat)
  m.matrixAutoUpdate=false
  m.receiveShadow=shadows;group.add(m)
  return m
}
function sheets(scene,track,mats,seg){
  const mat=mats[seg.kind]
  const lake=seg.kind===ICE,cave=seg.kind===GLACIER
  const ends=seg.i1||track.n
  const positions=[],uv=[],colors=[],cols=13
  for(let i=seg.i0;i<=ends;i++){
    const k=i%track.n,w=track.width[k]
    const d=i*track.step
    for(let j=0;j<cols;j++){
      const ratio=j/(cols-1),x=(2*ratio-1)*w
      const p=track.pointAt(k,x)
      const height=track.y(k,x)
      positions.push(p.x,p.y+height,p.z)
      uv.push(x/(lake?22:14),d/(lake?18:25))
      const edge=1-Math.pow(Math.abs(x/w),5)*.22
      const stripes=lake?1:.96+.04*Math.sin(x*1.8)*Math.cos(x*.71)
      const ao=edge*stripes
      if(cave)colors.push(.51*ao,.82*ao,1)
      else if(lake)colors.push(.84*ao,.95*ao,1)
      else if(seg.kind===POWDER)colors.push(.72*ao,.822*ao,.965*ao)
      else colors.push(.842*ao,.906*ao,.99*ao)
    }
  }
  layer(scene,stripGeometry(positions,uv,colors,cols,true),mat)
}
function banks(scene,track,mats,seg,sign){
  const ends=seg.i1||track.n
  const span=seg.kind===ICE?12:18
  const lake=seg.kind===ICE
  const positions=[],uv=[],colors=[]
  const rgb=new T.Color()
  const bands=lake?[0,.65,1.35,2.5,5,10,15,22]:[0,.8,1.55,2.8,4.8,8,12.5,span]
  const heights=lake?[0,.08,.11,.03,-.24,-.55,-1,-1.7]:[0,.035,.39,.78,.56,.26,-.24,-2.5]
  for(let i=seg.i0;i<=ends;i+=2){
    const k=i%track.n,w=track.width[k]
    const d=i*track.step,s=Math.sin(d*.31+sign*3)+Math.cos(d*.62)
    const q=seg.id==='cave'?.38:1
    for(let j=0;j<bands.length;j++){
      const p=track.pointAt(k,sign*(w+bands[j]))
      const bank=heights[j]*q+(j>1&&!lake?s*.16:0)
      positions.push(p.x,p.y+bank-.02,p.z)
      uv.push(bands[j]/13,d/16)
      rgb.set(lake?0xb2eeff:0xfbfbff)
      const shade=[.56,.6,.82,.97,.99,.88,.85,.8][j]
      colors.push(rgb.r*shade,rgb.g*shade,rgb.b*Math.min(1,shade*1.09))
    }
    if(i+2>ends&&i!==ends)i=ends-2
  }
  layer(scene,stripGeometry(positions,uv,colors,bands.length,sign>0),mats[lake?'ice':'snow'])
}
function buildCurbs(group,t,mat,side){
  const geom=new Clay()
  const xyz=(i,offset,y)=>{
    const v=t.pointAt(i,side*(t.width[i%t.n]+offset))
    return [v.x,v.y+y,v.z]
  }
  for(let i=0;i<t.n;i+=4){
    const j=Math.min(i+4,t.n)
    const lake=t.kind[i]===ICE,cave=t.kind[i]===GLACIER
    const shade=i%8===0?(lake?0x128ccc:cave?0x21ece6:0xf83949):white
    const h=lake?.105:.13
    const a=xyz(i,-.25,h),b=xyz(j,-.25,h),c=xyz(j,.49,h),d=xyz(i,.49,h)
    geom.quad(shade,a,b,c,d,side===1)
    geom.quad(shade,a,xyz(i,-.25,-.07),xyz(j,-.25,-.07),b)
  }
  layer(group,geom.geometry(),mat,false)
}
function worldGround(group,t,tex){
  // Blended terrain skirt. Sample only every seventh point outside the racing ribbon.
  // The high bridge reveals the valley floor below. No invisible floor above the road.
  const positions=[],uv=[],colors=[],rand=randomSource(521),w=74
  for(let i=0;i<=w;i++){
    for(let j=0;j<=w;j++){
      const x=(i-w/2)*11.5+(rand()-.5)*3,z=(j-w/2)*10.7+(rand()-.5)*3
      let min=1e9,k=0
      for(let s=0;s<t.n;s+=7){
        const dx=x-t.pos[s*3],dz=z-t.pos[s*3+2]
        const d=dx*dx+dz*dz
        if(d<min){min=d;k=s}
      }
      const dist=Math.sqrt(min),near=t.pos[k*3+1]
      const hd=Math.sin(.047*x)+Math.cos(.05*z)+Math.cos((x+z)*.094)
      const roll=4+hd*2.2+rand()*1.4
      const outside=smooth(235,395,Math.hypot(x,z))
      const h0=lerp(near-4.35,roll+(35+hd*9+rand()*20)*outside,smooth(17,54,dist))
      const river=(1-smooth(29,65,Math.abs(x+z*.06+25)))*(1-smooth(-103,-36,z))
      const basin=1-smooth(115,149,Math.hypot((x-172)*.77,z-83))
      const y=lerp(lerp(h0,-4,river),-.9,basin)
      positions.push(x,y,z);uv.push(x/31,z/31)
      const dark=.89+.04*hd
      colors.push(dark*.91,dark*.95,1)
    }
  }
  layer(group,stripGeometry(positions,uv,colors,w+1,true),paint(tex))
}
function iceMaterial(tex,panorama,weather){
  const mat=paint(tex,.46,.045)
  mat.onBeforeCompile=shader=>{
    shader.uniforms.envAlps={value:panorama}
    shader.uniforms.nightTint=weather.tint
    shader.vertexShader='varying vec3 vIceWorld;\n'+shader.vertexShader.replace('#include <worldpos_vertex>',
      '#include <worldpos_vertex>\nvIceWorld=(modelMatrix*vec4(transformed,1.)).xyz;')
    shader.fragmentShader='varying vec3 vIceWorld;uniform sampler2D envAlps;uniform vec3 nightTint;\n'+shader.fragmentShader
      .replace('#include <opaque_fragment>',`
        vec3 dir=normalize(vIceWorld-cameraPosition);
        vec3 ray=reflect(dir,vec3(0.,1.,0.));
        float a=atan(ray.z,ray.x);
        float ripples=.004*sin(vIceWorld.z*5.3+vIceWorld.x*3.2)+.002*sin(vIceWorld.x*24.);
        vec3 mirrored=texture2D(envAlps,vec2(a*.31830989+.13,.335+ray.y*1.21+ripples)).rgb;
        float glaze=.04+.4*pow(1.-max(0.,ray.y),4.);
        outgoingLight=mix(outgoingLight,mirrored*nightTint,glaze);
        #include <opaque_fragment>`)
  }
  return mat
}
function viaduct(group,track,mat,scenery){
  const bridge=track.sectionById.get('viaduct')
  for(const sign of [-1,1]){
    const values=[],colors=[]
    for(let k=bridge.i0;k<=bridge.i1;k++){
      const w=track.width[k]
      const top=track.pointAt(k,(w+.7)*sign)
      const bottom=track.pointAt(k,(w+.7)*sign)
      values.push(top.x,top.y+.35,top.z,bottom.x,bottom.y-2.3,bottom.z)
      colors.push(.39,.62,.88,.058,.12,.26)
    }
    layer(group,stripGeometry(values,[],colors,2,sign<0),mat,false)
  }
  const supports=new Clay()
  for(const s of [-1,1]){
    supports.cylinder(0x4978a1,s*7,-19,0,1.35,2.4,37,8)
    supports.beam(0x95b4cf,[s*7,-16,0],[0,-2,0],.85)

  }
  supports.box(0x5985b2,0,-2.2,0,19,1.68,3.5)
  const supportGeometry=supports.geometry()
  for(let d=bridge.d0+1;d<bridge.d1;d+=23){
    const p=track.pose(d)
    scenery.stamp(supportGeometry,p.pos,p.yaw)
  }
  const beam=new Clay()
  for(const sign of [-1,1]){
    let prev
    for(let i=bridge.i0;i<=bridge.i1;i+=4){
      const pos=track.pointAt(i,sign*(track.width[i]+.35))
      const at=y=>[pos.x,pos.y+y,pos.z]
      const post=scenery.tile('bridge'+Math.floor(i/80))
      if(i%8===bridge.i0%8){
        post.cylinder(0x216394,pos.x,pos.y+.73,pos.z,.15,.24,1.56)
        post.egg(0x67f3ff,pos.x,pos.y+1.58,pos.z,.22,.26,.22,0,0,0,6)
      }
      if(prev)for(const [y,c]of [[1.25,0x60f5ff],[.46,0x248ce4]])beam.beam(c,prev(y),at(y),.085)
      prev=at
    }
  }
  layer(group,beam.geometry(),mat,false)
}

function markings(group,t,mat){
  const finish=new Clay()
  for(let j=0;j<3;j++)for(let i=-11;i<11;i++){
    const p=(dist,x)=>{
      const v=t.position(dist,x,crown(x,11.4)+.036)
      return [v.x,v.y,v.z]
    }
    finish.quad((i+j)%2?0xfefeff:0x23365a,p(j-2,i),p(j-2,i+1),p(j-1,i+1),p(j-1,i))
  }
  for(let r=0;r<4;r++){
    for(const s of [-1,1]){
      const d=-14-r*9-1.55,x=s*4.2
      const p=(a,b)=>t.position(d+a,x+b,crown(x+b,11.4)+.038).toArray()
      finish.quad(0xfcfcff,p(0,-1.72),p(0,1.72),p(.23,1.72),p(.23,-1.72))
      for(const b of [-1.72,1.53])finish.quad(0xfcfcff,p(0,b),p(0,b+.19),p(1,b+.19),p(1,b))
    }
  }
  const m=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
  layer(group,finish.geometry(),mat,false)
  const patterns=new Clay()
  function stripe(d,x,w,length,count,color){
    const p=(a,b)=>{
      const r=t.position(d+a,x+b)
      return [r.x,r.y+crown(x+b,t.width[t.index(d+a)])+t.rampRise(d+a,x+b)+.09,r.z]
    }
    for(let i=0;i<count;i++){
      const u=length*i/count
      for(const s of [-1,1]){
        patterns.quad(color,p(u,s*w),p(u+1.34,0),p(u+2.36,0),p(u+1.02,s*w))
      }
    }
    for(const s of [-1,1])patterns.quad(color,p(-.2,s*(w+.23)),p(-.2,s*(w+.4)),p(length,s*(w+.4)),p(length,s*(w+.23)))
  }
  turboSpots.forEach((spot,j)=>{
    const d=t.m(spot),x=padLane(j)
    stripe(d,x,2.7,8.4,3,0xff8315)
    stripe(d+.65,x,2.18,8.4,3,0xffed54)
  })
  stripe(t.m(rampStart)+2,0,3.3,15,5,0xff9934)
  stripe(t.m(rampStart)+2.8,0,2.8,15,5,0xfff77a)
  layer(group,patterns.geometry(),m,false)
}
export const padLane = j=>[0,-3.1,2.7,0,0,3.4,-2.8,0][j]

export function buildRibbon(group,track,weather,tex,scenery){
  const lake=iceMaterial(tex.lake,tex.sky,weather)
  const mats={[SNOW]:paint(tex.groom,.73),[POWDER]:paint(tex.snow,.91),[ICE]:lake,
    [BRIDGE]:paint(tex.groom,.55),[GLACIER]:paint(tex.lake,.47),snow:paint(tex.snow),ice:lake}
  worldGround(group,track,tex.snow)
  const water=new T.PlaneGeometry(300,226)
  water.rotateX(-Math.PI/2)
  water.translate(188,3.25,87)
  const {uv}=water.attributes
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*11,uv.getY(i)*9)
  const surface=new T.Mesh(water,new T.MeshStandardMaterial({map:tex.lake,color:0x74d7fa,roughness:.26}))
  group.add(surface)
  const river=new T.Mesh(new T.PlaneGeometry(61,250),new T.MeshBasicMaterial({color:0x237cae}))
  river.rotation.x=-Math.PI/2;river.position.set(-13,-2,-188);group.add(river)
  for(const section of track.sections){
    sheets(group,track,mats,section)
    if(section.kind!==BRIDGE)for(const s of [-1,1])banks(group,track,mats,section,s)
  }
  for(const s of [-1,1])buildCurbs(group,track,weather.mat,s)
  markings(group,track,weather.mat);viaduct(group,track,weather.mat,scenery)
}
