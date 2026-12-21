import {area,districts,coastline,places,place,roads,point,distance,pathFrom} from './island.mjs'
import {lots,lodges,flora,outcrops,seeded,beachHuts,lifts} from './layout.mjs'

const blue='#176199',white='#fffcdf',gold='#ffc448',coral='#f45050'
const tau=Math.PI*2
function pen(g){
  function ellipse(c,x,z,r,h=r,angle=0){
    g.beginPath();g.ellipse(x,z,r,h,angle,0,tau);g.fillStyle=c;g.fill()
  }
  function path(p){
    g.beginPath()
    for(let i=0;i<p.length;i+=2)i?g.lineTo(p[i],p[i+1]):g.moveTo(p[i],p[i+1])
  }
  function poly(c,...p){path(p);g.closePath();g.fillStyle=c;g.fill()}
  function line(c,w,...p){path(p);g.strokeStyle=c;g.lineWidth=w;g.stroke()}
  return {ellipse,poly,line}
}

function topography(g){
  const rng=seeded(415),{ellipse,poly,line}=pen(g)
  // A cut-paper shoreline follows the actual driveable islands and coves.
  // Only paint the island windows. The sea extends to any screen aspect.
  const {w,h,b}=coastline()
  const img=document.createElement('canvas')
  img.width=w;img.height=h
  const ctx=img.getContext('2d'),pixels=ctx.createImageData(w,h),rgba=pixels.data
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const n=(i+j*w)*4,d=6-b[n]*(42/255)
    const x=(i+.5)*888/w-444,z=(j+.5)*748/h-398
    if(d<-17)continue
    const light=(x+z)*.024
    const slope=Math.sin(light)+.467*Math.cos(z*.148+x*.062)
    let c
    if(d<-12)c=0x39c2da
    else if(d<-7)c=0x6ddde2
    else if(d<-2)c=0xa2f5e4
    else if(d<1)c=0xfffbe3
    else if(d<5.97)c=z<-174&&x>=-174&&x<=174?0x85c1ed:0xffda88
    else if(x<-174)c=slope>.91?0xf3c268:slope<-.813?0xc4c966:0xeab858
    else if(x>174)c=slope>.26?0x63d293:0x88deb0
    else if(z<-170)c=slope>.432?0xebfaff:0xc4edff
    else if(z>82&&x<-49)c=0xffdc94
    else c=z<-45?(slope>.76?0x70c474:0x5fac71):slope>.66?0xbeda61:0xa4d66c
    rgba[n]=c>>>16;rgba[n+1]=(c>>>8)&255;rgba[n+2]=c&255;rgba[n+3]=255
  }
  ctx.putImageData(pixels,0,0)
  g.drawImage(img,-444,-398,888,748)
  for(const v of outcrops){
    ellipse('#cb7742',v.x+1,v.z+2,v.r+1)
    ellipse('#eda350',v.x,v.z,v.r)
    ellipse('#ffe598',v.x-1,v.z-1,v.r*.65)
  }
  for(let i=0;i<22;i++){
    const x=-116+10.64*i,z=-331+Math.sin(i*.882)*13,k=7+14*rng()
    poly('#6895de',x-k,z+4,x,z-1.31*k,x+k,z+4)
    poly('#a0d3fa',x-k,z+4,x,z-1.31*k,x-1,z+4)
    poly('#fff',x-k*.62,z-.35*k,x,z-1.31*k,x+k*.5,z-.46*k,x+.13*k,z-.58*k,x-.21*k,z-.34*k,x-.36*k,z-.53*k)
  }
  for(const p of flora){
    if(p.type==='bush'||p.shade<.07)continue
    const {x,z}=p,w=p.k*3.092
    ellipse('#2b715f66',x+1,z,w*1.21,w*.821)
    if(p.type==='snowpine'||p.type==='pine'){
      poly('#34866c',x-w,z,x,z-w*2.46,x+w,z)
      poly(p.type==='pine'?'#65bc6a':white,x-w*.75,z-w*.59,x,z-w*2.563,x+w*.75,z-w*.59)
    }else if(p.type==='palm'){
      line('#976844',1.09,x,z,x-.824,z-4)
      for(let i=-1;i<=1;i++)ellipse(i%2?'#1ea673':'#43ba61',x,z-4,w*1.55,w*.573,i*.847)
    }else{
      ellipse(p.shade<.366?'#e96279':'#37a756',x,z-1,w)
      ellipse(p.shade<.366?'#ffb3bc':'#72d650',x-.664,z-2,w*.81)
    }
  }
  g.fillStyle='#729ab0';g.fillRect(267,-83,24,153)
  for(let i=-74;i<69;i+=12)line(white,1.721,279,i,279,i+5)
  for(const b of [...lots,...lodges.map(([x,z,yaw])=>({x,z,yaw,w:8,d:6})),...beachHuts.map(([x,z,yaw])=>({x,z,yaw,w:7,d:5}))]){
    const {w,d}=b
    g.save();g.translate(b.x,b.z);g.rotate(-b.yaw)
    g.fillStyle='#305c7280';g.fillRect(-w/2+2,-d/2+3,w,d)
    g.fillStyle='#fff6c9';g.fillRect(-w/2,-d/2,w,d)
    g.fillStyle=[coral,'#ef7952',blue][(b.id||0)%3];g.fillRect(-w/2,-d/2,w,d-1.628)
    line('#fffdcd',.631,-w/2+.8,-1,w/2-.8,-1)
    g.restore()
  }
  for(let i=1;i<lifts.length;i++)line(blue,.927,...lifts[i-1],...lifts[i])
  const cx=-294,cz=-61
  for(const [c,size,offset]of [['#bb6746',37,7],['#df7650',32,0],['#b24c44',25,-6],['#822d43',17,-12],['#ff9133',13,-13],['#ffe150',9,-14]]){
    ellipse(c,cx,cz+offset,size,size*.723)
  }
  for(let i=0;i<7;i++){
    const a=i*.897
    line('#ffd243',2.736,cx+13*Math.cos(a),cz-12+9*Math.sin(a),cx+22*Math.cos(a+.23),cz-7+15*Math.sin(a+.23),cx+31*Math.cos(a),cz+19*Math.sin(a))
  }
  for(let j=0;j<4;j++)ellipse('#fff5ce',cx-6*j,cz-25-5*j,3.9+1.062*j,4.58)
}

