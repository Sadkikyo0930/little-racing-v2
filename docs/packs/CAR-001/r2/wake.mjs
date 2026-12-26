// Aurora Shuttle • two nozzles / one transparent batch. No external maps.
// In model coordinates the nozzle locations are rig anchors, forward is +Z.
import * as T from '../../../ice/three.mjs'
export function lightDrive(model){
  const position=[],uv=[],meta=[],idx=[]
  // Different parts of this batch have different footprints. The jets follow
  // a 3D centreline; its cross section is resolved analytically in the shader.
  function strip(p,s,part,steps,seed=0){
    for(let i=0;i<=steps;i++){
      const a=position.length/3
      for(const dir of [-1,1]){
        position.push(p.x,p.y,p.z-.025)
        uv.push(i/steps,dir)
        meta.push(s,part,seed)
      }
      if(i<steps)idx.push(a,a+1,a+2,a+1,a+3,a+2)
    }
  }
  for(const [s,id] of [[1,'L'],[-1,'R']]){
    const p=model.getObjectByName('Nozzle_'+id).position
    strip(p,s,0,1) // diffuse spill below the outlet
    strip(p,s,1,1) // heated nozzle
    strip(p,s,2,32)
    strip(p,s,3,1) // lens glow
    for(let i=0;i<9;i++)strip(p,s,4,1,(i+.31)/9)
  }
  const geometry=new T.BufferGeometry()
  for(const [name,array,size] of [['position',position,3],['meta',meta,3],['uv',uv,2]])
    geometry.setAttribute(name,new T.Float32BufferAttribute(array,size))
  geometry.setIndex(idx)
  const uniforms={clock:{value:0},drive:{value:0},charge:{value:0},burst:{value:0},lean:{value:0},road:{value:1}}
  const material=new T.ShaderMaterial({
    uniforms,transparent:true,toneMapped:false,depthWrite:false,side:T.DoubleSide,
    vertexShader:`
      attribute vec3 meta;
      uniform float drive,burst,charge,lean,clock,road;
      varying vec4 sampleAt;
      varying vec3 motion;
      void main(){
        float side=meta.x,part=meta.y,k=meta.z;
        float a=uv.x,v=uv.y;
        float f=clock*6.2831853;
        float push=max(.68*charge,burst);
        float energy=clamp(drive*1.27+push,0.,1.);
        float phase=f*1.25+side*1.9;
        float power=.38+.62*drive;
        float len=(.21+1.05*drive+.46*charge+1.17*burst)*(1.+.032*sin(phase*1.6)+.025*sin(phase*2.4));
        vec3 axis=vec3(side*(.058+.052*push)+.14*lean,-.057,-1.);
        vec2 q=vec2(a*2.-1.,v);
        vec4 p=modelViewMatrix*vec4(position,1.);
        float scale=length(modelViewMatrix[0].xyz);
        vec3 line=mat3(modelViewMatrix)*axis;
        vec3 ray=normalize(-p.xyz);
        vec3 lateral=cross(ray,line);
        float tilt=length(lateral)/scale;
        lateral=tilt>.001 ? normalize(lateral) : vec3(1.,0.,0.);
        motion=vec3(side,tilt,k);
        float alpha=energy;
        if(part<.5){
          p+=modelViewMatrix*vec4(vec3(q.y*.68,-position.y+.048,.26-(.28+.52*len)*a*2.),0.);
          alpha*=road*(.38+.5*push);
        }else if(part<1.5){
          p+=modelViewMatrix*vec4(q*.412,0.,0.);
        }else if(part<2.5){
          float u=a;
          float w=u*u;
          vec3 centre=axis*len*u;
          centre.x+=lean*w*len*.124;
          centre.xy+=w*.03*vec2(sin(13.*u-phase),cos(10.*u-phase*1.6));
          p+=modelViewMatrix*vec4(centre,0.);
          p.xyz+=lateral*(v*.49*scale*(1.+push*.21));
          q.x=u;
          alpha*=smoothstep(.015,.18,tilt);
        }else if(part<3.5){
          p.xyz+=scale*vec3(q*.62,0.);
          alpha*=smoothstep(-.12,.56,dot(ray,normalize(line)));
        }else{
          float t=fract(clock*(1.+floor(k*4.)*.25)+k*4.7+side*.13);
          float angle=k*23.+side*1.6+.39*sin(phase);
          vec3 c=axis*len*(.12+t*1.06);
          c.xy+=vec2(cos(angle),sin(angle))*(.19+.32*t);
          c.x+=lean*len*.11*t*t;
          p+=modelViewMatrix*vec4(c,0.);
          float size=(.043+.027*k)*(.66+.45*push);
          p.xyz+=scale*size*(lateral*q.x*.65+normalize(line)*q.y*2.45);
          alpha*=sin(t*3.141593)*(.15+.85*push)*power*(1.-smoothstep(.7,1.,t));
          motion.y=t;
        }
        sampleAt=vec4(q,part,alpha);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec4 sampleAt;
      varying vec3 motion;
      uniform float drive,burst,charge,clock;
      float bell(float z){return exp2(-z*z);}
      void main(){
        float part=sampleAt.z,side=motion.x;
        vec2 q=sampleAt.xy;
        float u=q.x,v=q.y;
        float t=6.2831853*clock;
        float wave=u*14.-t*2.+side*2.;
        float amp=max(.75*charge,burst);
        vec3 cyan=vec3(.015,.99,1.),white=vec3(.99,1.,1.);
        vec3 royal=vec3(.16,.24,1.),violet=vec3(.65,.14,1.);
        float opacity;
        vec3 rgb;
        if(part<.5){
          opacity=.58*bell(2.36*(u+.32))*bell(v*1.7)*(1.-smoothstep(.66,1.,length(q)));
          rgb=mix(royal,cyan,.79*bell(2.*v));
        }else if(part<1.5){
          float r=length(q);
          float circle=bell((r-.742)*14.);
          opacity=.96*(1.-smoothstep(.37,.67,r))+.87*circle*amp;
          rgb=mix(royal,cyan,1.-smoothstep(.32,.7,r));
          rgb=mix(rgb,white,1.-smoothstep(.24,.53,r));
          rgb=mix(rgb,mix(violet,white,.64*burst),circle);
        }else if(part<2.5){
          float tail=1.-u;
          float wobble=sin(wave)+.39*sin(wave*2.5);
          float center=abs(v);
          float lane=amp*.16+.84;
          float grain=sin(31.*u-2.25*t+3.*v+side);
          float glow,core,edge,shine;
          // Blue compression cells, tapering into a violet ion envelope.
          float band=cos(16.2*u-1.25+.22*sin(wave));
          float w=.455*pow(max(tail,.0001),.58)*(.99+.078*band+.041*wobble);
          float r=center/(w+.012);
          glow=bell(1.21*r);
          core=bell(2.24*r)*(.78-.65*u+.069*band);
          float cell=abs(fract(2.55*u+.40)-.5);
          shine=1.-smoothstep(.035,.45,cell+.47*r);
          edge=bell((r-.77)*4.)*(.14+.10*grain);
          rgb=mix(royal,violet,smoothstep(.37,.93,u));
          rgb=mix(rgb,cyan,clamp(glow*1.27+.056*band-.81*u,0.,1.));
          rgb+=edge*vec3(.04,.29,.19);
          rgb=mix(rgb,white,clamp(1.2*core+shine*(.72-.26*u),0.,1.));
          opacity=(1.-smoothstep(.67,1.,u))*(.25*bell(v*1.75)+1.12*glow+edge);
          opacity=min(1.,opacity)*lane;
          opacity*=smoothstep(0.,.039,u)*(1.-smoothstep(.74,1.,center));
        }else if(part<3.5){
          float r=length(q);
          float shine=bell(9.*v)*bell(1.9*u);
          opacity=(.58*bell(2.9*r)+.13*bell(1.66*r)+.21*shine)*(1.-smoothstep(.74,1.,r));
          rgb=mix(vec3(.05,.77,1.),white,clamp(shine+bell(5.*r),0.,1.));
        }else{
          float r=length(q);
          opacity=bell(r*2.5);
          rgb=mix(cyan,vec3(.6,.54,1.),motion.y);
        }
        rgb=clamp(rgb,0.,1.);
        gl_FragColor=vec4(rgb*rgb,clamp(opacity*sampleAt.w,0.,1.));
        #include <colorspace_fragment>
      }`
  })
  material.forceSinglePass=true
  const jets=new T.Mesh(geometry,material)
  jets.name='AuroraWake'
  jets.frustumCulled=false
  jets.castShadow=false
  jets.renderOrder=2
  jets.visible=false
  model.add(jets)
  const ease=(from,to,rate,sec)=>from+(to-from)*(1-Math.exp(-sec*rate))
  let lastSpeed=0
  return function update(kart,dt){
    const {clock,drive,burst,charge,lean,road}=uniforms
    const sec=Math.min(.08,dt)
    const speed=Math.max(0,kart.speed)
    const disabled=kart.spinTime>0||kart.stunTime>0||kart.respawnTimer>0
    const up=kart.boostTime>0&&!disabled&&speed>1
    const slide=kart.drifting&&!disabled&&speed>2
    clock.value=(clock.value+sec)%64
    const brake=(!slide&&!up&&(kart._brakeHeld||lastSpeed-speed>sec*2))
    const run=disabled?0:Math.min(1,Math.max(0,(speed-.7)/12))*(brake?.27:1)
    lastSpeed=speed
    drive.value=ease(drive.value,run,run<drive.value?13:9,sec)
    charge.value=ease(charge.value,slide?Math.min(1,.22+(kart.driftCharge||0)*1.5):0,slide?8:14,sec)
    burst.value=ease(burst.value,up?1:0,up?25:6.8,sec)
    lean.value=ease(lean.value,kart.steerVisual||0,9,sec)
    road.value=kart.grounded===false?0:1
    jets.visible=drive.value+charge.value+burst.value>.02
  }
}
