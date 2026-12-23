// Isolated tests of the shipped game functions. No device, network, model or audio access.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const src = readFileSync(new URL('../docs/assets/index-Cam3Integrated.js', import.meta.url), 'utf8');
function part(begin, end) {
  const a = src.indexOf(begin), b = src.indexOf(end, a);
  assert.ok(a >= 0 && b > a && src.indexOf(begin, a + 1) === -1, 'Missing or ambiguous source: ' + begin);
  return src.slice(a, b);
}
// Keep business logic in the real bundle. Isolate it from Three.js, the renderer and the network.
const program = [
  '"use strict"; var birthdayOwned = false, birthdayShowPending = false, Sm = "", Cm = null;',
  'var ' + part('Ka=`lrv2`', 'var $o=eo'),
  'var ' + part('Rd=Qa.chapter1', 'var Qd=58'),
  'var ' + part('lf=Object.freeze(', 'var xf=[['),
  'var Tp=Qa.vehicle, ' + part('jp=Object.freeze([', ',Mp=Object.freeze(') + ';',
  part('function Hp(){', 'function Wp(){'),
  'Object.assign(Z,{' + part('setVehicle(e){let t=[', 'setCoins(e){this.el.garageCoins') + '});',
  part('function Qp(){', 'function $p(){'),
  part('function nm(){', 'function rm(){'),
  part('async function dm(e){', 'function mm(e){'),
  part('function familyProtectsGarage()', 'Q.onBack='),
  part('xo(e=>{Z.setCoins', ',addEventListener(`resize`') + ';',
  'Uo(); zo(); Bo();',
  part('function zm(e,{persist:', ',showroomReady?.then') + ';',
  part('function refreshGarageFromFamily()', '// On a cross-map reload'),
].join('\n');
const BIRTHDAY_ID = 'birthday-star-6';
const garage = 'lrv2.garage.';
function fixture(initial = {}) {
  const data = new Map();
  function write(values) {
    for (const [key,value] of Object.entries(values)) data.set(garage + key, JSON.stringify(value));
  }
  write({meta:{version:4, migratedAt:1}, coins:{coins:5000}, owned:{}, current:{vehicle:'red'}, ...initial});
  const listeners = new Map(), messages = [], flashes = [];
  let grant;
  const birthday = new Promise(resolve => { grant = resolve; });
  const empty = () => {};
  const Q = {
    selectedId: 'red', visible:true, _busy:false, el:{},
    update(save) { this.save = save; }, setSelected(id) { this.selectedId = id; },
    toast(msg, kind) { messages.push([msg, kind]); }, setSaveMsg(msg) { messages.push([msg, 'save']); },
    flashCoins(amount) { flashes.push(amount); },
  };
  const Z = {
    vehicle:'red', el:{title:{classList:{contains:()=>!!Z.hidden}}},
    setCoins(n) { this.coins = n; }, showTitle(_, options) { this.title = options; },
  };
  const g = {
    $:{state:'garage'}, Z, Q, BIRTHDAY_ID, getBirthdayClaim:()=>birthday, raceStarting:false,
    isRiggedKart:id=>['bubble-rescue','tiger-kart','monster-truck'].includes(id),
    confirmRiggedPurchase:async()=>true, scheduleFamilySync:empty, presentBirthdayIfOnMenu:empty,
    Wp:empty, Kp:empty, Gp:empty, lm:empty, Zp:empty, rm:empty,
    localStorage:{
      getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,String(v)),
      removeItem:k=>data.delete(k), key:i=>Array.from(data.keys())[i], get length(){return data.size;},
    },
    addEventListener:(name,fn)=>listeners.set(name,fn),
  };
  runInNewContext(program, g, {filename:'garage-bundle.js'});
  return {g, Q, Z, write, read:k=>JSON.parse(data.get(garage+k)??'null'), grant, messages, flashes, data,
    refresh:()=>listeners.get('r5-family-restored')()};
}

test('fragment cards display current balances, including remote refresh and zero', () => {
  const {g,write,refresh,Q} = fixture({fragments:{frag_common:7,frag_rare:3}});
  const label = id => g.yf(g.hf(id), g.Co(), 'idle')[0].value;
  assert.equal(label('frag_common'),'7 / 12');
  assert.equal(label('frag_rare'),'3 / 8');
  write({fragments:{frag_common:0, frag_rare:6}}); refresh();
  assert.equal(Q.save.fragments.frag_rare,6);
  assert.equal(label('frag_common'),'0 / 12');
  assert.equal(Q.save.owned.frag_rare,undefined);
});

