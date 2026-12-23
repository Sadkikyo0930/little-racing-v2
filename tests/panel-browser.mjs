// 本地界面测试。安装 playwright-core 后，CHROMIUM=/path/to/chrome node tests/panel-browser.mjs
// 仅加载本地文件，模拟 bridge 和通行证接口，拒绝其他网络请求。
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM });
const origin = 'https://racing.test';
const mom = {
  id:'a', role:'mom', coins:0, vehicles:['red','moto','tiger-kart'], current:'moto', chapter1:'playing', chapter2:null,
  at:'2026-12-01T02:15:00.000Z', standalone:true, missing:['littleRacingV2.story.chapter2'],
};
const grandma = {
  id:'b', role:'grandma', coins:12345, vehicles:['red','turtle'], current:'turtle', chapter1:'done', chapter2:'idle',
  at:'2026-12-01T03:15:00.000Z', standalone:false, missing:[],
};
const ready = { mode:'collect', role:'mom', local:'stored', revision:8, rows:[grandma,mom], canConfirm:true };
const bridge = `
  export async function inspectPair() {
    window.checks++;
    if (window.deferRead) await new Promise(resolve => window.readDone = resolve);
    if (window.offline) throw Error('simulated offline');
    return window.report;
  }
  export async function confirmPair(report, id, password, sources) {
    window.submissions.push([report === window.report, id, password === 'test-pass', sources]);
    if (password !== 'test-pass') throw Error('请核对妈妈的登录密码。');
    await new Promise(resolve => window.submitDone = resolve);
    return { mode:'active', role:'mom', local:'joined', revision:9, rows:report.rows, canConfirm:false };
  }`;
const unexpected = [];
async function openGate({ hold = false, deferRead = false, allowed = true, missingModule = false } = {}) {
  const page = await browser.newPage({ viewport: { width:320, height:640 }, isMobile:true, hasTouch:true, serviceWorkers:'block' });
  page.setDefaultTimeout(4000);
  page.on('pageerror', error => unexpected.push(error.message));
  await page.addInitScript(({ ready, deferRead }) => {
    localStorage.setItem('r5_device', 'mock_device_88');
    Object.assign(window, { report:ready, checks:0, submissions:[], deferRead });
  }, { ready, deferRead });
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const js = body => route.fulfill({ contentType:'text/javascript', body });
    if (url.origin === origin) {
      if (path === '/r5/config.mjs') return js("export const R5_CONFIG={base:'/mock',familyId:'mock',grantTtlSeconds:300};export const learnUrl=()=>'/learn';");
      if (path === '/r5/family-bridge.mjs') return missingModule ? route.abort() : js(bridge);
      if (path === '/mock/v1/child/entry') {
        if (hold) await pending;
        return route.fulfill({ json:{ api:'r5_status', allowed, remaining_seconds:800 } });
      }
      if (path === '/index.html') return route.fulfill({ contentType:'text/html', body:'mock game' });
      if (path === '/gate.html' || /^\/r5\/[\w-]+\.mjs$/.test(path)) {
        return route.fulfill({
          contentType:path.endsWith('.mjs') ? 'text/javascript' : 'text/html',
          body:await readFile(new URL('../docs' + path, import.meta.url)),
        });
      }
      if (path.endsWith('.webmanifest') || path.endsWith('.png') || path.endsWith('.ico')) return route.abort();
    }
    unexpected.push(path);
    return route.abort();
  });
  await page.goto(origin + '/gate.html');
  const panel = page.locator('#family-panel');
  const text = () => panel.innerText();
  const click = name => panel.getByRole('button', { name, exact:true }).click();
  const refresh = async values => {
    await page.evaluate(values => { window.report = values; }, values);
    await click('刷新家庭存档');
    await panel.getByText('刷新家庭存档', { exact:true }).waitFor();
  };
  return { page, panel, text, click, refresh, release };
}

