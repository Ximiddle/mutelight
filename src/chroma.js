// Talks to the Razer Chroma service that ships with Razer Synapse / the Chroma app.
const http = require('http');
const { execFile } = require('child_process');
const { EventEmitter } = require('events');
const { ROWS, COLS } = require('./effects');

const agent = new http.Agent({ keepAlive: true, maxSockets: 2 });

function request(method, url, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const req = http.request(url, {
      method, agent, timeout: 3000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
    }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { text += d; });
      res.on('error', reject);
      res.on('end', () => {
        if (res.statusCode >= 400) return reject(new Error('HTTP ' + res.statusCode));
        try { resolve(text ? JSON.parse(text) : {}); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(data);
  });
}

function powershell(script) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 90000 }, (err, stdout) => resolve({ ok: !err, out: String(stdout || '').trim() }));
  });
}

class Chroma extends EventEmitter {
  constructor(base) {
    super();
    this.base = base || 'http://localhost:54235/razer/chromasdk';
    this.status = 'starting'; // starting | ready | noKeyboard | missing | stopped | off
    this.uri = null;
    this.last = null;
    this.sent = null;
    this.sentAt = 0;
    this.inflight = null;
    this.retryAt = 0;
    this.on_ = false;
    this.checkedAt = 0;
    this.found = 'stopped';
  }

  setStatus(s) { if (s !== this.status) { this.status = s; this.emit('status', s); } }

  // Called about 20 times a second with the newest frame.
  push(cells) {
    this.on_ = true;
    if (!this.inflight) this.inflight = this.sendFrame(cells).finally(() => { this.inflight = null; });
    return this.inflight;
  }

  async sendFrame(cells) {
    try {
      if (!this.uri) {
        if (Date.now() < this.retryAt) return;
        await this.open();
        if (!this.uri) return;
      }
      const param = [];
      for (let r = 0; r < ROWS; r++) {
        param.push(cells.slice(r * COLS, r * COLS + COLS).map(([R, G, B]) => (B << 16) | (G << 8) | R));
      }
      const key = param.join();
      // Repeating the frame every second keeps the session alive (it dies after 15 s).
      if (key === this.sent && Date.now() - this.sentAt < 1000) return;
      const res = await request('PUT', this.uri + '/keyboard', { effect: 'CHROMA_CUSTOM', param });
      this.sent = key;
      this.sentAt = Date.now();
      const code = res.result || 0;
      if (code === 0) this.setStatus('ready');
      else if (code === 1167) this.setStatus('noKeyboard');
      else throw new Error('Razer result ' + code);
    } catch {
      this.uri = null;
      this.sent = null;
      this.retryAt = Date.now() + 2000;
    }
  }

  async open() {
    try {
      const res = await request('POST', this.base, {
        title: 'Mutelight',
        description: 'Lights your keyboard based on Discord',
        author: { name: 'Mutelight', contact: 'https://github.com' },
        device_supported: ['keyboard'],
        category: 'application'
      });
      if (!res.uri) throw new Error('no session');
      this.uri = res.uri;
    } catch {
      this.retryAt = Date.now() + 3000;
      this.setStatus(await this.diagnose());
    }
  }

  async diagnose() {
    if (process.platform !== 'win32') return 'stopped';
    if (Date.now() - this.checkedAt < 30000) return this.found; // starting PowerShell is slow
    const r = await powershell("(Get-Service -Name 'Razer Chroma SDK*' -ErrorAction SilentlyContinue | Measure-Object).Count");
    this.checkedAt = Date.now();
    this.found = r.ok && r.out === '0' ? 'missing' : 'stopped';
    return this.found;
  }

  // Restarts Razer's lighting service. Windows shows its own permission prompt.
  async repair() {
    if (process.platform !== 'win32') return false;
    const inner = "$s = Get-Service -Name 'Razer Chroma SDK*';" +
      "$s | Where-Object StartType -eq 'Disabled' | Set-Service -StartupType Automatic;" +
      '$s | Restart-Service -Force';
    const encoded = Buffer.from(inner, 'utf16le').toString('base64');
    const r = await powershell(
      `Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-EncodedCommand','${encoded}'`);
    this.uri = null;
    this.retryAt = 0;
    return r.ok;
  }

  // Ends our session, which hands the keyboard back to Razer's own lighting.
  async close() {
    this.on_ = false;
    await this.inflight;
    if (this.on_) return; // switched back on while waiting
    const uri = this.uri;
    this.uri = null;
    this.sent = null;
    if (uri) await request('DELETE', uri).catch(() => {});
    if (!this.on_) this.setStatus('off');
  }
}

module.exports = { Chroma };
