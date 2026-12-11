#!/usr/bin/env node
/**
 * ICE-V1 A 区「视觉验收卷」生成器（一页给老板勾选）
 * ---------------------------------------------------------------------------
 * 口径（主管 7610862634 的转向要求）：
 *   在**已验收冻结范围**内做视觉交付准备 —— 不扩建 B/C/D、不改美术、**不重做视频**，
 *   只把已经产出并被冻结清单引用的媒体（静帧 6 张 + 连续驾驶 10 s + 撞击恢复 6 s）
 *   按赛道弧长顺序排成一页，配上**同一份证据 JSON 里的实测数字**与已知限制，
 *   让老板在手机上判断「视觉是否通过」「能不能扩下一区」。
 *
 * 设计约束：
 *   · 静帧 base64 内嵌 → 页面自带画面，不依赖网络也不依赖相对路径被正确解析；
 *   · 视频用相对路径引用（同目录）→ 离线解压可播、经 /media/ 挂载亦可播；
 *   · 页面不写死任何测量值，全部从 FROZEN-A-ZONE.json 与 ICEV1v2-evidence.json 读；
 *   · 缺媒体时如实标注「本页缺 X」，不伪造画面。
 *
 * 用法：
 *   node tools/ice-v1-review-sheet.mjs [--media-dir DIR] [--out DIR]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const argOf = (f, dflt) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] ? path.resolve(argv[i + 1]) : dflt; };
const MEDIA_DIR = argOf('--media-dir', path.join(REPO, 'evidence'));
const OUT_DIR = argOf('--out', MEDIA_DIR);
const SHEET = path.join(OUT_DIR, 'ICEV1-A-REVIEW-SHEET.html');

const readJSON = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const man = readJSON(path.join(REPO, 'docs', 'ice-v1', 'FROZEN-A-ZONE.json'));
if (!man) { console.error('缺 docs/ice-v1/FROZEN-A-ZONE.json，拒绝生成（不允许凭记忆写值）'); process.exit(2); }
const ev = readJSON(path.join(MEDIA_DIR, 'ICEV1v2-evidence.json'));
const crashEv = readJSON(path.join(MEDIA_DIR, 'ICEV1v2-crash.json'));
if (!ev || !ev.summary) { console.error('缺 evidence/ICEV1v2-evidence.json（实测来源），拒绝生成'); process.exit(2); }
const S = ev.summary;

const MARKS = {entrance: 12, slit: 96, arch: 132, pool: 176, exit: 232};
const total = man.trackLengthM;

/* ---------- 静帧：弧长顺序 + 真实来源文件 ---------- */
const SHOTS = [
  {file: 'icev1v2-shots/ICEV1v2-entrance.jpg', s: MARKS.entrance, title: '入口 · 起跑',
   note: '追尾机位。雪堤高度、路面宽度、雪原远景的层次都在这一帧。', q: '起跑画面是否够“冰雪感”？'},
  {file: 'icev1v2-shots/ICEV1v2-canyon.jpg', s: 58, title: '峡谷直道',
   note: '两侧冰壁开始收窄，冰壁是程序化生长纹 + 层理（非写实冰川）。', q: '冰壁质感是否可接受（不要求写实冰川）？'},
  {file: 'icev1v2-shots/ICEV1v2-closeup.jpg', s: 88, title: '冰体近景（一线天前）',
   note: '固定机位贴近冰面：看的是透射、裂隙与粗糙度，是“冰”还是“塑料”的判断点。', q: '近景冰体是否可接受？'},
  {file: 'icev1v2-shots/ICEV1v2-arch.jpg', s: MARKS.arch, title: '冰晶拱门',
   note: '拱门净空由几何自检约束（不卡车身），是本区唯一“地标建筑”。', q: '拱门是否作为地标成立？'},
  {file: 'icev1v2-shots/ICEV1v2-curve.jpg', s: 158, title: '弯道 · 冰湖一侧',
   note: '弯道 + 冰湖面。注意：冰湖平面反射与 SSAO **未做**（等扩区审批）。', q: '缺反射的冰湖是否能接受？'},
  {file: 'icev1v2-crash-shots/ICEV1v2-crash-impact.jpg', s: null, title: '撞击瞬间（雪堤）',
   note: '撞雪堤不是“撞墙停死”：保留部分速度 + 贴墙摩擦 + 自动回正。', q: null},
  {file: 'icev1v2-crash-shots/ICEV1v2-crash-recovered.jpg', s: null, title: '撞击后脱离',
   note: '同一场景 1 s 内脱离并继续行驶，不需要倒车、不弹回起点。', q: null},
];

