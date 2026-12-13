export function usesPublicSiteShell(pathname: string) {
  return ![
    "/admin",
    "/author",
  ].some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
