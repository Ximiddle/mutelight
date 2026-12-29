const os = require('os'), fs = require('fs'), path = require('path');
if (process.platform !== 'win32') process.env.XDG_RUNTIME_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ml-'));
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const E = require('../src/effects');
const { Chroma } = require('../src/chroma');
const { Discord } = require('../src/discord');
const { fakeRazer, fakeDiscord, fakeTokens } = require('./mocks');

const until = async (fn, ms = 5000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error('timed out: ' + fn); await new Promise((r) => setTimeout(r, 10)); } };
const cell = (f, key) => f[(E.KEYS[key] >> 8) * E.COLS + (E.KEYS[key] & 255)];
const solid = (color) => ({ type: 'static', colors: [color, '#000000'], speed: 5, direction: 'right', brightness: 100 });

test('stronger states win, and one-key overlays let the rest show through', () => {
  const cfg = E.defaults(), d = { open: true, inVoice: true, muted: true, deafened: false, talking: true };
  assert.deepEqual(E.activeStates(cfg, d), ['idle', 'voice', 'muted']);
  assert.deepEqual(E.activeStates(cfg, { ...d, deafened: true }).at(-1), 'deafened');
  cfg.states.muted.onlyInCall = true;
  assert.deepEqual(E.activeStates(cfg, { ...d, inVoice: false }), ['idle']);
  cfg.states.muted.board = { ...solid('#ffffff'), type: 'below' };
  cfg.states.muted.keys.M = solid('#ff0000');
  const f = E.frame(['idle', 'voice', 'muted'].map((id) => ({ state: cfg.states[id], t: 0 })), 100);
  assert.deepEqual(cell(f, 'M'), [255, 0, 0]);
  assert.deepEqual(cell(f, 'N'), [0x12, 0xd6, 0x5f]);
});

test('every effect gives valid colours at every speed, and blink stays under 3 Hz', () => {
  for (const type in E.TYPES) for (const speed of [1, 5, 10]) for (let t = 0; t < 20; t += 0.37) {
    const s = { board: { ...solid('#ff8800'), type, speed }, keys: {} };
    for (const c of E.frame([{ state: s, t }], 100)) for (const v of c) assert.ok(Number.isInteger(v) && v >= 0 && v <= 255, `${type} ${v}`);
  }
  let flips = 0, last;
  for (let t = 0; t < 10; t += 0.01) { const v = E.effectAt({ ...solid('#ffffff'), type: 'blink', speed: 10 }, t, 0, 0)[0]; if (v && !last) flips++; last = v; }
  assert.ok(flips <= 26, String(flips));
});

test('damaged settings files are repaired', () => {
  assert.deepEqual(E.clean(null), E.defaults());
  const c = E.clean({ brightness: 900, states: { muted: { board: { type: 'constructor' }, keys: { M: solid('#00ff00'), __proto__: 1, nope: solid('#00ff00') } }, idle: { enabled: false } } });
  assert.equal(c.brightness, 100);
  assert.equal(c.states.muted.board.type, 'static');
  assert.deepEqual(Object.keys(c.states.muted.keys), ['M']);
  assert.equal(c.states.idle.enabled, true);
  assert.deepEqual(E.clean(JSON.parse(JSON.stringify(c))), c);
});

test('Razer: sends a full BGR grid, recovers from a dead session, hands back control', async () => {
  const r = await fakeRazer(), c = new Chroma(r.url);
  const f = Array.from({ length: 132 }, () => [255, 128, 1]);
  await c.push(f);
  assert.equal(c.status, 'ready');
  assert.deepEqual(r.log.init.device_supported, ['keyboard']);
  const sent = r.log.frames[0];
  assert.equal(sent.effect, 'CHROMA_CUSTOM');
  assert.equal(sent.param.length, 6);
  assert.ok(sent.param.every((row) => row.length === 22));
  assert.equal(sent.param[0][0], 0x0180ff);
  await c.push(f);
  assert.equal(r.log.frames.length, 1, 'unchanged frame is not resent');
  c.sentAt = 0; r.log.result = 1167; await c.push(f);
  assert.equal(c.status, 'noKeyboard');
  c.sentAt = 0; r.log.result = 5; await c.push(f);
  r.log.result = 0; c.retryAt = 0; await c.push(f);
  assert.equal(r.log.sessions, 2);
  assert.equal(c.status, 'ready');
  c.sentAt = 0; c.push(f); await c.close();
  assert.equal(r.log.closed, 1);
  assert.equal(c.status, 'off');
  r.srv.close(); r.srv.closeAllConnections();
});

