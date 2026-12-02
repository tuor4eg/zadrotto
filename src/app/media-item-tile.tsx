import { resolveMediaItemDisplayTitles } from "@/lib/media/display-titles";
import Link from "next/link";
import type { ReactNode } from "react";
import { Play, Plus, Star } from "lucide-react";

import { getMediaCarrierFrame, type MediaCarrierFrame } from "@/lib/media/carrier-frame";
import {
  getMediaTypeLabel,
  type MediaType,
  type MediaTypeOption,
} from "@/lib/media/types";
import { formatScore } from "@/lib/ratings/score";
import {
  AUTHOR_RATING_TONE_CLASS_NAMES,
  ARCHIVE_RATING_VALUE_CLASS_NAME,
  RATING_PILL_TONE_CLASS_NAMES,
  RATING_PILL_SHADOW_CLASS_NAME,
  getRatingTone,
} from "@/lib/ratings/tone";

export type MediaItemTileItem = {
  originalTitle?: string | null;
  aliases?: readonly string[];
  averageScore: number | null;
  code: string;
  coverThumbUrl?: string | null;
  coverUrl: string | null;
  coverImageType?: import("@/lib/covers/types").CoverImageType;
  id: number;
  mediaCarrierCode?: string | null;
  mediaType: MediaType;
  metadataFacts?: Record<string, unknown> | null;
  releaseYear: number | null;
  ratingsCount: number;
  title: string;
};

type ArchiveCoverProps = {
  carrierFrameSize?: "default" | "compact" | "detail";
  className?: string;
  carrierFrame?: boolean;
  item: {
    coverUrl: string | null;
    coverThumbUrl?: string | null;
    coverImageType?: import("@/lib/covers/types").CoverImageType;
    mediaCarrierCode?: string | null;
    mediaType?: MediaType;
    metadataFacts?: Record<string, unknown> | null;
    releaseYear?: number | null;
    title: string;
  };
  mode?: "cover" | "contain";
};

type MediaItemTileProps = {
  topLeftBadge?: ReactNode;
  showTitle?: boolean;
  hoverEffect?: boolean;
  subtitle?: string;
  currentAuthorScore?: number | null;
  href?: string;
  item: MediaItemTileItem;
  mediaTypes?: readonly MediaTypeOption[];
  onSelect?: () => void;
  onRatingClick?: () => void;
  ratingDisplay?: "default" | "author-only" | "none";
  profileRating?: {
    comparison: "average" | "mine";
    score: number;
    viewerScore: number | null;
  };
  selected?: boolean;
  showMediaTypeLabel?: boolean;
  interactive?: boolean;
};

