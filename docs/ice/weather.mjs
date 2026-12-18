import * as T from './three.mjs'
import { smooth, randomSource, lerp, damp } from './course.mjs'

const skyVertex = `
varying vec3 dir;
void main(){
  dir=position;
  gl_Position=(projectionMatrix * modelViewMatrix * vec4(position,1.)).xyww;
}`
const skyFragment = `
uniform sampler2D panorama;
uniform float night,time;
varying vec3 dir;
float hash21(vec2 p){
  p=fract(p*vec2(.1031,.11369));
  p+=dot(p,p.yx+19.19);
  return fract(p.x*p.y);
}
void main(){
  vec3 d=normalize(dir);
  float h=d.y;
  float a=atan(d.z,d.x);
  vec2 coord=vec2(a*.31830989+.13,clamp(.335+h*1.21,0.,1.));
  // The mirrored panorama repeats every two units. Wrap the derivative
  // across the atan seam to avoid a bright mipmap stripe on the climb.
  vec2 dx=dFdx(coord),dy=dFdy(coord);
  dx.x-=2.*floor(.5*dx.x+.5);
  dy.x-=2.*floor(.5*dy.x+.5);
  vec3 day=textureGrad(panorama,coord,dx,dy).rgb;
  day=mix(day,vec3(.026,.175,.83),smoothstep(.39,.83,h));
  vec3 sun=normalize(vec3(-.28,.45,.83));
  float spec=max(0.,dot(d,sun));
  day+=vec3(1.,.7,.36)*(.35*pow(spec,15.)+1.6*pow(spec,600.));
  day=mix(vec3(.54,.79,1.),day,smoothstep(-.23,.05,h));

  // Two moving curtains above the mountains. All phases wrap at 360 degrees.
  if(night>.001){
    vec3 deep=mix(vec3(.24,.28,.64),vec3(.009,.018,.14),smoothstep(-.1,.48,h));
    vec3 dusk=mix(day*vec3(.35,.39,.8),deep,smoothstep(.12,.31,h));
    float horizon=smoothstep(.08,.29,h);
    vec2 skyId=vec2(a*26.,h*32.);
    float seed=hash21(floor(skyId));
    float spot=1.-smoothstep(.015,.07,length(fract(skyId)-.5));
    dusk+=spot*step(.79,seed)*(.8+.35*sin(seed*310.+time*1.6))*horizon;
    float phase=a+time*.025;
    float waves=sin(phase*5.+time*.12)*.07+sin(phase*11.+.7)*.035;
    for(int j=0;j<2;j++){
      float k=float(j);
      float edge=h-.205-waves*(1.-k*1.9)-.12*k-.045*sin(phase*3.+k);
      float line=smoothstep(-.035,.016,edge)*exp(-max(0.,edge)*(11.-k*3.2));
      float silk=.67+.15*sin(a*80.+time*.45)+.08*sin(a*171.+h*7.+time);
      vec3 hue=mix(vec3(.03,.98,.82),vec3(.47,.15,1.),.5+.5*cos(phase*4.+k*1.7-edge*7.));
      dusk+=hue*line*silk*mix(1.,.61,k)*smoothstep(.08,.18,h);
    }
    day=mix(day,dusk,night);
  }
  gl_FragColor=vec4(day,1.);
  #include <colorspace_fragment>
}`
function snowflakes(count){
  const rand=randomSource(382),pos=[]
  for(let i=0;i<count;i++)pos.push(rand(),rand(),rand())
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  const mat=new T.ShaderMaterial({
    depthWrite:false,transparent:true,
    uniforms:{time:{value:0},density:{value:1},size:{value:1}},
    vertexShader:`
      varying float alpha;
      uniform float time,density,size;
      void main(){
        vec3 anchor=vec3(48.,26.,48.);
        vec3 local=mod(position*anchor+vec3(sin(time*.8+position.z*16.)+time*.7,-time*(1.1+position.z*.95),.39*time)-cameraPosition+anchor*.5,anchor)-anchor*.5;
        float dist=length(local);
        alpha=density*smoothstep(2.4,7.,dist)*(1.-smoothstep(17.,24.,dist))*(.45+.5*position.x);
        gl_Position=projectionMatrix*viewMatrix*vec4(local+cameraPosition,1.);
        gl_PointSize=clamp((.6+position.y)*size/max(dist,3.),1.,6.);
      }`,
    fragmentShader:`
      varying float alpha;
      void main(){
        float fade=1.-smoothstep(.17,.48,length(gl_PointCoord-.5));
        gl_FragColor=vec4(1.,1.,1.,alpha*fade);
      }`,
  })
  const points=new T.Points(g,mat)
  points.frustumCulled=false;points.renderOrder=12
  return points
}

