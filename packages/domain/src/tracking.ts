import type {
  NotificationRoute,
  Profile,
  ProfilePhase,
  TrackingCommand,
  TrackingEvent,
  TrackingState
} from "@standly/contracts";
import { ulid } from "ulid";

export interface EngineSnapshot {
  profileId?: string;
  stageIndex: number;
  phaseIndex: number;
  phaseStartedAt?: string;
  timerEndsAt?: string;
  pausedRemainingMs?: number;
  currentState: TrackingState;
  currentRoute: NotificationRoute;
  startedAt?: string;
  paused: boolean;
  manualOverride?: Extract<
    TrackingState,
    "manual_sit_indefinite" | "manual_stand_indefinite" | "manual_move_indefinite"
  >;
  snoozedUntil?: string;
}

export interface CommandResult {
  snapshot: EngineSnapshot;
  emittedEvents: TrackingEvent[];
}

const manualStateToBaseState: Record<
  Extract<
    TrackingState,
    "manual_sit_indefinite" | "manual_stand_indefinite" | "manual_move_indefinite"
  >,
  TrackingState
> = {
  manual_sit_indefinite: "sitting",
  manual_stand_indefinite: "standing",
  manual_move_indefinite: "moving"
};

const phaseKindToState = (phase: ProfilePhase): TrackingState => phase.kind;
const addMinutes = (iso: string, minutes: number): string =>
  new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();

const createEvent = (
  state: TrackingState,
  issuedAt: string,
  actorType: TrackingEvent["actorType"],
  profileId?: string,
  route?: NotificationRoute,
  metadata: Record<string, unknown> = {}
): TrackingEvent => ({
  id: ulid(),
  state,
  startedAt: issuedAt,
  actorType,
  profileId,
  route,
  metadata
});

export const createIdleSnapshot = (): EngineSnapshot => ({
  stageIndex: 0,
  phaseIndex: 0,
  currentState: "paused",
  currentRoute: "desktop",
  paused: true
});

const getActiveStage = (profile: Profile, stageIndex: number) =>
  profile.stages[Math.min(stageIndex, profile.stages.length - 1)];

const getActivePhase = (profile: Profile, stageIndex: number, phaseIndex: number) => {
  const stage = getActiveStage(profile, stageIndex);
  return stage?.phases[Math.min(phaseIndex, stage.phases.length - 1)];
};

const getSnapshotPhaseDurationMs = (
  snapshot: EngineSnapshot,
  profiles: Map<string, Profile>
) => {
  if (!snapshot.profileId) {
    return undefined;
  }
  const profile = profiles.get(snapshot.profileId);
  const phase = profile ? getActivePhase(profile, snapshot.stageIndex, snapshot.phaseIndex) : undefined;
  return phase ? phase.durationMinutes * 60_000 : undefined;
};

const isPendingProfileStart = (snapshot: EngineSnapshot) =>
  Boolean(
    snapshot.profileId &&
      snapshot.paused &&
      !snapshot.manualOverride &&
      !snapshot.timerEndsAt &&
      !snapshot.pausedRemainingMs
  );

const isStoppedSnapshot = (snapshot: EngineSnapshot) =>
  Boolean(
    snapshot.paused &&
      !snapshot.manualOverride &&
      !snapshot.timerEndsAt &&
      !snapshot.pausedRemainingMs &&
      !snapshot.startedAt
  );

export const startTracking = (
  profile: Profile,
  issuedAt: string,
  route: NotificationRoute = "desktop"
): CommandResult => {
  const firstPhase = getActivePhase(profile, 0, 0);
  if (!firstPhase) {
    throw new Error(`Profile ${profile.id} does not contain phases`);
  }

  const snapshot: EngineSnapshot = {
    profileId: profile.id,
    stageIndex: 0,
    phaseIndex: 0,
    phaseStartedAt: issuedAt,
    timerEndsAt: addMinutes(issuedAt, firstPhase.durationMinutes),
    pausedRemainingMs: undefined,
    currentState: phaseKindToState(firstPhase),
    currentRoute: route,
    startedAt: issuedAt,
    paused: false
  };

  return {
    snapshot,
    emittedEvents: [createEvent(snapshot.currentState, issuedAt, "manual", profile.id, route, { reason: "start" })]
  };
};

