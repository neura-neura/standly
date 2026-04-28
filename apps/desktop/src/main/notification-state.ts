import type { NotificationRoute } from "@standly/contracts";
import type { EngineSnapshot } from "@standly/domain";
import { buildNotificationSnapshotKey } from "./notification-reminders";

export interface PhasePreview {
  state?: EngineSnapshot["currentState"];
  phaseLabel?: string;
  durationMinutes?: number;
}

export interface DesktopNotificationModel {
  reason: "phase_transition" | "tracking_paused" | "manual_state" | "test_preview";
  state: EngineSnapshot["currentState"];
  route: NotificationRoute;
  timerEndsAt?: string;
  pausedRemainingMs?: number;
  phaseLabel?: string;
  durationMinutes?: number;
  snapshotKey: string;
}

const routeIncludesDesktop = (route: NotificationRoute) => route === "desktop" || route === "both";

export const sameNotificationModel = (
  left: DesktopNotificationModel | undefined,
  right: DesktopNotificationModel | undefined
) =>
  left?.reason === right?.reason &&
  left?.state === right?.state &&
  left?.route === right?.route &&
  left?.timerEndsAt === right?.timerEndsAt &&
  left?.pausedRemainingMs === right?.pausedRemainingMs &&
  left?.phaseLabel === right?.phaseLabel &&
  left?.durationMinutes === right?.durationMinutes &&
  left?.snapshotKey === right?.snapshotKey;

export const buildTrackingPausedNotificationModel = (
  snapshot: EngineSnapshot,
  preview?: PhasePreview
): DesktopNotificationModel | undefined => {
  if (!routeIncludesDesktop(snapshot.currentRoute) || !snapshot.paused) {
    return undefined;
  }

  return {
    reason: "tracking_paused",
    state: snapshot.currentState,
    route: snapshot.currentRoute,
    timerEndsAt: undefined,
    pausedRemainingMs: snapshot.pausedRemainingMs,
    phaseLabel: preview?.phaseLabel,
    durationMinutes: preview?.durationMinutes,
    snapshotKey: buildNotificationSnapshotKey(snapshot)
  };
};

export const buildManualNotificationModel = (
  snapshot: EngineSnapshot,
  preview?: PhasePreview
): DesktopNotificationModel | undefined => {
  if (!routeIncludesDesktop(snapshot.currentRoute) || !snapshot.manualOverride) {
    return undefined;
  }

  return {
    reason: "manual_state",
    state: snapshot.currentState,
    route: snapshot.currentRoute,
    timerEndsAt: snapshot.timerEndsAt,
    pausedRemainingMs: snapshot.pausedRemainingMs,
    phaseLabel: preview?.phaseLabel,
    durationMinutes: preview?.durationMinutes,
    snapshotKey: buildNotificationSnapshotKey(snapshot)
  };
};

export const buildPhaseTransitionNotificationModel = (
  snapshot: EngineSnapshot,
  preview?: PhasePreview,
  nowMs = Date.now()
): DesktopNotificationModel | undefined => {
  if (
    !routeIncludesDesktop(snapshot.currentRoute) ||
    !snapshot.profileId ||
    snapshot.paused ||
    Boolean(snapshot.manualOverride) ||
    !snapshot.timerEndsAt ||
    new Date(snapshot.timerEndsAt).getTime() > nowMs
  ) {
    return undefined;
  }

  return {
    reason: "phase_transition",
    state: preview?.state ?? snapshot.currentState,
    route: snapshot.currentRoute,
    timerEndsAt: snapshot.timerEndsAt,
    pausedRemainingMs: undefined,
    phaseLabel: preview?.phaseLabel,
    durationMinutes: preview?.durationMinutes,
    snapshotKey: buildNotificationSnapshotKey(snapshot)
  };
};

export const reconcileNotificationModel = (
  snapshot: EngineSnapshot,
  current: DesktopNotificationModel | undefined,
  preview?: PhasePreview,
  nowMs = Date.now()
): DesktopNotificationModel | undefined => {
  if (!current || !routeIncludesDesktop(snapshot.currentRoute)) {
    return undefined;
  }

  switch (current.reason) {
    case "tracking_paused":
      return buildTrackingPausedNotificationModel(snapshot, preview);
    case "manual_state":
      return buildManualNotificationModel(snapshot, preview);
    case "phase_transition":
      return buildPhaseTransitionNotificationModel(snapshot, preview, nowMs);
    case "test_preview":
      return current;
  }
};
