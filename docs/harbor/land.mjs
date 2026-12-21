import * as T from '../ice/three.mjs'
import {daylightControls,grain,panorama} from './atmosphere.mjs'
import {Clay} from '../ice/modeling.mjs'
import {roads,nodes,ground,hill,bank,clamp,mix,bearing,area,bridges} from './island.mjs'
import {flora,lots,street,seeded,wildLots,outcrops,lodges,beachHuts,apron} from './layout.mjs'

const pi=Math.PI,white=0xfffcde
// Sunlight and warm sky fill are calculated at vertices. The soft contact
// shadows are painted once, instead of allocating a real-time shadow map.
export function daylight(atlas=null,controls=daylightControls()){
  return new T.ShaderMaterial({
    vertexColors:true,side:T.DoubleSide,
    uniforms:{...controls,shadows:{value:atlas},paper:{value:atlas?grain():null},horizon:{value:146}},
    defines:atlas?{LAND:1}:{},
    vertexShader:`
      varying vec3 paint;
      varying float haze;
      uniform float horizon,dusk,polar;
      #ifdef LAND
        varying vec2 coord;
      #endif
      void main(){
        vec3 n=normal;
        vec4 pos=vec4(position,1.);
        paint=color;
        #ifdef USE_INSTANCING
          n=mat3(instanceMatrix)*n;
          pos=instanceMatrix*pos;
        #endif
        #ifdef USE_INSTANCING_COLOR
          paint*=instanceColor;
        #endif
        vec4 world=modelMatrix*pos;
        n=normalize(mat3(modelMatrix)*n);
        float sun=max(0.,dot(n,vec3(-.475,.766,.432)));
        float glow=max(0.,dot(n,vec3(.55,.23,-.74)));
        vec3 light=vec3(.54,.622,.784)+vec3(.177,.153,.108)*n.y+vec3(.652,.572,.384)*sun;
        light+=vec3(.091,.068,.054)*glow*glow;
        light=mix(light,light*vec3(1.104,.899,.811)+vec3(.069,.002,.002)*sun,dusk);
        light=mix(light,light*vec3(.803,.879,1.067)+vec3(.032,.028,.027)*glow,polar);
        paint*=light;
        #ifdef LAND
          coord=(world.xz+vec2(410.,380.))/vec2(820.,570.);
        #endif
        vec4 eye=viewMatrix*world;
        haze=smoothstep(30.,horizon*1.066,-eye.z);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      uniform float night,dusk,polar,time;
      varying vec3 paint;
      varying float haze;
      #ifdef LAND
        varying vec2 coord;
        uniform sampler2D shadows,paper;
      #endif
      void main(){
        vec3 c=paint;
        #ifdef LAND
          vec2 p=coord*vec2(820.,570.);
          vec3 texel=texture2D(paper,p*.091).rgb;
          float scatter=texture2D(paper,p*.024).r;
          float turf=smoothstep(.028,.182,c.g-c.r);
          float shadow=texture2D(shadows,coord).r;
          c*=1.+(.23*texel.r+.096*scatter-.166)+.179*texel.g;
          c+=vec3(.063,.135,.018)*texel.b*turf;
          c*=mix(vec3(.365,.451,.616),vec3(1.),shadow);
          if(p.y>285. && p.y<327. && abs(p.x-410.)<6.7){
            float f=sin(p.x*2.49+p.y*1.113+time*.8+sin(p.y*2.76-time));
            float ripple=sin(p.y*1.753-p.x*1.13+sin(p.x*3.69+time*.52));
            float caustic=smoothstep(1.24,1.88,ripple+f);
            c=c*vec3(.624,1.23,1.811)+vec3(.017,.097,.133)*caustic;
          }
        #endif
        c*=mix(vec3(1.),vec3(.096,.145,.34),night);
        vec3 mist=mix(vec3(.566,.862,.993),vec3(.993,.675,.412),dusk);
        mist=mix(mist,vec3(.429,.712,.993),polar);
        gl_FragColor=vec4(mix(c,mix(mist,vec3(.041,.052,.163),night),haze),1.);
        #include <colorspace_fragment>
      }`
  })
}
function shadows(){
  const c=document.createElement('canvas');c.width=1536;c.height=1024
  const g=c.getContext('2d')
  g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height)
  g.scale(c.width/820,c.height/570);g.translate(410,380)
  function blob(x,z,w,h,a){
    g.save();g.translate(x,z);g.scale(w,h)
    const grad=g.createRadialGradient(0,0,0,0,0,1)
    grad.addColorStop(0,'rgba(0,0,0,'+a+')')
    grad.addColorStop(.62,'rgba(0,0,0,'+(a*.69)+')')
    grad.addColorStop(1,'rgba(0,0,0,0)')
    g.fillStyle=grad;g.fillRect(-1,-1,2,2);g.restore()
  }
  for(const p of lots){
    const len=Math.min(6.8,p.height*.39)
    for(let t=0;t<=1;t+=.25){
      g.save();g.translate(p.x+t*len,p.z-t*len*.56);g.rotate(-p.yaw)
      g.fillStyle='rgba(18,25,52,.36)'
      g.fillRect(-p.w*.52,-p.d*.54,p.w*1.04,p.d*1.08)
      g.restore()
    }
    blob(p.x,p.z,p.w*.86,p.d*.87,.6)
  }
  for(const p of flora){
    const r=p.type==='bush'?1.58:p.type==='poplar'?2.18:3.25
    blob(p.x,p.z,r*p.k*.71,r*p.k*.71,.69)
    blob(p.x+r*.66,p.z-r*.49,r*p.k*1.25,r*p.k*1.08,.87)
  }
  for(const p of [...wildLots,...outcrops]){
    blob(p.x,p.z,p.r*1.51,p.r*1.42,.91)
    blob(p.x+.63*p.r,p.z-.54*p.r,p.r*1.851,p.r*1.635,.76)
  }
  for(const [x,z] of beachHuts)blob(x+.6,z-.5,5.309,4.1,.894)
  for(const [x,z] of apron)blob(x+.42,z-.33,5.23,4.171,.941)
  for(const [x,z] of lodges)blob(x+.7,z,7.8,6.3,.838)
  for(const p of street){
    blob(p.x,p.z,.82,.64,.91)
    for(let i=1;i<6;i++)blob(p.x+i*.73,p.z-i*.57,.767,.641,.233)
  }
  for(const z of [-11,-4,48])for(const k of [-1,1])blob(k*7+1.1,z-.89,2.36,1.62,.63)
  blob(1.34,-73.5,11,29,1)
  for(const x of [-6,6])blob(x,-73.5,5,31,.81)
  const texture=new T.CanvasTexture(c)
  texture.flipY=false;texture.generateMipmaps=true
  return texture
}
function grass(){
  const geo=new T.BufferGeometry(),pos=[],colors=[],idx=[]
  const col=new T.Color(),sand=new T.Color(0xffda89),rock=new T.Color(0xb49b88)
  const rng=seeded(78),lime=new T.Color(0xb8df57),base=new T.Color(0x52c57c)
  const clay=new T.Color(0xa63e32),snow=new T.Color(0xe2f7ff),mint=new T.Color(0x65deb2)
  function region(x0,z0,nx,nz,grid){
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const x=x0+grid*i,z=z0+grid*j,d=bank(x,z),y=ground(x,z,d)
      pos.push(x,y,z)
      const beach=z>82&&x<-48
      if(x>=-174&&x<=174&&z>=-174){
        col.copy(base)
        col.lerp(lime,.34+.19*Math.sin(x*.093+z*.061)+.09*Math.sin(z*.3+x*.17))
        col.lerp(z<-45||x>121&&z<-17?rock:sand,clamp(1-(d-1.8)/5,0,1))
        if(beach)col.lerp(sand,clamp((z-82)/25,0,1)*clamp((-x-48)/19,0,1))
      }else if(x<-174){
        const ochre=clamp((Math.hypot(x+296,z+57)-28)/26,0,1)
        col.copy(clay).lerp(sand,.085+.32*ochre)
        const wet=clamp(.54+.44*Math.sin(x*.115+z*.062)+.29*Math.sin(z*.135-x*.06),0,1)
        col.lerp(fern,clamp((wet*.873+.382)*ochre,0,1))
        col.lerp(sand,clamp(1-(d-4)/16,0,1))
      }else if(z<-174&&x<174){
        col.copy(snow).lerp(ice,.32+.32*Math.sin(.061*x+.089*z))
        if(d<8.5)col.lerp(ice,clamp(1-d*.12,0,1))
      }else if(x>174){
        col.copy(mint).lerp(lime,.42+.31*Math.sin(.082*x+.027*z))
        col.lerp(sand,clamp(1-(d-6)/16,0,1))
      }
      col.multiplyScalar(.916+rng()*.104)
      colors.push(col.r,col.g,col.b)
      const a=pos.length/3-1
      if(j&&i&&(d>-9||y>0))idx.push(a-nx-1,a-1,a,a-nx-1,a,a-nx)
    }
  }
  const ice=new T.Color(0x96c7fd),fern=new T.Color(0x58ae69)
  region(-174,-174,175,168,2)
  region(-399,-174,91,133,2.5)
  region(174,-174,93,133,2.5)
  region(-150,-374,121,81,2.5)
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.setIndex(idx);geo.computeVertexNormals()
  return geo
}
function pavement(){
  const m=new Clay()
  const asphalt=0x435472,kerb=0xfbf4d8
  const surfaces=[asphalt,0xa05237,0x608ac7,0x306085],walks=[0xecc59b,0xf0ad62,0xe9fcff,0xffdfa2]
  // Adjacent road triangles share the two diagonal vertices and an upward
  // normal. This also avoids a diagonal lighting seam on curved slopes.
  const palette=new Map(),normal=new T.Vector3(),edge=new T.Vector3()
  function strip(c,a,b,d,e){
    if(!palette.has(c))palette.set(c,new T.Color(c))
    const {r,g,b:blue}=palette.get(c)
    const start=m.points.length/3
    normal.set(d[0]-a[0],d[1]-a[1],d[2]-a[2])
    edge.set(e[0]-b[0],e[1]-b[1],e[2]-b[2])
    normal.cross(edge).normalize()
    if(normal.y<0){
      normal.negate()
      m.indices.push(start+2,start+1,start,start+3,start+2,start)
    }else m.indices.push(start,start+1,start+2,start,start+2,start+3)
    m.points.push(a[0],a[1],a[2],b[0],b[1],b[2],d[0],d[1],d[2],e[0],e[1],e[2])
    for(let j=0;j<4;j++){
      m.colors.push(r,g,blue)
      m.normals.push(normal.x,normal.y,normal.z)
    }
  }
  for(const road of roads){
    const {pts,length}=road,zone=area(road.from),sidewalk=walks[zone]
    const arrival=area(road.to)
    const slices=pts.map((a,i)=>{
      const angle=bearing(pts[Math.max(i-1,0)],pts[Math.min(i+1,pts.length-1)])
      const cs=Math.cos(angle),sn=Math.sin(angle)
      return (u,y=.112)=>{
        const x=a.x+u*cs,z=a.z+u*sn
        return [x,hill(x,z)+y,z]
      }
    })
    for(let i=1;i<pts.length;i++){
      const p=pts[i],a=slices[i-1],b=slices[i]
      const junction=Math.min(p.s,length-p.s)<7.65
      // Match the two ends to their own junction. Overlapping crossing and
      // country road strips otherwise fight in the depth buffer on slopes.
      const asphalt=road.crossing?(p.s<16?surfaces[zone]:length-p.s<16?surfaces[arrival]:0x455c78):surfaces[zone]
      for(const k of [-1,1]){
        strip(asphalt,a(0),a(k*2.65),b(k*2.65),b(0))
        strip(asphalt,a(k*2.65),a(k*5.3),b(k*5.3),b(k*2.65))
        if(!junction){
          strip(road.bridge?0xffb455:white,a(k*4.78,.142),a(k*4.93,.142),b(k*4.93,.142),b(k*4.78,.142))
          strip(i%4<2?kerb:[0xf67256,0xfc8835,0x5cb6f8,0x3ad6c5][zone],a(k*5.3,.152),a(k*5.65,.152),b(k*5.65,.152),b(k*5.3,.152))
          strip(i%2?sidewalk:[0xe3b992,0xe9a362,0xd1ecff,0xf2d28d][zone],a(k*5.65,.128),a(k*7,.128),b(k*7,.128),b(k*5.65,.128))
        }
      }
      if(!junction&&zone===2&&!road.crossing)for(const k of [-1,1]){
        strip(0x8fb8dc,a(k*1.3,.134),a(k*1.67,.134),b(k*1.67,.134),b(k*1.3,.134))
      }
      if(!junction&&i%4<2)strip(0xffe49d,a(-.099,.141),a(.099,.141),b(.099,.141),b(-.099,.141))
      if(road.crossing?bank(p.x,p.z)<9:road.bridge&&p.z>44&&p.z<82){
        for(const k of [-1,1]){
          const z=6.38*k
          m.beam(0x588ab2,a(z,-.18),b(z,-.18),.72,4,true)
            .beam(0xf9fcfa,a(z,.446),b(z,.446),.64,4,true)
            .beam(0x229dbe,a(z,1.38),b(z,1.38),.216,4,true)
          if(i%2===0)m.beam(0x1a82ae,a(z,.45),a(z,1.5),.22,4,true)
          if(i%6===0)m.beam(0x50869a,a(z,-2),a(z,.15),1.4,4,true)
        }
      }
    }
    if(!road.bridge)for(const end of [false,true]){
      if(![0,1,2,4,10,12,14].includes(end?road.to:road.from))continue
      const e=end?pts.at(-1):pts[0],d=end?pts.at(-5):pts[4]
      const h=bearing(e,d),s=Math.sin(h),c=Math.cos(h)
      function zebra(u,v){const x=e.x+u*c+v*s,z=e.z+u*s-v*c;return [x,hill(x,z)+.183,z]}
      for(let i=-4;i<=4;i++)strip(0xfaf3dd,zebra(i-.288,6.1),zebra(i+.288,6.1),zebra(i+.288,7.71),zebra(i-.288,7.71))
    }
  }
  for(const n of nodes){
    const asphalt=surfaces[area(n.index)]
    const center=[n.x,hill(n.x,n.z)+.141,n.z]
    const apex=(i,r)=>{const x=n.x+Math.cos(i*pi/10)*r,z=n.z+Math.sin(i*pi/10)*r;return [x,hill(x,z)+.143,z]}
    for(let i=0;i<20;i++){
      m.tri(asphalt,center,apex(i+1,3),apex(i,3))
      strip(asphalt,apex(i,3),apex(i+1,3),apex(i+1,7.34),apex(i,7.34))
    }
  }
  // Eight cable stays, each in the colours of the district at the other end.
  for(const {a,b,p,ux,uz,len}of bridges){
    const color=[0x2aa7ca,0xf57440,0x7880ed,0x14beaf][area(b)]
    const pos=(t,s,y)=>{const x=p.x+t*ux+s*uz,z=p.z+t*uz-s*ux;return [x,hill(x,z)+y,z]}
    const center=len*.515
    for(const t of [center-len*.156,center+len*.156]){
      for(const side of [-1,1]){
        const k=7.24*side
        m.beam(color,pos(t,k,-2),pos(t,k,12),1.025,4,true)
          .beam(0xffedb6,pos(t,k,11.75),pos(t,k,13.64),.638,4,true)
          .egg(0xffc33c,...pos(t,k,13.6),.57,.57,.57)
        for(let i=-3;i<=3;i++)if(i){
          const y=10.92-Math.abs(i)*.88
          const tie=t+i*len*.055
          m.beam(0xf8fcff,pos(t,k,y),pos(tie,k,.738),.106)
            .beam(color,pos(tie,k,-.659),pos(tie,k,.812),.376,4,true)
            .beam(0xffd777,pos(tie,k,.627),pos(tie,k,.862),.468,4,true)
        }
      }
      m.beam(color,pos(t,-7.38,10.84),pos(t,7.38,10.84),1.045,4,true)
        .beam(white,pos(t,-7.21,10.113),pos(t,7.21,10.113),.331,4,true)
    }
  }
  return m.geometry()
}

