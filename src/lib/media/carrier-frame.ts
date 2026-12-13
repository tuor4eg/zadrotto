import type { MediaType } from "@/lib/media/types";

export type MediaCarrierFrameRenderKind =
  | "cartridge"
  | "cover-overlay"
  | "packaged-cover"
  | "streaming-cover";
export type MediaCarrierFrameCoverLayer = "above-frame" | "below-frame";
export type MediaCarrierFramePlaceholderVariant =
  | "dvd-label"
  | "dos-disk-label"
  | "eight-bit-label"
  | "reel-label"
  | "sixteen-bit-label"
  | "tv-screen-label"
  | "win9x-jewel-label"
  | "vhs-label";
export type MediaCarrierRatingPanelVariant =
  | "standard"
  | "gamepad"
  | "smartphone"
  | "boardgame-meeples"
  | "anime-manga"
  | "book-note"
  | "comic-card"
  | "dvd-menu"
  | "dos-terminal"
  | "film-strip"
  | "modern-tv-guide"
  | "nes-hearts"
  | "ps1-memory-card"
  | "roblox-plaque"
  | "steam-achievement"
  | "streaming-card"
  | "tv-guide"
  | "vhs-poster"
  | "win9x-window"
  | "windvd-aero";

const FILM_REEL_RELEASE_YEAR_TO = 1979;
const FILM_VHS_RELEASE_YEAR_FROM = FILM_REEL_RELEASE_YEAR_TO + 1;
const FILM_VHS_RELEASE_YEAR_TO = 2002;
const FILM_DVD_RELEASE_YEAR_FROM = FILM_VHS_RELEASE_YEAR_TO + 1;
const FILM_DVD_RELEASE_YEAR_TO = 2012;
const FILM_STREAMING_RELEASE_YEAR_FROM = FILM_DVD_RELEASE_YEAR_TO + 1;
const PC_DOS_RELEASE_YEAR_FROM = 1981;
const PC_DOS_RELEASE_YEAR_TO = 1996;
const PC_WIN9X_RELEASE_YEAR_FROM = PC_DOS_RELEASE_YEAR_TO + 1;
const PC_WIN9X_RELEASE_YEAR_TO = 2003;
const PC_WINDVD_RELEASE_YEAR_FROM = PC_WIN9X_RELEASE_YEAR_TO + 1;
const PC_WINDVD_RELEASE_YEAR_TO = 2012;
const PC_STEAM_RELEASE_YEAR_FROM = PC_WINDVD_RELEASE_YEAR_TO + 1;
const SERIES_TV_RELEASE_YEAR_TO = 2003;
const SERIES_MODERN_TV_RELEASE_YEAR_FROM = SERIES_TV_RELEASE_YEAR_TO + 1;
const SERIES_MODERN_TV_RELEASE_YEAR_TO = 2012;
const SERIES_STREAMING_RELEASE_YEAR_FROM = 2013;

export const MEDIA_IDENTITY_FONT_CLASS_NAME = "media-carrier-font-pc-steam";

/** Detail cover width matches two review cards in the shelf below (`grid-cols-2 gap-3`). */
export const MEDIA_CARRIER_DETAIL_WIDTH_PX = 420;
export const MEDIA_CARRIER_DETAIL_WIDTH_CLASS_NAME = "w-[420px] max-w-full";

export type MediaCarrierFrame = {
  assetPath: string;
  detailBackgroundPath?: string;
  aspectRatioClassName: string;
  bottomOverlayClassName?: string;
  bottomOverlayPath?: string;
  compactSizeClassName?: string;
  compactViewportClassName?: string;
  coverLayer?: MediaCarrierFrameCoverLayer;
  coverAreaClassName: string;
  displayFontClassName?: string;
  fontClassName?: string;
  labelFontClassName?: string;
  placeholderVariant: MediaCarrierFramePlaceholderVariant;
  ratingPanelVariant?: MediaCarrierRatingPanelVariant;
  renderKind: MediaCarrierFrameRenderKind;
  sizeClassName?: string;
  streamingProgressLabel?: string;
  streamingTopBadgeLabel?: string;
  topGradientClassName?: string;
  titleIconHeight?: number;
  titleCursor?: string;
  titleIconPath?: string;
  titleIconWidth?: number;
  titleTemplate?: string;
  topLogoClassName?: string;
  topLogoPath?: string;
  viewportClassName?: string;
};

