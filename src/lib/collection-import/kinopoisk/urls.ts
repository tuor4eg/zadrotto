export const KINOPOISK_ORIGIN = "https://www.kinopoisk.ru";

export function parseKinopoiskProfileAlias(input: string) {
  const url = parseUrl(input.trim());
  if (!url || !isKinopoiskUrl(url)) return undefined;
  const alias = /^\/user\/([a-z0-9_-]+)(?:\/votes)?\/?$/i.exec(url.pathname)?.[1];
  return alias && !/^\d+$/.test(alias) ? alias : undefined;
}

export function isKinopoiskUrl(url: URL) {
  return [KINOPOISK_ORIGIN, "https://kinopoisk.ru"].includes(url.origin)
    && !url.username && !url.password;
}

export function parseCanonicalVotesRedirect(location: string, from: URL) {
  const url = parseUrl(location, from);
  if (!url || !isKinopoiskUrl(url)) return undefined;
  return /^\/user\/([1-9]\d{0,19})\/votes\/?$/.exec(url.pathname)?.[1];
}

export function parseUrl(value: string, base?: string | URL) {
  try {
    return new URL(value, base);
  } catch {
    return undefined;
  }
}
