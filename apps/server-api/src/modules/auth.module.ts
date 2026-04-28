import { Body, Controller, Get, Injectable, Module, Post, Req, UnauthorizedException, UseGuards } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { StoreService } from "../core/store.service.js";

const authSchema = z.object({
  email: z.email(),
  password: z.string().min(8),
  displayName: z.string().min(2).optional()
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1)
});

export interface AuthenticatedRequest {
  headers: Record<string, string | undefined>;
  user?: {
    sub: string;
    email: string;
    roles: string[];
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly store: StoreService
  ) {}

  public hashPassword(password: string, salt = randomBytes(8).toString("hex")) {
    return `${salt}:${createHash("sha256").update(`${salt}:${password}`).digest("hex")}`;
  }

  public verifyPassword(password: string, encoded: string) {
    const [salt, hash] = encoded.split(":");
    if (!salt || !hash) {
      return false;
    }
    return createHash("sha256").update(`${salt}:${password}`).digest("hex") === hash;
  }

  public register(payload: z.infer<typeof authSchema>) {
    if (this.store.getUserByEmail(payload.email)) {
      throw new UnauthorizedException("Email already exists");
    }
    const user = this.store.createUser(
      payload.email,
      payload.displayName ?? payload.email.split("@")[0] ?? "Standly User",
      this.hashPassword(payload.password)
    );
    return this.issueTokens(user.id, user.email, user.roles);
  }

  public login(payload: z.infer<typeof authSchema>) {
    const user = this.store.getUserByEmail(payload.email);
    if (!user || !this.verifyPassword(payload.password, user.passwordHash)) {
      throw new UnauthorizedException("Invalid credentials");
    }
    return this.issueTokens(user.id, user.email, user.roles);
  }

  public refresh(refreshToken: string) {
    const payload = this.jwtService.verify(refreshToken) as {
      sub?: string;
      email?: string;
      roles?: string[];
      kind?: string;
    };
    if (payload.kind !== "refresh" || !payload.sub || !payload.email || !Array.isArray(payload.roles)) {
      throw new UnauthorizedException("Invalid refresh token");
    }
    const user = this.store.getUserById(payload.sub);
    if (!user) {
      throw new UnauthorizedException("User not found");
    }
    return this.issueTokens(user.id, user.email, user.roles);
  }

  public issueTokens(userId: string, email: string, roles: string[]) {
    const user = this.store.getUserById(userId);
    const accessToken = this.jwtService.sign({ sub: userId, email, roles });
    return {
      accessToken,
      refreshToken: this.jwtService.sign({ sub: userId, email, roles, kind: "refresh" }, { expiresIn: "30d" }),
      user: {
        id: userId,
        email,
        displayName: user?.displayName ?? email.split("@")[0] ?? "Standly User",
        roles
      }
    };
  }
}

@Injectable()
export class JwtAuthGuard {
  constructor(private readonly jwtService: JwtService) {}

  canActivate(context: import("@nestjs/common").ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith("Bearer ")) {
      return false;
    }
    const token = authorization.slice("Bearer ".length);
    try {
      request.user = this.jwtService.verify(token) as AuthenticatedRequest["user"];
      return true;
    } catch {
      throw new UnauthorizedException("Invalid access token");
    }
  }
}

@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly store: StoreService
  ) {}

  @Post("register")
  register(@Body() body: unknown) {
    const payload = authSchema.parse(body);
    return this.authService.register(payload);
  }

  @Post("login")
  login(@Body() body: unknown) {
    const payload = authSchema.parse(body);
    return this.authService.login(payload);
  }

  @Post("refresh")
  refresh(@Body() body: unknown) {
    const payload = refreshSchema.parse(body);
    return this.authService.refresh(payload.refreshToken);
  }

  @Post("dev-session")
  devSession() {
    if (process.env.NODE_ENV === "production") {
      throw new UnauthorizedException("Dev session is disabled in production");
    }

    const user = this.store.getUserByEmail("admin@standly.local");
    if (!user) {
      throw new UnauthorizedException("Dev user not available");
    }

    return this.authService.issueTokens(user.id, user.email, user.roles);
  }

  @Get("session")
  @UseGuards(JwtAuthGuard)
  session(@Req() request: AuthenticatedRequest) {
    const user = request.user ? this.store.getUserById(request.user.sub) : undefined;
    return {
      user: request.user
        ? {
            ...request.user,
            displayName: user?.displayName ?? request.user.email.split("@")[0] ?? "Standly User"
          }
        : undefined
    };
  }
}

@Module({
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard],
  exports: [AuthService, JwtAuthGuard]
})
export class AuthModule {}
