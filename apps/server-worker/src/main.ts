import { Bot, InlineKeyboard, Keyboard } from "grammy";
import type { Profile } from "@standly/contracts";
import {
  createTranslator,
  defaultLocale,
  localeLabels,
  resolveLocale,
  resolveTimeZone,
  supportedLocales,
  telegramCommandHelpCatalog,
  translateRoute,
  translateState,
  type SupportedLocale,
  type TelegramCommandName
} from "@standly/i18n";

const baseUrl = process.env.INTERNAL_API_BASE_URL ?? process.env.PUBLIC_BASE_URL ?? "http://127.0.0.1:4000";
const botToken = process.env.TELEGRAM_BOT_TOKEN;
const workerSecret = process.env.TELEGRAM_WORKER_SECRET;

type LinkedSession =
  | {
      linked: false;
    }
  | {
      linked: true;
      accessToken: string;
      user: {
        id: string;
        email: string;
        displayName: string;
        roles: string[];
      };
      preferences?: {
        language?: string;
        timezone?: string;
      };
      link?: {
        enabled: boolean;
        chatId?: string;
        telegramUserId?: string;
      };
    };

type NotificationJob = {
  id: string;
  userId: string;
  chatId: string;
  locale: string;
  type: "state" | "route" | "test";
  state?: string;
  route?: "desktop" | "telegram" | "both" | "none";
  durationMinutes?: number;
  reason?: string;
  actorType?: string;
};

type TrackingSnapshot = {
  profileId?: string;
  stageIndex?: number;
  phaseIndex?: number;
  currentState?: string;
  paused?: boolean;
  timerEndsAt?: string;
  manualOverride?: string;
  currentRoute?: "desktop" | "telegram" | "both" | "none";
  phaseStartedAt?: string;
  pausedRemainingMs?: number;
};

type TrackingStateResponse = {
  snapshot?: TrackingSnapshot;
  openEvent?: {
    startedAt?: string;
  };
};

const callWorkerApi = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const headers = new Headers(init?.headers ?? {});
  if (init?.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  headers.set("x-telegram-worker-secret", workerSecret ?? "");

  const response = await fetch(`${baseUrl}/v1${path}`, {
    ...init,
    headers
  });

  if (!response.ok) {
    throw new Error(`API error ${response.status} for ${path}`);
  }

  return response.json() as Promise<T>;
};

