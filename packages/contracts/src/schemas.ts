import { z } from "zod";

export const evidenceStrengthSchema = z.enum(["moderate", "orientative"]);
export const evidenceSourceKindSchema = z.enum(["source_exact", "source_derived"]);
export const profileKindSchema = z.enum(["scientific", "custom"]);
export const phaseKindSchema = z.enum(["sitting", "standing", "moving"]);
export const supportedLocaleSchema = z.enum(["en", "es", "zh"]);
export const trackingStateSchema = z.enum([
  "sitting",
  "standing",
  "moving",
  "paused",
  "manual_sit_indefinite",
  "manual_stand_indefinite",
  "manual_move_indefinite"
]);
export const actorTypeSchema = z.enum(["manual", "telegram", "scheduled", "idle", "system", "admin"]);
export const notificationRouteSchema = z.enum(["desktop", "telegram", "both", "none"]);

export const evidenceReferenceSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  authors: z.array(z.string()).default([]),
  year: z.number().int(),
  journal: z.string().min(1),
  doi: z.string().optional(),
  pmid: z.string().optional(),
  url: z.url(),
  summary: z.string().min(1),
  sourceKind: evidenceSourceKindSchema,
  strength: evidenceStrengthSchema,
  contraindications: z.array(z.string()).default([]),
  reviewedAt: z.iso.datetime()
});

export const profilePhaseSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  kind: phaseKindSchema,
  durationMinutes: z.number().positive(),
  points: z.number().int().default(0)
});

export const profileStageSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  phases: z.array(profilePhaseSchema).min(1)
});

export const scientificProfileSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("scientific"),
  name: z.string().min(1),
  summary: z.string().min(1),
  evidenceStrength: evidenceStrengthSchema,
  sourceKind: evidenceSourceKindSchema,
  readOnly: z.literal(true),
  references: z.array(evidenceReferenceSchema).min(1),
  stages: z.array(profileStageSchema).min(1),
  tags: z.array(z.string()).default([])
});

export const customProfileSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("custom"),
  name: z.string().min(1),
  summary: z.string().min(1),
  notes: z.string().optional(),
  readOnly: z.literal(false),
  stages: z.array(profileStageSchema).min(1),
  tags: z.array(z.string()).default([])
});

export const profileSchema = z.discriminatedUnion("kind", [scientificProfileSchema, customProfileSchema]);

export const trackingCommandActionSchema = z.enum([
  "START",
  "PAUSE_ALL",
  "STOP",
  "RESUME",
  "SNOOZE",
  "SKIP_PHASE",
  "SET_MANUAL_STATE",
  "SWITCH_PROFILE",
  "ROUTE_NOTIFICATIONS"
]);

export const trackingCommandSchema = z.object({
  action: trackingCommandActionSchema,
  profileId: z.string().optional(),
  snoozeMinutes: z.number().int().positive().max(240).optional(),
  remainingMs: z.number().int().positive().optional(),
  manualState: trackingStateSchema.optional(),
  route: notificationRouteSchema.optional(),
  issuedAt: z.iso.datetime()
});

export const syncOperationSchema = z.object({
  opId: z.string().min(1),
  userId: z.string().min(1).optional(),
  deviceId: z.string().min(1),
  hlc: z.string().min(1),
  entityType: z.string().min(1),
  entityId: z.string().min(1),
  opType: z.string().min(1),
  actorType: actorTypeSchema,
  baseRevision: z.string().optional(),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime()
});

export const syncExchangeRequestSchema = z.object({
  sessionId: z.string().min(1),
  sinceCursor: z.string().optional(),
  operations: z.array(syncOperationSchema).default([])
});

export const syncExchangeResponseSchema = z.object({
  cursor: z.string().min(1),
  applied: z.array(z.string()).default([]),
  rejected: z.array(z.object({ opId: z.string(), reason: z.string() })).default([]),
  remoteOperations: z.array(syncOperationSchema).default([])
});

export const trackingEventSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1).optional(),
  profileId: z.string().min(1).optional(),
  state: trackingStateSchema,
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().optional(),
  actorType: actorTypeSchema,
  route: notificationRouteSchema.optional(),
  metadata: z.record(z.string(), z.unknown()).default({})
});

export const statsSummarySchema = z.object({
  date: z.string().min(1),
  sittingMinutes: z.number().nonnegative(),
  standingMinutes: z.number().nonnegative(),
  movingMinutes: z.number().nonnegative(),
  pausedMinutes: z.number().nonnegative(),
  cyclesCompleted: z.number().int().nonnegative(),
  streakDays: z.number().int().nonnegative(),
  pointsDelta: z.number().int()
});

export const statsSeriesPointSchema = z.object({
  bucket: z.string().min(1),
  sittingMinutes: z.number().nonnegative(),
  standingMinutes: z.number().nonnegative(),
  movingMinutes: z.number().nonnegative(),
  pausedMinutes: z.number().nonnegative()
});

export const discoverySchema = z.object({
  name: z.literal("standly"),
  version: z.string().min(1),
  apiBaseUrl: z.string().min(1),
  wsUrl: z.string().min(1),
  tlsFingerprint: z.string().optional(),
  capabilities: z.array(z.string()).default([])
});

export const adminModuleStateSchema = z.object({
  module: z.string().min(1),
  enabled: z.boolean(),
  updatedAt: z.iso.datetime()
});

export const userPreferencesSchema = z.object({
  language: supportedLocaleSchema.default("en"),
  timezone: z.string().trim().min(1).default("UTC")
});

export const authUserSchema = z.object({
  id: z.string().min(1),
  email: z.email(),
  displayName: z.string().min(1),
  roles: z.array(z.string()).default([])
});

export const authResponseSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  user: authUserSchema
});

export const authSessionSchema = z.object({
  user: authUserSchema
});

export const exportManifestSchema = z.object({
  version: z.literal(1),
  exportedAt: z.iso.datetime(),
  userId: z.string().min(1),
  deviceId: z.string().min(1),
  files: z.array(z.string()).default([])
});

export type EvidenceStrength = z.infer<typeof evidenceStrengthSchema>;
export type EvidenceSourceKind = z.infer<typeof evidenceSourceKindSchema>;
export type SupportedLocale = z.infer<typeof supportedLocaleSchema>;
export type EvidenceReference = z.infer<typeof evidenceReferenceSchema>;
export type ProfilePhase = z.infer<typeof profilePhaseSchema>;
export type ProfileStage = z.infer<typeof profileStageSchema>;
export type ScientificProfile = z.infer<typeof scientificProfileSchema>;
export type CustomProfile = z.infer<typeof customProfileSchema>;
export type Profile = z.infer<typeof profileSchema>;
export type TrackingState = z.infer<typeof trackingStateSchema>;
export type TrackingCommand = z.infer<typeof trackingCommandSchema>;
export type SyncOperation = z.infer<typeof syncOperationSchema>;
export type TrackingEvent = z.infer<typeof trackingEventSchema>;
export type StatsSummary = z.infer<typeof statsSummarySchema>;
export type StatsSeriesPoint = z.infer<typeof statsSeriesPointSchema>;
export type NotificationRoute = z.infer<typeof notificationRouteSchema>;
export type ActorType = z.infer<typeof actorTypeSchema>;
export type DiscoveryInfo = z.infer<typeof discoverySchema>;
export type AuthUser = z.infer<typeof authUserSchema>;
export type AuthResponse = z.infer<typeof authResponseSchema>;
export type AuthSession = z.infer<typeof authSessionSchema>;
export type ExportManifest = z.infer<typeof exportManifestSchema>;
export type UserPreferences = z.infer<typeof userPreferencesSchema>;
