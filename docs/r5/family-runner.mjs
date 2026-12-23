import {readLocalSave,writeLocalSave,canonical,buildPatch,SYNC_KEYS} from './r5-family-sync.mjs';
const snap=s=>Object.fromEntries(SYNC_KEYS.map(k=>[k,s.getItem(k)]));
const unchanged=(s,before)=>Object.keys(before).every(k=>s.getItem(k)===before[k]);
const projection=l=>{
  const p=buildPatch(l);
  delete p.owned; // ordinary writes cannot grant cars
  p.current_vehicle=l.current.vehicle||'red';
  return p;
};
function delta(local,base){
  return Object.fromEntries(Object.entries(projection(local)).filter(([k,v])=>canonical(v)!==canonical(base[k])));
}
const data=s=>JSON.parse(s.getItem('lrv2.garage.tx')||'[]');
// Per-window journal. Record an event before sending, acknowledge only from the server.
// Browser retries and process restarts share the same stable event IDs.
export function createRunner({storage:s,post,family,journalKey:key,error,onRestore,onStatus}) {
  const read=()=>JSON.parse(s.getItem(key)||'null');
  let flight,again=false,buying=false,active=false;
  const save=j=>s.setItem(key,JSON.stringify(j));
  function valid(st,j) {
    const v=st?.save;
    if(!st||st.mode!=='active'||!st.baseline||!v?.baseline_confirmed||v.family_id!==family||
      !Number.isSafeInteger(v.revision)||v.revision!==st.revision||!Number.isSafeInteger(v.coins_balance)||
      v.coins_balance<0||!v.owned||typeof v.owned!=='object'||Array.isArray(v.owned)||
      !['idle','playing','done'].includes(v.chapter1_state)||!['idle','playing','done'].includes(v.chapter2_state)||
      (v.current_vehicle==='birthday-star-6'&&!st.birthday_owned)||
      (j&&(j.family!==family||st.baseline!==j.baseline||v.revision<j.rev)))throw error('UNKNOWN_BASELINE');
  }
  function restore(st,j) {
    valid(st,j);
    const before=snap(s),prior=s.getItem(key);
    try {
      const v=st.save;
      writeLocalSave(s,v);
      if(v.current_vehicle==='birthday-star-6'&&st.birthday_owned) {
        s.setItem('lrv2.garage.current',JSON.stringify({vehicle:v.current_vehicle,updatedAt:Date.now()}));
        s.setItem('lrv2.vehicle',v.current_vehicle);
      }
      if(!s.getItem('lrv2.garage.meta')) s.setItem('lrv2.garage.meta',JSON.stringify({version:4,createdAt:Date.now(),migratedAt:Date.now()}));
      const l=readLocalSave(s);
      save({...j,rev:v.revision,base:projection(l),coins:v.coins_balance,seen:l.tx.map(t=>t.id),pending:[]});
    } catch {
      for(const [k,v] of Object.entries({...before,[key]:prior})) {
        try{v===null?s.removeItem(k):s.setItem(k,v)}catch{}
      }
      throw error('STORAGE');
    }
    onRestore();
  }
  function capture(){
    const j=read();
    if(!j||j.family!==family||!Array.isArray(j.pending)||!Array.isArray(j.seen))throw error('REVIEW_REQUIRED');
    const tx=data(s), seen=new Set(j.seen);
    let changed=false;
    for(const t of tx){
      if(seen.has(t.id))continue;
      const id=t.syncEventId;
      if(!t.id||!(t.kind==='race'&&/^race:r[a-z0-9]{6,40}$/.test(id)&&[120,90,70,40].includes(t.amount)
        ||t.kind==='grant'&&id==='reward:chapter2.first_clear'&&t.amount===500))throw error('REVIEW_REQUIRED');
      if(!j.pending.some(x=>x.event_id===id)) j.pending.push({event_id:id,coin_delta:t.amount});
      seen.add(t.id);changed=true;
    }
    if(changed){j.seen=tx.map(t=>t.id);save(j)}
    return j;
  }
  async function run(view) {
    for(let retry=0;retry<8;retry++) {
      const j=capture(),before=snap(s),prior=s.getItem(key);
      const local=readLocalSave(s);
      const accounted=(j.coins??0)+j.pending.reduce((n,e)=>n+e.coin_delta,0);
      if((local.coins.coins??0)>accounted)throw error('REVIEW_REQUIRED');
      const patch=delta(local,j.base);
      const dirty=!!(j.pending.length||Object.keys(patch).length);
      let st=view;view=null;
      if(dirty) {
        const batch=[...j.pending].sort((a,b)=>Number(b.event_id.startsWith('reward:'))-Number(a.event_id.startsWith('reward:'))).slice(0,100);
        const rev=st?.revision??j.rev;
        if(st)valid(st,j);
        st=await post('sync',{expected_revision:rev,source:j.baseline,events:batch,patch});
        if(st.status==='REVISION_CONFLICT'){view=await post('status');continue}
        if(st.status!=='APPLIED')throw error(st.status);
        valid(st,j);
        const ids=new Set([...(st.applied_events||[]),...(st.duplicate_events||[])]);
        if(batch.some(e=>!ids.has(e.event_id)))throw error('REVIEW_REQUIRED');
        const latest=capture();
        if(latest.baseline!==j.baseline||latest.rev>st.revision)continue;
        latest.pending=latest.pending.filter(e=>!ids.has(e.event_id));
        if(latest.pending.length||!unchanged(s,before)||prior!==s.getItem(key)){
          // An acknowledged event is not a completed restore. Keep the last
          // applied revision until every changed key has actually been written.
          latest.coins+=batch.reduce((n,e)=>n+e.coin_delta,0);
          save(latest);view={...st,status:'OK'};continue;
        }
        restore(st,latest);
      } else {
        st=st||await post('status');
        if(st.status!=='OK')throw error(st.status);
        valid(st,j);
        if(!unchanged(s,before)||s.getItem(key)!==prior)continue;
        if(st.revision!==j.rev || readLocalSave(s).coins.coins!==st.save.coins_balance) restore(st,j);
      }
      onStatus('synced');return true;
    }
    throw error('REVISION_CONFLICT');
  }
  function sync(view) {
    if(!active)return Promise.resolve(false);
    if(flight){again=true;return flight}
    flight=run(view).catch(e=>{onStatus('pending',e);return false}).finally(()=>{
      flight=null;
      if(again){again=false;queueMicrotask(()=>sync())}
    });
    return flight;
  }
  async function join(st,{before,prev}) {
    const prior=read();
    valid(st,prior);
    if(!prior){
      if(!before||!unchanged(s,before))throw error('REVIEW_CHANGED');
      const copyKey='lrv2.pair.v1.before.'+st.baseline;
      if(!s.getItem(copyKey)) s.setItem(copyKey,JSON.stringify(before));
      const l=prev||readLocalSave(s);
      const j={family,baseline:st.baseline,rev:-1,base:projection(l),coins:l.coins.coins,seen:l.tx.map(t=>t.id),pending:[]};
      if(!prev){restore(st,j);active=true;onStatus('synced');return}
      save(j);
    }
    active=true;
    if(!await sync(st)) {
      if(!prior||prior.rev<0)throw error('REVIEW_REQUIRED');
      onStatus('pending');
    }
  }
  async function purchase(id,price) {
    const deny=msg=>({ok:false,msg});
    if(buying)return deny('正在确认购买，请稍等。');
    buying=true;
    try{
      if(!active||!await sync())return deny('进度待同步，请联网后再购买。');
      for(let n=0;n<3;n++){
        const j=capture();
        if(j.pending.length&&!await sync())return deny('请先同步比赛奖励。');
        const st=await post('purchase',{expected_revision:j.rev,source:j.baseline,vehicle_id:id});
        if(st.status==='REVISION_CONFLICT'){if(!await sync())break;continue}
        if(!['APPLIED','ALREADY_OWNED','COINS_INSUFFICIENT'].includes(st.status))break;
        valid(st,j);
        // Merge any simultaneous local changes before applying the new balance.
        if(!await sync({...st,status:'OK'}))break;
        if(st.status==='COINS_INSUFFICIENT')return deny('家庭金币不足，这次没有扣款。');
        if(!readLocalSave(s).owned[id])break;
        return {ok:true,charged:st.status==='APPLIED'};
      }
      return deny('购买结果待核对，请先刷新家庭存档。');
    } catch {onStatus('pending');return deny('暂时未收到购买结果，请联网后同步查看。')}
    finally {buying=false}
  }
  return {join,sync,capture,purchase,joined:()=>!!s.getItem(key)};
}

