// Rear tyre contact effects. All tracks use the same post-physics sample.
// No additional scene, WebGL context, timer, media download or driving state.
import {dr as Vector3, y as Color, d as BufferGeometry, u as BufferAttribute,
  bt as Mesh, Bn as ShaderMaterial, O as DataTexture} from './BufferGeometryUtils-B1nfbDRm.js'

const clamp = n => Math.min(1, Math.max(0, n))
const smooth = n => n * n * (3 - 2 * n)
const DYNAMIC = 35048, LINEAR = 1006
const texture = (name, mark, mist, edge, grit, tone, pitch) =>
  ({name, mark:new Color(mark), mist:new Color(mist), edge, grit, tone, pitch})
const road = texture('road', 0x100e19, 0xf4f7ff, .10, 1, 1, 1)
const wood = texture('wood', 0x231613, 0xf9f6eb, .18, 1.04, .74, .84)
const sand = texture('sand', 0x80512d, 0xffdfa3, .48, 1.10, .26, .72)
const snow = texture('snow', 0x3674ae, 0x5497d4, .82, 1.04, .32, .79)
const ice = texture('ice', 0x2461a2, 0xd5faff, 1, .82, .66, 1.12)

export function surfaceFor(track, car) {
  const kind = track.kind[car.trackIndex]
  if (track.course.id === 'aurora') {
    if (kind === 3) return wood
    return kind === 1 || kind === 2 ? ice : snow
  }
  if (track.course.id === 'beach') return kind === 2 || kind === 3 ? wood : sand
  return car.offroad ? sand : road
}

// On downhill cobbles V2 can briefly be a few millimetres above its sampled
// surface. Admit that error, but never paint a takeoff, spin or finish parade.
export function onTires(k) {
  if (!k.drifting || k.finished || k.spinTime > 0 || k.speed <= 6) return false
  return k.grounded || (k.vy <= 0 && k.airTime <= .12 && Math.abs(k.position.y - k.groundY) <= .065)
}