const callUserApi = async <T>(accessToken: string, path: string, init?: RequestInit): Promise<T> => {
  const headers = new Headers(init?.headers ?? {});
  if (init?.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  headers.set("authorization", `Bearer ${accessToken}`);

  const response = await fetch(`${baseUrl}/v1${path}`, {
    ...init,
    headers
  });

  if (!response.ok) {
    throw new Error(`API error ${response.status} for ${path}`);
  }

  return response.json() as Promise<T>;
};

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const resolveChatIdentity = (ctx: { chat?: { id?: string | number | bigint }; from?: { id?: string | number | bigint } }) => ({
  chatId: String(ctx.chat?.id ?? ""),
  telegramUserId: String(ctx.from?.id ?? "")
});

const getLinkedSession = async (ctx: { chat?: { id?: string | number | bigint }; from?: { id?: string | number | bigint } }) =>
  callWorkerApi<LinkedSession>("/telegram/worker/session", {
    method: "POST",
    body: JSON.stringify(resolveChatIdentity(ctx))
  });

const getLocaleForContext = (
  ctx: { from?: { language_code?: string } },
  session?: LinkedSession
) =>
  session?.linked && session.preferences?.language
    ? resolveLocale(session.preferences.language)
    : defaultLocale;

const getTranslatorForContext = async (
  ctx: { chat?: { id?: string | number | bigint }; from?: { id?: string | number | bigint; language_code?: string } },
  session?: LinkedSession
) => {
  const locale = getLocaleForContext(ctx, session);
  return createTranslator(locale);
};

const telegramCommandOrder: TelegramCommandName[] = [
  "start",
  "help",
  "link",
  "profile",
  "profiles",
  "phase",
  "status",
  "stats",
  "sit",
  "stand",
  "move",
  "pause",
  "resume",
  "stop",
  "starttimer",
  "next",
  "snooze1",
  "snooze5",
  "desktop",
  "phone",
  "both",
  "mute",
  "notify",
  "testapp",
  "language",
  "timezone"
];

const buildHelpMessage = (
  locale: SupportedLocale,
  linked: boolean,
  t: ReturnType<typeof createTranslator>
) => {
  const helpCatalog = telegramCommandHelpCatalog[locale] ?? telegramCommandHelpCatalog.en;
  return [
    t("telegramHelpTitle"),
    linked ? t("telegramHelpIntroLinked") : t("telegramHelpIntroUnlinked"),
    ...telegramCommandOrder.map((command) => {
      const entry = helpCatalog[command];
      return [
        `/${command}`,
        `${t("telegramHelpWhatItDoes")}: ${entry.description}`,
        `${t("telegramHelpExample")}: ${entry.example}`
      ].join("\n");
    })
  ].join("\n\n");
};

const buildCommandMenu = (locale: SupportedLocale) => {
  const helpCatalog = telegramCommandHelpCatalog[locale] ?? telegramCommandHelpCatalog.en;
  return telegramCommandOrder.map((command) => ({
    command,
    description: helpCatalog[command].description.slice(0, 256)
  }));
};

const applyMenuForChat = async (
  bot: Bot,
  chatId: string | number | bigint | undefined,
  locale: SupportedLocale
) => {
  if (!chatId) {
    return;
  }

  await bot.api.setMyCommands(buildCommandMenu(locale), {
    scope: {
      type: "chat",
      chat_id: String(chatId)
    }
  });
};

const sendTrackingCommand = async (accessToken: string, payload: Record<string, unknown>) =>
  callUserApi(accessToken, "/tracking/commands", {
    method: "POST",
    headers: { "x-standly-actor": "telegram" },
    body: JSON.stringify({
      ...payload,
      issuedAt: new Date().toISOString()
    })
  });

const continueTimerFromTelegram = async (accessToken: string) => {
  const state = await callUserApi<TrackingStateResponse>(accessToken, "/tracking/state");

  const snapshot = state.snapshot;
  if (!snapshot?.profileId) {
    return "no_active" as const;
  }

  if (snapshot.paused || snapshot.manualOverride) {
    await sendTrackingCommand(accessToken, {
      action: "RESUME",
      profileId: snapshot.profileId
    });
    return "resumed" as const;
  }

  const isOverdue = !!snapshot.timerEndsAt && new Date(snapshot.timerEndsAt).getTime() <= Date.now();
  if (isOverdue) {
    await sendTrackingCommand(accessToken, {
      action: "SKIP_PHASE"
    });
    return "started_next" as const;
  }

  return "already_running" as const;
};

const routeNotificationsFromTelegram = async (
  accessToken: string,
  route: "desktop" | "telegram" | "both" | "none"
) =>
  sendTrackingCommand(accessToken, {
    action: "ROUTE_NOTIFICATIONS",
    route
  });

const setManualStateFromTelegram = async (
  accessToken: string,
  manualState: "manual_sit_indefinite" | "manual_stand_indefinite" | "manual_move_indefinite"
) =>
  sendTrackingCommand(accessToken, {
    action: "SET_MANUAL_STATE",
    manualState
  });

const getNextPhaseForSnapshot = (profile: Profile, stageIndex = 0, phaseIndex = 0) => {
  const stage = profile.stages[Math.min(stageIndex, profile.stages.length - 1)];
  if (!stage || stage.phases.length === 0) {
    return undefined;
  }

  const nextPhaseIndex = (phaseIndex + 1) % stage.phases.length;
  const cycled = nextPhaseIndex === 0;
  const nextStageIndex = cycled && stageIndex < profile.stages.length - 1 ? stageIndex + 1 : stageIndex;
  const nextStage = profile.stages[Math.min(nextStageIndex, profile.stages.length - 1)];
  return nextStage?.phases[nextPhaseIndex];
};

const formatPhaseDescriptor = (
  phase:
    | {
        label: string;
        kind: string;
        durationMinutes: number;
      }
    | undefined,
  t: ReturnType<typeof createTranslator>,
  fallbackState?: string
) => {
  if (phase) {
    return `${phase.label} · ${translateState(resolveState(phase.kind), t)} · ${t("telegramMinutesShort", {
      minutes: phase.durationMinutes
    })}`;
  }

  if (fallbackState) {
    return `${translateState(resolveState(fallbackState), t)}`;
  }

  return "-";
};

const formatRemainingTime = (snapshot: TrackingSnapshot, t: ReturnType<typeof createTranslator>) => {
  const remainingMs = snapshot.paused
    ? snapshot.pausedRemainingMs
    : snapshot.timerEndsAt
      ? Math.max(0, new Date(snapshot.timerEndsAt).getTime() - Date.now())
      : undefined;

  if (!remainingMs || remainingMs <= 0) {
    return "-";
  }

  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${t("telegramMinutesShort", { minutes })} ${seconds.toString().padStart(2, "0")}s`;
};

const formatAbsoluteDateTime = (
  value: string | undefined,
  locale: "en" | "es" | "zh",
  timeZone: string
) => {
  if (!value) {
    return "-";
  }

  const formatter = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone
  });

  return `${formatter.format(new Date(value))} ${timeZone}`;
};

const formatPhaseSummary = (
  phase:
    | {
        label: string;
        kind: string;
        durationMinutes: number;
      }
    | undefined,
  t: ReturnType<typeof createTranslator>,
  fallbackState?: string
) => {
  if (phase) {
    return `${phase.label} | ${translateState(resolveState(phase.kind), t)} | ${t("telegramMinutesShort", {
      minutes: phase.durationMinutes
    })}`;
  }

  if (fallbackState) {
    return translateState(resolveState(fallbackState), t);
  }

  return "-";
};

const fetchTrackingContextMessage = async (
  accessToken: string,
  t: ReturnType<typeof createTranslator>,
  headline: string
) => {
  const [state, profiles] = await Promise.all([
    callUserApi<TrackingStateResponse>(accessToken, "/tracking/state"),
    callUserApi<Profile[]>(accessToken, "/profiles")
  ]);

  const snapshot = state.snapshot;
  if (!snapshot?.profileId) {
    return headline;
  }

  const profile = profiles.find((item) => item.id === snapshot.profileId);
  if (!profile) {
    return headline;
  }

  const stage = profile.stages[Math.min(snapshot.stageIndex ?? 0, profile.stages.length - 1)];
  const currentPhase = stage?.phases[Math.min(snapshot.phaseIndex ?? 0, Math.max((stage?.phases.length ?? 1) - 1, 0))];
  const nextPhase = getNextPhaseForSnapshot(profile, snapshot.stageIndex ?? 0, snapshot.phaseIndex ?? 0);

  return [
    headline,
    `${t("telegramProfileLabel")}: ${profile.name}`,
    `${t("telegramCurrentPhaseLabel")}: ${formatPhaseSummary(currentPhase, t, snapshot.currentState)}`,
    `${t("telegramNextPhaseLabel")}: ${formatPhaseSummary(nextPhase, t)}`
  ].join("\n");
};

const fetchTrackingPhaseDetailsMessage = async (
  accessToken: string,
  t: ReturnType<typeof createTranslator>,
  locale: "en" | "es" | "zh",
  timeZone: string
) => {
  const [state, profiles] = await Promise.all([
    callUserApi<TrackingStateResponse>(accessToken, "/tracking/state"),
    callUserApi<Profile[]>(accessToken, "/profiles")
  ]);

  const snapshot = state.snapshot;
  if (!snapshot?.profileId) {
    return t("telegramNoActiveTracking");
  }

  const profile = profiles.find((item) => item.id === snapshot.profileId);
  if (!profile) {
    return t("telegramNoActiveTracking");
  }

  const stage = profile.stages[Math.min(snapshot.stageIndex ?? 0, profile.stages.length - 1)];
  const currentPhase = stage?.phases[Math.min(snapshot.phaseIndex ?? 0, Math.max((stage?.phases.length ?? 1) - 1, 0))];
  const nextPhase = getNextPhaseForSnapshot(profile, snapshot.stageIndex ?? 0, snapshot.phaseIndex ?? 0);
  const phaseStartedAt = snapshot.phaseStartedAt ?? state.openEvent?.startedAt;

  return [
    t("telegramPhaseDetailsTitle"),
    `${t("telegramProfileLabel")}: ${profile.name}`,
    `${t("telegramStageLabel")}: ${stage?.name ?? "-"}`,
    `${t("currentState")}: ${translateState(resolveState(snapshot.currentState ?? "paused"), t)}`,
    `${t("telegramTrackingStatusLabel")}: ${snapshot.paused ? t("telegramTrackingPaused") : t("telegramTrackingRunning")}`,
    `${t("telegramCurrentPhaseLabel")}: ${formatPhaseSummary(currentPhase, t, snapshot.currentState)}`,
    `${t("telegramNextPhaseLabel")}: ${formatPhaseSummary(nextPhase, t)}`,
    `${t("notificationRoute")}: ${translateRoute(snapshot.currentRoute ?? "desktop", t)}`,
    `${t("telegramRemainingLabel")}: ${formatRemainingTime(snapshot, t)}`,
    `${t("telegramEndsAtLabel")}: ${formatAbsoluteDateTime(snapshot.timerEndsAt, locale, timeZone)}`,
    `${t("telegramPhaseStartedLabel")}: ${formatAbsoluteDateTime(phaseStartedAt, locale, timeZone)}`
  ].join("\n");
};

const normalizeProfileSelector = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const truncateTelegramLabel = (value: string, max = 26) =>
  value.length <= max ? value : `${value.slice(0, Math.max(1, max - 1)).trimEnd()}…`;

const summarizeProfileCycle = (profile: Profile, t: ReturnType<typeof createTranslator>) => {
  const firstStage = profile.stages[0];
  if (!firstStage?.phases?.length) {
    return "-";
  }

  return firstStage.phases
    .map(
      (phase) =>
        `${translateState(resolveState(phase.kind), t)} ${t("telegramMinutesShort", {
          minutes: phase.durationMinutes
        })}`
    )
    .join(" / ");
};

const buildProfilesInlineKeyboard = (
  profiles: Profile[],
  activeProfileId: string | undefined,
  t: ReturnType<typeof createTranslator>
) => {
  const keyboard = new InlineKeyboard();
  for (const [index, profile] of profiles.entries()) {
    const prefix = profile.id === activeProfileId ? "●" : `${index + 1}.`;
    const typeLabel = profile.kind === "scientific" ? t("profileScientific") : t("profileCustom");
    keyboard.text(
      `${prefix} ${truncateTelegramLabel(profile.name, 20)} · ${truncateTelegramLabel(typeLabel, 8)}`,
      `profile:${profile.id}`
    );
    keyboard.row();
  }
  return keyboard;
};

const fetchProfilesForSelection = async (
  accessToken: string
): Promise<{ profiles: Profile[]; activeProfileId?: string }> => {
  const [profiles, state] = await Promise.all([
    callUserApi<Profile[]>(accessToken, "/profiles"),
    callUserApi<TrackingStateResponse>(accessToken, "/tracking/state")
  ]);

  return {
    profiles,
    activeProfileId: state.snapshot?.profileId
  };
};

const buildProfilesListMessage = async (
  accessToken: string,
  t: ReturnType<typeof createTranslator>
) => {
  const { profiles, activeProfileId } = await fetchProfilesForSelection(accessToken);
  if (profiles.length === 0) {
    return {
      text: t("telegramProfileEmpty")
    };
  }

  const lines = profiles.map((profile, index) => {
    const badges = [
      profile.kind === "scientific" ? t("profileScientific") : t("profileCustom"),
      profile.id === activeProfileId ? t("profileActive") : undefined
    ]
      .filter(Boolean)
      .join(" · ");

    return `${index + 1}. ${profile.name}${badges ? ` [${badges}]` : ""}\n${summarizeProfileCycle(profile, t)}`;
  });

  return {
    text: [t("telegramProfilesListTitle"), lines.join("\n\n"), t("telegramProfileListHint")].join("\n\n"),
    reply_markup: buildProfilesInlineKeyboard(profiles, activeProfileId, t)
  };
};

const resolveSelectedProfile = (selection: string, profiles: Profile[]) => {
  const trimmed = selection.trim();
  if (!trimmed) {
    return undefined;
  }

  if (/^\d+$/.test(trimmed)) {
    const index = Number(trimmed) - 1;
    return profiles[index];
  }

  const normalized = normalizeProfileSelector(trimmed);
  const exact = profiles.find(
    (profile) => profile.id === trimmed || normalizeProfileSelector(profile.name) === normalized
  );
  if (exact) {
    return exact;
  }

  const partialMatches = profiles.filter((profile) =>
    normalizeProfileSelector(profile.name).includes(normalized)
  );

  return partialMatches.length === 1 ? partialMatches[0] : undefined;
};

const replyWithProfileList = async (ctx: any, accessToken: string, t: ReturnType<typeof createTranslator>) => {
  const payload = await buildProfilesListMessage(accessToken, t);
  await ctx.reply(payload.text, payload.reply_markup ? { reply_markup: payload.reply_markup } : undefined);
};

const switchProfileAndReply = async (
  ctx: any,
  selection: string,
  session: Extract<LinkedSession, { linked: true }>,
  t: ReturnType<typeof createTranslator>
) => {
  const { profiles } = await fetchProfilesForSelection(session.accessToken);
  if (profiles.length === 0) {
    await ctx.reply(t("telegramProfileEmpty"));
    return;
  }

  const selectedProfile = resolveSelectedProfile(selection, profiles);
  if (!selectedProfile) {
    await ctx.reply(t("telegramProfileNotFound"));
    await replyWithProfileList(ctx, session.accessToken, t);
    return;
  }

  await sendTrackingCommand(session.accessToken, {
    action: "SWITCH_PROFILE",
    profileId: selectedProfile.id
  });

  await ctx.reply(
    await fetchTrackingContextMessage(
      session.accessToken,
      t,
      t("telegramProfileSwitched", {
        profile: selectedProfile.name
      })
    )
  );
};

async function bootstrap() {
  if (!botToken) {
    console.log("[standly-worker] TELEGRAM_BOT_TOKEN not configured; worker will stay idle.");
    return;
  }
  if (!workerSecret) {
    console.log("[standly-worker] TELEGRAM_WORKER_SECRET not configured; worker will stay idle.");
    return;
  }

  const bot = new Bot(botToken);
  const keyboard = new Keyboard()
    .text("/link")
    .text("/help")
    .text("/profile")
    .text("/profiles")
    .row()
    .text("/phase")
    .text("/status")
    .text("/stats")
    .row()
    .text("/sit")
    .text("/stand")
    .text("/move")
    .row()
    .text("/pause")
    .text("/resume")
    .text("/stop")
    .row()
    .text("/starttimer")
    .text("/next")
    .row()
    .text("/snooze1")
    .text("/snooze5")
    .row()
    .text("/desktop")
    .text("/phone")
    .text("/both")
    .text("/mute")
    .row()
    .text("/notify")
    .text("/testapp")
    .text("/language")
    .text("/timezone");

  await bot.api.setMyCommands(buildCommandMenu(defaultLocale)).catch((error) => {
    console.warn("[standly-worker] Failed to register Telegram commands menu.", error);
  });

  const formatNotificationMessage = (job: NotificationJob) => {
    const locale = resolveLocale(job.locale);
    const t = createTranslator(locale);

    if (job.type === "test") {
      return `${t("appName")}\n${t("telegramTestMessageBody")}`;
    }

    if (job.type === "route" && job.route) {
      return `${t("appName")}\n${t("notificationRoute")}: ${translateRoute(job.route, t)}`;
    }

    if (job.reason === "phase_transition") {
      const minutes = job.durationMinutes ?? 0;
      const body =
        resolveState(job.state ?? "paused") === "standing"
          ? t("notificationStandFor", { minutes })
          : resolveState(job.state ?? "paused") === "moving"
            ? t("notificationMoveFor", { minutes })
            : resolveState(job.state ?? "paused") === "sitting"
              ? t("notificationSitFor", { minutes })
              : t("notificationPausedMessage");
      return `${t("appName")}\n${body}`;
    }

    const stateLabel = job.state ? translateState(resolveState(job.state), t) : t("loading");
    const lines = [`${t("appName")}`, `${t("currentState")}: ${stateLabel}`];
    if (job.durationMinutes && job.durationMinutes > 0) {
      lines.push(`${t("visibleTimer")}: ${job.durationMinutes} min`);
    }
    return lines.join("\n");
  };

  const flushNotifications = async () => {
    const claimed = await callWorkerApi<{ jobs: NotificationJob[] }>("/telegram/worker/notifications/claim", {
      method: "POST",
      body: JSON.stringify({ limit: 20 })
    }).catch(() => ({ jobs: [] }));

    for (const job of claimed.jobs) {
      try {
        await bot.api.sendMessage(job.chatId, formatNotificationMessage(job), {
          reply_markup: keyboard
        });
        await callWorkerApi("/telegram/worker/notifications/complete", {
          method: "POST",
          body: JSON.stringify({ jobId: job.id })
        });
        await delay(150);
      } catch (error) {
        await callWorkerApi("/telegram/worker/notifications/fail", {
          method: "POST",
          body: JSON.stringify({
            jobId: job.id,
            error: error instanceof Error ? error.message : "send_failed"
          })
        }).catch(() => undefined);
      }
    }
  };

  bot.command("start", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const locale = getLocaleForContext(ctx, session);
    const t = createTranslator(locale);
    await applyMenuForChat(bot, ctx.chat?.id, locale).catch(() => undefined);
    if (session.linked) {
      await ctx.reply(t("telegramStarted"), { reply_markup: keyboard });
      return;
    }
    await ctx.reply(`${t("telegramStarted")}\n\n${t("telegramLinkRequired")}`, {
      reply_markup: keyboard
    });
  });

  bot.command("help", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const locale = getLocaleForContext(ctx, session);
    const t = createTranslator(locale);
    await applyMenuForChat(bot, ctx.chat?.id, locale).catch(() => undefined);
    await ctx.reply(buildHelpMessage(locale, session.linked, t), {
      reply_markup: keyboard
    });
  });

  bot.command("link", async (ctx) => {
    const code = ctx.match?.toString().trim().split(/\s+/)[0] ?? "";
    const fallbackTranslator = createTranslator(defaultLocale);
    if (!code) {
      await ctx.reply(fallbackTranslator("telegramLinkHelp"));
      return;
    }

    try {
      await callWorkerApi("/telegram/worker/link", {
        method: "POST",
        body: JSON.stringify({
          code,
          ...resolveChatIdentity(ctx)
        })
      });
      const session = await getLinkedSession(ctx);
      const locale = getLocaleForContext(ctx, session);
      const t = createTranslator(locale);
      await applyMenuForChat(bot, ctx.chat?.id, locale).catch(() => undefined);
      if (!session.linked) {
        await ctx.reply(t("telegramLinkInvalid"));
        return;
      }
      await ctx.reply(t("telegramLinked", { displayName: session.user.displayName }), {
        reply_markup: keyboard
      });
    } catch {
      await ctx.reply(fallbackTranslator("telegramLinkInvalid"));
    }
  });

  bot.command("profile", async (ctx) => {
    const selection = ctx.match?.toString().trim() ?? "";
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      if (!selection) {
        await replyWithProfileList(ctx, session.accessToken, t);
        return;
      }

      await switchProfileAndReply(ctx, selection, session, t);
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("profiles", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await replyWithProfileList(ctx, session.accessToken, t);
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("stats", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      const summary = await callUserApi<{
        sittingMinutes: number;
        standingMinutes: number;
        movingMinutes: number;
        cyclesCompleted: number;
      }>(session.accessToken, "/stats/summary");
      await ctx.reply(
        t("telegramStats", {
          sitting: summary.sittingMinutes,
          standing: summary.standingMinutes,
          moving: summary.movingMinutes,
          cycles: summary.cyclesCompleted
        })
      );
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  const replyWithPhaseDetails = async (ctx: any) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      const locale = resolveLocale(session.preferences?.language ?? ctx.from?.language_code);
      const timeZone = resolveTimeZone(session.preferences?.timezone);
      await ctx.reply(await fetchTrackingPhaseDetailsMessage(session.accessToken, t, locale, timeZone));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  };

  bot.command("phase", replyWithPhaseDetails);
  bot.command("status", replyWithPhaseDetails);

  bot.command("pause", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await sendTrackingCommand(session.accessToken, {
        action: "PAUSE_ALL"
      });
      await ctx.reply(await fetchTrackingContextMessage(session.accessToken, t, t("telegramPaused")));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("resume", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await sendTrackingCommand(session.accessToken, {
        action: "RESUME"
      });
      await ctx.reply(await fetchTrackingContextMessage(session.accessToken, t, t("telegramResumed")));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("starttimer", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      const outcome = await continueTimerFromTelegram(session.accessToken);
      if (outcome === "started_next") {
        await ctx.reply(await fetchTrackingContextMessage(session.accessToken, t, t("telegramTimerStarted")));
        return;
      }
      if (outcome === "resumed") {
        await ctx.reply(await fetchTrackingContextMessage(session.accessToken, t, t("telegramResumed")));
        return;
      }
      if (outcome === "already_running") {
        await ctx.reply(await fetchTrackingContextMessage(session.accessToken, t, t("telegramTimerAlreadyRunning")));
        return;
      }
      await ctx.reply(t("telegramNoActiveTracking"));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("notify", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await routeNotificationsFromTelegram(session.accessToken, "telegram");
      await ctx.reply(t("telegramNotifyPhone"));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("desktop", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await routeNotificationsFromTelegram(session.accessToken, "desktop");
      await ctx.reply(t("telegramNotifyDesktop"));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("phone", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await routeNotificationsFromTelegram(session.accessToken, "telegram");
      await ctx.reply(t("telegramNotifyPhone"));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("both", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await routeNotificationsFromTelegram(session.accessToken, "both");
      await ctx.reply(t("telegramNotifyBoth"));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("mute", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await routeNotificationsFromTelegram(session.accessToken, "none");
      await ctx.reply(t("telegramNotifyMuted"));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("sit", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await setManualStateFromTelegram(session.accessToken, "manual_sit_indefinite");
      await ctx.reply(await fetchTrackingContextMessage(session.accessToken, t, t("telegramManualSit")));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("stand", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await setManualStateFromTelegram(session.accessToken, "manual_stand_indefinite");
      await ctx.reply(await fetchTrackingContextMessage(session.accessToken, t, t("telegramManualStand")));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("move", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await setManualStateFromTelegram(session.accessToken, "manual_move_indefinite");
      await ctx.reply(await fetchTrackingContextMessage(session.accessToken, t, t("telegramManualMove")));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("next", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await sendTrackingCommand(session.accessToken, {
        action: "SKIP_PHASE"
      });
      await ctx.reply(await fetchTrackingContextMessage(session.accessToken, t, t("telegramSkippedPhase")));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("snooze1", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await sendTrackingCommand(session.accessToken, {
        action: "SNOOZE",
        snoozeMinutes: 1
      });
      await ctx.reply(await fetchTrackingContextMessage(session.accessToken, t, t("telegramSnoozed", { minutes: 1 })));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("snooze5", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await sendTrackingCommand(session.accessToken, {
        action: "SNOOZE",
        snoozeMinutes: 5
      });
      await ctx.reply(await fetchTrackingContextMessage(session.accessToken, t, t("telegramSnoozed", { minutes: 5 })));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("stop", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      const result = await callUserApi<{ emittedEvents?: Array<unknown> }>(session.accessToken, "/tracking/commands", {
        method: "POST",
        headers: { "x-standly-actor": "telegram" },
        body: JSON.stringify({
          action: "STOP",
          issuedAt: new Date().toISOString()
        })
      });
      if ((result.emittedEvents?.length ?? 0) === 0) {
        await ctx.reply(t("telegramAlreadyStopped"));
        return;
      }
      await ctx.reply(t("telegramStopped"));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("testapp", async (ctx) => {
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    try {
      await callUserApi(session.accessToken, "/telegram/desktop-test-alert", {
        method: "POST"
      });
      await ctx.reply(t("telegramDesktopTestAlertSent"));
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("language", async (ctx) => {
    const requested = ctx.match?.toString().trim().split(/\s+/)[0] ?? "";
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }
    if (!requested) {
      await ctx.reply(t("telegramLanguageHelp"));
      return;
    }

    try {
      const locale = resolveLocale(requested);
      await callUserApi(session.accessToken, "/users/preferences", {
        method: "PUT",
        body: JSON.stringify({ language: locale })
      });
      await applyMenuForChat(bot, ctx.chat?.id, locale).catch(() => undefined);
      const localizedTranslator = createTranslator(locale);
      await ctx.reply(localizedTranslator("telegramLanguageSet", { language: localeLabels[locale] }), {
        reply_markup: keyboard
      });
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.command("timezone", async (ctx) => {
    const requested = ctx.match?.toString().trim() ?? "";
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);
    if (!session.linked) {
      await ctx.reply(t("telegramLinkRequired"));
      return;
    }

    if (!requested) {
      await ctx.reply(t("telegramTimezoneCurrent", { timezone: resolveTimeZone(session.preferences?.timezone) }));
      return;
    }

    const resolvedTimeZone = resolveTimeZone(requested, "");
    if (!resolvedTimeZone) {
      await ctx.reply(t("telegramTimezoneInvalid"));
      return;
    }

    try {
      await callUserApi(session.accessToken, "/users/preferences", {
        method: "PUT",
        body: JSON.stringify({ timezone: resolvedTimeZone })
      });
      await ctx.reply(t("telegramTimezoneSet", { timezone: resolvedTimeZone }), {
        reply_markup: keyboard
      });
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  bot.callbackQuery(/^profile:(.+)$/, async (ctx) => {
    const profileId = ctx.match?.[1] ?? "";
    const session = await getLinkedSession(ctx).catch(() => ({ linked: false } as const));
    const t = await getTranslatorForContext(ctx, session);

    if (!session.linked) {
      await ctx.answerCallbackQuery({
        text: t("telegramLinkRequired")
      });
      return;
    }

    try {
      await ctx.answerCallbackQuery();
      await switchProfileAndReply(ctx, profileId, session, t);
    } catch {
      await ctx.reply(t("telegramApiError"));
    }
  });

  setInterval(() => {
    void flushNotifications();
  }, 5_000);
  void flushNotifications();
  void bot.start();
  console.log(
    `[standly-worker] Telegram bot started with real account linking support for ${supportedLocales.join(", ")}.`
  );
}

const resolveState = (value: string) => {
  switch (value) {
    case "sitting":
    case "standing":
    case "moving":
    case "paused":
    case "manual_sit_indefinite":
    case "manual_stand_indefinite":
    case "manual_move_indefinite":
      return value;
    default:
      return "paused";
  }
};

bootstrap();
