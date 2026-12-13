import { withProviderRequestUsageTarget } from "@/lib/covers/provider-request-usage";
import "server-only";
import { getCoverProviderCredentialsForSearch, getCoverProviderSettings, getCoverSettings } from "@/db/queries/cover-settings";
import { applyTmdbSeasonEpisodes, claimTmdbSeasonEpisodes, saveSeasonEpisodesProgress } from "@/db/queries/tmdb-season-episodes";
import { getProviderSnapshot, providerRequestStartedAt, saveProviderSnapshot } from "@/db/queries/provider-snapshots";
import { ProviderRequestDeferredError } from "@/lib/covers/provider-request-budget";
import { JobError, type JobHandlerDefinition } from "@/lib/jobs/types";
import { snapshotHash } from "./snapshot-values";
import { describeTmdbSeasonSource, normalizeTmdbSeasonEpisodes, parseSeasonEpisodesPayload, seasonEpisodesRetryDelay, TMDB_SEASON_EPISODES_JOB, TMDB_SEASON_REFRESH_MS, TmdbSeasonEpisodesError, type SeasonEpisodesCheckpoint, type SeasonEpisodesPayload } from "./tmdb-season-episodes";
import { tmdbSeasonHttp } from "./tmdb-season-http";

const runtime = {
  claim: claimTmdbSeasonEpisodes, apply: applyTmdbSeasonEpisodes, progress: saveSeasonEpisodesProgress,
  getSnapshot: getProviderSnapshot, saveSnapshot: saveProviderSnapshot, requestStartedAt: providerRequestStartedAt, http: tmdbSeasonHttp,
  async configuration() {
    const [providers, credentials, settings] = await Promise.all([getCoverProviderSettings(), getCoverProviderCredentialsForSearch(), getCoverSettings()]);
    return { enabled: providers.some(p => p.mediaType === "series" && p.providerCode === "tmdb" && p.enabled), accessToken: credentials.tmdb?.accessToken?.trim(),
      timeoutMs: settings.providerRequestTimeoutMs, maxMib: settings.providerResponseMaxMib,
      beforeRequest: async () => {} };
  },
};

