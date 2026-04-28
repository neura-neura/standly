import type { StatsSummary, TrackingEvent } from "@standly/contracts";
import type { EngineSnapshot } from "./tracking";

const stateBucket: Record<string, keyof Omit<StatsSummary, "date" | "cyclesCompleted" | "streakDays" | "pointsDelta">> = {
  sitting: "sittingMinutes",
  standing: "standingMinutes",
  moving: "movingMinutes",
  paused: "pausedMinutes",
  manual_sit_indefinite: "sittingMinutes",
  manual_stand_indefinite: "standingMinutes",
  manual_move_indefinite: "movingMinutes"
};

export const createEmptySummary = (date: string): StatsSummary => ({
  date,
  sittingMinutes: 0,
  standingMinutes: 0,
  movingMinutes: 0,
  pausedMinutes: 0,
  cyclesCompleted: 0,
  streakDays: 0,
  pointsDelta: 0
});

export const mergeSummaries = (base: StatsSummary, delta: StatsSummary): StatsSummary => ({
  date: base.date,
  sittingMinutes: base.sittingMinutes + delta.sittingMinutes,
  standingMinutes: base.standingMinutes + delta.standingMinutes,
  movingMinutes: base.movingMinutes + delta.movingMinutes,
  pausedMinutes: base.pausedMinutes + delta.pausedMinutes,
  cyclesCompleted: base.cyclesCompleted + delta.cyclesCompleted,
  streakDays: Math.max(base.streakDays, delta.streakDays),
  pointsDelta: base.pointsDelta + delta.pointsDelta
});

export const resolveLiveEventEndedAt = (
  snapshot: Pick<EngineSnapshot, "paused" | "timerEndsAt"> | undefined,
  now = new Date().toISOString()
) => {
  if (!snapshot?.timerEndsAt || snapshot.paused) {
    return now;
  }

  return new Date(Math.min(new Date(now).getTime(), new Date(snapshot.timerEndsAt).getTime())).toISOString();
};

export const summarizeEvent = (event: TrackingEvent, date: string, endedAt?: string): StatsSummary => {
  const summary = createEmptySummary(date);
  const bucket = stateBucket[event.state];
  if (!bucket || !endedAt) {
    return summary;
  }

  const minutes = Math.max(
    0,
    Math.round((new Date(endedAt).getTime() - new Date(event.startedAt).getTime()) / 60_000)
  );
  summary[bucket] += minutes;

  if (event.metadata.cycleCompleted === true && event.endedAt) {
    summary.cyclesCompleted += 1;
  }

  return summary;
};

export const summarizeEvents = (events: TrackingEvent[], date: string): StatsSummary => {
  const summary = createEmptySummary(date);

  for (const event of events) {
    const contribution = summarizeEvent(event, date, event.endedAt);
    summary.sittingMinutes += contribution.sittingMinutes;
    summary.standingMinutes += contribution.standingMinutes;
    summary.movingMinutes += contribution.movingMinutes;
    summary.pausedMinutes += contribution.pausedMinutes;
    summary.cyclesCompleted += contribution.cyclesCompleted;
  }

  return summary;
};

export interface Insight {
  id: string;
  message: string;
  severity: "info" | "warning" | "success";
}

export const generateInsights = (today: StatsSummary, previousWeekAverage?: StatsSummary): Insight[] => {
  const insights: Insight[] = [];

  if (today.movingMinutes >= 15) {
    insights.push({
      id: "moving-goal",
      severity: "success",
      message: `Hoy ya acumulaste ${today.movingMinutes} minutos de movimiento.`
    });
  }

  if (today.sittingMinutes > today.standingMinutes + today.movingMinutes) {
    insights.push({
      id: "sitting-heavy",
      severity: "warning",
      message: "Hoy predominan demasiado los periodos sentado respecto a tiempo de pie y movimiento."
    });
  }

  if (previousWeekAverage && today.movingMinutes > previousWeekAverage.movingMinutes) {
    const delta =
      previousWeekAverage.movingMinutes === 0
        ? 100
        : Math.round(((today.movingMinutes - previousWeekAverage.movingMinutes) / previousWeekAverage.movingMinutes) * 100);
    insights.push({
      id: "moving-up",
      severity: "info",
      message: `Hoy vas ${delta}% arriba de tu promedio reciente de movimiento.`
    });
  }

  return insights;
};
