// This store owns only local exploration data. The host supplies a stable,
// authenticated player ID and the channel. Never infer either from a URL,
// a legacy vehicle selection or a shared device's localStorage.
const LEGACY = 'little-racing-v2.harbor.profile.v1'
const DATABASE = 'little-racing-v2.explore.local'
const VERSION = 2
const ORIGIN = 'source-v1'
const table = 'progress'
const copy = value => JSON.parse(JSON.stringify(value))
const record = value => value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 256 && value.trim() === value
const count = value => Number.isSafeInteger(value) && value >= 0
const unique = (array, valid) => Array.isArray(array) && array.every(valid) && new Set(array).size === array.length

function check(ok, code = 'INVALID_SAVE') {
  if (!ok) throw Object.assign(new Error(code), { code })
}

// Reject values that would silently change shape during a JSON round trip.
// A v1 profile can share build objects between "build" and "builds".
function checkJSON(value, ancestors = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return
  check(!ancestors.has(value) && (record(value) || Array.isArray(value)))
  const keys = Object.keys(value)
  if (Array.isArray(value)) check(keys.length === value.length && keys.every((key, i) => key === String(i)))
  ancestors.add(value)
  for (const key of keys) {
    check(!['__proto__', 'constructor', 'prototype'].includes(key))
    checkJSON(value[key], ancestors)
  }
  ancestors.delete(value)
}

function checkProfile(p) {
  check(record(p))
  check(p.version === 1, 'UNSUPPORTED_PROFILE')
  check(count(p.coins) && p.coins <= 9999999)
  if ('trips' in p) check(count(p.trips) && p.trips <= 9999999)
  if ('riding' in p) check(typeof p.riding === 'boolean')
  if ('owned' in p) check(unique(p.owned, id))
  for (const key of ['positions', 'visited', 'shells']) if (key in p) check(unique(p[key], count))
  if ('book' in p) check(record(p.book))
  if ('build' in p) check(record(p.build))
  if ('builds' in p) check(record(p.builds) && Object.values(p.builds).every(record))
  for (const key of ['vehicle', 'source']) if (p[key] != null) check(id(p[key]))
  for (const key of ['hero', 'car']) {
    if (key in p) check(record(p[key]) && ['x', 'z', 'h'].every(axis => Number.isFinite(p[key][axis])))
  }
  if (p.mission != null) check(record(p.mission) && id(p.mission.id))
  if (p.job != null) check(record(p.job) && count(p.job.who) && count(p.job.to))
}

// Never accept "no data" as a fallback for a damaged or newer record.
function validate(save) {
  check(record(save))
  check(save.version === VERSION, 'UNSUPPORTED_SAVE')
  check(count(save.revision))
  checkJSON(save)
  checkProfile(save.profile)
  check(Array.isArray(save.profile.owned) && record(save.profile.book) && record(save.profile.builds))
  const home = save.home
  check(record(home) && record(home.inventory) && record(home.layout))
  for (const key of Object.keys(home.layout)) check(Object.hasOwn(home.inventory, key), 'MISSING_ITEM')
  return save
}

function empty() {
  return {
    version: VERSION, revision: 0,
    profile: {version: 1, coins: 0, trips: 0, owned: [], builds: {}, book: {}},
    home: {inventory: {}, layout: {}}
  }
}

// v1 shop operations edit profile.build in place. JSON cannot retain the
// alias, so restore it from the authoritative per-vehicle map on every read.
function snapshot(saved) {
  const result = copy(saved)
  const p = result.profile
  if (p.vehicle && Object.hasOwn(p.builds, p.vehicle)) p.build = p.builds[p.vehicle]
  return result
}

