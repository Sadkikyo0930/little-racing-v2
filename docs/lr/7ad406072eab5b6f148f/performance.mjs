// Only take a sorted copy on demand. The frame loop writes into a fixed ring.
export function createPerformance({ frameWindow = 300 } = {}) {
  if (!Number.isSafeInteger(frameWindow) || frameWindow < 1 || frameWindow > 60000) {
    throw new RangeError('Invalid frame sample window')
  }
  const durations = new Float64Array(frameWindow)
  let frames = 0, samples = 0, cursor = 0, stalls = 0, previous = null
  let loads = 0, failures = 0, cancellations = 0, lastLoadMs = null, lastScene = null

  function frame(time) {
    if (!Number.isFinite(time)) return
    frames++
    if (previous !== null && time > previous) {
      const duration = time - previous
      durations[cursor] = duration
      cursor = (cursor + 1) % frameWindow
      if (samples < frameWindow) samples++
      if (duration > 100) stalls++
    }
    previous = time
  }

  function loaded(id, elapsedMs) {
    loads++
    lastScene = id
    lastLoadMs = Math.max(0, elapsedMs)
    previous = null
    samples = cursor = 0
  }

  function snapshot() {
    const data = durations.slice(0, samples).sort()
    const total = data.reduce((sum, n) => sum + n, 0)
    return {
      frames, samples, stalls,
      fps: samples ? 1000 * samples / total : null,
      p95Ms: samples ? data[Math.ceil(samples * 0.95) - 1] : null,
      loads, failures, cancellations, lastScene, lastLoadMs
    }
  }

  return {
    frame, loaded, snapshot,
    interrupt() { previous = null },
    failed() { failures++ },
    cancelled() { cancellations++ }
  }
}
