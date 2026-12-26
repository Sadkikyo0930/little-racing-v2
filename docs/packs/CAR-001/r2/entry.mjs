// 极光飞梭 · V2. A few indexed batches with shared tyre geometry and no
// external textures. Axes: Y up, +Z forward, X towards the driver's left.
import * as T from '../../../ice/three.mjs'
const pi=Math.PI,tau=2*pi,{sin,cos}=Math
const ice=0x24e7ff,cold=0xadfcff,deep=0x060e2a,night=0x101a54,blue=0x193eaa
const steel=0x788bba,white=0xfbfbff,pearl=0xc8dcff,purple=0xbe4ffc
const mix=(a,b,t)=>a+(b-a)*t
const named=(o,name,x=0,y=0,z=0)=>{o.name=name;o.position.set(x,y,z);return o}
// Centripetal-like midpoint refinement, evaluated once at build time.
function curve(points){
  const out=[]
  for(let i=0;i<points.length-1;i++){
    const a=points[Math.max(0,i-1)],b=points[i],c=points[i+1],d=points[Math.min(i+2,points.length-1)]
    out.push(b,b.map((v,k)=>(9*(v+c[k])-a[k]-d[k])/16))
  }
  out.push(points.at(-1))
  return out
}
const tint=new T.Color()
const satin=(roughness=.32,metalness=.14)=>new T.MeshStandardMaterial({vertexColors:true,roughness,metalness})
const lit=()=>new T.MeshBasicMaterial({vertexColors:true})

