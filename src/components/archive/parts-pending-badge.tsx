"use client";

import { Cloud } from "lucide-react";
import { ArchiveTooltip } from "@/components/ui/archive-tooltip";
import { RATING_PILL_SHADOW_CLASS_NAME, RATING_PILL_TONE_CLASS_NAMES } from "@/lib/ratings/tone";

export function PartsPendingBadge() {
  return <ArchiveTooltip label="В обработке" portal>
    <span tabIndex={0} aria-label="В обработке"
      className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full backdrop-blur-[1px] sm:size-8 ${RATING_PILL_SHADOW_CLASS_NAME} ${RATING_PILL_TONE_CLASS_NAMES.empty}`}>
      <Cloud aria-hidden="true" className="size-4" />
    </span>
  </ArchiveTooltip>;
}