function MediaCarrierCoverPlaceholder({ frame }: { frame: MediaCarrierFrame }) {
  const labelClassName = `relative z-10 inline-block rounded-sm px-2 py-1 text-center font-semibold uppercase shadow-[0_1px_0_rgba(255,255,255,0.45)] ${
    frame.fontClassName ?? "font-mono tracking-[0.12em]"
  }`;
  const layerClassName = frame.coverLayer === "above-frame" ? "z-20" : "z-0";

  if (frame.placeholderVariant === "dos-disk-label") {
    return (
      <span
        className={`absolute overflow-hidden rounded-[2%] border border-stone-300/55 bg-[linear-gradient(180deg,#fffdf5_0%,#f2ecd8_100%)] px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] ${layerClassName} ${frame.coverAreaClassName}`}
      >
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-[31%] h-px bg-blue-900/13 shadow-[0_1.05rem_0_rgba(30,58,138,0.13),0_2.1rem_0_rgba(30,58,138,0.13)]"
        />
        <span
          aria-hidden="true"
          className="absolute bottom-1.5 right-2 h-3 w-9 border-b border-r border-red-900/20"
        />
        <span className="relative z-10 grid h-full place-items-center">
          <span
            className={`${labelClassName} bg-stone-50/80 text-[9px] leading-4 text-stone-950/72`}
          >
            Нет изображения
          </span>
        </span>
      </span>
    );
  }

  if (frame.placeholderVariant === "dvd-label") {
    return (
      <span
        className={`absolute overflow-hidden rounded-[1%] border border-stone-950/16 bg-[linear-gradient(180deg,#f9fafb_0%,#f4f4f1_58%,#dfdbd2_100%)] px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] ${layerClassName} ${frame.coverAreaClassName}`}
      >
        <span
          aria-hidden="true"
          className="absolute inset-x-4 top-4 h-px bg-stone-950/12 shadow-[0_0.72rem_0_rgba(28,25,23,0.1),0_1.44rem_0_rgba(28,25,23,0.08)]"
        />
        <span className="relative z-10 grid h-full place-items-center">
          <span
            className={`${labelClassName} bg-stone-50/82 text-[9px] leading-4 text-stone-950/72`}
          >
            Нет изображения
          </span>
        </span>
      </span>
    );
  }

  if (frame.placeholderVariant === "eight-bit-label") {
    return (
      <span
        className={`absolute overflow-hidden rounded-[1%] border border-stone-950/30 bg-[linear-gradient(180deg,#f8f4df_0%,#e2d8bf_100%)] px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] ${layerClassName} ${frame.coverAreaClassName}`}
      >
        <span
          aria-hidden="true"
          className="absolute inset-x-3 top-2 h-px bg-stone-950/18 shadow-[0_0.55rem_0_rgba(28,25,23,0.14),0_1.1rem_0_rgba(28,25,23,0.1)]"
        />
        <span
          aria-hidden="true"
          className="absolute bottom-2 right-2 h-2.5 w-8 border-b border-r border-stone-950/18"
        />
        <span className="relative z-10 grid h-full place-items-center">
          <span
            className={`${labelClassName} bg-stone-50/76 text-[8px] leading-4 text-stone-950/78`}
          >
            Нет изображения
          </span>
        </span>
      </span>
    );
  }

  if (frame.placeholderVariant === "vhs-label") {
    return (
      <span
        className={`absolute overflow-hidden rounded-[4%] border border-stone-950/14 bg-[linear-gradient(180deg,#f7f3ea_0%,#e3ded3_100%)] px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] ${layerClassName} ${frame.coverAreaClassName}`}
      >
        <span
          aria-hidden="true"
          className="absolute inset-x-3 top-4 h-px bg-stone-950/12 shadow-[0_0.72rem_0_rgba(28,25,23,0.1),0_1.44rem_0_rgba(28,25,23,0.08)]"
        />
        <span
          aria-hidden="true"
          className="absolute bottom-3 left-3 right-3 h-px bg-stone-950/12"
        />
        <span className="relative z-10 grid h-full place-items-center">
          <span
            className={`${labelClassName} bg-stone-50/78 text-[9px] leading-4 text-stone-950/72`}
          >
            Нет изображения
          </span>
        </span>
      </span>
    );
  }

  if (frame.placeholderVariant === "tv-screen-label") {
    return (
      <span
        className={`absolute overflow-hidden rounded-[8%] bg-stone-950 px-3 py-2 shadow-[inset_0_0_22px_rgba(255,255,255,0.08)] ${layerClassName} ${frame.coverAreaClassName}`}
      >
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,rgba(68,64,60,0.35)_0%,rgba(12,10,9,0.94)_68%)]"
        />
        <span className="relative z-10 grid h-full place-items-center">
          <span className={`${labelClassName} bg-stone-50/80 text-[9px] leading-4 text-stone-950/72`}>
            Нет изображения
          </span>
        </span>
      </span>
    );
  }

  if (frame.placeholderVariant === "reel-label") {
    return (
      <span
        className={`absolute overflow-hidden rounded-[7%] border border-stone-950/18 bg-[linear-gradient(180deg,#efe4ca_0%,#d9c6a2_100%)] px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] ${layerClassName} ${frame.coverAreaClassName}`}
      >
        <span
          aria-hidden="true"
          className="absolute inset-x-5 top-5 h-px bg-stone-950/22 shadow-[0_1.05rem_0_rgba(28,25,23,0.14),0_2.1rem_0_rgba(28,25,23,0.1)]"
        />
        <span className="relative z-10 grid h-full place-items-center">
          <span
            className={`${labelClassName} bg-[#efe4ca]/80 text-[12px] leading-4 text-stone-950/72`}
          >
            Нет изображения
          </span>
        </span>
      </span>
    );
  }

  if (frame.placeholderVariant === "win9x-jewel-label") {
    return (
      <span
        className={`absolute overflow-hidden rounded-[1%] border border-stone-950/35 bg-[#c0c0c0] p-1.5 shadow-[inset_1px_1px_0_rgba(255,255,255,0.9),inset_-1px_-1px_0_rgba(0,0,0,0.32)] ${layerClassName} ${frame.coverAreaClassName}`}
      >
        <span className="relative z-10 grid h-full place-items-center">
          <span
            className={`${labelClassName} bg-stone-100/90 text-[9px] leading-4 text-stone-950/78 shadow-[inset_1px_1px_0_rgba(255,255,255,0.85),inset_-1px_-1px_0_rgba(0,0,0,0.22)]`}
          >
            Нет изображения
          </span>
        </span>
      </span>
    );
  }

  return (
    <span
      className={`absolute overflow-hidden rounded-[1%] border border-stone-950/28 bg-[linear-gradient(180deg,#f7f7f5_0%,#d7d3ca_100%)] px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] ${layerClassName} ${frame.coverAreaClassName}`}
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-2 bg-stone-950/14"
      />
      <span
        aria-hidden="true"
        className="absolute inset-x-3 bottom-2 h-px bg-stone-950/16 shadow-[0_-0.55rem_0_rgba(28,25,23,0.1)]"
      />
      <span className="relative z-10 grid h-full place-items-center">
        <span
          className={`${labelClassName} bg-stone-50/76 text-[9px] leading-4 text-stone-950/78`}
        >
          Нет изображения
        </span>
      </span>
    </span>
  );
}

