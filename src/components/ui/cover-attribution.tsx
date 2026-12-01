import type { CoverAttribution as CoverAttributionData } from "@/lib/covers/types";

function safeAttributionUrl(value: string, external = false) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password &&
      (external ? Boolean(url.hostname) : ["commons.wikimedia.org", "upload.wikimedia.org", "creativecommons.org", "fanart.tv", "assets.fanart.tv"].includes(url.hostname))
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function CoverAttribution({ attribution, compact = false, sourceOnly = false }: { attribution?: CoverAttributionData | null; compact?: boolean; sourceOnly?: boolean }) {
  if (!attribution) return null;

  const sourceUrl = safeAttributionUrl(attribution.sourceUrl);
  const licenseUrl = safeAttributionUrl(attribution.licenseUrl);
  const originalUrl = safeAttributionUrl(attribution.originalUrl);
  const sourceLink = attribution.sourceLink ? safeAttributionUrl(attribution.sourceLink, true) : null;
  const sourceLabel = sourceUrl && ["fanart.tv", "assets.fanart.tv"].includes(new URL(sourceUrl).hostname)
    ? "Fanart.tv"
    : "Wikimedia Commons";
  const linkClassName = "underline decoration-stone-300 underline-offset-4 transition-colors hover:text-stone-950";

  if (sourceOnly || sourceLabel === "Fanart.tv" && sourceUrl) {
    if (!sourceUrl) return null;
    return (
      <div className="mt-2 text-xs text-stone-500">
        <a href={sourceUrl} target="_blank" rel="noreferrer" className={linkClassName}>{sourceLabel}</a>
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-1 text-xs text-stone-500">
      {!compact && attribution.author ? <p>Автор: {attribution.author}</p> : null}
      {!compact && attribution.copyright ? <p>{attribution.copyright.trim().toLowerCase() === "unknown" ? "Правообладатель не указан" : `Правообладатель: ${attribution.copyright}`}</p> : null}
      <p className="flex flex-wrap gap-x-3 gap-y-1">
        {sourceUrl ? <a href={sourceUrl} target="_blank" rel="noreferrer" className={linkClassName}>{sourceLabel}</a> : null}
        {licenseUrl ? <a href={licenseUrl} target="_blank" rel="noreferrer" className={linkClassName}>{attribution.licenseName}</a> : attribution.licenseName ? <span>{attribution.licenseName}</span> : null}
        {!compact && originalUrl ? <a href={originalUrl} target="_blank" rel="noreferrer" className={linkClassName}>Оригинал</a> : null}
        {!compact && sourceLink ? <a href={sourceLink} target="_blank" rel="noreferrer" className={linkClassName}>Первоисточник</a> : null}
      </p>
      {!compact && attribution.changes ? <p>Изменения: {attribution.changes}</p> : null}
    </div>
  );
}
