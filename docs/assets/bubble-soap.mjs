// The tank is one shell, with an animated waterline evaluated in object
// space. The whole soap trail is a fixed-size batch of camera-facing quads.
import * as T from '../ice/three.mjs'

function glassTank(geo){
  const mat=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{clock:{value:0},tilt:{value:0},pulse:{value:0}},
    vertexShader:`
      varying vec3 p,n,v;
      void main(){
        vec4 pos=modelViewMatrix*vec4(position,1.);
        p=position;
        n=normalMatrix*normal;
        v=-pos.xyz;
        gl_Position=projectionMatrix*pos;
      }`,
    fragmentShader:`
      varying vec3 p,n,v;
      uniform float clock,tilt,pulse;
      void main(){
        vec3 N=normalize(n);
        float f=1.-max(0.,dot(N,normalize(v)));
        float rim=smoothstep(.29,.92,f);
        float level=.134+tilt*p.x+.018*sin(9.*p.x+3.9*clock)+.012*sin(15.*p.z-5.*clock+p.x*7.);
        float h=p.y-level;
        float line=smoothstep(-.028,.03,h);
        vec3 water=mix(vec3(.014,.235,.55),vec3(.028,.85,1.),clamp(1.04+1.59*h,0.,1.));
        vec3 glass=mix(vec3(.12,.83,1.),vec3(.02,.48,.79),f);
        vec3 c=mix(water,glass,line);
        // Tiny pearlescent air pockets rising in the water.
        vec2 uv=vec2(p.x+p.z*.64,p.y)*7.;
        float seed=fract(sin(floor(uv.x)*22.6)*19.31);
        uv.y-=clock*(.59+seed*.83)+seed*2.7;
        vec2 b=fract(uv)-vec2(.5);
        float r=.125+.101*seed;
        float drop=1.-smoothstep(.0,.048,abs(length(b)-r));
        c+=vec3(.42,.88,.97)*(1.-line)*(.46*drop+.52*(1.-smoothstep(.02,.081,length(b-vec2(-.05,.06)))));
        float spec=pow(max(dot(N,normalize(vec3(-.44,.71,.59))),0.),34.);
        float band=1.-smoothstep(.009,.058,abs(N.y-.64+.085*N.x));
        float gleam=1.-smoothstep(.003,.027,abs(h));
        float shine=.69*rim+.43*band+spec+.75*gleam;
        c=mix(c,vec3(.9,1.,1.),min(1.,shine));
        c+=pulse*.095;
        gl_FragColor=vec4(c,min(1.,mix(.945,.46,line)+shine*.63));
        #include <colorspace_fragment>
      }`
  })
  const tank=new T.Mesh(geo,mat)
  tank.name='BubbleWater'
  tank.renderOrder=2
  tank.castShadow=false
  return tank
}

const maxBubbles=14
function soap(){
  const geo=new T.BufferGeometry(),verts=[],indices=[]
  for(let i=0;i<maxBubbles;i++){
    verts.push(-1,-1,0, 1,-1,0, 1,1,0, -1,1,0)
    const a=i*4
    indices.push(a,a+1,a+2,a,a+2,a+3)
  }
  const attr=n=>new T.BufferAttribute(new Float32Array(maxBubbles*4*n),n).setUsage(T.DynamicDrawUsage)
  // Keep the model-space bounding box independent of screen-facing corners.
  geo.setAttribute('position',new T.Float32BufferAttribute(new Float32Array(verts.length),3))
  geo.setAttribute('corner',new T.Float32BufferAttribute(verts,3))
  geo.setIndex(indices)
  geo.setAttribute('bubble',attr(4))
  geo.setAttribute('life',attr(2))
  const mat=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`
      attribute vec3 corner;
      attribute vec4 bubble;
      attribute vec2 life;
      varying vec2 p;
      varying vec2 timing;
      void main(){
        p=corner.xy;
        timing=life;
        vec4 ctr=modelViewMatrix*vec4(bubble.xyz,1.);
        ctr.xy+=corner.xy*bubble.w*length(modelViewMatrix[0].xyz);
        gl_Position=projectionMatrix*ctr;
      }`,
    fragmentShader:`
      varying vec2 p;
      varying vec2 timing;
      void main(){
        float r=length(p);
        if(r>1.)discard;
        float aa=min(.19,max(.014,fwidth(r)));
        float rim=smoothstep(.28,.92,r);
        vec3 rainbow=.512+.487*cos(vec3(0.,2.094,4.188)+timing.y+4.5*p.y+1.32*p.x+.9*sin(5.*r));
        vec3 color=mix(vec3(.41,.86,.99),rainbow,.19+.81*rim);
        float edge=1.-smoothstep(.0,.038+aa*.54,abs(.913-r));
        color*=1.-.56*smoothstep(.761,.982,r);
        float shine=1.-smoothstep(.09,.17+aa,length((p-vec2(-.355,.52))*vec2(.82,1.21)));
        shine+=1.-smoothstep(.02,.082+aa,length(p-vec2(-.111,.64)));
        shine+=.84*(1.-smoothstep(.024,.104+aa,length(p-vec2(.52,-.48))));
        float arc=(1.-smoothstep(.012,.088+aa,abs(.79-r)))*smoothstep(.54,.94,dot(p,vec2(-.64,.91)));
        color=mix(color,vec3(1.),clamp(shine+edge*.69+arc,0.,1.));
        float alpha=(.142+.746*rim+shine+arc+edge*.52);
        gl_FragColor=vec4(color,min(1.,alpha)*(1.-smoothstep(1.-aa,1.,r))*timing.x);
        #include <colorspace_fragment>
      }`
  })
  const mesh=new T.Mesh(geo,mat)
  mesh.name='SoapTrail'
  mesh.frustumCulled=false
  mesh.visible=false
  mesh.renderOrder=4
  return mesh
}

