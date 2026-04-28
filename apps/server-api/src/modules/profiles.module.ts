import { Body, Controller, Get, Module, Param, Post, Req, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { ulid } from "ulid";
import type { CustomProfile } from "@standly/contracts";
import { StoreService } from "../core/store.service.js";
import { StandlyGateway } from "../gateway/standly.gateway.js";
import { AuthenticatedRequest, JwtAuthGuard } from "./auth.module.js";

const customProfileInputSchema = z.object({
  name: z.string().min(2),
  summary: z.string().min(2),
  notes: z.string().optional(),
  stages: z.array(
    z.object({
      id: z.string().min(1).optional(),
      name: z.string().min(1),
      description: z.string().min(1),
      phases: z.array(
        z.object({
          id: z.string().min(1).optional(),
          label: z.string().min(1),
          kind: z.enum(["sitting", "standing", "moving"]),
          durationMinutes: z.number().positive(),
          points: z.number().int().default(0)
        })
      ).min(1)
    })
  ).min(1)
});

@Controller("profiles")
@UseGuards(JwtAuthGuard)
export class ProfilesController {
  constructor(
    private readonly store: StoreService,
    private readonly gateway: StandlyGateway
  ) {}

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.store.getProfiles(request.user!.sub, this.store.getPreferences(request.user!.sub).language);
  }

  @Post()
  create(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = customProfileInputSchema.parse(body);
    const profile: CustomProfile = {
      id: ulid(),
      kind: "custom",
      name: parsed.name,
      summary: parsed.summary,
      notes: parsed.notes,
      readOnly: false,
      tags: ["custom"],
      stages: parsed.stages.map((stage) => ({
        ...stage,
        id: stage.id ?? ulid(),
        phases: stage.phases.map((phase) => ({
          ...phase,
          id: phase.id ?? ulid()
        }))
      }))
    };
    this.store.saveCustomProfile(request.user!.sub, profile);
    this.gateway.emitToUser(request.user!.sub, "profile.updated", {
      userId: request.user!.sub,
      profileId: profile.id,
      changedAt: new Date().toISOString()
    });
    return profile;
  }

  @Get(":id/revisions")
  revisions(@Param("id") id: string) {
    return this.store.profileRevisions.get(id) ?? [];
  }
}

@Module({
  controllers: [ProfilesController]
})
export class ProfilesModule {}
