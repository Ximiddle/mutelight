/* global Effects */
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const { KEYS, TYPES, WHILE, WHEN, COLS } = Effects;
const ALL = [...WHILE, ...WHEN];

// Key layout: [id, legend, width] or a number for a gap, in key units.
const LAYOUT = [
  [0, [['Esc'], 1, ...['F1', 'F2', 'F3', 'F4'].map((k) => [k]), .5, ...['F5', 'F6', 'F7', 'F8'].map((k) => [k]), .5,
    ...['F9', 'F10', 'F11', 'F12'].map((k) => [k]), .25, ['PrtSc'], ['ScrLk'], ['Pause']]],
  [1.25, [['Grave', '`'], ...'1234567890'.split('').map((k) => [k]), ['Minus', '-'], ['Equals', '='], ['Backspace', 'Bksp', 2], .25,
    ['Insert', 'Ins'], ['Home'], ['PgUp'], .25, ['NumLock', 'Num'], ['NumDiv', '/'], ['NumMul', '*'], ['NumSub', '-']]],
  [2.25, [['Tab', 'Tab', 1.5], ...'QWERTYUIOP'.split('').map((k) => [k]), ['LBracket', '['], ['RBracket', ']'], ['Backslash', '\\', 1.5], .25,
    ['Delete', 'Del'], ['End'], ['PgDn'], .25, ['Num7', '7'], ['Num8', '8'], ['Num9', '9'], ['NumAdd', '+', 1, 2]]],
  [3.25, [['Caps', 'Caps', 1.75], ...'ASDFGHJKL'.split('').map((k) => [k]), ['Semicolon', ';'], ['Quote', "'"], ['Enter', 'Enter', 2.25], 3.5,
    ['Num4', '4'], ['Num5', '5'], ['Num6', '6']]],
  [4.25, [['LShift', 'Shift', 2.25], ...'ZXCVBNM'.split('').map((k) => [k]), ['Comma', ','], ['Period', '.'], ['Slash', '/'], ['RShift', 'Shift', 2.75], 1.25,
    ['Up', '↑'], 1.25, ['Num1', '1'], ['Num2', '2'], ['Num3', '3'], ['NumEnter', 'Ent', 1, 2]]],
  [5.25, [['LCtrl', 'Ctrl', 1.25], ['Win', 'Win', 1.25], ['LAlt', 'Alt', 1.25], ['Space', '', 6.25], ['RAlt', 'Alt', 1.25], ['Fn', 'Fn', 1.25],
    ['Menu', 'Menu', 1.25], ['RCtrl', 'Ctrl', 1.25], .25, ['Left', '←'], ['Down', '↓'], ['Right', '→'], .25, ['Num0', '0', 2], ['NumDot', '.']]]
];
const PICKS = {
  Letters: 'QWERTYUIOPASDFGHJKLZXCVBNM'.split(''),
  WASD: ['W', 'A', 'S', 'D'],
  Numbers: '1234567890'.split(''),
  'F keys': Array.from({ length: 12 }, (_, i) => 'F' + (i + 1)),
  Arrows: ['Up', 'Left', 'Down', 'Right'],
  Numpad: Object.keys(KEYS).filter((k) => k.startsWith('Num')),
  Logo: ['Logo']
};
const PRESETS = ['#ffffff', '#ff1414', '#ff7a00', '#ffd400', '#12d65f', '#00d5ff', '#3d6bff', '#a01eff', '#ff4fa0'];

let config, status, current = 'muted', selected = new Set(), shownAt = performance.now();
const keyEls = {};
const state = () => config.states[current];

/* ---------- keyboard ---------- */
function buildBoard() {
  const W = 23.1, H = 6.95, pad = .3;
  const place = (id, legend, x, y, w, h) => {
    const cap = el('span', { textContent: legend });
    const b = el('button', { type: 'button', className: 'key' + (legend.length > 1 ? ' small' : '') }, cap);
    b.dataset.key = id;
    b.setAttribute('aria-label', id);
    Object.assign(b.style, {
      left: (x + pad + .02) / W * 100 + '%', top: (y + pad + .02) / H * 100 + '%',
      width: (w - .04) / W * 100 + '%', height: (h - .04) / H * 100 + '%'
    });
    keyEls[id] = b;
    $('board').append(b);
  };
  for (const [y, items] of LAYOUT) {
    let x = 0;
    for (const it of items) {
      if (typeof it === 'number') { x += it; continue; }
      const [id, legend = id, w = 1, h = 1] = it;
      place(id, legend, x, y, w, h);
      x += w;
    }
  }
  place('Logo', 'Logo', 18.5, 0, 4, .8);

  for (const name in PICKS) {
    $('picks').append(el('button', { type: 'button', textContent: name, onclick: (e) => {
      if (!e.shiftKey && !e.ctrlKey) selected.clear();
      PICKS[name].forEach((k) => selected.add(k));
      render();
    } }));
  }
  $('picks').append(el('button', { type: 'button', textContent: 'Whole keyboard', onclick: () => { selected.clear(); render(); } }));
}

