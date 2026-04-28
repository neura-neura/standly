import { describe, expect, it } from "vitest";
import { HybridLogicalClock } from "../src/clock";
import { scientificProfiles } from "../src/science";
import { createIdleSnapshot, applyTrackingCommand, advanceTracking } from "../src/tracking";
import { createEmptySummary, mergeSummaries, resolveLiveEventEndedAt, summarizeEvent, summarizeEvents } from "../src/stats";

describe("hybrid logical clock", () => {
  it("ticks monotonically", () => {
    const clock = new HybridLogicalClock("desktop-a", 1000);
    const first = clock.tick(1000);
    const second = clock.tick(1000);
    expect(first).not.toEqual(second);
  });

  it("merges remote values", () => {
    const clock = new HybridLogicalClock("desktop-a", 1000);
    const merged = clock.merge("2000-3-phone", 2000);
    expect(merged.startsWith("2000-4-desktop-a")).toBe(true);
  });
});

describe("tracking engine", () => {
  it("starts a scientific profile and advances to next phase", () => {
    const profile = scientificProfiles.find((item) => item.id === "scientific-balance-20-8-2");
    expect(profile).toBeTruthy();
    const profiles = new Map([[profile!.id, profile!]]);
    const started = applyTrackingCommand(
      createIdleSnapshot(),
      {
        action: "START",
        profileId: profile!.id,
        issuedAt: "2026-03-25T10:00:00.000Z"
      },
      profiles
    );

    expect(started.snapshot.currentState).toBe("sitting");
    const advanced = advanceTracking(started.snapshot, profile!, "2026-03-25T10:20:00.000Z");
    expect(advanced.snapshot.currentState).toBe("standing");
  });

  it("resumes from idle by starting the first available profile", () => {
    const profile = scientificProfiles.find((item) => item.id === "scientific-microbreak-30-3");
    expect(profile).toBeTruthy();
    const profiles = new Map([[profile!.id, profile!]]);

    const resumed = applyTrackingCommand(
      createIdleSnapshot(),
      {
        action: "RESUME",
        issuedAt: "2026-03-25T10:00:00.000Z"
      },
      profiles
    );

    expect(resumed.snapshot.profileId).toBe(profile!.id);
    expect(resumed.snapshot.currentState).toBe("sitting");
    expect(resumed.snapshot.paused).toBe(false);
  });

  it("switches profile without auto-starting the timer", () => {
    const profile = scientificProfiles.find((item) => item.id === "scientific-balance-20-8-2");
    expect(profile).toBeTruthy();
    const profiles = new Map([[profile!.id, profile!]]);

    const switched = applyTrackingCommand(
      createIdleSnapshot(),
      {
        action: "SWITCH_PROFILE",
        profileId: profile!.id,
        issuedAt: "2026-03-25T10:00:00.000Z"
      },
      profiles
    );

    expect(switched.snapshot.profileId).toBe(profile!.id);
    expect(switched.snapshot.paused).toBe(true);
    expect(switched.snapshot.timerEndsAt).toBeUndefined();
    expect(switched.snapshot.startedAt).toBeUndefined();
    expect(switched.emittedEvents).toHaveLength(0);
  });

  it("starts from the beginning when resuming a selected but not started profile", () => {
    const profile = scientificProfiles.find((item) => item.id === "scientific-balance-20-8-2");
    expect(profile).toBeTruthy();
    const profiles = new Map([[profile!.id, profile!]]);

    const selected = applyTrackingCommand(
      createIdleSnapshot(),
      {
        action: "SWITCH_PROFILE",
        profileId: profile!.id,
        issuedAt: "2026-03-25T10:00:00.000Z"
      },
      profiles
    );
    const resumed = applyTrackingCommand(
      selected.snapshot,
      {
        action: "RESUME",
        profileId: profile!.id,
        issuedAt: "2026-03-25T10:01:00.000Z"
      },
      profiles
    );

    expect(resumed.snapshot.paused).toBe(false);
    expect(resumed.snapshot.currentState).toBe("sitting");
    expect(resumed.snapshot.startedAt).toBe("2026-03-25T10:01:00.000Z");
    expect(resumed.snapshot.timerEndsAt).toBe("2026-03-25T10:21:00.000Z");
  });

  it("starts correctly even if a selected profile kept stale start markers", () => {
    const profile = scientificProfiles.find((item) => item.id === "scientific-balance-20-8-2");
    expect(profile).toBeTruthy();
    const profiles = new Map([[profile!.id, profile!]]);

    const resumed = applyTrackingCommand(
      {
        profileId: profile!.id,
        stageIndex: 0,
        phaseIndex: 0,
        currentState: "sitting",
        currentRoute: "desktop",
        paused: true,
        startedAt: "2026-03-25T09:00:00.000Z",
        phaseStartedAt: "2026-03-25T09:00:00.000Z"
      },
      {
        action: "RESUME",
        profileId: profile!.id,
        issuedAt: "2026-03-25T10:01:00.000Z"
      },
      profiles
    );

    expect(resumed.snapshot.paused).toBe(false);
    expect(resumed.snapshot.startedAt).toBe("2026-03-25T10:01:00.000Z");
    expect(resumed.snapshot.phaseStartedAt).toBe("2026-03-25T10:01:00.000Z");
    expect(resumed.snapshot.timerEndsAt).toBe("2026-03-25T10:21:00.000Z");
  });

  it("pauses a running timer and resumes with the remaining time", () => {
    const profile = scientificProfiles.find((item) => item.id === "scientific-balance-20-8-2");
    expect(profile).toBeTruthy();
    const profiles = new Map([[profile!.id, profile!]]);

    const started = applyTrackingCommand(
      createIdleSnapshot(),
      {
        action: "START",
        profileId: profile!.id,
        issuedAt: "2026-03-25T10:00:00.000Z"
      },
      profiles
    );
    const paused = applyTrackingCommand(
      started.snapshot,
      {
        action: "PAUSE_ALL",
        issuedAt: "2026-03-25T10:10:00.000Z"
      },
      profiles
    );
    const resumed = applyTrackingCommand(
      paused.snapshot,
      {
        action: "RESUME",
        profileId: profile!.id,
        issuedAt: "2026-03-25T10:15:00.000Z"
      },
      profiles
    );

    expect(paused.snapshot.paused).toBe(true);
    expect(paused.snapshot.currentState).toBe("sitting");
    expect(paused.snapshot.pausedRemainingMs).toBe(10 * 60_000);
    expect(resumed.snapshot.paused).toBe(false);
    expect(resumed.snapshot.timerEndsAt).toBe("2026-03-25T10:25:00.000Z");
  });

  it("resumes with millisecond precision from the paused remainder", () => {
    const profile = scientificProfiles.find((item) => item.id === "scientific-balance-20-8-2");
    expect(profile).toBeTruthy();
    const profiles = new Map([[profile!.id, profile!]]);

    const resumed = applyTrackingCommand(
      {
        profileId: profile!.id,
        stageIndex: 0,
        phaseIndex: 1,
        phaseStartedAt: "2026-03-25T10:00:00.000Z",
        currentState: "standing",
        currentRoute: "desktop",
        startedAt: "2026-03-25T10:00:00.000Z",
        paused: true,
        pausedRemainingMs: 480_123
      },
      {
        action: "RESUME",
        profileId: profile!.id,
        remainingMs: 480_123,
        issuedAt: "2026-03-25T10:10:00.000Z"
      },
      profiles
    );

    expect(resumed.snapshot.timerEndsAt).toBe("2026-03-25T10:18:00.123Z");
  });

  it("skips to the next phase while paused without auto-starting the timer", () => {
    const profile = scientificProfiles.find((item) => item.id === "scientific-balance-20-8-2");
    expect(profile).toBeTruthy();
    const profiles = new Map([[profile!.id, profile!]]);

    const started = applyTrackingCommand(
      createIdleSnapshot(),
      {
        action: "START",
        profileId: profile!.id,
        issuedAt: "2026-03-25T10:00:00.000Z"
      },
      profiles
    );
    const paused = applyTrackingCommand(
      started.snapshot,
      {
        action: "PAUSE_ALL",
        issuedAt: "2026-03-25T10:10:00.000Z"
      },
      profiles
    );
    const skipped = applyTrackingCommand(
      paused.snapshot,
      {
        action: "SKIP_PHASE",
        issuedAt: "2026-03-25T10:11:00.000Z"
      },
      profiles
    );

    expect(skipped.snapshot.paused).toBe(true);
    expect(skipped.snapshot.currentState).toBe("standing");
    expect(skipped.snapshot.timerEndsAt).toBeUndefined();
    expect(skipped.snapshot.pausedRemainingMs).toBe(8 * 60_000);
  });

  it("stops tracking while preserving the selected profile for the next start", () => {
    const profile = scientificProfiles.find((item) => item.id === "scientific-microbreak-30-3");
    expect(profile).toBeTruthy();
    const profiles = new Map([[profile!.id, profile!]]);

    const started = applyTrackingCommand(
      createIdleSnapshot(),
      {
        action: "START",
        profileId: profile!.id,
        issuedAt: "2026-03-25T10:00:00.000Z"
      },
      profiles
    );
    const stopped = applyTrackingCommand(
      started.snapshot,
      {
        action: "STOP",
        issuedAt: "2026-03-25T10:01:00.000Z"
      },
      profiles
    );

    expect(stopped.snapshot.profileId).toBe(profile!.id);
    expect(stopped.snapshot.currentState).toBe("sitting");
    expect(stopped.snapshot.phaseIndex).toBe(0);
    expect(stopped.snapshot.paused).toBe(true);
    expect(stopped.snapshot.timerEndsAt).toBeUndefined();
    expect(stopped.snapshot.startedAt).toBeUndefined();
  });

  it("restarts the same selected profile after stop instead of falling back to the first profile", () => {
    const primary = scientificProfiles.find((item) => item.id === "scientific-microbreak-30-3");
    const secondary = scientificProfiles.find((item) => item.id === "scientific-balance-20-8-2");
    expect(primary).toBeTruthy();
    expect(secondary).toBeTruthy();
    const profiles = new Map([
      [primary!.id, primary!],
      [secondary!.id, secondary!]
    ]);

    const selected = applyTrackingCommand(
      createIdleSnapshot(),
      {
        action: "SWITCH_PROFILE",
        profileId: secondary!.id,
        issuedAt: "2026-03-25T10:00:00.000Z"
      },
      profiles
    );
    const stopped = applyTrackingCommand(
      selected.snapshot,
      {
        action: "STOP",
        issuedAt: "2026-03-25T10:01:00.000Z"
      },
      profiles
    );
    const resumed = applyTrackingCommand(
      stopped.snapshot,
      {
        action: "RESUME",
        issuedAt: "2026-03-25T10:02:00.000Z"
      },
      profiles
    );

    expect(stopped.snapshot.profileId).toBe(secondary!.id);
    expect(resumed.snapshot.profileId).toBe(secondary!.id);
    expect(resumed.snapshot.currentState).toBe("sitting");
    expect(resumed.snapshot.timerEndsAt).toBe("2026-03-25T10:22:00.000Z");
  });

  it("ignores repeated stop commands once tracking is already stopped", () => {
    const profile = scientificProfiles.find((item) => item.id === "scientific-balance-20-8-2");
    expect(profile).toBeTruthy();
    const profiles = new Map([[profile!.id, profile!]]);

    const selected = applyTrackingCommand(
      createIdleSnapshot(),
      {
        action: "SWITCH_PROFILE",
        profileId: profile!.id,
        issuedAt: "2026-03-25T10:00:00.000Z"
      },
      profiles
    );
    const stopped = applyTrackingCommand(
      selected.snapshot,
      {
        action: "STOP",
        issuedAt: "2026-03-25T10:01:00.000Z"
      },
      profiles
    );
    const stoppedAgain = applyTrackingCommand(
      stopped.snapshot,
      {
        action: "STOP",
        issuedAt: "2026-03-25T10:02:00.000Z"
      },
      profiles
    );

    expect(stoppedAgain.snapshot).toEqual(stopped.snapshot);
    expect(stoppedAgain.emittedEvents).toHaveLength(0);
  });
});