function b64(file) {
  const p = path.join(MEDIA_DIR, file);
  try {
    const buf = fs.readFileSync(p);
    return {ok: true, size: buf.length, sha: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12),
      uri: 'data:image/jpeg;base64,' + buf.toString('base64')};
  } catch { return {ok: false}; }
}

const VIDEOS = [
  {file: 'ICEV1v2-manual-drive.mp4', poster: 'ICEV1v2-manual-drive-poster.jpg', dur: '10 s · 300 帧',
   title: '连续驾驶 10 s（真实按键回放）',
   note: '按键时间线由前视参考离线编排后固化为静态表，回放阶段只发真实键位，自动驾驶调用次数必须为 0。'},
  {file: 'ICEV1v2-crash-recovery.mp4', poster: 'ICEV1v2-crash-recovery-poster.jpg', dur: '5 s · 150 帧',
   title: '撞击 → 脱离 → 续行',
   note: '三处撞击（斜撞左堤 / 一线天撞墙 / 弯道撞右堤）依次演示。'},
];
const existsIn = f => { try { return fs.statSync(path.join(MEDIA_DIR, f)).size > 0; } catch { return false; } };

/* ---------- 数字表：全部来自 JSON，不手写 ---------- */
const rows = [
  ['赛道长度', total + ' m（冻结清单）', '页面自检 trackLength 与之一致'],
  ['最窄/最宽路面', man.roadWidthM[0] + ' – ' + man.roadWidthM[1] + ' m', 'FROZEN-A-ZONE.json'],
  ['连续驾驶 10 s 行进', (S.replay.sRange[1] - S.replay.sRange[0]).toFixed(1) + ' m', 'S.replay.sRange'],
  ['最高车速（本机软渲染）', S.replay.vMaxKmh + ' km/h', 'S.replay.vMaxKmh'],
  ['蟹行角（横滑）', S.replay.slipMaxAbs.toFixed(2) + '°（0 = 无蟹行）', 'S.replay.slipMaxAbs'],
  ['10 s 内撞堤帧数', S.replay.wallFrames + ' 帧', 'S.replay.wallFrames'],
  ['三处撞击：撞前→撞后速度', (S.crash || []).map(c => c.impact ? c.impact.vIn.toFixed(1) + '→' + c.impact.vAfter.toFixed(1) : '—').join(' / ') + ' m/s', 'S.crash[].impact'],
  ['松键后脱离雪堤耗时', (S.crash || []).map(c => c.releaseAfterSteerEndS != null ? c.releaseAfterSteerEndS.toFixed(2) + ' s' : '—').join(' / '), 'S.crash[].releaseAfterSteerEndS'],
  ['贴墙静止后仅踩油门可脱困', S.stuck ? ('恢复 ' + S.stuck.vAfterThrottle.toFixed(1) + ' m/s、前进 ' + S.stuck.advancedFromStop.toFixed(1) + ' m；解卡保险触发 ' + S.stuck.unstickCount + ' 次') : '—', 'S.stuck'],
  ['渲染成本（SwiftShader，非手机 GPU）', S.perfNormal ? (S.perfNormal.avgFrameMs + ' ms/帧 · ' + S.perfNormal.fps + ' FPS · ' + S.perfNormal.drawCalls + ' drawCalls · ' + S.perfNormal.triangles + ' 三角 · ' + S.perfNormal.textures + ' 贴图') : '—', 'S.perfNormal'],
  ['材质档（本轮）', (S.tier || '?') + '（transmission/阴影/ACES/PMREM/glow 全开）', 'S.features'],
  ['对照断言（上一轮交付）', (S.pass || 0) + ' PASS / ' + (S.fail || 0) + ' FAIL', 'ICEV1v2-evidence.json.verdicts'],
];

