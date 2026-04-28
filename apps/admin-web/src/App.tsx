import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ActionButton, AppShell, Field, HeroAction, MetricCard, NoticeCard, Panel, SectionHeading, SelectInput, StatusBadge } from "@standly/ui";
import { createTranslator, defaultLocale, defaultTimeZone, listSupportedTimeZones, localeLabels, resolveLocale, resolveTimeZone, supportedLocales, translateRoute, translateState } from "@standly/i18n";

const defaultBaseUrl = "http://127.0.0.1:4000";
const languageStorageKey = "standly.admin.language";
const adminTimeZoneStorageKey = "standly.admin.timezone.v2";
const tokenStorageKey = "standly.admin.jwt";
const adminTokenStorageKey = "standly.admin.bootstrap";
const pageSize = 12;
const defaultAdminPanelTimeZone = "America/Mexico_City";
const inputClassName = "w-full rounded-2xl border border-white/70 bg-white/95 px-4 py-3 text-sm font-black text-slate-800 shadow-[0_10px_22px_rgba(148,163,184,0.18)] outline-none transition focus:border-emerald-300 focus:ring-4 focus:ring-emerald-100";
const miniButtonClassName = "inline-flex items-center justify-center rounded-full border px-3 py-2 text-xs font-black transition active:translate-y-0.5";

type StatsPeriod = "day" | "week" | "month";
type RoleFilter = "all" | "admin" | "user";
type TelegramFilter = "all" | "linked" | "unlinked";
type LanguageFilter = "all" | "en" | "es" | "zh";
type StateFilter = "all" | "sitting" | "standing" | "moving" | "paused" | "manual_sit_indefinite" | "manual_stand_indefinite" | "manual_move_indefinite";
type RouteFilter = "all" | "desktop" | "telegram" | "both" | "none";
type SessionFilter = "all" | "connected" | "disconnected";
type SortBy = "updated" | "user" | "state" | "day" | "week" | "month";
type SortDir = "asc" | "desc";

type AdminUserStats = { period: StatsPeriod; bucket: string; date: string; sittingMinutes: number; standingMinutes: number; movingMinutes: number; pausedMinutes: number; cyclesCompleted: number; updatedAt?: string; updatedBy?: string; };
type AdminUser = { id: string; email: string; displayName: string; roles: string[]; createdAt: string; updatedAt: string; preferences: { language?: string; timezone?: string }; snapshot?: { currentState?: string; currentRoute?: string; profileId?: string; paused?: boolean }; telegram?: { enabled: boolean; chatId?: string }; connection?: { connected: boolean }; stats: Record<StatsPeriod, AdminUserStats>; };
type AdminUsersPage = { items: AdminUser[]; total: number; page: number; pageSize: number; hasMore: boolean; };
type AdminStatsDraft = { period: StatsPeriod; bucket: string; sittingMinutes: number; standingMinutes: number; movingMinutes: number; pausedMinutes: number; cyclesCompleted: number; updatedAt?: string; updatedBy?: string; customBucket?: boolean; dirtyValues?: boolean; };
type AdminAccountDraft = { displayName: string; email: string; };
type AdminFilters = { search: string; role: RoleFilter; telegram: TelegramFilter; language: LanguageFilter; state: StateFilter; route: RouteFilter; profile: string; session: SessionFilter; };

const requestJson = async (path: string, token: string, adminToken: string, baseUrl: string, init?: RequestInit) => {
  const headers = new Headers(init?.headers ?? {});
  if (token) headers.set("authorization", `Bearer ${token}`);
  headers.set("x-admin-token", adminToken);
  if (init?.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(`${baseUrl}/v1${path}`, { ...init, headers });
  if (!response.ok) {
    let message = `Request failed: ${response.status}`;
    try {
      const payload = await response.json() as { message?: string | string[] };
      if (Array.isArray(payload.message)) {
        message = payload.message[0] ?? message;
      } else if (payload.message) {
        message = payload.message;
      }
    } catch {
      try {
        const payload = await response.text();
        if (payload.trim()) {
          message = payload.trim();
        }
      } catch {
        // Keep fallback status message.
      }
    }
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
};

const createDraftFromUser = (user: AdminUser, period: StatsPeriod): AdminStatsDraft => {
  const stats = user.stats[period];
  return { period, bucket: stats.bucket, sittingMinutes: stats.sittingMinutes, standingMinutes: stats.standingMinutes, movingMinutes: stats.movingMinutes, pausedMinutes: stats.pausedMinutes, cyclesCompleted: stats.cyclesCompleted, updatedAt: stats.updatedAt, updatedBy: stats.updatedBy, customBucket: false, dirtyValues: false };
};

const formatDateTime = (value?: string, locale = defaultLocale, timeZone?: string) =>
  value
    ? new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: timeZone || undefined
      }).format(new Date(value))
    : "--";
const translateAdminIssue = (issue: string | undefined, t: ReturnType<typeof createTranslator>) => {
  if (!issue) {
    return undefined;
  }
  switch (issue) {
    case "email_already_exists":
      return t("emailAlreadyExists");
    default:
      return issue;
  }
};
const formatBucketLabel = (stats: Pick<AdminUserStats, "period" | "bucket">, t: ReturnType<typeof createTranslator>) => stats.period === "week" ? `${t("periodWeek")} ${stats.bucket}` : stats.period === "month" ? `${t("periodMonth")} ${stats.bucket}` : `${t("periodDay")} ${stats.bucket}`;
const buildUsersPath = (filters: AdminFilters, sortBy: SortBy, sortDir: SortDir, page: number, timeZone: string) => {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (filters.search.trim()) params.set("q", filters.search.trim());
  if (filters.role !== "all") params.set("role", filters.role);
  if (filters.telegram !== "all") params.set("telegram", filters.telegram);
  if (filters.language !== "all") params.set("language", filters.language);
  if (filters.state !== "all") params.set("state", filters.state);
  if (filters.route !== "all") params.set("route", filters.route);
  if (filters.profile.trim()) params.set("profile", filters.profile.trim());
  if (filters.session !== "all") params.set("session", filters.session);
  params.set("timeZone", timeZone);
  params.set("sortBy", sortBy);
  params.set("sortDir", sortDir);
  return `/admin/users?${params.toString()}`;
};

