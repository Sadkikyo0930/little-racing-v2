// A bound window is a save source. Never infer a parent from browser tags or storage.
import {R5_CONFIG} from './config.mjs';
import {getDevice} from './grant.mjs';
import {R5_PARENT_ACCOUNTS} from './parent-accounts.mjs';
import {readLocalSave, SYNC_KEYS, sha256Hex, canonical} from './r5-family-sync.mjs';
import {createRunner} from './family-runner.mjs';
const PREFIX='lrv2.pair.v1.';
export const WINDOW=PREFIX+'window', RECEIPT=PREFIX+'receipt', JOURNAL=PREFIX+'journal';
const read=(s,k)=>JSON.parse(s.getItem(k)||'null');
function windowId(s) {
  let id=s.getItem(WINDOW);
  if(!id){
    id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
    s.setItem(WINDOW,id);
  }
  return id;
}
const raw=s=>Object.fromEntries(SYNC_KEYS.map(k=>[k,s.getItem(k)]));
function snapshot(s,standalone) {
  const keys=Object.entries(raw(s)).filter(([,v])=>v!==null).map(([key,value])=>({key,value}));
  return {v:1,windowId:windowId(s),standalone,keys};
}
function progress(s) {
  const l=readLocalSave(s);
  // Unknown or damaged data must never be treated as an empty install.
  for(const [k,v] of Object.entries(l.raw)) {
    if(v===null||k==='lrv2.driverSkin'||k==='lrv2.vehicle') continue;
    try {
      const o=JSON.parse(v);
      const list=k==='lrv2.garage.tx'||k==='lrv2.garage.claims';
      if(!o||typeof o!=='object'||list!==Array.isArray(o)||
        (k==='lrv2.garage.coins'&&(!Number.isSafeInteger(o.coins)||!Array.isArray(o.appliedRewards)))||
        (k.startsWith('littleRacingV2.story.')&&!['idle','playing','done'].includes(o.state))||
        (k==='lrv2.garage.current'&&!o.vehicle))return true;
    } catch {return true}
  }
  return !!(l.coins.coins || l.tx.length || l.coins.appliedRewards?.length || l.claims.length ||
    [l.owned,l.story,l.study,l.achievements,l.rewardLedger,l.items,l.fragments].some(x=>Object.keys(x).length) ||
    [l.chapter1.state,l.chapter2.state].some(x=>x && x!=='idle') ||
    (l.current.vehicle && l.current.vehicle!=='red') ||
    (l.raw['lrv2.vehicle']&&!['red','"red"'].includes(l.raw['lrv2.vehicle'])));
}
const errors={
  R5_PARENT_AUTH_FAILED:'密码不正确，请重新输入妈妈的密码。',R5_TOO_MANY_ATTEMPTS:'尝试次数较多，请稍后再试。',
  R5_PAIR_OWNER_REQUIRED:'需要妈妈的家庭账号确认。', BACKUP_INVALID:'当前窗口的存档不完整，已保留原档，请从平时玩的入口核对。',
  REVIEW_CHANGED:'备份已经变化，请刷新后重新核对。', REVISION_CONFLICT:'进度有更新，请刷新后再试。',
  CAR_NOT_VERIFIED:'当前车辆还未通过云端验证，已保留原存档。', UNKNOWN_CAR:'发现需要核对的旧车，暂未合并。',
  ALREADY_CONFIRMED:'家庭档已确认，请刷新查看。',OWNER_REVIEW_REQUIRED:'请在有存档的妈妈手机上核对两份备份。',
  STORAGE:'手机存储空间不足或不可用，请保留网站数据。',UNKNOWN_BASELINE:'云端和本机记录不匹配，已暂停同步。',
  DEVICE_DENIED:'请检查手机的家庭绑定。', REVIEW_REQUIRED:'发现未核对的记录，已保留本机存档。'
};
function error(code){
  const e=new Error(errors[code]||'暂时无法确认家庭存档，请稍后重试。');
  e.code=code;return e;
}
export function createBridge({storage:s=globalThis.localStorage,device=getDevice(),family=R5_CONFIG.familyId,
  base=R5_CONFIG.base,fetchImpl=globalThis.fetch.bind(globalThis),currentDevice=()=>device,
  standalone=!!(globalThis.navigator?.standalone||globalThis.matchMedia?.('(display-mode: standalone)').matches),
  onStatus=()=>{},onRestore=()=>{},timeout=12000}={}) {
  async function post(route,body={}) {
    if(!device||currentDevice()!==device)throw error('DEVICE_DENIED');
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),timeout);
    try {
      const payload=JSON.stringify(body);
      const res=await fetchImpl(base+'/v1/racing/pair/'+route,{
        method:'POST',headers:{'content-type':'application/json','x-r5-device':device},
        cache:'no-store',signal:ctrl.signal,body:payload,
        keepalive:route==='sync' && new TextEncoder().encode(payload).length<60000
      });
      const data=JSON.parse(await res.text());
      if(currentDevice()!==device)throw error('DEVICE_DENIED');
      if(!res.ok||data.error||data.api!=='r5_racing_save'||data.family_id!==family||
        (data.save&&data.save.family_id!==family)) throw error(data.error||'DEVICE_DENIED');
      return data;
    } catch(e) {throw e?.code && typeof e.code==='string'?e:error('OFFLINE')}
    finally {clearTimeout(timer)}
  }
  const runner=createRunner({storage:s,post,onStatus,onRestore,family,journalKey:JOURNAL,error});
  async function status(){
    const out=await post('status');
    if(out.status!=='OK'||!['off','collect','active'].includes(out.mode))throw error(out.status);
    if(out.mode!=='active' && s.getItem(JOURNAL))throw error('UNKNOWN_BASELINE');
    return out;
  }
  async function backup(st) {
    if(!['mom','grandma'].includes(st.role))return 'other';
    if(!progress(s))return 'empty';
    const payload=snapshot(s,standalone),digest=await sha256Hex(payload);
    const previous=read(s,RECEIPT);
    if(previous?.sha256===digest && st.rows?.some(r=>r.mine&&r.id===previous.id))return 'stored';
    const out=await post('backup',{payload,sha256:digest,expected_revision:st.revision});
    if(out.status!=='STORED'||out.sha256!==digest||!out.id)throw error(out.status);
    // Only the server-acknowledged snapshot can authorize a first restore.
    s.setItem(RECEIPT,JSON.stringify({id:out.id,sha256:digest,payload}));
    return 'uploaded';
  }
  async function authorization(st) {
    if(runner.joined())return {local:'joined'};
    if(!progress(s))return {local:'empty',before:raw(s)};
    const snap=snapshot(s,standalone),before=raw(s),digest=await sha256Hex(snap);
    if(st.accepted?.includes(digest))return {local:'stored',before};
    const receipt=read(s,RECEIPT);
    if(receipt?.payload?.windowId===snap.windowId && st.accepted?.includes(receipt.sha256) &&
      (await sha256Hex(receipt.payload))===receipt.sha256) {
      // A race may finish after the report was reviewed. Only verifiable new results may follow it.
      const old=Object.fromEntries(receipt.payload.keys.map(x=>[x.key,x.value]));
      const prev=readLocalSave({getItem:k=>old[k]??null});
      const l=readLocalSave(s);
      const suffix=l.tx.filter(t=>!prev.tx.some(p=>p.id===t.id));
      const valid=suffix.every(t=>t.kind==='race'&&/^race:r[a-z0-9]{6,40}$/.test(t.syncEventId)&&[120,90,70,40].includes(t.amount)
        ||t.kind==='grant'&&t.syncEventId==='reward:chapter2.first_clear'&&t.amount===500);
      const cars=Object.keys(l.owned).filter(k=>!prev.owned[k]);
      const sameHistory=(!prev.tx.length||l.tx.some(t=>t.id===prev.tx.at(-1).id));
      if(sameHistory&&valid&&cars.every(k=>k==='turtle'&&l.chapter1.state==='done')&&
        prev.coins.coins+suffix.reduce((n,t)=>n+t.amount,0)===l.coins.coins &&
        Object.keys(prev.owned).every(k=>l.owned[k]) &&
        ['chapter1','chapter2'].every(k=>prev[k].state!=='done'||l[k].state==='done'))
        return {local:'stored',before,prev};
    }
    return {local:'changed'};
  }
  async function inspect() {
    let st;
    try {
      for(let i=0;i<3;i++){
        st=await status();
        if(st.mode==='off')return {...st,rows:[],local:'other'};
        if(st.mode==='active')return {...st,rows:[],local:(await authorization(st)).local};
        let local;
        try {local=await backup(st)}
        catch(e){if(['ALREADY_CONFIRMED','REVISION_CONFLICT'].includes(e.code))continue;throw e}
        if(local==='uploaded')continue;
        const receipt=read(s,RECEIPT);
        const canConfirm=!!(st.canConfirm&&local==='stored'&&st.rows?.some(r=>r.id===receipt?.id&&r.mine));
        return {...st,local,canConfirm};
      }
      throw error('REVIEW_CHANGED');
    } catch(e){return {mode:st?.mode||'offline',role:st?.role||'other',rows:st?.rows||[],local:'error',
      canConfirm:false,issue:errors[e.code]||'家庭存档暂时无法核对，本机进度已保留。'}}
  }
  async function confirm(report,selected,password) {
    if(!report?.canConfirm||!password||report.role!=='mom')throw error('OWNER_REVIEW_REQUIRED');
    const row=report.rows.find(x=>x.id===selected);
    const receipt=read(s,RECEIPT);
    if(!row||!report.rows.some(x=>x.mine&&x.id===receipt?.id)||
      receipt.sha256!==await sha256Hex(snapshot(s,standalone)))throw error('REVIEW_CHANGED');
    const out=await post('confirm',{account:R5_PARENT_ACCOUNTS.find(x=>x.id==='growth_mom')?.id,password,
      expected_revision:report.revision,confirmation:{selected,sources:report.rows.map(x=>x.id).sort(),balance:row.coins,accept:true}});
    if(out.status!=='CONFIRMED')throw error(out.status);
    return {mode:'active',local:'stored',role:'mom',revision:out.revision,rows:[],canConfirm:false};
  }
  async function enter() {
    const st=await status();
    if(st.mode!=='active')return st.mode;
    const auth=await authorization(st);
    if(auth.local==='changed')throw error('REVIEW_REQUIRED');
    await runner.join(st,auth);
    return 'active';
  }
  return {inspect,confirm,enter,runner,status,backup};
}
const make=()=>createBridge({currentDevice:getDevice});
export const inspectPair=()=>make().inspect();
export const confirmPair=(report,id,password)=>make().confirm(report,id,password);

