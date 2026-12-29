// Stand-ins for the Razer service and the Discord app, for testing without either.
const http = require('http');
const net = require('net');
const fs = require('fs');
const { pipePath } = require('../src/discord');

function fakeRazer() {
  const log = { frames: [], sessions: 0, closed: 0, init: null, result: 0 };
  const srv = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => { b += d; });
    req.on('end', () => {
      const j = b ? JSON.parse(b) : null, port = srv.address().port;
      let out = { result: log.result };
      if (req.method === 'POST') { log.sessions++; log.init = j; out = { sessionid: 7, uri: `http://localhost:${port}/s${log.sessions}` }; }
      else if (req.method === 'DELETE') log.closed++;
      else log.frames.push(j);
      res.end(JSON.stringify(out));
    });
  });
  return new Promise((r) => srv.listen(0, 'localhost', () => r({ log, srv, url: `http://localhost:${srv.address().port}/razer/chromasdk` })));
}

function fakeDiscord({ reject, voice } = {}) {
  const me = { id: '1', username: 'tester', global_name: 'Tester' };
  const log = { cmds: [], subs: new Set(), authorize: null };
  let sock;
  const send = (op, o) => { const b = Buffer.from(JSON.stringify(o)), h = Buffer.alloc(8); h.writeInt32LE(op); h.writeInt32LE(b.length, 4); sock.write(Buffer.concat([h, b])); };
  const emit = (evt, data) => send(1, { cmd: 'DISPATCH', evt, data });
  const conns = new Set();
  const srv = net.createServer((s) => {
    sock = s; conns.add(s);
    s.on('error', () => {});
    s.on('close', () => conns.delete(s));
    let buf = Buffer.alloc(0);
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) {
        const op = buf.readInt32LE(0), n = buf.readInt32LE(4), m = JSON.parse(buf.subarray(8, 8 + n)); buf = buf.subarray(8 + n);
        if (op === 0) { reject ? send(2, { code: 4000, message: 'Invalid Client ID' }) : emit('READY', { v: 1, user: me }); continue; }
        if (op !== 1) continue;
        log.cmds.push(m);
        const reply = (data, evt) => send(1, { cmd: m.cmd, nonce: m.nonce, data, evt });
        const key = m.evt + (m.args.channel_id ? ':' + m.args.channel_id : '');
        if (m.cmd === 'AUTHORIZE') { log.authorize = m.args; reply({ code: 'thecode' }); }
        else if (m.cmd === 'AUTHENTICATE') m.args.access_token === 'good' ? reply({ user: me }) : reply({ code: 4009, message: 'Invalid token' }, 'ERROR');
        else if (m.cmd === 'SUBSCRIBE') { log.subs.add(key); reply({ evt: m.evt }); }
        else if (m.cmd === 'UNSUBSCRIBE') { log.subs.delete(key); reply({ evt: m.evt }); }
        else if (m.cmd === 'GET_VOICE_SETTINGS') reply({ mute: false, deaf: false });
        else reply(voice || null);
      }
    });
  });
  try { if (process.platform !== 'win32') fs.unlinkSync(pipePath(0)); } catch {}
  const close = () => new Promise((r) => { conns.forEach((c) => c.destroy()); srv.close(r); });
  return new Promise((r) => srv.listen(pipePath(0), () => r({ log, emit, close })));
}

function fakeTokens() {
  const log = [];
  const srv = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => { b += d; });
    req.on('end', () => {
      const f = Object.fromEntries(new URLSearchParams(b)); log.push(f);
      if (f.refresh_token === 'revoked') { res.statusCode = 400; return res.end('{"error":"invalid_grant"}'); }
      res.end(JSON.stringify({ access_token: 'good', refresh_token: 'r2', expires_in: 604800 }));
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ log, srv, url: `http://127.0.0.1:${srv.address().port}/` })));
}
module.exports = { fakeRazer, fakeDiscord, fakeTokens };