const MinuteBlock = ({ stats, t }: { stats: AdminUserStats; t: ReturnType<typeof createTranslator> }) => (
  <div className="rounded-[20px] border border-white/80 bg-white/70 p-2.5">
    <div className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">{formatBucketLabel(stats, t)}</div>
    <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] font-black text-slate-800">
      <span><span className="text-slate-500">{t("adminShortSitting")}</span> {stats.sittingMinutes}</span>
      <span><span className="text-slate-500">{t("adminShortStanding")}</span> {stats.standingMinutes}</span>
      <span><span className="text-slate-500">{t("adminShortMoving")}</span> {stats.movingMinutes}</span>
      <span><span className="text-slate-500">{t("adminShortPaused")}</span> {stats.pausedMinutes}</span>
    </div>
    <div className="mt-2 text-[11px] font-black text-slate-800">
      <span className="text-slate-500">{t("cyclesLabel")}</span> {stats.cyclesCompleted}
    </div>
  </div>
);

const MiniButton = ({ tone = "ghost", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "primary" | "danger" | "ghost" }) => {
  const palette = tone === "primary" ? "border-emerald-400 bg-emerald-500 text-white shadow-[0_10px_24px_rgba(16,185,129,0.24)] hover:bg-emerald-600" : tone === "danger" ? "border-rose-300 bg-rose-500 text-white shadow-[0_10px_24px_rgba(244,63,94,0.2)] hover:bg-rose-600" : "border-white/80 bg-white/92 text-slate-900 hover:bg-white";
  return <button type="button" className={`${miniButtonClassName} ${palette}`} {...props} />;
};

const SortHeader = ({
  label,
  column,
  sortBy,
  sortDir,
  onToggle
}: {
  label: string;
  column: SortBy;
  sortBy: SortBy;
  sortDir: SortDir;
  onToggle: (column: SortBy) => void;
}) => {
  const active = sortBy === column;
  const arrow = active ? (sortDir === "asc" ? "↑" : "↓") : "↕";
  return (
    <button type="button" className="inline-flex items-center gap-2 text-left text-xs font-black uppercase tracking-[0.18em]" onClick={() => onToggle(column)}>
      <span>{label}</span>
      <span className={active ? "text-emerald-300" : "text-slate-400"}>{arrow}</span>
    </button>
  );
};