type MediaCarrierFrameInput = {
  mediaCarrierCode?: string | null;
  mediaType?: MediaType | null;
  releaseYear?: number | null;
};

const MEDIA_CARRIER_FRAMES: Record<string, MediaCarrierFrame> = {
  "music/record": {
    assetPath: "/mediaCarriers/music/record.webp",
    detailBackgroundPath: "/mediaCarriers/music/background.webp",
    aspectRatioClassName: "aspect-[100/77]",
    compactSizeClassName: "w-full max-w-[min(40vh,390px)]",
    compactViewportClassName: "aspect-[100/77] w-full max-w-[min(40vh,390px)]",
    coverAreaClassName: "left-[6%] top-[8%] h-[83.5%] w-[63.8%] bg-black",
    placeholderVariant: "dvd-label",
    renderKind: "cartridge",
    sizeClassName: "w-full max-w-[min(70vh,675px)]",
    viewportClassName: "aspect-[100/77] w-full max-w-[min(70vh,675px)]",
  },
  "manga/manga": {
    assetPath: "/mediaCarriers/manga/cover.webp",
    detailBackgroundPath: "/mediaCarriers/manga/background.webp",
    aspectRatioClassName: "aspect-[3/4]",
    compactSizeClassName: "h-[min(32vh,300px)] w-auto max-w-full",
    compactViewportClassName: "h-[min(32vh,300px)]",
    coverAreaClassName: "inset-0",
    placeholderVariant: "dvd-label",
    ratingPanelVariant: "anime-manga",
    renderKind: "cartridge",
    sizeClassName: "h-[min(58vh,520px)] w-auto max-w-full",
    viewportClassName: "h-[min(58vh,520px)]",
  },
  "anime/anime": {
    assetPath: "/mediaCarriers/anime/anime.webp",
    detailBackgroundPath: "/mediaCarriers/anime/background.webp",
    aspectRatioClassName: "aspect-[954/1346]",
    compactSizeClassName: "w-full max-w-[min(23vh,213px)]",
    compactViewportClassName: "aspect-[954/1346] w-full max-w-[min(23vh,213px)]",
    coverAreaClassName: "left-[9.9%] top-[7.7%] h-[86.5%] w-[86.2%]",
    placeholderVariant: "dvd-label",
    ratingPanelVariant: "anime-manga",
    renderKind: "cartridge",
    sizeClassName: "w-full max-w-[min(41vh,369px)]",
    viewportClassName: "aspect-[954/1346] w-full max-w-[min(41vh,369px)]",
  },
  "book/book": {
    assetPath: "/mediaCarriers/book/book.webp",
    detailBackgroundPath: "/mediaCarriers/book/background.webp",
    aspectRatioClassName: "aspect-[679/1000]",
    compactSizeClassName: "h-[min(32vh,300px)] w-auto max-w-full",
    compactViewportClassName: "h-[min(32vh,300px)]",
    coverAreaClassName: "left-[13.2%] top-[3.5%] h-[88.4%] w-[82.2%]",
    placeholderVariant: "dvd-label",
    ratingPanelVariant: "book-note",
    renderKind: "cartridge",
    sizeClassName: "h-[min(58vh,520px)] w-auto max-w-full",
    viewportClassName: "h-[min(58vh,520px)]",
  },
  "boardgame/boardgame": {
    assetPath: "/mediaCarriers/boardgames/boardgame.webp",
    detailBackgroundPath: "/mediaCarriers/boardgames/background.webp",
    aspectRatioClassName: "aspect-[683/1024]",
    compactSizeClassName: "h-[min(32vh,300px)] w-auto max-w-full",
    compactViewportClassName: "h-[min(32vh,300px)]",
    coverAreaClassName: "left-[13.5%] top-[10.5%] h-[62%] w-[73%]",
    placeholderVariant: "dvd-label",
    ratingPanelVariant: "boardgame-meeples",
    renderKind: "cartridge",
    sizeClassName: "h-[min(58vh,520px)] w-auto max-w-full",
    viewportClassName: "h-[min(58vh,520px)]",
  },
  "roblox/roblox": {
    assetPath: "/mediaCarriers/roblox/roblox.webp",
    detailBackgroundPath: "/mediaCarriers/roblox/background.webp",
    aspectRatioClassName: "aspect-[1008/1499]",
    compactSizeClassName: "h-[min(32vh,300px)] w-auto max-w-full",
    compactViewportClassName: "h-[min(32vh,300px)]",
    coverAreaClassName: "left-[17.2%] top-[16.7%] h-[62.3%] w-[67.3%]",
    displayFontClassName: "media-carrier-font-roblox",
    fontClassName: "media-carrier-font-roblox",
    labelFontClassName: "media-carrier-font-roblox",
    placeholderVariant: "dvd-label",
    ratingPanelVariant: "roblox-plaque",
    renderKind: "cartridge",
    sizeClassName: "h-[min(58vh,520px)] w-auto max-w-full",
    viewportClassName: "h-[min(58vh,520px)]",
  },
  "comic/comic-book": {
    assetPath: "/mediaCarriers/comic/pp.webp",
    detailBackgroundPath: "/mediaCarriers/comic/comic.webp",
    aspectRatioClassName: "aspect-[619/960]",
    compactViewportClassName: "aspect-[619/960] w-full max-w-[13rem]",
    coverAreaClassName: "left-[4.8%] top-[5.2%] h-[91.1%] w-[92.5%]",
    displayFontClassName: "media-carrier-font-comic",
    fontClassName: "media-carrier-font-comic",
    labelFontClassName: "media-carrier-font-comic",
    placeholderVariant: "dvd-label",
    ratingPanelVariant: "comic-card",
    renderKind: "packaged-cover",
    sizeClassName: "w-full max-w-[360px]",
    viewportClassName: "aspect-[619/960] w-full max-w-[360px]",
  },
  "game/nes": {
    detailBackgroundPath: "/mediaCarriers/game/game.webp",
    assetPath: "/mediaCarriers/game/nes/cartridge.webp",
    aspectRatioClassName: "aspect-[3/2]",
    coverAreaClassName: "left-[9.5%] top-[18.5%] h-[58.5%] w-[81%]",
    displayFontClassName: "media-carrier-font-nes",
    fontClassName: "media-carrier-font-nes",
    labelFontClassName: "media-carrier-font-nes",
    placeholderVariant: "eight-bit-label",
    ratingPanelVariant: "nes-hearts",
    renderKind: "cartridge",
  },
  "game/mobile": {
    detailBackgroundPath: "/mediaCarriers/game/game.webp",
    ratingPanelVariant: "smartphone",
    assetPath: "/mediaCarriers/game/mobile/phone.png",
    aspectRatioClassName: "aspect-[133/260]",
    compactSizeClassName: "h-[min(32vh,300px)] w-auto max-w-full",
    compactViewportClassName: "h-[min(32vh,300px)]",
    coverAreaClassName: "left-[7.8%] top-[3.2%] h-[93.6%] w-[84.8%]",
    placeholderVariant: "dvd-label",
    renderKind: "cartridge",
    sizeClassName: "h-[min(58vh,520px)] w-auto max-w-full",
    viewportClassName: "h-[min(58vh,520px)]",
  },
  "game/pc": {
    detailBackgroundPath: "/mediaCarriers/game/game.webp",
    assetPath: "/mediaCarriers/game/pc/dos/diskette.webp",
    aspectRatioClassName: "aspect-[1228/1281]",
    coverAreaClassName: "left-[12.6%] top-[35.3%] h-[54.2%] w-[75%]",
    displayFontClassName: "media-carrier-font-pc-dos",
    fontClassName: "media-carrier-font-pc-dos",
    labelFontClassName: "media-carrier-font-pc-dos",
    placeholderVariant: "dos-disk-label",
    ratingPanelVariant: "dos-terminal",
    renderKind: "cartridge",
    titleCursor: "_",
    titleTemplate: "C:\\{title}>",
  },
  "game/pc/win9x": {
    detailBackgroundPath: "/mediaCarriers/game/game.webp",
    assetPath: "/mediaCarriers/game/pc/win9x/jewel.webp",
    aspectRatioClassName: "aspect-[10/9]",
    coverAreaClassName: "left-[12.6%] top-[9.4%] h-[87.3%] w-[64.2%]",
    displayFontClassName: "media-carrier-font-pc-win9x",
    fontClassName: "media-carrier-font-pc-win9x",
    labelFontClassName: "media-carrier-font-pc-win9x",
    placeholderVariant: "win9x-jewel-label",
    ratingPanelVariant: "win9x-window",
    renderKind: "cartridge",
    titleIconHeight: 123,
    titleIconPath: "/mediaCarriers/game/pc/win9x/folder.webp",
    titleIconWidth: 160,
    titleTemplate: "C:\\{title}",
  },
  "game/pc/windvd": {
    detailBackgroundPath: "/mediaCarriers/game/game.webp",
    assetPath: "/mediaCarriers/game/pc/windvd/dvd.webp",
    aspectRatioClassName: "aspect-[3/4]",
    compactSizeClassName: "h-[min(28vh,260px)] w-auto max-w-full sm:h-[min(32vh,300px)]",
    compactViewportClassName: "h-[min(28vh,260px)] max-w-full sm:h-[min(32vh,300px)]",
    coverAreaClassName: "left-[2.4%] top-[13.2%] h-[84.5%] w-[95.1%]",
    displayFontClassName: "media-carrier-font-pc-windvd",
    fontClassName: "media-carrier-font-pc-windvd",
    labelFontClassName: "media-carrier-font-pc-windvd",
    placeholderVariant: "win9x-jewel-label",
    ratingPanelVariant: "windvd-aero",
    renderKind: "cartridge",
    sizeClassName: "h-[min(44vh,380px)] w-auto max-w-full sm:h-[min(58vh,520px)]",
    titleIconHeight: 124,
    titleIconPath: "/mediaCarriers/game/pc/windvd/folder.webp",
    titleIconWidth: 128,
    titleTemplate: "C ▸ {title}",
    viewportClassName: "h-[min(44vh,380px)] max-w-full sm:h-[min(58vh,520px)]",
  },
  "game/pc/steam": {
    detailBackgroundPath: "/mediaCarriers/game/game.webp",
    assetPath: "/mediaCarriers/game/pc/steam/steam.jpg",
    aspectRatioClassName: "aspect-[3/4]",
    bottomOverlayClassName: "h-auto",
    bottomOverlayPath: "/mediaCarriers/game/pc/steam/steam.jpg",
    compactSizeClassName: "h-[min(28vh,260px)] w-auto max-w-full sm:h-[min(32vh,300px)]",
    compactViewportClassName: "h-[min(28vh,260px)] max-w-full sm:h-[min(32vh,300px)]",
    coverAreaClassName: "inset-0",
    displayFontClassName: "media-carrier-font-pc-steam",
    fontClassName: "media-carrier-font-pc-steam",
    labelFontClassName: "media-carrier-font-pc-steam",
    placeholderVariant: "win9x-jewel-label",
    ratingPanelVariant: "steam-achievement",
    renderKind: "cover-overlay",
    sizeClassName: "h-[min(44vh,380px)] w-auto max-w-full sm:h-[min(58vh,520px)]",
    topGradientClassName: "h-[30%] bg-gradient-to-b from-black/56 via-black/20 to-transparent",
    topLogoClassName: "left-[2%] top-[2%] w-[17%]",
    topLogoPath: "/mediaCarriers/game/pc/steam/steam-logo.webp",
    viewportClassName: "h-[min(44vh,380px)] max-w-full sm:h-[min(58vh,520px)]",
  },
  "game/ps1": {
    detailBackgroundPath: "/mediaCarriers/game/game.webp",
    assetPath: "/mediaCarriers/game/ps1/jewel.webp",
    aspectRatioClassName: "aspect-[209/208]",
    coverAreaClassName: "left-[19.7%] top-[1.9%] h-[95%] w-[76.8%]",
    displayFontClassName: "media-carrier-font-ps1",
    fontClassName: "media-carrier-font-ps1",
    labelFontClassName: "media-carrier-font-ps1",
    placeholderVariant: "win9x-jewel-label",
    ratingPanelVariant: "standard",
    renderKind: "cartridge",
  },
  "game/sega": {
    detailBackgroundPath: "/mediaCarriers/game/game.webp",
    ratingPanelVariant: "standard",
    assetPath: "/mediaCarriers/game/sega/cartridge.webp",
    aspectRatioClassName: "aspect-[4/3]",
    coverAreaClassName: "left-[15.2%] top-[7.8%] h-[79.5%] w-[69.6%]",
    displayFontClassName: "media-carrier-font-sega",
    fontClassName: "media-carrier-font-sega",
    labelFontClassName: "media-carrier-font-sega",
    placeholderVariant: "sixteen-bit-label",
    renderKind: "cartridge",
  },
  "game/snes": {
    detailBackgroundPath: "/mediaCarriers/game/game.webp",
    ratingPanelVariant: "standard",
    assetPath: "/mediaCarriers/game/snes/cartridge.webp",
    aspectRatioClassName: "aspect-[4/3]",
    coverAreaClassName: "left-[14.6%] top-[4.5%] h-[41.5%] w-[70.8%]",
    displayFontClassName: "media-carrier-font-sega",
    fontClassName: "media-carrier-font-sega",
    labelFontClassName: "media-carrier-font-sega",
    placeholderVariant: "sixteen-bit-label",
    renderKind: "cartridge",
  },
  "film/vhs": {
    detailBackgroundPath: "/mediaCarriers/video/movie.jpg",
    assetPath: "/mediaCarriers/video/vhs/vhs.webp",
    aspectRatioClassName: "aspect-[993/1529]",
    coverAreaClassName: "left-[5.7%] top-[8.2%] h-[83.5%] w-[66%]",
    displayFontClassName: "media-carrier-font-vhs",
    fontClassName: "media-carrier-font-vhs",
    labelFontClassName: "media-carrier-font-vhs",
    placeholderVariant: "vhs-label",
    ratingPanelVariant: "vhs-poster",
    renderKind: "cartridge",
    compactSizeClassName: "h-[min(32vh,300px)] w-auto max-w-full",
    compactViewportClassName: "h-[min(32vh,300px)]",
    sizeClassName: "h-[min(58vh,520px)] w-auto max-w-full",
    viewportClassName: "h-[min(58vh,520px)]",
  },
  "film/dvd": {
    detailBackgroundPath: "/mediaCarriers/video/movie.jpg",
    assetPath: "/mediaCarriers/video/dvd/dvd.webp",
    aspectRatioClassName: "aspect-[357/490]",
    compactSizeClassName: "w-full max-w-[min(23vh,219px)]",
    compactViewportClassName: "aspect-[357/490] w-full max-w-[min(23vh,219px)]",
    coverAreaClassName: "left-[5.9%] top-[8.1%] h-[90.4%] w-[90.2%]",
    displayFontClassName: "media-carrier-font-film-dvd",
    fontClassName: "media-carrier-font-film-dvd",
    labelFontClassName: "media-carrier-font-film-dvd",
    placeholderVariant: "dvd-label",
    ratingPanelVariant: "dvd-menu",
    renderKind: "cartridge",
    sizeClassName: "w-full max-w-[min(42vh,379px)]",
    viewportClassName: "aspect-[357/490] w-full max-w-[min(42vh,379px)]",
  },
  "film/reel": {
    detailBackgroundPath: "/mediaCarriers/video/movie.jpg",
    assetPath: "/mediaCarriers/video/reel/reel.webp",
    aspectRatioClassName: "aspect-[1000/1040]",
    compactSizeClassName: "w-[min(100%,18rem)] max-w-full",
    compactViewportClassName: "w-[min(100%,18rem)] max-w-full",
    coverAreaClassName:
      "left-[1.7%] top-[0.5%] h-[78.7%] w-[82%] [clip-path:circle(50%)]",
    displayFontClassName: "media-carrier-font-film-reel",
    fontClassName: "media-carrier-font-film-reel",
    labelFontClassName: "media-carrier-font-film-reel-label",
    placeholderVariant: "reel-label",
    ratingPanelVariant: "film-strip",
    renderKind: "cartridge",
    sizeClassName: "w-[min(100%,22rem)] max-w-full lg:w-[min(100%,24rem)]",
    viewportClassName: "w-[min(100%,22rem)] max-w-full lg:w-[min(100%,24rem)]",
  },
  "film/streaming": {
    detailBackgroundPath: "/mediaCarriers/video/movie.jpg",
    assetPath: "",
    aspectRatioClassName: "aspect-[2/3]",
    compactSizeClassName: "h-[min(30vh,280px)] w-auto max-w-full sm:h-[min(34vh,320px)]",
    compactViewportClassName: "h-[min(30vh,280px)] max-w-full sm:h-[min(34vh,320px)]",
    coverAreaClassName: "inset-0",
    displayFontClassName: "media-carrier-font-streaming",
    fontClassName: "media-carrier-font-streaming",
    labelFontClassName: "media-carrier-font-streaming",
    placeholderVariant: "tv-screen-label",
    ratingPanelVariant: "streaming-card",
    renderKind: "streaming-cover",
    sizeClassName: "h-[min(48vh,420px)] w-auto max-w-full sm:h-[min(62vh,560px)]",
    streamingProgressLabel: "2 ч 15 мин",
    viewportClassName: "h-[min(48vh,420px)] max-w-full sm:h-[min(62vh,560px)]",
  },
  "series/tv": {
    detailBackgroundPath: "/mediaCarriers/video/series.webp",
    assetPath: "/mediaCarriers/video/tv/tv.webp",
    aspectRatioClassName: "aspect-[1033/910]",
    compactSizeClassName: "w-[min(100%,18rem)] max-w-full",
    compactViewportClassName: "w-[min(100%,18rem)] max-w-full",
    coverAreaClassName: "left-[9.2%] top-[10.7%] h-[63.8%] w-[81.9%]",
    displayFontClassName: "media-carrier-font-tv-guide",
    fontClassName: "media-carrier-font-tv-guide",
    labelFontClassName: "media-carrier-font-tv-guide",
    placeholderVariant: "tv-screen-label",
    ratingPanelVariant: "tv-guide",
    renderKind: "cartridge",
    sizeClassName: "w-[min(100%,31rem)] max-w-full lg:w-[min(100%,34rem)]",
    viewportClassName: "w-[min(100%,31rem)] max-w-full lg:w-[min(100%,34rem)]",
  },
  "series/modern-tv": {
    detailBackgroundPath: "/mediaCarriers/video/series.webp",
    assetPath: "/mediaCarriers/video/moderntv/tv.webp",
    aspectRatioClassName: "aspect-[820/713]",
    compactSizeClassName: "w-[min(100%,18rem)] max-w-full",
    compactViewportClassName: "w-[min(100%,18rem)] max-w-full",
    coverAreaClassName: "left-[7.3%] top-[7%] h-[68.7%] w-[85.3%]",
    displayFontClassName: "media-carrier-font-modern-tv",
    fontClassName: "media-carrier-font-modern-tv",
    labelFontClassName: "media-carrier-font-modern-tv",
    placeholderVariant: "tv-screen-label",
    ratingPanelVariant: "modern-tv-guide",
    renderKind: "cartridge",
    sizeClassName: "w-[min(100%,31rem)] max-w-full lg:w-[min(100%,34rem)]",
    viewportClassName: "w-[min(100%,31rem)] max-w-full lg:w-[min(100%,34rem)]",
  },
  "series/streaming": {
    detailBackgroundPath: "/mediaCarriers/video/series.webp",
    assetPath: "",
    aspectRatioClassName: "aspect-[2/3]",
    compactSizeClassName: "h-[min(30vh,280px)] w-auto max-w-full sm:h-[min(34vh,320px)]",
    compactViewportClassName: "h-[min(30vh,280px)] max-w-full sm:h-[min(34vh,320px)]",
    coverAreaClassName: "inset-0",
    displayFontClassName: "media-carrier-font-streaming",
    fontClassName: "media-carrier-font-streaming",
    labelFontClassName: "media-carrier-font-streaming",
    placeholderVariant: "tv-screen-label",
    ratingPanelVariant: "streaming-card",
    renderKind: "streaming-cover",
    sizeClassName: "h-[min(48vh,420px)] w-auto max-w-full sm:h-[min(62vh,560px)]",
    streamingProgressLabel: "Серия 3 из 8",
    streamingTopBadgeLabel: "Новый сезон",
    viewportClassName: "h-[min(48vh,420px)] max-w-full sm:h-[min(62vh,560px)]",
  },
};