function getCarrierFrameSizeClassName(
  carrierFrameSize: NonNullable<ArchiveCoverProps["carrierFrameSize"]>,
  frame: MediaCarrierFrame,
) {
  if (carrierFrameSize === "detail") {
    return "h-full w-full"
  }

  if (carrierFrameSize === "compact") {
    return frame.compactSizeClassName ?? frame.sizeClassName ?? "w-[96%] max-w-full"
  }

  return frame.sizeClassName ?? "w-[96%] max-w-full"
}

function CartridgeCover({
  carrierFrameSize = "default",
  className,
  frame,
  item,
  mode = "cover",
}: ArchiveCoverProps & { frame: MediaCarrierFrame }) {
  const coverLayerClassName =
    frame.coverLayer === "above-frame" ? "z-20" : "z-0";
  const sizeClassName = getCarrierFrameSizeClassName(carrierFrameSize, frame);
  const fillsDetailViewport = carrierFrameSize === "detail";

  return (
    <div
      role="img"
      aria-label={
        item.coverUrl
          ? `Обложка на носителе: ${item.title}`
          : `Обложка не добавлена: ${item.title}`
      }
      className={`media-carrier-lift-trigger grid place-items-center ${className ?? ""}`}
    >
      <span
        className={`relative block ${
          fillsDetailViewport
            ? sizeClassName
            : `${frame.aspectRatioClassName} ${sizeClassName}`
        }`}
      >
        {item.coverUrl ? (
          <span
            className={`absolute overflow-hidden rounded-[2%] ${coverLayerClassName} ${frame.coverAreaClassName}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.coverUrl}
              alt=""
              aria-hidden="true"
              className="h-full w-full"
              style={{ objectFit: mode }}
            />
          </span>
        ) : (
          <MediaCarrierCoverPlaceholder frame={frame} />
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={frame.assetPath}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 z-10 h-full w-full object-contain"
        />
      </span>
    </div>
  );
}

function CoverOverlayCover({
  carrierFrameSize = "default",
  className,
  frame,
  item,
}: Omit<ArchiveCoverProps, "mode"> & { frame: MediaCarrierFrame }) {
  const sizeClassName = getCarrierFrameSizeClassName(carrierFrameSize, frame);
  const fillsDetailViewport = carrierFrameSize === "detail";

  return (
    <div
      role="img"
      aria-label={
        item.coverUrl
          ? `Обложка: ${item.title}`
          : `Обложка не добавлена: ${item.title}`
      }
      className={`media-carrier-lift-trigger grid place-items-center ${className ?? ""}`}
    >
      <span
        className={`relative block overflow-hidden rounded-[2%] bg-stone-900 shadow-[0_10px_24px_rgba(15,23,42,0.24)] ${
          fillsDetailViewport
            ? sizeClassName
            : `${frame.aspectRatioClassName} ${sizeClassName}`
        }`}
      >
        {item.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.coverUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <MediaCarrierCoverPlaceholder frame={frame} />
        )}
        {frame.topGradientClassName ? (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0 z-20 ${frame.topGradientClassName}`}
          />
        ) : null}
        {frame.topLogoPath ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={frame.topLogoPath}
            alt=""
            aria-hidden="true"
            className={`pointer-events-none absolute z-30 h-auto ${frame.topLogoClassName ?? ""}`}
          />
        ) : null}
        {frame.bottomOverlayPath ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={frame.bottomOverlayPath}
            alt=""
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 bottom-0 z-30 w-full ${frame.bottomOverlayClassName ?? ""}`}
          />
        ) : null}
      </span>
    </div>
  );
}

function getPositiveIntegerFact(facts: Record<string, unknown> | null | undefined, key: string) {
  const value = facts?.[key];

  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function formatRuntimeLabel(minutes: number) {
  if (minutes < 60) {
    return `${minutes} мин`;
  }

  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;

  return restMinutes > 0 ? `${hours} ч ${restMinutes} мин` : `${hours} ч`;
}

function formatPluralCount(value: number, labels: { one: string; few: string; many: string }) {
  const plural = new Intl.PluralRules("ru-RU").select(value);
  const label = plural === "one" ? labels.one : plural === "few" ? labels.few : labels.many;

  return `${value} ${label}`;
}

function getStableIntegerInRange(seed: string, min: number, max: number) {
  let hash = 0;

  for (const char of seed) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }

  return min + (hash % (max - min + 1));
}

function getStreamingProgressLabel(item: ArchiveCoverProps["item"]) {
  if (item.mediaType === "film") {
    const runtimeMinutes = getPositiveIntegerFact(item.metadataFacts, "runtimeMinutes");

    return runtimeMinutes ? formatRuntimeLabel(runtimeMinutes) : null;
  }

  if (item.mediaType === "series") {
    const episodeCount = getPositiveIntegerFact(item.metadataFacts, "episodeCount");

    if (!episodeCount) {
      return null;
    }

    const episodeNumber = getStableIntegerInRange(
      `${item.title}:${item.releaseYear ?? ""}:${episodeCount}`,
      1,
      episodeCount,
    );

    return `Серия ${episodeNumber} из ${episodeCount}`;
  }

  return null;
}

function getStreamingTopBadgeLabel(item: ArchiveCoverProps["item"]) {
  if (item.mediaType !== "series") {
    return null;
  }

  const seasonCount = getPositiveIntegerFact(item.metadataFacts, "seasonCount");

  return seasonCount
    ? formatPluralCount(seasonCount, {
        one: "сезон",
        few: "сезона",
        many: "сезонов",
      })
    : null;
}

function StreamingCover({
  carrierFrameSize = "default",
  className,
  frame,
  item,
}: Omit<ArchiveCoverProps, "mode"> & { frame: MediaCarrierFrame }) {
  const sizeClassName = getCarrierFrameSizeClassName(carrierFrameSize, frame);
  const fillsDetailViewport = carrierFrameSize === "detail";
  const progressLabel =
    getStreamingProgressLabel(item) ?? frame.streamingProgressLabel ?? "Просмотрено";
  const topBadgeLabel = getStreamingTopBadgeLabel(item) ?? frame.streamingTopBadgeLabel;

  return (
    <div
      role="img"
      aria-label={
        item.coverUrl
          ? `Стриминговая обложка: ${item.title}`
          : `Обложка не добавлена: ${item.title}`
      }
      className={`media-carrier-lift-trigger grid place-items-center ${className ?? ""}`}
    >
      <span
        className={`relative block overflow-hidden rounded-[3%] border border-white/12 bg-stone-950 shadow-[0_14px_30px_rgba(15,23,42,0.28),0_0_0_1px_rgba(255,255,255,0.08)] ${frame.fontClassName ?? ""} ${
          fillsDetailViewport
            ? sizeClassName
            : `${frame.aspectRatioClassName} ${sizeClassName}`
        }`}
      >
        {item.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.coverUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <MediaCarrierCoverPlaceholder frame={frame} />
        )}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 bg-[linear-gradient(180deg,rgba(0,0,0,0.54)_0%,rgba(0,0,0,0.08)_24%,rgba(0,0,0,0.06)_56%,rgba(0,0,0,0.74)_100%)]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 rounded-[3%] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.15),inset_0_0_24px_rgba(255,255,255,0.08)]"
        />
        <span className="absolute left-[7%] right-[7%] top-[5.5%] z-30 flex items-start justify-between gap-3">
          {topBadgeLabel ? (
            <span className="rounded-[0.32rem] bg-indigo-500/78 px-2 py-1 text-[clamp(0.44rem,2.2vw,0.68rem)] font-semibold uppercase leading-none tracking-[0.08em] text-indigo-50 shadow-[0_1px_5px_rgba(0,0,0,0.24)]">
              {topBadgeLabel}
            </span>
          ) : (
            <span aria-hidden="true" />
          )}
          <span className="flex items-center gap-2 text-[clamp(0.44rem,2.1vw,0.66rem)] font-semibold uppercase leading-none tracking-[0.08em] text-white/88">
            <span>4K</span>
            <span>HDR</span>
          </span>
        </span>
        <span className="absolute bottom-[5.5%] left-[7%] right-[7%] z-30">
          <span className="mb-[5%] flex items-center gap-[5%]">
            <span className="grid aspect-square w-[15%] shrink-0 place-items-center rounded-full bg-white text-stone-950 shadow-[0_4px_12px_rgba(0,0,0,0.28)]">
              <Play className="ml-[7%] h-[45%] w-[45%] fill-current" strokeWidth={2.8} />
            </span>
            <span className="min-w-0 flex-1 text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.5)]">
              <span className="block truncate text-[clamp(0.5rem,2.4vw,0.78rem)] font-semibold leading-tight">
                Просмотрено
              </span>
              <span className="mt-0.5 block truncate text-[clamp(0.42rem,2vw,0.64rem)] leading-tight text-white/78">
                {progressLabel}
              </span>
            </span>
            <span className="grid aspect-square w-[11.5%] shrink-0 place-items-center rounded-full border border-white/72 bg-black/16 text-white shadow-[0_2px_8px_rgba(0,0,0,0.24)]">
              <Plus className="h-[58%] w-[58%]" strokeWidth={2.2} />
            </span>
          </span>
          <span className="block h-[0.2rem] overflow-hidden rounded-full bg-white/25 shadow-[0_1px_4px_rgba(0,0,0,0.25)]">
            <span className="block h-full w-[49%] rounded-full bg-white" />
          </span>
        </span>
      </span>
    </div>
  );
}

function PackagedArchiveCover({
  className,
  frame,
  item,
  mode = "cover",
}: Pick<ArchiveCoverProps, "className" | "item" | "mode"> & { frame: MediaCarrierFrame }) {
  const position = className?.includes("absolute") ? "absolute" : "relative";
  const label = item.coverUrl
    ? `Обложка в пленке: ${item.title}`
    : `Обложка не добавлена: ${item.title}`;

  return (
    <div
      role="img"
      aria-label={label}
      className={`media-carrier-lift-trigger grid place-items-center overflow-visible ${className ?? ""}`}
      style={{ position }}
    >
      <span className="relative block h-full w-full">
        <span
          className={`absolute overflow-hidden bg-[radial-gradient(circle_at_50%_28%,#fff8e8_0,#ead8b7_42%,#bfa277_100%)] ${frame.coverAreaClassName}`}
        >
          {item.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.coverUrl}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 h-full w-full"
              style={{ objectFit: mode }}
            />
          ) : null}
        </span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={frame.assetPath}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 h-full w-full object-fill drop-shadow-[0_2px_3px_rgba(28,25,23,0.22)]"
        />
      </span>
    </div>
  );
}

