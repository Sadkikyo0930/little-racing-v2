import {places,roads,nearest,wheel,ticket,onPier,point,distance,safe,bank,ground,hill,shop,clamp,bridgeAt,bridges} from './island.mjs'

export function seeded(seed){
  return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
}
const pi=Math.PI
// Buildings face local +Z. Logical bounds are also used for camera obstruction.
export const lots=[
  ['garage',-21,9,1.34,17,14,10],
  ['bakery',14,-15,-1.37,14,10,9],
  ['fountain',-71,8,0,11,11,4],
  ['wheel',wheel.x,wheel.z,wheel.yaw,31,10,32],
  ['mill',-90,-84,2.825,10,10,21],
  ['dome',105,-106,-.6,14,14,15],
  ['light',144,-43,-1.22,10,10,28],
  ['market',81,-57,-.37,19,10,9],
  ['station',143,15,-1.57,22,10,15],
  ['pier',-17,126,pi,16,11,7],
  ['beach',-107,95,1.34,10,9,6],
  ['clock',-19,-17,.84,11,11,17],
  ['hotel',-89,-9,.21,21,12,15],
  ['hotel',89,1,-1.02,23,12,13],
  ['clock',19,83,-1.34,10,11,15]
].map(([type,x,z,yaw,w,d,height],id)=>({type,x,z,yaw,w,d,height,id,y:hill(x,z)}))

