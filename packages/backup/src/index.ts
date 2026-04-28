import { createHash } from "node:crypto";
import JSZip from "jszip";
import {
  exportManifestSchema,
  profileSchema,
  trackingEventSchema,
  type ExportManifest,
  type Profile,
  type TrackingEvent
} from "@standly/contracts";

export interface BackupPayload {
  manifest: ExportManifest;
  settings: Record<string, unknown>;
  profiles: Profile[];
  events: TrackingEvent[];
  wallet: Array<Record<string, unknown>>;
  achievements: Record<string, unknown>;
  statsCache: Record<string, unknown>;
}

export interface BackupArchiveInput {
  exportedAt?: string;
  userId: string;
  deviceId: string;
  settings: Record<string, unknown>;
  profiles: Profile[];
  events: TrackingEvent[];
  wallet?: Array<Record<string, unknown>>;
  achievements?: Record<string, unknown>;
  statsCache?: Record<string, unknown>;
}

export interface ParsedBackupArchive {
  payload: BackupPayload;
  warnings: string[];
  checksums: Record<string, string>;
}

export interface BackupSummary {
  version: number;
  userId: string;
  deviceId: string;
  exportedAt: string;
  profileCount: number;
  eventCount: number;
  walletEntries: number;
  warningCount: number;
}

export const backupArchiveExtension = ".standly-backup.zip";

const manifestFiles = [
  "manifest.json",
  "settings.json",
  "profiles.jsonl",
  "events.jsonl",
  "wallet.jsonl",
  "achievements.json",
  "stats-cache.json",
  "checksums.json"
] as const;

const sha256 = (value: string | Uint8Array) =>
  createHash("sha256")
    .update(typeof value === "string" ? Buffer.from(value, "utf8") : Buffer.from(value))
    .digest("hex");

const toJsonLines = (items: unknown[]) => items.map((item) => JSON.stringify(item)).join("\n");

const fromJsonLines = <T>(value: string, parse: (line: unknown) => T) =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => parse(JSON.parse(line)));

const createManifest = (input: BackupArchiveInput): ExportManifest =>
  exportManifestSchema.parse({
    version: 1,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    userId: input.userId,
    deviceId: input.deviceId,
    files: [...manifestFiles]
  });

export const createBackupArchive = async (input: BackupArchiveInput) => {
  const manifest = createManifest(input);
  const payload: Omit<BackupPayload, "manifest"> = {
    settings: input.settings,
    profiles: input.profiles,
    events: input.events,
    wallet: input.wallet ?? [],
    achievements: input.achievements ?? {},
    statsCache: input.statsCache ?? {}
  };

  const fileContents = {
    "settings.json": JSON.stringify(payload.settings, null, 2),
    "profiles.jsonl": toJsonLines(payload.profiles),
    "events.jsonl": toJsonLines(payload.events),
    "wallet.jsonl": toJsonLines(payload.wallet),
    "achievements.json": JSON.stringify(payload.achievements, null, 2),
    "stats-cache.json": JSON.stringify(payload.statsCache, null, 2)
  } satisfies Record<string, string>;

  const checksums: Record<string, string> = {};
  for (const [fileName, content] of Object.entries(fileContents)) {
    checksums[fileName] = sha256(content);
  }

  const manifestJson = JSON.stringify(manifest, null, 2);
  checksums["manifest.json"] = sha256(manifestJson);
  const checksumsJson = JSON.stringify(checksums, null, 2);

  const zip = new JSZip();
  zip.file("manifest.json", manifestJson);
  zip.file("settings.json", fileContents["settings.json"]);
  zip.file("profiles.jsonl", fileContents["profiles.jsonl"]);
  zip.file("events.jsonl", fileContents["events.jsonl"]);
  zip.file("wallet.jsonl", fileContents["wallet.jsonl"]);
  zip.file("achievements.json", fileContents["achievements.json"]);
  zip.file("stats-cache.json", fileContents["stats-cache.json"]);
  zip.file("checksums.json", checksumsJson);

  const archive = await zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 9 }
  });

  return {
    archive,
    manifest,
    checksums
  };
};

export const parseBackupArchive = async (archive: Uint8Array | ArrayBuffer | Buffer): Promise<ParsedBackupArchive> => {
  const zip = await JSZip.loadAsync(archive);
  const warnings: string[] = [];

  const readText = async (name: string) => {
    const file = zip.file(name);
    if (!file) {
      warnings.push(`missing_file:${name}`);
      return "";
    }
    return file.async("string");
  };

  const manifest = exportManifestSchema.parse(JSON.parse(await readText("manifest.json")));
  const checksums = JSON.parse(await readText("checksums.json")) as Record<string, string>;

  for (const fileName of Object.keys(checksums)) {
    const content = await readText(fileName);
    if (!content) {
      continue;
    }
    if (sha256(content) !== checksums[fileName]) {
      warnings.push(`checksum_mismatch:${fileName}`);
    }
  }

  const payload: BackupPayload = {
    manifest,
    settings: JSON.parse((await readText("settings.json")) || "{}") as Record<string, unknown>,
    profiles: fromJsonLines(await readText("profiles.jsonl"), (line) => profileSchema.parse(line)),
    events: fromJsonLines(await readText("events.jsonl"), (line) => trackingEventSchema.parse(line)),
    wallet: fromJsonLines(await readText("wallet.jsonl"), (line) => (line ?? {}) as Record<string, unknown>),
    achievements: JSON.parse((await readText("achievements.json")) || "{}") as Record<string, unknown>,
    statsCache: JSON.parse((await readText("stats-cache.json")) || "{}") as Record<string, unknown>
  };

  return {
    payload,
    warnings,
    checksums
  };
};

export const summarizeBackupArchive = (parsed: ParsedBackupArchive): BackupSummary => ({
  version: parsed.payload.manifest.version,
  userId: parsed.payload.manifest.userId,
  deviceId: parsed.payload.manifest.deviceId,
  exportedAt: parsed.payload.manifest.exportedAt,
  profileCount: parsed.payload.profiles.length,
  eventCount: parsed.payload.events.length,
  walletEntries: parsed.payload.wallet.length,
  warningCount: parsed.warnings.length
});

export const backupManifestFiles = [...manifestFiles];