export const advanceTracking = (
  snapshot: EngineSnapshot,
  profile: Profile,
  issuedAt: string,
  options?: {
    force?: boolean;
    keepPaused?: boolean;
  }
): CommandResult => {
  if (!options?.force && (snapshot.paused || snapshot.manualOverride || !snapshot.timerEndsAt)) {
    return { snapshot, emittedEvents: [] };
  }

  if (!options?.force && snapshot.timerEndsAt && new Date(snapshot.timerEndsAt).getTime() > new Date(issuedAt).getTime()) {
    return { snapshot, emittedEvents: [] };
  }

  const stage = getActiveStage(profile, snapshot.stageIndex);
  if (!stage) {
    return { snapshot, emittedEvents: [] };
  }

  const nextPhaseIndex = (snapshot.phaseIndex + 1) % stage.phases.length;
  const cycled = nextPhaseIndex === 0;
  const nextStageIndex =
    cycled && snapshot.stageIndex < profile.stages.length - 1
      ? snapshot.stageIndex + 1
      : snapshot.stageIndex;
  const nextStage = getActiveStage(profile, nextStageIndex);
  const nextPhase = nextStage?.phases[nextPhaseIndex];

  if (!nextPhase) {
    return { snapshot, emittedEvents: [] };
  }

  const nextDurationMs = nextPhase.durationMinutes * 60_000;
  const nextSnapshot: EngineSnapshot = {
    ...snapshot,
    stageIndex: nextStageIndex,
    phaseIndex: nextPhaseIndex,
    phaseStartedAt: issuedAt,
    timerEndsAt: options?.keepPaused ? undefined : addMinutes(issuedAt, nextPhase.durationMinutes),
    pausedRemainingMs: options?.keepPaused ? nextDurationMs : undefined,
    currentState: phaseKindToState(nextPhase),
    paused: options?.keepPaused ? true : snapshot.paused,
    manualOverride: undefined,
    snoozedUntil: undefined
  };

  return {
    snapshot: nextSnapshot,
    emittedEvents: options?.keepPaused
      ? []
      : [
          createEvent(nextSnapshot.currentState, issuedAt, "scheduled", profile.id, snapshot.currentRoute, {
            reason: cycled ? "cycle_completed" : "phase_advanced",
            cycleCompleted: cycled
          })
        ]
  };
};