// Sweep curve rows along the parameter u. Each patch is indexed and
// shares its own normals, preserving crisp paint boundaries at seams.
class Sheet{
  p=[]; c=[]; i=[]
  patch(n,m,sample,reverse=false){
    let o=this.p.length/3
    for(let j=0;j<=m;j++)for(let k=0;k<=n;k++){
      const [x,y,z,color,shade=1]=sample(k/n,j/m,k,j)
      this.p.push(x,y,z)
      tint.setHex(color)
      this.c.push(tint.r*shade,tint.g*shade,tint.b*shade)
      const b=o+j*(n+1)+k
      if(k&&j){
        const a=b-1,c=b-n-1,d=c-1
        if(reverse)this.i.push(d,a,c,a,b,c)
        else this.i.push(d,c,a,c,b,a)
      }
    }
  }
  lathe(rows,segs,map,reverse=false,start=0,end=tau){
    this.patch(segs,rows.length-1,(u,v,k,j)=>{
      const [ax,r,col,m=1]=rows[j],a=mix(start,end,u)
      return [...map(ax,r*cos(a),r*sin(a)),col,m]
    },reverse)
  }
  mesh(material,name){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3))
    g.setAttribute('color',new T.Float32BufferAttribute(this.c,3))
    g.setIndex(this.i)
    g.computeVertexNormals()
    return named(new T.Mesh(g,material),name)
  }
}
function tyres(){
  const t=new Sheet(), axle=(x,y,z)=>[x,y,z]
  t.lathe([[-.19,0,deep],[-.196,.337,0x151626],[-.176,.407,0x242538],[-.128,.445,0x292b3a],[-.078,.452,0x2f303e],
    [.078,.452,0x2f303e],[.128,.445,0x2e3041],[.172,.42,0x2c2d3b],[.194,.38,0x272733],[.2,.337,0x1c1a28],[.18,.311,0x101522]],32,axle)
  for(const x of [-.072,.072])t.lathe([[x-.006,.452,0x0f1421],[x+.006,.452,0x0f1421]],32,axle)
  t.lathe([[.194,.319,0x324263],[.209,.318,pearl],[.211,.302,steel],[.184,.294,night],[.143,.276,deep],[.122,.24,0x1a3956],[.122,0,deep]],32,axle)
  for(let s=0;s<3;s++){
    const a=s*tau/3
    const rows=[[.034,-.18,.514],[.104,-.17,.405],[.205,-.057,.311],[.267,.068,.297],[.291,.1,.237]]
    t.patch(6,4,(u,v,i,j)=>{
      const [r,skew,w]=rows[j],d=a+skew+w*1.051*(2*u-1)
      return [.215-.026*u-.021*(1-cos(u*pi*2))*.5,cos(d)*r,sin(d)*r,[steel,white,white,cold,ice,0x19edfc,0x0eb9f1][i],i>=4?1.45:1]
    },true)
  }
  t.lathe([[.14,.1,night],[.213,.098,0x4592d3],[.222,.086,white],[.23,.066,pearl],[.235,0,0x98b1d4]],22,axle)
  return t.mesh(satin(.45,.105),'Wheel')
}
function nose(b,m,l){
  // Main fuselage shell and recessed saddle.
  const rows=curve([
    [-1.92,.129,.582,.723],[-1.916,.265,.427,.81],[-1.872,.412,.287,.904],[-1.735,.471,.242,.988],[-1.528,.596,.182,1.046],[-1.281,.822,.171,1.055],[-.87,.817,.161,.969],
    [-.604,.786,.151,.986],[-.184,.776,.143,.902],[.23,.757,.147,.918],[.59,.783,.151,.981],
    [.97,.822,.16,.925],[1.24,.778,.179,.82],[1.42,.689,.195,.638],[1.605,.535,.205,.412],[1.645,.429,.241,.333],[1.671,0,.277,.277]])
  b.patch(24,rows.length-1,(u,v,i,j)=>{
    const [z,w,bottom,top]=rows[j],a=tau*u,x=cos(a),y=sin(a)
    return [w*x,mix(bottom,top,.5+y*.5),z,[deep,0x121c63,0x193b9d,0x1547ba,blue,0x163da8,0x1848ac][Math.round((y+1)*3)],.92+.32*y]
  })
  // Colour facets on the glass intake between the wing tips.
  for(const s of [-1,1]){
    const crystal=[[1.299,.434,.77,.209],[1.373,.495,.723,.212],[1.499,.528,.652,.191],[1.595,.551,.569,.156],[1.688,.555,.486,.148],[1.772,.594,.373,.144],[1.702,.554,.218,.062]]
    function point(i,j){
      const [z,w,y,d]=crystal[j],u=(i+(i>0&&i<6?.191*sin(i+j*3):0))/6
      return [s*w*u,y-d*u*u,z+.252*u*u+(i>0&&i<6&&j>0&&j<4 ? .035*sin(4*i+2.95*j) : 0)]
    }
    const facet=[0x08afef,0x41eefe,0x80fcff,0x33d9ff,0x26ccf6,0x48eeff,0x1ab9fd]
    for(let j=0;j<crystal.length-1;j++)for(let i=0;i<6;i++){
      const a=point(i,j),c=point(i+1,j),d=point(i,j+1),e=point(i+1,j+1)
      const triangles=(i^j)&1?[[a,c,d],[c,e,d]]:[[a,c,e],[a,e,d]]
      for(const [u,v,w] of triangles){
        const o=l.p.length/3,color=facet[(i*13+j*3+(u===a?0:3))%facet.length]
        for(const [x,y,z]of [u,v,w]){l.p.push(x,y,z);l.c.push(...tint.setHex(j===crystal.length-2?0x18368a:color).toArray())}
        l.i.push(o,s>0?o+2:o+1,s>0?o+1:o+2)
      }
    }
    // Raised shoulders that curve into split white skates. Shell sections
    // specify z, outer x, lower and upper heights, plus the inboard edge.
    const profile=curve([
      [-1.557,.963,.509,1.013,.44],[-1.482,1.074,.562,1.104,.448],[-1.269,1.088,.891,1.128,.451],
      [-1.002,1.091,.946,1.123,.471],[-.814,1.095,.906,1.059,.539],[-.61,1.116,.761,1.004,.532],
      [-.448,1.121,.461,.945,.532],[-.311,1.068,.252,.891,.547],[.015,1.06,.226,.903,.546],
      [.403,1.101,.229,.946,.548],[.573,1.108,.609,1,.548],[.753,1.123,.832,1.039,.523],
      [.969,1.139,.949,1.063,.467],[1.143,1.154,.902,1.044,.41],[1.335,1.161,.773,.962,.388],
      [1.406,1.176,.694,.919,.377],[1.451,1.181,.465,.879,.382],[1.49,1.191,.221,.846,.39],[1.649,1.199,.192,.752,.39],[1.841,1.191,.16,.553,.427],
      [2.015,1.132,.156,.362,.493],[2.109,1.015,.165,.241,.689],[2.146,.902,.171,.198,.792],[2.158,.859,.184,.184,.859]])
    // Progressive width and height around a convex section.
    const arc=[[.01,.14,night],[.6,.007,night],[.9,0,blue],[.975,.146,blue],[1,.353,0x162777],[.981,.61,blue],
      [.939,.807,0x213a8e],[.887,.91,pearl],[.767,.993,white],[.638,1,white],[.587,.989,pearl],
      [.544,.967,blue],[.247,.866,0x143591],[.115,.659,blue],[.027,.529,night],[0,.422,deep],[.01,.14,night]]
    const geom=(i,j)=>{
      const [z,x,low,high,x0]=profile[j],[u,h,color]=arc[i]
      const gap=Math.max(0,1-(z-.06)**2/.405)
      const bulge=h*h*.07*Math.max(0,Math.min(1,(z-1.11)*2))
      const crown=Math.min(1,Math.max(0,(h-.72)*3.56))
      return [s*mix(x0,x,u-bulge),mix(low,high,h)+(high-low)*crown*(1-h)*.756,z,color,1.15-gap*.19]
    }
    b.patch(arc.length-1,profile.length-1,(_,v,i,j)=>geom(i,j),s<0)
    // Pinstripe, pearl-edged aero fender.
    m.patch(5,profile.length-1,(_,v,i,j)=>{
      const p=geom(6+i,j)
      p[0]+=s*.005;p[1]+=.007
      p[3]=[0xa4bee8,pearl,white,white,0xe9ebff,0x8ca2d3][i];p[4]=1
      return p
    },s<0)
    // Headlights inset into the upper blue sweep. Both edges sit on
    // the same curved section as the nose, including the white lip.
    function surf(row,j){
      const a=Math.floor(row),t=row-a
      const p=geom(a,j),q=geom(a+1,j)
      return p.map((n,k)=>mix(n,q[k],t))
    }
    const first=profile.findIndex(([z])=>z>=1.459),last=profile.length-5
    l.patch(5,last-first,(u,v,i,j)=>{
      const t=4.927+(u-.5)*1.497*Math.sin(v*pi)**.68
      const [x,y,z]=surf(t,j+first)
      return [x+s*.007,y+.003,z+.006,[0x0756c5,0x0fdefb,cold,0x95faff,ice,0x036aff][i]]
    },s<0)
    m.patch(5,last-first+1,(u,v,i,j)=>{
      const [x,y,z]=surf([.8,1,2,3,4,4.026][i],j+first)
      return [x+s*.012,y+.002,z+.005,[0x3151a2,0x6480b9,pearl,white,white,0xc9d4e9][i]]
    },s<0)
    // Splitters with an iridescent bottom edge.
    m.patch(5,profile.length-first-1,(u,v,i,j)=>{
      const [z,x,y,h,x0]=profile[j+first],d=Math.max(0,Math.min(1,(x-x0)*5))
      return [s*mix(x0,x,[0,.57,.95,1,.99,.8][i]),y+d*[0,-.026,-.041,-.031,-.009,.016][i],z,[night,night,0x6234d7,purple,blue,night][i]]
    },s<0)
    l.patch(1,profile.length-first-1,(u,v,i,j)=>{
      const [z,x,y,h,x0]=profile[j+first]
      return [s*(x+.003),y+(-.033+u*.014)*Math.max(0,Math.min(1,(x-x0)*5)),z,0xc459ff]
    },s<0)
    flank(s,b,m,l)
  }
}

