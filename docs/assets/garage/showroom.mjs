// Small, non-blocking garage layer. The catalog, balances, permissions and
// purchase/equip handlers continue to belong to the game's existing garage.
const slots = ['tiger-kart','monster-truck','red','turtle','moto','frag_common','frag_rare','scholar','birthday-star-6'];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const file = name => new URL(name.startsWith('frag_aurora') ? '../../packs/CAR-001/r2/' + name + '.webp' : name + '.webp', import.meta.url).href;
function picture(name, priority) {
  const img = new Image();
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  img.fetchPriority = priority;
  img.src = file(name);
  return img;
}
// Decode one sheet during menu setup. Both the thumbnail rail and the large
// preview use this same in-memory source, even when HTTP caching is disabled.
const fleet = (async () => {
  try {
    const response = await fetch(file('fleet'));
    if (!response.ok) return null;
    const url = URL.createObjectURL(await response.blob());
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch { return null; }
})();
const tall = matchMedia('(max-aspect-ratio: 9/10)');
const backdrop = () => tall.matches ? 'pitlane-tall' : 'pitlane';
let lane = navigator.connection?.saveData ? null : picture(backdrop(),'low');
const photos = new Map();

// One sharper cutout for the equipped car, never a GLB or a speculative
// row of downloads. Automatic race launches do not start this module.
export function prime(id) {
  const network = navigator.connection;
  if (network?.saveData || network?.effectiveType?.includes('2g') ||
      (!slots.includes(id) && id !== 'bubble-rescue' && id !== 'frag_aurora') || photos.has(id)) return;
  const img = picture(id,'low');
  photos.set(id,img);
  img.decode().catch(() => { if (photos.get(id) === img) photos.delete(id); });
}
const svg = body => `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="3" aria-hidden="true" focusable="false">${body}</svg>`;
const icons = {
  back: svg('<path d="M28 16H5m10-10L5 16l10 10" stroke-width="5"/>'),
  save: svg('<path d="M5 4h18l5 5v18H5z M11 4v9h10V4 M11 26v-7h11v7" />'),
  cup: svg('<path d="M9 7H3c0 6 2 10 9 10m11-10h6c0 6-2 10-9 10M16 18v7M10 27h12" stroke="#ffd33b"/><path fill="#ffbb16" stroke="#ffed8e" stroke-width="1.4" d="M7 4h18c0 10-3 16-9 16S7 14 7 4Z"/><path d="M11 7q0 5 2 7" stroke="#fff4ab" stroke-width="2"/>'),
  music: svg('<path fill="currentColor" stroke="none" d="M9 6 28 2v19c0 6-10 8-10 2 0-3 4-5 7-5v-9l-13 3v12c0 6-10 8-10 2 0-3 4-5 7-5z"/>'),
  spin: svg('<path d="M4 14c3-7 15-9 23-3l-2-6m2 6-7 1M28 18c-3 7-15 9-23 3l2 6m-2-6 7-1"/>'),
  pause: svg('<path stroke-width="5" d="M11 7v18M21 7v18"/>'),
  arrow: svg('<path stroke-width="6" d="m11 6 10 10-10 10"/>'),
  lock: svg('<path d="M9 14V9c0-8 14-8 14 0v5" stroke="#ffea7c" stroke-width="4"/><rect x="5" y="13" width="22" height="17" rx="4" stroke="#fff393" stroke-width="1.5" fill="#ffcb26"/><path stroke="#603908" d="M16 20v4"/><circle fill="#603908" stroke="none" cx="16" cy="20" r="2.6"/>'),
  check: svg('<circle cx="16" cy="16" r="15" fill="white" stroke="none"/><path d="m9 16 5 5 9-10" stroke="#0745a6" stroke-width="4"/>'),
  coin: svg('<circle cx="16" cy="16" r="14" fill="#ffaf00" stroke="#ffed99" stroke-width="2"/><path fill="#fff8b1" stroke="#e98200" stroke-width="1" d="m16 4 3.5 7 8.5 1.3-6 6 1.4 8L16 22l-7.4 4.3 1.4-8-6-6 8.5-1.3z"/>'),
};
const gauges = [
  svg('<path stroke="#ffe56a" d="M4 24a13 13 0 0 1 17-17M8 15H5m6-4L9 9m7 0V6"/><path d="M23 8q8 5 5 16h-3" stroke="#ff8144"/><path d="m16 19 7-8"/><circle cx="16" cy="19" r="2" fill="white"/>'),
  svg('<path fill="#ff9228" stroke="#ffd058" stroke-width="1" d="M9 30C-3 19 15 10 15 2c4 2 4 8 3 12 5-2 6-5 6-5s11 14-5 21c2-5-1-7-2-11-5 4-8 5-8 11Z"/>'),
  svg('<circle cx="16" cy="16" r="13"/><path d="M4 13q12-5 24 0M4 15q10-1 11 12m13-12Q18 14 17 27"/><circle cx="16" cy="15" r="2"/>'),
  svg('<g transform="skewX(-13)" stroke-width="2.5"><rect x="12" y="4" width="19" height="24" rx="9"/><ellipse cx="24" cy="16" rx="6" ry="11"/><ellipse cx="24" cy="16" rx="2" ry="5"/><path d="M14 10h5m-7 6h5m-4 6h5m-9-9H4m4 6H2"/></g>'),
];

const sprite = id => {
  // Keep the nine existing positions and their cached atlas unchanged.
  if (id === 'bubble-rescue' || id === 'frag_aurora') {
    return `<span class="pit-mini" data-car="${id}" style="background:center/contain no-repeat url('${file(id+'-mini')}')" aria-hidden="true"></span>`;
  }
  const pos = slots.indexOf(id);
  return `<span class="pit-mini" data-car="${id}" style="background-position:${(pos%3)*50}% ${Math.floor(pos/3)*50}%" aria-hidden="true"></span>`;
};
const isOwned = status => status === 'equipped' || status === 'owned';

export class Showroom {
  constructor(ui, engine) {
    this.ui = ui;
    this.engine = engine;
    this.el = ui.el;
    this.epoch = 0;
    const { layer, show, back, coins, saveBtn, achBtn, panel, cards } = this.el;
    layer.classList.add('pit');
    layer.setAttribute('aria-label', '我的车库');
    fleet.then(img => {
      if (img) layer.style.setProperty('--pit-fleet', 'url("' + img.src + '")');
      else {
        this.noSheet = true;
        this.useIndividualPhotos();
      }
    });
    lane ??= picture(backdrop(),'auto');
    lane.className = 'pit-lane';
    layer.prepend(lane);
    lane.onload = () => {
      if (this.live) {
        this.studio.backdrop(lane);
        this.resize();
      }
    };
    this.engine.renderer.domElement.addEventListener('webglcontextlost', () => {
      if (this.live || this.warming) this.fallback(new Error('Graphics context lost'));
    });
    back.innerHTML = icons.back;
    coins.querySelector('.coinIco').outerHTML = icons.coin;
    saveBtn.innerHTML = icons.save;
    achBtn.innerHTML = icons.cup;
    const tools = layer.querySelector('.gTopRight');
    tools.insertAdjacentHTML('beforeend', `<button type="button" id="pitMusic" aria-label="音乐设置">${icons.music}</button>`);
    tools.lastElementChild.onclick = () => document.getElementById('musicBtn').click();
    for (const btn of layer.querySelectorAll('.gTop button')) btn.title = btn.getAttribute('aria-label');
    panel.querySelector('.gpHead').append(this.el.carTag);
    this.el.pName.setAttribute('aria-live','polite');
    cards.setAttribute('aria-label','选择赛车');
    show.insertAdjacentHTML('beforeend', `
      <button type="button" class="pit-hero" aria-label="旋转查看赛车"></button>
      <button type="button" class="pit-prev" aria-label="上一辆车">${icons.arrow}</button>
      <button type="button" class="pit-next" aria-label="下一辆车">${icons.arrow}</button>
      <button type="button" class="pit-spin" aria-label="旋转查看赛车">${icons.spin}</button>`);
    this.hero = show.querySelector('.pit-hero');
    this.spin = show.querySelector('.pit-spin');
    show.querySelector('.pit-prev').onclick = () => this.step(-1);
    show.querySelector('.pit-next').onclick = () => this.step(1);
    this.spin.onclick = () => this.toggle();
    this.bindDrag();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(layer);
    this.observer.observe(this.hero);
    this.keys = event => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey ||
          layer.querySelector('[role="dialog"]:not(.hidden)') ||
          document.querySelector('dialog[open], #musicSettings:not(.hidden), #fsHelp:not(.hidden)')) return;
      if (event.key === 'ArrowLeft') this.step(-1);
      if (event.key === 'ArrowRight') this.step(1);
    };
  }

  open() {
    this.active = this.engine.inShowroom = true;
    document.documentElement.classList.add('in-showroom');
    window.addEventListener('keydown', this.keys);
    if (!lane.naturalWidth && lane.complete) lane.src = file(backdrop());
  }

  close() {
    if (!this.active) return;
    window.removeEventListener('keydown', this.keys);
    this.reset();
    this.active = this.engine.inShowroom = false;
    this.id = null;
    document.documentElement.classList.remove('in-showroom');
  }

  cards(vehicles, stateOf) {
    this.vehicles = vehicles;
    const rail = this.el.cards;
    const focused = document.activeElement?.dataset.id;
    rail.innerHTML = vehicles.map(car => {
      const state = stateOf(car);
      const selected = car.id === this.ui.selectedId;
      const label = car.id === 'birthday-star-6' ? car.short : car.name;
      const status = state === 'equipped' ? '正在使用' : state === 'owned' ? '已拥有' :
        car.unlock.type === 'coins' ? car.unlock.price+'金币' : '未解锁';
      const marker = isOwned(state) ? (state === 'equipped' ? icons.check : '') : icons.lock;
      return `<button class="gCard${selected?' on':''}" data-id="${car.id}" data-state="${state}"
        type="button" aria-pressed="${selected}" aria-label="${car.name}，${status}">
        <span class="pit-thumb">${sprite(car.id)}</span>
        <span class="pit-label">${label}</span>${marker}
      </button>`;
    }).join('');
    if (this.noSheet) this.useIndividualPhotos();
    if (focused) Array.from(rail.children).find(el => el.dataset.id === focused)?.focus({preventScroll:true});
  }

  paint(car, state) {
    if (!this.active) return;
    const {panel, pName, pStats, pUnlock, pAction, cards} = this.el;
    panel.dataset.state = state;
    panel.dataset.type = car.unlock.type;
    pName.textContent = car.id === 'birthday-star-6' ? car.short : car.name;
    pName.setAttribute('aria-label',car.name);
    pAction.insertAdjacentHTML('beforeend', pAction.disabled ? state === 'equipped' ? icons.check : icons.lock : icons.arrow);
    Array.from(pStats.children).forEach((stat, i) => {
      stat.insertAdjacentHTML('afterbegin', gauges[i]);
      stat.setAttribute('aria-label', stat.textContent + '，' + stat.querySelectorAll('.on').length + ' / 5');
    });
    pUnlock.hidden = isOwned(state) || state === 'buyable';
    for (const btn of cards.children) btn.setAttribute('aria-pressed', String(btn.dataset.id === car.id));
    if (car.id === 'frag_aurora') {
      panel.querySelector('.gpDesc').textContent = isOwned(state) ? '漂移点亮双环，出弯喷出冰芯脉冲。' : car.desc;
    }
    this.fitPanel();
    this.reveal();
    if (this.id === car.id) return;
    this.reset();
    this.id = car.id;
    this.hero.innerHTML = sprite(car.id);
    if (this.noSheet) this.useIndividualPhotos();
    this.hero.disabled = this.spin.hidden = car.id === 'scholar';
    this.hero.setAttribute('aria-label', this.hero.disabled ? '学习奖励车，尚未开放' : '旋转查看' + car.name);
    const token = this.epoch;
    // The atlas is visible synchronously, even on a cold switch. Coalesce
    // rapid scrolling and never put an old response on a new selection.
    const sharpen = async () => {
      const img = photos.get(car.id) || picture(car.id,'high');
      photos.set(car.id, img);
      try {
        if (!img.complete || !img.naturalWidth) await img.decode();
        if (this.epoch === token) this.hero.replaceChildren(img);
      } catch {
        if (photos.get(car.id) === img) photos.delete(car.id);
      }
    };
    if (photos.has(car.id) || this.noSheet) sharpen();
    else this.sharpTimer = setTimeout(sharpen, 86);
  }

  useIndividualPhotos() {
    for (const child of this.el.layer.querySelectorAll('.pit-mini')) {
      child.style.background = 'center/contain no-repeat url("' + file(child.dataset.car) + '")';
    }
  }

  fitPanel() {
    const {panel, scroll} = this.el;
    panel.classList.remove('pit-tight');
    if (scroll.scrollHeight - scroll.clientHeight > 1) panel.classList.add('pit-tight');
  }

  reveal() {
    const rail = this.el.cards;
    const active = rail.querySelector('.on');
    if (!active) return;
    const edge = active.offsetLeft;
    const end = edge + active.offsetWidth;
    if (edge < rail.scrollLeft) rail.scrollLeft = edge - 4;
    if (end > rail.scrollLeft + rail.clientWidth) rail.scrollLeft = end - rail.clientWidth + 4;
  }

  step(dir) {
    const list = this.vehicles;
    const index = list.findIndex(c => c.id === this.id);
    this.ui.onSelect(list[(index + list.length + dir) % list.length].id);
  }

  bindDrag() {
    const hero = this.hero;
    hero.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0 || hero.disabled) return;
      hero.setPointerCapture(e.pointerId);
      this.drag = {id:e.pointerId, x:e.clientX, moved:false, start:this.angle};
    });
    hero.addEventListener('pointermove', e => {
      const drag = this.drag;
      if (e.pointerId !== drag?.id) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 5) return;
      if (!drag.moved) {
        drag.moved = true;
        this.rotate(false);
        this.load();
      }
      this.angle = drag.start + dx * 5 / hero.clientWidth;
      this.dirty = true;
    });
    hero.addEventListener('lostpointercapture', () => { this.drag = null; });
    hero.addEventListener('click', e => {
      if (e.detail && this.dragged) return;
      this.toggle();
    });
    hero.addEventListener('pointerup', e => {
      if (this.drag?.id === e.pointerId) this.dragged = this.drag.moved;
    });
  }

  reset() {
    this.epoch++;
    clearTimeout(this.sharpTimer);
    clearTimeout(this.waitTimer);
    this.drag = this.id = null;
    this.angle = this.elapsed = 0;
    this.live = this.dragged = this.warming = false;
    this.el.layer.classList.remove('pit-live');
    this.spin.removeAttribute('aria-busy');
    this.rotate(false);
  }

  rotate(on) {
    this.playing = on;
    this.spin.innerHTML = on ? icons.pause : icons.spin;
    this.spin.setAttribute('aria-label', on ? '暂停旋转' : '旋转查看赛车');
    this.spin.setAttribute('aria-pressed',String(on));
  }

  toggle() {
    if (reduced.matches) {
      this.angle += Math.PI/4;
      this.dirty = true;
    } else this.rotate(!this.playing);
    this.load();
  }

  async load() {
    if (this.warming || this.live || !this.id || this.hero.disabled) return;
    const id = this.id;
    const token = this.epoch;
    this.warming = true;
    this.spin.setAttribute('aria-busy','true');
    this.waitTimer = setTimeout(() => {
      if (this.epoch === token) this.fallback(new Error('3D view timed out'));
    }, 10000);
    try {
      const { Turntable } = await import('./turntable.mjs');
      if (this.epoch !== token) return;
      this.studio ??= new Turntable(this.engine);
      await Promise.all([this.studio.load(id), lane.decode()]);
      if (this.epoch !== token) return;
      this.studio.backdrop(lane);
      this.studio.present(id);
      this.baseAngle = this.studio.turntable.rotation.y;
      this.live = true;
      this.resize();
    } catch (error) {
      if (this.epoch === token) this.fallback(error);
    } finally {
      if (this.epoch === token) {
        clearTimeout(this.waitTimer);
        this.warming = false;
        this.spin.removeAttribute('aria-busy');
      }
    }
  }

  fallback(error) {
    this.reset();
    this.id = this.ui.selectedId;
    this.ui.toast('暂时不能旋转，仍可选车');
    console.warn('[garage] Keeping the vehicle preview',error);
  }

  setFocusRect() { this.resize(); }
  resize() {
    if (!this.active) return;
    if (lane.src !== file(backdrop())) lane.src = file(backdrop());
    this.fitPanel();
    this.reveal();
    this.ui._updateScrollHint();
    if (!this.live) return;
    const {width:w, height:h} = this.el.layer.getBoundingClientRect();
    const plate = lane.getBoundingClientRect();
    const rect = this.hero.getBoundingClientRect();
    if (!rect.width || !plate.height) return;
    this.studio.frame(rect,w,h);
    const tex = this.studio.scene.background;
    tex.repeat.set(w / plate.width, h / plate.height);
    tex.offset.set(-plate.left / plate.width, (plate.bottom - h) / plate.height);
    this.dirty = true;
  }

  update(dt) {
    if (!this.live || document.hidden) return;
    this.elapsed += dt;
    if (!this.dirty && (!this.playing || this.elapsed < 1/30)) return;
    try {
      if (this.playing) this.angle += this.elapsed * .62;
      this.elapsed = 0;
      this.dirty = false;
      this.studio.turntable.rotation.y = this.baseAngle + this.angle;
      this.studio.draw();
      this.el.layer.classList.add('pit-live');
    } catch (error) { this.fallback(error); }
  }
}