export function boxDistance(p,b){
  const x=p.x-b.x,z=p.z-b.z
  if(b.circle)return Math.hypot(x,z)-b.r
  const u=Math.abs(x*b.c-z*b.s)-b.w*.5,v=Math.abs(x*b.s+z*b.c)-b.d*.5
  return Math.hypot(Math.max(0,u),Math.max(0,v))+Math.min(0,Math.max(u,v))
}
const cells=new Map(),cell=p=>Math.floor(p.x/16)+Math.floor(p.z/16)*64
export const blocks=[]
function obstacle(b){
  if(!b.circle){b.s=Math.sin(b.yaw);b.c=Math.cos(b.yaw)}
  const r=Math.ceil((b.circle?b.r:Math.hypot(b.w,b.d)*.5)/16)+1
  blocks.push(b)
  const at=cell(b)
  for(let u=-r;u<=r;u++)for(let v=-r;v<=r;v++){
    const k=at+u+v*64
    if(!cells.has(k))cells.set(k,[])
    cells.get(k).push(b)
  }
}
export function blocked(p,r=.46,camera=false){
  const arr=cells.get(cell(p))
  if(arr)for(const b of arr){
    if(camera?(b.low||b.foliage):b.cameraOnly)continue
    if(boxDistance(p,b)<r)return b
  }
  return null
}
export function clear(p,r=.46){
  if(!safe(p.x,p.z)||p.z>135&&onPier(p.x,p.z)&&(Math.abs(p.x)+r>2.98||p.z+r>157.11))return false
  if(bank(p.x,p.z)<5&&bridgeAt(p.x,p.z))return bridgeAt(p.x,p.z,6.06-r)&&!blocked(p,r)
  if(p.z>44&&p.z<81&&p.x>39&&p.x<139&&bank(p.x,p.z)<5){
    const a=(p.x-59-(p.z-24)*19/71)/1.035,b=(p.x-121+(p.z-32)*43/63)/1.211
    if(Math.min(Math.abs(a),Math.abs(b))>6.09-r)return false
  }
  return !blocked(p,r)
}
for(const b of lots)obstacle(b)
for(const x of [-8.5,8.5])obstacle({x,z:-73.5,yaw:0,w:4.4,d:40,height:12})
export const wildLots=[
  ['volcano',-294,-61,31],['neck',-341,-73,6],['nest',-260,93,4],['tent',-220,-19,6],
  ['crystal',-3,-272,8],['snowman',83,-313,7],['igloo',-74,-227,6],
  ['hangar',306,-70,7],['tower',341,-99,5],['whale',370,-12,5],['dock',218,94,5]
].map(([kind,x,z,r])=>({kind,x,z,r,y:hill(x,z),circle:true}))
for(const b of wildLots)obstacle(b)
const landmarks=[shop,ticket,...places.flatMap(p=>[p.shell,p.npc])]
const rng=seeded(2718)
// Fill selected blocks only. Leave wide openings towards the beach, hills and landmarks.
const plots=[
 [-17,5],[-36,1],[-35,-23],[19,3],[40,0],[44,-15],
 [-74,-20],[-93,14],[-102,-17],[-137,-9],[-137,-32],[-89,49],
 [-69,42],[-68,63],[-33,48],[-18,59],[-23,83],[-42,89],
 [16,42],[35,39],[50,45],[36,87],[59,85],[81,81],
 [78,9],[108,12],[105,-14],[144,-10],[99,-63],[39,-52],
 [17,-54],[-37,-56],[-72,-57],[-96,-58],[-75,-81],[-43,-94],
 [42,-89],[27,-95],[124,-5],[-39,125],[43,126]
]
for(const [x,z] of plots){
  const r=nearest({x,z}),w=9+rng()*4,d=8+rng()*3
  if(r.dist<d*.5+8.2||bank(x,z)<13.5||blocked({x,z},10))continue
  const yaw=Math.atan2(r.x-x,r.z-z)
  const b={type:'house',x,z,y:hill(x,z),yaw,w,d,height:5.4+Math.floor(rng()*3)*2.6,id:lots.length,s:Math.sin(yaw),c:Math.cos(yaw)}
  if(landmarks.some(p=>boxDistance(p,b)<4))continue
  lots.push(b);obstacle(b)
}
export const flora=[],street=[]
function plant(kind,x,z,k){
  const p={x,z}
  if(bank(x,z)<6||blocked(p,k*1.8)||landmarks.some(l=>distance(p,l)<3.3*k))return
  if(x>-350&&x<-325&&z>-82&&z<-40||z<-240&&Math.abs(x+3)<13&&z>-295||x>345&&Math.abs(z)<23)return
  if((x>255&&x<305&&Math.abs(z)<87)||x<-200&&distance(p,{x:-254,z:76})<22)return
  const n=nearest(p)
  if(n.dist<8.45||n.dist>33&&x>98&&z>0||Math.abs(x)<13&&z<-50&&z>-97)return
  if(lots.some(b=>b.type==='wheel'&&distance(p,b)<17))return
  const palm=z>78||Math.abs(x)>122&&z>-57
  const type=kind==='tree'?(z<-174?'snowpine':x<-174||x>174?'palm':palm?'palm':z<-50?'pine':rng()>.28?'tree':'poplar'):kind
  const prop={x,z,k,type,y:ground(x,z),yaw:rng()*pi*2,shade:rng()}
  if(distance(p,shop)<7.8||distance(p,point(72,-51))<2.72)return
  flora.push(prop)
  if(kind==='tree')obstacle({...prop,foliage:true,circle:true,r:.45*k,low:type==='palm'})
}
for(const r of roads){
  for(let i=8;i<r.pts.length-5;i+=11){
    if(r.crossing)continue
    const a=r.pts[i],b=r.pts[i+1],ang=Math.atan2(b.x-a.x,a.z-b.z)
    for(const sign of [-1,1]){
      const u=6.5*sign,x=a.x+Math.cos(ang)*u,z=a.z+Math.sin(ang)*u
      if(bank(x,z)<6||nearest({x,z}).dist<6.2||Math.abs(x)<10&&z<-46&&z>-97)continue
      if(blocked({x,z},1.7)||landmarks.some(p=>distance({x,z},p)<4.25))continue
      if(rng()<.44&&Math.abs(x)+Math.abs(z-24)>14){
        if(distance({x,z},shop)<7.5)continue
        street.push({x,z,y:hill(x,z),yaw:Math.atan2(a.x-x,a.z-z),type:rng()>.43?'lamp':'banner'})
      }else if(rng()<.7)plant('tree',x+3.1*sign*Math.cos(ang),z+3.1*sign*Math.sin(ang),.84+rng()*.33)
    }
  }
}
for(let i=0;i<920;i++){
  const x=rng()*316-158,z=rng()*278-139
  if(x<-83&&z<-84&&x>-118&&z>-112||x>-7&&x<7&&z>-36&&z<44)continue
  plant(i<385?'tree':'bush',x,z,.76+rng()*.66)
}
for(let i=0;i<720;i++){
  const x=i%3===0?-290+rng()*176-88:i%3===1?292+rng()*176-88:rng()*258-129
  const z=i%3===2?-262+rng()*176-88:rng()*234-114
  plant(i<540?'tree':'bush',x,z,.86+rng()*.76)
}
// Centre each gateway on a straight segment, never on a fork. Share the
// exact feet with the driving and camera collision grids.
export const gates=[[-278.83,92.23,2.155],[-361.69,-36.78,-.169],[-211.24,-33.55,1.555]]
export const ribWay=Array.from({length:6},(_,i)=>[-288-i*4.55,[7.2,7.5,7.68,8.22,9.19,10.81][i],
  pi*.5-[.076,.061,.082,.176,.257,.389][i]])
