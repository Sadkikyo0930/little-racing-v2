// AGO-WB-REAL-001 FX-LAB-04 — independent dynamic exhaust-flame laboratory.
// Three genuinely different rendering techniques, switchable on one phone page.
// Simulation only: real iPhone/Safari not measured. No production requests.
import * as T from './assets/vendor/three.module.js';
import {t as GLTFLoader} from './assets/GLTFLoader-BaXP2m-J.js';

const $=id=>document.getElementById(id);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const OUTLETS={
  'tiger-kart':{x:.49,y:.58,z:-1.325,radius:.17,scale:3.07,hot:[1,.92,.62],main:[1,.30,.02],edge:[.92,.09,.003],name:'虎啸流星'},
  'monster-truck':{x:.65,y:.89,z:-1.248,radius:.215,scale:3.28,hot:[.80,.97,1],main:[.02,.52,1],edge:[.02,.13,.90],name:'雷霆巨兽'},
};
const cloudRequests=[];
const nativeFetch=window.fetch?window.fetch.bind(window):null;
if(nativeFetch)window.fetch=function(input,options){try{const u=new URL(typeof input==='string'?input:input.url,location.href);if(u.origin!==location.origin)cloudRequests.push(u.origin+u.pathname);}catch(e){}return nativeFetch(input,options);};

const canvas=$('scene');
const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'default'});
renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
const scene=new T.Scene();scene.background=new T.Color(0x12233b);scene.fog=new T.Fog(0x12233b,26,70);
const camera=new T.PerspectiveCamera(58,1,.1,200);
scene.add(new T.AmbientLight(0xbfd4f0,1.55));
const key=new T.DirectionalLight(0xfff2d6,2.05);key.position.set(4,8,6);scene.add(key);
const rim=new T.DirectionalLight(0x8fc4ff,.95);rim.position.set(-5,4,-7);scene.add(rim);
const grid=new T.GridHelper(60,60,0x39608f,0x24406a);grid.position.y=-.02;scene.add(grid);

const loader=new GLTFLoader();
let carGroup=null,carId='tiger-kart';
async function loadCar(id){
  const cfg=OUTLETS[id];
  const gltf=await loader.loadAsync(new URL('./assets/karts/'+id+'-final.glb',import.meta.url).href);
  gltf.scene.scale.setScalar(cfg.scale);
  const g=new T.Group();g.add(gltf.scene);
  if(carGroup)scene.remove(carGroup);
  carGroup=g;scene.add(g);
  for(const s of schemes)s.setCar(id);
}

