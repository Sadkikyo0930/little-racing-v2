import * as T from '../ice/three.mjs'
import {Clay} from '../ice/modeling.mjs'
import {coastline,clamp} from './island.mjs'
import {seeded} from './layout.mjs'
const tau=2*Math.PI
const ease=(x,a,b)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)}

// A continuous light change on the bridges. The highlands have polar light,
// the western valley faces the setting sun and the east catches the sea mist.
export function climate(p,lights,uniforms,t){
  uniforms.polar.value=ease(-p.z,145,239)*(1-ease(Math.abs(p.x),128,209))
  uniforms.dusk.value=ease(-p.x,166,281)
  uniforms.night.value=+lights
  uniforms.time.value=t
}
export function daylightControls(){
  return {polar:{value:0},dusk:{value:0},night:{value:0},time:{value:0}}
}

// Three packed channels for grit, scattered little chalk flakes and turf.
// It is tiled in metres, mipmapped and sampled only on the ground.
export function grain(){
  const w=256,texels=new Uint8Array(w*w*4),rnd=seeded(262)
  for(let i=0;i<texels.length;i+=4){
    texels[i]=Math.floor(256*rnd())
    texels[i+1]=rnd()<.054?Math.floor(255*rnd()):0
    texels[i+3]=255
  }
  for(let i=0;i<326;i++){
    const x=rnd()*w|0,y=rnd()*w|0
    for(let j=0;j<3;j++){
      const n=2+rnd()*3|0
      for(let k=0;k<n;k++){
        const u=(x+Math.round((j-1)*k))&255,v=(y+k)&255
        texels[(u+v*w)*4+2]=126+Math.round(116*k/n)
      }
    }
  }
  const texture=new T.DataTexture(texels,w,w)
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.magFilter=1006 // LinearFilter
  texture.minFilter=1008 // LinearMipmapLinearFilter
  texture.generateMipmaps=texture.needsUpdate=true
  return texture
}

function coastField(){
  const {b,w,h}=coastline()
  const texture=new T.DataTexture(b,w,h)
  texture.magFilter=texture.minFilter=1006
  texture.needsUpdate=true
  return texture
}

