import { Body, Controller, Module, Post, Req, UseGuards } from "@nestjs/common";
import { syncExchangeRequestSchema, trackingCommandSchema } from "@standly/contracts";
import { StoreService } from "../core/store.service.js";
import { StandlyGateway } from "../gateway/standly.gateway.js";
import { TrackingDispatchService } from "../core/tracking-dispatch.service.js";
import { AuthenticatedRequest, JwtAuthGuard } from "./auth.module.js";

@Controller("sync")
@UseGuards(JwtAuthGuard)
export class SyncController {
  constructor(
    private readonly store: StoreService,
    private readonly gateway: StandlyGateway,
    private readonly dispatcher: TrackingDispatchService
  ) {}

  @Post("session")
  session(@Req() request: AuthenticatedRequest) {
    return this.store.createSyncSession(request.user!.sub);
  }

  @Post("exchange")
  exchange(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const payload = syncExchangeRequestSchema.parse(body);
    const userId = request.user!.sub;
    const validatedOperations = [];
    const rejected = [] as Array<{ opId: string; reason: string }>;

    for (const operation of payload.operations) {
      if (operation.entityType === "tracking_command") {
        const parsed = trackingCommandSchema.safeParse(operation.payload);
        if (!parsed.success) {
          rejected.push({
            opId: operation.opId,
            reason: "invalid_tracking_command"
          });
          continue;
        }
      }
      validatedOperations.push(operation);
    }

    const pushResult = this.store.pushSyncOperations(userId, validatedOperations);
    const appliedOperations = validatedOperations.filter((operation) => pushResult.applied.includes(operation.opId));

    for (const operation of appliedOperations) {
      if (operation.entityType !== "tracking_command") {
        continue;
      }
      const parsed = trackingCommandSchema.safeParse(operation.payload);
      if (!parsed.success) {
        continue;
      }
      this.dispatcher.dispatchCommand(userId, parsed.data, {
        actorType: operation.actorType,
        existingOperation: operation,
        persistSyncOperation: false,
        originDeviceId: operation.deviceId
      });
    }

    const remoteOperations = this.store.getSyncOperationsSince(userId, payload.sinceCursor);

    const appliedNonTrackingCount = appliedOperations.filter((operation) => operation.entityType !== "tracking_command").length;
    if (appliedNonTrackingCount > 0) {
      const originDeviceId =
        appliedOperations.length > 0 && appliedOperations.every((operation) => operation.deviceId === appliedOperations[0]?.deviceId)
          ? appliedOperations[0]?.deviceId
          : undefined;
      this.gateway.emitToUser(userId, "sync.applied", {
        userId,
        count: appliedNonTrackingCount,
        originDeviceId
      });
    }

    return {
      cursor: this.store.getLatestSyncCursor(userId),
      applied: pushResult.applied,
      rejected: [...rejected, ...pushResult.rejected],
      remoteOperations
    };
  }
}

@Module({
  controllers: [SyncController]
})
export class SyncModule {}