// An older content pack must not overwrite a full save with a filtered
// selection. Removing an item from a room only changes layout, not ownership.
function checkRetained(previous, next) {
  const a = previous.profile, b = next.profile
  for (const list of ['owned', 'visited', 'shells']) {
    const kept = new Set(b[list])
    for (const item of a[list] || []) check(kept.has(item), 'LOSSY_WRITE')
  }
  for (const [oldData, newData] of [[a,b], [a.builds,b.builds], [a.book,b.book], [previous.home.inventory,next.home.inventory]]) {
    for (const key of Object.keys(oldData || {})) check(Object.hasOwn(newData || {}, key), 'LOSSY_WRITE')
  }
  for (const [car, slots] of Object.entries(a.builds)) {
    for (const slot of Object.keys(slots)) check(Object.hasOwn(b.builds[car], slot), 'LOSSY_WRITE')
  }
}

// Menus can filter by current garage entitlements and pack availability.
// This one-way projection is never written back by the store.
export function visibleProfile(profile, {vehicleIds, partIds, missionIds} = {}) {
  check(unique(vehicleIds, id) && unique(partIds, id) && unique(missionIds, id), 'INVALID_CATALOG')
  const view = copy(profile)
  const vehicle = vehicleIds.includes(view.vehicle) ? view.vehicle : vehicleIds[0] ?? null
  const owned = (view.owned || []).filter(part => partIds.includes(part))
  view.owned = owned
  view.vehicle = vehicle
  if (!vehicleIds.includes(view.source)) view.source = null
  const builds = Object.entries(view.builds || {}).filter(([car]) => vehicleIds.includes(car))
  view.builds = Object.fromEntries(builds.map(([car, slots]) => [car,
    Object.fromEntries(Object.entries(slots).filter(([, part]) => owned.includes(part)))
  ]))
  view.build = vehicle && Object.hasOwn(view.builds, vehicle) ? view.builds[vehicle] : {}
  if (!missionIds.includes(view.mission?.id)) view.mission = null
  view.book = Object.fromEntries(Object.entries(view.book || {}).filter(([mission]) => missionIds.includes(mission)))
  return view
}

// Backends must serialize each read-modify-write and commit both the
// snapshot and its unique receipt, or neither. Receipts stay out of the
// snapshot so traversing them never becomes part of a gameplay frame.
export function createMemoryBackend() {
  const records = new Map()
  return {
    async run(scope, token, writable, change) {
      const key = JSON.stringify(scope)
      const receipt = JSON.stringify([...scope, token])
      const result = change(records.get(key), records.get(receipt))
      if (result.state) {
        check(writable && (!token || !records.has(receipt)), 'CONFLICT')
        records.set(key, copy(result.state))
        if (token) records.set(receipt, result.receipt)
      }
      return result.value
    }
  }
}

export function createIndexedDBBackend(factory = globalThis.indexedDB) {
  let connection
  function open() {
    check(factory, 'STORAGE_UNAVAILABLE')
    if (!connection) {
      const pending = new Promise((resolve, reject) => {
        const req = factory.open(DATABASE, 1)
        req.onupgradeneeded = () => req.result.createObjectStore(table)
        req.onerror = () => reject(req.error)
        req.onblocked = () => reject(new Error('STORAGE_BLOCKED'))
        req.onsuccess = () => {
          const db = req.result
          if (connection !== pending) { db.close(); resolve(db); return }
          db.onclose = db.onversionchange = () => {
            if (connection === pending) connection = undefined
            db.close()
          }
          resolve(db)
        }
      })
      connection = pending
      pending.catch(() => { if (connection === pending) connection = undefined })
    }
    return connection
  }

  return {
    close() {
      connection?.then(db => db.close(), () => {})
      connection = undefined
    },
    async run(scope, token, writable, change) {
      const db = await open()
      return new Promise((resolve, reject) => {
        const tx = db.transaction(table, writable ? 'readwrite' : 'readonly')
        const store = tx.objectStore(table)
        const state = store.get(scope)
        const key = [...scope, token]
        const receipt = token ? store.get(key) : null
        let result, error
        tx.oncomplete = () => resolve(result.value)
        tx.onabort = () => reject(error ?? tx.error ?? new Error('STORAGE_ABORTED'))
        // Requests execute in order. Queue both writes synchronously in the
        // last success callback to keep the transaction active on Safari.
        ;(receipt || state).onsuccess = () => {
          try {
            result = change(state.result, receipt?.result)
            if (result.state) {
              store.put(result.state, scope)
              if (token) store.add(result.receipt, key)
            }
          } catch (reason) {
            error = reason
            tx.abort()
          }
        }
      })
    }
  }
}