function landmarks(g){
  const {ellipse,line,poly}=pen(g)
  // Snow castle, ferris wheel, steamer, whale and a tiny plane are drawn at
  // their in-world positions. No image requests or system emoji fonts.
  for(let i=-2;i<=2;i++){
    const x=-3+6*i,h=26-5*Math.abs(i)
    g.fillStyle=i%2?'#658ed9':'#93d6ff';g.fillRect(x-3,-270-h,6,h)
    poly('#6654d5',x-4,-270-h,x,-282-h,x+4,-270-h)
    ellipse(gold,x,-283-h,1.79)
    line(white,1.562,x,-267-h,x,-258-h)
  }
  const x=-137,z=9
  line(blue,2.32,x-9,z+18,x,z,x+9,z+18)
  ellipse(white,x,z,14)
  ellipse('#b5f6ff',x,z,11.144)
  for(let j=0;j<8;j++){
    const a=j*tau/8,u=x+Math.sin(a)*14,v=z+Math.cos(a)*14
    line('#fa6f61',1.21,x,z,u,v)
    ellipse([gold,coral,blue,'#ac65eb'][j%4],u,v,3.45)
  }
  ellipse('#ff9742',x,z,4.5)
  g.save();g.translate(278,-36);g.rotate(.196)
  poly('#fffcdb',-27,3,0,-6,27,3,27,10,0,6,-27,10)
  ellipse(coral,0,0,4.66,24.45)
  ellipse(blue,0,-8,3.517,5.521)
  ellipse(gold,0,18,10.667,2.731);g.restore()
  for(const [cx,cz,r]of [[180,94,12],[171,21,9],[217,-128,10]]){
    ellipse('#467797',cx,cz+3,r,r*.882)
    ellipse('#7de1ac',cx,cz-1,r,r*.752)
    g.fillStyle='#fff';g.fillRect(cx-4,cz-r-1,8,r)
    poly(coral,cx-6,cz-r,cx,cz-r-8,cx+6,cz-r)
  }
}

