import { Fragment } from "react";
import { MediaItemCreatorLinks } from "./media-item-creator-links";
import type { EntryRoleCreatorLink } from "@/db/queries/creators";
import type { MusicCreatorWork } from "@/db/queries/music-creator-work";

const MUSIC_WORK = [
  ["vocals", "вокал"], ["lead-vocals", "ведущий вокал"], ["backing-vocals", "бэк-вокал"],
  ["guitar", "гитара"], ["bass", "бас"], ["drums", "ударные"], ["keyboards", "клавишные"],
] as const;

const MUSIC_WORK_CREATOR_ROLES = [
  ["composer", "Композиторы"],
  ["lyricist", "Авторы текста"],
  ["librettist", "Либреттисты"],
  ["music_writer", "Авторы музыки и текста"],
  ["musician", "Исполнители"],
] as const;

export function MusicCreatorDetailsFacts({ creators = [], creatorWork = [], isMusicWork = false, separatorBefore = false }: {
  creators?: readonly EntryRoleCreatorLink[];
  creatorWork?: readonly MusicCreatorWork[];
  isMusicWork?: boolean;
  separatorBefore?: boolean;
}) {
  if (isMusicWork) {
    const sections = MUSIC_WORK_CREATOR_ROLES.map(([role, label]) => ({
      role, label, creators: creators.filter(creator => creator.roleCode === role),
    })).filter(section => section.creators.length > 0);
    return <>{sections.map((section, index) => <Fragment key={section.role}>
      {separatorBefore || index > 0 ? <span className="mx-1.5" aria-hidden="true">•</span> : null}
      <span className="break-words"><span className="text-stone-500">{section.label}: </span>
        <MediaItemCreatorLinks creators={section.creators} mediaType="music" />
      </span>
    </Fragment>)}</>;
  }

  const verified = creatorWork.flatMap(row => {
    const creator = creators.find(value => value.id === row.creatorId && value.roleCode === "musician");
    const beginYears = (row.periods ?? []).flatMap(period => period.beginYear == null ? [] : [period.beginYear]);
    const firstYear = beginYears.length ? Math.min(...beginYears) : Infinity;
    return creator ? [{ ...row, creator, firstYear }] : [];
  });
  verified.sort((a, b) => a.firstYear === b.firstYear ? 0 : a.firstYear < b.firstYear ? -1 : 1);
  const sections = [
    { primary: true, label: "Исполнитель" },
    { primary: false, label: "Участники" },
  ].map(section => {
    const groups = new Map<string, EntryRoleCreatorLink[]>();
    for (const row of verified.filter(value => value.primary === section.primary)) {
      const work = MUSIC_WORK.filter(([code]) => row.work.includes(code)).map(([, text]) => text).join(", ");
      const years = [...new Set((row.periods ?? []).map(period => {
        if (period.beginYear && period.endYear) return period.beginYear === period.endYear
          ? String(period.beginYear) : `${period.beginYear}–${period.endYear}`;
        if (period.beginYear) return `с ${period.beginYear}`;
        return period.endYear ? `до ${period.endYear}` : "";
      }).filter(Boolean))].join(", ");
      const label = [work, years].filter(Boolean).join("; ");
      const group = groups.get(label) ?? [];
      group.push(row.creator);
      groups.set(label, group);
    }
    return { ...section, groups: [...groups] };
  }).filter(section => section.groups.length);
  return <>{sections.map((section, index) => <Fragment key={section.label}>
    {separatorBefore || index > 0 ? <span className="mx-1.5" aria-hidden="true">•</span> : null}
    <span className="break-words"><span className="text-stone-500">{section.label}: </span>
      {section.groups.map(([label, group], groupIndex) => <Fragment key={label}>
        {groupIndex > 0 ? ", " : null}<MediaItemCreatorLinks creators={group} mediaType="music" />{label ? ` (${label})` : null}
      </Fragment>)}
    </span>
  </Fragment>)}</>;
}
