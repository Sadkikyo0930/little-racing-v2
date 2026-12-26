// Share the existing WebGL context, game models and mounting points. This
// module is only imported when someone wants to spin a car in the garage.
import { t as GLTFLoader } from '../GLTFLoader-BaXP2m-J.js';
import { MeshoptDecoder } from '../vendor/meshopt-0.24.module.js';
import { isRiggedKart, loadRiggedKart, createRiggedKart } from '../rigged-karts.mjs';
import {
  c as Box3, dr as Vector3, M as DirectionalLight, q as HemisphereLight,
  Yn as Texture, p as CanvasTexture, Ln as SRGBColorSpace, It as PlaneGeometry, bt as Mesh,
  xt as BasicMaterial, G as Group, zn as Scene, Pt as PerspectiveCamera,
} from '../BufferGeometryUtils-B1nfbDRm.js';
import { n as createKart, t as characters } from '../model-MAgXfVWW.js';

// [yaw in radians, camera elevation in degrees, zoom, vertical and lateral aim]
const poses = {
  frag_aurora: [.81, 11.1, .876, -.156, .076],
  'bubble-rescue': [.806, 10.25, .857, -.036, .024],
  'tiger-kart': [.78, 8.5, .87, -.126, -.07],
  'monster-truck': [.75, 8.5, .84, -.143, .035],
  red: [.72, 9.5, 1.22, -.125, .15],
  turtle: [.76, 8.5, .914, -.105, -.075],
  moto: [1, 9, 1.02, -.01],
  frag_common: [.7, 10, 1.04, -.117, .05],
  frag_rare: [.74, 9.5, 1.138, .045, .166],
  'birthday-star-6': [-.69, 10, 1.12, .128, -.211],
};

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const fetchScene = async path => (await loader.loadAsync(new URL(path,import.meta.url).href)).scene;
let seated;
function driver() {
  seated ??= fetchScene('./driver.glb').catch(error => { seated = null; throw error; });
  return seated.then(scene => scene.clone(true));
}

async function displayModel(id) {
  if (id === 'bubble-rescue' || id === 'frag_aurora') {
    await loadRiggedKart(id);
    return createRiggedKart(id, {garage:true}).group;
  }
  if (!MeshoptDecoder.supported) {
    const { GarageStage } = await import('../stage-birthday-integration.mjs');
    const stage = new GarageStage();
    if (!await stage.show(id)) throw new Error('Model not available');
    return stage._car;
  }
  if (isRiggedKart(id)) {
    if (navigator.maxTouchPoints || matchMedia('(pointer: coarse)').matches) {
      // Reuse the same pending download and the wheel rig when a race follows.
      await loadRiggedKart(id);
      return createRiggedKart(id, {garage:true}).group;
    }
    const body = await fetchScene('../karts/' + id + '-mobile.glb');
    body.scale.setScalar(id === 'tiger-kart' ? 3.07 : 3.28);
    return new Group().add(body);
  }
  if (id === 'red') {
    const hero = await driver();
    hero.position.set(0,.655,-.045);
    const kart = createKart(characters[1], 1, {driver: hero});
    for (const wheel of kart.wheels) wheel.pivot.name = 'kartTire';
    return kart.group;
  }
  if (id === 'birthday-star-6') {
    const [car, hero] = await Promise.all([fetchScene('./birthday-star-6.glb'),fetchScene('./standing.glb')]);
    car.traverse(node => {
      if (!node.isMesh) return;
      const {map,color,side} = node.material;
      node.material.dispose();
      node.material = new BasicMaterial({map,color,side});
    });
    const bounds = new Box3().setFromObject(car), human = new Box3().setFromObject(hero);
    hero.position.set(bounds.max.x - human.min.x + .16,-human.min.y,.2);
    return new Group().add(car, hero);
  }
  const [body, hero] = await Promise.all([fetchScene('./' + id + '.glb'),id === 'moto' ? null : driver()]);
  if (!hero) return body;
  // Use the seat definitions shipped with the original race cars.
  let seat;
  if (id === 'turtle') seat = (await import('../turtleKart-BXwXfPDa.js')).TURTLE_SEAT;
  if (id === 'frag_common') {
    seat = (await import('../fragCarCommon-Bj8cS9q_.js')).COMMON_SEAT;
    body.scale.setScalar(3.4442);
    body.position.y = .7209;
  }
  if (id === 'frag_rare') seat = (await import('../fragCarRare-DrVln18k.js')).RARE_SEAT;
  hero.position.set(seat.x || 0,seat.y,seat.z);
  hero.scale.setScalar(seat.applyScale ? seat.scale ** 2 : seat.scale);
  return new Group().add(body,hero);
}

