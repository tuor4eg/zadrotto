export const MY_WANTED_HREF = "/archive?mine=wanted";

export function getAuthorWantedHref(authorId: number, isSelf: boolean) {
  return isSelf ? MY_WANTED_HREF : `/archive?wantedBy=${authorId}`;
}
