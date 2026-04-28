import type { SyncOperation } from "@standly/contracts";
import { compareHlc } from "./clock";

const actorPriority: Record<SyncOperation["actorType"], number> = {
  manual: 4,
  telegram: 3,
  scheduled: 2,
  idle: 1,
  system: 0,
  admin: 5
};

export const compareOperations = (left: SyncOperation, right: SyncOperation): number => {
  const hlcCompare = compareHlc(left.hlc, right.hlc);
  if (hlcCompare !== 0) {
    return hlcCompare;
  }

  const actorCompare = actorPriority[right.actorType] - actorPriority[left.actorType];
  if (actorCompare !== 0) {
    return actorCompare;
  }

  return left.opId.localeCompare(right.opId);
};

export const mergeSettingsByField = <
  T extends Record<string, unknown>,
  M extends Record<keyof T, string | undefined>
>(
  current: T,
  incoming: Partial<T>,
  currentHlcByField: M,
  incomingHlc: string
): { next: T; fieldHlc: M } => {
  const next = { ...current };
  const fieldHlc = { ...currentHlcByField } as M;

  for (const [key, value] of Object.entries(incoming) as [keyof T, T[keyof T]][]) {
    const existingHlc = fieldHlc[key];
    if (!existingHlc || compareHlc(existingHlc, incomingHlc) <= 0) {
      next[key] = value;
      fieldHlc[key] = incomingHlc as M[keyof T];
    }
  }

  return { next, fieldHlc };
};
