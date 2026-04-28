import { contextBridge, ipcRenderer } from "electron";
import type { LaunchSettings, OverlaySettings, ShortcutSettings } from "./local-vault";

contextBridge.exposeInMainWorld("standly", {
  bootstrap: () => ipcRenderer.invoke("standly:bootstrap"),
  sendCommand: (command: unknown) => ipcRenderer.invoke("standly:command", command),
  setLanguage: (language: string) => ipcRenderer.invoke("standly:set-language", language),
  setTimezone: (timezone: string) => ipcRenderer.invoke("standly:set-timezone", timezone),
  setServerConfig: (settings: { enabled?: boolean; baseUrl?: string }) =>
    ipcRenderer.invoke("standly:set-server-config", settings),
  login: (credentials: { email: string; password: string; displayName?: string }) =>
    ipcRenderer.invoke("standly:login", credentials),
  register: (credentials: { email: string; password: string; displayName?: string }) =>
    ipcRenderer.invoke("standly:register", credentials),
  updateAccount: (payload: { displayName: string }) => ipcRenderer.invoke("standly:update-account", payload),
  updatePassword: (payload: { currentPassword: string; newPassword: string }) =>
    ipcRenderer.invoke("standly:update-password", payload),
  createCustomProfile: (payload: { name: string; sittingMinutes: number; standingMinutes: number; movingMinutes: number }) =>
    ipcRenderer.invoke("standly:create-custom-profile", payload),
  logout: () => ipcRenderer.invoke("standly:logout"),
  syncNow: () => ipcRenderer.invoke("standly:sync-now"),
  getTelegramStatus: () => ipcRenderer.invoke("standly:get-telegram-status"),
  createTelegramLinkCode: () => ipcRenderer.invoke("standly:create-telegram-link-code"),
  unlinkTelegram: () => ipcRenderer.invoke("standly:unlink-telegram"),
  sendTelegramTestMessage: () => ipcRenderer.invoke("standly:send-telegram-test-message"),
  exportBackup: (scope: "local" | "server") => ipcRenderer.invoke("standly:export-backup", scope),
  importBackup: (payload: { scope: "local" | "server"; mode: "merge" | "replace" }) =>
    ipcRenderer.invoke("standly:import-backup", payload),
  openExternal: (url: string) => ipcRenderer.invoke("standly:open-external", url),
  setOverlayBounds: (settings: Partial<OverlaySettings>) => ipcRenderer.invoke("standly:set-overlay-bounds", settings),
  updateOverlay: (settings: Partial<OverlaySettings>) => ipcRenderer.invoke("standly:update-overlay", settings),
  updateNotificationSettings: (settings: Record<string, unknown>) =>
    ipcRenderer.invoke("standly:update-notification-settings", settings),
  chooseNotificationSound: () => ipcRenderer.invoke("standly:choose-notification-sound"),
  clearNotificationSound: () => ipcRenderer.invoke("standly:clear-notification-sound"),
  testNotificationSound: () => ipcRenderer.invoke("standly:test-notification-sound"),
  updateShortcuts: (settings: Partial<ShortcutSettings>) => ipcRenderer.invoke("standly:update-shortcuts", settings),
  updateLaunchSettings: (settings: Partial<LaunchSettings>) => ipcRenderer.invoke("standly:update-launch-settings", settings),
  setNotificationExpanded: (expanded: boolean) => ipcRenderer.invoke("standly:set-notification-expanded", expanded),
  toggleOverlay: () => ipcRenderer.invoke("standly:toggle-overlay"),
  previewOverlay: () => ipcRenderer.invoke("standly:preview-overlay"),
  previewAlert: () => ipcRenderer.invoke("standly:preview-alert"),
  notificationAction: (payload: Record<string, unknown>) => ipcRenderer.invoke("standly:notification-action", payload),
  subscribeState: (callback: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => callback(payload);
    ipcRenderer.on("standly:state", listener);
    return () => ipcRenderer.removeListener("standly:state", listener);
  },
  subscribeAlertSound: (callback: (payload: { url?: string; presetId?: string; volume?: number }) => void) => {
    const listener = (_event: unknown, payload: { url?: string; presetId?: string; volume?: number }) => callback(payload);
    ipcRenderer.on("standly:play-alert-sound", listener);
    return () => ipcRenderer.removeListener("standly:play-alert-sound", listener);
  }
});
