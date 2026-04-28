import { describe, expect, it } from "vitest";
import type { EngineSnapshot } from "@standly/domain";
import {
  buildNotificationSnapshotKey,
  shouldReopenReminderForSnapshot,
  type NotificationReminderState
} from "../src/main/notification-reminders";

const createSnapshot = (overrides: Partial<EngineSnapshot> = {}): EngineSnapshot => ({
  profileId: "scientific-microbreak-30-3",
  stageIndex: 0,
  phaseIndex: 0,
  phaseStartedAt: "2026-03-26T18:00:00.000Z",
  timerEndsAt: "2026-03-26T18:30:00.000Z",
  currentState: "sitting",
  currentRoute: "desktop",
  startedAt: "2026-03-26T18:00:00.000Z",
  paused: false,
  ...overrides
});

const createReminder = (
  snapshot: EngineSnapshot,
  reason: NotificationReminderState["notification"]["reason"]
): NotificationReminderState => ({
  remindAt: "2026-03-26T18:31:00.000Z",
  snapshotKey: buildNotificationSnapshotKey(snapshot),
  notification: {
    reason,
    state: reason === "tracking_paused" ? "paused" : "standing",
    route: "desktop",
    timerEndsAt: snapshot.timerEndsAt,
    pausedRemainingMs: snapshot.pausedRemainingMs,
    phaseLabel: "Test",
    durationMinutes: 1
  }
});

describe("notification reminders", () => {
  it("reopens a paused reminder while the same paused snapshot is still active", () => {
    const snapshot = createSnapshot({
      currentState: "standing",
      paused: true,
      timerEndsAt: undefined,
      pausedRemainingMs: 120_000
    });
    const reminder = createReminder(snapshot, "tracking_paused");

    expect(shouldReopenReminderForSnapshot(snapshot, reminder)).toBe(true);
    expect(
      shouldReopenReminderForSnapshot(
        {
          ...snapshot,
          paused: false,
          timerEndsAt: "2026-03-26T18:32:00.000Z",
          pausedRemainingMs: undefined
        },
        reminder
      )
    ).toBe(false);
  });

  it("reopens a phase transition reminder only while the same phase is still overdue", () => {
    const overdueSnapshot = createSnapshot({
      timerEndsAt: "2026-03-26T18:29:00.000Z"
    });
    const reminder = createReminder(overdueSnapshot, "phase_transition");

    expect(shouldReopenReminderForSnapshot(overdueSnapshot, reminder, Date.parse("2026-03-26T18:31:00.000Z"))).toBe(true);
    expect(
      shouldReopenReminderForSnapshot(
        {
          ...overdueSnapshot,
          timerEndsAt: "2026-03-26T18:35:00.000Z"
        },
        reminder,
        Date.parse("2026-03-26T18:31:00.000Z")
      )
    ).toBe(false);
    expect(
      shouldReopenReminderForSnapshot(
        {
          ...overdueSnapshot,
          paused: true,
          timerEndsAt: undefined,
          pausedRemainingMs: 60_000
        },
        reminder,
        Date.parse("2026-03-26T18:31:00.000Z")
      )
    ).toBe(false);
  });
});
