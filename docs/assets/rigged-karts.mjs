import {
  G as Group, c as Box3, It as PlaneGeometry, bt as Mesh, xt as BasicMaterial,
} from './BufferGeometryUtils-B1nfbDRm.js';
import { t as GLTFLoader } from './GLTFLoader-BaXP2m-J.js';
import { r as shadowTexture } from './model-MAgXfVWW.js';
import { loadHeroA, createHeroADriver } from './heroA-DCvrBmCy.js';
import { createCFlame } from './c-flame.mjs';

const codes = ['FL', 'FR', 'RL', 'RR'];
const RESCUE = 'bubble-rescue';
const SHUTTLE = 'frag_aurora';
let lightDrive;
const configs = {
  [SHUTTLE]: {
    scale: 1, road: 0, driver: true, steerMax: 16,
    cam: { dist: 7.54, height: 4.0, lookY: 1.23, lookAhead: 4.4 },
    camShort: { dist: 7.94, height: 4.27, lookY: 1.21, lookAhead: 4.1 },
  },
  [RESCUE]: {
    scale: 1, road: 0, driver: true, steerMax: 16,
    cam: { dist: 7.4, height: 4.22, lookY: 1.3, lookAhead: 4.7 },
    camShort: { dist: 7.88, height: 4.42, lookY: 1.26, lookAhead: 4.46 },
  },
  'tiger-kart': {
    scale: 3.07, road: -.00218, driver: true, steerMax: 16,
    cam: { dist: 7.0, height: 4.2, lookY: 1.16, lookAhead: 4.6, shoulder: .85 },
    camShort: { dist: 7.5, height: 4.35, lookY: 1.13, lookAhead: 4.25, shoulder: .85 },
  },
  'monster-truck': {
    scale: 3.28, road: .00001, driver: false, steerMax: 14,
    cam: { dist: 7.6, height: 3.9, lookY: 1.49, lookAhead: 4.45 },
    camShort: { dist: 8.2, height: 4.25, lookY: 1.36, lookAhead: 4.25 },
  },
};
const loader = new GLTFLoader();
const loads = new Map();
const prototypes = new Map();

export const isRiggedKart = id => Object.hasOwn(configs, id);

// No extra downloads until this kart is selected. Prefer the same compact
// Hero A as the garage, with the original uncompressed driver as fallback.
let attachRescue;
async function rescueDriver() {
  if (typeof WebAssembly === 'object') {
    try {
      const { MeshoptDecoder } = await import('./vendor/meshopt-0.24.module.js');
      if (MeshoptDecoder.supported) {
        const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
        return (await gltf.loadAsync(new URL('./garage/driver.glb', import.meta.url).href)).scene;
      }
    } catch { /* The original race driver works without Meshopt. */ }
  }
  if (!await loadHeroA()) throw new Error('Missing rescue driver');
  return createHeroADriver({ y: 0, z: 0, scale: 1 });
}

async function loadKartScene(id, config) {
  if (id === SHUTTLE) {
    const [parts,hero] = await Promise.all([import('../packs/CAR-001/r2/entry.mjs'), rescueDriver()]);
    const {root} = parts.buildAurora();
    lightDrive = parts.lightDrive;
    hero.name = 'HeroADriving';
    root.getObjectByName('DriverMount').add(hero);
    return root;
  }
  if (id === RESCUE) {
    const [{ buildRescue }, hero] = await Promise.all([import('./bubble-rescue.mjs'), rescueDriver()]);
    const { root, attach } = buildRescue();
    attachRescue = attach;
    hero.name = 'HeroADriving';
    root.getObjectByName('DriverMount').add(hero);
    return root;
  }
  // The mobile copy keeps the same joints and triangles, with smaller texture
  // atlases. The tiger's driver is already attached to its original mount.
  const touch = navigator.maxTouchPoints > 0 || window.matchMedia?.('(pointer: coarse)').matches;
  if (touch && typeof WebAssembly === 'object') {
    const { MeshoptDecoder } = await import('./vendor/meshopt-0.24.module.js');
    if (MeshoptDecoder.supported) {
      const mobile = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      const { scene } = await mobile.loadAsync(new URL('./karts/' + id + '-mobile.glb', import.meta.url).href);
      if (config.driver && !scene.getObjectByName('DriverMount')?.getObjectByName('HeroADriving')) {
        throw new Error('Missing mobile driver');
      }
      return scene;
    }
  }
  const [{ scene }, hero] = await Promise.all([
    loader.loadAsync(new URL('./karts/' + id + '-final.glb', import.meta.url).href),
    config.driver ? loadHeroA() : null,
  ]);
  if (config.driver && (!hero || !scene.getObjectByName('DriverMount'))) throw new Error('Missing tiger driver or mount');
  return scene;
}