test('untrusted birthday keys cannot unlock; a verified claim restores a pending selection', async () => {
  const initial = {current:{vehicle:BIRTHDAY_ID}, owned:{[BIRTHDAY_ID]:true,'six-star-supercar-2026':true}};
  const {g,Z,refresh,grant,read} = fixture(initial);
  assert.equal(g.Hp(),'red');
  assert.equal(g.jo(),BIRTHDAY_ID);
  assert.equal(g.Mo(BIRTHDAY_ID),false);
  assert.deepEqual(Object.keys(g.Co().owned),[]);
  grant({vehicleId:BIRTHDAY_ID,newlyClaimed:false}); await new Promise(setImmediate);
  assert.equal(g.Hp(),BIRTHDAY_ID);
  assert.equal(Z.vehicle,BIRTHDAY_ID);
  g.Oo({raceId:'birthday',rank:1,finished:true});
  assert.deepEqual(read('owned'),{});
  refresh();
  assert.equal(g.Hp(),BIRTHDAY_ID);
  assert.equal(read('current').vehicle,BIRTHDAY_ID);
});

test('unverified birthday response never enables a car', async () => {
  const {g,grant} = fixture({current:{vehicle:BIRTHDAY_ID}});
  grant({status:'CLAIMED'}); await new Promise(setImmediate);
  assert.equal(g.Hp(),'red');
  assert.equal(g.Up(BIRTHDAY_ID),false);
});

test('local play retains the four shop prices, debit once and auto-equip', async () => {
  for (const [id, price] of Object.entries({moto:1500,'tiger-kart':2000,'bubble-rescue':2800,'monster-truck':4000})) {
    const {g,read} = fixture();
    await g.pm(id); await g.pm(id);
    assert.equal(g.To(),5000-price);
    assert.equal(g.Hp(),id);
    assert.equal(read('tx').length,1);
    assert.equal(read('tx')[0].syncEventId,'purchase:'+id);
  }
});

test('family purchase waits for one confirmed receipt, keeps authoritative balance, no local spend or replay', async () => {
  const {g,Q,Z,write,read,messages,flashes} = fixture();
  let complete, calls = 0;
  const receipt = new Promise(resolve=>{complete=resolve;});
  g.__R5_FAMILY__ = {purchase(id,price) {
    assert.equal(id,'moto'); assert.equal(price,1500);
    calls++;
    return receipt;
  }};
  const pending = g.pm('moto');
  await g.pm('moto');
  assert.equal(calls,1);
  assert.equal(g.To(),5000);
  assert.equal(g.Hp(),'red');
  assert.equal(g.Co().owned.moto,undefined);
  write({coins:{coins:3620},owned:{moto:{source:'purchase'}},current:{vehicle:'moto'}});
  complete({ok:true,charged:true}); await pending;
  assert.equal(g.To(),3620);
  assert.equal(Z.vehicle,'moto');
  assert.equal(Q.save.coins,3620);
  assert.equal(read('tx'),null);
  assert.equal(messages.at(-1)[1],'good');
  assert.deepEqual(flashes,[-1500]);
  await g.pm('moto');
  assert.equal(calls,1);
  assert.equal(Q._busy,false);
});

test('rejected, lost and incomplete replies do not charge, equip, or claim success', async () => {
  const {g,Q,messages,read} = fixture();
  for (const purchase of [
    async()=>({ok:false,msg:'金币不足'}),async()=>{ throw Error('offline'); },async()=>({ok:true}),
  ]) {
    g.__R5_FAMILY__ = {purchase};
    await g.pm('moto');
    assert.equal(g.To(),5000);
    assert.equal(g.Hp(),'red');
    assert.deepEqual(read('owned'),{});
    assert.equal(read('tx'),null);
    assert.equal(Q._busy,false);
    assert.equal(messages.at(-1)[1],'bad');
  }
  assert.equal(messages[0][0],'金币不足');
});

test('rigged-car confirmation still works, and repeated clicks cannot start a second payment', async () => {
  const {g,write} = fixture();
  const calls=[];
  g.__R5_FAMILY__={async purchase(id,price) {
    calls.push([id,price]);
    write({coins:{coins:2200},owned:{[id]:{}},current:{vehicle:id}});
    return {ok:true};
  }};
  g.confirmRiggedPurchase = async()=>false;
  await g.pm('bubble-rescue');
  assert.equal(calls.length,0);
  g.confirmRiggedPurchase = async()=>true;
  await Promise.all([g.pm('bubble-rescue'),g.pm('bubble-rescue')]);
  assert.deepEqual(calls,[['bubble-rescue',2800]]);
  assert.equal(g.Hp(),'bubble-rescue');
});

test('remote refresh updates garage and chapters but cannot switch a car mid-race or reopen hidden title', () => {
  const {g,Q,Z,write,refresh,data} = fixture();
  write({owned:{moto:{},turtle:{}}, current:{vehicle:'moto'}, coins:{coins:832}});
  refresh();
  assert.equal(Z.vehicle,'moto');
  assert.equal(Q.selectedId,'moto');
  assert.equal(Z.coins,832);
  Q.selectedId='frag_rare'; write({current:{vehicle:'turtle'}}); refresh();
  assert.equal(Z.vehicle,'turtle');
  assert.equal(Q.selectedId,'frag_rare');
  g.$.state='race'; write({current:{vehicle:'moto'}}); refresh();
  assert.equal(Z.vehicle,'turtle');
  g.Qp(); assert.equal(Z.vehicle,'moto');
  g.$.state='menu'; Z.hidden=true; refresh();
  assert.equal(Z.title,undefined);
  Z.hidden=false;
  data.set('littleRacingV2.story.chapter1','{"state":"done"}');
  data.set('littleRacingV2.story.chapter2','{"state":"playing"}'); refresh();
  assert.equal(Z.title.storyDisabled2,false);
  assert.equal(Z.title.storyState2,'playing');
});

