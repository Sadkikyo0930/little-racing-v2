// Star Shell Archipelago. X points east, north is negative Z. All distances are metres.
export const clamp = (x,min,max) => Math.max(min,Math.min(max,x))
export const mix = (a,b,u) => a+(b-a)*u
export const wrap = a => Math.atan2(Math.sin(a),Math.cos(a))
export const distance = (a,b) => Math.hypot(b.x-a.x,b.z-a.z)
export const bearing = (a,b) => Math.atan2(b.x-a.x,a.z-b.z)
export const point = (x,z) => ({x,z})
export const ahead = (p,angle,metres) => point(p.x+Math.sin(angle)*metres,p.z-Math.cos(angle)*metres)
const smooth = k => {const t=clamp(k,0,1);return t*t*(3-2*t)}
export const nodes = [
  [0,24], [0,-36], [-55,25], [-56,-36], [-110,36], [-115,-32],
  [-84,-105], [0,-111], [81,-100], [124,-32], [61,-36], [59,24],
  [121,32], [78,95], [0,105], [-74,94],
  [-239,-34],[-279,-124],[-355,-62],[-257,76],[-350,50],
  [-94,-216],[85,-210],[-76,-305],[68,-300],[-3,-252],
  [237,76],[236,-68],[321,-91],[359,8],[314,94]
].map(([x,z],index)=>({index,x,z}))

// A stop pairs a road junction with a pedestrian waiting spot and an on-foot souvenir.
export const places = [
  [0,'星贝车行','garage', 8.8,16.5, -10,32,'门口的蓝色扳手','进店能给车换颜色和轮毂。','#1489d7'],
  [1,'面包小屋','bread',8,-28, 11,-46,'屋顶的大面包','清早出炉的面包最香啦。','#df7142'],
  [2,'喷泉广场','fountain',-63,18, -44,12,'喷泉旁的小路','水花在阳光里会变成小彩虹。','#2c9ace'],
  [4,'彩虹乐园','wheel',-120,33,-126,46,'彩色摩天轮','我在最高的座舱里看到了整座岛！','#f06183'],
  [6,'风车花田','mill',-84,-116,-101,-108,'风车下的花丛','花田里藏着一条金色的小路。','#dc8128'],
  [8,'望星台','star',84,-89,92,-103,'蓝色大圆顶','望远镜能看到白天的月亮。','#7560d7'],
  [9,'红帆灯塔','light',116,-25,137,-28,'红白灯塔','灯一亮，海上的船就知道家在哪。','#e75047'],
  [10,'鲜果集市','apple',53,-43,72,-46,'水果摊旁','今天有草莓、橘子和大西瓜！','#47a667'],
  [12,'海风车站','train',113,24,131,21,'黄钟楼旁','小火车每次进站都要响两声。','#d46942'],
  [14,'帆船码头','boat',-8,98,12,117,'蓝帆船旁','风吹起白帆，船就回港了。','#1488b0'],
  [15,'椰子沙滩','palm',-84,100,-89,103,'椰子树下','赤脚踩在软软的沙子上真舒服。','#168e83'],
  [16,'化石营地','bone',-228,-24,-252,-25,'营地的白色大骨头','小小考古队，出发去找恐龙蛋吧！','#cf763c'],
  [18,'长颈龙谷','dino',-343,-56,-369,-54,'长颈龙的脚边','长颈龙能把小脑袋伸到树顶。','#269664'],
  [19,'琥珀沙洲','egg',-266,69,-242,87,'琥珀色的石门','这里的恐龙蛋有好多种花纹。','#d69715'],
  [21,'雪松营地','pine',-105,-209,-82,-206,'红色小木屋旁','白雪上有彩色的车轮印。','#2394c6'],
  [24,'雪人山顶','snow',77,-289,57,-315,'大雪人的围巾','顺着雪地里的旗门，能滑到山脚。','#5876dd'],
  [25,'冰晶音乐厅','note',-14,-244,9,-264,'小冰琴旁','冰晶会唱歌，听完可以跟着弹！','#9263d6'],
  [26,'珊瑚船坞','boat',226,85,244,65,'蓝白色的救生圈','听，海上有小海豹在叫。','#2486ce'],
  [28,'云朵机场','plane',332,-86,309,-81,'停机坪旁','双翼小飞机，能穿过云里的圆环。','#e7594d'],
  [29,'鲸鱼湾','whale',349,17,369,19,'蓝鲸的尾巴','在鲸鱼湾，仔细看海面，有惊喜！','#057d9c']
].map(([id,name,icon,x,z,sx,sz,hint,story,color])=>({
  ...nodes[id],id,name,icon,npc:point(x,z),shell:point(sx,sz),hint,story,color
}))
export const place = id => places.find(p=>p.id===id)
export const districts=[
  {id:0,name:'星贝镇',x:0,z:0,icon:'garage',color:'#0877c8',home:0},
  {id:1,name:'恐龙谷',x:-290,z:-21,icon:'dino',color:'#dc7029',home:16},
  {id:2,name:'冰晶雪岭',x:0,z:-260,icon:'snow',color:'#5e6dda',home:25},
  {id:3,name:'飞鲸岛',x:292,z:0,icon:'plane',color:'#00a7a2',home:28}
]
export const area=id=>id<16?0:id<21?1:id<26?2:3
export const district=p=>districts[p.z<-170&&Math.abs(p.x)<174?2:p.x<-180?1:p.x>180?3:0]
export const reefs=[[-94,203,13],[-56,276,12],[42,306,15],[121,253,13],[53,177,6],[-38,244,5],[-10,219,5],[-142,298,14],[149,181,16],[93,290,8]]
  .map(([x,z,r])=>({x,z,r}))