function wireSelection() {
  const board = $('board'), box = $('marquee');
  let start = null, base = null, moved = false;
  board.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    start = { x: e.clientX, y: e.clientY, key: e.target.dataset.key };
    base = e.shiftKey || e.ctrlKey ? new Set(selected) : new Set();
    moved = false;
    board.setPointerCapture(e.pointerId);
  });
  board.addEventListener('pointermove', (e) => {
    if (!start) return;
    if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
    moved = true;
    const r = board.getBoundingClientRect();
    const l = Math.max(r.left, Math.min(start.x, e.clientX)), t = Math.max(r.top, Math.min(start.y, e.clientY));
    const rt = Math.min(r.right, Math.max(start.x, e.clientX)), b = Math.min(r.bottom, Math.max(start.y, e.clientY));
    Object.assign(box.style, { left: l - r.left + 'px', top: t - r.top + 'px', width: rt - l + 'px', height: b - t + 'px' });
    box.hidden = false;
    selected = new Set(base);
    for (const id in keyEls) {
      const k = keyEls[id].getBoundingClientRect();
      if (k.left < rt && k.right > l && k.top < b && k.bottom > t) selected.add(id);
    }
    paintSelection();
  });
  const end = (e) => {
    if (!start) return;
    if (!moved && e.type === 'pointerup') toggle(start.key, e.shiftKey || e.ctrlKey);
    start = null;
    box.hidden = true;
    render();
  };
  board.addEventListener('pointerup', end);
  board.addEventListener('pointercancel', end);
  // Keyboard users: Enter or Space on a focused key.
  board.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.key) {
      e.preventDefault();
      toggle(e.target.dataset.key, true);
      render();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('setup').open && selected.size) { selected.clear(); render(); }
  });
}
function toggle(key, add) {
  const only = selected.size === 1 && selected.has(key);
  if (!add) { selected.clear(); if (key && !only) selected.add(key); }
  else if (key) selected.has(key) ? selected.delete(key) : selected.add(key);
}
function paintSelection() {
  for (const id in keyEls) {
    keyEls[id].classList.toggle('sel', selected.has(id));
    keyEls[id].setAttribute('aria-pressed', selected.has(id));
    keyEls[id].classList.toggle('own', id in state().keys);
  }
}

/* ---------- live preview ---------- */
function previewLayers() {
  const t = (performance.now() - shownAt) / 1000;
  const under = current === 'idle' || current === 'closed' ? [] : ['idle'];
  if (under.length && current !== 'voice' && config.states.voice.enabled) under.push('voice');
  return [...under, current].map((id) => ({ state: config.states[id], t }));
}
let lastDraw = 0;
function draw(now) {
  requestAnimationFrame(draw);
  if (now - lastDraw < 33) return;
  lastDraw = now;
  const cells = Effects.frame(previewLayers(), config.lighting ? config.brightness : 0);
  for (const id in keyEls) {
    const c = cells[(KEYS[id] >> 8) * COLS + (KEYS[id] & 255)], css = c.join();
    const k = keyEls[id];
    if (k.lit === css) continue;
    k.lit = css;
    // Unlit legends stay faintly readable on screen.
    k.style.setProperty('--lit', c.map((v) => Math.round(82 + v * 0.68)).join());
    k.style.setProperty('--glow', c.map((v) => Math.round(24 + v * 0.72)).join());
  }
}

/* ---------- state list ---------- */
function chipColor(e) {
  if (e.type === 'off') return '#000';
  if (e.type === 'below') return 'repeating-linear-gradient(135deg,#6b7282 0 2px,#262a33 2px 5px)';
  if (e.type === 'fire') return 'linear-gradient(#ffb300,#ff2a00)';
  if (!TYPES[e.type].colors) return 'conic-gradient(red,#ff0,#0f0,#0ff,#00f,#f0f,red)';
  return e.colors[0];
}
function buildStates() {
  const nav = $('states');
  const group = (title, list) => {
    nav.append(el('h2', { textContent: title }));
    for (const s of list) {
      const name = el('button', { type: 'button', onclick: () => select(s.id) }, el('i', { className: 'chip' }), s.name);
      const row = el('div', { className: 'state' }, name);
      row.dataset.id = s.id;
      if (s.id !== 'idle') {
        const sw = el('input', { type: 'checkbox', onchange: () => { config.states[s.id].enabled = sw.checked; save(); render(); } });
        sw.setAttribute('role', 'switch');
        sw.setAttribute('aria-label', `Use lighting for ${s.name}`);
        row.append(sw);
      }
      nav.append(row);
    }
  };
  group('While', WHILE);
  group('When', WHEN);
}
function select(id) { current = id; selected.clear(); shownAt = performance.now(); render(); }
function renderStates() {
  for (const row of document.querySelectorAll('.state')) {
    const id = row.dataset.id, s = config.states[id];
    row.classList.toggle('sel', id === current);
    row.classList.toggle('off', !s.enabled);
    row.classList.toggle('now', status.now === id && config.lighting);
    row.querySelector('.chip').style.background = chipColor(s.board);
    if (row.children[1]) row.children[1].checked = s.enabled;
  }
}

