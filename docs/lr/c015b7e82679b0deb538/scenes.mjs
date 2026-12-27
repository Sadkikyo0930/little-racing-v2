// Scene factory: async ({ id, payload, signal, acquire, lease, onCleanup }) -> scene.
// Do imports, decoding and preflight in the factory. Only synchronous hooks
// may take over the controls, camera or audio from a previous scene.
export function createScenes({
  resources, metrics, canEnter = () => true,
  now = () => performance.now(), onError = error => console.error(error),
  loadTimeoutMs = 30000
}) {
  if (!Number.isSafeInteger(loadTimeoutMs) || loadTimeoutMs < 0 || loadTimeoutMs > 2147483647) {
    throw new RangeError('Invalid scene timeout')
  }
  const factories = new Map()
  let current = null, pending = null
  let locked = false, paused = false, closed = false

  function register(id, factory) {
    if (closed || typeof id !== 'string' || !id || typeof factory !== 'function') {
      throw new TypeError('Invalid scene registration')
    }
    if (factories.has(id)) throw new Error('Duplicate scene: ' + id)
    factories.set(id, factory)
  }

  function allowed(id, payload) {
    if (closed || locked || paused) return false
    try { return canEnter(id, payload) === true }
    catch (error) { onError(error); return false }
  }

  function hook(scene, name, ...args) {
    const result = scene?.[name]?.(...args)
    if (typeof result?.then === 'function') {
      Promise.resolve(result).catch(onError)
      throw new TypeError('Scene hook must be synchronous: ' + name)
    }
  }

  function cleanup(fn) {
    try { fn() } catch (error) { onError(error) }
  }

  function scope(id, payload) {
    const controller = new AbortController()
    const { signal } = controller
    const cleanups = new Set()
    const leases = new Set()
    function onCleanup(fn) {
      if (typeof fn !== 'function') throw new TypeError('Invalid cleanup')
      if (signal.aborted) cleanup(fn)
      else cleanups.add(fn)
    }
    // Use lease for assets replaced while the scene remains open (car picker).
    // Use acquire for assets that should live until the scene itself exits.
    async function lease(key, load) {
      const item = await resources.acquire(key, load, { signal })
      if (signal.aborted) {
        item.release()
        if (locked || closed) resources.clearUnused()
        throw signal.reason
      }
      leases.add(item)
      return {
        value: item.value,
        release() { if (leases.delete(item)) item.release() }
      }
    }
    async function acquire(key, load) {
      const item = await lease(key, load)
      if (signal.aborted) throw signal.reason
      return item.value
    }
    let cancel
    const cancelled = new Promise(resolve => { cancel = resolve })
    const context = { id, payload, signal, acquire, lease, onCleanup }
    return {
      id, payload, context, cancelled, instance: null,
      close() {
        if (signal.aborted) return
        cancel()
        controller.abort()
        cleanup(() => hook(this.instance, 'dispose'))
        for (const fn of Array.from(cleanups).reverse()) cleanup(fn)
        cleanups.clear()
        for (const item of leases) item.release()
        leases.clear()
      }
    }
  }

  // Install the new owner before invoking any user callbacks. A cleanup or
  // pause hook may synchronously lock the game or start another transition.
  function replacePending(next = null, failed = false) {
    const old = pending
    pending = next
    if (!old) return
    if (failed) metrics.failed()
    else metrics.cancelled()
    old.close()
  }

  function exit() {
    const old = current
    current = null
    replacePending()
    old?.close()
    metrics.interrupt()
  }

  function lock() {
    locked = true
    exit()
    resources.clearUnused()
  }

  function suspend() {
    metrics.interrupt()
    if (!current || current.suspended) return
    current.suspended = true
    try { hook(current.instance, 'pause') }
    catch (error) { exit(); throw error }
  }

  function restore() {
    if (pending || paused || locked || closed) return false
    if (!current) return true
    if (!allowed(current.id, current.payload)) {
      lock()
      return false
    }
    if (current.suspended) {
      current.suspended = false
      try { hook(current.instance, 'resume') }
      catch (error) { exit(); onError(error); return false }
    }
    return true
  }

  async function prepare(next, factory) {
    const instance = await factory(next.context)
    if (next.context.signal.aborted) {
      cleanup(() => hook(instance, 'dispose'))
      return
    }
    if (!instance || typeof instance !== 'object') throw new TypeError('Missing scene instance')
    next.instance = instance
  }

  async function enter(id, payload) {
    const factory = factories.get(id)
    if (!factory || !allowed(id, payload)) return false
    const start = now()
    const next = scope(id, payload)
    replacePending(next)
    if (pending !== next) return false
    suspend()
    if (pending !== next) return false
    let timer
    try {
      const waits = [prepare(next, factory), next.cancelled]
      if (loadTimeoutMs) waits.push(new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Scene load timed out: ' + id)), loadTimeoutMs)
      }))
      await Promise.race(waits)
      if (pending !== next) return false
      if (!allowed(id, payload)) {
        replacePending()
        restore()
        return false
      }
      hook(next.instance, 'activate')
      if (pending !== next) return false
      const previous = current
      current = next
      pending = null
      metrics.loaded(id, now() - start)
      previous?.close()
      return true
    } catch (error) {
      if (pending !== next) return false
      replacePending(null, true)
      restore()
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  function frame(time = now()) {
    if (paused || locked) return
    if (current && !allowed(current.id, current.payload)) {
      lock()
      return
    }
    if (pending && !allowed(pending.id, pending.payload)) {
      replacePending()
      restore()
      return
    }
    if (!current || pending || current.suspended) return
    metrics.frame(time)
    try { current.instance.frame?.(time) }
    catch (error) { exit(); onError(error) }
  }

  return {
    register, enter, frame, exit, lock,
    get active() { return current?.id ?? null },
    unlock() { if (!closed) locked = false },
    pause() { paused = true; replacePending(); suspend() },
    resume() { paused = false; return restore() },
    snapshot() {
      return {
        active: current?.id ?? null, loading: pending?.id ?? null,
        paused, locked, resources: resources.snapshot(), performance: metrics.snapshot()
      }
    },
    dispose() {
      closed = true
      lock()
      factories.clear()
      resources.dispose()
    }
  }
}
