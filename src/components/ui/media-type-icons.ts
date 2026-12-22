import { BookOpen, Clapperboard, Code2, Dices, Gamepad2, Tv, type LucideIcon } from "lucide-react";

export const MEDIA_TYPE_ICONS: Record<string, LucideIcon> = {
  anime: Tv,
  boardgame: Dices,
  book: BookOpen,
  comic: BookOpen,
  film: Clapperboard,
  game: Gamepad2,
  manga: BookOpen,
  roblox: Code2,
  series: Tv,
};
