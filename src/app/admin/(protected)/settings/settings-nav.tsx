"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Archive, Download, Library, Layers3, Bell, CircleHelp, Palette, ShieldCheck, Trophy, Users } from "lucide-react";

import { cn } from "@/lib/common/utils";

const SETTINGS_NAV_ITEMS = [
  {
    href: "/admin/settings/general",
    label: "Общие",
    icon: Archive,
  },
  { href: "/admin/settings/seasonal-skins", label: "Сезонное оформление", icon: Palette },
  { href: "/admin/settings/consent", label: "Персональные данные", icon: ShieldCheck },
  {
    href: "/admin/settings/administrator",
    label: "Администратор",
    icon: ShieldCheck,
  },
  {
    href: "/admin/settings/authors",
    label: "Авторы",
    icon: Users,
  },
  {
    href: "/admin/settings/achievements",
    label: "Ачивки",
    icon: Trophy,
  },
  {
    href: "/admin/settings/collections",
    label: "Подборки",
    icon: Library,
  },
  {
    href: "/admin/settings/quizzes",
    label: "Квизы",
    icon: CircleHelp,
  },
  { href: "/admin/settings/tier-lists", label: "Тир-листы", icon: Layers3 },
  { href: "/admin/settings/collection-imports", label: "Импорт коллекций", icon: Download },
  {
    href: "/admin/settings/notifications",
    label: "Уведомления",
    icon: Bell,
  },
] as const;

export function SettingsNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Разделы настроек"
      className="flex gap-2 overflow-x-auto rounded-md border border-stone-200 bg-white p-2 lg:grid lg:overflow-visible"
    >
      {SETTINGS_NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-sm px-3 py-2 text-sm font-medium transition-colors",
              isActive
                ? "bg-stone-950 text-white"
                : "text-stone-600 hover:bg-stone-100 hover:text-stone-950",
            )}
          >
            <Icon className="size-4 shrink-0" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
