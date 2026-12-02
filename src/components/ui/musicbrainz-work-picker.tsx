"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Input, Label } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { MediaTitleCandidatePicker } from "@/components/ui/media-title-candidate-picker";
import { getMusicBrainzWorkBaseTitle } from "@/lib/providers/musicbrainz-work-title";
import type { SignedCoverCandidate } from "@/lib/covers/types";
import type { MusicBrainzWorkReleaseOption } from "@/lib/providers/musicbrainz-work-option";
import { getMusicBrainzWorkErrorMessage } from "@/lib/media/musicbrainz-work-errors";

type Preview = {
  anchor: string;
  confirmed: MusicBrainzWorkReleaseOption[];
  suggested: MusicBrainzWorkReleaseOption[];
};

export function MusicBrainzWorkPicker({ query, existingAnchor, mediaItemId, title, onTitleChange, onTitleSelect, onCompositionReady, onCoverCandidatesChange }: {
  query: string;
  title: string;
  onTitleChange: (title: string) => void;
  existingAnchor?: string;
  mediaItemId?: number;
  onTitleSelect: (title: string) => void;
  onCompositionReady: (year: number | null) => void;
  onCoverCandidatesChange: (covers: SignedCoverCandidate[]) => void;
}) {
  const titleInputId = useId();
  const [preview, setPreview] = useState<Preview | null>(null);
  const releases = preview ? [...preview.confirmed, ...preview.suggested] : [];
  const [included, setIncluded] = useState<string[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ code: string; existingCode?: string } | null>(null);

  const requestRef = useRef<AbortController | null>(null);
  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => {
    if (!preview) return;
    const covers = new Map<string, SignedCoverCandidate>();
    for (const release of [...preview.confirmed, ...preview.suggested]) {
      if (release.cover && included.includes(release.mbid) && !covers.has(release.cover.id)) {
        covers.set(release.cover.id, release.cover);
      }
    }
    onCoverCandidatesChange([...covers.values()]);
  }, [preview, included, onCoverCandidatesChange]);
  useEffect(() => () => onCoverCandidatesChange([]), [onCoverCandidatesChange]);

  async function load(anchor: string) {
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/media-title-candidates", {
        method: "POST",
        signal: request.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mediaType: "music", musicSearchMode: "work", workAnchor: anchor, mediaItemId: existingAnchor ? mediaItemId : undefined }),
      });
      const result = await response.json() as Preview & { error?: string; existingCode?: string };
      if (request.signal.aborted) return;
      if (!response.ok) {
        setError({ code: result.error ?? "music-work-unavailable", existingCode: result.existingCode });
        return;
      }
      setPreview(result);
      setDismissed([]);
      setIncluded((existingAnchor ? result.confirmed : [...result.confirmed, ...result.suggested]).map(release => release.mbid));
      if (!existingAnchor) onCompositionReady(result.confirmed[0]?.year ?? null);
    } catch {
      if (!request.signal.aborted) setError({ code: "music-work-unavailable" });
    } finally {
      if (!request.signal.aborted) setPending(false);
    }
  }

  return (
    <div className="grid gap-2">
      {existingAnchor && !preview ? <input type="hidden" name="musicBrainzWork"
        value={JSON.stringify({ anchor: existingAnchor, include: [], exclude: [] })} /> : null}
      {existingAnchor && !preview ? (
        <Button type="button" variant="outline" disabled={pending} onClick={() => void load(existingAnchor)}>
          Проверить новые релизы
        </Button>
      ) : null}
      {!existingAnchor && !preview ? (
        <MediaTitleCandidatePicker mediaType="music" musicSearchMode="work" query={query} disabled={pending}
          onSelect={candidate => {
            onTitleSelect(getMusicBrainzWorkBaseTitle(candidate.title));
            void load(candidate.externalId);
          }} />
      ) : null}
      {pending ? <p role="status" className="text-sm">Подбираем релизы…</p> : null}
      {error ? <p role="alert" className="text-sm text-red-700">
        {getMusicBrainzWorkErrorMessage(error.code)}
        {error.existingCode ? <> <a className="underline" href={`/media/${encodeURIComponent(error.existingCode)}`}>Открыть запись</a></> : null}
      </p> : null}
      {error && !existingAnchor ? <Button type="button" variant="outline" onClick={() => setError(null)}>
        Повторить поиск
      </Button> : null}
      {preview && !existingAnchor ? (
        <div className="grid gap-2">
          <Label htmlFor={titleInputId}>Название записи</Label>
          <Input id={titleInputId} name="title" value={title} required
            onChange={event => onTitleChange(event.currentTarget.value)} />
        </div>
      ) : null}
      {preview ? (
        <details open={existingAnchor ? true : undefined}>
          <summary className="w-fit cursor-pointer text-sm font-medium">
            Релизы произведения · {included.length}
          </summary>
          <fieldset aria-label="Релизы произведения" className="mt-2 grid min-w-0 gap-2">
            <input type="hidden" name="musicBrainzWork" value={JSON.stringify({
              anchor: preview.anchor,
              refresh: Boolean(existingAnchor),
              include: included.filter(id => id !== preview.anchor &&
                (!existingAnchor || !preview.confirmed.some(release => release.mbid === id))),
              exclude: releases.filter(release => !included.includes(release.mbid) &&
                (!existingAnchor || dismissed.includes(release.mbid) || preview.confirmed.some(confirmed => confirmed.mbid === release.mbid))).map(release => release.mbid),
            })} />
            {releases.map(release => (
              <div key={release.mbid} className="flex items-start justify-between gap-2">
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1 accent-current"
                  checked={included.includes(release.mbid)} disabled={release.mbid === preview.anchor || dismissed.includes(release.mbid)}
                  onChange={event => {
                    const checked = event.currentTarget.checked;
                    setIncluded(ids => checked ? [...ids, release.mbid] : ids.filter(id => id !== release.mbid));
                  }} />
                <span>{release.title}
                  {[release.year, release.artists, release.disambiguation].filter(Boolean).length > 0
                    ? <span className="block text-xs opacity-70">{[release.year, release.artists, release.disambiguation].filter(Boolean).join(" · ")}</span>
                    : null}
                </span>
                </label>
                {existingAnchor && preview.suggested.some(suggestion => suggestion.mbid === release.mbid) &&
                  !included.includes(release.mbid) ? (
                    <Button type="button" size="sm" variant="ghost" onClick={() =>
                      setDismissed(ids => ids.includes(release.mbid) ? ids.filter(id => id !== release.mbid) : [...ids, release.mbid])
                    }>{dismissed.includes(release.mbid) ? "Отменить исключение" : "Исключить"}</Button>
                  ) : null}
              </div>
            ))}
          </fieldset>
        </details>
      ) : null}
    </div>
  );
}