// ---- shared cross-plane flame geometry (positions carry t, v, axis) ----
function flameGeometry(seg=18){
  const pos=[],uv=[],idx=[];
  for(const axis of [0,1]){
    const base=pos.length/3;
    for(let i=0;i<=seg;i++){
      const t=i/seg;
      for(const s of [-1,1]){
        const v=s*.5;
        pos.push(t,v,axis);uv.push(t,v+.5);
      }
    }
    for(let i=0;i<seg;i++){
      const j=base+2*i;idx.push(j,j+1,j+2,j+1,j+3,j+2);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex(idx);
  return g;
}
const GEOM=flameGeometry();

const flameVert=`
uniform vec3 mount;uniform float uLen,uWid;
varying vec2 vUv;
void main(){
  float t=position.x,v=position.y,ax=position.z;
  vUv=uv;
  vec3 p=mount+vec3(ax<.5?0.0:v*uWid,ax<.5?v*uWid:0.0,-t*uLen);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
}`;

function makeFlipbookTexture(){
  const cell=128,dim=cell*4,c=document.createElement('canvas');c.width=c.height=dim;
  const ctx=c.getContext('2d');
  let seed=7;const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;};
  for(let f=0;f<16;f++){
    const ox=(f%4)*cell,oy=(3-Math.floor(f/4))*cell;
    ctx.save();ctx.translate(ox,oy);
    ctx.clearRect(0,0,cell,cell);
    const sway=(rnd()-.5)*16, h=cell*(.62+rnd()*.32);
    for(let layer=0;layer<5;layer++){
      const k=layer/4,y=cell-h*(1-k*.42),w=(cell*(.30-k*.13))*(.86+rnd()*.22);
      const g=ctx.createRadialGradient(cell/2+sway*k,y,1,cell/2+sway*k,y,w);
      const a=[.98,.72,.46,.27,.12][layer];
      g.addColorStop(0,'rgba(255,246,214,'+a+')');
      g.addColorStop(.35,'rgba(255,168,54,'+(a*.86)+')');
      g.addColorStop(.72,'rgba(224,66,10,'+(a*.5)+')');
      g.addColorStop(1,'rgba(120,18,2,0)');
      ctx.fillStyle=g;ctx.beginPath();
      ctx.ellipse(cell/2+sway*k,y,w,w*(1.05+k*.35),0,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
  }
  const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.needsUpdate=true;
  return tex;
}
const FLIPBOOK=makeFlipbookTexture();

function makeParticleTexture(){
  const c=document.createElement('canvas');c.width=c.height=64;const ctx=c.getContext('2d');
  const g=ctx.createRadialGradient(32,32,1,32,32,31);
  g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.35,'rgba(255,230,180,.8)');g.addColorStop(1,'rgba(255,160,60,0)');
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64);
  const tex=new T.CanvasTexture(c);tex.needsUpdate=true;return tex;
}
const PARTICLE_TEX=makeParticleTexture();

const pointVert=`
attribute float aSize;attribute vec3 aColor;varying vec3 vColor;
void main(){vColor=aColor;vec4 mv=modelViewMatrix*vec4(position,1.0);
 gl_PointSize=aSize*(280.0/max(1.0,-mv.z));gl_Position=projectionMatrix*mv;}`;
const pointFrag=`
uniform sampler2D map;varying vec3 vColor;
void main(){vec4 t=texture2D(map,gl_PointCoord);gl_FragColor=vec4(vColor,t.a);}`;

// ---- Phase state machine shared by all three schemes ----
let phase='sustain',phaseT=10;
const envelope=()=>{
  if(phase==='ignite')return clamp(phaseT/.28,0,1);
  if(phase==='stop')return 1-clamp(phaseT/.95,0,1);
  return 1;
};
const params={length:1.35,width:1,intensity:1};
let demo=null;

class FlipbookScheme{
  constructor(){
    this.name='A';this.root=new T.Group();scene.add(this.root);
    this.mats=[];this.meshes=[];this.frame=0;
    for(const side of [-1,1]){
      const mat=new T.ShaderMaterial({
        vertexShader:flameVert,
        fragmentShader:`
          uniform sampler2D atlas;uniform float uFrame,uEnv,uInt;uniform vec3 hot,mainCol;
          varying vec2 vUv;
          void main(){
            float fr=floor(mod(uFrame,16.0));
            vec2 a=(vUv+vec2(mod(fr,4.0),3.0-floor(fr/4.0)))/4.0;
            vec4 tex=texture2D(atlas,a);
            float tip=1.0-smoothstep(.52,1.0,vUv.x);
            float edge=1.0-smoothstep(.18,.5,abs(vUv.y-.5));
            vec3 col=mix(mainCol,hot,clamp(tex.r*.72,0.0,1.0));
            gl_FragColor=vec4(col,tex.a*tip*edge*uEnv*uInt);
          }`,
        uniforms:{mount:{value:[0,0,0]},uLen:{value:1},uWid:{value:1},uFrame:{value:0},uEnv:{value:1},uInt:{value:1},
          atlas:{value:FLIPBOOK},hot:{value:[1,.92,.62]},mainCol:{value:[1,.30,.02]}},
        transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,forceSinglePass:true,toneMapped:false,
      });
      const mesh=new T.Mesh(GEOM,mat);mesh.frustumCulled=false;mesh.renderOrder=24;
      this.root.add(mesh);this.mats.push(mat);this.meshes.push(mesh);this.side=side;
    }
  }
  setCar(id){const c=OUTLETS[id];for(const m of this.mats){m.uniforms.mount.value=[c.x*this.sideFor(m),c.y,c.z];m.uniforms.hot.value=c.hot;m.uniforms.mainCol.value=c.main;}}
  sideFor(mat){return this.mats.indexOf(mat)===0?-1:1;}
  update(dt,env,time){
    this.frame=(this.frame+dt*(8+env*14)*params.intensity)%16;
    const c=OUTLETS[carId];
    this.mats.forEach((m,i)=>{
      const side=i===0?-1:1;
      m.uniforms.mount.value=[c.x*side,c.y,c.z];
      m.uniforms.uLen.value=params.length*(.30+env*1.15);
      m.uniforms.uWid.value=c.radius*params.width*(2.4+env*2.6);
      m.uniforms.uFrame.value=this.frame+(i*3);
      m.uniforms.uEnv.value=env;m.uniforms.uInt.value=params.intensity;
    });
  }
  setVisible(v){this.root.visible=v;}
}

class ParticleScheme{
  constructor(){
    this.name='B';this.root=new T.Group();scene.add(this.root);
    this.systems=[];this.count=190;
    for(const side of [-1,1]){
      const n=this.count,pos=new Float32Array(n*3),size=new Float32Array(n),col=new Float32Array(n*3);
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.BufferAttribute(pos,3));
      g.setAttribute('aSize',new T.BufferAttribute(size,1));
      g.setAttribute('aColor',new T.BufferAttribute(col,3));
      const mat=new T.ShaderMaterial({vertexShader:pointVert,fragmentShader:pointFrag,
        uniforms:{map:{value:PARTICLE_TEX}},transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false});
      const pts=new T.Points(g,mat);pts.frustumCulled=false;pts.renderOrder=25;
      this.root.add(pts);
      const P=[];for(let i=0;i<n;i++)P.push({life:0,max:1,p:[0,0,0],v:[0,0,0],s:0});
      this.systems.push({side,g,P,size,col,spawn:0});
    }
  }
  setCar(){}
  respawn(p,sys,c,env){
    const a=Math.random()*Math.PI*2,r=Math.random()*c.radius*.8;
    p.p=[c.x*sys.side+Math.cos(a)*r,c.y+Math.sin(a)*r,c.z];
    const sp=(1.6+Math.random()*2.4)*params.length*(.35+env*.75);
    p.v=[(Math.random()-.5)*.55,(Math.random()-.35)*.5,-sp];
    p.max=.28+Math.random()*.52*(.5+env*.7);p.life=p.max;
    p.s=(.085+Math.random()*.085)*params.width*(.6+env*.5);
  }
  update(dt,env,time){
    const c=OUTLETS[carId],emitting=env>.02;
    for(const sys of this.systems){
      const pos=sys.g.attributes.position.array,col=sys.col,sz=sys.size;
      sys.spawn+=dt*(emitting?params.intensity*108*env:0);
      let budget=Math.floor(sys.spawn);sys.spawn-=budget;
      for(let i=0;i<this.count;i++){
        const p=sys.P[i];
        if(p.life<=0){
          if(budget>0){this.respawn(p,sys,c,env);budget--;}
          else{sz[i]=0;continue;}
        }
        p.life-=dt;
        if(p.life<=0){sz[i]=0;continue;}
        p.v[1]+=.34*dt;p.v[0]*=.985;p.v[2]*=.992;
        p.p[0]+=p.v[0]*dt;p.p[1]+=p.v[1]*dt;p.p[2]+=p.v[2]*dt;
        const k=clamp(p.life/p.max,0,1);
        pos[i*3]=p.p[0];pos[i*3+1]=p.p[1];pos[i*3+2]=p.p[2];
        sz[i]=p.s*(.28+.72*k);
        const hot=c.hot,main=c.main;
        col[i*3]=main[0]+(hot[0]-main[0])*k;
        col[i*3+1]=main[1]+(hot[1]-main[1])*k;
        col[i*3+2]=main[2]+(hot[2]-main[2])*k;
      }
      sys.g.attributes.position.needsUpdate=true;
      sys.g.attributes.aSize.needsUpdate=true;
      sys.g.attributes.aColor.needsUpdate=true;
    }
  }
  setVisible(v){this.root.visible=v;}
}

