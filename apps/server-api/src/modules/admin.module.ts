import { Body, CanActivate, ConflictException, Controller, ExecutionContext, Get, Module, NotFoundException, Param, Post, Put, Query, Req, UnauthorizedException, UseGuards } from "@nestjs/common";
import { supportedLocaleSchema } from "@standly/contracts";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { StoreService } from "../core/store.service.js";
import { StandlyGateway } from "../gateway/standly.gateway.js";
import { AuthService, AuthenticatedRequest, AuthModule, JwtAuthGuard } from "./auth.module.js";

const toggleSchema = z.object({
  module: z.string().min(1),
  enabled: z.boolean()
});

const statsAdjustmentSchema = z.object({
  period: z.enum(["day", "week", "month"]),
  bucket: z
    .preprocess((value) => (value === null || value === "" ? undefined : value), z.string().min(1).optional()),
  sittingMinutes: z.number().min(0),
  standingMinutes: z.number().min(0),
  movingMinutes: z.number().min(0),
  pausedMinutes: z.number().min(0).default(0)
});

const passwordResetSchema = z.object({
  password: z.string().trim().min(8).max(256).optional()
});

const preferencesUpdateSchema = z
  .object({
    language: supportedLocaleSchema.optional(),
    timezone: z.string().trim().min(1).optional()
  })
  .refine((value) => value.language || value.timezone, {
    message: "At least one preference must be provided"
  });

const accountUpdateSchema = z
  .object({
    email: z.email().optional(),
    displayName: z.string().trim().min(2).max(160).optional()
  })
  .refine((value) => value.email || value.displayName, {
    message: "At least one account field must be provided"
  });

const usersQuerySchema = z.object({
  q: z.string().optional(),
  role: z.enum(["all", "admin", "user"]).optional(),
  telegram: z.enum(["all", "linked", "unlinked"]).optional(),
  language: z.string().optional(),
  timeZone: z.string().optional(),
  profile: z.string().optional(),
  session: z.enum(["all", "connected", "disconnected"]).optional(),
  state: z.enum(["all", "sitting", "standing", "moving", "paused", "manual_sit_indefinite", "manual_stand_indefinite", "manual_move_indefinite"]).optional(),
  route: z.enum(["all", "desktop", "telegram", "both", "none"]).optional(),
  sortBy: z.enum(["user", "state", "day", "week", "month", "updated"]).optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional()
});

const statsLookupSchema = z.object({
  period: z.enum(["day", "week", "month"]),
  bucket: z
    .preprocess((value) => (value === null || value === "" ? undefined : value), z.string().min(1).optional())
});

class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (request.user?.roles.includes("admin")) {
      return true;
    }
    if (request.headers["x-admin-token"] === (process.env.ADMIN_BOOTSTRAP_TOKEN ?? "replace-me-bootstrap")) {
      return true;
    }
    throw new UnauthorizedException("Admin access required");
  }
}

