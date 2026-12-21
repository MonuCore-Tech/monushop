'use strict';
const { contextBridge, ipcRenderer } = require('electron');
// Narrow bridge for the bundled, unprivileged Studio; no filesystem, arbitrary URL or general IPC access.
contextBridge.exposeInMainWorld('monufontDesktop', Object.freeze({
  install: raw => ipcRenderer.invoke('monufont:install', raw),
  list: () => ipcRenderer.invoke('monufont:list'),
  open: digest => ipcRenderer.invoke('monufont:read', digest),
}));