// Recycle all slots and use a deterministic sequence, independent of item
// drops, opponent logic and other race randomness.
export function bubbleKit(root,geometry){
  const tank=glassTank(geometry.clone()),trail=soap(),steering=root.getObjectByName('SteeringRing')
  root.getObjectByName('TankMount').add(tank)
  root.add(trail)
  const u=tank.material.uniforms,geo=trail.geometry,{bubble,life}=geo.attributes
  const drops=Array.from({length:maxBubbles},()=>({age:9,ttl:0}))
  let elapsed=0,clock=.17,sequence=0,burstTime=0,boosted=false,charging=false,turn=0
  function burst(){
    if(burstTime>.18)return
    clock=0;burstTime=.81
  }
  function spawn(speed,puff){
    const id=sequence++,d=drops[id%maxBubbles]
    const a=1+.67*Math.sin(4.43*id+3.75)
    d.age=0;d.ttl=puff?1.52:1.34
    d.x=((id%2)*2-1)*(.74+.48*a)
    d.v=(puff ? .65:.4)+.53*a
    d.travel=.63+speed*1.83+(puff ? .69:.11)
    d.radius=(puff ? .112:.085)+a*.065
    d.phase=id*2.4%6.28
  }
  function update(dt,{speed=0,steer=0,drift=false,boost=false,studio=false}={}){
    dt=Math.max(0,Math.min(.08,dt))
    elapsed+=dt
    const motion=Math.min(1,Math.abs(speed)/24)
    if(boost&&!boosted||drift&&!charging)burst()
    boosted=boost;charging=drift
    burstTime=Math.max(0,burstTime-dt)
    turn+=(steer-turn)*Math.min(1,dt*6)
    steering.rotation.z=turn*.64
    u.clock.value=elapsed
    u.tilt.value=turn*(.068+.121*motion)+.014*Math.sin(elapsed*2.6)
    u.pulse.value=burstTime
    clock-=dt
    if(clock<=0){
      const puff=burstTime>0
      spawn(motion,puff)
      clock=puff ? .076:studio ? .51:drift||boost ? .16:1.24-.88*motion
    }
    let count=0
    for(const d of drops){
      if(d.age>=d.ttl)continue
      const t=d.age+=dt,f=t/d.ttl
      const r=d.radius*Math.min(1,t*6+.17)
      const a=Math.min(1,Math.max(0,(1-f)*3.65))
      const x=d.x*t+.111*Math.sin(t*4.5+d.phase)*f-turn*t*.16
      const y=2.316+(d.v+.052*Math.cos(t*4+d.phase))*t
      const z=-1.272-d.travel*t
      for(let k=0;k<4;k++){
        bubble.setXYZW(count*4+k,x,y,z,r)
        life.setXY(count*4+k,a,d.phase+t*1.5)
      }
      count++
    }
    bubble.needsUpdate=life.needsUpdate=true
    geo.setDrawRange(0,count*6)
    trail.visible=count>0
  }
  return {update,burst,tank,trail,makeSpray:soap}
}