function water(scene,controls){
  const mat=new T.ShaderMaterial({
    uniforms:{...controls,coast:{value:coastField()}},
    vertexShader:`varying vec2 p;
      varying float haze;
      void main(){
        vec4 v=modelViewMatrix*vec4(position,1.);
        p=(modelMatrix*vec4(position,1.)).xz;
        haze=smoothstep(72.,279.,-v.z);
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`varying vec2 p;
      varying float haze;
      uniform sampler2D coast;
      uniform float time,night,dusk,polar;
      void main(){
        vec2 uv=(p+vec2(444.,398.))/vec2(888.,748.);
        float depth=texture2D(coast,uv).r;
        float a=sin(p.x*.305+p.y*.138+time*.83);
        float b=sin(p.y*.41-p.x*.132-time*.67+1.43*a);
        float tide=sin(p.y*.12+p.x*.079-b*1.42+time*.43);
        float chop=sin(p.x*.74+p.y*1.382+1.9*b+time*1.19);
        float wave=a*.68+chop*.76+b*.85;
        float d=depth+.026*a+.011*chop;
        vec3 lagoon=mix(vec3(.114,.901,.712),vec3(.009,.568,.76),smoothstep(.06,.42,d));
        vec3 ocean=mix(lagoon,vec3(.012,.246,.594),smoothstep(.21,1.07,d));
        ocean+=vec3(.044,.093,.069)*(.42*tide+.49*b+.36*a);
        float shore=1.-smoothstep(.122,.246,d+.018*sin(time*1.6+b*1.9));
        float foam=1.-smoothstep(.006,.027,abs(d-.237-.035*sin(time*1.31+tide*2.1)));
        ocean=mix(ocean,vec3(.791,.994,.951),clamp(.79*shore+.65*foam*smoothstep(-.92,.3,wave),0.,.88));
        float glint=smoothstep(1.71,2.08,wave)+.76*smoothstep(1.933,2.29,-wave);
        ocean+=glint*vec3(.93,.97,.84)*(1.-haze);
        ocean=mix(ocean,vec3(.22,.702,.916),haze);
        ocean=mix(ocean,ocean*vec3(.833,.886,1.05)+vec3(.049,.024,.141),polar);
        ocean=mix(ocean,ocean*vec3(1.04,.916,.936)+vec3(.148,.043,.012),dusk);
        gl_FragColor=vec4(ocean*mix(vec3(1.),vec3(.074,.165,.344),night),1.);
        #include <colorspace_fragment>
      }`
  })
  const mesh=new T.Mesh(new T.PlaneGeometry(1640,1440),mat)
  mesh.rotation.x=-Math.PI/2
  mesh.renderOrder=3
  scene.add(mesh)
}

function cloudbank(){
  const kit=new Clay(),rng=seeded(739)
  for(let i=0;i<19;i++){
    const a=(i+rng()*.67)*tau/19,h=11+rng()*44,r=178+rng()*41,w=6+rng()*9
    for(let j=-3;j<=3;j++){
      const x=r*Math.cos(a)-Math.sin(a)*w*j*.81,z=r*Math.sin(a)+Math.cos(a)*w*j*.81
      const k=(1-.19*Math.abs(j))*(.77+.49*rng())
      kit.egg(0xfffbeb,x,h+k*w*.68,z,w*k*1.45,w*k*1.18,w*k*1.42,0,0,.078,j===0?8:6)
    }
    kit.egg(0xf6ffff,r*Math.cos(a),h-1,r*Math.sin(a),w*3.02,w*.37,w*.81,0,Math.PI/2-a,0,8)
  }
  const g=kit.geometry(),{color,normal}=g.attributes
  for(let n=0;n<color.count;n++){
    const v=clamp(normal.getY(n)*.58-normal.getX(n)*.15+.52,0,1)
    color.setXYZ(n,.422+.578*v,.754+.246*v,1-v*.067)
  }
  return new T.Mesh(g,new T.MeshBasicMaterial({vertexColors:true,fog:false}))
}

export function panorama(scene,controls){
  const sky=new T.Mesh(new T.SphereGeometry(300,36,20),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms:{...controls},
    vertexShader:`varying vec3 v;
      void main(){v=position/300.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 v; uniform float night,polar,time,dusk;
      void main(){
        vec3 d=normalize(v);
        float h=d.y;
        vec3 low=mix(vec3(.631,.917,1.),vec3(1.,.684,.381),dusk);
        vec3 zenith=mix(vec3(.012,.234,.743),vec3(.254,.184,.566),dusk);
        vec3 sky=mix(low,vec3(.04,.523,.942),smoothstep(-.08,.306,h)*(1.-dusk*.71));
        sky=mix(sky,zenith,smoothstep(.046,.826,h));
        vec3 alpine=mix(vec3(.417,.741,.994),vec3(.026,.052,.278),smoothstep(-.088,.398,h));
        sky=mix(sky,alpine,polar);
        sky=mix(sky,mix(vec3(.093,.08,.286),vec3(.007,.019,.086),smoothstep(-.055,.419,h)),night);
        vec3 sun=normalize(vec3(-.64-dusk*.39,.233-dusk*.081,-.76+.54*dusk));
        float reach=clamp(dot(sun,d),0.,1.);
        float glow=pow(reach,19.)*.48+pow(reach,186.)*.65;
        sky+=vec3(1.,.724,.352)*glow*(1.-polar*.85)*(1.-night);
        sky=mix(sky,vec3(1.,.984,.819),smoothstep(.9972,.9978,reach)*(1.-night));
        float on=max(night,polar);
        if(on>.001){
          float s=d.x*3.513+d.z*2.122;
          float y0=.136+.061*sin(2.246*s+time*.216)+.048*sin(s*4.04-time*.145);
          float y=h-y0;
          float streak=.74+.09*sin(s*43.+time)+.133*sin(s*8.1+time*.56);
          vec3 rgb=mix(vec3(.116,.983,.704),vec3(.637,.213,.988),smoothstep(.0,.218,y));
          sky+=rgb*on*streak*smoothstep(-.02,.017,y)*(1.-smoothstep(.001,.311,y))*.842;
        }
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }`
  }))
  const clouds=cloudbank()
  // Let opaque scenery reject covered sky fragments before shading the aurora.
  sky.renderOrder=5
  scene.add(sky,clouds)
  water(scene,controls)
  return (t,cam,night)=>{
    climate(cam.position,night,controls,t)
    sky.position.copy(cam.position)
    clouds.position.copy(cam.position)
    clouds.rotation.y=t*.0023
    clouds.rotation.x=.044+controls.polar.value*.091
    clouds.material.color.setRGB(1-controls.polar.value*.236,1-controls.dusk.value*.286,1-controls.dusk.value*.447)
    clouds.visible=!night&&controls.polar.value<.97
  }
}
