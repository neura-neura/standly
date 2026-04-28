import {
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Injectable,
  Module,
  Post,
  Req,
  UnauthorizedException,
  UseGuards
} from "@nestjs/common";
import { z } from "zod";
import { StandlyGateway } from "../gateway/standly.gateway.js";
import { StoreService } from "../core/store.service.js";
import { AuthService, AuthenticatedRequest, AuthModule, JwtAuthGuard } from "./auth.module.js";

const linkSchema = z.object({
  telegramUserId: z.string().min(1),
  chatId: z.string().min(1),
  enabled: z.boolean().default(true)
});

const workerSessionSchema = z.object({
  chatId: z.string().min(1),
  telegramUserId: z.string().min(1).optional()
});

const workerLinkSchema = z.object({
  code: z.string().min(4),
  telegramUserId: z.string().min(1),
  chatId: z.string().min(1)
});

const workerClaimNotificationsSchema = z.object({
  limit: z.number().int().positive().max(100).default(20)
});

const workerAckNotificationSchema = z.object({
  jobId: z.string().min(1)
});

const workerFailNotificationSchema = z.object({
  jobId: z.string().min(1),
  error: z.string().min(1)
});

const phaseAlertSchema = z.object({
  state: z.enum([
    "sitting",
    "standing",
    "moving",
    "paused",
    "manual_sit_indefinite",
    "manual_stand_indefinite",
    "manual_move_indefinite"
  ]),
  profileId: z.string().min(1).optional(),
  durationMinutes: z.number().int().nonnegative().optional()
});

@Injectable()
class TelegramWorkerGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>();
    const secret = process.env.TELEGRAM_WORKER_SECRET ?? "replace-me-telegram-worker";
    if (request.headers["x-telegram-worker-secret"] === secret) {
      return true;
    }
    throw new UnauthorizedException("Telegram worker access required");
  }
}

@Controller("telegram")
export class TelegramController {
  constructor(
    private readonly store: StoreService,
    private readonly gateway: StandlyGateway,
    private readonly authService: AuthService
  ) {}

  @Get("status")
  @UseGuards(JwtAuthGuard)
  status(@Req() request: AuthenticatedRequest) {
    return this.store.telegramLinks.get(request.user!.sub) ?? {
      enabled: false
    };
  }

  @Post("link-code")
  @UseGuards(JwtAuthGuard)
  createLinkCode(@Req() request: AuthenticatedRequest) {
    return this.store.createTelegramLinkCode(request.user!.sub);
  }

  @Post("unlink")
  @UseGuards(JwtAuthGuard)
  unlink(@Req() request: AuthenticatedRequest) {
    const payload = this.store.unlinkTelegram(request.user!.sub);
    this.gateway.emitToUser(request.user!.sub, "telegram.link.updated", {
      userId: request.user!.sub,
      ...payload
    });
    return payload;
  }

  @Post("link")
  @UseGuards(JwtAuthGuard)
  link(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const payload = linkSchema.parse(body);
    this.store.setTelegramLink(request.user!.sub, payload);
    this.gateway.emitToUser(request.user!.sub, "telegram.link.updated", {
      userId: request.user!.sub,
      ...payload
    });
    return payload;
  }

  @Post("test-message")
  @UseGuards(JwtAuthGuard)
  testMessage(@Req() request: AuthenticatedRequest) {
    const job = this.store.enqueueTelegramNotification(request.user!.sub, {
      type: "test",
      reason: "desktop_test",
      actorType: "manual"
    });

    if (!job) {
      throw new BadRequestException("Telegram is not linked");
    }

    return {
      ok: true,
      jobId: job.id
    };
  }

  @Post("desktop-test-alert")
  @UseGuards(JwtAuthGuard)
  desktopTestAlert(@Req() request: AuthenticatedRequest) {
    this.gateway.emitToUser(request.user!.sub, "desktop.test.alert", {
      userId: request.user!.sub,
      requestedAt: new Date().toISOString()
    });
    return {
      ok: true
    };
  }

  @Post("phase-alert")
  @UseGuards(JwtAuthGuard)
  phaseAlert(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const payload = phaseAlertSchema.parse(body);
    const job = this.store.enqueueTelegramPhaseAlert(request.user!.sub, {
      state: payload.state,
      profileId: payload.profileId,
      durationMinutes: payload.durationMinutes,
      actorType: "scheduled"
    });

    if (!job) {
      throw new BadRequestException("Telegram is not linked");
    }

    return {
      ok: true,
      jobId: job.id
    };
  }

  @Post("worker/session")
  @UseGuards(TelegramWorkerGuard)
  workerSession(@Body() body: unknown) {
    const payload = workerSessionSchema.parse(body);
    const linked = this.store.findTelegramUserByChat(payload.chatId, payload.telegramUserId);
    if (!linked) {
      return { linked: false };
    }
    const user = this.store.getUserById(linked.userId);
    if (!user) {
      return { linked: false };
    }
    const tokens = this.authService.issueTokens(user.id, user.email, user.roles);
    return {
      linked: true,
      accessToken: tokens.accessToken,
      user: tokens.user,
      preferences: this.store.getPreferences(user.id),
      link: linked.link
    };
  }

  @Post("worker/link")
  @UseGuards(TelegramWorkerGuard)
  workerLink(@Body() body: unknown) {
    const payload = workerLinkSchema.parse(body);
    const result = this.store.consumeTelegramLinkCode(payload.code, {
      chatId: payload.chatId,
      telegramUserId: payload.telegramUserId
    });
    if (!result?.link) {
      throw new BadRequestException("Invalid or expired link code");
    }
    this.gateway.emitToUser(result.userId, "telegram.link.updated", {
      userId: result.userId,
      ...result.link
    });
    return {
      linked: true,
      userId: result.userId,
      link: result.link
    };
  }

  @Post("worker/notifications/claim")
  @UseGuards(TelegramWorkerGuard)
  workerClaimNotifications(@Body() body: unknown) {
    const payload = workerClaimNotificationsSchema.parse(body ?? {});
    return {
      jobs: this.store.claimTelegramNotifications(payload.limit)
    };
  }

  @Post("worker/notifications/complete")
  @UseGuards(TelegramWorkerGuard)
  workerCompleteNotification(@Body() body: unknown) {
    const payload = workerAckNotificationSchema.parse(body);
    return {
      ok: Boolean(this.store.completeTelegramNotification(payload.jobId))
    };
  }

  @Post("worker/notifications/fail")
  @UseGuards(TelegramWorkerGuard)
  workerFailNotification(@Body() body: unknown) {
    const payload = workerFailNotificationSchema.parse(body);
    return {
      ok: Boolean(this.store.failTelegramNotification(payload.jobId, payload.error))
    };
  }
}

@Module({
  imports: [AuthModule],
  controllers: [TelegramController],
  providers: [TelegramWorkerGuard]
})
export class TelegramModule {}
