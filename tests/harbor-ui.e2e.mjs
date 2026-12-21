// Run with an existing Playwright install. All requests, including family and
// session calls, terminate inside this isolated context. No local server needed.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,extname} from 'node:path'
import {localKey} from '../docs/harbor/town.mjs'

const require=createRequire(resolve(process.env.RACING_PW_MODULE||process.cwd(),'test.cjs'))
let pw
try{pw=require('playwright')}catch{pw=require('playwright-core')}
const engine=process.argv.includes('--webkit')?'webkit':'chromium'
const browser=await pw[engine].launch({headless:true,...(engine==='chromium'?{
  executablePath:process.env.RACING_CHROME||pw.chromium.executablePath(),
  args:['--enable-webgl','--ignore-gpu-blocklist']
}:{})})
const base='http://127.0.0.1:8319/little-racing-v2/'
const root=fileURLToPath(new URL('../docs/',import.meta.url))
const errors=[],townFiles=new Set(),cloud=[],heroes=[]
const type={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.webp':'image/webp','.png':'image/png','.mp3':'audio/mpeg','.json':'application/json','.glb':'model/gltf-binary'}
const testFamily={family_id:'r5-selftest-family',coins_balance:810,revision:1,owned:{},current_vehicle:'red',
  coin_rewards:[],claims:[],story:{},study:{},achievements:{},reward_ledger:{},chapter1_state:'idle',chapter2_state:'idle',items:{},fragments:{}}
try{
  const p=await browser.newPage({viewport:{width:844,height:390},deviceScaleFactor:1.5,hasTouch:true,isMobile:true,serviceWorkers:'block'})
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(30000)
  await p.route('**/*',async route=>{
    const url=new URL(route.request().url()),path=url.pathname
    if(url.href.startsWith(base)){
      const name=path.slice(new URL(base).pathname.length)||'index.html',file=resolve(root,name)
      if(!file.startsWith(root)||name.includes('..'))return route.abort()
      if(name.startsWith('harbor/'))townFiles.add(name)
      if(/^assets\/garage\/(driver|standing)\.glb$/.test(name))heroes.push(name)
      return route.fulfill({contentType:type[extname(name)]||'application/octet-stream',body:readFileSync(file)})
    }
    if(!url.hostname.endsWith('.tcloudbase.com'))return route.fulfill({body:'',contentType:'text/css'})
    cloud.push(path)
    let response={api:'r5_status',status:'OK',allowed:true,active:true,remaining_seconds:900,heartbeat_seconds:30,
      session_id:'11111111111111111111111111111111',family_id:testFamily.family_id}
    if(path.endsWith('/save/get'))response={api:'r5_racing_save',status:'OK',save:testFamily}
    if(path.endsWith('/birthday/claim'))response={api:'r5_birthday',status:'OK',claim:null}
    return route.fulfill({json:response,headers:{'Access-Control-Allow-Origin':'*'}})
  })
  await p.addInitScript(()=>{
    localStorage.setItem('r5_device','r5-town-sandbox')
    sessionStorage.setItem('r5.grant',JSON.stringify({device:'r5-town-sandbox',at:Date.now(),exp:Date.now()+3600000,isolated:true}))
  })
  const tap=(action,attr='')=>p.locator('[data-do="'+action+'"]'+attr+':visible').last().tap()
  const profile=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),localKey)
  await p.goto(base+'?course=viejo',{waitUntil:'domcontentloaded'})
  await p.locator('#boot').waitFor({state:'detached'})
  assert.equal(townFiles.size,0)
  await p.locator('#exploreBtn').tap()
  // A cached screen position must never replace the pin's 3D height.
  const pin=p.locator('#pins [data-do="friend"][data-id="0"]')
  await pin.waitFor({state:'visible'})
  await pin.evaluate(async el=>{
    for(let i=0;i<12;i++){
      await new Promise(requestAnimationFrame)
      const r=el.getBoundingClientRect()
      if(el.hidden||!r.width||r.top<0||r.bottom>innerHeight)throw Error('First NPC label drifted off screen')
    }
  })
  await p.locator('#foot [data-do="talk"]').tap()
  assert.ok(townFiles.has('harbor/entry.mjs'))
  await tap('more');await tap('take');await tap('board')
  assert.ok((await profile()).job)
  await tap('pause');await tap('exit')
  await p.locator('#harbor').waitFor({state:'detached'})
  await p.locator('#exploreBtn').tap()
  await p.locator('#prompt [data-do="guide"]').tap()
  await tap('finish')
  assert.equal((await profile()).coins,45)
  await tap('wheel')
  await p.locator('#modal[data-mode="ride"]').waitFor()
  await tap('close')
  await tap('map');await tap('selectPlace','[data-id="0"]');await tap('goPlace')
  await tap('fleet')
  assert.deepEqual(await p.locator('[data-do="swap"]').evaluateAll(list=>list.map(b=>b.dataset.id)),['red'])
  await tap('swap','[data-id="red"]')
  await tap('pick','[data-id="lagoon"]')
  assert.equal((await profile()).coins,45,'preview must not spend coins')
  await tap('buy')
  assert.equal((await profile()).coins,25)
  await tap('tab','[data-id="kit"]');await tap('pick','[data-id="turbo"]')
  assert.ok(await p.locator('[data-do="buy"]').isDisabled())
  await tap('close')
  await p.setViewportSize({width:390,height:844})
  await tap('board')
  const afterShop=await profile()
  assert.ok(afterShop.riding&&afterShop.build.paint==='lagoon'&&afterShop.build.kit==='eco')
  // Drive to a mission, exit in the middle and verify the integrated guard
  // still owns the screen when time runs out inside the resumed activity.
  await tap('book')
  await tap('brief','[data-id="lights"]')
  assert.equal(await p.locator('[data-do="begin"]:visible').count(),0)
  await tap('book')
  await tap('brief','[data-id="rescue"]')
  await tap('journey')
  await p.locator('#hud[data-quest="rescue"]').waitFor()
  await tap('pause');await tap('exit')
  await p.locator('#harbor').waitFor({state:'detached'})
  // The existing game home screen requires landscape orientation.
  await p.setViewportSize({width:844,height:390})
  await p.locator('#exploreBtn').tap()
  await p.locator('#hud[data-quest="rescue"]').waitFor()
  const before=await profile()
  assert.equal(before.mission.id,'rescue')
  assert.equal(before.coins,25)
  assert.equal(before.build.paint,'lagoon')
  await p.evaluate(()=>window.__R5_GUARD__.expire())
  await p.locator('#r5-veil').waitFor()
  assert.ok(await p.locator('#exploreBtn').isDisabled())
  assert.equal(await p.evaluate(()=>document.elementFromPoint(5,5).id),'r5-veil')
  await p.waitForTimeout(150)
  const blocked=await profile()
  assert.equal(blocked.mission.stage,before.mission.stage)
  assert.equal(blocked.coins,before.coins)
  await p.evaluate(()=>document.querySelector('#harbor').shadowRoot.querySelector('[data-do="help"]').click())
  await p.waitForTimeout(250)
  assert.deepEqual(await profile(),blocked)
  assert.deepEqual(heroes.sort(),['assets/garage/driver.glb','assets/garage/standing.glb'])
  assert.ok(!cloud.some(path=>path.endsWith('/save/sync')))
  assert.deepEqual(errors,[])
  console.log('PASS',engine, 'lazy entry, chat, re-entry, drive, fare, Ferris wheel, map, verified ownership, shop, portrait, drive-to-mission, resume, expiry, no family sync')
}finally{await browser.close()}
