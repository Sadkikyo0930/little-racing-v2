// The existing game remains the sole renderer and the sole owner of the clock.
// Only this generated, selected registry is reachable from the running build.
import { createRuntime } from './index.mjs'
import { legacy, packs } from './registry.mjs'

let installed
export function snapshot() { return installed?.snapshot() ?? null }

const byId = new Map(packs.map(pack=>[pack.id,pack]))
function contentURL(pack,file) {
  if (!pack.files.includes(file)) throw Error('Undeclared asset: '+file)
  return new URL('../../packs/'+pack.id+'/'+pack.revision+'/'+file,import.meta.url).href
}
function access(ctx,pack) {
  const source = path => contentURL(pack,path)
  const wrap = (method,path,decode,variant='default')=>{
    const url = source(path)
    return ctx[method](JSON.stringify([pack.seal,path,variant]), signal=>decode(url,signal))
  }
  return Object.freeze({
    source,
    load: () => import(source(pack.entry)),
    acquire: (...args)=>wrap('acquire',...args),
    lease: (...args)=>wrap('lease',...args),
    dependency(id) {
      if (!pack.requires.includes(id)) throw Error('Undeclared dependency: '+id)
      return access(ctx,byId.get(id))
    }
  })
}

export async function attachFoundation(host) {
  if (installed) throw Error('Game loop already connected')
  const {engine,guard,title,atMenu,quiet,message} = host
  const permitted = ()=>!!guard && !guard.isLocked() && !guard.isExpired()
  const driver = createRuntime({canEnter:permitted})
  const listeners = new AbortController()
  const signal = listeners.signal
  let paused = false, switching = false, locked = false, finishing = false
  let waitingForStatus = false, atResume
  const mayFinish = () => host.racing() && !document.getElementById('r5-veil')
    && document.getElementById('hud')?.classList.contains('hidden') === false
    && (guard?.state.raceOpen === true || guard?.state.phase === 'blocked')
  const menu = 'legacy'
  const tools = []
  let overlay
  function clearStage() {
    if (overlay) {
      overlay.remove()
      overlay = null
      engine.useWorld()
      engine.renderer.renderLists.dispose()
      quiet(false)
    }
    if (!locked) title.inert = false
  }
  function expire() {
    if (locked) return
    // R5 deliberately closes new entries while the active race can finish.
    finishing = driver.active === menu && mayFinish()
    locked = true
    driver.lock()
    clearStage()
    for (const button of tools) button.disabled=true
  }
  function authorized() {
    if (!locked && !permitted()) expire()
    return !locked
  }

  driver.register(menu, async () => ({
    activate() {
      const back = !!overlay
      clearStage()
      if (back) title.classList.remove('hidden')
    }
  }))

  // This adapter occupies only an open title menu. A race, story or garage
  // cannot be interrupted by a pending import or a second tap.
  async function switchTo(id) {
    if (!authorized() || switching || paused || waitingForStatus) return
    if (id!==menu && (driver.active!==menu || !atMenu() || title.classList.contains('hidden'))) return
    switching = true
    title.inert = true
    let cancel
    if (id!==menu) {
      cancel=document.createElement('button')
      cancel.type='button'
      cancel.dataset.loadingPack=id
      cancel.style.cssText='position:fixed;inset:auto 10% 12%;min-height:46px;z-index:10001'
      cancel.textContent='正在加载，点此取消'
      cancel.onclick=()=>{ driver.pause(); if (!paused && authorized()) driver.resume() }
      document.body.append(cancel)
    }
    try {
      await driver.enter(id)
    } catch (err) {
      console.warn('[content]', err.message)
      if (authorized()) message('暂时没能打开，请再试一次')
    } finally {
      cancel?.remove()
      switching = false
      if (authorized() && !overlay) title.inert=false
    }
  }
  for (const pack of packs.filter(item=>item.kind==='scene')) {
    driver.register(pack.id,async ctx=>{
      const assets = access(ctx,pack)
      const mod = await assets.load()
      ctx.signal.throwIfAborted()
      const panel = document.createElement('div')
      panel.dataset.activePack = pack.id
      const back = document.createElement('button')
      back.type = 'button'
      back.style.cssText='position:fixed;top:12px;right:12px;min-height:44px;z-index:10000'
      back.textContent = '返回主菜单'
      back.addEventListener('click',()=>switchTo(menu),{signal:ctx.signal})
      const stage = host.makeStage()
      const instance = await mod.prepare({
        assets,stage,panel,signal:ctx.signal,onCleanup:ctx.onCleanup,
        vehicle:host.vehicle(),exit:()=>{
          if (!ctx.signal.aborted && overlay===panel) return switchTo(menu)
        }
      })
      if (!instance || typeof instance !== 'object') throw Error('Invalid scene')
      let active = false
      return {
        activate() {
          if (!atMenu() || title.classList.contains('hidden') || !permitted()) throw Error('Menu closed')
          if (!engine.useScene(stage.scene,stage.camera)) throw Error('Missing renderer')
          overlay = panel
          quiet(true)
          panel.append(back)
          document.body.append(panel)
          title.classList.add('hidden')
          active = true
          return instance.activate?.()
        },
        frame: t=>instance.frame?.(t),
        pause: ()=>instance.pause?.(),
        resume: ()=>instance.resume?.(),
        dispose() {
          try { return instance.dispose?.() }
          finally {
            panel.remove()
            if (overlay===panel) {
              clearStage()
              if (active && !locked) title.classList.remove('hidden')
            }
          }
        }
      }
    })
    const button = document.createElement('button')
    button.type='button'
    button.dataset.pack=pack.id
    button.textContent=pack.title
    button.addEventListener('click',()=>switchTo(pack.id),{signal})
    title.querySelector('.titleBtns').append(button)
    tools.push(button)
  }
  if (!await driver.enter(menu)) expire()
  const pause=()=>{
    if (paused) return
    paused=true
    if (locked) return
    for (const button of tools) button.disabled=true
    if (overlay) overlay.inert=true
    driver.pause()
  }
  const resume=()=>{
    if (document.hidden || !paused || document.documentElement.style.visibility==='hidden') return
    paused=false
    if (!authorized()) return
    // Never send an extra start request or restart a pack on pre-background status.
    atResume=guard.state.last
    waitingForStatus=true
    if (driver.active===menu) driver.resume()
  }
  function checkResume() {
    const st = guard.state.last
    if (st===atResume || !st?.active || !st.allowed || !(st.remaining_seconds>0)) return
    waitingForStatus=false
    atResume=null
    if (driver.active!==menu) driver.resume()
    if (overlay) overlay.inert=false
    for (const button of tools) button.disabled=false
  }
  document.addEventListener('visibilitychange',()=>document.hidden ? pause() : resume(),{signal})
  window.addEventListener('pagehide',event=>{
    if (event.persisted) return pause()
    locked=true
    finishing=false
    listeners.abort()
    driver.dispose()
    clearStage()
  },{signal})
  window.addEventListener('pageshow',resume,{signal})
  if (document.hidden) pause()
  const boot = performance.now()
  installed = {
    snapshot:()=>({
      ...driver.snapshot(), course:host.course(),vehicle:host.vehicle(),
      catalogue:structuredClone(legacy), loadedAtMs:boot
    })
  }
  function runLegacy() {
    if (paused || switching) return false
    if (authorized()) return driver.active===menu
    if (finishing && !mayFinish()) finishing=false
    return finishing
  }
  return {
    legacy:runLegacy,
    frame() {
      if (paused) return false
      if (!authorized()) return runLegacy()
      if (waitingForStatus) checkResume()
      driver.frame(performance.now())
      // An exception in a scene is isolated. Restore the menu on the next turn.
      if (!driver.active && !switching && !locked) void switchTo(menu)
      return runLegacy()
    }
  }
}
