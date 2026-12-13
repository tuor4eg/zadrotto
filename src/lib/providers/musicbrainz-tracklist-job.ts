import "server-only";
import { getCoverProviderSettings, getCoverSettings } from "@/db/queries/cover-settings";
import { applyMusicBrainzTracklist, claimMusicBrainzTracklist, saveTracklistProgress, readTracklistProgress, getSharedMusicBrainzTracklistError, type SharedTracklistError } from "@/db/queries/musicbrainz-tracklists";
import { getProviderSnapshot, providerRequestStartedAt, saveProviderSnapshot } from "@/db/queries/provider-snapshots";
import { JobError, type JobHandlerDefinition } from "@/lib/jobs/types";
import { musicBrainzHttp } from "./musicbrainz-http";
import { describeMusicBrainzReleaseSource } from "./musicbrainz-adapter";
import { snapshotHash } from "./snapshot-values";
import { MUSICBRAINZ_TRACKLIST_JOB, MusicBrainzTracklistError, normalizeMusicBrainzTracklist, parseMusicBrainzTracklistPayload, tracklistRetryDelay, type TracklistPayload } from "./musicbrainz-tracklist";

class CachedTracklistFailure extends Error {
  constructor(readonly failure: SharedTracklistError) { super("cached-release-backoff"); }
}
class PersistedTracklistFailure extends Error {
  constructor(readonly retrySeconds: number) { super("persisted-release-failure"); }
}

