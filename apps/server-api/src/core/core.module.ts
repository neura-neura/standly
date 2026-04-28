import { Global, Module } from "@nestjs/common";
import { StoreService } from "./store.service.js";
import { StandlyGateway } from "../gateway/standly.gateway.js";
import { StorePersistenceService } from "./store-persistence.service.js";
import { TrackingDispatchService } from "./tracking-dispatch.service.js";

@Global()
@Module({
  providers: [StoreService, StandlyGateway, StorePersistenceService, TrackingDispatchService],
  exports: [StoreService, StandlyGateway, StorePersistenceService, TrackingDispatchService]
})
export class CoreModule {}
