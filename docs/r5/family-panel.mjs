// 盘点只使用 bridge 返回的摘要。整个页面不缓存密码，也不自行拼接或修改赛车存档。
import { inspectPair, confirmPair } from './family-bridge.mjs';

const names = { mom: '妈妈', grandma: '外婆' };
const vehicles = new Map(Object.entries({
  red: '红色赛车', turtle: '海龟冲浪车', moto: '闪电小摩托', scholar: '学习奖励车',
  'bubble-rescue': '泡泡消防车', 'tiger-kart': '虎啸流星', 'monster-truck': '雷霆巨兽',
  frag_common: '雷霆破晓', frag_rare: '秋名疾影', frag_car_common_01:'雷霆破晓', frag_car_rare_01:'秋名疾影',
  'birthday-star-6': '六星闪耀', 'six-star-supercar-2026': '六星闪耀',
}));
const car = id => vehicles.get(id) || id || '未记录';
const chapter = state => ({ done:'已通关', playing:'进行中', idle:'未开始' })[state] || '未记录';
const hasBalance = row => Number.isSafeInteger(row.coins) && row.coins >= 0;
const balance = row => hasBalance(row) ? row.coins.toLocaleString('zh-CN') + ' 金币' : '余额未知';
const windowHint = '请用孩子原来玩赛车的窗口打开通行证。平时点桌面图标就从图标进入，在浏览器里玩就用原来的浏览器。';
const mergeRule = '金币和当前车使用选中的一份，余额不相加。两边的车库和通关记录合并，碎片、碎片车和生日车以云端为准。';
const keepBackups = '妈妈和外婆的原始存档都会保留备份。';
const syncHint = '换手机前，请先联网结束上一局，再在另一台手机上重新进入赛车。';

function stamp(at) {
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return '时间未知';
  return new Date(ms + 8 * 3600000).toISOString().slice(0,16).replace('T',' ');
}

function fieldName(key) {
  const field = String(key).split('.').pop();
  return ({
    coins:'金币', owned:'车库', vehicles:'车辆', current:'当前车', chapter1:'第一章', chapter2:'第二章',
    claims:'领取记录', tx:'交易记录', achievements:'成就', fragments:'碎片', items:'道具',
    story:'剧情奖励', study:'学习奖励', 'reward-ledger':'奖励记录', driverSkin:'车手', vehicle:'选车', meta:'版本信息',
  })[field] || field;
}

function node(tag, text, css) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (css) el.className = css;
  return el;
}

function button(text, onClick, primary = false) {
  const el = node('button', text, primary ? 'family-primary' : '');
  el.type = 'button';
  el.addEventListener('click', onClick);
  return el;
}

function note(title, detail, tone = '') {
  const box = node('section', '', 'family-note ' + tone);
  box.setAttribute('role', 'status');
  box.append(node('h3', title), node('p', detail));
  return box;
}

function card(role, row, choose) {
  const box = node('article');
  box.append(node('h3', names[role] + '的手机'));
  if (!row) {
    box.append(node('p', '等待备份', 'family-detail'));
    return box;
  }
  const source = row.standalone === true ? '桌面图标' : row.standalone === false ? '浏览器窗口' : '窗口未知';
  box.append(node('p', source, 'family-detail'), node('p', balance(row), 'family-balance'));
  const details = node('dl');
  const unlocked = Array.isArray(row.vehicles) ? [...new Set(row.vehicles)] : [];
  const fields = [
    ['当前车', car(row.current)],
    ['已解锁车辆' + (unlocked.length ? ' · ' + unlocked.length + ' 辆' : ''), unlocked.map(car).join('、') || '未记录'],
    ['剧情进度', '第一章 ' + chapter(row.chapter1)],
    ['', '第二章 ' + chapter(row.chapter2)],
    ['备份时间（北京）', stamp(row.at)],
  ];
  if (row.missing?.length) fields.push(['缺少记录', row.missing.map(fieldName).join('、')]);
  for (const [label, value] of fields) {
    if (label) details.append(node('dt', label));
    details.append(node('dd', value));
  }
  box.append(details);
  if (choose) box.append(button('选' + names[role] + '的金币', () => choose(row), true));
  return box;
}

