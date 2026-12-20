"use client";

import { usePathname } from "next/navigation";
import { Component, Suspense, useEffect, useState, type ReactNode } from "react";
import { usePageUnavailable } from "@/components/external-interface/page-availability";
import { Button } from "@/components/ui/button";
import { usesPublicSiteShell } from "@/lib/archive/public-site-shell";
import { isSkinId, SKIN_NAMES, type SeasonalSkinState } from "@/lib/seasonal-skins/model";
import { seasonalSkinRegistry } from "./registry";

const previewKey = "seasonal-preview";

function savePreview(id: string | null) {
  try {
    if (id) sessionStorage.setItem(previewKey, id);
    else sessionStorage.removeItem(previewKey);
  } catch {
    // Preview can still run in memory when tab storage is unavailable.
  }
}

function readPreview() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const requested = hash.get(previewKey);
  if (requested !== null) {
    history.replaceState(history.state, "", location.pathname + location.search);
    if (isSkinId(requested)) savePreview(requested);
    return requested;
  }
  try {
    return sessionStorage.getItem(previewKey);
  } catch {
    return null;
  }
}

class SkinBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

function PublicSkin() {
  const [state, setState] = useState<SeasonalSkinState | null>(null);
  const [previewClosed, setPreviewClosed] = useState(false);

  useEffect(() => {
    let preview = previewClosed ? null : readPreview();
    let request: AbortController | undefined;
    let timer: number | undefined;

    async function refresh() {
      window.clearTimeout(timer);
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const { signal } = controller;
      let delay = 60_000;
      try {
        const query = isSkinId(preview) ? "?preview=" + encodeURIComponent(preview) : "";
        const response = await fetch("/api/seasonal-skin" + query, {
          cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
        });
        if (!response.ok) throw new Error("Seasonal skin unavailable");
        const next: SeasonalSkinState = await response.json();
        if (signal.aborted) return;
        if (preview && !next.preview) {
          preview = null;
          savePreview(null);
        }
        if (next.nextTransitionAt) {
          const remaining = Date.parse(next.nextTransitionAt) - Date.parse(next.serverTime);
          if (Number.isFinite(remaining)) delay = Math.min(delay, Math.max(100, remaining));
        }
        setState(next);
      } catch {
        if (!signal.aborted) setState(null);
      }
      if (!signal.aborted) timer = window.setTimeout(refresh, delay);
    }

    function onVisibilityChange() {
      if (document.hidden) {
        window.clearTimeout(timer);
        request?.abort();
      } else void refresh();
    }
    void refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      request?.abort();
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [previewClosed]);

  if (!state || !isSkinId(state.activeSkinId)) return null;
  const Skin = seasonalSkinRegistry[state.activeSkinId];
  return (
    <>
      <SkinBoundary key={state.activeSkinId}>
        <Suspense fallback={null}><Skin preview={state.preview} effects={state.snowflakeEffects} /></Suspense>
      </SkinBoundary>
      {state.preview && (
        <aside className="fixed top-3 left-1/2 z-[80] flex max-w-[95vw] -translate-x-1/2 items-center gap-3 rounded-lg bg-stone-950 px-3 py-2 text-sm text-white shadow-lg">
          Предпросмотр оформления · {SKIN_NAMES[state.activeSkinId]}
          <Button size="sm" variant="secondary" onClick={() => {
            savePreview(null);
            setState(null);
            setPreviewClosed(true);
          }}>Завершить</Button>
        </aside>
      )}
    </>
  );
}

export function SeasonalSkinManager() {
  const pathname = usePathname();
  const unavailable = usePageUnavailable();
  return !unavailable && usesPublicSiteShell(pathname) && pathname !== "/consent" ? <PublicSkin /> : null;
}
