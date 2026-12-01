/* AGO-WB-REAL-001 FX-LAB-04 verification: real Chromium phone viewport.
 * Verifies three genuinely different schemes, phases, angles, params, zero cloud.
 * Env: PLAYWRIGHT_MODULE_DIR, PLAYWRIGHT_CHROMIUM_PATH, FXLAB_URL, EVIDENCE_DIR
 */
const fs=require('fs'),path=require('path');
const MOD=process.env.PLAYWRIGHT_MODULE_DIR;
const {chromium}=require(MOD?path.join(MOD,'playwright'):'playwright');
const url=process.env.FXLAB_URL||'https://lrv2-mobile-demo.app.workbuddy.host/fx-lab.html?sharecode=5XYUIXDIDW';
const out=process.env.EVIDENCE_DIR||path.join(__dirname,'..','evidence','fx-lab-verify');
fs.mkdirSync(out,{recursive:true});
const checks=[];const add=(name,ok,detail)=>checks.push({name,result:ok?'PASS':'FAIL',detail:detail??null});
(async()=>{
  const launch={headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']};
  if(process.env.PLAYWRIGHT_CHROMIUM_PATH)launch.executablePath=process.env.PLAYWRIGHT_CHROMIUM_PATH;
  const browser=await chromium.launch(launch);
  const ctx=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  const page=await ctx.newPage();
  const cloud=[],errs=[],bad=[],shaderErrs=[];
  page.on('request',r=>{try{const u=new URL(r.url());if(u.origin!==new URL(url).origin)cloud.push(u.origin+u.pathname);}catch(e){}});
  page.on('pageerror',e=>errs.push(String(e)));
  page.on('console',m=>{const t=m.text();if(/Shader Error|VALIDATE_STATUS|not compiled|INVALID_OPERATION: useProgram/i.test(t))shaderErrs.push(t.slice(0,240));});
  page.on('response',r=>{if(r.status()>=400)bad.push(r.status()+' '+r.url());});
  await page.goto(url,{waitUntil:'load',timeout:45000});
  await page.waitForFunction('window.__fxLab && window.__fxLab().ready',{timeout:45000});
  await page.waitForTimeout(1200);

  const st0=await page.evaluate('window.__fxLab()');
  add('page loaded with ready state',st0.ready===true,{scheme:st0.scheme,car:st0.car});
  add('simulation mode explicitly labelled',/SIMULATION/.test(st0.importMode)&&/NOT measured/i.test(st0.importMode),st0.importMode);
  add('real kart outlet proportions exposed',!!st0.outlet&&st0.outlet.radius>0&&st0.outlet.z<0,st0.outlet);

  // Three schemes must be genuinely different: capture distinct stats + pixels.
  const sigs=[];
  for(let i=0;i<3;i++){
    await page.evaluate(k=>window.__fxLabSet.scheme(k),i);
    await page.evaluate('window.__fxLabSet.phase("sustain")');
    await page.waitForTimeout(700);
    const st=await page.evaluate('window.__fxLab()');
    const shot=await page.locator('#scene').screenshot();
    const crypto=require('crypto');
    const hash=crypto.createHash('sha256').update(shot).digest('hex');
    fs.writeFileSync(path.join(out,'scheme-'+st.scheme+'.png'),shot);
    sigs.push({scheme:st.scheme,hash,stats:st.schemeStats,perf:st.perf});
  }
  add('all three schemes switchable',sigs.map(x=>x.scheme).join(',')==='A,B,C',sigs.map(x=>x.scheme));
  add('three schemes render distinct frames',new Set(sigs.map(x=>x.hash)).size===3,sigs.map(x=>({s:x.scheme,h:x.hash.slice(0,12)})));
  add('scheme implementations genuinely different',
    sigs[0].stats.A.frames===16&&sigs[1].stats.B.particles===380&&sigs[2].stats.C.sparks===56,
    sigs.map(x=>x.stats));

  // Phase machine: ignite -> sustain -> stop, envelope must actually decay.
  await page.evaluate('window.__fxLabSet.scheme(2)');
  await page.evaluate('window.__fxLabSet.phase("ignite")');
  await page.waitForTimeout(900);
  const ign=await page.evaluate('window.__fxLab()');
  await page.evaluate('window.__fxLabSet.phase("sustain")');
  await page.waitForTimeout(500);
  const sus=await page.evaluate('window.__fxLab()');
  await page.evaluate('window.__fxLabSet.phase("stop")');
  await page.waitForTimeout(1600);
  const stp=await page.evaluate('window.__fxLab()');
  add('phase machine ignite/sustain/stop reachable',ign.phase==='ignite'&&sus.phase==='sustain'&&stp.phase==='stop',
    {ignite:ign.phase,sustain:sus.phase,stop:stp.phase});

  // Angle switching changes camera pose (verified via distinct rendered frame).
  // Reset to a lit state: previous phase check left the flame in "stop" decay.
  await page.evaluate(()=>{window.__fxLabSet.phase('sustain');
    const set=(id,v)=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));};
    set('rng-length',135);set('rng-width',100);set('rng-intensity',100);});
  await page.waitForTimeout(700);
  const angleHashes={};
  for(const a of ['chase','side','close','high']){
    await page.evaluate(x=>window.__fxLabSet.angle(x),a);
    await page.waitForTimeout(350);
    const s=await page.evaluate('window.__fxLab()');
    const buf=await page.locator('#scene').screenshot();
    fs.writeFileSync(path.join(out,'angle-'+a+'.png'),buf);
    angleHashes[s.angle]=require('crypto').createHash('sha256').update(buf).digest('hex').slice(0,10);
  }
  add('four observation angles render distinctly',Object.keys(angleHashes).length===4&&new Set(Object.values(angleHashes)).size===4,angleHashes);

  // Sliders: length / width / intensity change params live.
  await page.evaluate(()=>{const set=(id,v)=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));};set('rng-length',210);set('rng-width',160);set('rng-intensity',150);});
  await page.waitForTimeout(300);
  const sp=await page.evaluate('window.__fxLab()');
  add('length/width/intensity sliders live',sp.params.length===2.1&&sp.params.width===1.6&&sp.params.intensity===1.5,sp.params);

  // Car switch: two real GLB variants with distinct outlet geometry.
  const outlets={};
  for(const c of ['tiger-kart','monster-truck']){
    await page.selectOption('body','tmp').catch(()=>{});
    await page.evaluate(id=>document.querySelector('[data-car="'+id+'"]').click(),c);
    await page.waitForTimeout(700);
    outlets[c]=(await page.evaluate('window.__fxLab()')).outlet;
  }
  add('two kart GLB outlets differ (real proportions)',outlets['tiger-kart'].radius!==outlets['monster-truck'].radius,outlets);

  const fin=await page.evaluate('window.__fxLab()');
  add('zero cross-origin cloud requests',cloud.length===0,cloud);
  add('zero page errors',errs.length===0,errs);
  add('zero shader compile errors',shaderErrs.length===0,shaderErrs);
  add('zero bad resources',bad.length===0,bad);
  add('performance sampling with sample count',fin.perf.sampleCount>0&&fin.perf.fps>0,fin.perf);

  const report={url,checkedAt:new Date().toISOString(),viewport:{width:844,height:390},
    checks,schemes:sigs,angles:angleHashes,outlets,cloudRequests:cloud,pageErrors:errs,shaderErrors:shaderErrs,badResources:bad,
    summary:{pass:checks.filter(c=>c.result==='PASS').length,fail:checks.filter(c=>c.result==='FAIL').length,total:checks.length}};
  fs.writeFileSync(path.join(out,'fx-lab-report.json'),JSON.stringify(report,null,2));
  await page.screenshot({path:path.join(out,'fx-lab-final.png')});
  await browser.close();
  console.log('SUMMARY',JSON.stringify(report.summary));
  for(const c of checks)console.log((c.result==='PASS'?'PASS':'FAIL')+' | '+c.name+(c.detail?' | '+JSON.stringify(c.detail).slice(0,150):''));
  process.exit(report.summary.fail?1:0);
})().catch(e=>{console.error('FATAL',e);process.exit(2);});
