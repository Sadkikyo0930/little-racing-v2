import {start,places,place,safe,roadDistance,distance,wrap} from './island.mjs'

import {readBook,readMission} from './adventure.mjs'

// This wallet belongs only to the town. No family or race API is involved.
export const localKey='little-racing-v2.harbor.profile.v1'
export const friends=[
  ['小橘','cat',0xffa12b,0x23a5c1,0,'我是小橘，最爱坐摩天轮！','我数过了，摩天轮上有八个彩色小车厢。'],
  ['团团','panda',0xfff9e7,0xff714d,1,'你好！我给朋友们送点心。','车行的师傅说，改过的车还可以换回原样。'],
  ['桃桃','rabbit',0xffeadf,0xea648c,2,'我刚给花儿浇完水。','你看到金贝壳了吗？下车走过去，就能捡到！'],
  ['阿布','dog',0xd38446,0x3b88e5,6,'汪！跟着风跑真开心！','在山坡上松开油门，听听风的声音吧。'],
  ['星星','fox',0xf36b32,0x7956c7,8,'嘘，我在找白天的月亮。','我在望远镜里看到了海的另一边。'],
  ['泡泡','otter',0x99684c,0x26b6b2,9,'我是海边的小小领航员。','过了跨海大桥，就能去飞鲸岛。'],
  ['豆豆','bear',0xbc7d50,0x4fba64,10,'吃一个甜甜的橘子吧！','找到十一枚金贝壳，就能解锁极光贝车漆。'],
  ['米粒','chick',0xffd12a,0xf25556,14,'你好呀！想和我去兜风吗？','听到叮叮声，就是小火车进站啦。'],
  ['角角','rex',0x68ce8f,0xef7142,19,'恐龙蛋滚到哪儿去了？','我妈妈的窝，在橙色的石门旁。'],
  ['雪球','penguin',0x16447a,0x3d9ad9,25,'我能用冰晶弹出歌来！','记住冰晶上的数字，跟我一起弹。'],
  ['云朵','koala',0x9aafbc,0xb4559a,28,'我是飞行员云朵！','穿过八个星环，就能自由飞行啦！'],
  ['浪花','seal',0xfaebdc,0x0eabaa,26,'我在找小海豹。','从帆船码头开船，靠近它们就能救起来。']
].map(([name,kind,fur,shirt,home,welcome,chat],id)=>({id,name,kind,fur,shirt,home,welcome,chat}))

