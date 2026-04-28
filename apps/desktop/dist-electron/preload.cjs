"use strict";

// src/main/preload.ts
var import_electron = require("electron");
import_electron.contextBridge.exposeInMainWorld("standly", {
  bootstrap: () => import_electron.ipcRenderer.invoke("standly:bootstrap"),
  sendCommand: (command) => import_electron.ipcRenderer.invoke("standly:command", command),
  setLanguage: (language) => import_electron.ipcRenderer.invoke("standly:set-language", language),
  setTimezone: (timezone) => import_electron.ipcRenderer.invoke("standly:set-timezone", timezone),
  setServerConfig: (settings) => import_electron.ipcRenderer.invoke("standly:set-server-config", settings),
  login: (credentials) => import_electron.ipcRenderer.invoke("standly:login", credentials),
  register: (credentials) => import_electron.ipcRenderer.invoke("standly:register", credentials),
  updateAccount: (payload) => import_electron.ipcRenderer.invoke("standly:update-account", payload),
  updatePassword: (payload) => import_electron.ipcRenderer.invoke("standly:update-password", payload),
  createCustomProfile: (payload) => import_electron.ipcRenderer.invoke("standly:create-custom-profile", payload),
  logout: () => import_electron.ipcRenderer.invoke("standly:logout"),
  syncNow: () => import_electron.ipcRenderer.invoke("standly:sync-now"),
  getTelegramStatus: () => import_electron.ipcRenderer.invoke("standly:get-telegram-status"),
  createTelegramLinkCode: () => import_electron.ipcRenderer.invoke("standly:create-telegram-link-code"),
  unlinkTelegram: () => import_electron.ipcRenderer.invoke("standly:unlink-telegram"),
  sendTelegramTestMessage: () => import_electron.ipcRenderer.invoke("standly:send-telegram-test-message"),
  exportBackup: (scope) => import_electron.ipcRenderer.invoke("standly:export-backup", scope),
  importBackup: (payload) => import_electron.ipcRenderer.invoke("standly:import-backup", payload),
  openExternal: (url) => import_electron.ipcRenderer.invoke("standly:open-external", url),
  setOverlayBounds: (settings) => import_electron.ipcRenderer.invoke("standly:set-overlay-bounds", settings),
  updateOverlay: (settings) => import_electron.ipcRenderer.invoke("standly:update-overlay", settings),
  updateNotificationSettings: (settings) => import_electron.ipcRenderer.invoke("standly:update-notification-settings", settings),
  chooseNotificationSound: () => import_electron.ipcRenderer.invoke("standly:choose-notification-sound"),
  clearNotificationSound: () => import_electron.ipcRenderer.invoke("standly:clear-notification-sound"),
  testNotificationSound: () => import_electron.ipcRenderer.invoke("standly:test-notification-sound"),
  updateShortcuts: (settings) => import_electron.ipcRenderer.invoke("standly:update-shortcuts", settings),
  updateLaunchSettings: (settings) => import_electron.ipcRenderer.invoke("standly:update-launch-settings", settings),
  setNotificationExpanded: (expanded) => import_electron.ipcRenderer.invoke("standly:set-notification-expanded", expanded),
  toggleOverlay: () => import_electron.ipcRenderer.invoke("standly:toggle-overlay"),
  previewOverlay: () => import_electron.ipcRenderer.invoke("standly:preview-overlay"),
  previewAlert: () => import_electron.ipcRenderer.invoke("standly:preview-alert"),
  notificationAction: (payload) => import_electron.ipcRenderer.invoke("standly:notification-action", payload),
  subscribeState: (callback) => {
    const listener = (_event, payload) => callback(payload);
    import_electron.ipcRenderer.on("standly:state", listener);
    return () => import_electron.ipcRenderer.removeListener("standly:state", listener);
  },
  subscribeAlertSound: (callback) => {
    const listener = (_event, payload) => callback(payload);
    import_electron.ipcRenderer.on("standly:play-alert-sound", listener);
    return () => import_electron.ipcRenderer.removeListener("standly:play-alert-sound", listener);
  }
});
