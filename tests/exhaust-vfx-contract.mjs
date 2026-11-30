// AGO-WB-REAL-001 - final exhaust / white-column optimisation contract.
// Static, GPU-free assertions over the authored shader sources and assets.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const root = new URL('../coin-v19-public/', import.meta.url);
const fx40 = p => readFileSync(new URL('fx40/runtime/' + p, root), 'utf8');
const rear40 = fx40('rear-effects.mjs');
const rear21 = readFileSync(new URL('fx21/rear-effects.mjs', root), 'utf8');
const backfire = fx40('backfire-events.mjs');
const assemble = readFileSync(new URL('assemble.py', root), 'utf8');
const install40 = readFileSync(new URL('install_fx40.py', root), 'utf8');
const install21 = readFileSync(new URL('install_fx21.py', root), 'utf8');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// The active (last-installed) rear-effects must not contain the old white-column recipe.
ok(!rear40.includes('mix(mainColor,hot,1.0-smoothstep(.29,.72,e))'),
   'fx40 contour no longer ramps to a full white hot core');
ok(rear40.includes('color=mix(color,hot,core*.34)'),
   'fx40 contour reserves hot only as a bounded core highlight');
ok(rear40.includes('mix(edgeColor,mainColor,smoothstep(.02,.52,e))'),
   'fx40 contour body is tinted with vehicle colour and a dark edge');
ok(/mode\*\.9/.test(rear40) && /moving=\.26\+\.74/.test(rear40),
   'fx40 contour has a travelling, phase-shifted pulse (not a static filament)');
ok(rear40.includes(')*.82') && rear40.includes('Cap the white-hot contribution'),
   'fx40 jet caps the white-hot contribution');
ok(rear40.includes('motionPreference?.matches') && rear40.includes('reduced?.40'),
   'fx40 keeps reduced-motion down-scaling');

// Legacy fx21 shader kept consistent in case it is consumed on its own.
ok(!rear21.includes('vec3 color=mix(mainColor,hot,1.0-smoothstep(.29,.72,e));'),
   'fx21 contour no longer ramps to a full white hot core');
ok(rear21.includes('color=mix(color,hot,core*.34)'),
   'fx21 contour uses the bounded tinted recipe');
ok(rear21.includes('*.82') && rear21.includes('Cap hot'),
   'fx21 jet caps the white-hot contribution');

// Staggered backfire events: left/right are driven independently by serial parity.
ok(backfire.includes("const timing={launch:[.112,.135],shift:[.085,.114],nitro:[.128,.108]}"),
   'backfire timing table intact');
ok(backfire.includes('const late=side!==(serial%2)') && backfire.includes('let serial=0'),
   'exhaust fires are staggered between the two nozzles by serial');
ok(backfire.includes("event==='nitro'") && backfire.includes('cooldown=next===\'nitro\'?.76:.62'),
   'nitro backfire has its own longer cooldown');

// Install chain: fx40 is installed after fx21, so the optimised shader wins.
ok(assemble.indexOf('install_fx21(root, dist)') < assemble.indexOf('install_fx40(root, dist)'),
   'fx40 installed after fx21 (optimised shader is final)');
ok(install40.includes("('rear-effects.mjs','backfire-events.mjs')") &&
   install40.includes("shutil.copyfile(source/'runtime'/name,assets/name)"),
   'fx40 installer copies the optimised runtime into assets');

// Both vehicles keep their distinct exhaust identity and geometry anchors.
ok(rear40.includes("'tiger-kart':Object.freeze({x:.49") &&
   rear40.includes("'monster-truck':Object.freeze({x:.65"),
   'both vehicles retain distinct rear outlet anchors');
ok(rear40.includes('truck?[.79,.97,1]:[1,.91,.59]'),
   'cold-blue truck / warm-gold tiger identity kept');

console.log(`PASS: exhaust VFX contract (${checks} checks) - no white thin column, tinted bounded hot, staggered backfires, install chain, both vehicles`);