class ShaderScheme{
  constructor(){
    this.name='C';this.root=new T.Group();scene.add(this.root);
    this.mats=[];
    for(const side of [-1,1]){
      const mat=new T.ShaderMaterial({
        vertexShader:flameVert,
        fragmentShader:`
          uniform float uTime,uEnv,uInt;uniform vec3 hot,mainCol,edgeCol;
          varying vec2 vUv;
          float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
          float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
            return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
          float fbm(vec2 p){float v=0.0,a=.5;for(int k=0;k<4;k++){v+=a*n(p);p*=2.02;a*=.5;}return v;}
          void main(){
            float t=vUv.x,v=vUv.y-.5;
            float turb=fbm(vec2(t*5.0-uTime*2.4,v*4.0+sin(t*7.0-uTime*3.4)*.6));
            float width=.16+.30*t*(.6+.7*turb);
            float body=1.0-smoothstep(0.0,width,abs(v));
            float core=1.0-smoothstep(0.0,width*.32,abs(v));
            float flick=.74+.26*sin(t*15.0-uTime*10.0+turb*5.0);
            float fade=1.0-smoothstep(.48,1.0,t);
            vec3 col=mix(edgeCol,mainCol,clamp(body*.85+turb*.25,0.0,1.0));
            col=mix(col,hot,clamp(core*.62*flick+turb*.12,0.0,1.0));
            gl_FragColor=vec4(col,body*flick*fade*uEnv*uInt);
          }`,
        uniforms:{mount:{value:[0,0,0]},uLen:{value:1},uWid:{value:1},uTime:{value:0},uEnv:{value:1},uInt:{value:1},
          hot:{value:[1,.92,.62]},mainCol:{value:[1,.30,.02]},edgeCol:{value:[.92,.09,.003]}},
        transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,forceSinglePass:true,toneMapped:false,
      });
      const mesh=new T.Mesh(GEOM,mat);mesh.frustumCulled=false;mesh.renderOrder=26;
      this.root.add(mesh);this.mats.push(mat);
    }
    // sparse spark particles layered on the shader flame
    const n=56,pos=new Float32Array(n*3),size=new Float32Array(n),col=new Float32Array(n*3);
    const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(pos,3));
    g.setAttribute('aSize',new T.BufferAttribute(size,1));g.setAttribute('aColor',new T.BufferAttribute(col,3));
    const mat=new T.ShaderMaterial({vertexShader:pointVert,fragmentShader:pointFrag,
      uniforms:{map:{value:PARTICLE_TEX}},transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false});
    const pts=new T.Points(g,mat);pts.frustumCulled=false;pts.renderOrder=27;this.root.add(pts);
    this.spark={g,P:Array.from({length:n},()=>({life:0,max:1,p:[0,0,0],v:[0,0,0],s:0})),size,col,spawn:0,n};
  }
  setCar(){}
  update(dt,env,time){
    const c=OUTLETS[carId];
    this.mats.forEach((m,i)=>{
      const side=i===0?-1:1;
      m.uniforms.mount.value=[c.x*side,c.y,c.z];
      m.uniforms.uLen.value=params.length*(.22+env*.95);
      m.uniforms.uWid.value=c.radius*params.width*(.75+env*.7);
      m.uniforms.uTime.value=time;m.uniforms.uEnv.value=env;m.uniforms.uInt.value=params.intensity;
      m.uniforms.hot.value=c.hot;m.uniforms.mainCol.value=c.main;m.uniforms.edgeCol.value=c.edge;
    });
    const spk=this.spark;spk.spawn+=dt*(env>.02?params.intensity*16*env:0);
    let budget=Math.floor(spk.spawn);spk.spawn-=budget;
    const pos=spk.g.attributes.position.array;
    for(let i=0;i<spk.n;i++){
      const p=spk.P[i];
      if(p.life<=0){if(budget>0){const side=i%2?-1:1,a=Math.random()*6.28,r=Math.random()*c.radius*.7;
        p.p=[c.x*side+Math.cos(a)*r,c.y+Math.sin(a)*r,c.z];p.v=[(Math.random()-.5)*.4,(Math.random()-.25)*.4,-(1.2+Math.random()*2.2)*params.length];
        p.max=.3+Math.random()*.5;p.life=p.max;p.s=.05+Math.random()*.05;budget--;}else{spk.size[i]=0;continue;}}
      p.life-=dt;if(p.life<=0){spk.size[i]=0;continue;}
      p.v[1]+=.3*dt;p.p[0]+=p.v[0]*dt;p.p[1]+=p.v[1]*dt;p.p[2]+=p.v[2]*dt;
      const k=clamp(p.life/p.max,0,1);
      pos[i*3]=p.p[0];pos[i*3+1]=p.p[1];pos[i*3+2]=p.p[2];spk.size[i]=p.s*k;
      spk.col[i*3]=c.main[0]+(c.hot[0]-c.main[0])*k;
      spk.col[i*3+1]=c.main[1]+(c.hot[1]-c.main[1])*k;
      spk.col[i*3+2]=c.main[2]+(c.hot[2]-c.main[2])*k;
    }
    spk.g.attributes.position.needsUpdate=true;spk.g.attributes.aSize.needsUpdate=true;spk.g.attributes.aColor.needsUpdate=true;
  }
  setVisible(v){this.root.visible=v;}
}

