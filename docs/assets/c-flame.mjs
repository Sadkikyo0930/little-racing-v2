// AGO-WB-REAL-001 FX-INTEGRATE-05 — reusable C-scheme exhaust flame component.
// Extracted from the accepted fx-lab.mjs C scheme (GLSL fbm noise flame + sparse sparks).
// Locked to the boss-selected parameters: length 1.0, width 2.0 (slider max), intensity 1.8 (slider max).
// Two-car identity colours preserved (tiger warm gold / monster blue-white). No production requests.
import {
  G as Group, bt as Mesh, Bn as ShaderMaterial, d as BufferGeometry,
  z as Float32BufferAttribute, Rt as Points, p as CanvasTexture,
  It as PlaneGeometry, u as BufferAttribute,
} from './BufferGeometryUtils-B1nfbDRm.js';

// Numeric constants match THREE.AdditiveBlending / THREE.DoubleSide in this
// pre-bundled three.js chunk, which inlines (rather than exports) them.
const T = {
  Group, Mesh, ShaderMaterial, BufferGeometry, Float32BufferAttribute,
  Points, CanvasTexture, PlaneGeometry, BufferAttribute,
  AdditiveBlending: 2,
  DoubleSide: 2,
};

// Lab slider ranges: length 30..240 -> 0.30..2.40; width 40..200 -> 0.40..2.00; intensity 20..180 -> 0.20..1.80.
// Boss selection (FX-INTEGRATE-05 / 7301663459): intensity + width maxed, length ~1.0 (not max).
export const SELECTED_PARAMS = Object.freeze({length:1.0, width:2.0, intensity:1.8});

const OUTLETS=Object.freeze({
  'tiger-kart':Object.freeze({x:.49,y:.58,z:-1.325,radius:.17,hot:[1,.92,.62],main:[1,.30,.02],edge:[.92,.09,.003],name:'虎啸流星'}),
  'monster-truck':Object.freeze({x:.65,y:.89,z:-1.248,radius:.215,hot:[.80,.97,1],main:[.02,.52,1],edge:[.02,.13,.90],name:'雷霆巨兽'}),
});

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

// Cross-plane flame geometry: vertex position carries (t, v, axis).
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
// Single billboard plane (uv 0..1) for straight-down-the-exhaust (chase) visibility.
const GEOM_BILL=new T.PlaneGeometry(1,1);

const flameVert=`
uniform vec3 mount;uniform float uLen,uWid;
varying vec2 vUv;
void main(){
  float t=position.x,v=position.y,ax=position.z;
  vUv=uv;
  vec3 p=mount+vec3(ax<.5?0.0:v*uWid,ax<.5?v*uWid:0.0,-t*uLen);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
}`;
// View-space billboard variant: width expands along camera-right (view x).
// Combined with the cross-planes above, the flame stays visible both side-on and
// straight down the exhaust axis (the default chase camera), with identical fbm look.
const flameVertBillboard=`
uniform vec3 mount;uniform float uLen,uWid;
varying vec2 vUv;
void main(){
  float t=position.x,v=position.y;
  vUv=uv;
  vec3 p=mount+vec3(0.0,0.0,-t*uLen);
  vec4 mv=modelViewMatrix*vec4(p,1.0);
  mv.x+=v*uWid*2.0;
  gl_Position=projectionMatrix*mv;
}`;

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

// Vertex-free GLSL noise flame (identical to accepted fx-lab C scheme).
const flameFrag=`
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
  }`;

/**
 * Create the reusable C-scheme flame. Mount the returned `root` on the vehicle
 * body group so it follows world transforms; outlet coordinates are body-local
 * (verified identical to rear-effects.mjs rearOutlets).
 */