describe("stats", () => {
  it("aggregates timed events by state", () => {
    const summary = summarizeEvents(
      [
        {
          id: "1",
          state: "moving",
          startedAt: "2026-03-25T10:00:00.000Z",
          endedAt: "2026-03-25T10:05:00.000Z",
          actorType: "manual",
          metadata: {}
        },
        {
          id: "2",
          state: "sitting",
          startedAt: "2026-03-25T10:05:00.000Z",
          endedAt: "2026-03-25T10:35:00.000Z",
          actorType: "scheduled",
          metadata: { cycleCompleted: true }
        }
      ],
      "2026-03-25"
    );

    expect(summary.movingMinutes).toBe(5);
    expect(summary.sittingMinutes).toBe(30);
    expect(summary.cyclesCompleted).toBe(1);
  });

  it("adds live minutes for an open event and clamps overdue phases at timer end", () => {
    const openEvent = {
      id: "open-1",
      state: "sitting" as const,
      startedAt: "2026-03-25T10:00:00.000Z",
      actorType: "manual" as const,
      metadata: {}
    };
    const base = summarizeEvents(
      [
        {
          id: "closed-1",
          state: "moving",
          startedAt: "2026-03-25T09:00:00.000Z",
          endedAt: "2026-03-25T09:05:00.000Z",
          actorType: "manual",
          metadata: {}
        }
      ],
      "2026-03-25"
    );
    const live = summarizeEvent(
      openEvent,
      "2026-03-25",
      resolveLiveEventEndedAt(
        {
          paused: false,
          timerEndsAt: "2026-03-25T10:20:00.000Z"
        },
        "2026-03-25T10:30:00.000Z"
      )
    );

    const merged = mergeSummaries(base, live);

    expect(merged.movingMinutes).toBe(5);
    expect(merged.sittingMinutes).toBe(20);
  });

  it("does not add live minutes when an open event has no elapsed time", () => {
    const live = summarizeEvent(
      {
        id: "open-2",
        state: "paused",
        startedAt: "2026-03-25T10:00:00.000Z",
        actorType: "manual",
        metadata: {}
      },
      "2026-03-25",
      resolveLiveEventEndedAt(
        {
          paused: true
        },
        "2026-03-25T10:00:00.000Z"
      )
    );

    expect(live).toEqual(createEmptySummary("2026-03-25"));
  });
});
