import type { NotificationRoute } from "@standly/contracts";
import type { EngineSnapshot } from "@standly/domain";

export type ReminderNotificationReason = "phase_transition" | "tracking_paused" | "manual_state" | "test_preview";

export interface NotificationReminderState {
  remindAt: string;
  snapshotKey: string;
  notification: {
    reason: ReminderNotificationReason;
    state: EngineSnapshot["currentState"];
    route: NotificationRoute;
    timerEndsAt?: string;
    pausedRemainingMs?: number;
    phaseLabel?: string;
    durationMinutes?: number;
  };
}

const routeIncludesDesktop = (route: NotificationRoute) => route === "desktop" || route === "both";

export const buildNotificationSnapshotKey = (snapshot: EngineSnapshot) =>
  [
    snapshot.profileId ?? "-",
    snapshot.stageIndex,
    snapshot.phaseIndex,
    snapshot.currentState,
    snapshot.currentRoute,
    snapshot.paused ? 1 : 0,
    snapshot.manualOverride ?? "-",
    snapshot.timerEndsAt ?? "-",
    snapshot.pausedRemainingMs ?? "-"
  ].join("|");

export const shouldReopenReminderForSnapshot = (
  snapshot: EngineSnapshot,
  reminder: NotificationReminderState,
  nowMs = Date.now()
) => {
  if (!routeIncludesDesktop(snapshot.currentRoute)) {
    return false;
  }
  if (buildNotificationSnapshotKey(snapshot) !== reminder.snapshotKey) {
    return false;
  }

  switch (reminder.notification.reason) {
    case "tracking_paused":
      return snapshot.paused;
    case "manual_state":
      return Boolean(snapshot.manualOverride);
    case "phase_transition":
      return Boolean(
        snapshot.profileId &&
          !snapshot.paused &&
          !snapshot.manualOverride &&
          snapshot.timerEndsAt &&
          new Date(snapshot.timerEndsAt).getTime() <= nowMs
      );
    case "test_preview":
      return false;
  }
};
