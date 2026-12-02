"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PartsPendingBadge } from "./parts-pending-badge";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { MediaItemRatingModal } from "@/app/media-item-rating-dialog";
import { AuthorLoginModal } from "@/app/author/login/author-login-modal";
import { canViewTitlePart, TitlePartCard, TitlePartViewer } from "@/components/archive/title-part-card";
import { TitlePartDescriptionDialog } from "@/components/archive/title-part-description-dialog";
import type { TitlePartView } from "@/db/queries/title-parts";
import { MEDIA_IDENTITY_FONT_CLASS_NAME } from "@/lib/media/carrier-frame";
import type { MediaType } from "@/lib/media/types";
import { SearchInput } from "@/components/ui/search-input";
import { normalizeSearchText } from "@/lib/search/normalize";
import { filterMusicDiscography } from "@/lib/media/music-discography-search";
import { getVisibleMusicDiscography } from "@/lib/media/music-discography-visibility";
import { getTitlePartLabel, getTitlePartsHeading, isTitlePartRateable } from "@/lib/media/title-parts";
import { isSeasonEpisodesPending } from "@/lib/media/season-episodes";
import { getDemoPartRating, deleteDemoPartRating } from "@/lib/user-state/demo-actions";
import { useDemoProfile } from "@/lib/user-state/use-demo-profile";

