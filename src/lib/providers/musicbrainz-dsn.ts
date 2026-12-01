export function parseMusicBrainzDsn(dsn: string) {
  try {
    const url = new URL(dsn);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !url.hostname || !url.username || !url.pathname.startsWith("/") || url.hash
    ) {
      return null;
    }

    const database = decodeURIComponent(url.pathname.slice(1));
    const user = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!database || /[\s,/%\\]/.test(host) || [database, user, password].some((value) => value.includes("\0"))) {
      return null;
    }

    const sslMode = url.searchParams.get("sslmode");
    if (
      [...url.searchParams.keys()].some((key) => key !== "sslmode") ||
      url.searchParams.getAll("sslmode").length > 1 ||
      (sslMode !== null && sslMode !== "disable" && sslMode !== "require" && sslMode !== "verify-full")
    ) {
      return null;
    }

    return {
      host,
      port: url.port ? Number(url.port) : 5432,
      database,
      user,
      password,
      ssl: sslMode === null || sslMode === "disable" ? false : sslMode,
    } as const;
  } catch {
    return null;
  }
}
