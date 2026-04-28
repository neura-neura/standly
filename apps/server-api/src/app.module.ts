import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { CoreModule } from "./core/core.module.js";
import { AuthModule } from "./modules/auth.module.js";
import { DiscoveryModule } from "./modules/discovery.module.js";
import { ProfilesModule } from "./modules/profiles.module.js";
import { TrackingModule } from "./modules/tracking.module.js";
import { StatsModule } from "./modules/stats.module.js";
import { SyncModule } from "./modules/sync.module.js";
import { ScienceModule } from "./modules/science.module.js";
import { TelegramModule } from "./modules/telegram.module.js";
import { AdminModule } from "./modules/admin.module.js";
import { UsersModule } from "./modules/users.module.js";
import { TransferModule } from "./modules/transfer.module.js";

@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret: process.env.JWT_ACCESS_SECRET ?? "standly-dev-secret",
      signOptions: { expiresIn: "7d" }
    }),
    CoreModule,
    AuthModule,
    DiscoveryModule,
    ProfilesModule,
    TrackingModule,
    StatsModule,
    SyncModule,
    ScienceModule,
    TelegramModule,
    AdminModule,
    UsersModule,
    TransferModule
  ]
})
export class AppModule {}