test('race reward IDs survive short claims history and chapter two is credited only once', () => {
  const {g,write,refresh,read} = fixture();
  const race = {rank:1,raceId:'same',finished:true};
  assert.equal(g.Oo({...race,finished:false}).granted,false);
  assert.equal(g.Oo(race).amount,120);
  write({claims:[]}); refresh();
  assert.equal(g.Oo(race).granted,false);
  assert.equal(g.Vo().amount,500);
  assert.equal(g.Vo().granted,false);
  assert.equal(g.To(),5620);
  assert.deepEqual(read('tx').map(tx=>tx.syncEventId),['race:same','reward:chapter2.first_clear']);
  write({'reward-ledger':{},coins:{coins:5620}}); refresh();
  assert.equal(g.Vo().granted,false);
  assert.equal(g.To(),5620);
});

test('a pending chapter ledger with confirmed coin application completes without re-crediting', () => {
  const id = 'chapter2.first_clear';
  const {g,read} = fixture({'reward-ledger':{[id]:{
    rewardId:id,status:'pending',coinDelta:500,achievementId:'beach-champion',applied:{coin:true,achievement:false},
  }}});
  assert.equal(g.To(),5000);
  assert.equal(read('reward-ledger')[id].status,'completed');
  assert.equal(read('tx'),null);
});

test('manual import and restore cannot replay device history into a joined family', () => {
  const {g,messages,data} = fixture();
  const before = Array.from(data);
  g.__R5_FAMILY__={purchase:async()=>({ok:false})};
  g.hm('{"kind":"garage-save","app":"little-racing-v2","version":4,"coins":99999}',{force:true}); g.gm();
  assert.deepEqual(Array.from(data),before);
  assert.equal(messages.length,2);
  assert.match(messages.at(-1)[0],/家庭存档/);
});

test('canonical rare pieces use frag_scholar and supersede stale legacy counts even at zero', () => {
  const {g,write,refresh} = fixture({fragments:{frag_common:4,frag_scholar:7}});
  const label = () => g.yf(g.hf('frag_rare'),g.Co(),'idle')[0].value;
  assert.equal(label(),'7 / 8');
  write({fragments:{frag_scholar:0,frag_rare:7}}); refresh();
  assert.equal(label(),'0 / 8');
});

test('invalid pending reward data cannot issue a nonstandard bonus on startup', () => {
  const id = 'chapter2.first_clear';
  const {g,read} = fixture({'reward-ledger':{[id]:{rewardId:id,status:'pending',coinDelta:1200,achievementId:'beach-champion'}}});
  assert.equal(g.To(),5000);
  assert.equal(read('tx'),null);
});

test('an open story selector refreshes after the base game changes both chapter labels', async () => {
  const selector = readFileSync(new URL('../docs/assets/story-mode.js',import.meta.url),'utf8');
  const elements = new Map(), events = new Map();
  function element() {
    const classes = new Set();
    return {textContent:'',style:{},addEventListener(){},appendChild(){},insertBefore(){},setAttribute(){},
      querySelector:()=>element(),classList:{
        contains:id=>classes.has(id),toggle:(id,on)=>on?classes.add(id):classes.delete(id),
        add:id=>classes.add(id),remove:id=>classes.delete(id),
      }};
  }
  for (const id of ['title','storyBtn','storyBtn2','storyBadge','storyBadge2','scsProg1','scsProg2','scsCh1','scsCh2','scsBack']) elements.set(id,element());
  elements.get('storyBtn2').disabled = true;
  let onTick;
  runInNewContext(selector,{
    document:{getElementById:id=>elements.get(id),createElement:element,readyState:'complete',body:element()},
    window:{addEventListener:(name,fn)=>events.set(name,fn)}, queueMicrotask,
    setInterval:fn=>{onTick=fn;return 1;},clearInterval(){},
  });
  onTick();
  assert.equal(elements.get('scsCh2').classList.contains('locked'),true);
  events.get('r5-family-restored')();
  elements.get('storyBadge').textContent='第一章 · 已完成';
  elements.get('storyBadge2').textContent='第二章 · 进行中';
  elements.get('storyBtn').classList.add('done');
  elements.get('storyBtn2').disabled = false;
  await Promise.resolve();
  assert.equal(elements.get('scsProg1').textContent,'已完成');
  assert.equal(elements.get('scsProg2').textContent,'进行中');
  assert.equal(elements.get('scsCh1').classList.contains('done'),true);
  assert.equal(elements.get('scsCh2').classList.contains('locked'),false);
});