// Only the race garage owns vehicle entitlements. No model name coming from
// localStorage is trusted, including a previously equipped or borrowed car.
export const fleet=[
  ['tiger-kart','虎啸流星'],['monster-truck','雷霆巨兽'],['red','红色赛车'],
  ['turtle','海龟冲浪车'],['moto','闪电小摩托'],['frag_common','雷霆破晓'],
  ['frag_rare','秋名疾影'],['birthday-star-6','六星闪耀'],['bubble-rescue','泡泡消防车']
].map(([id,name],slot)=>({id,name,slot:slot===7?8:id==='bubble-rescue'?null:slot}))
export const vehicleSpec=id=>fleet.find(c=>c.id===id)
export const garageList=ids=>fleet.filter(v=>v.id==='red'||Array.isArray(ids)&&ids.includes(v.id))
export const tabs={paint:'车漆',wheel:'轮毂',tail:'车尾',kit:'动力'}
export const parts=[
  ['factory','paint','原厂色',0,0xf8faff,0xffffff],
  ['cherry','paint','樱桃红',0,0xdb2540,0xffe3a3],
  ['lagoon','paint','海盐蓝',20,0x1473d9,0xb1fbff],
  ['lemon','paint','柠檬黄',20,0xf5ab18,0x263a66],
  ['mint','paint','薄荷绿',25,0x0baf91,0xfff3af],
  ['grape','paint','葡萄紫',25,0x7944c9,0xffd6fe],
  ['peach','paint','蜜桃粉',25,0xf26991,0xffe1bc],
  ['night','paint','星夜黑',35,0x202844,0xffbd22],
  ['pearl','paint','极光贝',0,0x27dfef,0xff8fdf,'找到 11 枚金贝壳'],
  ['foam','paint','泡泡糖',0,0xd591f8,0x7effff,'完成小恐龙泡泡浴'],
  ['frost','paint','雪花蓝',0,0x94dfff,0xffffff,'完成雪岭穿旗赛'],
  ['stock','wheel','原厂轮',0,0xe5f3ff],['gold','wheel','太阳花',30,0xffb521],
  ['aqua','wheel','冰蓝圈',30,0x00cdff],['ruby','wheel','糖果星',40,0xfc5386],
  ['classic','tail','经典款',0,0x58829e],['flag','tail','冲浪小旗',25,0xff7735],
  ['wing','tail','闪电尾翼',45,0x06b4e8],['rocket','tail','火箭背包',70,0xc34ffc],
  ['cone','tail','甜筒车饰',0,0xf0558c,0,'完成冰淇淋巡游'],
  ['eco','kit','轻快',0,0x24b480,0,'起步柔和，适合看风景'],
  ['boost','kit','小旋风',55,0xffac17,0,'起步更快，刹车更灵'],
  ['turbo','kit','流星',95,0xff654a,0,'提速更快，最高时速提高']
].map(([id,tab,name,cost,rgb,trim,hint])=>({id,tab,name,cost,rgb,trim,hint}))
// Suggested looks are previews only. Each item keeps its original price,
// ownership check and confirmation, including when it is used on another car.
export const looks={
  'tiger-kart':['黑金猛虎','night','gold','wing'],
  'monster-truck':['火山救援','cherry','gold','rocket'],
  red:['海风快递','lagoon','aqua','flag'],
  turtle:['薄荷海湾','mint','gold','flag'],
  moto:['赤焰流光','cherry','ruby','wing'],
  frag_common:['紫电星河','grape','aqua','rocket'],
  frag_rare:['秋日山路','lemon','gold','wing'],
  'birthday-star-6':['金色星夜','night','gold','wing'],
  'bubble-rescue':['草莓泡泡','peach','ruby','flag']
}
export const part=id=>parts.find(p=>p.id===id)
const earned=id=>['pearl','frost','cone','foam'].includes(id)
const standard=parts.filter(p=>!p.cost&&!earned(p.id)).map(p=>p.id)
export const defaultBuild=(car='red')=>({paint:car==='red'?'cherry':'factory',wheel:'stock',tail:'classic',kit:'eco'})
export const stats=kit=>kit==='turbo'?{speed:23,accel:11.7,brake:22}:kit==='boost'?{speed:18,accel:10.7,brake:21}:{speed:18,accel:7.5,brake:16}
export function fresh(){
  const builds=Object.fromEntries(fleet.map(v=>[v.id,defaultBuild(v.id)]))
  return {version:1,...start(),coins:0,trips:0,positions:friends.map(f=>f.home),
    job:null,mission:null,book:{},buddy:false,glow:false,shells:[],owned:[...standard],vehicle:'red',source:null,builds,build:builds.red,visited:[0]}
}
export function switchCar(s,id,garage){
  if(!vehicleSpec(id)||!garage?.some(v=>v.id===id)||s.job||s.mission)return false
  s.vehicle=id
  s.build=s.builds[id]
  return true
}
export function syncGarage(s,garage,current){
  const fromRace=garage.some(v=>v.id===current)?current:'red'
  // Respect the town selection between visits, but follow a newly equipped
  // racing car and always drop a car no longer present in the garage.
  if(s.source!==fromRace||!garage.some(v=>v.id===s.vehicle))s.vehicle=fromRace
  if(s.mission?.id==='wash'&&s.vehicle!=='bubble-rescue')s.mission=null
  s.source=fromRace
  s.build=s.builds[s.vehicle]
}
function validPose(p){
  return p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&Number.isFinite(p.h)&&safe(p.x,p.z)
}
function integer(n){return Number.isSafeInteger(n)&&n>=0?Math.min(n,9999999):0}
function subset(a,allowed){
  return Array.isArray(a)?allowed.filter(v=>a.includes(v)):[]
}
export function decode(s){
  const v=fresh()
  if(!s||s.version!==1)return v
  v.coins=integer(s.coins)
  v.trips=integer(s.trips)
  const ids=places.map(p=>p.id)
  v.visited=[...new Set([0,...subset(s.visited,ids)])]
  v.shells=subset(s.shells,ids)
  v.book=readBook(s.book)
  v.buddy=s.buddy===true&&!!v.book.nest
  v.glow=s.glow===true&&!!v.book.lights
  v.owned=[...new Set([...standard,...subset(s.owned,parts.map(p=>p.id).filter(x=>!earned(x)))])]
  if(v.shells.length>=11)v.owned.push('pearl')
  if(v.book.sundae)v.owned.push('cone')
  if(v.book.rally)v.owned.push('frost')
  if(v.book.wash)v.owned.push('foam')
  for(const car of fleet){
    const build=s.builds?.[car.id]??(car.id==='red'?s.build:null)
    for(const slot of Object.keys(tabs)){
      const id=build?.[slot]
      if(v.owned.includes(id)&&part(id)?.tab===slot)v.builds[car.id][slot]=id
    }
  }
  v.vehicle=vehicleSpec(s.vehicle)?.id??'red'
  v.source=vehicleSpec(s.source)?.id??null
  v.build=v.builds[v.vehicle]
  if(Array.isArray(s.positions)&&[8,friends.length].includes(s.positions.length)&&new Set(s.positions).size===s.positions.length&&s.positions.every(id=>ids.includes(id))){
    v.positions=s.positions.slice()
    const j=s.job
    for(const f of friends.slice(v.positions.length)){
      const available=ids.filter(id=>!v.positions.includes(id)&&id!==j?.to)
      v.positions.push(available.includes(f.home)?f.home:available[0])
    }
    if(j&&Number.isInteger(j.who)&&friends[j.who]&&ids.includes(j.to)&&!v.positions.includes(j.to))v.job={who:j.who,to:j.to}
  }
  for(const key of ['car','hero']){
    const p=s[key]
    if(validPose(p))v[key]={x:p.x,z:p.z,h:wrap(p.h)}
  }
  v.riding=s.riding===true&&validPose(s.car)
  v.mission=readMission(s,v)
  return v
}
export function loadProfile(storage,key=localKey){
  try{return decode(JSON.parse(storage.getItem(key)))}catch{return fresh()}
}
export function saveProfile(storage,data,key=localKey){
  try{storage.setItem(key,JSON.stringify(data));return true}catch{return false}
}
export function offer(s,who){
  if(s.job||s.mission||!Number.isInteger(who)||!friends[who])return null
  const choices=places.filter(p=>!s.positions.includes(p.id))
  const preferred=[4,12,15,21,18,14,1,8,16,24,29,9][who]
  const goal=choices.find(p=>p.id===preferred)??choices[(who+s.trips)%choices.length]
  return goal?{who,to:goal.id}:null
}
export function fare(s,j=s.job){
  if(!j)return 0
  const d=roadDistance(s.positions[j.who],j.to)
  return 25+5*Math.ceil(d/35)
}
export function accept(s,who){
  const j=offer(s,who)
  if(!j||s.riding||distance(s.hero,place(s.positions[who]).npc)>6.35)return false
  s.job=j
  return true
}
export function complete(s,speed){
  const j=s.job
  if(!j||!s.riding||!(Math.abs(speed)<=2.8)||distance(s.car,place(j.to))>8.6)return false
  const reward=fare(s)
  s.positions[j.who]=j.to
  s.trips++
  s.coins+=reward
  s.job=null
  return {...j,reward}
}
export function collect(s,p){
  if(s.riding||s.shells.includes(p.id)||distance(s.hero,p.shell)>2.15)return false
  s.coins+=10
  s.shells.push(p.id)
  if(s.shells.length>=11&&!s.owned.includes('pearl'))s.owned.push('pearl')
  return true
}
export function equip(s,id){
  const item=part(id)
  if(!item||s.build[item.tab]===id)return false
  if(!s.owned.includes(id)){
    if(earned(id)||s.coins<item.cost)return false
    s.coins-=item.cost
    s.owned.push(id)
  }
  s.build[item.tab]=id
  return true
}