export function createCFlame({params=SELECTED_PARAMS}={}){
  const P={...SELECTED_PARAMS,...params};
  const root=new T.Group();root.name='CFlameIntegrated';root.renderOrder=26;
  const mats=[]; // entries: {uniforms, side} — cross-plane and billboard share uniforms per outlet.
  const materials=[]; // real ShaderMaterials for disposal
  for(const side of [-1,1]){
    const uniforms={mount:{value:[0,0,0]},uLen:{value:1},uWid:{value:1},uTime:{value:0},uEnv:{value:1},uInt:{value:1},
      hot:{value:[1,.92,.62]},mainCol:{value:[1,.30,.02]},edgeCol:{value:[.92,.09,.003]}};
    const common={fragmentShader:flameFrag,uniforms,
      transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,forceSinglePass:true,toneMapped:false};
    // Cross-planes: best at side/oblique angles (as validated in fx-lab).
    const matCross=new T.ShaderMaterial({...common,vertexShader:flameVert});
    const meshCross=new T.Mesh(GEOM,matCross);meshCross.frustumCulled=false;meshCross.renderOrder=26;meshCross.userData.side=side;
    root.add(meshCross);materials.push(matCross);
    // Billboard: keeps the same fbm flame visible straight down the chase axis.
    const matBill=new T.ShaderMaterial({...common,vertexShader:flameVertBillboard});
    const meshBill=new T.Mesh(GEOM_BILL,matBill);meshBill.frustumCulled=false;meshBill.renderOrder=26;meshBill.userData.side=side;
    root.add(meshBill);materials.push(matBill);
    mats.push({uniforms,side});mats.push({uniforms,side}); // two renderers share one uniform block
  }
  const n=56,pos=new Float32Array(n*3),size=new Float32Array(n),col=new Float32Array(n*3);
  const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(pos,3));
  g.setAttribute('aSize',new T.BufferAttribute(size,1));g.setAttribute('aColor',new T.BufferAttribute(col,3));
  const sparkMat=new T.ShaderMaterial({vertexShader:pointVert,fragmentShader:pointFrag,
    uniforms:{map:{value:PARTICLE_TEX}},transparent:true,depthWrite:false,blending:T.AdditiveBlending,toneMapped:false});
  const pts=new T.Points(g,sparkMat);pts.frustumCulled=false;pts.renderOrder=27;root.add(pts);
  const spark={g,P:Array.from({length:n},()=>({life:0,max:1,p:[0,0,0],v:[0,0,0],s:0})),size,col,spawn:0,n};

  let carId='tiger-kart',env=0,lastEnv=0,visible=true;
  function setCar(id){carId=OUTLETS[id]?id:'tiger-kart';}
  function setEnv(v){env=clamp(v,0,1);}
  function setVisible(v){visible=!!v;root.visible=visible;}
  function update(dt,time){
    if(!visible)return;
    const c=OUTLETS[carId];
    mats.forEach(m=>{
      const u=m.uniforms;
      u.mount.value=[c.x*m.side,c.y,c.z];
      u.uLen.value=P.length*(.22+env*.95);
      u.uWid.value=c.radius*P.width*(.75+env*.7);
      u.uTime.value=time;u.uEnv.value=env;u.uInt.value=P.intensity;
      u.hot.value=c.hot;u.mainCol.value=c.main;u.edgeCol.value=c.edge;
    });
    // Sparse spark emission follows the same envelope (ignite/sustain/dissipate).
    spark.spawn+=dt*(env>.02?P.intensity*16*env:0);
    let budget=Math.floor(spark.spawn);spark.spawn-=budget;
    const sp=pos;
    for(let i=0;i<spark.n;i++){
      const p=spark.P[i];
      if(p.life<=0){
        if(budget>0){const side=i%2?-1:1,a=Math.random()*6.28,r=Math.random()*c.radius*.7;
          p.p=[c.x*side+Math.cos(a)*r,c.y+Math.sin(a)*r,c.z];p.v=[(Math.random()-.5)*.4,(Math.random()-.25)*.4,-(1.2+Math.random()*2.2)*P.length];
          p.max=.3+Math.random()*.5;p.life=p.max;p.s=.05+Math.random()*.05;budget--;}
        else{spark.size[i]=0;continue;}
      }
      p.life-=dt;if(p.life<=0){spark.size[i]=0;continue;}
      p.v[1]+=.3*dt;p.p[0]+=p.v[0]*dt;p.p[1]+=p.v[1]*dt;p.p[2]+=p.v[2]*dt;
      const k=clamp(p.life/p.max,0,1);
      sp[i*3]=p.p[0];sp[i*3+1]=p.p[1];sp[i*3+2]=p.p[2];spark.size[i]=p.s*k;
      spark.col[i*3]=c.main[0]+(c.hot[0]-c.main[0])*k;
      spark.col[i*3+1]=c.main[1]+(c.hot[1]-c.main[1])*k;
      spark.col[i*3+2]=c.main[2]+(c.hot[2]-c.main[2])*k;
    }
    g.attributes.position.needsUpdate=true;g.attributes.aSize.needsUpdate=true;g.attributes.aColor.needsUpdate=true;
    lastEnv=env;
  }
  function dispose(){
    root.parent?.remove(root);
    materials.forEach(m=>m.dispose());
    sparkMat.dispose();g.dispose();
  }
  function info(){return {scheme:'C',car:carId,params:{...P},env:+env.toFixed(3),lastEnv:+lastEnv.toFixed(3),visible,
    meshes:4,planes:'2 cross + 2 billboard',sparks:spark.n,outlet:OUTLETS[carId]};}
  return {root,setCar,setEnv,setVisible,update,dispose,info};
}
export {OUTLETS as C_FLAME_OUTLETS};
