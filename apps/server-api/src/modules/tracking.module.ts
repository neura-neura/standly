import { Body, Controller, Get, Module, Post, Req, UseGuards } from "@nestjs/common";
import { trackingCommandSchema } from "@standly/contracts";
import { StoreService } from "../core/store.service.js";
import { TrackingDispatchService } from "../core/tracking-dispatch.service.js";
import { AuthenticatedRequest, JwtAuthGuard } from "./auth.module.js";

@Controller("tracking")
@UseGuards(JwtAuthGuard)
export class TrackingController {
  constructor(
    private readonly store: StoreService,
    private readonly dispatcher: TrackingDispatchService
  ) {}

  @Get("state")
  state(@Req() request: AuthenticatedRequest) {
    return {
      snapshot: this.store.snapshots.get(request.user!.sub),
      openEvent: this.store.getOpenEvent(request.user!.sub)
    };
  }

  @Post("commands")
  command(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const command = trackingCommandSchema.parse(body);
    const userId = request.user!.sub;
    const actorType = this.dispatcher.resolveActorType(request.headers["x-standly-actor"]);
    return this.dispatcher.dispatchCommand(userId, command, {
      actorType,
      originDeviceId: "server"
    });
  }
}

@Module({
  controllers: [TrackingController]
})
export class TrackingModule {}
