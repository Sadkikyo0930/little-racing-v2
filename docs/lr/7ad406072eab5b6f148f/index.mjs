import { createScenes } from './scenes.mjs'
import { createPerformance } from './performance.mjs'
import { createResources } from './resources.mjs'

// The host owns the existing requestAnimationFrame loop and the family gate.
// Call frame(timestamp) in that loop and lock() immediately on session expiry.
export function createRuntime(options = {}) {
  return createScenes({
    ...options,
    resources: createResources(options),
    metrics: createPerformance(options)
  })
}