// Keep this primary key stable across releases, including rollbacks.
// Versions are checked inside the same transaction as each write.
export function createSaveStore({playerId, channel, backend} = {}) {
  check(id(playerId) && ['live','preview','trial'].includes(channel), 'INVALID_SCOPE')
  check(channel !== 'trial' || !backend, 'TRIAL_MEMORY_ONLY')
  const scope = [channel, playerId]
  const storage = backend ?? (channel === 'trial' ? createMemoryBackend() : createIndexedDBBackend())
  const current = saved => saved === undefined ? empty() : validate(saved)
  const write = (draft, receipt, previous) => {
    const state = validate(draft)
    if (previous) checkRetained(previous, state)
    return {value: snapshot(state), state, receipt}
  }
  return {
    read() {
      return storage.run(scope, null, false, saved => ({value: snapshot(current(saved))}))
    },
    // Legacy localStorage is never touched. The host must separately confirm
    // ownership and supply the original bytes and key. A second, different
    // profile is never merged silently. The receipt is the immutable backup.
    async importLegacy({key, playerId: owner, raw} = {}) {
      const source = channel === 'preview' ? LEGACY + '.preview' : LEGACY
      check(channel !== 'trial' && owner === playerId && key === source, 'WRONG_SOURCE')
      check(typeof raw === 'string', 'INVALID_SOURCE')
      const parsed = JSON.parse(raw)
      checkJSON(parsed)
      checkProfile(parsed)
      return storage.run(scope, ORIGIN, true, (saved, original) => {
        const previous = current(saved)
        if (original !== undefined) {
          check(saved && original === raw, 'SOURCE_CONFLICT')
          return {value: snapshot(previous)}
        }
        check(saved === undefined, 'ALREADY_STARTED')
        const profile = {...empty().profile, ...parsed}
        if (!profile.builds.red && !parsed.builds && parsed.build) profile.builds.red = copy(parsed.build)
        return write({...previous, revision: 1, profile}, raw)
      })
    },
    readLegacyBackup() {
      return storage.run(scope, ORIGIN, false, (_, original) => ({value: original ?? null}))
    },
    // Movement autosaves have no money or inventory side effects and need
    // only one current record, not a permanent receipt every few seconds.
    async checkpoint({car, hero, riding}, {expectedRevision} = {}) {
      check(count(expectedRevision) && typeof riding === 'boolean', 'INVALID_CHECKPOINT')
      const pose = ({x, z, h}) => ({x, z, h})
      const movement = {car: pose(car), hero: pose(hero), riding}
      return storage.run(scope, null, true, saved => {
        const previous = current(saved)
        check(expectedRevision === previous.revision, 'STALE_REVISION')
        const profile = {...previous.profile, ...movement}
        return write({...previous, profile, revision: previous.revision + 1})
      })
    },
    // Reuse one event ID for all retries of the same purchase or reward.
    // A revision check is optional for UI actions based on a prior snapshot.
    async transact(eventId, mutate, {expectedRevision} = {}) {
      check(id(eventId) && typeof mutate === 'function', 'INVALID_EVENT')
      return storage.run(scope, 'event:' + eventId, true, (saved, receipt) => {
        const previous = current(saved)
        if (receipt !== undefined) {
          check(saved && receipt === true, 'INVALID_RECEIPT')
          return {value: snapshot(previous)}
        }
        check(expectedRevision === undefined || previous.revision === expectedRevision, 'STALE_REVISION')
        const draft = Object.freeze({...snapshot(previous), revision: previous.revision + 1})
        const result = mutate(draft)
        if (typeof result?.then === 'function') {
          Promise.resolve(result).catch(() => {})
          throw new TypeError('A save transaction must be synchronous')
        }
        check(result !== false, 'DECLINED')
        return write(draft, true, previous)
      })
    },
    close() {
      if (!backend) storage.close?.()
    }
  }
}
