"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("archeryDesktop", {
  getVersion: () => ipcRenderer.invoke("archery:get-version"),
  checkForUpdates: (repository, notify) =>
    ipcRenderer.invoke("archery:check-for-updates", repository, notify),
});
