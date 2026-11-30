// AGO-WB-REAL-001 - real WebGL shader compile check in headless Chromium.
// Extracts the authored GLSL from the runtime and compiles it with WebGL1.
const fs = require('node:fs');
const path = require('node:path');
// AGO-WB-REAL-001 R1 (supervisor comment 7265404376): remove hardcoded personal
// absolute paths. Resolve Playwright from the normal module graph first, then
// from an operator-supplied PLAYWRIGHT_MODULE_DIR. This script never installs
// or fetches dependencies.
function loadChromium() {
  try { return require('playwright').chromium; } catch (_) {}
  const dir = process.env.PLAYWRIGHT_MODULE_DIR;
  if (dir) return require(path.join(dir, 'playwright')).chromium;
  throw new Error('Playwright not found. Set PLAYWRIGHT_MODULE_DIR to an existing node_modules directory; do not install.');
}
const chromium = loadChromium();

const src = fs.readFileSync(path.resolve(__dirname, '../coin-v19-public/fx40/runtime/rear-effects.mjs'), 'utf8');
function between(startMark, from = 0) {
  const s = src.indexOf(startMark, from);
  if (s < 0) throw new Error('missing ' + startMark);
  const b = src.indexOf('`', s);
  const e = src.indexOf('`', b + 1);
  return { body: src.slice(b + 1, e), end: e + 1 };
}
const shared = between('const sharedVertex=`').body;
const jetV = shared + between('const jetVertex=sharedVertex+`').body;
const jetF = between('const jetFragment=`').body;
const lineV = shared + between('const linesVertex=sharedVertex+`').body;
const lineF = between('const linesFragment=`').body;

(async () => {
  // Prefer an operator-supplied browser path; otherwise let Playwright use its
  // own resolved browser. No personal/absolute path is baked into the script.
  const launchOpts = {
    headless: true,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  };
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) launchOpts.executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
  const browser = await chromium.launch(launchOpts);
  const page = await browser.newPage({ viewport: { width: 900, height: 520 } });
  const logs = [];
  page.on('console', m => logs.push(m.type() + ': ' + m.text()));
  page.on('pageerror', e => logs.push('pageerror: ' + e.message));
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"></head>
    <body style="margin:0;background:#0b1522;color:#dbe7f3;font:14px system-ui">
    <canvas id="c" width="900" height="420"></canvas>
    <pre id="out" style="padding:8px 16px"></pre></body></html>`);
  const result = await page.evaluate(({ jetV, jetF, lineV, lineF }) => {
    const canvas = document.getElementById('c');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    const out = { webgl: !!gl, renderer: gl ? gl.getParameter(gl.RENDERER) : null, compiles: {}, errors: [] };
    if (!gl) return out;
    const vPre = 'precision highp float;\nuniform mat4 projectionMatrix,modelViewMatrix;\n';
    const fPre = 'precision highp float;\n';
    const cleanF = s => s.replace('#include <colorspace_fragment>', 'gl_FragColor.rgb=pow(gl_FragColor.rgb,vec3(0.4545));');
    function compile(type, source, label) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      const okc = gl.getShaderParameter(sh, gl.COMPILE_STATUS);
      out.compiles[label] = okc ? 'OK' : gl.getShaderInfoLog(sh);
      if (!okc) out.errors.push(label + ': ' + gl.getShaderInfoLog(sh));
      return sh;
    }
    // Jet material (warm tiger config).
    const jvs = compile(gl.VERTEX_SHADER, vPre + jetV, 'jetVertex');
    const jfs = compile(gl.FRAGMENT_SHADER, fPre + cleanF(jetF), 'jetFragment');
    // Contour line material (the former white-column source).
    const lvs = compile(gl.VERTEX_SHADER, vPre + lineV, 'linesVertex');
    const lfs = compile(gl.FRAGMENT_SHADER, fPre + cleanF(lineF), 'linesFragment');
    function link(vs, fs, label) {
      const p = gl.createProgram();
      gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
      out.compiles[label] = gl.getProgramParameter(p, gl.LINK_STATUS) ? 'OK' : gl.getProgramInfoLog(p);
      return p;
    }
    link(jvs, jfs, 'jetProgram');
    link(lvs, lfs, 'linesProgram');
    // Draw a tinted gradient as a visual record of contour palette (not the actual mesh).
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.043, 0.082, 0.133, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    const grad = gl.createProgram();
    const vs2 = compile(gl.VERTEX_SHADER,
      'precision highp float;attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}', 'gradVS');
    const fs2 = compile(gl.FRAGMENT_SHADER,
      'precision highp float;varying vec2 v;void main(){vec3 edge=vec3(.91,.08,.003);vec3 main=vec3(1.,.26,.012);vec3 hot=vec3(1.,.91,.59);float core=1.-smoothstep(.16,.62,v.y);vec3 c=mix(edge,main,smoothstep(.02,.52,v.y));c=mix(c,hot,core*.34);gl_FragColor=vec4(c,1.);}', 'gradFS');
    gl.attachShader(grad, vs2); gl.attachShader(grad, fs2); gl.linkProgram(grad); gl.useProgram(grad);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(grad, 'p'); gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 6);
    return out;
  }, { jetV, jetF, lineV, lineF });
  await page.locator('#out').evaluate((el, r) => {
    el.textContent = 'WebGL: ' + r.webgl + '\nRenderer: ' + r.renderer + '\n' +
      Object.entries(r.compiles).map(([k, v]) => k + ': ' + v).join('\n') +
      '\nErrors: ' + r.errors.length;
  }, result);
  const evDir = path.resolve(process.env.EVIDENCE_DIR || path.join(__dirname, '../evidence'));
  fs.mkdirSync(evDir, { recursive: true });
  await page.screenshot({ path: path.join(evDir, 'exhaust-webgl-check.png') });
  const summary = { ...result, console: logs, checkedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(evDir, 'exhaust-webgl-check.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  const fail = !result.webgl || result.errors.length > 0 ||
    Object.values(result.compiles).some(v => v !== 'OK');
  await browser.close();
  if (fail) process.exit(1);
  console.log('PASS: WebGL compile + link of optimised jet and contour shaders');
})();
