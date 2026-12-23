import {createBridge,JOURNAL} from './family-bridge.mjs';
import {getDevice} from './grant.mjs';

let bridge, mode, timer, periodic, queued=false;
function badge(state) {
  // No persistent tap target over steering, garage cards or the timer.
  let el=document.getElementById('r5-sync-badge');
  if(state==='synced'){el?.remove();return}
  if(!el){
    el=document.createElement('div');el.id='r5-sync-badge';el.setAttribute('role','status');
    el.style.cssText='position:fixed;z-index:500;top:calc(4px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);pointer-events:none;background:#162c48eb;color:white;font:12px system-ui;border-radius:12px;padding:5px 10px;white-space:nowrap';
    document.body.append(el);
  }
  el.textContent=state==='reopen'?'家庭档已确认，请结束本局后重新进入赛车':'进度保存在本机，等待同步';
}
function refresh(){
  if(mode==='active')return bridge.runner.sync();
  if(mode==='collect')return bridge.inspect().then(r=>{
    if(r.mode==='active')badge('reopen');
  }).catch(()=>{});
}
export function scheduleFamilySync(){
  if(!['active','collect'].includes(mode))return;
  if(!queued && mode==='active'){
    queued=true;
    queueMicrotask(()=>{queued=false;try{bridge.runner.capture()}catch{badge('pending')}});
  }
  clearTimeout(timer);
  timer=setTimeout(()=>{timer=null;refresh()},mode==='collect'?800:250);
}
function blocked(e) {
  const section=document.createElement('section');
  section.id='r5-family-check';
  section.style.cssText='position:fixed;inset:0;z-index:2147483646;background:#102841;color:#fff;display:grid;justify-items:center;align-content:center;text-align:center;gap:16px;padding:24px;font:16px/1.6 system-ui';
  const title=document.createElement('strong'),p=document.createElement('div'),go=document.createElement('a');
  title.textContent='本机进度已保留';
  p.textContent=(e.code==='REVIEW_REQUIRED'?'这台手机还有未核对的旧档，请到家庭存档查看。':'暂时无法确认家庭进度，请稍后重试。')+' 本次还没有开始游戏计时。';
  go.href='./gate.html?pair=review';go.style.color='#ffdc84';go.textContent='返回通行证';
  section.append(title,p,go);document.body.append(section);
  return false;
}
// Called after the learning preflight, before session.begin. A rejected restore
// can never enter the game or open a new timer.
export async function prepareFamilyPreview() {
  if(bridge)return mode!=null;
  bridge=createBridge({currentDevice:getDevice,onStatus:badge,onRestore:()=>dispatchEvent(new Event('r5-family-restored'))});
  try{
    mode=await bridge.enter();
  } catch(e) {
    // A pre-rollout gateway has no pair endpoint. Already joined devices may not downgrade.
    if(!localStorage.getItem(JOURNAL)&&e.code==='R5_NOT_FOUND'){mode='off';return true}
    return blocked(e);
  }
  if(mode==='active')globalThis.__R5_FAMILY__=Object.freeze({mode,purchase:bridge.runner.purchase});
  if(mode==='collect')globalThis.__R5_FAMILY__=Object.freeze({mode,purchase:bridge.collectPurchase});
  return true;
}
export function watchFamilySave(){
  if(periodic||!['collect','active'].includes(mode))return;
  addEventListener('online',refresh);
  function flush() {
    if(mode!=='active')return;
    try{
      const j=bridge.runner.capture();
      if(j.pending.length || timer){clearTimeout(timer);timer=null;void bridge.runner.sync()}
    }catch{badge('pending')}
  }
  addEventListener('pagehide',flush);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();else refresh()});
  if(mode==='active')periodic=setInterval(()=>{if(!document.hidden)refresh()},30000);
  else scheduleFamilySync();
}
