// The guarded V2 loader imports this module only for the snow course. Bind the
// same constructors before evaluating the classes that inherit from them.
export let Track, Race, Phase, WrongWay, profile, tuning, quality, collide
export function bind(engine) {
  ;({Track, Race, Phase, WrongWay, profile, tuning, quality, collide} = engine)
}

export async function load(engine, context) {
  bind(context)
  const {SnowCircuit} = await import('./circuit.mjs')
  return SnowCircuit.create(engine)
}