export const applyTrackingCommand = (
  snapshot: EngineSnapshot,
  command: TrackingCommand,
  profiles: Map<string, Profile>
): CommandResult => {
  const firstProfile = profiles.values().next().value as Profile | undefined;
  const buildPendingSelectionSnapshot = (profile?: Profile): EngineSnapshot => {
    if (!profile) {
      return {
        ...createIdleSnapshot(),
        currentRoute: snapshot.currentRoute
      };
    }

    const firstPhase = getActivePhase(profile, 0, 0);
    if (!firstPhase) {
      return {
        ...createIdleSnapshot(),
        currentRoute: snapshot.currentRoute
      };
    }

    return {
      profileId: profile.id,
      stageIndex: 0,
      phaseIndex: 0,
      currentState: phaseKindToState(firstPhase),
      currentRoute: snapshot.currentRoute,
      paused: true,
      startedAt: undefined,
      phaseStartedAt: undefined,
      timerEndsAt: undefined,
      pausedRemainingMs: undefined,
      manualOverride: undefined,
      snoozedUntil: undefined
    };
  };

  switch (command.action) {
    case "START": {
      const profile = command.profileId ? profiles.get(command.profileId) : firstProfile;
      return profile ? startTracking(profile, command.issuedAt, snapshot.currentRoute) : { snapshot, emittedEvents: [] };
    }
    case "PAUSE_ALL":
      return {
        snapshot: {
          ...snapshot,
          paused: true,
          pausedRemainingMs: snapshot.timerEndsAt
            ? Math.max(1_000, new Date(snapshot.timerEndsAt).getTime() - new Date(command.issuedAt).getTime())
            : snapshot.pausedRemainingMs ?? getSnapshotPhaseDurationMs(snapshot, profiles),
          timerEndsAt: undefined,
          snoozedUntil: undefined
        },
        emittedEvents: [
          createEvent("paused", command.issuedAt, "manual", snapshot.profileId, snapshot.currentRoute, {
            reason: "pause",
            pausedState: snapshot.currentState
          })
        ]
      };
    case "STOP": {
      if (isStoppedSnapshot(snapshot)) {
        return { snapshot, emittedEvents: [] };
      }

      const selectedProfile =
        (snapshot.profileId ? profiles.get(snapshot.profileId) : undefined) ??
        (command.profileId ? profiles.get(command.profileId) : undefined);
      return {
        snapshot: buildPendingSelectionSnapshot(selectedProfile),
        emittedEvents: [
          createEvent("paused", command.issuedAt, "manual", snapshot.profileId, snapshot.currentRoute, {
            reason: "stop"
          })
        ]
      };
    }
    case "RESUME": {
      if (snapshot.manualOverride) {
        const resumedManual: EngineSnapshot = {
          ...snapshot,
          paused: false,
          currentState: snapshot.manualOverride,
          phaseStartedAt: command.issuedAt,
          timerEndsAt: undefined,
          pausedRemainingMs: undefined,
          snoozedUntil: undefined
        };

        return {
          snapshot: resumedManual,
          emittedEvents: [
            createEvent(resumedManual.currentState, command.issuedAt, "manual", snapshot.profileId, resumedManual.currentRoute, {
              reason: "resume"
            })
          ]
        };
      }

      const profile =
        (command.profileId ? profiles.get(command.profileId) : undefined) ??
        (snapshot.profileId ? profiles.get(snapshot.profileId) : undefined) ??
        firstProfile;

      if (!profile) {
        return { snapshot, emittedEvents: [] };
      }

      if (isPendingProfileStart(snapshot)) {
        return startTracking(profile, command.issuedAt, snapshot.currentRoute);
      }

      if (!snapshot.profileId || snapshot.profileId !== profile.id) {
        return startTracking(profile, command.issuedAt, snapshot.currentRoute);
      }

      const currentPhase = getActivePhase(profile, snapshot.stageIndex, snapshot.phaseIndex);
      if (!currentPhase) {
        return startTracking(profile, command.issuedAt, snapshot.currentRoute);
      }

      const resumed: EngineSnapshot = {
        ...snapshot,
        paused: false,
        manualOverride: undefined,
        currentState: phaseKindToState(currentPhase),
        phaseStartedAt: command.issuedAt,
        timerEndsAt: new Date(
          new Date(command.issuedAt).getTime() + (command.remainingMs ?? snapshot.pausedRemainingMs ?? currentPhase.durationMinutes * 60_000)
        ).toISOString(),
        pausedRemainingMs: undefined,
        snoozedUntil: undefined
      };

      return {
        snapshot: resumed,
        emittedEvents: [
          createEvent(resumed.currentState, command.issuedAt, "manual", snapshot.profileId, resumed.currentRoute, {
            reason: "resume"
          })
        ]
      };
    }
    case "SNOOZE": {
      const snoozeMinutes = command.snoozeMinutes ?? 5;
      return {
        snapshot: {
          ...snapshot,
          snoozedUntil: addMinutes(command.issuedAt, snoozeMinutes),
          timerEndsAt: addMinutes(command.issuedAt, snoozeMinutes),
          pausedRemainingMs: undefined
        },
        emittedEvents: [
          createEvent(snapshot.currentState, command.issuedAt, "manual", snapshot.profileId, snapshot.currentRoute, {
            reason: "snooze",
            snoozeMinutes
          })
        ]
      };
    }
    case "SKIP_PHASE": {
      if (!snapshot.profileId) {
        return { snapshot, emittedEvents: [] };
      }
      const profile = profiles.get(snapshot.profileId);
      if (!profile) {
        return { snapshot, emittedEvents: [] };
      }
      return snapshot.paused
        ? advanceTracking(snapshot, profile, command.issuedAt, { force: true, keepPaused: true })
        : advanceTracking({ ...snapshot, timerEndsAt: command.issuedAt }, profile, command.issuedAt, { force: true });
    }
    case "SET_MANUAL_STATE": {
      if (!command.manualState || command.manualState === "paused") {
        return {
          snapshot: { ...snapshot, paused: true, timerEndsAt: undefined, pausedRemainingMs: undefined },
          emittedEvents: [createEvent("paused", command.issuedAt, "manual", snapshot.profileId, snapshot.currentRoute)]
        };
      }
      if (!command.manualState.startsWith("manual_")) {
        return { snapshot, emittedEvents: [] };
      }

      const manualState = command.manualState as NonNullable<EngineSnapshot["manualOverride"]>;
      const baseState = manualStateToBaseState[manualState];
      return {
        snapshot: {
          ...snapshot,
          paused: false,
          manualOverride: manualState,
          currentState: manualState,
          timerEndsAt: undefined,
          pausedRemainingMs: undefined,
          phaseStartedAt: command.issuedAt
        },
        emittedEvents: [
          createEvent(manualState, command.issuedAt, "manual", snapshot.profileId, snapshot.currentRoute, {
            baseState
          })
        ]
      };
    }
    case "SWITCH_PROFILE": {
      const profile = command.profileId ? profiles.get(command.profileId) : undefined;
      if (!profile) {
        return { snapshot, emittedEvents: [] };
      }

      const firstPhase = getActivePhase(profile, 0, 0);
      if (!firstPhase) {
        return { snapshot, emittedEvents: [] };
      }

      return {
        snapshot: {
          profileId: profile.id,
          stageIndex: 0,
          phaseIndex: 0,
          currentState: phaseKindToState(firstPhase),
          currentRoute: snapshot.currentRoute,
          paused: true,
          startedAt: undefined,
          phaseStartedAt: undefined,
          timerEndsAt: undefined,
          pausedRemainingMs: undefined,
          manualOverride: undefined,
          snoozedUntil: undefined
        },
        emittedEvents: []
      };
    }
    case "ROUTE_NOTIFICATIONS":
      return command.route
        ? {
            snapshot: { ...snapshot, currentRoute: command.route },
            emittedEvents: [
              createEvent(snapshot.currentState, command.issuedAt, "manual", snapshot.profileId, command.route, {
                reason: "route_changed"
              })
            ]
          }
        : { snapshot, emittedEvents: [] };
    default:
      return { snapshot, emittedEvents: [] };
  }
};