export function createTmdbSeasonEpisodesHandler(dependencies: Partial<typeof runtime> = {}): JobHandlerDefinition<SeasonEpisodesPayload> {
  const deps = { ...runtime, ...dependencies };
  return {
    type: TMDB_SEASON_EPISODES_JOB, label: "Заполнить серии сезонов сериалов", schedulable: true,
    defaultMaxAttempts: 3, defaultTimeoutSeconds: 300, parsePayload: parseSeasonEpisodesPayload,
    async execute({ payload: rawPayload, runId, lockToken, signal }) {
      if (!lockToken) throw new JobError("lease-lost", "Задача потеряла право выполнения.", { retryable: false });
      const payload = parseSeasonEpisodesPayload(rawPayload), guard = { runId, lockToken };
      const state: SeasonEpisodesCheckpoint = { attempts: 0, processed: 0, cached: 0, failed: 0, seasonsProcessed: 0, startedAt: new Date().toISOString(), ...payload.checkpoint };
      const deadlineAt = (state.stage === "waiting-for-provider" ? Date.now() : Date.parse(state.startedAt)) + payload.maxRuntimeSeconds * 1000;
      if (state.stage === "waiting-for-provider") state.startedAt = new Date().toISOString();
      const save = () => deps.progress(guard, payload, state);
      const stop = async (stage: string) => { state.stage = stage; await save(); };
      const exhausted = () => Date.now() >= deadlineAt ? "time-budget-exhausted" : state.seasonsProcessed >= payload.maxSeasons ? "season-budget-exhausted" : state.attempts >= payload.limit ? "budget-exhausted" : null;
      signal.throwIfAborted();
      const initialStop = exhausted();
      if (initialStop) { await stop(initialStop); return; }
      state.stage = "episodes"; await save();
      const activeSignal = AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, deadlineAt - Date.now()))]);
      let fetched = false;
      try {
        const config = await deps.configuration();
        if (!config.enabled) { await stop("provider-disabled"); return; }
        if (!config.accessToken) { await stop("credentials-missing"); return; }
        const target = await deps.claim(guard, activeSignal, deadlineAt);
        if (!target) { await stop("complete"); return; }
        const descriptor = describeTmdbSeasonSource(target);
        const timeoutMs = Math.max(1, Math.min(config.timeoutMs, deadlineAt - Date.now()));
        const reusable = async () => {
          const snapshot = await deps.getSnapshot(descriptor);
          if (!snapshot || (!target.completed && Date.now() - snapshot.fetchedAt.getTime() >= TMDB_SEASON_REFRESH_MS)
            || target.loadedAt !== null && snapshot.fetchedAt.getTime() <= Date.parse(target.loadedAt)) return null;
          try { if (snapshotHash(snapshot.payload) !== snapshot.payloadHash) return null; normalizeTmdbSeasonEpisodes(snapshot.payload, target); return snapshot; } catch { return null; }
        };
        const apply = async (ref?: { id: number; payloadHash: string }, error?: TmdbSeasonEpisodesError) => {
          activeSignal.throwIfAborted();
          const now = new Date(), attempts = target.attempts + 1;
          const next = { ...state, seasonsProcessed: state.seasonsProcessed + 1, processed: state.processed + (ref ? 1 : 0), cached: state.cached + (ref && !fetched ? 1 : 0), failed: state.failed + (error ? 1 : 0) };
          await deps.apply({ target, ref, error: error ? { code: error.code, attempts, at: now.toISOString(), nextRetryAt: new Date(now.getTime() + seasonEpisodesRetryDelay(attempts, error.transient, error.retryAfterSeconds) * 1000).toISOString(), source: { seriesId: target.seriesId, seasonId: target.seasonId, seasonNumber: target.seasonNumber } } : undefined,
            guard, signal: activeSignal, deadlineAt, payload, checkpoint: next });
          Object.assign(state, next);
        };
        const cached = await reusable();
        if (cached) await apply({ id: cached.id, payloadHash: cached.payloadHash });
        else await deps.http.withSeasonLock(target, activeSignal, timeoutMs, async lockSignal => {
          const shared = await reusable();
          if (shared) { await apply({ id: shared.id, payloadHash: shared.payloadHash }); return; }
          try {
            const requestStartedAt = await deps.requestStartedAt();
            const raw = await withProviderRequestUsageTarget({ mediaItemId: target.mediaItemId, title: target.mediaTitle, seasonNumber: target.seasonNumber }, () => deps.http.season(target, { accessToken: config.accessToken!, timeoutMs: Math.max(1, Math.min(timeoutMs, deadlineAt - Date.now())), maxMib: config.maxMib, signal: lockSignal,
              beforeRequest: async () => { activeSignal.throwIfAborted(); await config.beforeRequest(); state.attempts++; await save(); fetched = true; } }));
            normalizeTmdbSeasonEpisodes(raw, target);
            lockSignal.throwIfAborted();
            const snapshot = await deps.saveSnapshot({ ...descriptor, payload: raw, payloadHash: snapshotHash(raw), contentType: "application/json", requestStartedAt, fetchedAt: new Date() }, guard);
            await apply({ id: snapshot.id, payloadHash: snapshot.payloadHash });
          } catch (error) {
            lockSignal.throwIfAborted();
            if (!(error instanceof TmdbSeasonEpisodesError)) throw error;
            await apply(undefined, error);
          }
        });
      } catch (error) {
        signal.throwIfAborted();
        if (Date.now() >= deadlineAt || activeSignal.aborted) { await stop("time-budget-exhausted"); return; }
        if (error instanceof ProviderRequestDeferredError) {
          await stop("waiting-for-provider");
          throw error;
        }
        if (error instanceof JobError) {
          if (error.deferSeconds !== null) error.deferSeconds = Math.max(1, Math.min(error.deferSeconds, Math.ceil((deadlineAt - Date.now()) / 1000)));
          throw error;
        }
        throw new JobError("season-episodes-storage", "Не удалось сохранить список серий.");
      }
      const finalStop = exhausted();
      if (finalStop) { await stop(finalStop); return; }
      throw new JobError("season-episodes-continue", "Продолжение заполнения серий сезонов.", { deferSeconds: Math.max(1, Math.min(fetched ? 2 : 1, Math.ceil((deadlineAt - Date.now()) / 1000))) });
    },
  };
}
export const tmdbSeasonEpisodesHandler = createTmdbSeasonEpisodesHandler();