function flank(s,b,m,l){
  const lip=curve([[-.565,.976,.328,.342],[-.457,1.126,.231,.323],[-.369,1.229,.191,.33],[-.098,1.241,.177,.384],[.154,1.216,.181,.491],[.319,1.197,.19,.573],[.47,1.167,.217,.684],[.523,1.147,.378,.766],[.61,1.085,.651,.879]])
  const sk=[[-.39,.02,night],[-.121,-.024,0x422b96],[-.027,.032,purple],[0,.063,purple],[0,.098,0x6745cb],[-.033,.21,0x676cc5],[-.067,.27,0xbfc6ff],[-.022,.53,white],[-.006,.732,white],[-.026,.821,pearl],[-.058,.871,pearl],[-.125,1,0x193598],[-.2,1,blue]]
  m.patch(sk.length-1,lip.length-1,(_,v,i,j)=>{
    const [z,x,low,high]=lip[j],[d,h,c]=sk[i]
    return [s*(x+d),mix(low,high,h),z,c]
  },s<0)
  l.patch(2,lip.length-1,(u,v,i,j)=>{
    const [z,x,low,high]=lip[j]
    return [s*(x+.002),mix(low,high,.077+u*.056),z,[0x6f19f3,0xf29aff,0x8646fa][i]]
  },s<0)
  const channel=curve([[-.516,1.086,.799,0],[-.474,1.09,.779,.019],[-.442,1.112,.733,.038],[-.344,1.1,.632,.052],[-.197,1.074,.544,.062],[.027,1.074,.515,.048],[.303,1.09,.62,.002]])
  l.patch(4,channel.length-1,(u,v,i,j)=>{
    const [z,x,y,w]=channel[j]
    return [s*(x+.02*sin(pi*u)),y+(u*2-1)*w,z,[0x1745cc,ice,cold,ice,0x1456d5][i]]
  },s<0)
}