export const shop = point(-9.6,15.1)
export const wheel = {x:-138,z:17,yaw:1.17,radius:13,height:16,offset:4.38}
export const ticket = point(wheel.x+9.2*Math.sin(wheel.yaw),wheel.z+9.2*Math.cos(wheel.yaw))
export const rideLength=21
export function gondola(time){
  const v=clamp(time/rideLength,0,1)
  const angle=(v-.57*Math.sin(2*Math.PI*v)/(2*Math.PI))*2*Math.PI-Math.PI/2
  const dx=wheel.radius*Math.cos(angle),c=Math.cos(wheel.yaw),s=Math.sin(wheel.yaw)
  const out=wheel.offset+.31
  return {angle,x:wheel.x+c*dx+out*s,z:wheel.z-s*dx+out*c,
    y:hill(wheel.x,wheel.z)+wheel.height+wheel.radius*Math.sin(angle)-.312}
}
export const startCar = {x:2.41,z:22.64,h:2.52}
export const startHero = {x:5.35,z:21.06,h:2.847}
export const start = () => ({car:{...startCar},hero:{...startHero},riding:false})

export function coast(x,z) {
  const a=x/164,b=z/146
  return 1 - Math.sqrt(Math.sqrt(a*a*a*a+b*b*b*b)) + .019*Math.sin(z*.12+x*.042)+.013*Math.sin(x*.169-z*.064)
}
function shelf(x,z,w,h){
  const a=x/w,b=z/h
  return Math.min(w,h)*(1-Math.sqrt(Math.sqrt(a*a*a*a+b*b*b*b)))
}
export function hill(x,z) {
  // Each fully crossed zone has a closed form. Most terrain vertices and
  // driving samples never need the other three height functions.
  if(z>=-40&&x>=-55&&x<=83)return 1.64
  if(x<=-255)return 4.4+smooth((-z-18)/106)*11.18+3.25*Math.cos((x+277)*.046)
  if(x>=246)return 3.68+smooth((-z-25)/71)*2.23+smooth((x-317)/33)*3.88
  const north=smooth((-z-143)/91),west=smooth((-x-176)/79),east=smooth((x-166)/80)
  const base=1.64+smooth((-z-40)/67)*(12+2*Math.cos(.036*x))
    + 2.9*smooth((x-83)/46)*smooth((29-z)/37)
    + 1.55*smooth((-x-55)/52)*smooth((-z+14)/51)
  let y=base
  if(north)y=mix(y,16.2+smooth((-z-206)/105)*15+5.64*Math.cos((x+19)*.021)*smooth((-z-175)/66),north)
  if(west)y=mix(y,4.4+smooth((-z-18)/106)*11.18+3.25*Math.cos((x+277)*.046),west)
  if(east)y=mix(y,3.68+smooth((-z-25)/71)*2.23+smooth((x-317)/33)*3.88,east)
  return y
}
export function bank(x,z) {
  if(x<-174)return shelf(x+290,z+18,97,153)+3.3*Math.sin(z*.105+x*.072)+2*Math.sin(x*.15)
  if(x>174)return shelf(x-292,z,101,135)+3.58*Math.cos(z*.132-x*.043)+2.1*Math.sin(x*.149)
  if(z<-174)return shelf(x,z+263,137,95)+4.24*Math.sin(x*.081+z*.056)
  const waterway=Math.abs(z-62-3*Math.sin(x*.06))
  const pond=(Math.hypot((x-32)*.91,(z+4)*1.07)-9.3)+Math.sin(x*.23+z*.11)
  return Math.min(coast(x,z)*136,(waterway-8.9)+Math.max(0,37-x)*.7,pond)
}
let raster
export function coastline(){
  if(raster)return raster
  // One 512 KiB depth field, shared by surf, foam and the aerial view.
  const w=512,h=256,b=new Uint8Array(w*h*4)
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const u=(i+.5)/w,v=(j+.5)/h,x=u*888-444,z=v*748-398
    let d=bank(x,z)
    if(z>151)for(const p of reefs){
      const dx=x-p.x,dz=z-p.z
      if(Math.abs(dx)+Math.abs(dz)<66)d=Math.max(d,p.r-Math.sqrt(dx*dx+dz*dz))
    }
    const index=(j*w+i)*4
    b[index]=Math.round(255*clamp((6-d)/42,0,1))
    b[index+3]=255
  }
  return raster={w,h,b}
}

