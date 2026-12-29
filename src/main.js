const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, safeStorage, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const Effects = require('./effects');
const { Chroma } = require('./chroma');
const { Discord } = require('./discord');
const builtInId = require('../discord.json').clientId;

const RAZER_HELP = 'https://mysupport.razer.com/app/answers/detail/a_id/14664';
const ICON = path.join(__dirname, '..', 'build', 'icon.png');
const PREVIEW_MS = 4000;

if (!app.requestSingleInstanceLock()) app.quit();
else start();

function start() {
  const dir = app.getPath('userData');
  const file = (n) => path.join(dir, n);
  const readJson = (n) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return null; } };
  const writeJson = (n, v) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file(n + '.tmp'), JSON.stringify(v, null, 1));
    fs.renameSync(file(n + '.tmp'), file(n));
  };

  let config, account, chroma, discord, win, tray, quitting = false;
  let since = {}, moment = null, preview = null;

  const validId = (v) => (/^\d{17,20}$/.test(String(v || '')) ? String(v) : '');

  // The sign-in is encrypted with the Windows account; it is never written in plain text.
  function loadToken() {
    try { return JSON.parse(safeStorage.decryptString(Buffer.from(account.token, 'base64'))); } catch { return null; }
  }
  function saveToken(t) {
    account.token = t && safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(JSON.stringify(t)).toString('base64') : null;
    writeJson('account.json', account);
  }

  function layers() {
    const now = Date.now(), active = Effects.activeStates(config, discord.snapshot());
    const next = {};
    for (const id of active) next[id] = since[id] || now;
    since = next;
    if (moment && now > moment.until) moment = null;
    if (preview && now > preview.until) preview = null;
    const layer = (id, from) => ({ state: config.states[id], t: (now - from) / 1000 });
    if (preview) {
      const under = ['idle', 'closed'].includes(preview.id) ? [] : ['idle'];
      if (config.states.voice.enabled && under.length && preview.id !== 'voice') under.push('voice');
      return [...under.map((id) => layer(id, since[id] || preview.from)), layer(preview.id, preview.from)];
    }
    const out = active.map((id) => layer(id, since[id]));
    if (moment) out.push(layer(moment.id, moment.from));
    return out;
  }

  function tick() {
    if (config.lighting) chroma.push(Effects.frame(layers(), config.brightness));
  }

  function status() {
    const d = discord.snapshot(), active = Effects.activeStates(config, d);
    return {
      discord: d,
      keyboard: chroma.status,
      now: active[active.length - 1],
      hasBuiltInId: !!validId(builtInId),
      clientId: discord.clientId,
      startup: app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin
    };
  }
  const send = (ch, v) => { if (win && !win.isDestroyed()) win.webContents.send(ch, v); };
  const sendStatus = () => send('status', status());

  function setLighting(on) {
    config.lighting = on;
    if (!on) chroma.close();
  }

  function trayMenu() {
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Mutelight', click: show },
      { label: 'Lighting on', type: 'checkbox', checked: config.lighting,
        click: (i) => { setLighting(i.checked); writeJson('config.json', config); send('config', config); } },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() }
    ]));
  }

  function show() {
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
    win = new BrowserWindow({
      width: 1200, height: 780, minWidth: 980, minHeight: 680,
      backgroundColor: '#262a33', icon: ICON, show: false,
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#262a33', symbolColor: '#e9ebf0', height: 52 },
      webPreferences: { preload: path.join(__dirname, 'preload.js') }
    });
    win.removeMenu();
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => { win = null; }); // the app keeps running in the tray
    win.loadFile(path.join(__dirname, '..', 'ui', 'index.html'));
  }

  app.on('second-instance', show);
  app.on('window-all-closed', () => {});
  app.on('before-quit', (e) => {
    if (quitting || !chroma) return;
    e.preventDefault();
    quitting = true;
    clearInterval(tick.timer);
    discord.stop();
    // Hand the keyboard back to Razer before leaving.
    Promise.race([chroma.close(), new Promise((r) => setTimeout(r, 1500))]).finally(() => app.quit());
  });

  app.whenReady().then(() => {
    app.setAppUserModelId('app.mutelight.desktop');
    const firstRun = !fs.existsSync(file('config.json'));
    config = Effects.clean(readJson('config.json'));
    account = readJson('account.json') || {};
    if (firstRun) {
      writeJson('config.json', config);
      if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] });
    }

    chroma = new Chroma(process.env.MUTELIGHT_CHROMA_URL);
    chroma.on('status', sendStatus);
    discord = new Discord({
      clientId: validId(account.clientId) || validId(builtInId),
      token: loadToken(), saveToken,
      tokenUrl: app.isPackaged ? undefined : process.env.MUTELIGHT_TOKEN_URL
    });
    discord.on('change', sendStatus);
    discord.on('moment', (id) => {
      const s = config.states[id], now = Date.now();
      if (s.enabled) moment = { id, from: now, until: now + s.seconds * 1000 };
    });

    ipcMain.handle('load', () => ({ config, status: status(), firstRun }));
    ipcMain.handle('save', (_e, raw, stateId) => {
      const next = Effects.clean(raw), was = config.lighting;
      config = next;
      if (was !== next.lighting) { setLighting(next.lighting); trayMenu(); }
      if (stateId) startPreview(stateId);
      clearTimeout(saveSoon.timer);
      saveSoon.timer = setTimeout(saveSoon, 300);
      sendStatus();
    });
    const saveSoon = () => writeJson('config.json', config);
    const startPreview = (id) => {
      if (!Object.hasOwn(config.states, id)) return;
      const now = Date.now();
      // Keep the clock running while someone drags a slider so effects don't restart.
      preview = { id, from: preview && preview.id === id ? preview.from : now, until: now + PREVIEW_MS };
    };
    ipcMain.handle('preview', (_e, id) => { preview = null; startPreview(id); });
    ipcMain.handle('connectDiscord', () => discord.authorize());
    ipcMain.handle('setClientId', (_e, v) => {
      const id = validId(String(v).trim());
      if (!id) return false;
      account.clientId = id;
      writeJson('account.json', account);
      discord.setClientId(id);
      if (discord.status === 'needsId') { discord.stop(); discord.start(); }
      return true;
    });
    ipcMain.handle('repairRazer', () => chroma.repair());
    ipcMain.handle('openRazerHelp', () => shell.openExternal(RAZER_HELP));
    ipcMain.handle('setStartup', (_e, on) => {
      app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] });
      sendStatus();
    });

    tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 32, height: 32 }));
    tray.setToolTip('Mutelight');
    tray.on('click', show);
    trayMenu();

    discord.start();
    tick.timer = setInterval(tick, 50);
    app.on('before-quit', () => { clearTimeout(saveSoon.timer); saveSoon(); });
    if (!process.argv.includes('--hidden')) show();
  });
}
