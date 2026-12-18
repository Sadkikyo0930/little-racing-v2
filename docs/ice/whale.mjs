import * as T from './three.mjs'
import { Clay, starGeometry, transform } from './modeling.mjs'
import { randomSource, clamp, smooth, lerp, wrap } from './course.mjs'

const PI=Math.PI,white=0xfffbff,sky=0x429bee,gold=0xffc518
// A gliding narwhal. Cross-sections [longitudinal, centre, belly radius, beam].
// Head, fins, flukes, horn, eyes and spots are all geometry in the same rig.
function narwhal(){
  const w=new Clay()
  const sections=[
    [-6.4,.12,.03,.04],[-6.22,.16,.53,.64],[-5.86,.14,.94,1.17],
    [-5.16,.08,1.35,1.57],[-4.23,.015,1.65,1.81],[-3.08,0,1.81,1.99],
    [-1.76,-.025,1.84,2.02],[-.27,-.09,1.64,1.85],[1.04,-.16,1.35,1.56],
    [2.36,-.18,1,1.142],[3.38,-.124,.746,.811],[4.36,.024,.535,.58],
    [5.18,.18,.383,.45],[5.85,.44,.248,.496],[6.43,.63,.104,.31],
  ]
  const N=24,ring=(i,j)=>{
    const [x,y,h,b]=sections[i]
    const a=(j/N-.25)*2*PI
    return [x,y+h*Math.sin(a),b*Math.cos(a)]
  }
  for(let i=0;i<sections.length-1;i++){
    for(let j=0;j<N;j++){
      const f=Math.sin(((j+.5)/N-.25)*2*PI)
      const color=f<-.26?(f<-.77?0xcae5ff:white):f<0?0x88d9ff:f>.8?0x61bffd:0x4289f0
      const a=ring(i,j),b=ring(i,j+1),c=ring(i+1,j+1),d=ring(i+1,j)
      w.quad(color,a,d,c,b)
      if(i<6&&(j===4||j===20))w.beam(0x2768a8,a,d,.029,5)
    }
  }
  function fin(rows,colors){
    let last=null
    for(const [x,y,z,width,h]of rows){
      const r=[[x-width,y,z],[x,y+h,z],[x+width,y,z],[x,y-h,z]]
      if(last)for(let k=0;k<4;k++)w.quad(colors[k],last[k],last[(k+1)%4],r[(k+1)%4],r[k])
      last=r
    }
  }
  const star=starGeometry()
  for(const s of [-1,1]){
    // Swept, tapered pectoral flippers and a forked tail.
    fin([[-2.37,-.19,1.51*s,.71,.36],[-1.98,-.36,2.34*s,.92,.37],[-1.48,-.52,3*s,.68,.25],[-.73,-.48,3.53*s,.41,.14],[.08,-.28,3.85*s,.012,.03]],[0xaeebff,sky,white,0xdbeaff])
    fin([[6.07,.44,.1*s,.59,.21],[6.34,.67,.77*s,.863,.23],[6.83,.93,1.67*s,.91,.18],[7.31,1.38,2.31*s,.58,.12],[7.67,1.72,2.76*s,.03,.02]],[0x79dbff,0x43cfff,0x78c2fb,white])
    // Upturned eye and blush.
    for(let j=0;j<11;j++){
      const eye=a=>[-4.483+.298*Math.cos(a),.24+.244*Math.sin(a),s*(1.773+.067*Math.cos(a))]
      w.beam(0x142853,eye(.08+j*.27),eye(.08+(j+1)*.27),.066,6)
    }
    w.egg(0xffafc3,-4.022,.002,s*1.864,.24,.112,.054,0,-s*.17,0,8)
    for(const [i,angle,size]of [[5,.28,.227],[6,.51,.38],[7,.16,.315],[8,.55,.257],[9,.38,.32],[10,.03,.188],[11,.33,.139],[12,.3,.093]]){
      const [x,y,r,b]=sections[i]
      const m=transform(x,y+Math.sin(angle)*r,s*(b*Math.cos(angle)+.04),s>0?0:PI,size)
      m.multiply(new T.Matrix4().makeRotationX(-angle*s))
      w.add(star,m)
    }
    for(const i of [5,7,8,9,10]){
      const [x,y,r,b]=sections[i]
      w.egg(0xccf8ff,x+.31,y+.72*r,s*b*.70,.119,.086,.114,0,0,0,6)
    }
  }
  // Dorsal fin.
  const tip=[3.11,2.164,0]
  for(const s of [-1,1]){
    w.tri(0x66bffa,[.41,1.25,.21*s],[1.711,1.78,.22*s],tip)
    w.tri(0xaeedff,[1.711,1.78,.22*s],[2.31,.73,.13*s],tip)
    w.tri(0x50b7fa,[.41,1.25,.21*s],[2.31,.73,.13*s],[1.711,1.78,.22*s])
  }
  w.cylinder(gold,-6.04,1.42,0,.012,.238,2.12,9,0,0,.66)
  for(let i=0;i<6;i++){
    w.cylinder(0xffed79,-5.49-i*.17,.74+i*.22,0,.211-i*.029,.233-i*.029,.076,9,0,0,.66)
  }
  return w.geometry()
}
function swimmerMaterial(tint){
  const mat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
  mat.onBeforeCompile=shader=>{
    shader.uniforms.beat=mat.userData.beat
    shader.uniforms.stars=mat.userData.stars
    shader.uniforms.glow=tint
    shader.vertexShader='uniform float beat,stars; uniform vec3 glow;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`
        vec3 transformed=position;
        float tail=smoothstep(-2.,7.,position.x);
        float paddle=smoothstep(2.,3.8,abs(position.z))*(1.-tail);
        transformed.y+=tail*(.86*sin(beat-position.x*.32)+.14*sin(beat*1.93))
                     +paddle*.57*sin(beat+1.37);
        transformed.z+=tail*.47*sin(beat*.57-position.x*.28);
      `).replace('#include <color_vertex>',`
        #include <color_vertex>
        vec3 n=normalize(mat3(modelMatrix)*normal);
        float amt=.87+.22*max(0.,dot(n,normalize(vec3(-.32,.68,.72))))+.11*n.y;
        vColor.rgb *= vec3(.91,.97,1.07)*amt*mix(glow,vec3(1.),.66);
        if(color.r>.88&&color.b<.07){
          float light=step(position.x,stars*1.68-3.3);
          vColor.rgb+=vec3(.67,.33,.02)+light*vec3(.38,.49,.14)*(.75+.25*cos(beat*1.72-position.x));
        }
        float rainbow=step(5.9,stars)*smoothstep(1.,6.,position.x);
        vColor.rgb+=rainbow*.33*(.5+.5*cos(beat-position.x+vec3(4.2,2.,0.)));
      `)
  }
  mat.userData.beat={value:0}
  mat.userData.stars={value:0}
  return mat
}
function tailStars(){
  const data=[],rand=randomSource(9216)
  for(let i=0;i<108;i++)data.push(rand(),rand(),rand())
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(data,3))
  const mat=new T.ShaderMaterial({
    depthWrite:false,transparent:true,blending:T.AdditiveBlending,
    uniforms:{time:{value:0},size:{value:8}},
    vertexShader:`
      uniform float time,size;
      varying float opacity;
      void main(){
        float t=fract(position.x+time*.34);
        vec3 p=vec3(6.+12.*t,.61+sin(time*1.75-2.-t*4.)-t*2.3,(position.z-.5)*(3.+7.*t));
        p.y+=(position.y-.5)*(3.+2.*t);
        vec4 view=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*view;
        gl_PointSize=clamp(size*(.07+position.z*.45)/-view.z,1.,17.);
        opacity=(1.-t)*(.67+.33*sin(time*6.3+position.y*78.));
      }`,
    fragmentShader:`
      varying float opacity;
      void main(){
        vec2 uv=abs(gl_PointCoord-.5);
        float d=length(uv);
        float st=(1.-smoothstep(0.,.021,uv.x*uv.y))*(1.-smoothstep(.04,.5,d));
        gl_FragColor=vec4(.64,.95,1.,opacity*(.28*st+1.-smoothstep(.02,.25,d)));
      }`
  })
  const mesh=new T.Points(g,mat)
  mesh.frustumCulled=false;mesh.renderOrder=3
  return mesh
}
export function skyWhale(scene,track,tint){
  const mat=swimmerMaterial(tint),geometry=narwhal()
  const root=new T.Group(),body=new T.Mesh(geometry,mat),tail=tailStars()
  root.add(body,tail);scene.add(root)
  const arcs=[
    // Anchors and timing are in metres so the encounter remains visible at both speeds.
    [-23,4.27,2.64,22.6,-1],
    [4.34,9.62,2.16,10.5,1],
    [14.05,16.25,2.17,19.5,-1],
    [19.93,23.85,2.32,13.6,1],
    [26.28,29,1.78,14.7,1],
  ].map(([a,b,scale,height,side])=>({start:a<0?a:track.m(a),end:track.m(b),scale,height,side}))
  const trackEnd=track.length
  return (d,time,stars=0)=>{
    const beforeStart=d<0
    if(!beforeStart)d=wrap(d,trackEnd)
    const flight=arcs.find(a=>d>=a.start&&d<a.end)
    root.visible=!!flight
    if(!flight)return
    const {start,end,scale,height,side}=flight
    const u=clamp((d-start)/(end-start),0,1)
    const lake=flight===arcs[1],approach=flight===arcs[0],finish=flight===arcs[4]
    const distance=approach?57:lake?50:47
    const next=track.pose(d+distance*.4)
    const forward=next.dir.clone().setY(0).normalize()
    const right=next.side.clone().setY(0).normalize()
    // Pass across the road, keeping altitude above the racing line.
    let cross=lerp(-41,53,u)
    if(approach)cross=-4+72*(u-.213)+Math.sin(time*.56)*3
    if(finish)cross=lerp(-53,0,u)
    const vertical=lake?-20*(1-smooth(0,.32,u))+Math.sin(PI*u)*8:0
    const ascend=finish?0:smooth(.62,1,u)*32
    const mid=track.position(d)
    root.position.copy(mid).addScaledVector(forward,distance).addScaledVector(right,side*cross)
    root.position.y+=height+2.12*Math.sin(time*.91)+vertical+ascend+forward.y*13
    const tilt=side>0?PI:0
    root.rotation.order='YXZ'
    root.rotation.set(.108*Math.sin(time*.87),next.yaw+PI+tilt+Math.cos(u*PI)*.26,
      -.112*Math.cos(time*.88)-.25*smooth(.65,.95,u)+(lake?-.32*(1-smooth(.11,.6,u)):0),'YXZ')
    const appear=approach||lake?1:smooth(0,.15,u)
    const exit=finish?1:1-smooth(.88,1,u)
    const s=scale*appear*exit
    root.scale.setScalar(Math.max(.001,s))
    mat.userData.beat.value=time*1.75
    mat.userData.stars.value=stars
    tail.material.uniforms.size.value=innerHeight*(1+stars*.08)
    tail.material.uniforms.time.value=time
  }
}
