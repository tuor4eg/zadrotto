import { Avatar } from "@/components/ui/avatar";
import { AuthorScoreBadge } from "@/components/author-score-badge";
import Link from "next/link";
import { BookPlus, FolderOpen, Heart, Layers, ListOrdered, PenLine, Star, Trophy } from "lucide-react";
import type { FeedItem } from "@/lib/feed/model";
import { getFeedEventText } from "./presentation";
import { getAuthorWantedHref } from "@/lib/authors/wanted";

const eventIcons = {
  media: BookPlus,
  series: Layers,
  review: PenLine,
  collection: FolderOpen,
  rating: Star,
  wanted: Heart,
  achievement: Trophy,
  "tier-list": ListOrdered,
} satisfies Record<FeedItem["kind"], typeof Star>;

export function FeedEventDescription({ item, currentAuthorId }: { item: FeedItem; currentAuthorId?: number }) {
  const { actorName, suffix } = getFeedEventText(item);
  const Icon = eventIcons[item.kind];
  const action = suffix.trimStart();
  const actionText = action.charAt(0).toLocaleUpperCase("ru-RU") + action.slice(1);
  const actor = actorName ? (
    <>
      <span aria-hidden="true"><Avatar name={actorName} objectKey={item.actorAvatarObjectKey} className="size-5 text-[10px]" /></span>
      <span className="min-w-0 truncate" title={actorName}>{actorName}</span>
    </>
  ) : null;

  return <>
    {actor ? (
      <span className="mb-0.5 flex min-w-0 items-center gap-1.5 font-semibold">
        {item.actorId
          ? <Link href={`/users/${item.actorId}`} className="inline-flex min-w-0 items-center gap-1.5 underline decoration-stone-400 underline-offset-4 hover:text-stone-950">{actor}</Link>
          : actor}
      </span>
    ) : null}
    <span className="relative block pl-[26px]">
      <Icon aria-hidden="true" className="absolute top-0 left-0 size-5 text-stone-600" />
      {item.kind === "wanted" && item.actorId ? <>
        {actionText.slice(0, -"желаемое".length)}
        <Link href={getAuthorWantedHref(item.actorId, item.actorId === currentAuthorId)} className="underline decoration-stone-400 underline-offset-4 hover:text-stone-950">желаемое</Link>
      </> : actionText}
      {item.kind === "rating" ? <> <span className="inline-flex align-middle"><AuthorScoreBadge score={item.score} size="compact" /></span></> : null}
    </span>
  </>;
}