export function loadRiggedKart(id) {
  if (!isRiggedKart(id)) return Promise.reject(new Error('Unknown kart: ' + id));
  if (prototypes.has(id)) return Promise.resolve(prototypes.get(id));
  if (loads.has(id)) return loads.get(id);
  const config = configs[id];
  const ready = loadKartScene(id, config).then(scene => {
    for (const code of codes) {
      const spin = scene.getObjectByName('Wheel_' + code);
      const pivot = scene.getObjectByName((code.startsWith('F') ? 'Steer_' : 'Axle_') + code);
      if (!spin || !pivot || spin.parent !== pivot || !(spin.userData.radius > 0)) {
        throw new Error('Invalid wheel joint ' + id + ' ' + code);
      }
    }
    scene.traverse(node => {
      if (!node.isMesh) return;
      node.castShadow = true;
      node.receiveShadow = false;
      node.userData.sharedAsset = true;
    });
    prototypes.set(id, scene);
    return scene;
  }).finally(() => loads.delete(id));
  loads.set(id, ready);
  return ready;
}

export function createRiggedKart(id, { garage = false } = {}) {
  const proto = prototypes.get(id);
  if (!proto) return null;
  const config = configs[id];
  const model = proto.clone(true);
  model.scale.setScalar(config.scale);
  model.position.y = -config.road * config.scale;

  const group = new Group();
  group.name = id;
  const body = new Group();
  body.add(model);
  group.add(body);
  // RELEASE-07: boss-approved C-scheme flame, body-local outlets, no legacy column.
  const cFlame = garage || id === SHUTTLE || id === RESCUE ? null : createCFlame();
  if (cFlame) {
    cFlame.setCar(id);
    body.add(cFlame.root);
    // Geometry/textures are component-owned: cFlame.dispose() releases them.
    cFlame.root.traverse(node => {
      if (node.isMesh || node.isPoints) node.userData.sharedAsset = true;
    });
  }

  // The main race animator expects a driver transform. The empty handle needs no mesh.
  const driver = id === RESCUE || id === SHUTTLE ? model.getObjectByName('DriverMount') : new Group();
  if (config.driver && !model.getObjectByName('DriverMount').getObjectByName('HeroADriving')) {
    const hero = createHeroADriver({ y: 0, z: 0, scale: 1 });
    model.getObjectByName('DriverMount').add(hero);
  }
  const wheels = codes.map(code => {
    const steer = code.startsWith('F');
    const pivot = model.getObjectByName((steer ? 'Steer_' : 'Axle_') + code);
    const spin = model.getObjectByName('Wheel_' + code);
    return { pivot, spin, steer, restY: pivot.position.y, suspension: 0,
      radius: spin.userData.radius * config.scale };
  });
  const bounds = new Box3().setFromObject(model);
  const blob = garage ? null : new Mesh(
    new PlaneGeometry((bounds.max.x - bounds.min.x) * 1.17, (bounds.max.z - bounds.min.z) * 1.17),
    new BasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: .85 })
  );
  if (blob) {
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = .03;
    blob.renderOrder = -1;
    group.add(blob);
  }

  const rescue = id === RESCUE ? attachRescue(model) : null;
  if (rescue) group.rescue = rescue;
  const jets = !garage && id === SHUTTLE ? lightDrive(model) : null;
  const visualHook = jets || (rescue ? (kart, dt) => rescue.update(dt, {
    speed: kart.speed, steer: kart.steerVisual, drift: kart.drifting, boost: kart.boostTime > 0,
  }) : undefined);
  return { group, body, driver, driverLean: jets ? .28 : rescue ? .32 : 0, visualHook, wheels, blob, flames: [], cFlame, wheelRadius: wheels[0].radius,
    steerMax: config.steerMax * Math.PI / 180, cam: config.cam, camShort: config.camShort };
}
