import Link from "next/link";

import { Avatar } from "@/components/ui/avatar";
import { AuthorScoreBadge } from "@/components/author-score-badge";

export function FriendRatings({ friends, variant = "ratings" }: {
  variant?: "ratings" | "wanted";
  friends: readonly { id: number; name: string; avatarObjectKey: string | null; score?: number }[];
}) {
  if (!friends.length) return null;

  const label = variant === "ratings" ? "Оценки друзей" : "В желаемом у друзей";

  return <section aria-label={label} className="mt-4 flex w-full min-w-0 max-w-[584px] flex-wrap items-center gap-1.5 text-sm text-stone-700">
    <h3 className="mr-1 flex items-center self-center font-semibold leading-5">{label}:</h3>
    {friends.map(friend => (
      <Link key={friend.id} href={`/users/${friend.id}`}
        className="inline-flex min-h-7 max-w-full min-w-0 items-center gap-1.5 rounded-full border border-stone-300/70 bg-stone-50/80 py-1 pr-2 pl-1 text-xs font-medium leading-5 text-stone-700 transition-colors hover:border-stone-400 hover:bg-white hover:text-stone-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-700">
        <span aria-hidden="true" className="flex shrink-0 items-center"><Avatar name={friend.name} objectKey={friend.avatarObjectKey} className="size-6 text-[11px]" /></span>
        <span className="min-w-0 self-center wrap-anywhere leading-5">{friend.name}</span>
        {variant === "ratings" ? <AuthorScoreBadge score={friend.score ?? null} size="compact" /> : null}
      </Link>
    ))}
  </section>;
}
