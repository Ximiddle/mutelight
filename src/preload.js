const { contextBridge, ipcRenderer } = require('electron');
const call = (name) => (...args) => ipcRenderer.invoke(name, ...args);
contextBridge.exposeInMainWorld('app', {
  load: call('load'),
  save: call('save'),
  preview: call('preview'),
  connectDiscord: call('connectDiscord'),
  setClientId: call('setClientId'),
  repairRazer: call('repairRazer'),
  openRazerHelp: call('openRazerHelp'),
  setStartup: call('setStartup'),
  onStatus: (fn) => ipcRenderer.on('status', (_e, s) => fn(s)),
  onConfig: (fn) => ipcRenderer.on('config', (_e, c) => fn(c))
});
