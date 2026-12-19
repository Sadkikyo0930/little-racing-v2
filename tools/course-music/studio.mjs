// Offline stereo renderer. Only the finished songs are shipped to the game.
// A score position is a sixteenth note. All tails wrap around the loop.
import { voices } from './voices.mjs'

export const rate = 44100
const { abs, min, max, round, sin, cos, sqrt, PI, tanh } = Math
const pair = n => [new Float32Array(n), new Float32Array(n)]

export function studio({ bars, bpm, seed, swing = 0, space = 1, echo = .75 }) {
  const frames = round(rate * bars * 240 / bpm)
  const unit = frames / (bars * 16)
  const dry = pair(frames), room = pair(frames), delay = pair(frames)
  const bank = new Map()
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1)
  const noise = (n) => {
    const wave = new Float32Array(n)
    for (let i = 0; i < n; i++) wave[i] = random()
    return wave
  }
  const sample = (voice, key, seconds, variation) => {
    const id = [voice, key, round(seconds * 1000), variation].join('/')
    if (bank.has(id)) return bank.get(id)
    if (!voices[voice] || !Number.isFinite(key)) throw Error('Bad voice: ' + id)
    const hz = 440 * 2 ** ((key - 69) / 12)
    const fn = voices[voice](hz, seconds, variation)
    const size = round(fn.lengthSec * rate)
    const buf = noise(size)
    for (let j = 0; j < size; j++) {
      const t = j / rate
      buf[j] = fn.at(t, buf[j]) * min(1, j / 24, (size - j - 1) / 150)
    }
    bank.set(id, buf)
    return buf
  }
  function hit(voice, pos, key, beats, gain, pan = 0, wet = .1, send = 0, variant = 0, human = 0) {
    const start = round(unit * (pos + (round(pos) & 1 ? swing : 0)) + human * rate)
    const wave = sample(voice, key, beats * unit / rate, variant)
    const theta = (pan + 1) * PI / 4
    const l = gain * cos(theta), r = gain * sin(theta)
    const [dl,dr] = dry, [rl,rr] = room, [el,er] = delay
    for (let j = 0, k = (start + frames) % frames; j < wave.length; j++) {
      const x = wave[j] * l, y = wave[j] * r
      dl[k] += x; dr[k] += y
      if (wet) { rl[k] += x * wet; rr[k] += y * wet }
      if (send) { el[k] += x * send; er[k] += y * send }
      if (++k === frames) k = 0
    }
  }

  // A syncopated stereo echo and a diffuse, damped room. Feed the last
  // few seconds through first so the first downbeat already has a tail.
  function ambience() {
    const [l,r] = dry, [a,b] = room, [u,v] = delay
    const echo1 = round(4 * unit * echo), echo2 = round(4 * unit * (echo + .25))
    const taps = [1483, 1607, 1867, 2041].map(n => new Float32Array(round(n * space)))
    const [p,q,s,t] = taps, lead = round(rate * .017)
    let x = 0, y = 0, f = 0, g = 0, m = 0, n = 0, hiL = 0, hiR = 0
    for (let i = -rate * 3; i < frames; i++) {
      const j = (i + frames) % frames
      const e1 = (j + frames - echo1) % frames, e2 = (j + frames - echo2) % frames
      x += .43 * (v[e1] - x); y += .39 * (u[e2] - y)
      const k = (j + frames - lead) % frames
      const o = i + rate * 3, pi = o % p.length, qi = o % q.length
      const si = o % s.length, ti = o % t.length
      f += .45 * (p[pi] - f); g += .4 * (q[qi] - g)
      m += .47 * (s[si] - m); n += .43 * (t[ti] - n)
      hiL += .024 * (a[k] - hiL); hiR += .024 * (b[k] - hiR)
      const left = a[k] - hiL + x * .23, right = b[k] - hiR + y * .23
      p[pi] = left + .352 * (f + g + m + n)
      q[qi] = right + .352 * (f - g + m - n)
      s[si] = left * .76 + .352 * (f + g - m - n)
      t[ti] = -right * .76 + .352 * (f - g - m + n)
      if (i < 0) continue
      l[j] += x + .54 * (f + n - g)
      r[j] += y + .54 * (g + m - f)
    }
  }

  function finish(level, ceiling = .744) {
    ambience()
    const [l,r] = dry
    let dc1 = 0, dc2 = 0, env = 0, reduction = 1, sum = 0
    // Keep the lower midrange clear for the motor. Restore some attack
    // above the fundamentals for phone speakers.
    function makeEQ() {
      let low=0, mid=0, top=0
      return x => {
        low += .013*(x-low)
        mid += .046*(x-mid)
        top += .207*(x-top)
        return x - .188*(mid-low) + .122*(x-top)
      }
    }
    const left=makeEQ(), right=makeEQ()
    // Decorrelate only the upper parts of the mix. The short side taps
    // cancel in mono, with bass, kick and main tune still in the centre.
    const width = new Float32Array(1051)
    let fundamental=0, sideFloor=0
    // Linked soft-knee bus compressor and DC/rumble rejection.
    for (let i = -rate; i < frames; i++) {
      const j = (i + frames) % frames
      dc1 += .003 * (l[j] - dc1); dc2 += .003 * (r[j] - dc2)
      const baseL = left(l[j] - dc1), baseR = right(r[j] - dc2)
      const mono = (baseL+baseR)*.5, side = (baseL-baseR)*.5
      fundamental += .05*(mono-fundamental)
      sideFloor += .023*(side-sideFloor)
      const k = (i+rate) % width.length
      const stereo = (side-sideFloor)*.54 + .191*width[k] - .151*width[(k+524)%width.length]
      width[k] = mono-fundamental
      const a = baseL + stereo, b = baseR - stereo
      const power = (a * a + b * b) * .5
      env += (power > env ? .0014 : .00023) * (power - env)
      const target = (1 + 7 * env) ** -.27
      reduction += .0019 * (target - reduction)
      if (i < 0) continue
      l[j] = a * reduction; r[j] = b * reduction
      sum += l[j] * l[j] + r[j] * r[j]
    }
    const drive = 10 ** (level / 20) / sqrt(sum / (2 * frames))
    // Soft saturation before a short linked look-ahead limiter. Leave
    // headroom for MP3 reconstruction on small speakers.
    const look = 180, peaks = new Float32Array(Math.ceil(frames / look))
    for (let j = 0; j < frames; j++) {
      const k = (j / look) | 0
      const edge = min(1, j / 82, (frames - 1 - j) / 82)
      l[j] = edge * 1.31 * tanh(l[j] * drive / 1.31)
      r[j] = edge * 1.31 * tanh(r[j] * drive / 1.31)
      peaks[k] = max(peaks[k], abs(l[j]), abs(r[j]))
    }
    const gain = new Float32Array(peaks.length)
    let g = 1
    for (let i = -150; i < gain.length; i++) {
      const k = (i + gain.length) % gain.length
      const target = min(1, ceiling / max(.001, peaks[k], peaks[(k + gain.length - 1) % peaks.length], peaks[(k + 1) % peaks.length]))
      g = min(target, g + .056 * (1 - g))
      if (i >= 0) gain[i] = g
    }
    const pcm = new Float32Array(frames * 2)
    for (let j = 0; j < frames; j++) {
      const k = (j / look) | 0, x = (j % look) / look
      const v = gain[k] * (1 - x) + gain[(k + 1) % gain.length] * x
      pcm[2*j] = v * l[j]; pcm[2*j+1] = v * r[j]
    }
    return pcm
  }
  return { hit, finish, random, frames, unit }
}