function seedRandom() {
  let state = 283969
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

// Reuse two indexed batches for the entire session. Hide unused geometry and
// skip buffer uploads as soon as the last mark or cloud fades.
function batch(scene, name, capacity, layout, shader, order) {
  const geo = new BufferGeometry()
  const indices = new Uint16Array(capacity * 6)
  for (let i = 0; i < capacity; i++) {
    const n = i * 4
    indices.set([n,n+1,n+2, n+2,n+1,n+3], i * 6)
  }
  geo.setIndex(new BufferAttribute(indices, 1))
  for (const [id, stride] of Object.entries(layout)) {
    const attr = new BufferAttribute(new Float32Array(capacity * 4 * stride), stride)
    geo.setAttribute(id, attr.setUsage(DYNAMIC))
  }
  const material = new ShaderMaterial({transparent:true, depthWrite:false, side:2, ...shader})
  material.forceSinglePass = true
  const mesh = new Mesh(geo, material)
  mesh.name = name
  mesh.visible = mesh.frustumCulled = false
  mesh.renderOrder = order
  scene.add(mesh)
  return mesh
}

// A tread pattern follows distance travelled, not frame number. Keep the
// previous edge verbatim to avoid a fan of cracks around tight corners.
const MARK_LIFE = 3.45
class Tracks {
  constructor(scene, capacity) {
    this.capacity = capacity
    this.born = new Float32Array(capacity)
    this.mesh = batch(scene, 'Drift · tracks', capacity, {position:3, aTrail:4, aInk:4}, {
      uniforms:{time:{value:0}, lifetime:{value:MARK_LIFE}},
      polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-2,
      vertexShader:`
        attribute vec4 aTrail, aInk;
        uniform float time, lifetime;
        varying vec4 ink;
        varying vec3 tread;
        void main() {
          float age = (time - aTrail.z) / lifetime;
          tread = vec3(aTrail.xy, aTrail.w * (1.0 - smoothstep(.23, 1., age)));
          ink = aInk;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader:`
        varying vec4 ink;
        varying vec3 tread;
        void main() {
          float x = abs(tread.x);
          float d = tread.y;
          float edge = smoothstep(.74, .96, x);
          float groove = 1. - smoothstep(.035, .11, abs(x - .40));
          float chevron = smoothstep(.56, .86, sin(17. * d - 4. * x));
          float cut = .29 * groove + .26 * chevron * smoothstep(.46, .8, x);
          float alpha = tread.z * (1. - cut) * (1. - smoothstep(.85, 1., x));
          if(alpha < .012) discard;
          vec3 color = mix(ink.rgb, vec3(.88,.96,1.), ink.a * edge);
          gl_FragColor = vec4(color, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }, 3)
    this.a = this.mesh.geometry.attributes
    this.clear()
  }
  clear() {
    this.next = this.count = this.size = 0
    this.mesh.visible = this.dirty = false
  }
  add(w, now, force, surface) {
    const slot = this.next, base = slot * 4
    this.next = (slot + 1) % this.capacity
    this.size = Math.max(this.size, slot + 1)
    this.count = Math.min(this.count + 1, this.capacity)
    this.born[slot] = now
    const {position, aTrail, aInk} = this.a
    const color = surface.mark
    for (let i = 0; i < 4; i++) {
      const v = base + i, here = i >= 2
      const p = here ? w.p : w.anchor, side = here ? w.side : w.lastSide
      const dir = i % 2 ? 1 : -1
      position.setXYZ(v, p.x + dir * side.x, p.y + dir * side.y, p.z + dir * side.z)
      aTrail.setXYZW(v, dir, here ? w.length : w.prevLength, here ? now : w.born,
        here ? force : w.opacity)
      aInk.setXYZW(v, color.r, color.g, color.b, surface.edge)
    }
    this.dirty = true
  }
  update(now) {
    const n = this.capacity
    while (this.count && now - this.born[(this.next + n - this.count) % n] >= MARK_LIFE)
      this.count--
    this.mesh.visible = this.count > 0
    if (!this.mesh.visible) return
    this.mesh.material.uniforms.time.value = now
    if (this.dirty) {
      this.mesh.geometry.setDrawRange(0, this.size * 6)
      for (const name in this.a) this.a[name].needsUpdate = true
      this.dirty = false
    }
  }
}

// Bake one small turbulent density field in memory. Each billboard rotates
// independently. Shading is inexpensive even when the chase view is close.
function cloudMap() {
  const n = 96, data = new Uint8Array(n * n * 4), rnd = seedRandom()
  const grid = Float32Array.from({length:4096}, rnd)
  const at = (x, y) => grid[(x & 63) + ((y & 63) << 6)]
  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y)
    const u = smooth(x-i), v = smooth(y-j)
    return (1-v)*((1-u)*at(i,j)+u*at(i+1,j)) + v*((1-u)*at(i,j+1)+u*at(i+1,j+1))
  }
  for (let j=0, i=0; j<n; j++) for (let k=0; k<n; k++, i+=4) {
    const x = (k+.5)/n, y = (j+.5)/n
    const r = Math.hypot(x-.5,y-.5)*2
    const h = .55*noise(6*x,6*y) + .28*noise(13*x+11,13*y) + .17*noise(28*x,28*y)
    const density = smooth(clamp((1-r)*1.52 + (h-.57)*1.52)) * smooth(clamp(5*(1-r)))
    data[i] = data[i+1] = data[i+2] = 146 + 108*h
    data[i+3] = Math.round(density*255)
  }
  const map = new DataTexture(data,n,n)
  map.magFilter = map.minFilter = LINEAR
  map.needsUpdate = true
  return map
}

class Smoke {
  constructor(scene, capacity) {
    this.mesh = batch(scene, 'Drift · smoke', capacity,
      {position:3, uv:2, aCloud:4, aTint:4}, {
        uniforms:{cloud:{value:cloudMap()}},
        vertexShader:`
          attribute vec4 aCloud;
          attribute vec4 aTint;
          varying vec2 vUv;
          varying vec4 tint;
          varying float frost;
          void main() {
            vUv = uv;
            tint = vec4(aTint.rgb, aCloud.w);
            frost = aTint.a;
            vec4 mv = modelViewMatrix * vec4(position, 1.);
            vec2 q = (uv - .5) * aCloud.x;
            mv.xy += mat2(aCloud.y, aCloud.z, -aCloud.z, aCloud.y) * q;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader:`
          uniform sampler2D cloud;
          varying vec2 vUv;
          varying vec4 tint;
          varying float frost;
          void main() {
            vec4 p = texture2D(cloud, vUv);
            float a = tint.a * p.a;
            if(a < .01) discard;
            vec3 c = tint.rgb * (p.r * 1.13 + .08 * vUv.y);
            // The sun-facing snow is nearly white. Give the hollows blue shade.
            c = mix(c, mix(tint.rgb, vec3(1.), smoothstep(.71,.94,p.r)), frost);
            gl_FragColor = vec4(c, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      }, 5)
    this.a = this.mesh.geometry.attributes
    this.items = Array.from({length:capacity}, () => ({age:0, life:0}))
    for (let i=0; i<capacity*4; i++) this.a.uv.setXY(i, i & 1, (i >> 1) & 1)
    this.rand = seedRandom()
    this.clear()
  }
  clear() {
    this.next = this.count = 0
    this.mesh.visible = false
    for (const p of this.items) p.life = 0
  }
  emit(w, f, rx, rz, bias, surface, force, scale) {
    const r = this.rand, p = this.items[this.next]
    this.next = (this.next + 1) % this.items.length
    const side = w.sign || bias || 1
    const dust = surface === sand || surface === snow
    const spread = side * (1.52 + r() * 1.45) + bias * (.32 + r() * .48)
    const gap = side * (.11 + .14 * r())
    p.x = w.last.x + (w.p.x - w.last.x) * f + rx*gap
    p.y = w.last.y + (w.p.y - w.last.y) * f + .16 + .11*r()
    p.z = w.last.z + (w.p.z - w.last.z) * f + rz*gap
    p.vx = rx * spread + rz * .64
    p.vz = rz * spread - rx * .64
    p.vy = 1.22 + 1.08 * r() + (dust ? .42 : 0)
    p.rotation = r() * 6.283
    p.spin = side * (.65 + r() * 1.5)
    p.life = (.47 + .23*r()) * (dust ? 1.06 : 1)
    p.age = 0
    p.size = (.84 + .44 * r()) * (.75 + .44 * force) * scale * (w.sign ? 1 : .75)
    p.alpha = (.28 + .20 * force) * (.70 + .30*r()) *
      (surface === snow ? 1.73 : dust ? 1.18 : 1) * (w.sign ? 1 : .86)
    p.tint = surface.mist
    p.frost = surface === snow ? 1 : 0
    this.count++
    return p
  }
  update(dt) {
    if (!this.count) return
    const {position, aTint, aCloud} = this.a
    let n = 0
    for (const p of this.items) {
      if (p.age >= p.life) continue
      p.age += dt
      if (p.age >= p.life) continue
      const t = p.age / p.life
      const drag = p.age * (1 - .38*t)
      const x = p.x + p.vx*drag, y = p.y + p.vy*drag, z = p.z + p.vz*drag
      const angle = p.rotation + p.spin*drag
      const u = Math.cos(angle), v = Math.sin(angle)
      const radius = p.size * (.73 + 1.37*t)
      const alpha = p.alpha * (1-smooth(t)) * (1-.35*t)
      const c = p.tint
      for (let j=0;j<4;j++) {
        const i = n*4+j
        position.setXYZ(i, x, y, z)
        aTint.setXYZW(i, c.r, c.g, c.b, p.frost)
        aCloud.setXYZW(i, radius, u, v, alpha)
      }
      n++
    }
    this.count = n
    this.mesh.visible = n > 0
    this.mesh.geometry.setDrawRange(0, n*6)
    position.needsUpdate = aTint.needsUpdate = aCloud.needsUpdate = true
  }
}

// One voice in V2's existing effects bus. A broad scrub under two closely
// spaced resonances sounds like tyre rubber without a continuous pure beep.
// The onset bends down into the slide. A short gate keeps turns and boosts
// separate, and mutes or pauses never leave an oscillator playing audibly.
export class TireSound {
  constructor(audio) {
    this.audio = audio
    const c = audio.ctx
    const source = c.createBufferSource()
    const noise = c.createBuffer(1, Math.round(c.sampleRate*1.4), c.sampleRate)
    const samples = noise.getChannelData(0), random = seedRandom()
    for (let i=0; i<samples.length; i++) samples[i] = 2*random()-1
    source.buffer = noise
    source.loop = true
    const filter = (frequency, q) => {
      const node = c.createBiquadFilter()
      node.type = 'bandpass'
      node.frequency.value = frequency
      node.Q.value = q
      source.connect(node)
      return node
    }
    const bus = () => {
      const gain = c.createGain()
      gain.gain.value = 0
      gain.connect(audio.master)
      return gain
    }
    this.filter = filter(1480, .82)
    this.gain = bus()
    this.filter.connect(this.gain)
    this.squeal = bus()
    this.voice = filter(845, 27)
    this.harmonic = filter(1280, 37)
    this.voice.connect(this.squeal)
    const upper = c.createGain()
    upper.gain.value = .54
    this.harmonic.connect(upper).connect(this.squeal)
    // Light flutter keeps the two friction bands moving between screen frames.
    const lfo = c.createOscillator(), depth = c.createGain()
    lfo.frequency.value = 12.6
    depth.gain.value = 21
    lfo.connect(depth)
    depth.connect(this.voice.frequency)
    depth.connect(this.harmonic.frequency)
    // A quiet, rough bending partial reads as rubber on a phone speaker.
    this.rub = c.createOscillator()
    this.rub.type = 'triangle'
    const grain = c.createGain(), level = c.createGain()
    grain.gain.value = 730
    level.gain.value = .084
    filter(46, .64).connect(grain).connect(this.rub.frequency)
    depth.connect(this.rub.frequency)
    this.rub.connect(level).connect(this.squeal)
    this.rub.start()
    lfo.start()
    source.start()
    this.target = audio._skidTarget = {active:false, intensity:0, noise:0, squeal:0}
    this.last = -1
  }
  slide(surface, force, speed, tier) {
    const a = this.audio, t = a.ctx.currentTime, target = this.target
    if (a.muted || !a.enabled) return this.stop()
    if (!target.active) this.start = t
    else if (t - this.last < .022 && surface === this.surface) return
    this.last = t
    this.surface = surface
    const age = t - this.start
    const chirp = Math.exp(-10 * age)
    const rush = clamp(speed / 39)
    const pitch = (625 + rush*248 + force*175 + tier*38 + chirp*276 +
      33*Math.sin(32*age) + 17*Math.sin(87*age)) * surface.pitch
    const softness = surface === snow || surface === ice ? .35 : 1
    const noise = (.081 + .076*force + .034*chirp) * surface.grit * softness
    const squeal = (.36 + .47*force + .21*chirp) * surface.tone * softness
    this.filter.frequency.setTargetAtTime((950 + 780*rush + 420*force) * surface.pitch, t, .042)
    if (age === 0) this.rub.frequency.setValueAtTime(pitch + 117, t)
    this.rub.frequency.setTargetAtTime(pitch * (1.08 + .031*Math.sin(24*age)), t, .032)
    this.voice.frequency.setTargetAtTime(pitch, t, .019)
    this.harmonic.frequency.setTargetAtTime(pitch * (1.36 + .06*Math.cos(age*18)), t, .023)
    this.gain.gain.setTargetAtTime(noise, t, .017)
    this.squeal.gain.setTargetAtTime(squeal, t, .024)
    target.active = true
    target.intensity = force
    target.noise = noise
    target.squeal = squeal
  }
  stop() {
    if (!this.target.active) return
    const t = this.audio.ctx.currentTime
    this.gain.gain.setTargetAtTime(0,t,.029)
    this.squeal.gain.setTargetAtTime(0,t,.022)
    this.target.active = false
    this.target.intensity = this.target.noise = this.target.squeal = 0
  }
}

// Sample the visible suspension after syncVisual. In particular, the kart's
// visual yaw can differ substantially from its travel direction in a slide.
function rearAxle(model) {
  let rear = model.wheels.filter(w => w.pivot && !w.steer)
  if (!rear.length) {
    // The birthday car has reference anchors but its wheels are baked into
    // the body. The common fragment car uses its rocket effect's rear mounts.
    rear = ['wheel_rl_pivot','wheel_rr_pivot'].map(name => ({
      pivot:model.body.getObjectByName(name)
    })).filter(w => w.pivot)
    if (rear.length !== 2) {
      const common = model.group.name === 'fragCarCommon'
      rear = [-1,1].map(sign => ({
        local:new Vector3(sign * (common ? 1.03 : .74), .10, common ? -.89 : -.95)
      }))
    }
  }
  return rear.map(w => {
    const radius = w.radius || model.wheelRadius || .32
    return {
      pivot:w.pivot, local:w.local, width:rear.length === 1 ? .25 : Math.min(.53,.23+radius*.53),
      p:new Vector3(), side:new Vector3(), anchor:new Vector3(),
      lastSide:new Vector3(), last:new Vector3(), fresh:true
    }
  })
}

export function createDriftEffects(scene, track, audio, low = false, particles) {
  const marks = new Tracks(scene, low ? 352 : 512)
  const smoke = new Smoke(scene, low ? 60 : 108)
  const stats = {segments:0, smoke:0, lastMark:null, lastSmoke:null}
  const mark = {}, plume = {}
  let car, nextSpark = 0, wheels = [], active = false, now = 0, surface, sampled = false
  const quiet = () => {
    active = false
    for (const w of wheels) w.fresh = true
    audio.skid?.stop()
  }
  function player(k, dt) {
    sampled = true
    if (car !== k) {
      quiet()
      car = k
      wheels = rearAxle(k.model)
    }
    if (audio.ready && !audio.skid) audio.skid = new TireSound(audio)
    if (!onTires(k) || globalThis.document?.hidden) {
      if (active) quiet()
      return
    }
    active = true
    surface = surfaceFor(track,k)
    const speed = k.speed, tier = k.driftTier
    const slip = clamp(Math.abs(k.lateral || 0) / Math.max(2, .62*(k.profile.driftLateralMax || 5.5)))
    const force = clamp(.34 + .28*clamp(speed/31) + .33*slip + .06*tier)
    const rx = Math.cos(k.visualYaw), rz = -Math.sin(k.visualYaw)
    const widthScale = k.model.body.scale.x
    const space = low ? .89 : .58
    const alpha = (surface === snow || surface === ice ? .84 : .94)*(.66+.34*force)
    const gap = Math.max(1.65, speed * Math.min(dt,.1)*1.6 + .8)
    const heading = particles && now >= nextSpark && track.course.id !== 'aurora' ? k.forward : null
    if (heading) nextSpark = now + 1/(low ? 18 : 27)
    for (const w of wheels) {
      if (w.pivot) w.pivot.getWorldPosition(w.p)
      else k.model.body.localToWorld(w.p.copy(w.local))
      const hit = track.surfaceAt(w.p, k.trackIndex)
      const normal = hit.normal, ground = hit.y
      const sign = (w.p.x-k.position.x)*rx + (w.p.z-k.position.z)*rz
      w.sign = wheels.length === 1 ? 0 : Math.sign(sign)
      w.p.y = ground + .029
      if (heading) particles.driftSparks(w.p.x, ground+.11, w.p.z, heading, tier, speed)
      w.side.set(rx, -(normal.x*rx+normal.z*rz) / Math.max(.55,normal.y), rz)
        .normalize().multiplyScalar(.5*w.width*widthScale)
      let distance = w.last.distanceTo(w.p)
      // Re-seed after a course reset, jump, teleport or change of vehicle.
      if (w.fresh || distance > gap || Math.abs(w.p.y - w.last.y) > 1.6) {
        w.fresh = false
        w.last.copy(w.p)
        w.anchor.copy(w.p)
        w.lastSide.copy(w.side)
        w.length = w.prevLength = 0
        w.born = now
        w.opacity = .1
        w.remaining = 0
        distance = 0
      }
      const length = w.anchor.distanceTo(w.p)
      if (length >= (low ? .58 : .38)) {
        w.prevLength = w.length
        w.length += length
        marks.add(w, now, alpha, surface)
        stats.segments++
        mark.ax=w.anchor.x; mark.ay=w.anchor.y; mark.az=w.anchor.z
        mark.bx=w.p.x; mark.by=w.p.y; mark.bz=w.p.z
        mark.ry=ground; mark.ray=w.anchor.y-.029; mark.base=alpha; mark.life=MARK_LIFE
        stats.lastMark = mark
        w.anchor.copy(w.p)
        w.lastSide.copy(w.side)
        w.opacity = alpha
        w.born = now
      }
      // Interpolate in space so even at 25 fps the plume stays continuous.
      const count = Math.max(0, 1 + Math.floor((distance-w.remaining)/space))
      const limit = Math.min(count, low ? 3 : 5)
      for (let j=0; j<limit; j++) {
        const f = distance ? clamp((w.remaining + (j+.5)*count/limit*space - .5*space) / distance) : 1
        const p = smoke.emit(w,f,rx,rz,k.driftDir,surface,force,widthScale)
        plume.x=p.x; plume.y=p.y; plume.z=p.z; plume.ry=ground
        stats.lastSmoke=plume
        stats.smoke++
      }
      w.remaining = Math.max(0,w.remaining + count*space - distance)
      w.last.copy(w.p)
    }
    if (audio.ready && audio.enabled && !audio.muted) {
      audio.skid.slide(surface,force,speed,tier)
    }
  }
  function update(dt) {
    if (active && !sampled) quiet()
    sampled = false
    now += dt
    marks.update(now)
    smoke.update(dt)
    if (globalThis.__R5_FX_PROBE__) globalThis.__R5_FX_SNAPSHOT__ = snapshot()
  }
  function reset() {
    quiet()
    wheels = []
    car = surface = null
    sampled = false
    now = nextSpark = stats.segments = stats.smoke = 0
    stats.lastMark = stats.lastSmoke = null
    marks.clear()
    smoke.clear()
  }
  function snapshot() {
    const s = audio.skid, mesh = marks.mesh, geo = mesh.geometry
    return {
      active, wheels:wheels.length, material:surface?.name, segments:stats.segments,
      smoke:stats.smoke, live:marks.count, partsActive:smoke.count,
      mark:stats.lastMark && {...mark}, smokeLast:stats.lastSmoke && {...plume},
      pendingMode:car?.profile?.id,
      meshInfo:{type:mesh.type, ctor:mesh.constructor.name, isMesh:mesh.isMesh,
        inst:!!mesh.isInstancedMesh, matType:mesh.material.type, idxCount:geo.index.count,
        posCount:geo.attributes.position.count, alpCount:geo.attributes.aTrail.count},
      player:car && {...car.position, speed:car.speed, lateral:car.lateral, grounded:car.grounded,
        drifting:car.drifting, gap:car.position.y-car.groundY, air:car.airTime},
      audio:s ? {
        ready:audio.ready, enabled:audio.enabled, muted:audio.muted, master:audio.master.gain.value,
        noise:s.gain.gain.value, squeal:s.squeal.gain.value, filter:s.filter.frequency.value,
        osc:s.voice.frequency.value, osc2:s.harmonic.frequency.value, ctxState:audio.ctx.state,
        target:{...s.target}
      } : null
    }
  }
  return {player, update, reset, snapshot, stats}
}