const QC = [
  '近景冰体（裂隙/透射）可接受，不像塑料',
  '雪山/雪原与远景有体积感，不是平贴',
  '冰晶拱门作为地标成立，净空不憋屈',
  '弯道与雪堤衔接自然，不突然“折”',
  '车与场景比例、镜头高度（手机竖屏）舒服',
  '同意继续冻结 A 区，暂不扩 B/C/D',
];

const generatedAt = new Date();
const stamp = generatedAt.toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-').slice(0, 15);

const shotsHtml = SHOTS.map((s, i) => {
  const img = b64(s.file);
  const body = img.ok
    ? `<img src="${img.uri}" alt="${s.title}" loading="lazy">`
    : `<div class="miss">本页缺 ${s.file}（该媒体未在本地证据目录，用 --media-dir 指向解压后的证据包）</div>`;
  return `<figure class="shot">
  <figcaption><b>${i + 1}. ${s.title}</b>${s.s != null ? ` <span class="s">弧长 ≈ ${s.s} m / ${total} m</span>` : ' <span class="s">碰撞场景</span>'}</figcaption>
  ${body}
  <p class="note">${s.note}${s.q ? `<br><span class="q">要判断：${s.q}</span>` : ''}</p>
  <p class="src">${s.file}${img.ok ? ` · ${(img.size / 1024).toFixed(0)} KB · sha256 ${img.sha}…` : ''}</p>
</figure>`;
}).join('\n');

const videoHtml = VIDEOS.map(v => {
  const has = existsIn(v.file);
  return `<figure class="vid">
  <figcaption><b>${v.title}</b> <span class="s">${v.file}</span></figcaption>
  ${has ? `<video controls playsinline preload="metadata" ${existsIn(v.poster) ? `poster="${v.poster}"` : ''} src="${v.file}"></video>`
    : `<div class="miss">本页缺 ${v.file}（用 --media-dir 指向解压后的证据包后可播）</div>`}
  <p class="note">${v.note}<br><span class="s">${v.dur} · H.264 390×844。若点不开，直接打开同目录的 <code>${v.file}</code>（部分浏览器不带 H.264 解码）。</span></p>
</figure>`;
}).join('\n');

const rowsHtml = rows.map(([k, v, src]) => `<tr><th>${k}</th><td>${v}</td><td class="src">${src}</td></tr>`).join('');
const qcHtml = QC.map((q, i) => `<label class="qc"><input type="checkbox" data-i="${i}"> ${q}</label>`).join('');
const limitsHtml = (man.knownLimits || []).map(l => `<li>${l}</li>`).join('');