const crossings=[[5,16],[4,19],[6,21],[8,22],[12,26],[8,27],[17,21],[22,28]]
export const bridges=crossings.map(([a,b])=>{
  const p=nodes[a],q=nodes[b],dx=q.x-p.x,dz=q.z-p.z,l=distance(p,q)
  return {a,b,p,q,ux:dx/l,uz:dz/l,len:l}
})
export function bridgeAt(x,z,margin=6.93){
  if(x>=-109&&x<=77&&z>=-104)return false
  for(const {p,ux,uz,len}of bridges){
    const dx=x-p.x,dz=z-p.z
    if(Math.abs(dx*uz-dz*ux)>margin)continue
    const t=dx*ux+dz*uz
    if(t>=0&&t<=len)return true
  }
  return false
}
export function ground(x,z,d=bank(x,z)) {
  if(d<=-2)return -1.48
  const y=hill(x,z)
  return d>=5?y:y-(1-smooth((d+2)/7))*(y+1.48)
}
export function span(x,z) {
  if(bridgeAt(x,z))return true
  if (z<45||z>80) return false
  return Math.abs(x-(59+(z-24)*19/71))<6.62 || Math.abs(x-(121-(z-32)*43/63))<7.6
}
export const onPier = (x,z) => z>=133.34 && z<=156.92 && Math.abs(x)<=2.93
export const floor = (x,z) => onPier(x,z)?1.77:span(x,z)?hill(x,z):ground(x,z)
export const safe = (x,z) => bank(x,z)>3.8 || span(x,z) || onPier(x,z)
export const tunnel = (x,z) => Math.abs(x)<7 && z<-54 && z>-93

// Extra knots give the coastal streets long, gentle arcs. Tunnels and the two
// bridge decks use straight centrelines so their edges coincide with the road.
const links = [
  [0,1], [0,2,[-29,28]], [0,11,[32,21]], [0,14,[-9,54],[-8,74],[1,93]],
  [1,3,[-27,-46],[-44,-44]], [1,10,[22,-28],[44,-33]], [1,7],
  [2,3,[-44,3],[-48,-18]],[2,4,[-82,28]], [2,15,[-44,48],[-52,71]],
  [3,5,[-89,-39]], [3,6,[-60,-61],[-76,-74]], [4,5,[-119,2]],
  [4,15,[-103,66]], [5,6,[-117,-64],[-104,-88]],
  [6,7,[-44,-117]], [7,8,[35,-114],[60,-110]],
  [8,9,[113,-81],[124,-60]], [8,10,[64,-74]], [9,10,[95,-42]],
  [9,12,[129,2]], [10,11,[51,-14],[53,4]], [11,12,[91,30]], [11,13], [12,13],
  [13,14,[48,109],[24,111]], [14,15,[-38,110]],
  ...crossings,
  [16,17,[-224,-73],[-240,-104]], [17,18,[-314,-124],[-343,-107]],
  [18,20,[-362,-24],[-340,7]], [20,19,[-326,89],[-293,99]],
  [19,16,[-225,36],[-240,4]], [16,20,[-271,3],[-313,12]],
  [21,23,[-113,-241],[-111,-280]], [23,24,[-36,-321],[10,-307],[42,-320]],
  [24,22,[99,-269],[76,-241]], [22,25,[39,-202],[16,-221]],
  [21,25,[-60,-202],[-33,-220]], [23,25,[-45,-293],[-35,-267]],
  [24,25,[36,-288],[26,-269]],
  [26,27,[212,40],[235,-2],[222,-38]], [27,28,[260,-103],[290,-110]],
  [28,29,[356,-67],[345,-30]], [29,30,[367,49],[350,80]],
  [30,26,[280,106]], [28,30,[316,-35],[318,32]]

]
function curve(a,b,c,d,t) {
  return b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)-a+d)))
}
const size=nodes.length
const costs=Array.from({length:size},(_,i)=>Array.from({length:size},(_,j)=>i===j?0:Infinity))
const next=costs.map((row,i)=>row.map((_,j)=>j))
export const roads=links.map(([from,to,...knots])=>{
  const p=[nodes[from],...knots.map(([x,z])=>point(x,z)),nodes[to]]
  const pts=[{...p[0],s:0}]
  for(let j=0;j<p.length-1;j++){
    const a=p[j-1]||p[j],b=p[j],c=p[j+1],d=p[j+2]||c
    const n=Math.ceil(distance(b,c)/1.65)
    for(let k=1;k<=n;k++){
      const v=k/n
      const pt=knots.length?point(curve(a.x,b.x,c.x,d.x,v),curve(a.z,b.z,c.z,d.z,v)):
        point(mix(b.x,c.x,v),mix(b.z,c.z,v))
      const last=pts.at(-1)
      pt.s=distance(pt,last)+last.s
      pts.push(pt)
    }
  }
  const length=pts.at(-1).s
  costs[from][to]=costs[to][from]=length
  const crossing=area(from)!==area(to)
  return {from,to,pts,length,crossing,bridge:crossing||to===13&&from!==14}
})
for(let k=0;k<size;k++)for(let i=0;i<size;i++)for(let j=0;j<size;j++){
  const via=costs[i][k]+costs[k][j]
  if(via<costs[i][j]){costs[i][j]=via;next[i][j]=next[i][k]}
}
export const roadDistance = (from,to)=>costs[from][to]
export const edge = (i,j)=>roads.find(r=>r.from===i&&r.to===j||r.from===j&&r.to===i)