// One small opacity texture per vehicle provides the soft shadow and contact
// patches. No extra shadow pass is needed while the turntable rotates.
function contactMap(group, size, id) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const ctx = canvas.getContext('2d');
  const stamp = (x,z,rx,rz,opacity) => {
    ctx.save();
    ctx.translate(96 + 192*x/(size.x*1.52), 96 + 192*z/(size.z*1.45));
    ctx.scale(192*rx/(size.x*1.52),192*rz/(size.z*1.45));
    const gradient = ctx.createRadialGradient(0,0,0,0,0,1);
    gradient.addColorStop(0,'rgba(3,12,31,' + opacity + ')');
    gradient.addColorStop(.48,'rgba(4,11,27,' + opacity*.71 + ')');
    gradient.addColorStop(1,'rgba(7,15,31,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(-1,-1,2,2);
    ctx.restore();
  };
  const birthday = id === 'birthday-star-6';
  stamp(birthday ? -.34 : 0, 0,size.x * (birthday ? .52 : .71),size.z * .68,.66);
  group.updateMatrixWorld(true);
  group.traverse(o => {
    if (!/^(?:kartTire|Wheel_[FR][LR]|wheel_[fr][lr]?_pivot)$/.test(o.name)) return;
    const p = o.getWorldPosition(new Vector3());
    const w = Math.min(size.x*.167,size.z*.152);
    stamp(p.x,p.z,w, w*1.23, .78);
  });
  if (id === 'frag_common') {
    for (const x of [-.95,.95]) for (const z of [-.9,1.04]) stamp(x,z,.51,.6,.93);
  }
  if (birthday) stamp(1.06,.2,.46,.42,.86);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}

export class Turntable {
  constructor(engine) {
    this.engine = engine;
    this.turntable = new Group();
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(18,1,.1,120);
    this.carRoot = new Group();
    this._cars = new Map();
    this.scene.add(this.turntable);
    this.turntable.add(this.carRoot);
    const sun = (color, intensity, x, y, z) => {
      const light = new DirectionalLight(color, intensity);
      light.position.set(x, y, z);
      this.scene.add(light);
    };
    this.scene.add(new HemisphereLight(0xfff8ed, 0x9bb8f1, 1.68));
    sun(0xfff2dc, 2.15, 4, 7, 5);
    sun(0xbadfff, 1.15, -5, 3, 2);
    sun(0xffecd7, 3.1, -3, 4, -5);
    this.shadow = new Mesh(new PlaneGeometry(1, 1), new BasicMaterial({
      transparent: true, depthWrite: false, opacity: .98,
    }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = -1;
    this.turntable.add(this.shadow);
    this.pending = new Map();
  }

  // Loading never changes the visible car. A late response (including the
  // birthday car's two independent assets) cannot replace the last selection.
  async load(id) {
    if (this._cars.has(id)) return this._cars.get(id);
    if (!this.pending.has(id)) {
      this.pending.set(id, this._load(id).finally(() => this.pending.delete(id)));
    }
    return this.pending.get(id);
  }

  async _load(id) {
    if (!Object.hasOwn(poses, id)) throw new Error('Unknown car');
    const group = await displayModel(id);
    const shadows = [];
    group.traverse(o => {
      // The daylight studio skips reflection baking. Keep the base
      // colours of reflective rims and paint without changing race materials.
      if (o.material?.metalness > .28) {
        o.material = o.material.clone();
        o.material.metalness = .26;
      }
      if (o.isMesh && o.geometry.type === 'PlaneGeometry' && o.material.transparent &&
          o.material.depthWrite === false) shadows.push(o);
    });
    for (const o of shadows) o.removeFromParent();
    const bounds = new Box3().setFromObject(group, true);
    const center = bounds.getCenter(new Vector3());
    group.position.set(-center.x, -bounds.min.y, -center.z);
    const size = bounds.getSize(new Vector3());
    const model = { group, size, shadow:contactMap(group,size,id) };
    this._cars.set(id, model);
    return model;
  }

  present(id) {
    const {group, size, shadow} = this._cars.get(id);
    this.carRoot.clear();
    this.carRoot.add(group);
    this.currentId = id;
    this.rescue = group.rescue;
    this.lastTime = performance.now();
    this.shadow.material.map = shadow;
    this.shadow.scale.set(size.x * 1.52, size.z * 1.45, 1);
    const [yaw, pitch, zoom, dy = 0, dx = 0] = poses[id];
    this.turntable.rotation.y = yaw;
    const h = size.y * 0.49 + dy;
    const d = Math.max(size.z, size.x, size.y * 1.55) * 2.42 / zoom;
    const angle = pitch * Math.PI / 180;
    this.camera.fov = 18;
    this.camera.position.set(dx, h + Math.sin(angle) * d, Math.cos(angle) * d);
    this.camera.lookAt(dx, h, 0);
    this.camera.updateProjectionMatrix();
  }

  frame(rect, w, h) {
    this.camera.setViewOffset(rect.width, rect.height, -rect.left, -rect.top, w, h);
  }

  backdrop(img) {
    if (this.plateUrl === img.src) return;
    this.scene.background?.dispose();
    this.plateUrl = img.src;
    const texture = new Texture(img);
    texture.colorSpace = SRGBColorSpace;
    texture.needsUpdate = true;
    this.scene.background = texture;
  }

  draw() {
    if (this.rescue) {
      const now = performance.now();
      this.rescue.update((now-this.lastTime)/1000, {studio:true});
      this.lastTime = now;
    }
    this.engine.renderer.render(this.scene, this.camera);
  }
}
