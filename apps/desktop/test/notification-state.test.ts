import { describe, expect, it } from "vitest";
import type { EngineSnapshot } from "@standly/domain";
import {
  buildPhaseTransitionNotificationModel,
  buildTrackingPausedNotificationModel,
  reconcileNotificationModel
} from "../src/main/notification-state";

const createSnapshot = (overrides: Partial<EngineSnapshot> = {}): EngineSnapshot => ({
  profileId: "scientific-balance-20-8-2",
  stageIndex: 0,
  phaseIndex: 0,
  phaseStartedAt: "2026-03-26T18:00:00.000Z",
  timerEndsAt: "2026-03-26T18:20:00.000Z",
  currentState: "sitting",
  currentRoute: "desktop",
  startedAt: "2026-03-26T18:00:00.000Z",
  paused: false,
  ...overrides
});

describe("notification state reconciliation", () => {
  it("updates a paused notification to the new phase after skipping while paused", () => {
    const pausedSnapshot = createSnapshot({
      paused: true,
      timerEndsAt: undefined,
      pausedRemainingMs: 600_000
    });
    const current = buildTrackingPausedNotificationModel(pausedSnapshot, {
      phaseLabel: "Stand up",
      durationMinutes: 8
    });

    const skippedPausedSnapshot = createSnapshot({
      phaseIndex: 1,
      currentState: "standing",
      paused: true,
      timerEndsAt: undefined,
      pausedRemainingMs: 480_000
    });

    const reconciled = reconcileNotificationModel(
      skippedPausedSnapshot,
      current,
      {
        phaseLabel: "Walk",
        durationMinutes: 2
      }
    );

    expect(reconciled?.reason).toBe("tracking_paused");
    expect(reconciled?.state).toBe("standing");
    expect(reconciled?.pausedRemainingMs).toBe(480_000);
    expect(reconciled?.phaseLabel).toBe("Walk");
  });

  it("dismisses a phase transition notification once the timer is running again", () => {
    const overdueSnapshot = createSnapshot({
      timerEndsAt: "2026-03-26T18:19:00.000Z"
    });
    const current = buildPhaseTransitionNotificationModel(
      overdueSnapshot,
      {
        state: "standing",
        phaseLabel: "Stand up",
        durationMinutes: 8
      },
      Date.parse("2026-03-26T18:20:00.000Z")
    );

    const runningSnapshot = createSnapshot({
      phaseIndex: 1,
      currentState: "standing",
      timerEndsAt: "2026-03-26T18:28:00.000Z"
    });

    expect(
      reconcileNotificationModel(
        runningSnapshot,
        current,
        {
          state: "moving",
          phaseLabel: "Walk",
          durationMinutes: 2
        },
        Date.parse("2026-03-26T18:20:00.000Z")
      )
    ).toBeUndefined();
  });
});