async function noOverflow(panel) {
  const clipped = await panel.evaluate(el => [el, ...el.querySelectorAll('*')]
    .filter(node => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
    .map(node => node.tagName + ':' + node.className));
  assert.deepEqual(clipped, []);
}

try {
  {
    const { page, panel, text, click, refresh, release } = await openGate({ hold:true, deferRead:true });
    await page.waitForFunction(() => window.checks === 1);
    await page.tap('#family-panel-open');
    release();
    await page.waitForSelector('#st-pass.on');
    assert.equal(await page.evaluate(() => window.checks), 1);
    await page.evaluate(() => { window.deferRead = false; window.readDone(); });
    await panel.locator('article').first().waitFor();
    for (const value of ['妈妈','外婆','桌面图标','浏览器窗口','0 金币','12,345 金币','海龟冲浪车','虎啸流星','闪电小摩托','第一章 已通关','第二章 未记录','2026-12-01 10:15']) {
      assert.ok((await text()).includes(value), value);
    }
    await noOverflow(panel);
    if (process.env.PANEL_PNG) await page.screenshot({ path:'tests/panel-view.png' });
    await click('选妈妈的金币');
    assert.match(await text(), /将使用妈妈手机的 0 金币/);
    const password = panel.locator('input[type=password]');
    const submit = panel.getByRole('button', { name:'确认合并并开启同步' });
    assert.equal(await submit.isDisabled(), true);
    await password.fill('cancelled');
    await click('取消，返回对比');
    assert.deepEqual(await page.evaluate(() => window.submissions), []);
    await click('选外婆的金币');
    assert.equal(await password.inputValue(), '');
    await password.fill('wrong');
    await submit.click();
    await panel.getByText('请核对妈妈的登录密码。').waitFor();
    assert.equal(await password.inputValue(), '');
    await password.fill('test-pass');
    await submit.click();
    assert.equal(await submit.isDisabled(), true);
    await page.keyboard.press('Escape');
    assert.equal(await panel.isVisible(), true);
    await page.evaluate(() => { document.querySelector('#family-content form').requestSubmit(); window.submitDone(); });
    await panel.getByText('家庭同步已开启').waitFor();
    assert.deepEqual(await page.evaluate(() => window.submissions), [[true,'b',false,['a','b']],[true,'b',true,['a','b']]]);
    assert.equal(await password.count(), 0);
    assert.ok(await page.evaluate(() => !/test-pass|cancelled|wrong/.test(JSON.stringify([localStorage, sessionStorage, location.href]))));
    await refresh({ ...ready, mode:'active', local:'changed' });
    assert.match(await text(), /已保留这台手机的旧存档/);
    const canPick = () => panel.getByRole('button', { name:/选.*的金币/ }).count();
    assert.equal(await canPick(), 0);
    await refresh({ ...ready, rows:[mom] });
    assert.equal(await canPick(), 0);
    assert.match(await text(), /等待备份/);
    await refresh({ ...ready, rows:[mom,grandma,{ ...mom, id:'c', standalone:false, vehicles:['x'.repeat(110)], coins:999999999999999 }] });
    assert.equal(await canPick(), 0);
    assert.match(await text(), /有多份备份/);
    await noOverflow(panel);
    assert.equal(await panel.getByText('对比选中的两份').count(),0);
    const multi = { ...ready, rows:[
      { ...mom, mine:true, here:false, id:'c', standalone:false, coins:444 },
      grandma, { ...mom, mine:true, here:true, current:'red', storyOnly:true, vehicles:[], missing:['lrv2.garage.coins','lrv2.garage.current'] }, { ...grandma, id:'d', standalone:true, coins:1510 },
    ] };
    await refresh(multi);
    assert.equal(await panel.getByText('当前窗口',{exact:true}).count(),1);
    assert.match(await text(), /只有剧情记录，按初始车库显示/);
    assert.match(await text(), /金币、当前车/);
    assert.equal(await panel.getByRole('button',{name:'选择妈妈 1'}).count(),0);
    assert.match(await text(), /未选中的窗口保留原备份/);
    const compare = panel.getByRole('button',{name:'对比选中的两份'});
    assert.ok(await compare.isDisabled());
    await click('选择妈妈 2');
    assert.ok(await compare.isDisabled());
    await click('选择外婆 1');
    await click('选择外婆 2');
    await noOverflow(panel);
    await compare.click();
    assert.equal(await panel.locator('article').count(),2);
    assert.ok(!(await text()).includes('12,345 金币'));
    await click('选妈妈的金币');
    assert.match(await text(), /确认后以 0 金币开始/);
    await click('取消，返回对比');
    await click('选外婆的金币');
    assert.match(await text(), /将使用外婆手机的 1,510 金币/);
    await click('取消，返回对比');
    await click('重新选择窗口');
    assert.ok(await compare.isDisabled());
    await click('选择外婆 2');
    await click('选择妈妈 2');
    await compare.click();
    await click('选外婆的金币');
    await password.fill('test-pass');
    await submit.click();
    await page.evaluate(() => window.submitDone());
    await panel.getByText('家庭同步已开启').waitFor();
    assert.deepEqual(await page.evaluate(() => window.submissions.at(-1)), [true,'d',true,['a','d']]);
    await refresh({...multi,canConfirm:false});
    assert.equal(await compare.count(),0);
    await page.setViewportSize({ width:640, height:320 });
    await noOverflow(panel);
    await refresh({ ...ready, canConfirm:false, role:'grandma' });
    assert.equal(await canPick(), 0);
    assert.match(await text(), /请在妈妈手机/);
    await refresh({ ...ready, rows:[mom,{ ...grandma, coins:null }] });
    assert.equal(await canPick(), 0);
    await refresh({ ...ready, mode:'off' });
    assert.equal(await canPick(), 0);
    assert.match(await text(), /尚未开启/);
    await page.evaluate(() => { window.offline = true; });
    await refresh(ready);
    assert.match(await text(), /暂时无法核对/);
    await page.evaluate(() => { window.offline = false; });
    await refresh({ ...ready, local:'empty', rows:[], issue:'<img src="x" onerror="alert(1)">' });
    assert.equal(await panel.locator('img').count(), 0);
    assert.match(await text(), /未找到赛车进度/);
    await refresh(ready);
    await click('选外婆的金币');
    await password.fill('cancelled');
    await noOverflow(panel);
    await page.keyboard.press('Escape');
    assert.equal(await password.count(), 0);
    assert.equal(await page.locator('#pass-count').innerText(), '');
    await page.click('#parent-entry-open');
    assert.equal(await page.locator('#parent-entry-account option').count(), 3);
    await page.click('#parent-entry-cancel');
    await page.click('#btn-enter');
    await page.waitForURL(origin + '/index.html');
    await page.close();
  }
  {
    const { page, click } = await openGate();
    await page.waitForSelector('#st-pass.on');
    await page.tap('#family-panel-open');
    await click('返回通行证');
    await page.waitForTimeout(2150);
    assert.equal(page.url(), origin + '/gate.html');
    await page.close();
  }
  {
    const { page, click, text } = await openGate({ allowed:false, missingModule:true });
    await page.waitForSelector('#st-lock.on');
    await page.tap('#family-panel-open');
    await page.getByText('重新加载').waitFor();
    assert.match(await text(), /暂时无法加载/);
    await click('返回通行证');
    await page.click('#parent-backup-link');
    assert.equal(await page.locator('#parent-backup-status').isVisible(), true);
    await page.close();
  }
  {
    const { page } = await openGate();
    await page.waitForURL(origin + '/index.html');
    await page.close();
  }
  assert.deepEqual(unexpected, []);
  console.log('PASS • 本地家庭存档界面、窄屏与横屏、取消与二次确认、原通行证流程。未访问外部网络。');
} finally {
  await browser.close();
}