function isFilmReelReleaseYear(releaseYear?: number | null) {
  return (
    releaseYear !== null &&
    releaseYear !== undefined &&
    releaseYear <= FILM_REEL_RELEASE_YEAR_TO
  );
}

function isFilmVhsReleaseYear(releaseYear?: number | null) {
  return (
    releaseYear !== null &&
    releaseYear !== undefined &&
    releaseYear >= FILM_VHS_RELEASE_YEAR_FROM &&
    releaseYear <= FILM_VHS_RELEASE_YEAR_TO
  );
}

function isFilmDvdReleaseYear(releaseYear?: number | null) {
  return (
    releaseYear !== null &&
    releaseYear !== undefined &&
    releaseYear >= FILM_DVD_RELEASE_YEAR_FROM &&
    releaseYear <= FILM_DVD_RELEASE_YEAR_TO
  );
}

function isFilmStreamingReleaseYear(releaseYear?: number | null) {
  return (
    releaseYear !== null &&
    releaseYear !== undefined &&
    releaseYear >= FILM_STREAMING_RELEASE_YEAR_FROM
  );
}

function isPcDosReleaseYear(releaseYear?: number | null) {
  return (
    releaseYear !== null &&
    releaseYear !== undefined &&
    releaseYear >= PC_DOS_RELEASE_YEAR_FROM &&
    releaseYear <= PC_DOS_RELEASE_YEAR_TO
  );
}

