// Talks to the Discord desktop app on this PC through its local pipe (Discord RPC).
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const SCOPES = ['identify', 'rpc', 'rpc.voice.read', 'rpc.notifications.read'];
const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };
const b64url = (b) => b.toString('base64url');

function pipePath(n) {
  if (process.platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${n}`;
  return path.join(process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || '/tmp', `discord-ipc-${n}`);
}

class RpcError extends Error {
  constructor(data) { super((data && data.message) || 'Discord error'); this.code = data && data.code; }
}

class Discord extends EventEmitter {
  constructor({ clientId, token, saveToken, tokenUrl }) {
    super();
    this.clientId = clientId || '';
    this.token = token || null; // { access, refresh, expires }
    this.saveToken = saveToken || (() => {});
    this.tokenUrl = tokenUrl || 'https://discord.com/api/oauth2/token';
    this.sock = null;
    this.pending = new Map();
    this.timer = null;
    this.stopped = true;
    this.user = null;
    this.error = '';
    this.status = 'closed'; // closed | needsId | needsLogin | authorizing | connecting | ready
    this.reset();
  }

  reset() {
    this.voice = { inVoice: false, muted: false, deafened: false, talking: false };
    this.server = { mute: false, deaf: false };
    this.self = { mute: false, deaf: false };
    this.channel = null;
  }

  snapshot() {
    // Without a login we can't tell what Discord is doing, so only "closed" needs the pipe.
    return { status: this.status, error: this.error, user: this.user, open: this.status !== 'closed', ...this.voice };
  }

  set(status, error = '') {
    this.status = status;
    this.error = error;
    this.emit('change');
  }

  start() { this.stopped = false; this.connect(); }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.drop();
  }

  drop() {
    const s = this.sock;
    this.sock = null;
    if (s) s.destroy();
    for (const p of this.pending.values()) p.reject(new Error('Discord disconnected'));
    this.pending.clear();
    this.reset();
  }

  setClientId(id) {
    if (id === this.clientId) return;
    this.clientId = id;
    this.setToken(null);
    this.stop();
    this.start();
  }

  setToken(t) { this.token = t; this.saveToken(t); }

  retry(ms = 4000) {
    clearTimeout(this.timer);
    if (!this.stopped) this.timer = setTimeout(() => this.connect(), ms);
  }

  async connect() {
    clearTimeout(this.timer);
    if (this.stopped || this.sock) return;
    if (!this.clientId) return this.set('needsId');
    for (let n = 0; n < 10; n++) {
      const sock = await new Promise((resolve) => {
        const s = net.connect(pipePath(n));
        s.once('connect', () => resolve(s));
        s.once('error', () => resolve(null));
      });
      if (this.stopped) { if (sock) sock.destroy(); return; }
      if (sock) return this.attach(sock);
    }
    if (this.status !== 'closed') this.set('closed');
    this.retry();
  }

  attach(sock) {
    this.sock = sock;
    this.set('connecting');
    let buf = Buffer.alloc(0), reason = '';
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8) {
        const op = buf.readInt32LE(0), len = buf.readInt32LE(4);
        if (buf.length < 8 + len) break;
        const body = buf.subarray(8, 8 + len);
        buf = buf.subarray(8 + len);
        let msg = {};
        try { msg = JSON.parse(body.toString('utf8') || '{}'); } catch { continue; }
        if (op === OP.PING) this.write(OP.PONG, msg);
        else if (op === OP.CLOSE) { reason = msg.message || 'Discord refused the connection'; sock.end(); }
        else if (op === OP.FRAME) this.receive(msg);
      }
    });
    sock.on('error', () => {});
    sock.on('close', () => {
      if (this.sock !== sock) return;
      this.drop();
      // A refused connection means Discord is running but rejects the application ID.
      if (reason) { this.set('needsId', reason); return; }
      this.set('closed');
      this.retry();
    });
    this.write(OP.HANDSHAKE, { v: 1, client_id: this.clientId });
  }

  write(op, obj) {
    if (!this.sock) return;
    const body = Buffer.from(JSON.stringify(obj));
    const head = Buffer.alloc(8);
    head.writeInt32LE(op, 0);
    head.writeInt32LE(body.length, 4);
    this.sock.write(Buffer.concat([head, body]));
  }

  command(cmd, args = {}, evt, timeout = 10000) {
    return new Promise((resolve, reject) => {
      if (!this.sock) return reject(new Error('Discord is not running'));
      const nonce = crypto.randomUUID();
      const t = setTimeout(() => { this.pending.delete(nonce); reject(new Error('Discord did not answer')); }, timeout);
      const done = (fn) => (v) => { clearTimeout(t); fn(v); };
      this.pending.set(nonce, { resolve: done(resolve), reject: done(reject) });
      this.write(OP.FRAME, { cmd, args, evt, nonce });
    });
  }

  receive(msg) {
    const p = msg.nonce && this.pending.get(msg.nonce);
    if (p) {
      this.pending.delete(msg.nonce);
      if (msg.evt === 'ERROR') p.reject(new RpcError(msg.data));
      else p.resolve(msg.data);
      return;
    }
    if (msg.cmd !== 'DISPATCH') return;
    if (msg.evt === 'READY') this.login();
    else this.event(msg.evt, msg.data || {});
  }

  // Signs in with the saved token. Never opens Discord's permission window by itself.
  async login() {
    const sock = this.sock;
    try {
      if (!this.token) return this.set('needsLogin');
      if (this.token.refresh && this.token.expires < Date.now() + 60000) await this.refresh();
      try { await this.authenticate(); }
      catch (e) {
        if (!(e instanceof RpcError) || !this.token.refresh) throw e;
        await this.refresh();
        await this.authenticate();
      }
    } catch (e) {
      if (this.sock !== sock) return;
      if (e instanceof RpcError || e.rejected) {
        this.setToken(null);
        this.set('needsLogin', 'Your Discord sign-in expired. Connect again.');
      } else {
        this.drop(); // offline or slow: keep the sign-in and try again
        this.set('connecting', e.message);
        this.retry(8000);
      }
    }
  }

  // Runs when the user clicks Connect: Discord pops up its own permission window.
  async authorize() {
    if (!this.sock) { this.set(this.status, 'Open the Discord app first, then connect.'); return; }
    if (this.status === 'authorizing') return;
    this.set('authorizing');
    const sock = this.sock;
    try {
      const verifier = b64url(crypto.randomBytes(48));
      const { code } = await this.command('AUTHORIZE', {
        client_id: this.clientId,
        scopes: SCOPES,
        code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()),
        code_challenge_method: 'S256'
      }, undefined, 5 * 60000);
      await this.exchange({ grant_type: 'authorization_code', code, code_verifier: verifier });
      await this.authenticate();
    } catch (e) {
      if (this.sock !== sock) return;
      this.set('needsLogin', explain(e));
    }
  }

  refresh() { return this.exchange({ grant_type: 'refresh_token', refresh_token: this.token.refresh }); }

  async exchange(fields) {
    const res = await fetch(this.tokenUrl, {
      method: 'POST',
      body: new URLSearchParams({ client_id: this.clientId, ...fields }),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      const e = new Error(data.error_description || data.error || `Discord sign-in failed (${res.status})`);
      e.rejected = res.status === 400 || res.status === 401;
      e.oauth = data.error;
      throw e;
    }
    this.setToken({
      access: data.access_token,
      refresh: data.refresh_token || (this.token && this.token.refresh) || null,
      expires: Date.now() + (data.expires_in || 604800) * 1000
    });
  }

  async authenticate() {
    const data = await this.command('AUTHENTICATE', { access_token: this.token.access });
    this.user = data.user ? { id: data.user.id, name: data.user.global_name || data.user.username } : null;
    for (const evt of ['VOICE_SETTINGS_UPDATE', 'VOICE_CHANNEL_SELECT', 'NOTIFICATION_CREATE']) {
      await this.command('SUBSCRIBE', {}, evt);
    }
    this.applySettings(await this.command('GET_VOICE_SETTINGS'));
    const ch = await this.command('GET_SELECTED_VOICE_CHANNEL');
    await this.enter(ch && ch.id, ch);
    this.set('ready');
  }

  applySettings(d) {
    if (typeof d.mute === 'boolean') this.self.mute = d.mute;
    if (typeof d.deaf === 'boolean') this.self.deaf = d.deaf;
    this.update();
  }

  // Being muted or deafened by a server moderator counts too.
  update() {
    this.voice.muted = this.self.mute || this.server.mute;
    this.voice.deafened = this.self.deaf || this.server.deaf;
    this.emit('change');
  }

  applySelfState(d) {
    const v = d.voice_state || {};
    this.server = { mute: !!(v.mute || v.suppress), deaf: !!v.deaf };
    this.update();
  }

  async enter(id, details) {
    const old = this.channel;
    this.channel = id || null;
    this.voice.inVoice = !!id;
    this.voice.talking = false;
    this.server = { mute: false, deaf: false };
    this.update();
    const watch = ['VOICE_STATE_CREATE', 'VOICE_STATE_UPDATE', 'VOICE_STATE_DELETE', 'SPEAKING_START', 'SPEAKING_STOP'];
    const all = (cmd, channel_id) => Promise.all(watch.map((e) => this.command(cmd, { channel_id }, e).catch(() => {})));
    if (old && old !== id) await all('UNSUBSCRIBE', old);
    if (!id || this.channel !== id) return;
    await all('SUBSCRIBE', id);
    const ch = details || await this.command('GET_SELECTED_VOICE_CHANNEL').catch(() => null);
    if (this.channel !== id || !ch) return;
    const me = (ch.voice_states || []).find((s) => s.user && this.user && s.user.id === this.user.id);
    if (me) this.applySelfState(me);
  }

  event(evt, d) {
    const mine = this.user && ((d.user && d.user.id) || d.user_id) === this.user.id;
    switch (evt) {
      case 'VOICE_SETTINGS_UPDATE':
        this.applySettings(d);
        if (typeof d.mute !== 'boolean') this.command('GET_VOICE_SETTINGS').then((s) => this.applySettings(s), () => {});
        break;
      case 'VOICE_CHANNEL_SELECT': {
        const had = this.channel, id = d.channel_id || null;
        if (had === id) break;
        this.enter(id);
        if (!had) this.emit('moment', 'youJoin');
        else if (!id) this.emit('moment', 'youLeave');
        break;
      }
      case 'VOICE_STATE_CREATE':
        if (mine) this.applySelfState(d); else this.emit('moment', 'memberJoin');
        break;
      case 'VOICE_STATE_UPDATE': if (mine) this.applySelfState(d); break;
      case 'VOICE_STATE_DELETE': if (!mine) this.emit('moment', 'memberLeave'); break;
      case 'SPEAKING_START': case 'SPEAKING_STOP':
        if (mine) { this.voice.talking = evt === 'SPEAKING_START'; this.emit('change'); }
        break;
      case 'NOTIFICATION_CREATE': this.emit('moment', 'notification'); break;
    }
  }
}

function explain(e) {
  const m = e.message || '';
  if (/access_denied/i.test(m)) return 'You cancelled the request in Discord. Connect again and choose Authorize.';
  if (e.oauth === 'invalid_client') return 'Public Client is turned off for this Discord application. Turn it on in the OAuth2 tab.';
  if (e instanceof RpcError) return `Discord refused: ${m}. Check that this account accepted its App Tester invite.`;
  return m;
}

module.exports = { Discord, pipePath, OP };