// Recessed instrument badge on the deck and short running lights between
// the turbines. The badge faces the chase camera, with no billboard textures.
function deck(m,l){
  const panel=(d,x,y)=>[x*.935,.644+y*.701,-1.981+d+y*.231]
  m.lathe([[-.011,0,0x1a2d74],[-.007,.219,deep],[0,.244,0x3372ac],[.007,.266,pearl],
    [.012,.283,steel],[.033,.298,night],[.109,.341,0x13295b],[.155,.356,blue]],24,panel)
  // Eight facets form a little compass star, facing the chase camera.
  const star=(d,x,y)=>{
    for(let k=0;k<8;k++){
      const o=l.p.length/3
      for(let i=0;i<3;i++){
        const a=(k+i)*pi*.25,r=i===2?0:(k+i)%2?.079:.197
        l.p.push(...panel(d,x+r*cos(a),y+r*sin(a)))
        l.c.push(...tint.setHex(i===2?white:k%2?0x2bd5ff:0x94fcff).toArray())
      }
      l.i.push(o,o+2,o+1)
    }
  }
  star(-.016,0,0)
  for(const s of [-1,1]){
    l.patch(2,4,(u,v,i,j)=>{
      const [x,y,z,w]=[[0,.894,-1.921,.031],[.157,.915,-1.874,.03],[.235,.937,-1.797,.03],[.312,.941,-1.696,.022],[.433,.898,-1.602,.005]][j]
      return [s*x,y+u*w,z+u*.044,[0x035ae5,ice,cold][i]]
    },s<0)
  }
}