const grid=new Map(), parts=[]
const cell=(x,z)=>Math.floor(x/12)+128*Math.floor(z/12)
for(const road of roads){
  for(let i=0;i<road.pts.length-1;i++){
    const a=road.pts[i],b=road.pts[i+1],dx=b.x-a.x,dz=b.z-a.z
    const part={a,b,i,road,dx,dz,inv:1/(dx*dx+dz*dz)}
    parts.push(part)
    const key=cell(a.x,a.z)
    for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
      const u=key+128*j+k
      if(!grid.has(u))grid.set(u,[])
      grid.get(u).push(part)
    }
  }
}
export function nearest(p) {
  let best=Infinity,seg,u=0
  const local=grid.get(cell(p.x,p.z))
  function search(set){
    for(const v of set){
      const {a,dx,dz,inv}=v
      const x=p.x-a.x,z=p.z-a.z
      const t=clamp((x*dx+z*dz)*inv,0,1)
      const d=(x-dx*t)**2+(z-dz*t)**2
      if (d<best){best=d;seg=v;u=t}
    }
  }
  if(local)search(local)
  if(best>100)search(parts)
  const {a,b,i,road,dx,dz}=seg
  return {x:a.x+dx*u,z:a.z+dz*u,dist:Math.sqrt(best),h:Math.atan2(dx,-dz),road,i,s:mix(a.s,b.s,u)}
}
export function pathFrom(p,goal) {
  const here=nearest(p), {road:r,s,i}=here
  const start=costs[r.from][goal]+s<costs[r.to][goal]+r.length-s?r.from:r.to
  const line=[point(p.x,p.z),point(here.x,here.z)]
  if(start===r.from)for(let j=i;j>=0;j--)line.push(r.pts[j])
  else for(let j=i+1;j<r.pts.length;j++)line.push(r.pts[j])
  for(let at=start;at!==goal;){
    const to=next[at][goal], path=edge(at,to)
    if(!path)throw Error('Disconnected street')
    if(path.from===at)for(let j=1;j<path.pts.length;j++)line.push(path.pts[j])
    else for(let j=path.pts.length-2;j>=0;j--)line.push(path.pts[j])
    at=to
  }
  const pts=[]
  let total=0
  for(const v of line){
    const d=pts.length?distance(pts.at(-1),v):0
    if(pts.length&&d<.06)continue
    total+=d
    pts.push({x:v.x,z:v.z,s:total})
  }
  return {pts,total,goal}
}
export function onPath(path,s){
  const pts=path.pts
  let i=0
  while(i<pts.length-2&&pts[i+1].s<s)i++
  const a=pts[i],b=pts[i+1]
  if(!b)return {...a,h:0}
  const u=clamp((s-a.s)/(b.s-a.s),0,1)
  return {x:mix(a.x,b.x,u),z:mix(a.z,b.z,u),h:bearing(a,b)}
}