export function ArchiveCover({
  carrierFrameSize = "default",
  carrierFrame = true,
  className,
  item: sourceItem,
  mode: requestedMode = "cover",
}: ArchiveCoverProps) {
  const item = sourceItem.coverImageType === "logo" && sourceItem.coverThumbUrl
    ? { ...sourceItem, coverUrl: sourceItem.coverThumbUrl }
    : sourceItem;
  const mode = item.coverImageType === "logo" ? "contain" : requestedMode;
  const mediaCarrierFrame = carrierFrame ? getMediaCarrierFrame(item) : null;

  if (mediaCarrierFrame?.renderKind === "packaged-cover") {
    return (
      <PackagedArchiveCover
        className={className}
        frame={mediaCarrierFrame}
        item={item}
        mode={mode}
      />
    );
  }

  if (mediaCarrierFrame?.renderKind === "cover-overlay") {
    return (
      <CoverOverlayCover
        carrierFrameSize={carrierFrameSize}
        className={className}
        frame={mediaCarrierFrame}
        item={item}
      />
    );
  }

  if (mediaCarrierFrame?.renderKind === "streaming-cover") {
    return (
      <StreamingCover
        carrierFrameSize={carrierFrameSize}
        className={className}
        frame={mediaCarrierFrame}
        item={item}
      />
    );
  }

  if (mediaCarrierFrame?.renderKind === "cartridge") {
    return (
      <CartridgeCover
        carrierFrameSize={carrierFrameSize}
        className={className}
        frame={mediaCarrierFrame}
        item={item}
        mode={mode}
      />
    );
  }

  if (item.coverUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={item.coverUrl}
        alt={`Обложка: ${item.title}`}
        className={`bg-black ${className ?? ""}`}
        style={{ objectFit: mode }}
      />
    );
  }

  return (
    <div
      role="img"
      aria-label={`Обложка не добавлена: ${item.title}`}
      className={`grid place-items-center bg-[radial-gradient(circle_at_50%_28%,#fff8e8_0,#ead8b7_42%,#bfa277_100%)] text-stone-700 ${className ?? ""}`}
    />
  );
}

