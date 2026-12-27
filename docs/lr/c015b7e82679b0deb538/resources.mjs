// Keys must include the asset revision and variant. The loader reports decoded
// bytes, not transfer size. A model shared by two scenes is counted only once.
export function createResources({
  maxModels = 3,
  maxBytes = 32 * 1024 * 1024,
  onError = error => console.error(error)
} = {}) {
  if (![maxModels, maxBytes].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new RangeError('Invalid resource budget')
  }
  const ready = new Map()
  const jobs = new Map()
  const queue = new Set()
  let running = null, closed = false, bytes = 0, hits = 0, misses = 0, evictions = 0

  function destroy(asset) {
    try { asset?.dispose?.(asset.value) } catch (error) { onError(error) }
  }

  // Live leases are never evicted. Report temporary excess while a replacement
  // model is being prepared, then trim immediately when the old lease ends.
  function overBudget() { return ready.size > maxModels || bytes > maxBytes }
  function trim(all = false) {
    for (const [key, entry] of ready) {
      if (!all && !overBudget()) break
      if (entry.refs) continue
      ready.delete(key)
      bytes -= entry.asset.bytes
      evictions++
      destroy(entry.asset)
    }
  }

  function retain(entry) {
    entry.refs++
    ready.delete(entry.key)
    ready.set(entry.key, entry)
    let held = true
    return {
      value: entry.asset.value,
      release() {
        if (!held) return
        held = false
        entry.refs--
        if (!entry.refs) trim(closed)
      }
    }
  }

  function settle(job, entry, error) {
    jobs.delete(job.key)
    queue.delete(job)
    if (running === job) running = null
    for (const waiter of job.waiters) {
      waiter.signal?.removeEventListener('abort', waiter.abort)
      if (entry) waiter.resolve(retain(entry))
      else waiter.reject(error)
    }
    job.waiters.clear()
  }

  function cancel(job) {
    settle(job, null, new DOMException('Asset cancelled', 'AbortError'))
    job.controller.abort()
    pump()
  }

  // Run one heavy decode at a time. A cancelled loader may still resolve
  // (e.g. a browser decoder). Its result can never populate a newer job.
  async function pump() {
    if (closed || running || !queue.size) return
    const job = queue.values().next().value
    queue.delete(job)
    running = job
    const { key, controller: { signal } } = job
    let asset
    try {
      asset = await job.load(signal)
      if (signal.aborted) {
        destroy(asset)
        return
      }
      if (!asset || !Object.hasOwn(asset, 'value') || !Number.isSafeInteger(asset.bytes) ||
          asset.bytes < 0 || (asset.dispose != null && typeof asset.dispose !== 'function')) {
        throw new TypeError('Loader must return {value, bytes, dispose?}')
      }
    } catch (error) {
      if (signal.aborted) return
      settle(job, null, error)
      destroy(asset)
      pump()
      return
    }
    bytes += asset.bytes
    settle(job, { key, asset, refs: 0 })
    trim()
    pump()
  }

  // The signal cancels outstanding requests. Once resolved the caller owns
  // the lease and releases it after detaching the model from the scene.
  async function acquire(key, load, { signal } = {}) {
    if (closed) throw new Error('Resource pool is closed')
    if (signal?.aborted) throw signal.reason
    if (typeof key !== 'string' || !key || typeof load !== 'function') {
      throw new TypeError('Invalid resource request')
    }
    if (ready.has(key)) {
      hits++
      return retain(ready.get(key))
    }
    let job = jobs.get(key)
    if (!job) {
      misses++
      job = { key, load, controller: new AbortController(), waiters: new Set() }
      jobs.set(key, job)
      queue.add(job)
    } else hits++
    return new Promise((resolve, reject) => {
      const waiter = { signal, resolve, reject, abort() {
        if (!job.waiters.delete(waiter)) return
        reject(signal.reason)
        if (!job.waiters.size) cancel(job)
      } }
      job.waiters.add(waiter)
      signal?.addEventListener('abort', waiter.abort, { once: true })
      pump()
    })
  }

  function snapshot() {
    let inUse = 0, references = 0
    for (const { refs } of ready.values()) {
      if (refs > 0) inUse++
      references += refs
    }
    return {
      count: ready.size, bytes, inUse, references, pending: jobs.size,
      queued: queue.size, hits, misses, evictions, overBudget: overBudget()
    }
  }

  return {
    acquire, snapshot, clearUnused() { trim(true) },
    dispose() {
      closed = true
      for (const job of jobs.values()) cancel(job)
      trim(true)
    }
  }
}