function isPcWin9xReleaseYear(releaseYear?: number | null) {
  return (
    releaseYear !== null &&
    releaseYear !== undefined &&
    releaseYear >= PC_WIN9X_RELEASE_YEAR_FROM &&
    releaseYear <= PC_WIN9X_RELEASE_YEAR_TO
  );
}

function isPcWinDvdReleaseYear(releaseYear?: number | null) {
  return (
    releaseYear !== null &&
    releaseYear !== undefined &&
    releaseYear >= PC_WINDVD_RELEASE_YEAR_FROM &&
    releaseYear <= PC_WINDVD_RELEASE_YEAR_TO
  );
}

function isPcSteamReleaseYear(releaseYear?: number | null) {
  return (
    releaseYear !== null &&
    releaseYear !== undefined &&
    releaseYear >= PC_STEAM_RELEASE_YEAR_FROM
  );
}

function isSeriesTvReleaseYear(releaseYear?: number | null) {
  return (
    releaseYear !== null &&
    releaseYear !== undefined &&
    releaseYear <= SERIES_TV_RELEASE_YEAR_TO
  );
}

function isSeriesModernTvReleaseYear(releaseYear?: number | null) {
  return (
    releaseYear !== null &&
    releaseYear !== undefined &&
    releaseYear >= SERIES_MODERN_TV_RELEASE_YEAR_FROM &&
    releaseYear <= SERIES_MODERN_TV_RELEASE_YEAR_TO
  );
}