// Retain the same two terrain draws, but only submit the indexed triangles of
// nearby cells. Cell buckets are owned by the scene, not regenerated per frame.
function visibleLand(geo){
  const part=new Map(),pos=geo.attributes.position,indices=geo.index.array
  const size=22
  for(let i=0;i<indices.length;i+=3){
    const v=indices[i],x=Math.floor(pos.getX(v)/size),z=Math.floor(pos.getZ(v)/size)
    const key=x+128*z
    if(!part.has(key))part.set(key,{x:(x+.5)*size,z:(z+.5)*size,list:[]})
    part.get(key).list.push(v,indices[i+1],indices[i+2])
  }
  const cells=[...part.values()]
  for(const p of cells)p.list=new indices.constructor(p.list)
  geo.index.setUsage(T.DynamicDrawUsage)
  geo.computeBoundingSphere()
  return function update(pos,dir,cut,far){
    let count=0,changed=false
    for(const p of cells){
      const x=p.x-pos.x,z=p.z-pos.z,d=Math.hypot(x,z)
      const visible=d<=far&&x*dir.x+z*dir.z>=d*cut-32
      if(p.visible!==visible){p.visible=visible;changed=true}
    }
    if(!changed)return
    for(const p of cells){
      if(!p.visible)continue
      indices.set(p.list,count);count+=p.list.length
    }
    geo.index.clearUpdateRanges()
    geo.index.addUpdateRange(0,count)
    geo.index.needsUpdate=true
    geo.setDrawRange(0,count)
  }
}
export function land(scene,surface){
  const skyFrame=panorama(scene,surface.uniforms)
  const mat=daylight(shadows(),surface.uniforms)
  const lawn=grass(),lanes=pavement()
  scene.add(new T.Mesh(lawn,mat),new T.Mesh(lanes,mat))
  const updates=[visibleLand(lawn),visibleLand(lanes)]
  const anchor=new T.Vector3(1000,1000,1000),last=new T.Vector3(),dir=new T.Vector3()
  let aspect=0
  const hills=new Clay(),rng=seeded(2094)
  for(let i=0;i<53;i++){
    const ang=i*pi*2/53
    if(Math.cos(ang)>.45&&i%4||Math.sin(ang)>.6&&i%5)continue
    const x=(176+48*rng())*Math.cos(ang),z=(169+32*rng())*Math.sin(ang)
    const h=10+Math.max(0,-Math.sin(ang))*rng()*66
    const w=18+rng()*28
    if(bank(x,z)>-7||z>87||Math.abs(x)>153||z<-128)continue
    hills.rock(i%3?0x67bd99:0x76c19f,x,-3,z,w,h,w,0,0,0,1)
    if(h>39)hills.rock(0xe0fcf5,x,h*.79-4,z,w*.63,h*.22,w*.61,0,0,0,1)
  }
  scene.add(hills.mesh(surface))
  return (t,cam,low,ride,night=false)=>{
    const far=ride?218:low?115:146
    mat.uniforms.horizon.value=surface.uniforms.horizon.value=far
    mat.uniforms.night.value=surface.uniforms.night.value=+night
    skyFrame(t,cam,night)
    cam.getWorldDirection(dir)
    if(anchor.distanceToSquared(cam.position)<4&&last.dot(dir)>.996&&aspect===cam.aspect)return
    anchor.copy(cam.position);last.copy(dir);aspect=cam.aspect
    const tilt=Math.asin(Math.abs(dir.y))
    const angle=Math.atan(Math.tan(cam.fov*pi/360)*aspect)
    const cut=tilt>.78?-1:Math.cos(angle+.18+tilt*.53)
    for(const update of updates)update(anchor,dir,cut,ride?255:low?137:170)
  }
}