/* ---------- editor ---------- */
const INHERIT = { type: 'inherit', colors: ['#ffffff', '#000000'], speed: 5, direction: 'right', brightness: 100 };
const editing = () => {
  if (!selected.size) return state().board;
  const own = [...selected].map((k) => state().keys[k]).find(Boolean);
  return own || INHERIT;
};
// Applies a change to the whole keyboard, or to every selected key.
function change(patch) {
  const from = editing();
  const next = { ...structuredClone(from === INHERIT ? state().board : from), ...patch };
  if (!selected.size) state().board = next;
  else for (const k of selected) state().keys[k] = structuredClone(next);
  save(true);
}
const save = (show) => window.app.save(config, show ? current : null);

function render() {
  const s = state(), info = ALL.find((x) => x.id === current), e = editing();
  renderStates();
  paintSelection();
  $('title').textContent = info.name;
  $('secondsWrap').hidden = !('seconds' in s);
  $('seconds').value = s.seconds ?? 1;
  $('inCallWrap').hidden = !('onlyInCall' in s);
  $('inCall').checked = !!s.onlyInCall;
  $('lighting').checked = config.lighting;
  $('show').disabled = !config.lighting;
  $('target').textContent = !selected.size ? 'Whole keyboard' : selected.size === 1 ? `${[...selected][0]} key` : `${selected.size} keys`;
  $('clearKeys').hidden = ![...selected].some((k) => k in s.keys);

  $('types').replaceChildren(...Object.keys(TYPES).filter((t) => t !== 'below' || current !== 'idle').map((t) => {
    const b = el('button', { type: 'button', textContent: TYPES[t].name, onclick: () => { change({ type: t }); render(); } });
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', e.type === t);
    return b;
  }));
  renderOptions(e);
}

