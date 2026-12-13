import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import type { SeasonalSkinId } from "@/lib/seasonal-skins/model";

export const seasonalSkinRegistry = {
  "new-year": lazy(() => import("./new-year")),
} satisfies Record<SeasonalSkinId, LazyExoticComponent<ComponentType>>;