export function createFamilyPanel(dialog) {
  const content = dialog.querySelector('#family-content');
  const close = dialog.querySelector('#family-close');
  let inspecting = null;
  let submitting = false;

  function reset() {
    const input = content.querySelector('input');
    if (input) input.value = '';
    content.replaceChildren();
    dialog.scrollTop = 0;
  }

  function showReport(report, selected) {
    reset();
    const { mode, local, issue } = report;
    const rows = report.rows || [];
    const pairs = ['mom','grandma'].map(role => rows.filter(row => row.role === role));
    const duplicate = pairs.some(group => group.length > 1);
    const ready = rows.length === 2 && pairs.every(group => group.length === 1) &&
      rows.every(row => row.id && hasBalance(row)) && rows[0].id !== rows[1].id;
    const canChoose = mode === 'collect' && ready && report.role === 'mom' && report.canConfirm === true;
    if (mode === 'off') {
      content.append(note('家庭同步尚未开启', '本次没有备份或合并存档。'));
    } else if (mode === 'active') {
      if (local === 'changed') {
        content.append(note('已保留这台手机的旧存档', '这份进度有变化，请先让家长核对。不要清理浏览器数据或删除桌面图标。', 'family-warn'));
      } else if (local === 'error') {
        content.append(note('本机进度尚未核对', '请保留原来的游戏窗口，稍后刷新。', 'family-warn'));
      } else if (selected) {
        content.append(note('家庭同步已开启', '已选用' + names[selected.role] + '手机的 ' + balance(selected) + '，当前车为' + car(selected.current) + '。' + keepBackups, 'family-ready'));
      } else {
        content.append(note('家庭同步已开启', local === 'joined' ? '这个窗口已接入家庭存档。' : '请从原来的游戏窗口联网进入赛车，读取家庭进度。', 'family-ready'));
      }
      const cloud = report.save;
      if (cloud && hasBalance({coins:cloud.coins_balance})) {
        content.append(node('p', '云端余额 ' + balance({coins:cloud.coins_balance}) + ' · 当前车 ' + car(cloud.current_vehicle), 'family-detail'));
      }
      content.append(node('p', syncHint));
    } else if (mode === 'collect') {
      const here = names[report.role] ? names[report.role] + '手机' : '本机';
      const status = {
        stored: here + '已备份', empty: '这个窗口未找到赛车进度', changed: '本机进度有变化，请核对',
        error: '本机备份未完成', other: '请用妈妈和外婆的手机备份',
      };
      const title = duplicate ? '同一位家长有多份备份' : (status[local] || '核对两台手机的进度');
      let hint = windowHint + ' 两台都备份后，点下方刷新。';
      if (duplicate) hint = '已暂停合并，不会自动选取。' + windowHint + ' 刷新后仍有多份，请先核对来源。';
      else if (canChoose) hint = '两份备份已到齐。请先在两台手机上结束游戏并刷新备份，再选择要保留的金币余额。';
      else if (ready && report.role !== 'mom') hint = '两份备份已到齐。请在妈妈手机上打开家庭存档并刷新，完成确认。';
      else if (ready) hint = '暂时无法合并。' + windowHint + ' 核对后再刷新。';
      content.append(note(title, hint, duplicate || local === 'error' ? 'family-warn' : ''));
    } else {
      content.append(note('暂时无法核对家庭存档', '请检查网络，再点下方刷新。', 'family-warn'));
    }
    if (issue) content.append(node('p', issue, 'family-note family-warn'));
    if (mode === 'collect' || (mode === 'active' && rows.length)) {
      if (mode === 'active') content.append(node('h3', '首次备份记录（非实时余额）'));
      const grid = node('div', '', 'family-grid');
      for (const [index, role] of ['mom','grandma'].entries()) {
        const list = pairs[index];
        if (!list.length) grid.append(card(role));
        for (const row of list) grid.append(card(role, row, canChoose ? chosen => confirmView(report, chosen) : null));
      }
      content.append(grid);
      if (mode === 'collect') content.append(node('p', mergeRule + keepBackups, 'family-detail'));
    }
    content.append(button('刷新家庭存档', refresh));
  }

  function confirmView(report, chosen) {
    reset();
    const form = node('form');
    form.autocomplete = 'off';
    const label = node('label', '妈妈账号的登录密码');
    const password = node('input');
    password.type = 'password';
    password.autocomplete = 'off';
    password.maxLength = 200;
    password.required = true;
    label.append(password);
    const feedback = node('p');
    feedback.setAttribute('role', 'alert');
    const submit = node('button', '确认合并并开启同步', 'family-primary');
    submit.type = 'submit';
    submit.disabled = true;
    password.addEventListener('input', () => { submit.disabled = submitting || !password.value; });
    const cancel = button('取消，返回对比', () => showReport(report));
    form.append(node('h3', '请妈妈再次确认'), node('p', mergeRule + keepBackups), node('p', syncHint, 'family-detail'), label, feedback, submit, cancel);
    const source = (chosen.standalone ? '桌面图标' : '浏览器窗口') + ' · ' + stamp(chosen.at);
    content.append(note('将使用' + names[chosen.role] + '手机的 ' + balance(chosen), '当前车为' + car(chosen.current) + '。' + source), form);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submitting || !password.value || !form.isConnected) return;
      submitting = close.disabled = password.disabled = submit.disabled = cancel.disabled = true;
      feedback.textContent = '正在核验并合并，请稍候…';
      try {
        const request = confirmPair(report, chosen.id, password.value);
        password.value = '';
        const next = await request;
        if (next?.mode !== 'active') throw new Error('未能确认合并结果，请返回对比并刷新。');
        if (dialog.hasAttribute('open')) showReport(next, chosen);
      } catch (error) {
        // 从页面缓存恢复时，原表单可能已被清除。
        if (!form.isConnected && dialog.hasAttribute('open')) showReport({mode:'offline'});
        else feedback.textContent = error?.message || '确认未完成，请返回对比并刷新。';
      } finally {
        password.value = '';
        submitting = close.disabled = password.disabled = cancel.disabled = false;
      }
    });
    // 键盘不自动弹出，先让家长看清余额和合并规则。
    close.focus({ preventScroll:true });
  }

  function refresh() {
    if (submitting) return;
    if (dialog.hasAttribute('open')) {
      reset();
      content.append(note('正在核对家庭存档…', '请稍候。'));
    }
    // 开页后台盘点与点击入口共享同一请求。模式关闭时由 bridge 跳过上传。
    if (!inspecting) {
      inspecting = Promise.resolve().then(inspectPair).then(report => {
        if (dialog.hasAttribute('open')) showReport(report);
      }).catch(() => {
        if (dialog.hasAttribute('open')) showReport({ mode:'offline' });
      }).finally(() => { inspecting = null; });
    }
    return inspecting;
  }

  return { refresh, reset, get submitting() { return submitting; } };
}
