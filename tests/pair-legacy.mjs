// Actual legacy backup page, with an isolated synthetic browser profile.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright-core');
const b=await chromium.launch({executablePath:process.env.CHROMIUM});
try {
  const page=await b.newPage();
  page.on('pageerror',e=>console.error(e.message));
  const body=readFileSync(new URL('../docs/backup-restore.html',import.meta.url));
  await page.route('**/*',r=>r.request().url()==='https://pair.invalid/'?
    r.fulfill({body,contentType:'text/html'}):r.request().url().endsWith('/r5/isolation-storage.mjs') ? r.fulfill({body:readFileSync(new URL('../docs/r5/isolation-storage.mjs',import.meta.url)),contentType:'text/javascript'}) : r.abort());
  await page.goto('https://pair.invalid/');
  const v=await page.evaluate(()=>{
    const k='lrv2.garage.coins',j='lrv2.pair.v1.journal',raw='{"coins":560,"appliedRewards":[]}';
    localStorage.setItem(k,raw);
    const api=window.__LRV2__,before=api.buildExport();
    localStorage.setItem(k,'{"coins":5000}');
    localStorage.setItem(j,'{"family":"offline-pair","pending":[1]}');
    const blocked=api.restoreFromData(before),reset=api.doReset(),still=localStorage.getItem(k);
    const verified=api.verifyBackup(api.buildExport());
    localStorage.removeItem(j);
    const r=api.restoreFromData(before);
    return [blocked.stage,reset.blocked,still,verified.ok,r.ok,localStorage.getItem(k)===raw];
  });
  assert.deepEqual(v,['family',true,'{"coins":5000}',true,true,true]);
  console.log('PASS legacy export/verify available, no overwrite of joined windows, unjoined restore unchanged');
}finally{await b.close()}