export function MediaItemTile({
  topLeftBadge,
  showTitle = true,
  hoverEffect = true,
  currentAuthorScore,
  subtitle,
  href,
  item,
  mediaTypes = [],
  onSelect,
  onRatingClick,
  profileRating,
  ratingDisplay = "default",
  selected = false,
  showMediaTypeLabel = false,
  interactive = true,
}: MediaItemTileProps) {
  const { displayTitle } = resolveMediaItemDisplayTitles(item);
  const shouldShowAuthorScore = currentAuthorScore !== undefined && currentAuthorScore !== null;
  const shouldShowAuthorOnly = ratingDisplay === "author-only" && shouldShowAuthorScore;
  const shouldShowRating = ratingDisplay !== "none" && (ratingDisplay !== "author-only" || shouldShowAuthorScore);
  const mediaTypeLabel =
    showMediaTypeLabel && mediaTypes.length > 0
      ? getMediaTypeLabel(item.mediaType, mediaTypes)
      : null;
  const comparisonScore = profileRating?.comparison === "mine"
    ? profileRating.viewerScore
    : item.averageScore;
  const displayedAuthorScore = profileRating?.score ?? currentAuthorScore ?? null;
  const ratingPillScore = comparisonScore ?? displayedAuthorScore;
  const ratingPillToneClassName =
    RATING_PILL_TONE_CLASS_NAMES[getRatingTone(ratingPillScore)];
  const authorRatingToneClassName =
    AUTHOR_RATING_TONE_CLASS_NAMES[getRatingTone(displayedAuthorScore)];
  const ratingPillRightClassName = profileRating || shouldShowAuthorScore
    ? "right-2 sm:right-2.5"
    : "right-1.5 sm:right-2";
  const ratingPillClassName = `absolute ${ratingPillRightClassName} top-1.5 inline-flex h-7 items-center justify-center rounded-full pl-1.5 pr-0.5 font-sans font-semibold leading-none tabular-nums backdrop-blur-[1px] ${RATING_PILL_SHADOW_CLASS_NAME} sm:top-2 sm:h-8 sm:pl-2 sm:pr-1 ${ratingPillToneClassName}`;
  const className = `group relative aspect-[2/3] overflow-hidden rounded-md border bg-stone-100 text-left shadow-[0_2px_0_rgba(68,64,60,0.10)] ${hoverEffect ? "transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-stone-400/80 hover:shadow-[0_8px_18px_rgba(68,64,60,0.20)] group-hover/media-status:-translate-y-0.5 group-hover/media-status:border-stone-400/80 group-hover/media-status:shadow-[0_8px_18px_rgba(68,64,60,0.20)] group-focus-within/media-status:-translate-y-0.5 focus-visible:-translate-y-0.5" : ""} focus-visible:border-stone-400/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-500/35 border-stone-300/80`;
  const tileCoverItem = {
    ...item,
    title: displayTitle,
    coverUrl: item.coverThumbUrl ?? item.coverUrl,
  };
  const content = (
    <>
      <ArchiveCover
        carrierFrame={false}
        item={tileCoverItem}
        className={`absolute inset-0 h-full w-full ${hoverEffect ? "transition-transform duration-300 group-hover:scale-[1.03] group-focus-visible:scale-[1.03]" : ""}`}
      />
      <span aria-hidden="true" className="absolute inset-0 bg-stone-950/10" />
      {showTitle ? <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-stone-950/88 via-stone-950/44 to-transparent"
      /> : null}
      {mediaTypeLabel ? (
        <span
          className="absolute left-2 top-2 max-w-[calc(100%-3.5rem)] truncate rounded-sm border border-stone-50/30 bg-stone-950/62 px-1.5 py-1 font-mono text-[10px] font-semibold uppercase leading-none tracking-[0.08em] text-stone-50 shadow-sm backdrop-blur-[1px]"
          title={mediaTypeLabel}
        >
          {mediaTypeLabel}
        </span>
      ) : null}
      {showTitle ? <span className="absolute bottom-3 left-2.5 right-2.5 flex min-h-16 min-w-0 flex-col justify-end text-stone-50">
        {subtitle ? <span className="mb-1 block text-xs leading-tight text-stone-200 drop-shadow">{subtitle}</span> : null}
        <span className="media-carrier-font-pc-steam block line-clamp-2 text-base leading-tight drop-shadow">
          {displayTitle}
        </span>
      </span> : null}
      {topLeftBadge ? <span className="absolute left-1.5 top-1.5 z-10 sm:left-2 sm:top-2">{topLeftBadge}</span> : null}
      {profileRating ? (
        <span
          aria-label={`Оценка пользователя ${formatScore(profileRating.score)}, ${profileRating.comparison === "mine" ? "моя оценка" : "средняя оценка"} ${formatScore(comparisonScore)}`}
          onClick={onRatingClick ? (event) => { event.preventDefault(); event.stopPropagation(); onRatingClick(); } : undefined}
          className={[ratingPillClassName, "gap-1 sm:gap-1.5", onRatingClick ? "cursor-pointer" : ""].filter(Boolean).join(" ")}
        >
          <Star aria-hidden="true" className="size-3.5 shrink-0 fill-current drop-shadow-[0_0_4px_var(--rating-glow)] sm:size-4" />
          <span className={`inline-flex h-full items-center text-[13px] leading-[13px] ${ARCHIVE_RATING_VALUE_CLASS_NAME} sm:text-[15px] sm:leading-[15px]`}>
            {formatScore(comparisonScore)}
          </span>
          <span className={`-my-px -mr-1 inline-flex size-[2.125rem] items-center justify-center rounded-full border-2 bg-stone-950/35 text-center shadow-[0_0_5px_var(--rating-glow),0_0_10px_var(--rating-glow),inset_0_0_5px_rgba(255,255,255,0.10)] sm:-mr-1.5 sm:size-[2.375rem] ${authorRatingToneClassName}`}>
            <span className="min-w-4 text-center text-base leading-[15px] sm:min-w-[1.125rem] sm:translate-y-px sm:text-lg sm:leading-[17px]">
              {formatScore(profileRating.score)}
            </span>
          </span>
        </span>
      ) : shouldShowRating ? <span
        onClick={onRatingClick ? (event) => { event.preventDefault(); event.stopPropagation(); onRatingClick(); } : undefined}
        className={[ratingPillClassName, shouldShowAuthorOnly || shouldShowAuthorScore ? "gap-1 sm:gap-1.5" : "gap-0.5 pr-2 sm:gap-1 sm:pr-2.5", onRatingClick ? "cursor-pointer" : ""].filter(Boolean).join(" ")}
      >
        <Star aria-hidden="true" className="size-3.5 shrink-0 fill-current drop-shadow-[0_0_4px_var(--rating-glow)] sm:size-4" />
        {!shouldShowAuthorOnly ? (
          <span className={`inline-flex h-full items-center text-[13px] leading-[13px] ${ARCHIVE_RATING_VALUE_CLASS_NAME} sm:text-[15px] sm:leading-[15px]`}>
            {formatScore(item.averageScore)}
          </span>
        ) : null}
        {shouldShowAuthorScore ? (
          <span
            className={`-my-px -mr-1 inline-flex size-[2.125rem] items-center justify-center rounded-full border-2 bg-stone-950/35 text-center shadow-[0_0_5px_var(--rating-glow),0_0_10px_var(--rating-glow),inset_0_0_5px_rgba(255,255,255,0.10)] sm:-mr-1.5 sm:size-[2.375rem] ${authorRatingToneClassName}`}
          >
            <span className="min-w-4 text-center text-base leading-[15px] sm:min-w-[1.125rem] sm:translate-y-px sm:text-lg sm:leading-[17px]">
              {formatScore(currentAuthorScore)}
            </span>
          </span>
        ) : null}
      </span> : null}
    </>
  );

  if (!interactive) {
    return <div className={className}>{content}</div>;
  }

  if (href && onSelect) {
    return (
      <>
        <Link href={href} className={`block xl:hidden ${className}`}>
          {content}
        </Link>
        <button
          type="button"
          onClick={onSelect}
          className={`hidden xl:block ${className}`}
          aria-pressed={selected}
        >
          {content}
        </button>
      </>
    );
  }

  if (href) {
    return (
      <Link href={href} aria-label={showTitle ? undefined : `Открыть запись «${displayTitle}»`} className={`block ${className}`}>
        {content}
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`block ${className}`}
      aria-pressed={selected}
    >
      {content}
    </button>
  );
}