// Cockpit glass and curved cockpit rim. The driver is supplied by the
// existing V2 loader and stays on the same pivot through a drift.
function cockpit(root,m,l){
  const glass=new Sheet()
  const circle=(x,y,z)=>[y,z,x]
  const oval=[[.741,.371,deep],[.883,.478,deep],[.945,.501,0x26385f],[.983,.521,night],[1.006,.539,ice],[1.012,.565,cold],[.999,.59,ice],[.979,.605,steel],[.951,.636,blue],[.829,.667,night]]
  m.lathe(oval,44,(y,x,z)=>[x,y+.094*z*z,-.068+z*1.307])
  m.lathe([[-.523,0,deep],[-.516,.323,deep],[-.473,.383,0x202949],[-.39,.398,0x364168],[-.344,.361,deep],[-.322,0,deep]],24,(z,x,y)=>[x,.992+y*.781,z-.09])
  glass.patch(24,5,(u,v,i,j)=>{
    const a=mix(.13,.87,u)*pi
    return [(.565-.115*v)*cos(a),1.004+sin(u*pi)*v*.244,.757*sin(a)-.013-v*.057,
      [0x007dc6,0x45fafb,0x19aef7,0x5cecff,0x61fcff,cold][j]]
  },true)
  root.add(glass.mesh(new T.MeshStandardMaterial({vertexColors:true,transparent:true,opacity:.484,roughness:.18,metalness:.067,side:T.DoubleSide,depthWrite:false}),'Windscreen'))
  const h=new Sheet()
  h.patch(24,8,(u,v)=>{const r=.265+.052*cos(v*tau);return [cos(u*tau)*r,sin(u*tau)*r,.052*sin(v*tau),0x181b2f]})
  h.lathe([[-.077,0,cold],[-.072,.072,ice],[-.049,.091,steel],[.059,.101,night],[.116,.066,deep],[.258,.049,deep]],16,circle)
  for(const s of [-1,1])h.patch(8,1,(u,v)=>[s*v*.254,.031*cos(u*tau)+.028*v,.03*sin(u*tau),steel],s<0)
  const steering=h.mesh(satin(.41),'SteeringRing')
  steering.position.set(0,1.064,.409)
  steering.rotation.x=.6
  root.add(steering)
}
function engines(root,b,m,l,rings){
  for(const s of [-1,1]){
    const x=s*.73,y=.722,z=-1.93,id=s>0?'L':'R'
    root.add(named(new T.Group(),'Nozzle_'+id,x,y,z))
    const ax=(d,a,c)=>[x+a,y+c,z+d]
    m.lathe([[.247,0,0x0b1c3f],[.219,.115,0x0c2446],[.176,.183,deep],[.147,.219,0x155391],[.084,.242,0x1286cc],[.028,.259,0x04608e],
      [.008,.28,0x115493],[.008,.347,0x062461],[0,.361,0x274a92],[-.004,.377,steel],[0,.395,white],
      [.029,.413,white],[.085,.434,white],[.213,.428,pearl],[.307,.41,white],
      [.345,.395,steel],[.376,.381,night],[.528,.383,blue],[.625,.336,night],[.702,0,night]],34,ax)
    rings.lathe([[.015,.254,0x02c1fd],[0,.282,ice],[-.003,.299,cold],[0,.315,0x22ebfa],[.007,.336,0x0788dd]],36,ax)
    // Swept fins, narrow along the trailing edge with a cyan channel.
    const fin=curve([[-.811,1.009,.69,.001,.001],[-1.036,1.062,.725,.21,.083],[-1.271,1.102,.733,.298,.103],
      [-1.508,1.076,.76,.412,.102],[-1.683,1.091,.801,.412,.093],[-1.791,1.125,.831,.408,.081],
      [-1.937,1.427,.912,.126,.057],[-2.02,1.541,.951,.001,.001]])
    b.patch(14,fin.length-1,(u,v,i,j)=>{
      const [z,h,c,r,w]=fin[j],a=tau*u
      return [s*(c+w*cos(a)+.128*r*sin(a)),h+r*(.5+.5*sin(a)),z,j>=13?0xff8df1:j===12?0x954cf7:j===11?0x643cb9:i===4?0x426abd:0x152673]
    },s>0)
    for(const face of [-1,1]){
      l.patch(4,9,(u,v,i,j)=>{
        const [z,h,c,r,w]=fin[j+2],a=.164+v*.674+(u-.5)*sin(pi*v)*.216
        return [s*(c+face*(w*Math.sqrt(Math.max(0,1-(a*2-1)**2))+.009)+.128*r*(a*2-1)),h+r*a,z,[0x0d91fa,ice,cold,ice,0x09a5ff][i]]
      },s*face>0)
    }
    l.patch(3,7,(u,v,i,j)=>{
      const [z,h,c,r,w]=fin[j+7],a=pi*(.423+.148*u)
      return [s*(c+w*cos(a)+.128*r*sin(a)),h+.008+r*(.5+.5*sin(a)),z,[0x193699,0x2e51b8,0x236aec,0x5a73fb,0x9c73ff,0xe768ff,0xffa6ff,white][j]]
    },s>0)
  }
}
export function buildAurora(){
  const root=named(new T.Group(),'AuroraShuttle')
  const shell=new Sheet(),trim=new Sheet(),lum=new Sheet(),rings=new Sheet()
  nose(shell,trim,lum)
  deck(trim,lum)
  engines(root,shell,trim,lum,rings)
  cockpit(root,trim,lum)
  root.add(shell.mesh(satin(.265,.14),'AuroraPaint'),trim.mesh(satin(.313,.158),'PearlInlay'),
    lum.mesh(lit(),'AquaCrystal'),rings.mesh(lit(),'AuroraRings'))
  const seat=named(new T.Group(),'DriverMount',0,.794,-.22)
  seat.scale.setScalar(1.777)
  root.add(seat)
  const wheel=tyres()
  for(const front of [true,false])for(const s of [1,-1]){
    const code=(front?'F':'R')+(s>0?'L':'R')
    const pivot=named(new T.Group(),(front?'Steer_':'Axle_')+code,s*1.057,.452,front ? .995 : -.995)
    const spin=named(wheel.clone(),'Wheel_'+code)
    spin.scale.x=s
    spin.userData.radius=.452
    pivot.add(spin)
    root.add(pivot)
  }
  return {root}
}

export {lightDrive} from './wake.mjs'
