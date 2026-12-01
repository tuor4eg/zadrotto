import { CoverAttribution } from "@/components/ui/cover-attribution";
import type { CoverAttribution as CoverAttributionData } from "@/lib/covers/types";
import { BggAttribution } from "@/components/ui/bgg-attribution";

const COVER_SOURCE_LABELS: Record<string, string> = {
  "comic-vine": "Comic Vine",
  rawg: "RAWG",
};

type CoverSourceAttributionProps = {
  provider?: string | null;
  pageUrl?: string | null;
  attribution?: CoverAttributionData | null;
};

export function CoverSourceAttribution({
  provider,
  pageUrl,
  attribution,
}: CoverSourceAttributionProps) {
  if (attribution) {
    return <CoverAttribution attribution={attribution} sourceOnly />;
  }

  if (provider === "bgg") {
    return <BggAttribution className="mt-2" />;
  }

  const providerLabel = provider ? COVER_SOURCE_LABELS[provider] : null;

  if (!providerLabel || !pageUrl) {
    return null;
  }

  return (
    <a
      href={pageUrl}
      target="_blank"
      rel="noreferrer"
      className="mt-2 inline-flex w-fit text-xs text-stone-500 underline decoration-stone-300 underline-offset-4 transition-colors hover:text-stone-950"
    >
      Обложка: {providerLabel}
    </a>
  );
}
