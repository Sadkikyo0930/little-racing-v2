/* AGO-WB-REAL-001 R3 (supervisor comment 7273648779): deterministic phase-freeze
 * capture of the authored exhaust shaders for both cars.
 *
 * Shader-level deterministic render using the REAL GLSL from fx40/rear-effects.mjs
 * and REAL mesh topology at a FROZEN phase across 5 canonical drive states.
 * NOT an in-game live capture: the isolated candidate build mounts no fx40 flame
 * on the two rigged karts (model.flames=[]). See r3-phase-freeze-report.json.
 * No install/network/production/merge/deploy.
 */
const fs = require('node:fs');
const path = require('node:path');
function loadChromium() {
  try { return require('playwright').chromium; } catch (_) {}
  const dir = process.env.PLAYWRIGHT_MODULE_DIR;
  if (dir) return require(path.join(dir, 'playwright')).chromium;
  throw new Error('Playwright not found; set PLAYWRIGHT_MODULE_DIR (no install).');
}
const chromium = loadChromium();
const src = fs.readFileSync(path.resolve(__dirname, '../coin-v19-public/fx40/runtime/rear-effects.mjs'), 'utf8');
function between(mark, from = 0) {
  const s = src.indexOf(mark, from); if (s < 0) throw new Error('missing ' + mark);
  const b = src.indexOf('`', s); const e = src.indexOf('`', b + 1);
  return src.slice(b + 1, e);
}
const shared = between('const sharedVertex=`');
const jetV = shared + between('const jetVertex=sharedVertex+`');
const jetF = between('const jetFragment=`');
const lineV = shared + between('const linesVertex=sharedVertex+`');
const lineF = between('const linesFragment=`');
const evDir = path.resolve(process.env.EVIDENCE_DIR || path.join(__dirname, '../evidence/r3-phase-freeze-20261130'));
fs.mkdirSync(evDir, { recursive: true });
(async () => {
  const launchOpts = { headless: true, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] };
  const chromiumPath = process.env.CHROMIUM_EXECUTABLE || process.env.PLAYWRIGHT_CHROMIUM_PATH;
  if (chromiumPath) launchOpts.executablePath = chromiumPath;
  const browser = await chromium.launch(launchOpts);
  const page = await browser.newPage({ viewport: { width: 980, height: 720 }, deviceScaleFactor: 1 });
  const logs = [];
  page.on('console', m => logs.push(m.type() + ': ' + m.text()));
  page.on('pageerror', e => logs.push('pageerror: ' + e.message));
  await page.setContent('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#0b1522;color:#dbe7f3;font:12px system-ui"><canvas id="c" width="980" height="640"></canvas><pre id="out" style="padding:6px 12px"></pre></body></html>');
  const result = await page.evaluate(({ jetV, jetF, lineV, lineF }) => {
    const canvas = document.getElementById('c');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    const R = { webgl: !!gl, renderer: gl ? gl.getParameter(gl.RENDERER) : null, compiles: {}, errors: [], frames: [] };
    if (!gl) return R;
    const cleanF = s => s.replace('#include <colorspace_fragment>', 'gl_FragColor.rgb=pow(gl_FragColor.rgb,vec3(0.4545));');
    const vPre = 'precision highp float;\nuniform mat4 projectionMatrix,modelViewMatrix;\n';
    const fPre = 'precision highp float;\n';
    function compile(type, source, label) {
      const sh = gl.createShader(type); gl.shaderSource(sh, source); gl.compileShader(sh);
      const ok = gl.getShaderParameter(sh, gl.COMPILE_STATUS);
      R.compiles[label] = ok ? 'OK' : gl.getShaderInfoLog(sh);
      if (!ok) R.errors.push(label + ': ' + gl.getShaderInfoLog(sh));
      return sh;
    }
    function program(vsSrc, fsSrc, label) {
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vPre + vsSrc, label + 'VS'));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fPre + cleanF(fsSrc), label + 'FS'));
      gl.linkProgram(p);
      R.compiles[label + 'Program'] = gl.getProgramParameter(p, gl.LINK_STATUS) ? 'OK' : gl.getProgramInfoLog(p);
      return p;
    }
    const jetP = program(jetV, jetF, 'jet');
    const lineP = program(lineV, lineF, 'lines');
    function pressureColumns() {
      const shape = [], pos = [], idx = [], rings = 10, sides = 8, stride = sides + 1;
      for (const sign of [-1, 1]) {
        const start = pos.length / 3;
        for (let row = 0; row <= rings; row++) for (let s = 0; s <= sides; s++) {
          shape.push(row / rings, 2 * Math.PI * s / sides, sign); pos.push(0, 0, 0);
        }
        for (let row = 0; row < rings; row++) for (let s = 0; s < sides; s++) {
          const a = start + row * stride + s, b = a + stride; idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
      return { shape, pos, idx };
    }
    function strips(count, steps) {
      const shape = [], pos = [], idx = [];
      for (let strip = 0; strip < count; strip++) {
        const start = pos.length / 3;
        for (let i = 0; i <= steps; i++) for (const edge of [-1, 1]) { shape.push(i / steps, edge, strip); pos.push(0, 0, 0); }
        for (let i = 0; i < steps; i++) { const j = start + 2 * i; idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); }
      }
      return { shape, pos, idx };
    }
    const JET = pressureColumns(), LINES = strips(6, 14);
    function mesh(geo) {
      const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geo.pos), gl.STATIC_DRAW);
      const sb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, sb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geo.shape), gl.STATIC_DRAW);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(geo.idx), gl.STATIC_DRAW);
      return { vb, sb, ib, count: geo.idx.length };
    }
    const jetMesh = mesh(JET), lineMesh = mesh(LINES);
    const CARS = {
      'tiger-kart': { hot:[1,.91,.59], main:[1,.26,.012], edge:[.91,.08,.003], mount:[.49,.58,-1.325], radius:.17 },
      'monster-truck': { hot:[.79,.97,1], main:[.014,.48,1], edge:[.015,.11,.85], mount:[.65,.89,-1.248], radius:.215 },
    };
    const STATES = {
      idle:    { age:0.00, power:0.00, mode:0, len:0.28, jp:[0,0],    ja:[1,1] },
      launch:  { age:0.35, power:0.62, mode:4, len:1.10, jp:[.55,.62], ja:[.15,.22] },
      cruise:  { age:1.10, power:0.48, mode:4, len:1.05, jp:[.44,.49], ja:[.46,.51] },
      drift:   { age:1.85, power:0.78, mode:5, len:1.32, jp:[.71,.83], ja:[.72,.80] },
      nitro:   { age:2.40, power:0.96, mode:4, len:2.35, jp:[.94,.96], ja:[1.10,1.15] },
    };
    const u = (p, n) => gl.getUniformLocation(p, n);
    function setCommon(p, car, st) {
      gl.uniform3fv(u(p,'hot'), car.hot); gl.uniform3fv(u(p,'mainColor'), car.main); gl.uniform3fv(u(p,'edgeColor'), car.edge);
      gl.uniform1f(u(p,'age'), st.age); gl.uniform1f(u(p,'power'), st.power); gl.uniform1f(u(p,'mode'), st.mode); gl.uniform1f(u(p,'variant'), 0);
      gl.uniform3fv(u(p,'mount'), car.mount); gl.uniform1f(u(p,'lengthWorld'), st.len); gl.uniform1f(u(p,'widthWorld'), car.radius*.91); gl.uniform1f(u(p,'burst'), 0);
      gl.uniform2fv(u(p,'jetPower'), st.jp); gl.uniform2fv(u(p,'jetAge'), st.ja); gl.uniform2fv(u(p,'jetLength'), [1,1]);
      gl.uniform1f(u(p,'fluxReady'), 0); gl.uniform1f(u(p,'atlasReady'), 0); gl.uniform1f(u(p,'cinderReady'), 0);
    }
    const proj = new Float32Array([0.40,0,0,0, 0,2.4,0,0, 0,0,-1,0, 0,0,0,1]);
    function sideView(mount) {
      const tx = mount[2] - 0.125, ty = -mount[1];
      return new Float32Array([0,0,1,0, 0,1,0,0, -1,0,0,0, tx,ty,0,1]);
    }
    function drawMesh(p, m) {
      gl.bindBuffer(gl.ARRAY_BUFFER, m.sb);
      const shapeLoc = gl.getAttribLocation(p,'shape'); gl.enableVertexAttribArray(shapeLoc); gl.vertexAttribPointer(shapeLoc, 3, gl.FLOAT, false, 0, 0);
      const posLoc = gl.getAttribLocation(p,'position');
      if (posLoc >= 0) { gl.bindBuffer(gl.ARRAY_BUFFER, m.vb); gl.enableVertexAttribArray(posLoc); gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
    }
    const frames = [];
    const cellW = canvas.width / 2, cellH = canvas.height / 5;
    for (const [carId, car] of Object.entries(CARS)) {
      const mv = sideView(car.mount);
      for (const [stateName, st] of Object.entries(STATES)) {
        const col = carId === 'tiger-kart' ? 0 : 1; const row = Object.keys(STATES).indexOf(stateName);
        gl.viewport(col*cellW, canvas.height-(row+1)*cellH, cellW, cellH);
        gl.scissor(col*cellW, canvas.height-(row+1)*cellH, cellW, cellH); gl.enable(gl.SCISSOR_TEST);
        gl.clearColor(.043,.082,.133,1); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.useProgram(jetP); gl.uniformMatrix4fv(u(jetP,'projectionMatrix'), false, proj); gl.uniformMatrix4fv(u(jetP,'modelViewMatrix'), false, mv);
        setCommon(jetP, car, st); drawMesh(jetP, jetMesh);
        gl.useProgram(lineP); gl.uniformMatrix4fv(u(lineP,'projectionMatrix'), false, proj); gl.uniformMatrix4fv(u(lineP,'modelViewMatrix'), false, mv);
        setCommon(lineP, car, st); drawMesh(lineP, lineMesh);
        gl.disable(gl.SCISSOR_TEST);
        const px = new Uint8Array(cellW*cellH*4);
        gl.readPixels(col*cellW, canvas.height-(row+1)*cellH, cellW, cellH, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let lit=0, whiteCore=0, rSum=0, gSum=0, bSum=0;
        for (let i=0;i<px.length;i+=4){ const r=px[i],g=px[i+1],b=px[i+2],a=px[i+3];
          if(a>16 && (r+g+b)>90){ lit++; rSum+=r;gSum+=g;bSum+=b; if(r>240&&g>240&&b>240) whiteCore++; } }
        frames.push({ car:carId, state:stateName, litPixels:lit, whiteCorePixels:whiteCore,
          meanColor: lit?[Math.round(rSum/lit),Math.round(gSum/lit),Math.round(bSum/lit)]:null });
      }
    }
    R.frames = frames; return R;
  }, { jetV, jetF, lineV, lineF });
  await page.locator('#out').evaluate((el, r) => {
    el.textContent = 'WebGL:' + r.webgl + ' | renderer:' + r.renderer + '\n' +
      Object.entries(r.compiles).map(([k,v])=>k+':'+v).join('  ') + '\nerrors:' + r.errors.length + ' frames:' + r.frames.length;
  }, result);
  await page.screenshot({ path: path.join(evDir, 'r3-phase-freeze.png') });
  const report = { supervisorCommentId: 7273648779,
    kind: 'DEBUG phase-freeze shader-level capture (NOT in-game live telemetry)',
    note: 'Isolated candidate build mounts no fx40 flame on the two rigged karts (model.flames=[]); uses real authored GLSL + real mesh topology at frozen phase.',
    checkedAt: new Date().toISOString(), ...result, console: logs };
  fs.writeFileSync(path.join(evDir, 'r3-phase-freeze-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ compiles: result.compiles, errors: result.errors, frames: result.frames }, null, 2));
  const fail = !result.webgl || result.errors.length > 0 || Object.values(result.compiles).some(v => v !== 'OK') ||
    result.frames.length !== 10 || result.frames.some(f => f.state !== 'idle' && f.litPixels === 0);
  await browser.close();
  if (fail) { console.error('FAIL: phase-freeze capture incomplete'); process.exit(1); }
  console.log('PASS: deterministic phase-freeze capture of both cars x 5 states');
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
