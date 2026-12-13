import Link from "next/link";
import { X } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";

export function ArchiveWantedAuthorContext({ profile, clearHref, isSelf = false }: {
  profile: { id: number; name: string; avatarObjectKey: string | null };
  clearHref: string;
  isSelf?: boolean;
}) {
  return <section aria-label={isSelf ? "Моё желаемое" : `Желаемое пользователя ${profile.name}`} className="archive-paper archive-panel flex min-w-0 items-center gap-3 border-amber-300/70 bg-amber-100/75 px-4 py-2.5 text-sm shadow-md" data-seasonal-surface="archive-wanted-author-context">
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <Link href={`/users/${profile.id}`} aria-label={`Открыть профиль ${profile.name}`} className="shrink-0 rounded-full">
        <Avatar className="size-9 text-xs" name={profile.name} objectKey={profile.avatarObjectKey} />
      </Link>
      <span className="truncate font-semibold text-stone-900">
        {isSelf ? "Моё желаемое: " : "Желаемое: "}
        <Link href={`/users/${profile.id}`} className="underline decoration-stone-400 underline-offset-4 hover:text-red-950">{profile.name}</Link>
      </span>
    </div>
    <Link href={clearHref} aria-label="Сбросить желаемое пользователя" className="grid size-9 shrink-0 place-items-center rounded-md text-stone-500 hover:bg-stone-200/70 hover:text-stone-950"><X className="size-4" /></Link>
  </section>;
}
