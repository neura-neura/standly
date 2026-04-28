import { Body, Controller, Get, Module, Post, Req, Res, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { createBackupArchive, parseBackupArchive, summarizeBackupArchive } from "@standly/backup";
import { exportManifestSchema, type CustomProfile, type TrackingEvent, type UserPreferences } from "@standly/contracts";
import type { EngineSnapshot } from "@standly/domain";
import { StoreService } from "../core/store.service.js";
import { AuthenticatedRequest, JwtAuthGuard } from "./auth.module.js";

const importSchema = z.object({
  mode: z.enum(["preview", "merge", "replace"]),
  archiveBase64: z.string().min(1)
});

const importedSettingsSchema = z.object({
  snapshot: z.custom<EngineSnapshot>().optional(),
  telegram: z
    .object({
      enabled: z.boolean().optional(),
      chatId: z.string().optional(),
      telegramUserId: z.string().optional()
    })
    .optional(),
  preferences: z.custom<UserPreferences>().optional()
});

const pickNewerSnapshot = (current: EngineSnapshot | undefined, incoming: EngineSnapshot | undefined) => {
  if (!incoming) {
    return current;
  }
  if (!current) {
    return incoming;
  }
  const currentRef = current.phaseStartedAt ?? current.startedAt ?? "";
  const incomingRef = incoming.phaseStartedAt ?? incoming.startedAt ?? "";
  if (current.paused && !incoming.paused) {
    return incoming;
  }
  if (incomingRef && incomingRef > currentRef) {
    return incoming;
  }
  return current;
};

@Controller()
@UseGuards(JwtAuthGuard)
export class TransferController {
  constructor(private readonly store: StoreService) {}

  @Get("export")
  async exportData(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) reply: { header: (name: string, value: string) => unknown }
  ) {
    const userId = request.user!.sub;
    const summary = this.store.events.get(userId) ?? [];
    const archive = await createBackupArchive({
      userId,
      deviceId: "server-export",
      settings: {
        snapshot: this.store.snapshots.get(userId),
        telegram: this.store.telegramLinks.get(userId) ?? { enabled: false },
        preferences: this.store.getPreferences(userId)
      },
      profiles: this.store.getProfiles(userId),
      events: summary,
      wallet: [],
      achievements: {},
      statsCache: {
        dailySummary: {
          date: new Date().toISOString().slice(0, 10),
          eventCount: summary.length
        }
      }
    });

    const filename = `standly-${userId}-${archive.manifest.exportedAt.slice(0, 10)}.standly-backup.zip`;
    reply.header("content-type", "application/zip");
    reply.header("content-disposition", `attachment; filename="${filename}"`);
    return Buffer.from(archive.archive);
  }

  @Post("import/validate")
  async validate(@Body() body: unknown) {
    const parsed = importSchema.parse(body);
    const archive = await parseBackupArchive(Buffer.from(parsed.archiveBase64, "base64"));
    return {
      ok: true,
      mode: parsed.mode,
      manifest: exportManifestSchema.parse(archive.payload.manifest),
      summary: summarizeBackupArchive(archive),
      warnings: this.buildWarnings(archive.payload.events, archive.warnings, archive.payload.settings)
    };
  }

  @Post("import/apply")
  async apply(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const parsed = importSchema.parse(body);
    const archive = await parseBackupArchive(Buffer.from(parsed.archiveBase64, "base64"));
    const userId = request.user!.sub;
    const imported = archive.payload;
    const importedSettings = importedSettingsSchema.parse(imported.settings ?? {});
    const customProfiles = imported.profiles.filter((profile): profile is CustomProfile => profile.kind === "custom");

    if (parsed.mode === "replace") {
      this.store.replaceCustomProfiles(userId, customProfiles);
      this.store.replaceEvents(userId, imported.events);
      if (importedSettings.snapshot) {
        this.store.setSnapshot(userId, importedSettings.snapshot);
      }
      if (importedSettings.preferences) {
        this.store.setPreferences(userId, importedSettings.preferences);
      }
    } else if (parsed.mode === "merge") {
      for (const profile of customProfiles) {
        this.store.saveCustomProfile(userId, profile);
      }
      this.store.mergeEvents(userId, imported.events);
      const nextSnapshot = pickNewerSnapshot(this.store.snapshots.get(userId), importedSettings.snapshot);
      if (nextSnapshot) {
        this.store.setSnapshot(userId, nextSnapshot);
      }
      if (importedSettings.preferences) {
        this.store.setPreferences(userId, importedSettings.preferences);
      }
    }

    return {
      ok: true,
      userId,
      mode: parsed.mode,
      importedAt: new Date().toISOString(),
      summary: summarizeBackupArchive(archive),
      warnings: this.buildWarnings(imported.events, archive.warnings, imported.settings)
    };
  }

  private buildWarnings(events: TrackingEvent[], warnings: string[], settings: Record<string, unknown>) {
    const issues = [...warnings];
    const importedSettings = importedSettingsSchema.safeParse(settings);
    if (importedSettings.success && importedSettings.data.telegram?.enabled) {
      issues.push("telegram_link_reauth_required");
    }
    if (events.length === 0) {
      issues.push("no_events_in_backup");
    }
    issues.push("wallet_and_achievements_metadata_not_applied_yet");
    return [...new Set(issues)];
  }
}

@Module({
  controllers: [TransferController]
})
export class TransferModule {}
