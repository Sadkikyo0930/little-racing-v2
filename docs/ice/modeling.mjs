import * as T from './three.mjs'

// Locally authored, vertex-coloured meshes. One shared draw per piece of scenery,
// irrespective of the palette size. Coordinates use Y up and +Z for the front.
const primitives = new Map()
function cached(id, factory){
  if(!primitives.has(id))primitives.set(id,factory())
  return primitives.get(id)
}
const v=new T.Vector3(),v2=new T.Vector3(),yAxis=new T.Vector3(0,1,0)
const matrix=new T.Matrix4(),normalMatrix=new T.Matrix3()
const euler=new T.Euler(),quat=new T.Quaternion(),scale=new T.Vector3(),position=new T.Vector3()
const rgb=new T.Color()
const colors = new Map()
export function tint(color,factor){
  return rgb.set(color).multiplyScalar(factor).getHex()
}
function colorOf(c){
  if(!colors.has(c))colors.set(c,new T.Color(c))
  return colors.get(c)
}
export function transform(x,y,z,yaw=0,s=1){
  return new T.Matrix4().makeRotationY(yaw).scale(scale.set(s,s,s)).setPosition(x,y,z)
}
export class Clay {
  constructor(){
    this.points=[];this.normals=[];this.colors=[];this.indices=[]
  }
  add(g, m, c=0xffffff, occlusion=0){
    const {position:p,normal:n,color:col}=g.attributes
    const b=this.points.length/3,base=colorOf(c)
    normalMatrix.getNormalMatrix(m)
    for(let i=0;i<p.count;i++){
      v.fromBufferAttribute(p,i)
      const ao=occlusion ? Math.min(1,1-occlusion*(.5-v.y)) : 1
      v.applyMatrix4(m);this.points.push(v.x,v.y,v.z)
      v.fromBufferAttribute(n,i).applyNormalMatrix(normalMatrix)
      this.normals.push(v.x,v.y,v.z)
      if(col)this.colors.push(col.getX(i)*base.r*ao,col.getY(i)*base.g*ao,col.getZ(i)*base.b*ao)
      else this.colors.push(base.r*ao,base.g*ao,base.b*ao)
    }
    const index=g.index?.array
    if(index)for(let i=0;i<index.length;i++)this.indices.push(index[i]+b)
    else for(let i=0;i<p.count;i++)this.indices.push(b+i)
    return this
  }
  part(g,c,x,y,z,w,h,d,rx=0,ry=0,rz=0,ao=0){
    quat.setFromEuler(euler.set(rx,ry,rz,'YXZ'))
    matrix.compose(position.set(x,y,z),quat,scale.set(w,h,d))
    return this.add(g,matrix,c,ao)
  }
  box(c,x,y,z,w,h,d,rx=0,ry=0,rz=0,ao=.1){
    return this.part(cached('box',()=>new T.BoxGeometry()),c,x,y,z,w,h,d,rx,ry,rz,ao)
  }
  round(c,x,y,z,w,h,d,r=.08,rx=0,ry=0,rz=0){
    return this.part(cached('round'+r,()=>new T.RoundedBoxGeometry(1,1,1,1,r)),c,x,y,z,w,h,d,rx,ry,rz,.17)
  }
  // Egg and rock dimensions are radii. Box dimensions are full extents.
  egg(c,x,y,z,w,h,d,rx=0,ry=0,rz=0,steps=10){
    return this.part(cached('egg'+steps,()=>new T.SphereGeometry(1,steps,Math.max(4,Math.floor(steps*.67)))),c,x,y,z,w,h,d,rx,ry,rz,.125)
  }
  rock(c,x,y,z,w,h,d,rx=0,ry=0,rz=0,detail=0){
    return this.part(cached('rock'+detail,()=>new T.IcosahedronGeometry(1,detail)),c,x,y,z,w,h,d,rx,ry,rz,.16)
  }
  cylinder(c,x,y,z,top,bottom,h,sides=8,rx=0,ry=0,rz=0,ao=.17,faceted=false){
    const k=Math.max(top,bottom),a=Math.round(top/k*100)/100,b=Math.round(bottom/k*100)/100
    const geo=cached(['c',sides,a,b,faceted].join(','),()=>{
      const p=new T.CylinderGeometry(a,b,1,sides)
      if(!faceted)return p
      const q=p.toNonIndexed();q.computeVertexNormals();return q
    })
    return this.part(geo,c,x,y,z,k,h,k,rx,ry,rz,ao)
  }
  ring(c,x,y,z,r,tube,rx=0,ry=0,rz=0,sides=22){
    const k=+(tube/r).toFixed(3)
    return this.part(cached('tor'+sides+'-'+k,()=>new T.TorusGeometry(1,k,6,sides)),c,x,y,z,r,r,r,rx,ry,rz)
  }
  beam(c,a,b,r,sides=6,box=false){
    const va=v.set(...a),vb=v2.set(...b)
    position.lerpVectors(va,vb,.5)
    vb.sub(va)
    const len=vb.length()
    if(len<.0001)return this
    quat.setFromUnitVectors(yAxis,vb.normalize())
    matrix.compose(position,quat,scale.set(r,len,r))
    const geo=box?cached('box',()=>new T.BoxGeometry()):cached('beam'+sides,()=>new T.CylinderGeometry(1,1,1,sides,1,true))
    return this.add(geo,matrix,c,.04)
  }
  tri(c,a,b,d,flip=false){
    const base=this.points.length/3
    const color=colorOf(c)
    const u=v.set(b[0]-a[0],b[1]-a[1],b[2]-a[2])
    const w=v2.set(d[0]-a[0],d[1]-a[1],d[2]-a[2])
    u.cross(w).normalize()
    if(flip)u.negate()
    for(const pt of [a,b,d]){
      this.points.push(...pt);this.colors.push(color.r,color.g,color.b);this.normals.push(u.x,u.y,u.z)
    }
    if(flip)this.indices.push(base+2,base+1,base)
    else this.indices.push(base,base+1,base+2)
    return this
  }
  quad(c,a,b,d,e,flip=false){
    return this.tri(c,a,b,d,flip).tri(c,a,d,e,flip)
  }
  geometry(){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.points,3))
    g.setAttribute('normal',new T.Float32BufferAttribute(this.normals,3))
    g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3))
    g.setIndex(this.indices)
    return g
  }
  mesh(mat){return new T.Mesh(this.geometry(),mat)}
}