export function TitlePartsSection({ parts, mediaItemCode, mediaType, title, currentAuthor, heading, isMusicWork = false }: {
  heading?: string;
  isMusicWork?: boolean;
  parts: TitlePartView[];
  mediaItemCode: string;
  mediaType: MediaType;
  title: string;
  currentAuthor: { name: string; code: string } | null;
}) {
  const container = useRef<HTMLDivElement>(null);
  const id = useId();
  const router = useRouter();
  const profile = useDemoProfile();
  const isDemo = !currentAuthor && profile?.import.importedAt == null && Boolean(profile);
  const [columns, setColumns] = useState(3);
  const [expanded, setExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPartId, setSelectedPartId] = useState<number | null>(null);
  const [viewedPartId, setViewedPartId] = useState<number | null>(null);
  const [descriptionPartId, setDescriptionPartId] = useState<number | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const mobile = window.matchMedia("(max-width: 639px)");
    const updateColumns = () => {
      setColumns(mobile.matches ? 3 : Math.max(1, Math.floor((element.getBoundingClientRect().width + 12) / 152)));
    };
    const observer = new ResizeObserver(updateColumns);
    observer.observe(element);
    mobile.addEventListener("change", updateColumns);
    updateColumns();
    return () => {
      observer.disconnect();
      mobile.removeEventListener("change", updateColumns);
    };
  }, []);
  useEffect(() => {
    if (!isDemo) return;
    for (const part of parts) {
      if (!isTitlePartRateable(part) && getDemoPartRating(mediaItemCode, part.id, profile)) {
        deleteDemoPartRating(mediaItemCode, part.id);
      }
    }
  }, [isDemo, mediaItemCode, parts, profile]);
  const visibleParts = useMemo(() => {
    const discographyParts = mediaType === "music" && !isMusicWork ? getVisibleMusicDiscography(parts) : parts;
    return discographyParts.filter(part => part.type !== "season" || part.number !== 0);
  }, [parts, mediaType, isMusicWork]);
  const hasPendingTracklists = mediaType === "music" && visibleParts.some(part => part.type === "album" && !Array.isArray(part.facts.tracklist));
  const hasPendingParts = hasPendingTracklists || visibleParts.some(part => isSeasonEpisodesPending(mediaType, part));
  const searching = mediaType === "music" && normalizeSearchText(searchQuery) !== "";
  const matchingParts = useMemo(() => mediaType === "music" ? filterMusicDiscography(visibleParts, searchQuery) : visibleParts, [visibleParts, searchQuery, mediaType]);
  const selected = visibleParts.find((part) => part.id === selectedPartId && isTitlePartRateable(part));
  const viewedPart = matchingParts.find(part => part.id === viewedPartId && canViewTitlePart(mediaType, part));
  const browsableParts = viewedPart && (viewedPart.type === "album" || viewedPart.type === "season")
    ? matchingParts.filter(part => part.type === viewedPart.type && canViewTitlePart(mediaType, part)) : [];
  const viewedIndex = browsableParts.findIndex(part => part.id === viewedPartId);
  function viewerAction(direction: string, part?: TitlePartView) {
    return part ? { label: `${direction}: ${getTitlePartLabel(part)}`, select: () => setViewedPartId(part.id) } : undefined;
  }
  const describedPart = visibleParts.find((part) => part.id === descriptionPartId);
  function myRating(part: TitlePartView) {
    return currentAuthor ? part.myRating : isDemo ? getDemoPartRating(mediaItemCode, part.id, profile)?.score ?? null : null;
  }
  if (visibleParts.length === 0) return null;
  return <section aria-labelledby={`${id}-heading`} className="w-full min-w-0">
    <div className="flex items-center justify-between gap-3">
      <h2 id={`${id}-heading`} className={`flex min-w-0 items-center gap-2 text-xs font-semibold uppercase leading-6 text-stone-600 ${MEDIA_IDENTITY_FONT_CLASS_NAME}`}>{heading ?? getTitlePartsHeading(visibleParts)}{hasPendingParts ? <PartsPendingBadge /> : null}</h2>
      {!searching && visibleParts.length > columns ? (
        <button type="button" aria-expanded={expanded} aria-controls={`${id}-parts`}
          className="shrink-0 cursor-pointer text-sm underline underline-offset-4" onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Свернуть" : `Показать все ${visibleParts.length} →`}
        </button>
      ) : null}
    </div>
    {mediaType === "music" ? <div className="relative mb-2 mt-2 w-full max-w-xs">
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-stone-400" />
      <SearchInput
      aria-label="Поиск по альбомам и песням"
      aria-controls={`${id}-parts`}
      placeholder="введите альбом или песню"
      value={searchQuery}
      onChange={event => setSearchQuery(event.currentTarget.value)}
      clearLabel={isMusicWork ? "Очистить поиск по релизам" : "Очистить поиск по дискографии"}
      className="h-8 pl-10 text-xs"
    /></div> : null}
    <div ref={container} id={`${id}-parts`} className="mt-1 grid gap-2.5 sm:gap-3"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {(expanded || searching ? matchingParts : matchingParts.slice(0, columns)).map((part) => <TitlePartCard key={part.id} part={part} mediaType={mediaType} myRating={myRating(part)}
        onView={canViewTitlePart(mediaType, part) ? () => setViewedPartId(part.id) : undefined}
        onDescribe={() => setDescriptionPartId(part.id)}
        onRate={() => {
          if (!isTitlePartRateable(part)) return;
          setSelectedPartId(part.id);
          if (!currentAuthor && !isDemo) setLoginOpen(true);
        }} />)}
      {matchingParts.length === 0 ? <p role="status" className="col-span-full py-3 text-sm text-stone-500">Альбомы и песни не найдены.</p> : null}
    </div>
    {viewedPart ? <TitlePartViewer part={viewedPart} mediaType={mediaType} onClose={() => setViewedPartId(null)}
      navigation={browsableParts.length > 1 ? {
        previous: viewerAction("Назад", browsableParts[viewedIndex - 1]),
        next: viewerAction("Вперёд", browsableParts[viewedIndex + 1]),
      } : undefined} /> : null}
    {describedPart?.description?.trim() ? <TitlePartDescriptionDialog
      title={`${title} — ${getTitlePartLabel(describedPart)}`}
      description={describedPart.description} onClose={() => setDescriptionPartId(null)} /> : null}
    {selected && (currentAuthor || isDemo) && !loginOpen ? createPortal(<MediaItemRatingModal
      key={selected.id} partId={selected.id} mediaItemCode={mediaItemCode} title={`${title} — ${getTitlePartLabel(selected)}`}
      currentAuthor={currentAuthor} currentAuthorScore={myRating(selected)} formId={`${id}-rating`}
      onClose={() => { setSelectedPartId(null); router.refresh(); }} />, document.body) : null}
    {loginOpen ? createPortal(<AuthorLoginModal onClose={() => { setLoginOpen(false); setSelectedPartId(null); }}
      onSuccess={() => { setLoginOpen(false); router.refresh(); }} />, document.body) : null}
  </section>;
}