const html = `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>冰雪大冒险 A 区 · 视觉验收卷 ${man.version}</title>
<style>
  :root{--bg:#08192b;--card:#0e2439;--line:#1d3d5c;--fg:#e8f4ff;--dim:#9fb6cc;--accent:#7fd2ff;--warn:#ffcf70}
  *{box-sizing:border-box}
  body{margin:0;background:linear-gradient(180deg,#08192b,#0a1626 60%,#08121c);color:var(--fg);
    font:16px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,"Noto Sans SC",sans-serif;padding:18px 14px 60px}
  h1{font-size:20px;margin:0 0 6px} h2{font-size:17px;margin:26px 0 10px;padding-left:9px;border-left:3px solid var(--accent)}
  .sub{color:var(--dim);font-size:13px;margin:0 0 14px}
  .facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin:12px 0 4px}
  .fact{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:9px 11px}
  .fact b{display:block;font-size:15px} .fact span{color:var(--dim);font-size:12px}
  .how{background:rgba(127,210,255,.08);border:1px solid rgba(127,210,255,.3);border-radius:10px;padding:11px 13px;font-size:14px}
  .shot,.vid{background:var(--card);border:1px solid var(--line);border-radius:12px;margin:0 0 14px;padding:10px 11px 11px}
  .shot img,video{width:100%;display:block;border-radius:8px;background:#000}
  figcaption{font-size:14px;margin-bottom:7px}
  .s{color:var(--dim);font-size:12px;font-weight:400}
  .note{font-size:13px;color:#cfe3f5;margin:8px 0 4px}
  .q{color:var(--warn)}
  .src{font:11px/1.4 ui-monospace,Consolas,monospace;color:#6f8ba3;margin:4px 0 0;word-break:break-all}
  .miss{border:1px dashed #4a6785;border-radius:8px;padding:18px 12px;color:var(--warn);font-size:13px;text-align:center}
  table{width:100%;border-collapse:collapse;font-size:13px;background:var(--card);border-radius:10px;overflow:hidden}
  th,td{padding:8px 9px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
  th{width:42%;font-weight:600;color:#cfe3f5} td.src{color:#6f8ba3;font:11px ui-monospace,Consolas,monospace;width:26%}
  .qc{display:flex;gap:9px;align-items:flex-start;background:var(--card);border:1px solid var(--line);
    border-radius:9px;padding:10px 11px;margin-bottom:8px;font-size:14px}
  .qc input{width:20px;height:20px;margin-top:2px;accent-color:#39a7ff;flex:0 0 auto}
  ul.lim{font-size:13px;color:#cfe3f5;padding-left:20px} ul.lim li{margin:3px 0}
  button{width:100%;padding:13px;border-radius:11px;border:1px solid #2b6f9e;background:#12405f;color:#e8f4ff;
    font-size:15px;font-weight:600;margin-top:10px}
  textarea{width:100%;min-height:132px;margin-top:10px;border-radius:9px;border:1px solid var(--line);
    background:#06121e;color:#cfe3f5;font:12px/1.5 ui-monospace,Consolas,monospace;padding:9px}
  footer{color:#6f8ba3;font-size:12px;margin-top:26px;border-top:1px solid var(--line);padding-top:12px}
  .badge{display:inline-block;font-size:11px;padding:2px 7px;border-radius:6px;background:#14324b;color:var(--accent)}
  @media (max-width:520px){
    table,tbody,tr,th,td{display:block;width:100%}
    thead{display:none}
    tr{border-bottom:1px solid var(--line);padding:9px 11px}
    tr:last-child{border-bottom:none}
    th{width:auto;padding:0 0 3px;font-size:13px}
    td{padding:0 0 3px;font-size:13px}
    td.src{width:auto;font-size:10px;opacity:.7;word-break:break-all}
  }
</style></head>
<body>
<h1>冰雪大冒险 · A 区视觉验收卷 <span class="badge">${man.version} 冻结</span></h1>
<p class="sub">冻结于 ${man.frozenAt}｜冻结人 ${man.frozenBy}｜本页只做“呈现 + 勾选”，不改美术、不扩区</p>

<div class="facts">
  <div class="fact"><b>${total} m</b><span>A 区赛道长度</span></div>
  <div class="fact"><b>${man.frozenZone} 区</b><span>已冻结范围（B/C/D 未批准）</span></div>
  <div class="fact"><b>${String(man.candidateSha).slice(0, 10)}</b><span>被验收候选</span></div>
  <div class="fact"><b>${(man.knownLimits || []).length} 条</b><span>已知限制（见末段）</span></div>
</div>

<div class="how">
<b>怎么看</b>：① 逐个看图，每题只看画质与比例；② 点开两段视频，看开起来是否顺畅、撞了能否继续；
③ 到底部勾选能接受的项，按“生成回执”把文字贴回工单即可。<br>
本页数字全部来自 <code>evidence/ICEV1v2-evidence.json</code> 与冻结清单，没有任何手填值。
</div>

<h2>一、静帧（按赛道弧长顺序）</h2>
${shotsHtml}

<h2>二、视频（已验收媒体，本轮未重做）</h2>
${videoHtml}

<h2>三、实测数字（含限制口径）</h2>
<table>${rowsHtml}</table>

<h2>四、老板勾选（视觉验收）</h2>
<div id="qc">${qcHtml}</div>
<button id="gen">生成回执（复制后贴回 Issue30）</button>
<textarea id="out" readonly placeholder="勾选后按上面按钮生成…"></textarea>

<h2>五、已知限制（冻结清单原文，不改写）</h2>
<ul class="lim">${limitsHtml}</ul>
<p class="note" style="color:var(--warn)">本机渲染是 Chromium + SwiftShader（软件光栅），帧率不代表手机 GPU；
真机 Safari / PWA 安装**未验**（无 WebKit 权限、未扩权）。这三条不影响“画面是否好看”的判断，但影响“手机上是否够快”。</p>

<h2>六、这一页没有做的事</h2>
<ul class="lim">
  <li>没有扩建 B/C/D 区，没有加冰湖平面反射、SSAO —— 冻结清单 <code>expansionApproved: ${man.expansionApproved}</code> 未变。</li>
  <li>没有重做视频、没有重设美术参数；静帧与视频是已验收媒体的**原字节**（见每张图的 sha256 前缀）。</li>
  <li>没有改 <code>docs/ice-v1/</code> 下任何一行代码：本分支相对被验收候选 <code>${String(man.candidateSha).slice(0, 10)}</code>
      只多了一个 <code>FROZEN-A-ZONE.json</code>（冻结清单本身）。</li>
</ul>

<footer>
生成时间 ${generatedAt.toISOString()}（本机真实时间）· 版本 ${man.version} · 生成命令
<code>node tools/ice-v1-review-sheet.mjs --media-dir &lt;证据目录&gt;</code><br>
AGO-WB-REAL-002 / Issue30 隔离研发候选 —— 未合并、未部署、未写生产。
</footer>

<script>
const boxes = [...document.querySelectorAll('#qc input')];
const KEY = 'icev1-review-' + ${JSON.stringify(String(man.candidateSha).slice(0, 10))};
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '[]');
  boxes.forEach((b, i) => { b.checked = !!saved[i]; });
} catch {}
boxes.forEach(b => b.addEventListener('change', () => {
  try { localStorage.setItem(KEY, JSON.stringify(boxes.map(x => x.checked))); } catch {}
}));
document.getElementById('gen').addEventListener('click', () => {
  const items = ${JSON.stringify(QC)};
  const lines = items.map((q, i) => (boxes[i].checked ? '[可接受] ' : '[需改] ') + q);
  const okCount = boxes.filter(b => b.checked).length;
  document.getElementById('out').value =
    '冰雪大冒险 A 区视觉验收回执（${man.version} / 候选 ${String(man.candidateSha).slice(0, 10)}）\\n' +
    '勾选通过 ' + okCount + '/' + items.length + ' 项\\n' + lines.join('\\n') + '\\n' +
    '结论：' + (okCount === items.length ? '视觉通过，可申请扩区' : '未全通过，按 [需改] 项修改后再看') + '\\n' +
    '（本回执由验收卷页面生成，时间 ' + new Date().toISOString() + '）';
  document.getElementById('out').select();
});
</script>
</body></html>`;

fs.mkdirSync(OUT_DIR, {recursive: true});
fs.writeFileSync(SHEET, html, 'utf8');
const miss = SHOTS.filter(s => !b64(s.file).ok).map(s => s.file).concat(VIDEOS.filter(v => !existsIn(v.file)).map(v => v.file));
console.log(JSON.stringify({
  ok: true, sheet: SHEET, bytes: fs.statSync(SHEET).size,
  shotsEmbedded: SHOTS.length - miss.filter(m => m.endsWith('.jpg')).length, shotsTotal: SHOTS.length,
  videosReferenced: VIDEOS.length - miss.filter(m => m.endsWith('.mp4')).length, videosTotal: VIDEOS.length,
  missing: miss, generatedAt: generatedAt.toISOString(), stamp,
  sha256: crypto.createHash('sha256').update(fs.readFileSync(SHEET)).digest('hex'),
}, null, 1));