export function starGeometry(outer=1,inner=.53){
  const kit=new Clay(), points=[]
  for(let i=0;i<10;i++){
    const a=Math.PI*.2*i,r=i%2?inner:outer
    points.push([-Math.sin(a)*r,Math.cos(a)*r,0])
  }
  for(let i=0;i<10;i++){
    const a=points[i],b=points[(i+1)%10],gold=i%2?0xffad10:0xffdf22
    kit.tri(gold,a,b,[0,0,outer*.34]).tri(gold,b,a,[0,0,-outer*.34])
  }
  return kit.geometry()
}

// Small static objects are baked into spatial cells, and repeated motifs use
// instancing instead of thousands of per-object matrix updates each frame.
export class Scenery {
  constructor(group,mat){
    this.group=group;this.mat=mat;this.cells=new Map();this.instances=new Map();this.dynamic=[]
  }
  tile(key){
    if(!this.cells.has(key))this.cells.set(key,new Clay())
    return this.cells.get(key)
  }
  stamp(shape,pos,yaw=0,s=1,color=0xffffff){
    const key=Math.floor(pos.x/45)+','+Math.floor(pos.z/45)
    this.tile(key).add(shape,transform(pos.x,pos.y,pos.z,yaw,s),color)
  }
  repeat(geo,m,tint=0xffffff){
    if(!this.instances.has(geo))this.instances.set(geo,[])
    this.instances.get(geo).push([m,tint])
  }
  commit(){
    for(const g of this.cells.values()){
      const mesh=g.mesh(this.mat)
      mesh.castShadow=true
      mesh.matrixAutoUpdate=false
      this.group.add(mesh)
    }
    this.cells.clear()
    for(const [geo,transforms]of this.instances){
      const mesh=new T.InstancedMesh(geo,this.mat,transforms.length)
      transforms.forEach(([m,c],i)=>{
        mesh.setMatrixAt(i,m)
        if(c!==0xffffff||mesh.instanceColor)mesh.setColorAt(i,colorOf(c))
      })
      const detail=(geo.index?.count||geo.attributes.position.count)/3
      const range=detail>1800?95:detail>300?143:detail>160?122:206
      const far=transforms.length>520
      mesh.castShadow=!far
      mesh.frustumCulled=false
      const data=transforms.map(([m,c])=>({m,x:m.elements[12],z:m.elements[14],c:colorOf(c)}))
      this.dynamic.push({data,mesh,range2:range*range,far})
      this.group.add(mesh)
    }
    this.instances.clear()
    this.forward=new T.Vector3()
    this.anchor=new T.Vector3(1e3,1e3,1e3)
    this.lastDirection=new T.Vector3();this.lastAspect=0
  }
  cull(camera){
    const p=camera.position,f=camera.getWorldDirection(this.forward)
    if(camera.aspect===this.lastAspect&&p.distanceToSquared(this.anchor)<2&&this.lastDirection.dot(f)>.994)return
    this.lastAspect=camera.aspect
    this.anchor.copy(p);this.lastDirection.copy(f)
    const limit=Math.cos(Math.atan(Math.tan(camera.fov*Math.PI/360)*camera.aspect/camera.zoom)+.19)
    for(const {mesh,data,range2,far}of this.dynamic){
      let drawn=0
      for(const item of data){
        const dx=item.x-p.x,dz=item.z-p.z,r2=dx*dx+dz*dz
        if(r2>range2)continue
        if(r2>42*42&&dx*f.x+dz*f.z<Math.sqrt(r2)*limit-15)continue
        if(far&&r2<29*29)continue
        mesh.setMatrixAt(drawn,item.m)
        if(mesh.instanceColor)mesh.setColorAt(drawn,item.c)
        drawn++
      }
      mesh.count=drawn;mesh.visible=drawn>0
      if(drawn){
        mesh.instanceMatrix.needsUpdate=true
        if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
      }
    }
  }
}

export async function texture(name,repeat=true) {
  const img=new Image()
  img.decoding='async'
  img.src=new URL('./art/'+name+'.webp',import.meta.url).href
  await img.decode()
  const tex=new T.Texture(img)
  tex.colorSpace=T.SRGBColorSpace
  if(repeat){tex.wrapS=tex.wrapT=T.MirroredRepeatWrapping;tex.anisotropy=4}
  tex.needsUpdate=true
  return tex
}
export function stripGeometry(vertices,uv,colors,columns=2,flip=false){
  const g=new T.BufferGeometry(),idx=[]
  for(let i=0;i<vertices.length/3-columns;i++){
    if((i+1)%columns===0)continue
    const b=i+columns
    if(flip)idx.push(i,i+1,b,b,i+1,b+1)
    else idx.push(i,b,i+1,b,b+1,i+1)
  }
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  if(uv.length)g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  if(colors.length)g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setIndex(idx)
  g.computeVertexNormals();g.computeBoundingSphere()
  return g
}
