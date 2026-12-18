// Optional offline build. Node 24, sharp 0.35.6 and meshoptimizer 0.24.0.
// Input models are read-only. Only the two *-mobile.glb files are regenerated.
const fs = require('node:fs'), path = require('node:path')
const assert = require('node:assert/strict')
const sharp = require('sharp')
const encoder = require('meshoptimizer').MeshoptEncoder
const assets=path.resolve(__dirname,'../docs/assets')+'/',src=assets+'karts/'
const codec='EXT_meshopt_compression'
const pad=x=>(x+3)&~3
async function pack(id,sizes) {
 const b=fs.readFileSync(src+id+'-final.glb')
 const n=b.readUInt32LE(12)
 const json=JSON.parse(b.toString('utf8',20,20+n))
 let data=b.subarray(n+28)
 // Reuse the original driver and joint transform without a second model request.
 if(id==='tiger-kart'){
   const file=fs.readFileSync(assets+'hero-a-driving-D3sXkwzZ.glb')
   const size=file.readUInt32LE(12)
   const hero=JSON.parse(file.toString('utf8',20,20+size))
   assert.deepEqual(hero.samplers,json.samplers)
   const base=json.bufferViews.length
   for(const view of hero.bufferViews)json.bufferViews.push({...view,byteOffset:data.length+(view.byteOffset||0)})
   data=Buffer.concat([data,file.subarray(size+28)])
   const orig=json.accessors.length
   for(const a of hero.accessors)json.accessors.push({...a,bufferView:a.bufferView+base})
   const m=hero.meshes[0],p=m.primitives[0]
   p.indices+=orig
   for(const key in p.attributes)p.attributes[key]+=orig
   p.material=json.materials.length
   hero.materials[0].pbrMetallicRoughness.baseColorTexture.index=json.textures.length
   json.textures.push({sampler:0,source:json.images.length})
   json.images.push({...hero.images[0],bufferView:hero.images[0].bufferView+base})
   json.materials.push(hero.materials[0])
   const mount=json.nodes.find(n=>n.name==='DriverMount')
   assert(!mount.children?.length)
   mount.children=[json.nodes.length]
   json.nodes.push({mesh:json.meshes.length,name:'HeroADriving'})
   json.meshes.push(m)
 }
 const bytes=[],done=new Set(),sizesByType={}
 let offset=0,fallback=0
 function read(k){assert(!done.has(k));done.add(k);const v=json.bufferViews[k];return data.subarray(v.byteOffset||0,(v.byteOffset||0)+v.byteLength)}
 function add(chunk,style){
   sizesByType[style]=(sizesByType[style]||0)+chunk.length
   const view={buffer:0,byteOffset:offset,byteLength:chunk.length}
   offset+=pad(chunk.length);bytes.push(chunk,Buffer.alloc(pad(chunk.length)-chunk.length))
   return view
 }
 function compress(ai,mode,raw,sz,label){
   const a=json.accessors[ai]; const k=a.bufferView,v=json.bufferViews[k]
   assert(!a.byteOffset && raw.byteLength===sz*a.count)
   const part=encoder.encodeGltfBuffer(raw,a.count,sz,mode)
   const ext={...add(part,label),byteStride:sz,count:a.count,mode,filter:'NONE'}
   json.bufferViews[k]={buffer:1,byteOffset:fallback,byteLength:raw.byteLength,target:v.target,extensions:{[codec]:ext}}
   fallback+=pad(raw.byteLength)
 }
 for(const m of json.meshes)for(const p of m.primitives) {
   const index=json.accessors[p.indices];assert.equal(index.componentType,5123)
   const original=read(index.bufferView)
   const idx=Uint32Array.from(new Uint16Array(original.buffer,original.byteOffset,index.count))
   // Reorder for the vertex cache, retaining every triangle and the original joints.
   const [remap,num]=encoder.reorderMesh(idx,true,true)
   let i16=Uint16Array.from(idx)
   compress(p.indices,'TRIANGLES',new Uint8Array(i16.buffer),2,'indices')
   for(const [key,ai] of Object.entries(p.attributes)) {
     const a=json.accessors[ai],dim=a.type==='VEC3'?3:2
     const input=read(a.bufferView)
     assert.equal(a.componentType,5126)
     assert.equal(a.count,num)
     const source=new Float32Array(input.buffer,input.byteOffset,a.count*dim)
     // Both karts fit inside a unit box. Vertices and UVs use normalized 16-bit
     // attributes, normals use 8-bit, and VEC3 rows include the required alignment.
     const packed=key==='NORMAL'?new Int8Array(num*4):key==='POSITION'?new Int16Array(num*4):new Uint16Array(num*2)
     let min=Array(dim).fill(Infinity),max=Array(dim).fill(-Infinity)
     for(let i=0;i<a.count;i++)for(let j=0;j<dim;j++){
       let x=source[dim*i+j]
       assert(x>=-1 && x<=1)
       if(key==='NORMAL')packed[remap[i]*4+j]=Math.round(Math.min(1,Math.max(-1,x))*127)
       else {
         if(key==='TEXCOORD_0')assert(x>=0)
         x=key==='POSITION'?Math.round(x*32767):Math.round(x*65535)
         packed[remap[i]*(key==='POSITION'?4:2)+j]=x
         min[j]=Math.min(min[j],x);max[j]=Math.max(max[j],x)
       }
     }
     if(key==='NORMAL'){a.componentType=5120;a.normalized=true;delete a.min;delete a.max}
     else {a.componentType=key==='POSITION'?5122:5123;a.normalized=true;if(a.min){a.min=min;a.max=max}}
     const stride=packed.byteLength/a.count
     compress(ai,'ATTRIBUTES',new Uint8Array(packed.buffer),stride,key)
     json.bufferViews[a.bufferView].byteStride=stride
   }
 }
 const images=json.images
 for(const [i,img] of images.entries()){
   const t=sharp(read(img.bufferView)).resize(sizes[i],sizes[i],{kernel:'lanczos3'}).removeAlpha()
   const chunk=await t.jpeg({quality:[84,85,86,81,86][i],chromaSubsampling:i===2||i===4?'4:2:0':'4:4:4',mozjpeg:true}).toBuffer()
   img.mimeType='image/jpeg'
   json.bufferViews[img.bufferView]=add(chunk,'tex'+i)
 }
 assert.equal(done.size,json.bufferViews.length)
 json.buffers=[{byteLength:offset},{byteLength:fallback,extensions:{[codec]:{fallback:true}}}]
 json.extensionsUsed=[...(json.extensionsUsed||[]),codec,'KHR_mesh_quantization']
 json.extensionsRequired=[...(json.extensionsRequired||[]),codec,'KHR_mesh_quantization']
 const payload=Buffer.from(JSON.stringify(json)),info=Buffer.alloc(pad(payload.length),32);payload.copy(info)
 const header=Buffer.alloc(20);header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+info.length+offset,8);header.writeUInt32LE(info.length,12);header.write('JSON',16)
 const bin=Buffer.alloc(8);bin.writeUInt32LE(offset);bin.write('BIN',4)
 const result=Buffer.concat([header,info,bin,...bytes])
 assert.equal(result.length,header.readUInt32LE(8))
 console.log(id,b.length,result.length,sizesByType)
 fs.writeFileSync(src+id+'-mobile.glb',result)
}
;(async()=>{
 await encoder.ready
 for(const v of ['tiger-kart','monster-truck'])await pack(v, [512,768,1024,384,512])
})().catch(e=>{console.error(e.stack.slice(0,390));process.exitCode=1})
