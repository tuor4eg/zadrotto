import type { CoverAttribution, CoverCandidate } from "@/lib/covers/types";
import { commonsPhotoCandidate } from "@/lib/providers/musicbrainz-photos";
import type { JSONValue } from "@/lib/providers/types";

/** Revalidate saved Commons evidence before downloading or publishing an avatar. */
export function parseMusicBrainzPersonImage(payload: JSONValue, externalId: string) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || payload.id !== externalId
    || typeof payload.name !== "string" || !payload.name.trim() || !Array.isArray(payload.photos) || payload.photos.length > 1) {
    throw new Error("INVALID_CREATOR_PROFILE_RESPONSE");
  }
  if (!payload.photos.length) return { urls: [], sourceUrl: `https://musicbrainz.org/artist/${externalId}`, attribution: null };
  const value = payload.photos[0];
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INVALID_CREATOR_IMAGE");
  const photo = value as unknown as CoverCandidate;
  const attribution = photo.attribution;
  const candidate = attribution && commonsPhotoCandidate({
    url: photo.imageUrl, thumburl: photo.thumbnailUrl, descriptionurl: attribution.sourceUrl,
    width: photo.width, height: photo.height,
    extmetadata: {
      Attribution: { value: attribution.author }, LicenseUrl: { value: attribution.licenseUrl },
      ...(attribution.licenseName === "Public domain" ? {
        License: { value: "pd" }, Copyrighted: { value: "False" }, LicenseShortName: { value: "Public domain" }, AttributionRequired: { value: "false" },
        ...(attribution.licenseUrl === "https://commons.wikimedia.org/wiki/Commons:Licensing#Public_domain" ? { LicenseUrl: { value: "" } } : {}),
      } : {}),
    },
  }, payload.name, externalId);
  if (!candidate || photo.provider !== "musicbrainz" || photo.imageType !== "photo"
    || attribution?.originalUrl !== photo.imageUrl || photo.sourcePageUrl !== attribution.sourceUrl) throw new Error("INVALID_CREATOR_IMAGE");
  return {
    urls: [candidate.imageUrl], sourceUrl: candidate.sourcePageUrl!,
    attribution: { ...candidate.attribution!, changes: "Изображение обрезано до квадрата, приведено к размеру аватара и преобразовано в WebP." } satisfies CoverAttribution,
  };
}