export function App() {
  const [baseUrl, setBaseUrl] = useState(defaultBaseUrl);
  const [token, setToken] = useState(() => (typeof window === "undefined" ? "" : window.localStorage.getItem(tokenStorageKey) ?? ""));
  const [adminToken, setAdminToken] = useState(() => typeof window === "undefined" ? "replace-me-bootstrap" : window.localStorage.getItem(adminTokenStorageKey) ?? "replace-me-bootstrap");
  const [language, setLanguage] = useState(() => typeof window === "undefined" ? defaultLocale : resolveLocale(window.localStorage.getItem(languageStorageKey)));
  const [adminTimeZone, setAdminTimeZone] = useState(() =>
    typeof window === "undefined"
      ? defaultAdminPanelTimeZone
      : resolveTimeZone(window.localStorage.getItem(adminTimeZoneStorageKey), defaultAdminPanelTimeZone)
  );
  const [filters, setFilters] = useState<AdminFilters>({ search: "", role: "all", telegram: "all", language: "all", state: "all", route: "all", profile: "", session: "all" });
  const [sortBy, setSortBy] = useState<SortBy>("updated");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [drafts, setDrafts] = useState<Record<string, AdminStatsDraft>>({});
  const [accountDrafts, setAccountDrafts] = useState<Record<string, AdminAccountDraft>>({});
  const [timezoneDrafts, setTimezoneDrafts] = useState<Record<string, string>>({});
  const [passwordDrafts, setPasswordDrafts] = useState<Record<string, string>>({});
  const [passwordRevealByUser, setPasswordRevealByUser] = useState<Record<string, string>>({});
  const [selectedUserId, setSelectedUserId] = useState<string>();
  const [adminNotice, setAdminNotice] = useState<string>();
  const [adminError, setAdminError] = useState<string>();
  const [savingUserId, setSavingUserId] = useState<string>();
  const [savingAllUserId, setSavingAllUserId] = useState<string>();
  const [passwordSavingUserId, setPasswordSavingUserId] = useState<string>();
  const [bootstrappedDevSession, setBootstrappedDevSession] = useState(false);
  const selectedEditorRef = useRef<HTMLDivElement | null>(null);
  const t = createTranslator(language);
  const availableTimeZones = useMemo(() => listSupportedTimeZones(), []);

  useEffect(() => { window.localStorage.setItem(languageStorageKey, language); }, [language]);
  useEffect(() => { window.localStorage.setItem(adminTimeZoneStorageKey, adminTimeZone); }, [adminTimeZone]);
  useEffect(() => { window.localStorage.setItem(tokenStorageKey, token); }, [token]);
  useEffect(() => { window.localStorage.setItem(adminTokenStorageKey, adminToken); }, [adminToken]);

  const fetchDevSession = async () => {
    const response = await fetch(`${baseUrl}/v1/auth/dev-session`, { method: "POST" });
    if (!response.ok) throw new Error(`dev_session_failed_${response.status}`);
    const payload = (await response.json()) as { accessToken: string };
    setToken(payload.accessToken);
    setAdminNotice(t("adminDevSessionReady"));
    setAdminError(undefined);
  };

  useEffect(() => {
    if (bootstrappedDevSession || token) return;
    setBootstrappedDevSession(true);
    void fetchDevSession().catch(() => setAdminError(t("adminDevSessionFailed")));
  }, [bootstrappedDevSession, token]);

  const queryEnabled = Boolean(token && adminToken);
  const adminModules = useQuery({ queryKey: ["modules", baseUrl, token, adminToken], enabled: queryEnabled, queryFn: () => requestJson("/admin/modules", token, adminToken, baseUrl) as Promise<{ module: string; enabled: boolean }[]> });
  const scienceProfiles = useQuery({ queryKey: ["science", baseUrl, token, adminToken, language], enabled: queryEnabled, queryFn: () => requestJson(`/science/profiles?lang=${language}`, token, adminToken, baseUrl) as Promise<{ id: string; name: string; evidenceStrength: string; sourceKind: string }[]> });
  const adminUsersQuery = useInfiniteQuery({
    queryKey: ["admin-users", baseUrl, token, adminToken, adminTimeZone, filters.search, filters.role, filters.telegram, filters.language, filters.state, filters.route, filters.profile, filters.session, sortBy, sortDir],
    enabled: queryEnabled,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => requestJson(buildUsersPath(filters, sortBy, sortDir, pageParam, adminTimeZone), token, adminToken, baseUrl) as Promise<AdminUsersPage>,
    getNextPageParam: (lastPage) => lastPage.hasMore ? lastPage.page + 1 : undefined
  });

  const adminUsers = adminUsersQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const totalUsers = adminUsersQuery.data?.pages[0]?.total ?? 0;
  const selectedUser = adminUsers.find((user) => user.id === selectedUserId);
  const selectedDraft = selectedUser ? drafts[selectedUser.id] ?? createDraftFromUser(selectedUser, "day") : undefined;
  const selectedSummaryQuery = useQuery({
    queryKey: ["admin-user-summary", baseUrl, token, adminToken, selectedUser?.id, selectedDraft?.period, selectedDraft?.bucket],
    enabled: Boolean(queryEnabled && selectedUser && selectedDraft?.period && selectedDraft?.bucket),
    queryFn: () =>
      requestJson(
        `/admin/users/${selectedUser!.id}/stats?period=${selectedDraft!.period}&bucket=${encodeURIComponent(selectedDraft!.bucket)}`,
        token,
        adminToken,
        baseUrl
      ) as Promise<{ userId: string; summary: AdminUserStats }>
  });
  const stats = { enabled: (adminModules.data ?? []).filter((module) => module.enabled).length, total: adminModules.data?.length ?? 0, scienceProfiles: scienceProfiles.data?.length ?? 0, users: totalUsers };

  useEffect(() => {
    if (!adminUsers.length) {
      setSelectedUserId(undefined);
      return;
    }
    const firstUser = adminUsers[0];
    if (!firstUser) {
      return;
    }
    setSelectedUserId((current) => current && adminUsers.some((user) => user.id === current) ? current : firstUser.id);
    setDrafts((current) => {
      const next = { ...current };
      for (const user of adminUsers) {
        const existing = next[user.id];
        if (!existing) {
          next[user.id] = createDraftFromUser(user, "day");
          continue;
        }
        if (!existing.customBucket && !existing.dirtyValues) {
          next[user.id] = createDraftFromUser(user, existing.period);
        }
      }
      return next;
    });
    setAccountDrafts((current) => {
      const next = { ...current };
      for (const user of adminUsers) {
        if (!next[user.id]) {
          next[user.id] = {
            displayName: user.displayName,
            email: user.email
          };
        }
      }
      return next;
    });
    setTimezoneDrafts((current) => {
      const next = { ...current };
      for (const user of adminUsers) {
        if (!next[user.id]) {
          next[user.id] = user.preferences.timezone ?? defaultTimeZone;
        }
      }
      return next;
    });
  }, [adminUsers]);

  useEffect(() => {
    if (!selectedUser || !selectedSummaryQuery.data?.summary) {
      return;
    }
    if (selectedDraft?.dirtyValues) {
      return;
    }
    const summary = selectedSummaryQuery.data.summary;
    setDrafts((current) => ({
      ...current,
        [selectedUser.id]: {
          period: summary.period,
          bucket: summary.bucket,
          sittingMinutes: summary.sittingMinutes,
          standingMinutes: summary.standingMinutes,
          movingMinutes: summary.movingMinutes,
          pausedMinutes: summary.pausedMinutes,
          cyclesCompleted: summary.cyclesCompleted,
          updatedAt: summary.updatedAt,
          updatedBy: summary.updatedBy,
          customBucket: current[selectedUser.id]?.customBucket ?? false,
          dirtyValues: false
        }
    }));
  }, [selectedDraft?.dirtyValues, selectedSummaryQuery.data, selectedUser]);

  const toggleSort = (column: SortBy) => {
    if (sortBy === column) {
      setSortDir((current) => current === "asc" ? "desc" : "asc");
      return;
    }
    setSortBy(column);
    setSortDir(column === "user" || column === "state" ? "asc" : "desc");
  };

  const updateDraftPeriod = (user: AdminUser, period: StatsPeriod) => setDrafts((current) => ({ ...current, [user.id]: createDraftFromUser(user, period) }));
  const updateDraftBucket = (userId: string, bucket: string) =>
    setDrafts((current) => ({
      ...current,
      [userId]: {
        ...(current[userId] ?? { period: "day", bucket, sittingMinutes: 0, standingMinutes: 0, movingMinutes: 0, pausedMinutes: 0, cyclesCompleted: 0, customBucket: true, dirtyValues: false }),
        bucket,
        customBucket: true,
        dirtyValues: false
      }
    }));
  const updateDraftField = (userId: string, field: keyof Pick<AdminStatsDraft, "sittingMinutes" | "standingMinutes" | "movingMinutes" | "pausedMinutes">, value: number) =>
    setDrafts((current) => ({
      ...current,
      [userId]: {
        ...(current[userId] ?? { period: "day", bucket: "", sittingMinutes: 0, standingMinutes: 0, movingMinutes: 0, pausedMinutes: 0, cyclesCompleted: 0, dirtyValues: false }),
        [field]: Math.max(0, Math.round(value)),
        dirtyValues: true
      }
    }));
  const openUserEditor = (userId: string) => {
    const user = adminUsers.find((entry) => entry.id === userId);
    if (user) {
      setDrafts((current) => {
        const existing = current[userId];
        const period = existing?.period ?? "day";
        return {
          ...current,
          [userId]: createDraftFromUser(user, period)
        };
      });
    }
    setSelectedUserId(userId);
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        selectedEditorRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start"
        });
      }, 0);
    });
  };
  const confirmReset = (user: AdminUser, period: StatsPeriod) =>
    window.confirm(
      t("adminConfirmResetPeriod", {
        user: user.displayName,
        period: period === "day" ? t("periodDay") : period === "week" ? t("periodWeek") : t("periodMonth")
      })
    );
  const confirmSaveSelectedUser = (user: AdminUser) =>
    window.confirm(
      t("adminConfirmSaveAll", {
        user: user.displayName
      })
    );

  const saveUserStats = async (user: AdminUser, options?: { period?: StatsPeriod; reset?: boolean; bucket?: string }) => {
    const activeDraft = drafts[user.id] ?? createDraftFromUser(user, "day");
    const period = options?.period ?? activeDraft.period;
    if (options?.reset && !confirmReset(user, period)) {
      return;
    }
    const source = options?.bucket
      ? {
          ...(period === activeDraft.period ? activeDraft : createDraftFromUser(user, period)),
          bucket: options.bucket,
          customBucket: true
        }
      : period === activeDraft.period
        ? activeDraft
        : createDraftFromUser(user, period);
    const payload = { period, bucket: source.bucket, sittingMinutes: options?.reset ? 0 : source.sittingMinutes, standingMinutes: options?.reset ? 0 : source.standingMinutes, movingMinutes: options?.reset ? 0 : source.movingMinutes, pausedMinutes: options?.reset ? 0 : source.pausedMinutes };
    setSavingUserId(user.id);
    setAdminNotice(undefined);
    setAdminError(undefined);
    try {
      const response = await requestJson(`/admin/users/${user.id}/stats`, token, adminToken, baseUrl, { method: "POST", body: JSON.stringify(payload) }) as { summary: AdminUserStats };
      setDrafts((current) => ({
        ...current,
        [user.id]: {
          period,
          bucket: response.summary.bucket,
          sittingMinutes: response.summary.sittingMinutes,
          standingMinutes: response.summary.standingMinutes,
          movingMinutes: response.summary.movingMinutes,
          pausedMinutes: response.summary.pausedMinutes,
          cyclesCompleted: response.summary.cyclesCompleted,
          updatedAt: response.summary.updatedAt,
          updatedBy: response.summary.updatedBy,
          customBucket: source.customBucket ?? false,
          dirtyValues: false
        }
      }));
      await adminUsersQuery.refetch();
      setAdminNotice(options?.reset ? t("adminStatsResetDone") : t("adminStatsSaved"));
    } catch (error) {
      setAdminError(error instanceof Error ? error.message : "admin_stats_update_failed");
    } finally {
      setSavingUserId(undefined);
    }
  };

  const saveSelectedUser = async (user: AdminUser) => {
    const accountDraft = accountDrafts[user.id] ?? {
      displayName: user.displayName,
      email: user.email
    };
    const statsDraft = drafts[user.id] ?? createDraftFromUser(user, "day");
    const normalizedTimeZone = resolveTimeZone(timezoneDrafts[user.id] ?? user.preferences.timezone ?? defaultTimeZone);

    if (!confirmSaveSelectedUser(user)) {
      return;
    }

    setSavingAllUserId(user.id);
    setAdminNotice(undefined);
    setAdminError(undefined);

    try {
      const accountResponse = await requestJson(`/admin/users/${user.id}/account`, token, adminToken, baseUrl, {
        method: "PUT",
        body: JSON.stringify({
          displayName: accountDraft.displayName.trim(),
          email: accountDraft.email.trim()
        })
      }) as { displayName: string; email: string };

      const preferencesResponse = await requestJson(`/admin/users/${user.id}/preferences`, token, adminToken, baseUrl, {
        method: "PUT",
        body: JSON.stringify({
          timezone: normalizedTimeZone
        })
      }) as { preferences: { timezone?: string } };

      const statsResponse = await requestJson(`/admin/users/${user.id}/stats`, token, adminToken, baseUrl, {
        method: "POST",
        body: JSON.stringify({
          period: statsDraft.period,
          bucket: statsDraft.bucket,
          sittingMinutes: statsDraft.sittingMinutes,
          standingMinutes: statsDraft.standingMinutes,
          movingMinutes: statsDraft.movingMinutes,
          pausedMinutes: statsDraft.pausedMinutes
        })
      }) as { summary: AdminUserStats };

      setAccountDrafts((current) => ({
        ...current,
        [user.id]: {
          displayName: accountResponse.displayName,
          email: accountResponse.email
        }
      }));
      setTimezoneDrafts((current) => ({
        ...current,
        [user.id]: preferencesResponse.preferences.timezone ?? defaultTimeZone
      }));
      setDrafts((current) => ({
        ...current,
        [user.id]: {
          period: statsDraft.period,
          bucket: statsResponse.summary.bucket,
          sittingMinutes: statsResponse.summary.sittingMinutes,
          standingMinutes: statsResponse.summary.standingMinutes,
          movingMinutes: statsResponse.summary.movingMinutes,
          pausedMinutes: statsResponse.summary.pausedMinutes,
          cyclesCompleted: statsResponse.summary.cyclesCompleted,
          updatedAt: statsResponse.summary.updatedAt,
          updatedBy: statsResponse.summary.updatedBy,
          customBucket: statsDraft.customBucket ?? false,
          dirtyValues: false
        }
      }));

      await adminUsersQuery.refetch();
      setAdminNotice(t("adminAllChangesSaved"));
    } catch (error) {
      setAdminError(error instanceof Error ? error.message : "admin_save_all_failed");
    } finally {
      setSavingAllUserId(undefined);
    }
  };

  const updateUserPassword = async (user: AdminUser, generated = false) => {
    setPasswordSavingUserId(user.id);
    setAdminNotice(undefined);
    setAdminError(undefined);
    try {
      const payload = generated ? {} : { password: passwordDrafts[user.id]?.trim() };
      const response = await requestJson(`/admin/users/${user.id}/password/reset`, token, adminToken, baseUrl, {
        method: "POST",
        body: JSON.stringify(payload)
      }) as { temporaryPassword: string };
      setPasswordRevealByUser((current) => ({
        ...current,
        [user.id]: response.temporaryPassword
      }));
      if (!generated) {
        setPasswordDrafts((current) => ({
          ...current,
          [user.id]: ""
        }));
      }
      setAdminNotice(t("adminPasswordUpdated"));
      await adminUsersQuery.refetch();
    } catch (error) {
      setAdminError(error instanceof Error ? error.message : "admin_password_update_failed");
    } finally {
      setPasswordSavingUserId(undefined);
    }
  };

  return (
    <AppShell title={t("adminHeroTitle")} subtitle={t("adminHeroSubtitle")} actions={<HeroAction>{t("adminAction")}</HeroAction>}>
      <div className="grid gap-4 md:grid-cols-4">
        <MetricCard label={t("modulesEnabled")} value={`${stats.enabled}/${stats.total || 0}`} hint={t("modules")} />
        <MetricCard label={t("scientificProfiles")} value={stats.scienceProfiles} hint={t("scientificCatalog")} />
        <MetricCard label={t("adminUsersTitle")} value={stats.users} hint={t("adminUsersLoaded", { loaded: adminUsers.length, total: totalUsers })} />
        <MetricCard label={t("apiBase")} value={<span className="text-lg font-black">{baseUrl}</span>} hint={t("connection")} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.05fr_1fr]">
        <Panel>
          <SectionHeading
            eyebrow={t("connection")}
            title={t("connection")}
            description={t("adminHeroSubtitle")}
          />
          <div className="mt-5 grid gap-4">
            <div className="grid gap-3 lg:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
              <Field label={t("language")}>
                <SelectInput value={language} onChange={(event) => setLanguage(resolveLocale(event.target.value))}>
                  {supportedLocales.map((locale) => <option key={locale} value={locale}>{localeLabels[locale]}</option>)}
                </SelectInput>
              </Field>
              <Field label={t("adminPanelTimeZoneLabel")}>
                <SelectInput className="max-w-full" value={adminTimeZone} onChange={(event) => setAdminTimeZone(resolveTimeZone(event.target.value, defaultAdminPanelTimeZone))}>
                  {availableTimeZones.map((item) => <option key={item} value={item}>{item}</option>)}
                </SelectInput>
              </Field>
            </div>
            <Field label={t("apiBaseUrl")}><input className={inputClassName} value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} /></Field>
            <Field label={t("adminJwt")}><input className={inputClassName} value={token} onChange={(event) => setToken(event.target.value)} /></Field>
            <Field label={t("adminBootstrap")}><input className={inputClassName} value={adminToken} onChange={(event) => setAdminToken(event.target.value)} /></Field>
            <div className="flex flex-wrap gap-3">
              <ActionButton onClick={() => void fetchDevSession()}>{t("adminUseDevSession")}</ActionButton>
              <ActionButton variant="ghost" onClick={() => void Promise.all([adminModules.refetch(), adminUsersQuery.refetch(), scienceProfiles.refetch()])}>{t("syncNow")}</ActionButton>
            </div>
            <NoticeCard title={t("connection")} tone="sky"><div className="space-y-1"><p className="m-0">{baseUrl}</p><p className="m-0">{token ? t("connected") : t("disconnected")}</p><p className="m-0">{t("adminPanelTimeZoneLabel")}: {adminTimeZone}</p></div></NoticeCard>
            {adminNotice ? <p className="m-0 text-sm font-black text-emerald-700">{adminNotice}</p> : null}
            {adminError ? <p className="m-0 text-sm font-black text-rose-600">{translateAdminIssue(adminError, t) ?? adminError}</p> : null}
          </div>
        </Panel>

        <Panel>
          <SectionHeading eyebrow={t("scientificCatalog")} title={t("scientificCatalog")} description={t("scientificProfiles")} />
          <div className="mt-5 grid gap-3">
            {(scienceProfiles.data ?? []).map((profile) => (
              <div key={profile.id} className="rounded-[26px] border border-white/80 bg-white/85 p-4 shadow-soft">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <strong className="text-lg font-black text-slate-900">{profile.name}</strong>
                  <div className="flex gap-2">
                    <StatusBadge tone={profile.evidenceStrength === "moderate" ? "move" : "pause"}>{profile.evidenceStrength === "moderate" ? t("evidenceModerate") : t("evidenceOrientative")}</StatusBadge>
                    <StatusBadge tone="stand">{profile.sourceKind === "source_exact" ? t("sourceExact") : t("sourceDerived")}</StatusBadge>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <Panel>
        <SectionHeading eyebrow={t("adminUsersTitle")} title={t("adminUsersTitle")} description={t("adminUsersDescription")} actions={<div className="flex flex-wrap gap-3"><StatusBadge tone="stand">{t("adminUsersLoaded", { loaded: adminUsers.length, total: totalUsers })}</StatusBadge>{adminUsersQuery.isFetching ? <StatusBadge tone="move">{t("adminLoadingUsers")}</StatusBadge> : null}</div>} />
        <div className="mt-5 space-y-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-8">
            <Field label={t("adminSearchUsers")} className="xl:col-span-2"><input className={inputClassName} value={filters.search} placeholder={t("adminSearchUsersPlaceholder")} onChange={(event) => setFilters((current) => ({ ...current, search: event.target.value }))} /></Field>
            <Field label={t("adminFilterRole")}><SelectInput value={filters.role} onChange={(event) => setFilters((current) => ({ ...current, role: event.target.value as RoleFilter }))}><option value="all">{t("adminFilterAll")}</option><option value="admin">{t("adminFilterAdmins")}</option><option value="user">{t("adminFilterRegularUsers")}</option></SelectInput></Field>
            <Field label={t("adminFilterTelegram")}><SelectInput value={filters.telegram} onChange={(event) => setFilters((current) => ({ ...current, telegram: event.target.value as TelegramFilter }))}><option value="all">{t("adminFilterAll")}</option><option value="linked">{t("adminFilterLinked")}</option><option value="unlinked">{t("adminFilterUnlinked")}</option></SelectInput></Field>
            <Field label={t("adminFilterLanguage")}><SelectInput value={filters.language} onChange={(event) => setFilters((current) => ({ ...current, language: event.target.value as LanguageFilter }))}><option value="all">{t("adminFilterAll")}</option>{supportedLocales.map((locale) => <option key={locale} value={locale}>{localeLabels[locale]}</option>)}</SelectInput></Field>
            <Field label={t("adminFilterState")}><SelectInput value={filters.state} onChange={(event) => setFilters((current) => ({ ...current, state: event.target.value as StateFilter }))}><option value="all">{t("adminFilterAll")}</option><option value="sitting">{t("state_sitting")}</option><option value="standing">{t("state_standing")}</option><option value="moving">{t("state_moving")}</option><option value="paused">{t("state_paused")}</option><option value="manual_sit_indefinite">{t("state_manual_sit_indefinite")}</option><option value="manual_stand_indefinite">{t("state_manual_stand_indefinite")}</option><option value="manual_move_indefinite">{t("state_manual_move_indefinite")}</option></SelectInput></Field>
            <Field label={t("adminFilterRoute")}><SelectInput value={filters.route} onChange={(event) => setFilters((current) => ({ ...current, route: event.target.value as RouteFilter }))}><option value="all">{t("adminFilterAll")}</option><option value="desktop">{t("routeDesktop")}</option><option value="telegram">{t("routeTelegram")}</option><option value="both">{t("routeBoth")}</option><option value="none">{t("routeNone")}</option></SelectInput></Field>
            <Field label={t("adminFilterProfile")}><input className={inputClassName} value={filters.profile} placeholder={t("adminFilterProfilePlaceholder")} onChange={(event) => setFilters((current) => ({ ...current, profile: event.target.value }))} /></Field>
            <Field label={t("adminFilterSession")}><SelectInput value={filters.session} onChange={(event) => setFilters((current) => ({ ...current, session: event.target.value as SessionFilter }))}><option value="all">{t("adminFilterAll")}</option><option value="connected">{t("adminSessionConnected")}</option><option value="disconnected">{t("adminSessionDisconnected")}</option></SelectInput></Field>
          </div>
          <div className="flex justify-end">
            <ActionButton variant="ghost" onClick={() => { setFilters({ search: "", role: "all", telegram: "all", language: "all", state: "all", route: "all", profile: "", session: "all" }); setSortBy("updated"); setSortDir("desc"); }}>
              {t("adminClearFilters")}
            </ActionButton>
          </div>

          {adminUsersQuery.error ? (
            <NoticeCard title={t("adminUsersTitle")} tone="amber">
              {adminUsersQuery.error instanceof Error ? (translateAdminIssue(adminUsersQuery.error.message, t) ?? adminUsersQuery.error.message) : t("adminLoadingUsers")}
            </NoticeCard>
          ) : adminUsers.length === 0 && !adminUsersQuery.isFetching ? (
            <NoticeCard title={t("adminUsersTitle")} tone="amber">{t("adminNoUsers")}</NoticeCard>
          ) : (
            <div className="overflow-hidden rounded-[30px] border border-white/80 bg-white/90 shadow-soft">
              <div className="overflow-x-auto">
                <table className="w-full table-fixed border-collapse">
                  <thead className="bg-slate-950 text-white">
                    <tr>
                      <th className="px-4 py-4 text-left"><SortHeader label={t("adminTableUser")} column="user" sortBy={sortBy} sortDir={sortDir} onToggle={toggleSort} /></th>
                      <th className="px-4 py-4 text-left"><SortHeader label={t("adminUserState")} column="state" sortBy={sortBy} sortDir={sortDir} onToggle={toggleSort} /></th>
                      <th className="px-4 py-4 text-left"><SortHeader label={t("adminTableToday")} column="day" sortBy={sortBy} sortDir={sortDir} onToggle={toggleSort} /></th>
                      <th className="px-4 py-4 text-left"><SortHeader label={t("adminTableWeek")} column="week" sortBy={sortBy} sortDir={sortDir} onToggle={toggleSort} /></th>
                      <th className="px-4 py-4 text-left"><SortHeader label={t("adminTableMonth")} column="month" sortBy={sortBy} sortDir={sortDir} onToggle={toggleSort} /></th>
                      <th className="px-4 py-4 text-left text-xs font-black uppercase tracking-[0.18em]">{t("adminTableActions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adminUsers.map((user) => (
                      <tr key={user.id} className={user.id === selectedUserId ? "bg-emerald-50/90" : "border-t border-slate-200/80 bg-white/80"}>
                        <td className="w-[24%] px-3 py-4 align-top">
                          <div className="space-y-2">
                            <button type="button" className="w-full text-left" onClick={() => openUserEditor(user.id)}>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-base font-black text-slate-900">{user.displayName}</span>
                                {user.roles.map((role) => <StatusBadge key={role} tone={role === "admin" ? "stand" : "pause"}>{role}</StatusBadge>)}
                                <StatusBadge tone={user.telegram?.enabled ? "move" : "pause"}>{user.telegram?.enabled ? t("adminTelegramLinked") : t("adminTelegramNotLinked")}</StatusBadge>
                                <StatusBadge tone={user.connection?.connected ? "move" : "pause"}>{user.connection?.connected ? t("adminSessionConnected") : t("adminSessionDisconnected")}</StatusBadge>
                              </div>
                            </button>
                            <div className="break-all text-sm font-bold text-slate-500">{user.email}</div>
                            <div className="text-xs font-black uppercase tracking-[0.16em] text-slate-500">{t("language")}: {resolveLocale(user.preferences.language)}</div>
                            <div className="break-all text-xs font-bold text-slate-500">{t("timeZone")}: {user.preferences.timezone ?? defaultTimeZone}</div>
                          </div>
                        </td>
                        <td className="w-[18%] px-3 py-4 align-top">
                          <div className="space-y-2">
                            <div className="flex flex-wrap gap-2">
                              <StatusBadge tone={user.snapshot?.paused ? "pause" : "move"}>{translateState((user.snapshot?.currentState ?? "paused") as Parameters<typeof translateState>[0], t)}</StatusBadge>
                              <StatusBadge tone="sit">{translateRoute((user.snapshot?.currentRoute ?? "none") as Parameters<typeof translateRoute>[0], t)}</StatusBadge>
                            </div>
                            <div className="break-all text-xs font-bold text-slate-500">{t("profileActive")}: {user.snapshot?.profileId ?? "-"}</div>
                            <div className="text-xs font-bold text-slate-500">{formatDateTime(user.updatedAt, language, adminTimeZone)}</div>
                          </div>
                        </td>
                        <td className="w-[16%] px-3 py-4 align-top"><MinuteBlock stats={user.stats.day} t={t} /></td>
                        <td className="w-[16%] px-3 py-4 align-top"><MinuteBlock stats={user.stats.week} t={t} /></td>
                        <td className="w-[16%] px-3 py-4 align-top"><MinuteBlock stats={user.stats.month} t={t} /></td>
                        <td className="w-[10%] px-3 py-4 align-top">
                          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
                            <MiniButton tone="primary" onClick={() => openUserEditor(user.id)}>{t("adminEditUser")}</MiniButton>
                            <MiniButton disabled={savingUserId === user.id} onClick={() => void saveUserStats(user, { period: "day", bucket: user.stats.day.bucket, reset: true })}>{t("adminQuickResetDay")}</MiniButton>
                            <MiniButton disabled={savingUserId === user.id} onClick={() => void saveUserStats(user, { period: "week", bucket: user.stats.week.bucket, reset: true })}>{t("adminQuickResetWeek")}</MiniButton>
                            <MiniButton disabled={savingUserId === user.id} onClick={() => void saveUserStats(user, { period: "month", bucket: user.stats.month.bucket, reset: true })}>{t("adminQuickResetMonth")}</MiniButton>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {adminUsersQuery.hasNextPage ? <div className="flex justify-center"><ActionButton variant="ghost" onClick={() => void adminUsersQuery.fetchNextPage()} disabled={adminUsersQuery.isFetchingNextPage}>{adminUsersQuery.isFetchingNextPage ? t("adminLoadingUsers") : t("adminLoadMoreUsers")}</ActionButton></div> : null}

          {!selectedUser || !selectedDraft ? (
            <NoticeCard title={t("adminSelectedUser")} tone="sky">{t("adminNoSelectedUser")}</NoticeCard>
          ) : (
            <div ref={selectedEditorRef} className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
              <NoticeCard title={t("adminSelectedUser")} tone="sky" className="h-full">
                <div className="space-y-2">
                  <div className="text-lg font-black text-slate-900">{selectedUser.displayName}</div>
                  <div>{selectedUser.email}</div>
                  <div>{t("timeZone")}: {selectedUser.preferences.timezone ?? defaultTimeZone}</div>
                  <div>{t("adminSelectedUserDescription")}</div>
                </div>
              </NoticeCard>
              <div className="space-y-4">
                <div className="rounded-[30px] border border-white/80 bg-white/90 p-5 shadow-soft">
                  <div className="flex flex-col gap-4">
                    <NoticeCard title={t("adminEditUser")} tone="sky">
                      <div className="grid gap-4 md:grid-cols-2">
                        <Field label={t("displayName")}>
                          <input
                            className={inputClassName}
                            value={accountDrafts[selectedUser.id]?.displayName ?? selectedUser.displayName}
                            onChange={(event) =>
                              setAccountDrafts((current) => ({
                                ...current,
                                [selectedUser.id]: {
                                  displayName: event.target.value,
                                  email: current[selectedUser.id]?.email ?? selectedUser.email
                                }
                              }))
                            }
                          />
                        </Field>
                        <Field label={t("email")}>
                          <input
                            className={inputClassName}
                            type="email"
                            value={accountDrafts[selectedUser.id]?.email ?? selectedUser.email}
                            onChange={(event) =>
                              setAccountDrafts((current) => ({
                                ...current,
                                [selectedUser.id]: {
                                  displayName: current[selectedUser.id]?.displayName ?? selectedUser.displayName,
                                  email: event.target.value
                                }
                              }))
                            }
                          />
                        </Field>
                        <Field label={t("adminTimeZoneLabel")}>
                          <SelectInput
                            value={timezoneDrafts[selectedUser.id] ?? selectedUser.preferences.timezone ?? defaultTimeZone}
                            onChange={(event) =>
                              setTimezoneDrafts((current) => ({
                                ...current,
                                [selectedUser.id]: event.target.value
                              }))
                            }
                          >
                            {availableTimeZones.map((item) => <option key={item} value={item}>{item}</option>)}
                          </SelectInput>
                        </Field>
                        <div className="md:col-span-2 text-sm font-bold text-slate-500">
                          {t("adminSaveAllHint")}
                        </div>
                      </div>
                    </NoticeCard>
                    <NoticeCard title={t("adminPasswordSection")} tone="amber">
                      <div className="space-y-3">
                        <p className="m-0">{t("adminPasswordSecurityNote")}</p>
                        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_auto]">
                          <Field label={t("adminPasswordSection")}>
                            <input
                              className={inputClassName}
                              type="text"
                              value={passwordDrafts[selectedUser.id] ?? ""}
                              placeholder={t("adminPasswordPlaceholder")}
                              onChange={(event) =>
                                setPasswordDrafts((current) => ({
                                  ...current,
                                  [selectedUser.id]: event.target.value
                                }))
                              }
                            />
                          </Field>
                          <div className="flex items-end">
                            <ActionButton
                              disabled={passwordSavingUserId === selectedUser.id || (passwordDrafts[selectedUser.id]?.trim().length ?? 0) < 8}
                              onClick={() => void updateUserPassword(selectedUser)}
                            >
                              {t("adminSetCustomPassword")}
                            </ActionButton>
                          </div>
                          <div className="flex items-end">
                            <ActionButton
                              variant="ghost"
                              disabled={passwordSavingUserId === selectedUser.id}
                              onClick={() => void updateUserPassword(selectedUser, true)}
                            >
                              {t("adminGenerateTempPassword")}
                            </ActionButton>
                          </div>
                        </div>
                        {passwordRevealByUser[selectedUser.id] ? (
                          <NoticeCard title={t("adminTempPasswordReady")} tone="emerald">
                            <div className="space-y-1">
                              <div className="text-xs font-black uppercase tracking-[0.18em] text-slate-500">{t("adminTempPasswordLabel")}</div>
                              <div className="break-all text-lg font-black text-slate-900">{passwordRevealByUser[selectedUser.id]}</div>
                            </div>
                          </NoticeCard>
                        ) : null}
                      </div>
                    </NoticeCard>
                  </div>
                </div>
                <div className="rounded-[30px] border border-white/80 bg-white/90 p-5 shadow-soft">
                  <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-black uppercase tracking-[0.18em] text-emerald-700">{t("adminEditPeriod")}</div>
                      <div className="mt-1 text-lg font-black text-slate-900">{formatBucketLabel(selectedDraft, t)}</div>
                      <div className="mt-1 text-xs font-bold text-slate-500">{t("adminSelectedPeriodHint")}</div>
                      {selectedDraft.updatedAt ? <div className="mt-1 text-sm font-bold text-slate-500">{t("adminUpdatedMeta", { time: formatDateTime(selectedDraft.updatedAt, language, adminTimeZone), user: selectedDraft.updatedBy ?? "-" })}</div> : null}
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      <Field label={t("adminEditPeriod")} className="min-w-[220px]">
                        <SelectInput value={selectedDraft.period} onChange={(event) => updateDraftPeriod(selectedUser, event.target.value as StatsPeriod)}>
                          <option value="day">{t("periodDay")}</option>
                          <option value="week">{t("periodWeek")}</option>
                          <option value="month">{t("periodMonth")}</option>
                        </SelectInput>
                      </Field>
                      <Field label={t("adminBucketLabel")} className="min-w-[220px]">
                        <input
                          className={inputClassName}
                          type={selectedDraft.period === "day" ? "date" : selectedDraft.period === "week" ? "week" : "month"}
                          value={selectedDraft.bucket}
                          onChange={(event) => updateDraftBucket(selectedUser.id, event.target.value)}
                        />
                      </Field>
                    </div>
                  </div>
                  <div className="grid gap-4 md:grid-cols-4">
                    <Field label={t("sittingMinutesLabel")}><input className={inputClassName} type="number" min="0" value={selectedDraft.sittingMinutes} onChange={(event) => updateDraftField(selectedUser.id, "sittingMinutes", Number(event.target.value || 0))} /></Field>
                    <Field label={t("standingMinutesLabel")}><input className={inputClassName} type="number" min="0" value={selectedDraft.standingMinutes} onChange={(event) => updateDraftField(selectedUser.id, "standingMinutes", Number(event.target.value || 0))} /></Field>
                    <Field label={t("movingMinutesLabel")}><input className={inputClassName} type="number" min="0" value={selectedDraft.movingMinutes} onChange={(event) => updateDraftField(selectedUser.id, "movingMinutes", Number(event.target.value || 0))} /></Field>
                    <Field label={t("pausedMinutesLabel")}><input className={inputClassName} type="number" min="0" value={selectedDraft.pausedMinutes} onChange={(event) => updateDraftField(selectedUser.id, "pausedMinutes", Number(event.target.value || 0))} /></Field>
                  </div>
                  <NoticeCard title={t("cyclesLabel")} tone="sky">
                    {selectedDraft.cyclesCompleted} {t("cyclesLabel").toLowerCase()} / {t("cyclesDefinitionShort")}
                  </NoticeCard>
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
                    <ActionButton
                      disabled={
                        savingAllUserId === selectedUser.id ||
                        (accountDrafts[selectedUser.id]?.displayName ?? selectedUser.displayName).trim().length < 2 ||
                        (accountDrafts[selectedUser.id]?.email ?? selectedUser.email).trim().length < 3
                      }
                      onClick={() => void saveSelectedUser(selectedUser)}
                    >
                      {t("adminSaveAll")}
                    </ActionButton>
                    <ActionButton variant="danger" disabled={savingUserId === selectedUser.id} onClick={() => void saveUserStats(selectedUser, { reset: true })}>{t("adminResetSelectedPeriod")}</ActionButton>
                    <ActionButton variant="ghost" disabled={savingUserId === selectedUser.id} onClick={() => void saveUserStats(selectedUser, { period: "day", reset: true })}>{t("adminQuickResetDay")}</ActionButton>
                    <ActionButton variant="ghost" disabled={savingUserId === selectedUser.id} onClick={() => void saveUserStats(selectedUser, { period: "week", reset: true })}>{t("adminQuickResetWeek")}</ActionButton>
                    <ActionButton variant="ghost" disabled={savingUserId === selectedUser.id} onClick={() => void saveUserStats(selectedUser, { period: "month", reset: true })}>{t("adminQuickResetMonth")}</ActionButton>
                  </div>
                </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </Panel>

      <Panel>
        <SectionHeading eyebrow={t("modules")} title={t("modules")} description={t("modulesEnabled")} />
        <div className="mt-5 grid gap-3">
          {(adminModules.data ?? []).map((module) => (
            <div key={module.module} className="flex flex-col gap-3 rounded-[26px] border border-white/80 bg-white/80 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3"><StatusBadge tone={module.enabled ? "move" : "pause"}>{module.enabled ? t("enable") : t("disable")}</StatusBadge><strong className="text-base font-black text-slate-900">{module.module}</strong></div>
              <ActionButton variant={module.enabled ? "danger" : "primary"} onClick={async () => { await requestJson("/admin/modules", token, adminToken, baseUrl, { method: "POST", body: JSON.stringify({ module: module.module, enabled: !module.enabled }) }); await adminModules.refetch(); }}>{module.enabled ? t("disable") : t("enable")}</ActionButton>
            </div>
          ))}
        </div>
      </Panel>
    </AppShell>
  );
}
