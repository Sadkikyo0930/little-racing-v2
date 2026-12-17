/**
 * Rebuild the isolated static game from the pinned V2 distribution.
 * No fetches, package installation, sign-in or production writes.
 */
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join, resolve, dirname } from 'node:path'
import assert from 'node:assert/strict'
const here = dirname(fileURLToPath(import.meta.url))
const input = resolve(here, '../docs/assets')
const output = resolve(here, 'build')
const vendor = join(output, 'v2')
const original = readFileSync(join(input, 'index-Cam3Integrated.js'), 'utf8')
const digest = data => createHash('sha256').update(data).digest('hex')
const canonical = original.replace(/\r?\n/g,'\r\n')
assert.equal(digest(canonical), '7e62c67331b1d4802256d6f1524a348b4cc67bf45f78232ef392b7c5b1ed41ec',
  'The upstream game changed. Audit integration boundaries before building.')
const source = original.replace(/\r\n/g,'\n')
function part(begin, end) {
  const a = source.indexOf(begin)
  const b = source.indexOf(end, a + begin.length)
  assert(a >= 0 && b > a && a === source.lastIndexOf(begin), 'Bad V2 extraction: ' + begin)
  return source.slice(a, b)
}
const backtick = String.fromCharCode(96)
const notice = part('/*!\n * Little Racing V2', 'import{$n as e,')
const imports = part('import{$n as e,', 'import{a as Ct,')
const graphics = part('function Bt(){let e=null', ',ia={name:'+backtick+'CopyShader')
const track = part('function qs(e,t,n,r){let i=n.length-1', '_buildRoad(){')
  .replace('constructor(e=Gs[0])','constructor(e)')
  .replace(/this\._buildRoad\(\),.*?,this\._buildCheckpoints\(\)/, 'this._buildCheckpoints()')
  + part('_buildCheckpoints(){this.checkpoints=', 'function Zs(')
assert(!track.includes('_buildBorders'))
// Unmodified kart physics, spring rig, input conditioning and grid progression.
// Leave the main game entry, story, saves, payments, timers and family code out.
const core = [
  notice, imports, graphics+';',
  'var '+part('Ma=class{constructor(){this.keys=new Set', ',Na='+backtick+'oldSanJuanKart.audio')+';',
  part('var Qd=58,$d=', ',lf=Object.freeze(')+';',
  track, part('var mu={kids:', ',wu='+backtick)+';',
  'var '+part('Wu={INTRO:', 'function Ku('),
  part('var qu=class{constructor(', ',Ju=1.609344')+';',
  part('function Nm(){let e=$.karts;', 'function Pm(').replace('function Nm()', 'function Nm($,yp,Yp)'),
  'export {ra as Renderer, Xs as Track, yu as Kart, xu as ChaseCamera, Ma as Input, cf as TouchControls, St as pilots, _t as quality, xt as tactile, bt as mobile, yt as makeKart, gu as profile, Gu as Race, Cu as Driver, Wu as Phase, qu as WrongWay, Nm as collide, vu as tuning};'
].join('\n')
const files = [
  'BufferGeometryUtils-B1nfbDRm.js','model-MAgXfVWW.js','textures-I-J0jN-O.js',
  'GLTFLoader-BaXP2m-J.js','heroA-DCvrBmCy.js','hero-a-driving-D3sXkwzZ.glb',
  'turtleKart-BXwXfPDa.js','turtle-kart-DgCjxX0k.glb',
  'motoKart-DTnXWIau.js','moto-kart-BLIZQSe2.glb',
  'fragCarBase-DpoOOnx3.js','fragCarCommon-Bj8cS9q_.js','fragCarRare-DrVln18k.js',
  'frag-car-common-01-D7R-vU1J.glb','frag-car-rare-01-D0r3sz47.glb',
  'rigged-karts.mjs','c-flame.mjs','karts/tiger-kart-final.glb','karts/monster-truck-final.glb'
]
mkdirSync(vendor,{recursive:true})
cpSync(join(here,'src'),output,{recursive:true})
for(const name of files) {
  mkdirSync(dirname(join(vendor,name)),{recursive:true})
  cpSync(join(input,name),join(vendor,name))
}
writeFileSync(join(vendor,'engine.js'),core)
const inventory = {}
const authored = join(here,'src')
const allowed = new Set([...files.map(f=>'v2/'+f),'v2/engine.js'])
for(const file of readdirSync(authored,{recursive:true})){
  const p=join(authored,file)
  if(!statSync(p).isFile())continue
  const name=file.replaceAll('\\','/')
  assert.match(name,/^(?:[a-z-]+\.(?:js|css|html)|art\/[a-z-]+\.webp|THIRD-PARTY-NOTICES\.md)$/)
  allowed.add(name)
}
for(const file of readdirSync(output,{recursive:true})){
  const path=join(output,file)
  if(!statSync(path).isFile())continue
  const name=file.replaceAll('\\','/')
  assert(allowed.delete(name),'Unexpected file in build: '+name)
  const data=readFileSync(path)
  if(/\.(m?js|html|css)$/.test(file))assert.doesNotMatch(data.toString(),/family-sync|tcloudbase|\.\.\/r5\/|race-guard|scheduleFamilySync|lrv2\.garage|r5_device|\/gateway\/|localStorage|sessionStorage|indexedDB|sendBeacon|document\.cookie/i)
  if(name!=='v2/engine.js'){
    const reference=name.startsWith('v2/')?join(input,name.slice(3)):join(authored,file)
    assert(data.equals(readFileSync(reference)),'Build differs from source: '+name)
  }
  inventory[file] = digest(data)
}
assert.equal(allowed.size,0,'Missing assets in build')
console.log('Ice Adventure | ' + Object.keys(inventory).length + ' files | V2 engine ' + digest(core).slice(0,16))
