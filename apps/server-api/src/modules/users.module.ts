import { BadRequestException, Body, Controller, Get, Module, Put, Req, UnauthorizedException, UseGuards } from "@nestjs/common";
import { supportedLocaleSchema } from "@standly/contracts";
import { z } from "zod";
import { StoreService } from "../core/store.service.js";
import { StandlyGateway } from "../gateway/standly.gateway.js";
import { AuthModule, AuthService, AuthenticatedRequest, JwtAuthGuard } from "./auth.module.js";

const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(2).max(160)
});

const preferencesUpdateSchema = z
  .object({
    language: supportedLocaleSchema.optional(),
    timezone: z.string().trim().min(1).optional()
  })
  .refine((value) => value.language || value.timezone, {
    message: "At least one preference must be provided"
  });

const passwordUpdateSchema = z.object({
  currentPassword: z.string().trim().min(1),
  newPassword: z.string().min(8).max(256)
});

@Controller("users")
export class UsersController {
  constructor(
    private readonly store: StoreService,
    private readonly gateway: StandlyGateway,
    private readonly authService: AuthService
  ) {}

  @Get("me")
  @UseGuards(JwtAuthGuard)
  me(@Req() request: AuthenticatedRequest) {
    const user = request.user ? this.store.getUserById(request.user.sub) : undefined;
    return {
      id: user?.id,
      email: user?.email,
      displayName: user?.displayName,
      roles: user?.roles ?? [],
      preferences: this.store.getPreferences(request.user!.sub)
    };
  }

  @Put("me")
  @UseGuards(JwtAuthGuard)
  updateMe(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const payload = profileUpdateSchema.parse(body);
    const user = this.store.updateUserDisplayName(request.user!.sub, payload.displayName);
    this.gateway.emitToUser(request.user!.sub, "user.updated", {
      userId: request.user!.sub,
      displayName: user?.displayName ?? payload.displayName
    });
    return {
      id: user?.id ?? request.user!.sub,
      email: user?.email ?? request.user?.email,
      displayName: user?.displayName ?? payload.displayName,
      roles: user?.roles ?? request.user?.roles ?? [],
      preferences: this.store.getPreferences(request.user!.sub)
    };
  }

  @Get("preferences")
  @UseGuards(JwtAuthGuard)
  preferences(@Req() request: AuthenticatedRequest) {
    return this.store.getPreferences(request.user!.sub);
  }

  @Put("preferences")
  @UseGuards(JwtAuthGuard)
  updatePreferences(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const payload = preferencesUpdateSchema.parse(body ?? {});
    const preferences = this.store.setPreferences(request.user!.sub, payload);
    this.gateway.emitToUser(request.user!.sub, "preferences.updated", {
      userId: request.user!.sub,
      preferences
    });
    return preferences;
  }

  @Put("password")
  @UseGuards(JwtAuthGuard)
  updatePassword(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = passwordUpdateSchema.safeParse(body ?? {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      if (issue?.path?.[0] === "newPassword") {
        throw new BadRequestException("password_too_short");
      }
      throw new BadRequestException("password_payload_invalid");
    }
    const payload = parsed.data;
    const user = this.store.getUserById(request.user!.sub);
    if (!user || !this.authService.verifyPassword(payload.currentPassword, user.passwordHash)) {
      throw new UnauthorizedException("invalid_current_password");
    }

    const updated = this.store.updateUserPasswordHash(request.user!.sub, this.authService.hashPassword(payload.newPassword));
    return {
      ok: true,
      userId: request.user!.sub,
      updatedAt: updated?.updatedAt ?? new Date().toISOString()
    };
  }
}

@Module({
  imports: [AuthModule],
  controllers: [UsersController]
})
export class UsersModule {}