export const musicBrainzTracklistHandler: JobHandlerDefinition<TracklistPayload> = {
  type: MUSICBRAINZ_TRACKLIST_JOB, label: "Заполнить треклисты музыкальных релизов", schedulable: true,
  defaultMaxAttempts: 3, defaultTimeoutSeconds: 300, parsePayload: parseMusicBrainzTracklistPayload,
  async execute({ payload: rawPayload, runId, lockToken, signal }) {
    if (!lockToken) throw new JobError("lease-lost", "Задача потеряла право выполнения.", { retryable: false });
    const payload = parseMusicBrainzTracklistPayload(rawPayload);
    const guard = { runId, lockToken };
    const state = { attempts: 0, processed: 0, cached: 0, failed: 0, ...payload.checkpoint,
      albumsProcessed: payload.checkpoint?.albumsProcessed ?? 0, startedAt: payload.checkpoint?.startedAt ?? new Date().toISOString() };
    const budgets = { maxAlbums: payload.maxAlbums, maxRuntimeSeconds: payload.maxRuntimeSeconds };
    if (state.stage === "waiting-for-provider") state.startedAt = new Date().toISOString();
    const deadlineAt = Date.parse(state.startedAt) + payload.maxRuntimeSeconds * 1000;
    const save = () => saveTracklistProgress(guard, payload.limit, state, budgets);
    const stop = async (stage: string) => { state.stage = stage; await save(); };
    const exhausted = () => Date.now() >= deadlineAt ? "time-budget-exhausted"
      : state.albumsProcessed >= payload.maxAlbums ? "album-budget-exhausted"
        : state.attempts >= payload.limit ? "budget-exhausted" : null;
    signal.throwIfAborted();
    const initialStop = exhausted();
    if (initialStop) { await stop(initialStop); return; }
    state.stage = "tracklists";
    await save(); // Persist the wall-clock origin before any defer, cache or HTTP work.
    const activeSignal = AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, deadlineAt - Date.now()))]);
    let nextDelay = 1;
    try {
      if (!(await getCoverProviderSettings()).some(p => p.providerCode === "musicbrainz" && p.mediaType === "music" && p.enabled)) {
        await stop("provider-disabled"); return;
      }
      const target = await claimMusicBrainzTracklist(guard, activeSignal, deadlineAt);
      if (!target) { await stop("complete"); return; }
      const settings = await getCoverSettings();
      const timeoutMs = Math.max(1, Math.min(settings.providerRequestTimeoutMs, deadlineAt - Date.now()));
      const budget = { ...budgets, deadlineAt };
      let fetched = false, previousAttempts = target.attempts;
      const apply = async (input: { ref?: { id: number; payloadHash: string }; error?: SharedTracklistError }, cached: boolean, applySignal = activeSignal) => {
        const next = { ...state, processed: state.processed + (input.ref ? 1 : 0), failed: state.failed + (input.error ? 1 : 0), cached: state.cached + (cached ? 1 : 0) };
        const changed = await applyMusicBrainzTracklist({ ...input, releaseMbid: target.releaseMbid, origin: target,
          guard, signal: applySignal, limit: payload.limit, checkpoint: next, budget });
        Object.assign(state, next, { albumsProcessed: state.albumsProcessed + Math.max(1, changed) });
        await save();
      };
      const persistFailure = async (error: MusicBrainzTracklistError, errorSignal = activeSignal) => {
        const attempts = previousAttempts + 1, now = new Date();
        await apply({ error: { code: error.code, attempts, at: now.toISOString(), nextRetryAt: new Date(now.getTime() + tracklistRetryDelay(attempts, error.transient, error.retryAfterSeconds) * 1000).toISOString() } }, false, errorSignal);
        return ["http-429", "http-503"].includes(error.code) ? tracklistRetryDelay(attempts, true, error.retryAfterSeconds) : 1;
      };
      const descriptor = describeMusicBrainzReleaseSource(target.releaseMbid);
      const reusable = async () => {
        const saved = await getProviderSnapshot(descriptor);
        if (!saved) return null;
        try {
          if (snapshotHash(saved.payload) !== saved.payloadHash) return null;
          normalizeMusicBrainzTracklist(saved.payload, target.releaseMbid);
          return saved;
        } catch { return null; }
      };
      try {
        let snapshot = await reusable();
        if (!snapshot) snapshot = await musicBrainzHttp.withReleaseLock(target.releaseMbid, activeSignal, timeoutMs, async releaseSignal => {
          const saved = await reusable();
          if (saved) return saved;
          const shared = await getSharedMusicBrainzTracklistError(target.releaseMbid);
          if (shared) {
            previousAttempts = Math.max(previousAttempts, shared.attempts);
            if (Date.parse(shared.nextRetryAt) > Date.now()) throw new CachedTracklistFailure(shared);
          }
          try {
            const requestStartedAt = await providerRequestStartedAt();
            const raw = await musicBrainzHttp.release(target.releaseMbid, { signal: releaseSignal, timeoutMs, maxMib: settings.providerResponseMaxMib,
              beforeRequest: async () => { activeSignal.throwIfAborted(); state.attempts++; await save(); fetched = true; } });
            releaseSignal.throwIfAborted();
            normalizeMusicBrainzTracklist(raw, target.releaseMbid);
            return await saveProviderSnapshot({ ...descriptor, payload: raw, payloadHash: snapshotHash(raw), contentType: "application/json", requestStartedAt, fetchedAt: new Date() }, guard);
          } catch (error) {
            releaseSignal.throwIfAborted();
            if (!(error instanceof MusicBrainzTracklistError)) throw error;
            // Durable shared backoff must precede release-lock unlock.
            throw new PersistedTracklistFailure(await persistFailure(error, releaseSignal));
          }
        });
        await apply({ ref: { id: snapshot.id, payloadHash: snapshot.payloadHash } }, !fetched);
      } catch (error) {
        activeSignal.throwIfAborted();
        if (error instanceof CachedTracklistFailure) await apply({ error: error.failure }, true);
        else if (error instanceof PersistedTracklistFailure) nextDelay = error.retrySeconds;
        else throw error;
      }
    } catch (error) {
      signal.throwIfAborted();
      if (Date.now() >= deadlineAt || activeSignal.aborted) {
        // Earlier fan-out batches may already have committed their checkpoint.
        Object.assign(state, await readTracklistProgress(guard) ?? {});
        await stop("time-budget-exhausted"); return;
      }
      if (error instanceof JobError) {
        if (error.deferSeconds !== null && ["provider-rate-limit", "provider-daily-limit", "rate-limit-unavailable", "provider-background-paused", "provider-interactive-priority"].includes(error.code)) {
          await stop("waiting-for-provider");
          throw error;
        }
        if (error.deferSeconds !== null) error.deferSeconds = Math.max(1, Math.min(error.deferSeconds, Math.ceil((deadlineAt - Date.now()) / 1000)));
        throw error;
      }
      throw new JobError("tracklist-storage", "Не удалось сохранить треклист.");
    }
    const finalStop = exhausted();
    if (finalStop) { await stop(finalStop); return; }
    throw new JobError("tracklists-continue", "Следующий релиз треклиста.", { deferSeconds: Math.max(1, Math.min(nextDelay, Math.ceil((deadlineAt - Date.now()) / 1000))) });
  },
};