function isSeriesStreamingReleaseYear(releaseYear?: number | null) {
  return (
    releaseYear !== null &&
    releaseYear !== undefined &&
    releaseYear >= SERIES_STREAMING_RELEASE_YEAR_FROM
  );
}

export function getMediaCarrierFrame(
  item: MediaCarrierFrameInput,
): MediaCarrierFrame | null {
  if (!item.mediaType) {
    return null;
  }

  if (item.mediaType === "film" && isFilmReelReleaseYear(item.releaseYear) && !item.mediaCarrierCode) {
    return MEDIA_CARRIER_FRAMES["film/reel"] ?? null;
  }

  if (item.mediaType === "film" && isFilmVhsReleaseYear(item.releaseYear) && !item.mediaCarrierCode) {
    return MEDIA_CARRIER_FRAMES["film/vhs"] ?? null;
  }

  if (item.mediaType === "film" && isFilmDvdReleaseYear(item.releaseYear) && !item.mediaCarrierCode) {
    return MEDIA_CARRIER_FRAMES["film/dvd"] ?? null;
  }

  if (item.mediaType === "film" && isFilmStreamingReleaseYear(item.releaseYear) && !item.mediaCarrierCode) {
    return MEDIA_CARRIER_FRAMES["film/streaming"] ?? null;
  }

  if (item.mediaType === "series" && isSeriesTvReleaseYear(item.releaseYear) && !item.mediaCarrierCode) {
    return MEDIA_CARRIER_FRAMES["series/tv"] ?? null;
  }

  if (item.mediaType === "series" && isSeriesModernTvReleaseYear(item.releaseYear) && !item.mediaCarrierCode) {
    return MEDIA_CARRIER_FRAMES["series/modern-tv"] ?? null;
  }

  if (item.mediaType === "series" && isSeriesStreamingReleaseYear(item.releaseYear) && !item.mediaCarrierCode) {
    return MEDIA_CARRIER_FRAMES["series/streaming"] ?? null;
  }

  if (item.mediaType === "comic" && !item.mediaCarrierCode) {
    return MEDIA_CARRIER_FRAMES["comic/comic-book"] ?? null;
  }

  if (item.mediaType === "book" && !item.mediaCarrierCode) {
    return MEDIA_CARRIER_FRAMES["book/book"] ?? null;
  }

  if (item.mediaType === "boardgame") {
    return MEDIA_CARRIER_FRAMES["boardgame/boardgame"] ?? null;
  }

  if (item.mediaType === "anime") {
    return MEDIA_CARRIER_FRAMES["anime/anime"] ?? null;
  }

  if (item.mediaType === "manga") {
    return MEDIA_CARRIER_FRAMES["manga/manga"] ?? null;
  }

  if (item.mediaType === "music") {
    return MEDIA_CARRIER_FRAMES["music/record"] ?? null;
  }

  if (item.mediaType === "roblox") {
    return MEDIA_CARRIER_FRAMES["roblox/roblox"] ?? null;
  }

  if (!item.mediaCarrierCode) {
    return null;
  }

  if (`${item.mediaType}/${item.mediaCarrierCode}` === "game/pc") {
    if (isPcDosReleaseYear(item.releaseYear)) {
      return MEDIA_CARRIER_FRAMES["game/pc"] ?? null;
    }

    if (isPcWin9xReleaseYear(item.releaseYear)) {
      return MEDIA_CARRIER_FRAMES["game/pc/win9x"] ?? null;
    }

    if (isPcWinDvdReleaseYear(item.releaseYear)) {
      return MEDIA_CARRIER_FRAMES["game/pc/windvd"] ?? null;
    }

    if (isPcSteamReleaseYear(item.releaseYear)) {
      return MEDIA_CARRIER_FRAMES["game/pc/steam"] ?? null;
    }

    return null;
  }

  return MEDIA_CARRIER_FRAMES[`${item.mediaType}/${item.mediaCarrierCode}`] ?? null;
}

export function formatMediaCarrierTitle(title: string, frame?: MediaCarrierFrame | null) {
  if (!frame?.titleTemplate) {
    return title;
  }

  return frame.titleTemplate.replaceAll("{title}", title);
}

export function getMediaCarrierDetailViewportClassName(frame: MediaCarrierFrame) {
  return `${frame.aspectRatioClassName} ${MEDIA_CARRIER_DETAIL_WIDTH_CLASS_NAME}`;
}

export function hasMediaCarrierFrame(item: MediaCarrierFrameInput) {
  return getMediaCarrierFrame(item) !== null;
}