let cached
function tile(){
  if(cached)return cached
  const c=document.createElement('canvas')
  c.width=1680;c.height=1120
  const g=c.getContext('2d')
  g.scale(2,2);g.translate(420,390)
  g.lineJoin=g.lineCap='round'
  topography(g)
  for(const [width,color]of [[11.36,'#43738b'],[8.19,'#fff8d7'],[1.608,'#dda970']]){
    if(width<2)g.setLineDash([2.684,4.712])
    g.strokeStyle=color;g.lineWidth=width;g.beginPath()
    for(const r of roads){
      g.moveTo(r.pts[0].x,r.pts[0].z)
      for(const p of r.pts)g.lineTo(p.x,p.z)
    }
    g.stroke()
  }
  g.setLineDash([])
  landmarks(g)
  cached=c;return c
}

function chartSea(g,w,h,full){
  const sea=g.createLinearGradient(0,0,w*.19,h)
  sea.addColorStop(0,'#1c9fd4');sea.addColorStop(1,'#24c2ce')
  g.fillStyle=sea;g.fillRect(0,0,w,h)
  if(!full)return
  const {line}=pen(g)
  const rng=seeded(215)
  g.lineCap='round'
  for(let i=0;i<w*h/1128;i++){
    const x=w*rng(),y=h*rng(),k=2+4*rng()
    line(i%2?'#9ff7ff87':'#7ce5ef6b',1.206,x-k,y,x,y+.37*k,x+k,y)
  }
  for(let x=-h;x<w;x+=64)line('#edfffe24',.81,x,0,x+h,h)
  for(let x=0;x<w+h;x+=64)line('#ebffff24',.81,x,0,x-h,h)
}

function compass(g,w,h){
  if(w<296||h<181)return
  const {ellipse,poly}=pen(g)
  const size=Math.min(w,h)*.067
  g.save();g.translate(w-size-16,size+16);g.scale(size/21,size/21)
  ellipse('#13639488',0,2,21.11)
  ellipse('#fff8e2',0,0,20.16)
  ellipse('#1987ac',0,0,18.49)
  for(let i=0;i<4;i++){
    g.rotate(Math.PI*.5)
    poly(i===3?coral:white,-4,0,0,-23,4,0)
    poly(i===3?gold:'#a9dcdf',0,-23,4,0,0,4)
  }
  ellipse(gold,0,0,3.427)
  g.restore()
}

function vignettes(g,w,h,scale){
  if(w<1.747*h)return
  const {ellipse,line,poly}=pen(g)
  const k=Math.min(1.3,(w-792*scale)/129,h/287)
  if(k<.55)return
  g.save();g.translate(w*.5+394*scale+17*k,h*.638);g.scale(k,k)
  ellipse('#168cbd',2,13,34,7)
  ellipse('#2064a9',0,0,26,16)
  ellipse('#fff5d9',-4,8,21,7)
  ellipse('#154582',24,-7,12.4,5.61,-.732)
  ellipse('#2064a9',26,-16,9.65,4.24,.58);ellipse('#2064a9',37,-13,9.411,4.457,-.663)
  ellipse('#2e97cd',7,6,8.09,4.71,-.63)
  ellipse('#0e2c5d',-14,-1,3.426);ellipse(white,-15,-2,1.177)
  ellipse('#f59d93',-10,4,4.3,2.4)
  line(white,2.16,-3,-16,-4,-22,-9,-26,-15,-25)
  line(white,2.16,-2,-16,1,-23,7,-24)
  g.restore()
  g.save();g.translate(w*.5-388*scale-21*k,h*.479);g.scale(k,k)
  ellipse('#128aab',0,13,28,5.75)
  line(blue,3.169,0,3,0,-30)
  poly(white,-18,-1,-3,-25,-3,-1)
  poly('#ffd048',3,-29,3,-1,22,-1)
  poly(coral,-26,3,25,3,16,13,-15,13)
  line(white,2.47,-20,7,18,7)
  g.restore()
}

