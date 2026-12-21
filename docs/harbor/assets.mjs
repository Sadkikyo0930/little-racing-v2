import {t as GLTFLoader} from '../assets/GLTFLoader-BaXP2m-J.js'
import {MeshoptDecoder} from '../assets/vendor/meshopt-0.24.module.js'

// Reuse the game's small, texture-compressed versions of Hero A and the fleet.
// Requests start only after the player chooses exploration or switches cars.
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const downloads=new Map()
export const assetURL=path=>new URL('../assets/'+path,import.meta.url).href
// Keep only the two compressed Hero A files (365 KiB together) between
// trips. Never reuse a scene whose materials or image bitmaps were disposed.
const heroBytes=new Map()
async function heroAsset(path){
  if(!heroBytes.has(path)){
    heroBytes.set(path,fetch(assetURL(path)).then(response=>{
      if(!response.ok)throw Error('Hero unavailable '+response.status)
      return response.arrayBuffer()
    }))
  }
  try{
    const bytes=await heroBytes.get(path)
    return await loader.parseAsync(bytes,'')
  }catch(e){
    heroBytes.delete(path)
    throw e
  }
}

export function modelAsset(id){
  if(id==='red')return Promise.resolve(null)
  if(id==='bubble-rescue')return import('../assets/bubble-rescue.mjs').then(({buildRescue,rescueSeat,rescueRed})=>{
    const {root,attach}=buildRescue()
    // Add live glass only after the paint and original wheel joints are fitted.
    return {root,attach,rescueSeat,rescueRed}
  })
  const path=id==='tiger-kart'||id==='monster-truck'?'karts/'+id+'-mobile.glb':'garage/'+id+'.glb'
  // Coalesce rapid taps. Decoded models are owned by their exploration session.
  if(!downloads.has(path)){
    const glb=id==='driver'||id==='standing'?heroAsset(path):loader.loadAsync(assetURL(path))
    const job=glb.then(g=>g.scene)
      .finally(()=>downloads.delete(path))
    downloads.set(path,job)
  }
  return downloads.get(path)
}
export async function loadActors(id){
  const [standing,driver,body]=await Promise.all([modelAsset('standing'),modelAsset('driver'),modelAsset(id)])
  return {standing,driver,body}
}
