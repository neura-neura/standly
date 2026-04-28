declare global {
  interface Window {
    standly: {
      bootstrap: () => Promise<any>;
      sendCommand: (command: unknown) => Promise<any>;
      setLanguage: (language: string) => Promise<any>;
      setTimezone: (timezone: string) => Promise<any>;
      setServerConfig: (settings: { enabled?: boolean; baseUrl?: string }) => Promise<any>;
      login: (credentials: { email: string; password: string; displayName?: string }) => Promise<any>;
      register: (credentials: { email: string; password: string; displayName?: string }) => Promise<any>;
      updateAccount: (payload: { displayName: string }) => Promise<any>;
      updatePassword: (payload: { currentPassword: string; newPassword: string }) => Promise<any>;
      createCustomProfile: (payload: { name: string; sittingMinutes: number; standingMinutes: number; movingMinutes: number }) => Promise<any>;
      logout: () => Promise<any>;
      syncNow: () => Promise<any>;
      getTelegramStatus: () => Promise<any>;
      createTelegramLinkCode: () => Promise<any>;
      unlinkTelegram: () => Promise<any>;
      sendTelegramTestMessage: () => Promise<any>;
      exportBackup: (scope: "local" | "server") => Promise<any>;
      importBackup: (payload: { scope: "local" | "server"; mode: "merge" | "replace" }) => Promise<any>;
      openExternal: (url: string) => Promise<any>;
      setOverlayBounds: (settings: Record<string, unknown>) => Promise<any>;
      updateOverlay: (settings: Record<string, unknown>) => Promise<any>;
      updateNotificationSettings: (settings: Record<string, unknown>) => Promise<any>;
      chooseNotificationSound: () => Promise<any>;
      clearNotificationSound: () => Promise<any>;
      testNotificationSound: () => Promise<any>;
      updateShortcuts: (settings: Record<string, unknown>) => Promise<any>;
      updateLaunchSettings: (settings: Record<string, unknown>) => Promise<any>;
      setNotificationExpanded: (expanded: boolean) => Promise<any>;
      toggleOverlay: () => Promise<any>;
      previewOverlay: () => Promise<any>;
      previewAlert: () => Promise<any>;
      notificationAction: (payload: Record<string, unknown>) => Promise<any>;
      subscribeState: (callback: (payload: unknown) => void) => () => void;
      subscribeAlertSound: (callback: (payload: { url?: string; presetId?: string; volume?: number }) => void) => () => void;
    };
  }
}

export {};
