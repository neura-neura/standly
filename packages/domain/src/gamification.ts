import type { TrackingEvent, TrackingState } from "@standly/contracts";

export interface EconomyRuleSet {
  cycleCompletedPoints: number;
  movingMinutePoints: number;
  standingMinutePoints: number;
  manualSittingPenaltyPerHour: number;
  manualSittingGraceMinutes: number;
}

export const defaultEconomyRuleSet: EconomyRuleSet = {
  cycleCompletedPoints: 10,
  movingMinutePoints: 2,
  standingMinutePoints: 0,
  manualSittingPenaltyPerHour: -5,
  manualSittingGraceMinutes: 30
};

const stateBucket: Record<TrackingState, "moving" | "standing" | "sitting" | "paused"> = {
  sitting: "sitting",
  standing: "standing",
  moving: "moving",
  paused: "paused",
  manual_sit_indefinite: "sitting",
  manual_stand_indefinite: "standing",
  manual_move_indefinite: "moving"
};

export const scoreEvent = (event: TrackingEvent, rules = defaultEconomyRuleSet): number => {
  let score = 0;

  if (event.metadata.cycleCompleted === true) {
    score += rules.cycleCompletedPoints;
  }

  if (!event.endedAt) {
    return score;
  }

  const minutes = Math.max(
    0,
    Math.round((new Date(event.endedAt).getTime() - new Date(event.startedAt).getTime()) / 60_000)
  );

  switch (stateBucket[event.state]) {
    case "moving":
      score += minutes * rules.movingMinutePoints;
      break;
    case "standing":
      score += minutes * rules.standingMinutePoints;
      break;
    case "sitting":
      if (event.state === "manual_sit_indefinite" && minutes > rules.manualSittingGraceMinutes) {
        const penaltyHours = Math.ceil((minutes - rules.manualSittingGraceMinutes) / 60);
        score += penaltyHours * rules.manualSittingPenaltyPerHour;
      }
      break;
    default:
      break;
  }

  return score;
};
