// Lighting maths, shared by the app window (preview) and the background engine
// so what you see on screen is what the keyboard gets.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Effects = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const ROWS = 6, COLS = 22;

  // Razer's key positions: high byte = row, low byte = column.
  const KEYS = {
    Esc: 0x001, F1: 0x003, F2: 0x004, F3: 0x005, F4: 0x006, F5: 0x007, F6: 0x008, F7: 0x009, F8: 0x00a,
    F9: 0x00b, F10: 0x00c, F11: 0x00d, F12: 0x00e, PrtSc: 0x00f, ScrLk: 0x010, Pause: 0x011, Logo: 0x014,
    Grave: 0x101, 1: 0x102, 2: 0x103, 3: 0x104, 4: 0x105, 5: 0x106, 6: 0x107, 7: 0x108, 8: 0x109, 9: 0x10a,
    0: 0x10b, Minus: 0x10c, Equals: 0x10d, Backspace: 0x10e, Insert: 0x10f, Home: 0x110, PgUp: 0x111,
    NumLock: 0x112, NumDiv: 0x113, NumMul: 0x114, NumSub: 0x115,
    Tab: 0x201, Q: 0x202, W: 0x203, E: 0x204, R: 0x205, T: 0x206, Y: 0x207, U: 0x208, I: 0x209, O: 0x20a,
    P: 0x20b, LBracket: 0x20c, RBracket: 0x20d, Backslash: 0x20e, Delete: 0x20f, End: 0x210, PgDn: 0x211,
    Num7: 0x212, Num8: 0x213, Num9: 0x214, NumAdd: 0x215,
    Caps: 0x301, A: 0x302, S: 0x303, D: 0x304, F: 0x305, G: 0x306, H: 0x307, J: 0x308, K: 0x309, L: 0x30a,
    Semicolon: 0x30b, Quote: 0x30c, Enter: 0x30e, Num4: 0x312, Num5: 0x313, Num6: 0x314,
    LShift: 0x401, Z: 0x403, X: 0x404, C: 0x405, V: 0x406, B: 0x407, N: 0x408, M: 0x409, Comma: 0x40a,
    Period: 0x40b, Slash: 0x40c, RShift: 0x40e, Up: 0x410, Num1: 0x412, Num2: 0x413, Num3: 0x414, NumEnter: 0x415,
    LCtrl: 0x501, Win: 0x502, LAlt: 0x503, Space: 0x507, RAlt: 0x50b, Fn: 0x50c, Menu: 0x50d, RCtrl: 0x50e,
    Left: 0x50f, Down: 0x510, Right: 0x511, Num0: 0x513, NumDot: 0x514
  };
  const KEY_AT = {};
  for (const id in KEYS) KEY_AT[KEYS[id]] = id;

  // Which settings each effect uses.
  const TYPES = {
    below:     { name: 'Keep current lights' },
    off:       { name: 'Off' },
    static:    { name: 'Static', colors: 1 },
    breathing: { name: 'Breathing', colors: 2, speed: true },
    blink:     { name: 'Blink', colors: 2, speed: true },
    spectrum:  { name: 'Spectrum cycling', speed: true },
    wave:      { name: 'Wave', speed: true, direction: true },
    wheel:     { name: 'Wheel', speed: true, direction: true },
    starlight: { name: 'Starlight', colors: 2, speed: true },
    fire:      { name: 'Fire', speed: true }
  };

  // Lasting states, weakest first. A later active one covers an earlier one.
  const WHILE = [
    { id: 'idle', name: 'Not in a call' },
    { id: 'voice', name: 'In a call' },
    { id: 'talking', name: 'Talking' },
    { id: 'muted', name: 'Muted' },
    { id: 'deafened', name: 'Deafened' },
    { id: 'closed', name: 'Discord closed' }
  ];
  // Short flashes that play over the top.
  const WHEN = [
    { id: 'notification', name: 'Notification' },
    { id: 'youJoin', name: 'You connect' },
    { id: 'youLeave', name: 'You disconnect' },
    { id: 'memberJoin', name: 'Someone joins' },
    { id: 'memberLeave', name: 'Someone leaves' }
  ];

  const fx = (type, c1 = '#ffffff', c2 = '#000000', speed = 5) =>
    ({ type, colors: [c1, c2], speed, direction: 'right', brightness: 100 });

  function defaults() {
    const lasting = (enabled, board) => ({ enabled, board, keys: {} });
    const flash = (enabled, seconds, board) => ({ enabled, seconds, board, keys: {} });
    const voiceOnly = (s) => Object.assign(s, { onlyInCall: false });
    return {
      lighting: true,
      brightness: 100,
      states: {
        idle: lasting(true, { ...fx('static', '#dfe6ff'), brightness: 55 }),
        voice: lasting(true, fx('static', '#12d65f')),
        talking: lasting(false, fx('static', '#b4ff3c')),
        muted: voiceOnly(lasting(true, fx('static', '#ff1414'))),
        deafened: voiceOnly(lasting(true, fx('breathing', '#a01eff', '#ff1414'))),
        closed: lasting(false, fx('off')),
        notification: flash(true, 2, fx('blink', '#3d6bff')),
        youJoin: flash(true, 1, fx('blink', '#12d65f', '#000000', 8)),
        youLeave: flash(true, 1, fx('blink', '#ff7a00', '#000000', 8)),
        memberJoin: flash(false, 1, fx('blink', '#00d5ff')),
        memberLeave: flash(false, 1, fx('blink', '#ff4fa0'))
      }
    };
  }

  const num = (v, lo, hi, dflt) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);
  const hex = (v, dflt) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : dflt);

  function cleanEffect(e, d) {
    if (!e || !Object.hasOwn(TYPES, e.type)) return d;
    const c = Array.isArray(e.colors) ? e.colors : [];
    return {
      type: e.type,
      colors: [hex(c[0], '#ffffff'), hex(c[1], '#000000')],
      speed: num(e.speed, 1, 10, 5),
      direction: e.direction === 'left' ? 'left' : 'right',
      brightness: num(e.brightness, 0, 100, 100)
    };
  }

  // Accepts anything (old file, damaged file) and returns a complete config.
  function clean(raw) {
    const out = defaults();
    if (!raw || typeof raw !== 'object') return out;
    if (typeof raw.lighting === 'boolean') out.lighting = raw.lighting;
    out.brightness = num(raw.brightness, 0, 100, 100);
    for (const id in out.states) {
      const s = raw.states && raw.states[id], o = out.states[id];
      if (!s || typeof s !== 'object') continue;
      if (typeof s.enabled === 'boolean' && id !== 'idle') o.enabled = s.enabled;
      if ('seconds' in o) o.seconds = num(s.seconds, 0.5, 10, o.seconds);
      if ('onlyInCall' in o) o.onlyInCall = s.onlyInCall === true;
      o.board = cleanEffect(s.board, o.board);
      for (const k in (s.keys || {})) {
        const e = Object.hasOwn(KEYS, k) && cleanEffect(s.keys[k], null);
        if (e) o.keys[k] = e;
      }
    }
    return out;
  }

  const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const mix = (a, b, k) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k);
  const mod = (n, m) => ((n % m) + m) % m;
  function hue(h) {
    h = mod(h, 1) * 6;
    const f = (n) => { const k = mod(n + h, 6); return 255 * (1 - Math.max(0, Math.min(1, Math.min(k, 4 - k)))); };
    return [f(5), f(3), f(1)];
  }
  const rand = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

  // Colour of one cell. t is seconds since the state began.
  function effectAt(e, t, row, col) {
    const sp = e.speed, dir = e.direction === 'left' ? 1 : -1;
    let c;
    switch (e.type) {
      case 'static': c = rgb(e.colors[0]); break;
      case 'breathing': {
        const p = t * (0.08 + sp * 0.06);
        c = mix(rgb(e.colors[1]), rgb(e.colors[0]), 0.5 + 0.5 * Math.cos(p * Math.PI * 2)); break;
      }
      case 'blink': { // tops out at 2.5 flashes a second, under the seizure-risk limit of 3
        const p = mod(t * (0.25 + sp * 0.225), 1);
        c = rgb(e.colors[p < 0.5 ? 0 : 1]); break;
      }
      case 'spectrum': c = hue(t * sp * 0.02); break;
      case 'wave': c = hue(col / COLS + dir * t * sp * 0.06); break;
      case 'wheel': c = hue(Math.atan2((row - 2.5) * 1.6, col - 10.5) / (Math.PI * 2) + dir * t * sp * 0.05); break;
      case 'starlight': {
        const seed = row * COLS + col, p = t * (0.1 + sp * 0.08) + rand(seed), n = Math.floor(p);
        const lit = rand(seed * 3.7 + n * 17.3) > 0.62 ? Math.sin((p - n) * Math.PI) : 0;
        c = mix(rgb(e.colors[1]), rgb(e.colors[0]), lit); break;
      }
      case 'fire': {
        const p = t * (1 + sp * 0.8), n = Math.floor(p), k = p - n;
        const flick = rand(col * 9.1 + row * 2.3 + n) * (1 - k) + rand(col * 9.1 + row * 2.3 + n + 1) * k;
        const heat = Math.max(0, Math.min(1, (row + 1) / ROWS * 0.75 + flick * 0.55 - 0.15));
        c = [255 * Math.min(1, heat * 1.6), 170 * heat * heat, 12 * heat * heat]; break;
      }
      default: c = [0, 0, 0];
    }
    return c.map((v) => v * e.brightness / 100);
  }

  // layers: [{ state, t }] weakest first. Returns 132 [r,g,b] cells.
  function frame(layers, brightness) {
    const out = new Array(ROWS * COLS);
    for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) {
      const id = KEY_AT[(row << 8) | col];
      let c = [0, 0, 0];
      for (let i = layers.length - 1; i >= 0; i--) {
        const { state, t } = layers[i];
        const e = (id && state.keys[id]) || state.board;
        if (e.type === 'below') continue;
        c = effectAt(e, t, row, col); break;
      }
      out[row * COLS + col] = c.map((v) => Math.round(v * brightness / 100));
    }
    return out;
  }

  // Which lasting states apply right now, weakest first.
  function activeStates(cfg, d) {
    const on = {
      idle: true,
      voice: d.open && d.inVoice,
      talking: d.open && d.inVoice && d.talking && !d.muted && !d.deafened,
      muted: d.open && d.muted && (d.inVoice || !cfg.states.muted.onlyInCall),
      deafened: d.open && d.deafened && (d.inVoice || !cfg.states.deafened.onlyInCall),
      closed: !d.open
    };
    return WHILE.map((s) => s.id).filter((id) => on[id] && cfg.states[id].enabled);
  }

  return { ROWS, COLS, KEYS, TYPES, WHILE, WHEN, defaults, clean, frame, activeStates, effectAt };
});