test('Discord: signs in, follows mute, deafen, calls and notifications', async () => {
  const t = await fakeTokens();
  let dc = await fakeDiscord(), saved;
  const d = new Discord({ clientId: '12345678901234567', saveToken: (x) => { saved = x; }, tokenUrl: t.url });
  const moments = [];
  d.on('moment', (m) => moments.push(m));
  d.start();
  await until(() => d.status === 'needsLogin');
  assert.equal(dc.log.authorize, null, 'no surprise pop-up');
  await d.authorize();
  assert.equal(d.status, 'ready');
  assert.equal(dc.log.authorize.code_challenge, crypto.createHash('sha256').update(t.log[0].code_verifier).digest('base64url'));
  assert.equal(saved.access, 'good');
  assert.deepEqual(moments, []);

  dc.emit('VOICE_SETTINGS_UPDATE', { mute: true, deaf: false }); await until(() => d.voice.muted);
  dc.emit('VOICE_SETTINGS_UPDATE', { mute: true, deaf: true }); await until(() => d.voice.deafened);
  dc.emit('VOICE_SETTINGS_UPDATE', { mute: false, deaf: false }); await until(() => !d.voice.muted);
  dc.emit('VOICE_CHANNEL_SELECT', { channel_id: 'A' }); await until(() => dc.log.subs.has('SPEAKING_START:A'));
  dc.emit('SPEAKING_START', { user_id: '2' }); dc.emit('SPEAKING_START', { user_id: '1' }); await until(() => d.voice.talking);
  dc.emit('VOICE_STATE_CREATE', { user: { id: '1' }, voice_state: {} });
  dc.emit('VOICE_STATE_CREATE', { user: { id: '2' }, voice_state: {} });
  dc.emit('VOICE_STATE_UPDATE', { user: { id: '1' }, voice_state: { mute: true } }); await until(() => d.voice.muted);
  dc.emit('VOICE_STATE_DELETE', { user: { id: '2' } });
  dc.emit('VOICE_CHANNEL_SELECT', { channel_id: 'B' }); await until(() => dc.log.subs.has('SPEAKING_START:B') && !dc.log.subs.has('SPEAKING_START:A'));
  dc.emit('NOTIFICATION_CREATE', { title: 'x' });
  dc.emit('VOICE_CHANNEL_SELECT', { channel_id: null }); await until(() => !d.voice.inVoice);
  assert.equal(d.voice.muted, false);
  await until(() => moments.length === 5);
  assert.deepEqual(moments, ['youJoin', 'memberJoin', 'memberLeave', 'notification', 'youLeave']);

  // Discord restarts: reconnects with the saved sign-in, already in a call.
  await dc.close(); await until(() => d.status === 'closed');
  dc = await fakeDiscord({ voice: { id: 'C', voice_states: [{ user: { id: '1' }, voice_state: { deaf: true } }] } });
  await until(() => d.status === 'ready', 9000);
  assert.ok(d.voice.inVoice && d.voice.deafened);
  assert.equal(dc.log.authorize, null);
  assert.equal(moments.length, 5, 'no fake join flash on reconnect');
  d.stop(); await dc.close(); t.srv.close();
});

test('Discord: refreshes an old sign-in, drops a revoked one, keeps it when offline', async () => {
  const t = await fakeTokens(), dc = await fakeDiscord();
  const run = async (token, url, want) => {
    let saved = token;
    const d = new Discord({ clientId: '1', token, saveToken: (x) => { saved = x; }, tokenUrl: url });
    d.start(); await until(() => d.status === want && (want !== 'connecting' || d.error)); d.stop(); return saved;
  };
  assert.equal((await run({ access: 'old', refresh: 'r1', expires: 0 }, t.url, 'ready')).refresh, 'r2');
  assert.equal(await run({ access: 'old', refresh: 'revoked', expires: 9e15 }, t.url, 'needsLogin'), null);
  assert.ok(await run({ access: 'old', refresh: 'r1', expires: 0 }, 'http://127.0.0.1:1/', 'connecting'));
  await dc.close(); t.srv.close();
});

test('Discord: a wrong application ID is reported, not retried forever', async () => {
  const dc = await fakeDiscord({ reject: true });
  const d = new Discord({ clientId: '1' });
  d.start(); await until(() => d.status === 'needsId');
  assert.match(d.error, /Invalid Client ID/);
  d.stop(); await dc.close();
});
