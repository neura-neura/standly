import { Injectable } from "@nestjs/common";
import type { ActorType, SyncOperation, TrackingCommand } from "@standly/contracts";
import { applyTrackingCommand, createIdleSnapshot, HybridLogicalClock } from "@standly/domain";
import { ulid } from "ulid";
import { StandlyGateway } from "../gateway/standly.gateway.js";
import { StoreService } from "./store.service.js";

interface DispatchOptions {
  actorType?: ActorType;
  existingOperation?: SyncOperation;
  persistSyncOperation?: boolean;
  originDeviceId?: string;
  emitGateway?: boolean;
}

@Injectable()
export class TrackingDispatchService {
  private readonly clock = new HybridLogicalClock("server");

  constructor(
    private readonly store: StoreService,
    private readonly gateway: StandlyGateway
  ) {}

  public dispatchCommand(userId: string, command: TrackingCommand, options: DispatchOptions = {}) {
    const actorType = options.actorType ?? "manual";
    const current = this.store.snapshots.get(userId) ?? createIdleSnapshot();
    const result = applyTrackingCommand(current, command, this.store.getProfileMap(userId));

    this.store.setSnapshot(userId, result.snapshot);
    for (const event of result.emittedEvents) {
      this.store.appendEvent(userId, event);
    }

    const syncOperation =
      options.existingOperation ??
      (options.persistSyncOperation === false ? undefined : this.persistSyncOperation(userId, command, result.snapshot, actorType));

    if (options.emitGateway !== false) {
      if (syncOperation) {
        this.emitToUser(userId, options.originDeviceId, "sync.applied", {
          userId,
          count: 1,
          originDeviceId: syncOperation.deviceId
        });
      }

      this.emitToUser(userId, options.originDeviceId, "state.updated", {
        userId,
        snapshot: result.snapshot,
        events: result.emittedEvents
      });
      this.emitToUser(userId, options.originDeviceId, "stats.updated", {
        userId,
        day: this.store.getSummaryForPeriod(userId, "day"),
        week: this.store.getSummaryForPeriod(userId, "week"),
        month: this.store.getSummaryForPeriod(userId, "month")
      });

      if (command.route) {
        this.emitToUser(userId, options.originDeviceId, "notification.route.updated", {
          userId,
          route: command.route
        });
      }
    }

    this.enqueueTelegramNotifications(userId, command, result, actorType);
    return {
      ...result,
      syncOperation
    };
  }

  public resolveActorType(actorHeader: string | undefined): ActorType {
    if (actorHeader === "telegram") {
      return "telegram";
    }
    if (actorHeader === "idle") {
      return "idle";
    }
    if (actorHeader === "admin") {
      return "admin";
    }
    if (actorHeader === "scheduled") {
      return "scheduled";
    }
    return "manual";
  }

  private persistSyncOperation(userId: string, command: TrackingCommand, snapshot: ReturnType<typeof createIdleSnapshot>, actorType: ActorType) {
    const syncedCommand =
      snapshot.profileId &&
      (command.action === "START" || command.action === "RESUME" || command.action === "SWITCH_PROFILE")
        ? {
            ...command,
            profileId: snapshot.profileId
          }
        : command;

    const operation: SyncOperation = {
      opId: ulid(),
      userId,
      deviceId: "server",
      hlc: this.clock.tick(new Date(command.issuedAt).getTime()),
      entityType: "tracking_command",
      entityId: command.action,
      opType: "dispatch",
      actorType,
      payload: syncedCommand,
      createdAt: command.issuedAt
    };
    this.store.pushSyncOperations(userId, [operation]);
    return operation;
  }

  private emitToUser(userId: string, originDeviceId: string | undefined, topic: string, payload: unknown) {
    if (originDeviceId) {
      this.gateway.emitToUserExceptDevice(userId, originDeviceId, topic, payload);
      return;
    }
    this.gateway.emitToUser(userId, topic, payload);
  }

  private enqueueTelegramNotifications(
    userId: string,
    command: TrackingCommand,
    result: ReturnType<typeof applyTrackingCommand>,
    actorType: ActorType
  ) {
    const routeAllowsTelegram =
      result.snapshot.currentRoute === "telegram" || result.snapshot.currentRoute === "both";

    if (!routeAllowsTelegram || actorType === "telegram") {
      return;
    }

    if (command.action === "ROUTE_NOTIFICATIONS" && command.route) {
      this.store.enqueueTelegramNotification(userId, {
        type: "route",
        route: command.route,
        reason: "route_changed",
        actorType
      });
    }

    const nextStateEvent = result.emittedEvents.at(-1);
    if (!nextStateEvent || command.action === "ROUTE_NOTIFICATIONS") {
      return;
    }

    const durationMinutes =
      result.snapshot.timerEndsAt && nextStateEvent.startedAt
        ? Math.max(
            0,
            Math.round(
              (new Date(result.snapshot.timerEndsAt).getTime() - new Date(nextStateEvent.startedAt).getTime()) /
                60_000
            )
          )
        : undefined;

    this.store.enqueueTelegramNotification(userId, {
      type: "state",
      state: nextStateEvent.state,
      profileId: result.snapshot.profileId,
      durationMinutes,
      reason:
        typeof nextStateEvent.metadata.reason === "string"
          ? nextStateEvent.metadata.reason
          : command.action.toLowerCase(),
      actorType
    });
  }
}