for(const [route,offset,radius]of [[gates,8.859,2.253],[ribWay,8.75,1.848]]){
  for(const [x,z,h] of route)for(const s of [-1,1]){
    obstacle({circle:true,x:x+s*offset*Math.cos(h),z:z-s*offset*Math.sin(h),r:radius})
  }
}
// Only large formations have collision. Keep the road shoulders, quest
// approaches, photo perches and the landing strip open.
export const outcrops=[]
const rockRnd=seeded(84662)
for(let i=0;i<126;i++){
  const p={x:-383+rockRnd()*182,z:-155+rockRnd()*269}
  const r=2.84+rockRnd()*5.471
  if(p.x<-313&&p.z<-25&&p.z>-98||p.z>32&&p.x>-301||
    bank(p.x,p.z)<r*.69||nearest(p).dist<r+10||blocked(p,r+1.5)||
    landmarks.some(a=>distance(a,p)<r+7))continue
  const rock={...p,circle:true,r,height:8+rockRnd()*17,variant:rockRnd(),y:hill(p.x,p.z)}
  outcrops.push(rock)
  obstacle(rock)
}
// A gondola lift with three stations and warm chalets around the snowline.
export const lifts=[[-125,-223],[-49,-247],[-34,-338]]
export const lodges=[[-41,-230,.73],[-31,-245,.83],[-59,-225,.68],[-56,-340,.34],[22,-335,.52],
  [51,-339,-.31],[50,-223,.17],[58,-224,1.85],[4,-206,2.23],[71,-274,2.45],[64,-265,.77]]
for(const [x,z]of lifts)obstacle({x,z,circle:true,r:1.9})
for(const [x,z,yaw]of lodges)obstacle({x,z,yaw,w:7.74,d:6.29,height:9})
export const beachHuts=[[241,109,2.5],[253,118,2.59],[364,91,-2.229],
  [331,-121,-.756],[342,-116,-.829],[247,-53,-1.67]]
for(const [x,z,yaw] of beachHuts)obstacle({x,z,yaw,w:5.881,d:4.749,height:6})
export const apron=[[298,-52,-1.84],[298,-31,-1.178]]
for(const [x,z] of apron)obstacle({x,z,circle:true,r:3.25,low:true})
// The bridge rails already constrain the tyres. Stop the chase camera
// from swinging through the taller pylons when looking across the water.
for(const {p,ux,uz,len} of bridges)for(const side of [-1,1])for(const t of [.359,.671]){
  obstacle({x:p.x+t*len*ux+7.24*side*uz,z:p.z+t*len*uz-7.24*side*ux,
    cameraOnly:true,circle:true,r:.74})
}
// Signposts are soft obstacles. Slide along buildings instead of getting stuck at corners.
export function step(p,dx,dz,r){
  const q=point(p.x+dx,p.z+dz)
  if(clear(q,r)){p.x=q.x;p.z=q.z;return 1}
  const block=blocked(q,r)
  if(block){
    const x=p.x-block.x,z=p.z-block.z
    let nx=x,nz=z
    if(!block.circle){
      const u=x*block.c-z*block.s,v=x*block.s+z*block.c
      const a=u-clamp(u,-block.w/2,block.w/2),b=v-clamp(v,-block.d/2,block.d/2)
      nx=a*block.c+b*block.s;nz=-a*block.s+b*block.c
    }
    const dot=(nx*dx+nz*dz)/(nx*nx+nz*nz||1)
    q.x=p.x+dx-dot*nx;q.z=p.z+dz-dot*nz
    if(clear(q,r)){p.x=q.x;p.z=q.z;return .72}
  }
  const axes=Math.abs(dx)>Math.abs(dz)?['x','z']:['z','x']
  for(const e of axes){
    q.x=p.x;q.z=p.z;q[e]+=e==='x'?dx:dz
    if(clear(q,r)&&Math.abs(q[e]-p[e])>.00001){p[e]=q[e];return .6}
  }
  return 0
}