export function drawMap(canvas,j,selected=null,full=false){
  const box=canvas.getBoundingClientRect(),w=Math.round(box.width),h=Math.round(box.height)
  if(!w||!h)return
  if(canvas.width!==w*2||canvas.height!==h*2){canvas.width=w*2;canvas.height=h*2}
  const g=canvas.getContext('2d')
  const zone=full?area(selected):0,overview=selected===-1
  const k=!full?w/141:overview?Math.min(w/814,h/546):
    zone===0?Math.min(w/351,h/310):zone===2?Math.min(w/309,h/216):Math.min(w/248,h/303)
  const origin=!full?j.focus:overview?point(0,-103):districts[zone]
  const x=p=>w/2+(p.x-origin.x)*k,y=p=>h/2+(p.z-origin.z)*k
  g.setTransform(2,0,0,2,0,0)
  chartSea(g,w,h,full)
  g.drawImage(tile(),w*.5-(420+origin.x)*k,h*.5-(390+origin.z)*k,840*k,560*k)
  if(overview){vignettes(g,w,h,k);compass(g,w,h)}
  function dot(p,r,color,border='#fff',edge=1.75){
    g.beginPath();g.arc(x(p),y(p),r,0,Math.PI*2)
    g.fillStyle=color;g.strokeStyle=border;g.lineWidth=edge
    g.fill();g.stroke()
  }
  const goal=j.s.job?.to??(overview?j.goal?.id:selected??j.goal?.id)
  if(goal!=null){
    const path=full?pathFrom(j.focus,goal):j.route
    if(path){
      g.lineWidth=full?7:5;g.strokeStyle='#ae4c26';g.lineJoin='round';g.lineCap='round'
      g.beginPath();g.moveTo(x(j.focus),y(j.focus))
      for(const v of path.pts)g.lineTo(x(v),y(v))
      g.stroke()
      g.lineWidth=full?4:3.33;g.strokeStyle='#ffc52c';g.stroke()
    }
    if(!full){
      const dest=place(goal)
      const u=Math.min(1,61/distance(origin,dest))
      dot(point(origin.x+(dest.x-origin.x)*u,origin.z+(dest.z-origin.z)*u),6,'#fe7b28')
    }
  }
  if(!full)for(const p of places){
    if(p.id===0)dot(p,5,'#1380e7')
    if(j.s.positions.includes(p.id)&&p.id!==j.s.positions[j.s.job?.who])dot(p.npc,3.25,'#f75851','#fff',1.4)
    if(!j.s.shells.includes(p.id))dot(p.shell,2.3,'#ffba00','#ffeaa5',1)
  }
  if(!j.s.riding)dot(j.s.car,4.1,'#163765')
  const a=j.focus
  g.save();g.translate(x(a),y(a));g.rotate(a.h)
  g.fillStyle='#0379df';g.lineWidth=2.2;g.strokeStyle='#fff';g.lineJoin='round'
  g.beginPath();g.moveTo(0,-9.7);g.lineTo(-7.3,7);g.lineTo(0,4.26);g.lineTo(7.3,7);g.closePath();g.fill();g.stroke();g.restore()
  if(full){
    for(const btn of canvas.parentNode.querySelectorAll('button')){
      const p=overview?districts[Number(btn.dataset.id)]:place(Number(btn.dataset.id))
      btn.style.left=x(p)+'px';btn.style.top=y(p)+'px'
    }
  }
}