@Controller("admin")
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminController {
  constructor(
    private readonly store: StoreService,
    private readonly gateway: StandlyGateway,
    private readonly authService: AuthService
  ) {}

  @Get("modules")
  modules() {
    const now = new Date().toISOString();
    return [...this.store.adminModules.entries()].map(([module, enabled]) => ({
      module,
      enabled,
      updatedAt: now
    }));
  }

  @Post("modules")
  updateModule(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    const payload = toggleSchema.parse(body);
    this.store.setAdminModuleState(payload.module, payload.enabled);
    const response = {
      module: payload.module,
      enabled: payload.enabled,
      updatedAt: new Date().toISOString(),
      updatedBy: request.user?.sub ?? "bootstrap"
    };
    this.gateway.emitTopic("admin.flags.updated", response);
    return response;
  }

  @Get("users")
  users(@Query() query: Record<string, string | undefined>) {
    const parsed = usersQuerySchema.parse(query);
    const page = parsed.page ?? 1;
    const pageSize = parsed.pageSize ?? 20;
    const search = parsed.q?.trim().toLowerCase();
    const getPeriodTotal = (user: ReturnType<StoreService["listAdminUsers"]>[number], period: "day" | "week" | "month") => {
      const stats = user.stats[period];
      return stats.sittingMinutes + stats.standingMinutes + stats.movingMinutes + stats.pausedMinutes;
    };

    const filtered = this.store.listAdminUsers(parsed.timeZone).filter((user) => {
      const connected = this.gateway.isUserConnected(user.id);
      if (search) {
        const haystack = `${user.displayName} ${user.email}`.toLowerCase();
        if (!haystack.includes(search)) {
          return false;
        }
      }
      if (parsed.role === "admin" && !user.roles.includes("admin")) {
        return false;
      }
      if (parsed.role === "user" && user.roles.includes("admin")) {
        return false;
      }
      if (parsed.telegram === "linked" && !user.telegram?.enabled) {
        return false;
      }
      if (parsed.telegram === "unlinked" && user.telegram?.enabled) {
        return false;
      }
      if (parsed.language && parsed.language !== "all" && (user.preferences.language ?? "en") !== parsed.language) {
        return false;
      }
      if (parsed.profile?.trim()) {
        const profileSearch = parsed.profile.trim().toLowerCase();
        const profileId = user.snapshot?.profileId?.toLowerCase() ?? "";
        if (!profileId.includes(profileSearch)) {
          return false;
        }
      }
      if (parsed.session === "connected" && !connected) {
        return false;
      }
      if (parsed.session === "disconnected" && connected) {
        return false;
      }
      if (parsed.state && parsed.state !== "all" && (user.snapshot?.currentState ?? "paused") !== parsed.state) {
        return false;
      }
      if (parsed.route && parsed.route !== "all" && (user.snapshot?.currentRoute ?? "none") !== parsed.route) {
        return false;
      }
      return true;
    });

    const sortBy = parsed.sortBy ?? "updated";
    const sortDir = parsed.sortDir ?? "desc";
    const direction = sortDir === "asc" ? 1 : -1;

    filtered.sort((left, right) => {
      const compareText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });

      switch (sortBy) {
        case "user":
          return compareText(left.displayName || left.email, right.displayName || right.email) * direction;
        case "state":
          return compareText(
            `${left.snapshot?.currentState ?? "paused"}:${left.snapshot?.currentRoute ?? "none"}`,
            `${right.snapshot?.currentState ?? "paused"}:${right.snapshot?.currentRoute ?? "none"}`
          ) * direction;
        case "day":
          return (getPeriodTotal(left, "day") - getPeriodTotal(right, "day")) * direction;
        case "week":
          return (getPeriodTotal(left, "week") - getPeriodTotal(right, "week")) * direction;
        case "month":
          return (getPeriodTotal(left, "month") - getPeriodTotal(right, "month")) * direction;
        case "updated":
        default:
          return (new Date(left.updatedAt).getTime() - new Date(right.updatedAt).getTime()) * direction;
      }
    });

    const start = (page - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize).map((user) => ({
      ...user,
      connection: {
        connected: this.gateway.isUserConnected(user.id)
      }
    }));
    return {
      items,
      total: filtered.length,
      page,
      pageSize,
      hasMore: start + items.length < filtered.length
    };
  }

  @Post("users/:userId/stats")
  updateUserStats(
    @Param("userId") userId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    const payload = statsAdjustmentSchema.parse(body);
    const summary = this.store.updateAdminStatAdjustment(userId, {
      ...payload,
      updatedBy: request.user?.sub ?? "bootstrap"
    });
    const response = {
      userId,
      summary
    };
    this.gateway.emitToUser(userId, "stats.updated", response);
    return response;
  }

  @Get("users/:userId/stats")
  getUserStats(
    @Param("userId") userId: string,
    @Query() query: Record<string, string | undefined>
  ) {
    const payload = statsLookupSchema.parse(query);
    return {
      userId,
      summary: this.store.getSummaryForPeriod(userId, payload.period, payload.bucket)
    };
  }

  @Put("users/:userId/preferences")
  updateUserPreferences(
    @Param("userId") userId: string,
    @Body() body: unknown
  ) {
    const payload = preferencesUpdateSchema.parse(body ?? {});
    const preferences = this.store.setPreferences(userId, payload);
    this.gateway.emitToUser(userId, "preferences.updated", {
      userId,
      preferences
    });
    return {
      userId,
      preferences
    };
  }

  @Put("users/:userId/account")
  updateUserAccount(
    @Param("userId") userId: string,
    @Body() body: unknown
  ) {
    const payload = accountUpdateSchema.parse(body ?? {});
    const result = this.store.updateUserAccount(userId, payload);
    if (result.reason === "email_conflict") {
      throw new ConflictException("email_already_exists");
    }
    if (result.reason === "not_found" || !result.user) {
      throw new NotFoundException("User not found");
    }

    this.gateway.emitToUser(userId, "user.updated", {
      userId,
      email: result.user.email,
      displayName: result.user.displayName
    });

    return {
      userId,
      email: result.user.email,
      displayName: result.user.displayName,
      updatedAt: result.user.updatedAt
    };
  }

  @Post("users/:userId/password/reset")
  resetUserPassword(
    @Param("userId") userId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    const payload = passwordResetSchema.parse(body ?? {});
    const temporaryPassword = payload.password?.trim() || `Standly!${randomBytes(4).toString("hex").toUpperCase()}`;
    const user = this.store.updateUserPasswordHash(userId, this.authService.hashPassword(temporaryPassword));
    if (!user) {
      throw new NotFoundException("User not found");
    }
    return {
      userId,
      displayName: user.displayName,
      updatedAt: user.updatedAt,
      updatedBy: request.user?.sub ?? "bootstrap",
      temporaryPassword,
      generated: !payload.password
    };
  }
}

@Module({
  imports: [AuthModule],
  controllers: [AdminController],
  providers: [AdminGuard]
})
export class AdminModule {}