const schemes=[new FlipbookScheme(),new ParticleScheme(),new ShaderScheme()];
let active=2;
schemes.forEach((s,i)=>s.setVisible(i===active));

const ANGLES={
  chase:{pos:[0,2.15,-6.4],look:[0,.62,-1.2]},
  side:{pos:[5.2,1.5,-1.6],look:[0,.6,-1.2]},
  close:{pos:[1.05,1.0,-3.05],look:[0,.62,-1.35]},
  high:{pos:[2.6,4.2,-4.6],look:[0,.55,-1.3]},
};
let angle='chase';
function setAngle(a){angle=ANGLES[a]?a:'chase';const v=ANGLES[angle];camera.position.set(...v.pos);camera.lookAt(...v.look);}
setAngle('chase');

function setScheme(i){active=(i+schemes.length)%schemes.length;schemes.forEach((s,k)=>s.setVisible(k===active));
  document.querySelectorAll('[data-scheme]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.scheme)===active)));
  $('schemeName').textContent=({0:'A 动态纹理 / 翻页火焰',1:'B 轻量粒子喷射',2:'C 动态 Shader 火焰 + 少量粒子'})[active];}
function setPhase(p){phase=p;phaseT=0;document.querySelectorAll('[data-phase]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.phase===p)));}
function runDemo(){demo={t:0,step:0};setPhase('ignite');}

document.querySelectorAll('[data-scheme]').forEach(b=>b.onclick=()=>setScheme(Number(b.dataset.scheme)));
document.querySelectorAll('[data-phase]').forEach(b=>b.onclick=()=>{demo=null;setPhase(b.dataset.phase);});
document.querySelectorAll('[data-angle]').forEach(b=>b.onclick=()=>{setAngle(b.dataset.angle);document.querySelectorAll('[data-angle]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.angle===angle)));});
document.querySelectorAll('[data-car]').forEach(b=>b.onclick=async()=>{carId=b.dataset.car;await loadCar(carId);document.querySelectorAll('[data-car]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.car===carId)));});
$('demo').onclick=runDemo;
for(const key of ['length','width','intensity']){
  const el=$('rng-'+key);el.oninput=()=>{params[key]=Number(el.value)/100;$('val-'+key).textContent=(Number(el.value)/100).toFixed(2);};
}

const fpsSamples=[];let last=performance.now(),fps=0,frameMs=0,drawCalls=0,triangles=0;
function size(){renderer.setSize(innerWidth,innerHeight,false);camera.aspect=innerWidth/Math.max(1,innerHeight);camera.updateProjectionMatrix();}
addEventListener('resize',size);size();

function frame(now){
  const dt=Math.min(.05,(now-last)/1000);last=now;phaseT+=dt;
  if(demo){demo.t+=dt;
    if(demo.step===0&&demo.t>1.15){demo.step=1;setPhase('sustain');}
    else if(demo.step===1&&demo.t>3.4){demo.step=2;setPhase('stop');}
    else if(demo.step===2&&demo.t>5.0){demo=null;}
  }
  const env=envelope();
  schemes[active].update(dt,env,now/1000);
  renderer.render(scene,camera);
  fpsSamples.push(dt);if(fpsSamples.length>90)fpsSamples.shift();
  if(fpsSamples.length){const avg=fpsSamples.reduce((a,b)=>a+b,0)/fpsSamples.length;fps=avg>0?1/avg:0;frameMs=avg*1000;}
  drawCalls=renderer.info.render.calls;triangles=renderer.info.render.triangles;
  $('perf').textContent='FPS '+fps.toFixed(1)+' · 帧耗 '+frameMs.toFixed(1)+'ms · 样本 '+fpsSamples.length+' · draw '+drawCalls+' · tri '+triangles;
  requestAnimationFrame(frame);
}

window.__fxLab=()=>({
  ready:!!carId,scheme:schemes[active].name,phase,phaseT:+phaseT.toFixed(2),angle,car:carId,
  params:{...params},importMode:'SIMULATION — software/WebGL, real iPhone/Safari NOT measured',
  perf:{fps:+fps.toFixed(2),frameMs:+frameMs.toFixed(2),sampleCount:fpsSamples.length,drawCalls,triangles},
  cloudRequests:[...cloudRequests],outlet:OUTLETS[carId],
  schemeStats:{A:{frames:16,meshes:2},B:{particles:2*190,systems:2},C:{meshes:2,sparks:56}},
});
window.__fxLabSet={scheme:setScheme,phase:setPhase,angle:setAngle,demo:runDemo};

loadCar('tiger-kart').then(()=>{$('status').textContent='就绪 · 双车 GLB 与喷口比例已加载';requestAnimationFrame(frame);})
  .catch(e=>{$('status').textContent='加载失败：'+e.message;console.error(e);});