const sunDir=new T.Vector3(-.35,.88,.48).normalize()
const daySky=new T.Color(0xfffaff),nightSky=new T.Color(0x9baaff),caveSky=new T.Color(0x71caff)
const dayHaze=new T.Color(0xc4e1ff),darkHaze=new T.Color(0x595ba9),insideHaze=new T.Color(0x1268a5)
const midColor=new T.Color()
export class Weather {
  constructor(scene,panorama,tier){
    const low=tier==='low'
    this.night=0;this.cave=0
    this.scene=scene
    this.fog=scene.fog=new T.Fog(dayHaze,72,310)
    this.sky=new T.Mesh(new T.SphereGeometry(10,32,18),new T.ShaderMaterial({
      side:T.BackSide,depthWrite:false,
      vertexShader:skyVertex,fragmentShader:skyFragment,
      uniforms:{panorama:{value:panorama},night:{value:0},time:{value:0}},
    }))
    this.sky.frustumCulled=false;this.sky.renderOrder=-20
    this.flakes=snowflakes(low?510:930)
    this.hemi=new T.HemisphereLight(daySky,0x99abed,2.16)
    this.sun=new T.DirectionalLight(0xfff1d5,1.96)
    this.sun.castShadow=!low
    const sh=this.sun.shadow
    const extent=low?27:42
    sh.mapSize.setScalar(tier==='high'?1536:1024)
    Object.assign(sh.camera,{near:1,far:190,left:-extent,right:extent,top:extent,bottom:-extent})
    sh.camera.updateProjectionMatrix()
    sh.bias=-.00045;sh.normalBias=.044;sh.radius=1.7
    this.sun.position.copy(sunDir).multiplyScalar(90)
    this.lastAnchor=new T.Vector3(1e3,1e3,1e3)
    this.fill=new T.DirectionalLight(0xa0ccff,.59)
    this.fill.position.set(.48,.31,-.85)
    scene.add(this.sky,this.flakes,this.hemi,this.sun,this.sun.target,this.fill)
    // Lightweight vertex lighting for distant and instanced art. The snow surface
    // and the actual karts are physically shaded by V2's renderer and lights.
    this.tint={value:new T.Color(0xffffff)}
    this.mat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
    this.mat.onBeforeCompile=shader=>{
      shader.uniforms.snowTint=this.tint
      shader.vertexShader='uniform vec3 snowTint;\n'+shader.vertexShader.replace('#include <color_vertex>',`
        #include <color_vertex>
        vec3 n=normal;
        #ifdef USE_INSTANCING
          n=mat3(instanceMatrix)*n;
        #endif
        n=normalize(mat3(modelMatrix)*n);
        float sun=max(dot(n,normalize(vec3(-.35,.88,.48))),0.);
        float hemi=.36+.23*(n.y*.5+.5);
        vec3 light=vec3(.83,.94,1.22)*hemi + vec3(.76,.66,.58)*sun;
        vec3 glowy=step(.8,color.r)*step(.36,color.g)*(1.-step(.195,color.b))*vec3(.63,.35,.095);
        vColor.rgb=vColor.rgb*light*snowTint+glowy;`)
    }
  }
  update(camera,track,player,dt,time,night,instant=false){
    const d=track.meters(player.trackIndex)
    const zone=track.sectionById.get('cave')
    const cave=smooth(zone.d0-22,zone.d0+19,d)*(1-smooth(zone.d1-24,zone.d1+18,d))
    this.cave=instant?cave:damp(this.cave,cave,8,dt)
    this.night=instant?night:damp(this.night,night,.67,dt)
    const k=this.night,f=this.cave
    this.sky.position.copy(camera.position)
    this.sky.material.uniforms.time.value=time
    this.sky.material.uniforms.night.value=k
    this.flakes.visible=f<.99
    this.flakes.material.uniforms.time.value=time
    this.flakes.material.uniforms.density.value=(1-f)*(.77+k*.18)
    this.flakes.material.uniforms.size.value=Math.min(90,innerHeight*.09)
    this.fog.color.copy(dayHaze).lerp(darkHaze,k).lerp(insideHaze,f)
    this.fog.near=lerp(68,17,f)
    this.fog.far=lerp(306,133,f)
    this.hemi.color.copy(daySky).lerp(nightSky,k).lerp(caveSky,f)
    this.sun.intensity=(1.96-.72*k)*(1-.8*f)
    this.sun.color.set(0xfff1d5).lerp(midColor.set(0xc4e2ff),k)
    this.fill.intensity=.59+f*.64+k*.22
    this.tint.value.set(0xffffff).lerp(midColor.set(0x858bd1),k).lerp(midColor.set(0x73a7ec),f)
    const focus=player.position.clone().addScaledVector(player.forward,12)
    if(this.lastAnchor.distanceToSquared(focus)>9){
      this.lastAnchor.copy(focus)
      this.sun.target.position.copy(focus)
      this.sun.position.copy(focus).addScaledVector(sunDir,90)
    }
  }
}
