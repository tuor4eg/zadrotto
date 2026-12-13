"use client";

import { ExternalLink } from "lucide-react";
import { useState } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { isSkinId, SKIN_NAMES } from "@/lib/seasonal-skins/model";

export function SkinSelect({ initialId }: { initialId: string | null }) {
  const [skinId, setSkinId] = useState<string>(isSkinId(initialId) ? initialId : "");

  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid grow gap-2 text-sm font-medium">
        Оформление
        <Select name="skinId" value={skinId} onChange={(event) => setSkinId(event.target.value)}>
          <option value="">Не выбрано</option>
          {Object.entries(SKIN_NAMES).map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </Select>
      </label>
      {isSkinId(skinId) && (
        <a
          className={buttonVariants({ variant: "outline" })}
          href={`/#seasonal-preview=${skinId}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Предпросмотр <ExternalLink aria-hidden />
        </a>
      )}
    </div>
  );
}