function renderOptions(e) {
  const t = TYPES[e.type], out = [];
  if (!t) {
    out.push(el('p', { className: 'opt', textContent: 'These keys match the rest of the keyboard. Pick an effect to change them.' }));
    return $('options').replaceChildren(...out);
  }
  const setColor = (i, v) => { const c = [...editing().colors]; c[i] = v; change({ colors: c }); renderStates(); paintSelection(); };
  for (let i = 0; i < (t.colors || 0); i++) {
    const pick = el('input', { type: 'color', value: e.colors[i], ariaLabel: `Color ${i + 1}` });
    const hex = el('input', { className: 'hex', value: e.colors[i], maxLength: 7, spellcheck: false, ariaLabel: `Color ${i + 1} hex code` });
    pick.oninput = () => { hex.value = pick.value; setColor(i, pick.value); };
    hex.onchange = () => {
      const v = '#' + hex.value.trim().replace(/^#/, '').toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(v)) { hex.value = pick.value = v; setColor(i, v); } else hex.value = pick.value;
    };
    const presets = el('div', { className: 'presets' }, ...(i ? ['#000000', ...PRESETS] : PRESETS).map((c) => {
      const b = el('button', { type: 'button', ariaLabel: c, onclick: () => { hex.value = pick.value = c; setColor(i, c); } });
      b.style.background = c;
      return b;
    }));
    out.push(el('div', { className: 'opt' }, t.colors > 1 ? (i ? 'Then' : 'Color') : 'Color', pick, hex, presets));
  }
  const slider = (label, key, min, max) => {
    const r = el('input', { type: 'range', min, max, value: e[key], oninput: () => change({ [key]: +r.value }) });
    return el('label', { className: 'opt' }, label, r);
  };
  if (t.speed) out.push(slider('Speed', 'speed', 1, 10));
  if (t.direction) {
    const wheel = e.type === 'wheel';
    const seg = el('div', { className: 'seg' }, ...['left', 'right'].map((d) => {
      const b = el('button', { type: 'button', textContent: wheel ? (d === 'left' ? 'Counterclockwise' : 'Clockwise') : (d === 'left' ? 'Left' : 'Right'),
        onclick: () => { change({ direction: d }); render(); } });
      b.setAttribute('aria-pressed', e.direction === d);
      return b;
    }));
    out.push(el('div', { className: 'opt' }, 'Direction', seg));
  }
  if (!['off', 'below'].includes(e.type)) out.push(slider('Brightness', 'brightness', 0, 100));
  $('options').replaceChildren(...out);
}

/* ---------- setup and status ---------- */
const KEYBOARD = {
  starting: ['Looking for Razer Synapse…'],
  ready: ['Mutelight is controlling the lights. If they don’t change, open Razer’s Chroma app and turn on Chroma Apps.'],
  noKeyboard: ['Razer is running but can’t find a lit keyboard. Plug it in and it will connect by itself.'],
  missing: ['Razer’s Chroma app isn’t installed. Install it from Razer and Mutelight will connect by itself.', 'Get Chroma app'],
  stopped: ['Razer’s lighting service isn’t answering. Restarting it needs a Windows permission prompt.', 'Restart service'],
  off: ['Lighting is off. Razer is controlling the keyboard.']
};
let changingId = false;
function renderStatus() {
  const d = status.discord, kb = KEYBOARD[status.keyboard] || KEYBOARD.starting;
  const kbOk = status.keyboard === 'ready' || status.keyboard === 'off', dcOk = d.status === 'ready';
  $('kbDot').className = kbOk ? 'ok' : '';
  $('kbText').textContent = kb[0];
  $('kbFix').hidden = !kb[1];
  $('kbFix').textContent = kb[1] || '';
  $('dcDot').className = dcOk ? 'ok' : '';
  const text = {
    closed: 'Open the Discord app and Mutelight will find it.',
    needsId: 'Paste the application ID you were given.',
    needsLogin: 'Click Connect, then choose Authorize in the Discord window that pops up.',
    authorizing: 'Waiting for you to choose Authorize in Discord.',
    connecting: 'Connecting…',
    ready: `Connected as ${d.user ? d.user.name : 'you'}.`
  }[d.status];
  $('dcText').textContent = d.error || text;
  $('dcFix').hidden = d.status !== 'needsLogin';
  $('idForm').hidden = !(changingId || d.status === 'needsId');
  $('changeId').hidden = !$('idForm').hidden;
  $('startup').checked = status.startup;

  const where = d.deafened ? 'deafened' : d.muted ? 'muted' : 'mic on';
  const line = !config.lighting ? 'Lighting is off'
    : !kbOk ? 'Keyboard not connected'
      : d.status === 'closed' ? 'Discord isn’t running'
        : !dcOk ? 'Discord not connected'
          : d.inVoice ? `In a call, ${where}` : `Not in a call, ${where}`;
  $('health').querySelector('i').className = kbOk && dcOk ? 'ok' : '';
  $('health').querySelector('span').textContent = line;
  renderStates();
}

async function init() {
  const data = await window.app.load();
  config = data.config;
  status = data.status;
  buildBoard();
  wireSelection();
  buildStates();
  render();
  renderStatus();
  requestAnimationFrame(draw);

  window.app.onStatus((s) => { status = s; renderStatus(); });
  window.app.onConfig((c) => { config = c; render(); renderStatus(); });
  $('lighting').onchange = () => { config.lighting = $('lighting').checked; save(); render(); renderStatus(); };
  $('seconds').onchange = () => { state().seconds = Math.min(10, Math.max(.5, +$('seconds').value || 1)); save(); render(); };
  $('inCall').onchange = () => { state().onlyInCall = $('inCall').checked; save(); };
  $('show').onclick = () => { shownAt = performance.now(); window.app.preview(current); };
  $('reset').onclick = () => { config.states[current] = Effects.defaults().states[current]; selected.clear(); save(true); render(); };
  $('clearKeys').onclick = () => { for (const k of selected) delete state().keys[k]; save(true); render(); };

  $('health').onclick = () => $('setup').showModal();
  $('done').onclick = () => $('setup').close();
  $('setup').onclose = () => { changingId = false; renderStatus(); };
  $('brightness').value = config.brightness;
  $('brightness').oninput = () => { config.brightness = +$('brightness').value; save(); };
  $('startup').onchange = () => window.app.setStartup($('startup').checked);
  $('dcFix').onclick = () => window.app.connectDiscord();
  $('changeId').onclick = () => { changingId = true; $('clientId').value = status.clientId; renderStatus(); $('clientId').focus(); };
  $('idForm').onsubmit = async (e) => {
    e.preventDefault();
    if (await window.app.setClientId($('clientId').value)) { changingId = false; renderStatus(); }
    else $('dcText').textContent = 'That isn’t an application ID. It’s a number about 19 digits long.';
  };
  $('kbFix').onclick = async () => {
    if (status.keyboard === 'missing') return window.app.openRazerHelp();
    $('kbFix').disabled = true;
    await window.app.repairRazer();
    $('kbFix').disabled = false;
  };
  if (data.firstRun || status.discord.status === 'needsId' || status.discord.status === 'needsLogin') $('setup').showModal();
}
init();
