"use client";

import { SearchInput } from "@/components/ui/search-input";

import Image from "next/image";
import Link from "next/link";
import { ChevronDown, CircleHelp, Menu, Plus, Search, Shield, UserRound, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { AuthorLoginModal } from "@/app/author/login/author-login-modal";
import { useExternalInterface } from "@/components/external-interface/external-interface-layer";
import { QuizModal } from "@/components/quizzes/quiz-modal";
import { OPEN_QUIZ_MODAL_EVENT } from "@/components/quizzes/quiz-modal-event";
import { ArchiveTooltip } from "@/components/ui/archive-tooltip";
import { AuthorAvatarMenu } from "@/components/archive/author-avatar-menu";
import { NotificationBadge } from "@/components/ui/notification-badge";
import { ARCHIVE_AUTHOR_MEDIA_SUGGEST_EVENT } from "@/lib/media/suggestion-events";
import type { ActiveQuiz, QuizParticipantState } from "@/lib/quizzes/model";
import { AUTHOR_RATING_TONE_CLASS_NAMES } from "@/lib/ratings/tone";
import { useDemoProfile } from "@/lib/user-state/use-demo-profile";

export type PublicSiteHeaderProps = {
  adminNotificationCount: number;
  author: {
    id: number;
    incomingFriendRequestCount: number;
    collectionImportEnabled?: boolean;
    avatarObjectKey: string | null;
    name: string;
  } | null;
  controls?: ReactNode;
  hasTags?: boolean;
  showMediaSuggestion?: boolean;
  currentAdminUser: boolean;
  quiz?: {
    participant: QuizParticipantState | null;
    quiz: ActiveQuiz;
    unavailableMediaTypeNames: string[];
  } | null;
};

const BASE_MENU_ITEMS = [
  { href: "/archive", label: "Архив" },
  { href: "/feed", label: "Лента" },
  { href: "/reviews", label: "Рецензии" },
] as const;

const COLLECTIONS_MENU_ITEMS = [
  { href: "/collections", label: "Подборки" },
  { href: "/tier-lists", label: "Тир-листы" },
] as const;

const GUIDE_MENU_ITEMS = [
  { href: "/series", label: "Серии" },
  { href: "/genres", label: "Жанры" },
  { href: "/platforms", label: "Платформы" },
  { href: "/creators", label: "Создатели" },
] as const;

const QUIZZES_MENU_ITEM = { href: "/quizzes", label: "Квизы" } as const;

function NavMenu({ label, items, mobile = false, onNavigate }: { label: string; items: readonly { href: string; label: string }[]; mobile?: boolean; onNavigate?: () => void }) {
  return (
    <details
      className="group relative"
      onMouseEnter={(event) => {
        if (!mobile && window.matchMedia("(hover: hover) and (pointer: fine)").matches) event.currentTarget.open = true;
      }}
      onMouseLeave={(event) => {
        if (!mobile && window.matchMedia("(hover: hover) and (pointer: fine)").matches) event.currentTarget.open = false;
      }}
      onBlur={(event) => {
        // Safari can report no next focus target when a touch activates a link.
        // Keep the link visible until its click has had a chance to navigate.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          event.currentTarget.open = false;
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary className={`flex cursor-pointer list-none items-center gap-1 font-mono uppercase [&::-webkit-details-marker]:hidden ${mobile ? "rounded-md px-3 py-2 text-[13px] tracking-wide text-stone-100 hover:bg-white/10" : "text-[11px] tracking-[0.12em] text-stone-300 hover:text-white"}`}>
        {label}
        {mobile ? <ChevronDown aria-hidden="true" className="size-3 transition-transform group-open:rotate-180" /> : null}
      </summary>
      <div className={mobile ? "pl-3" : "absolute left-0 top-full z-50 min-w-44 pt-2"}>
        <div className={mobile ? "grid gap-1" : "grid gap-1 rounded-lg border border-stone-700 bg-stone-900 p-2 shadow-xl"}>
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={`rounded-md px-3 py-2 font-mono uppercase text-stone-100 hover:bg-white/10 ${mobile ? "text-[13px] tracking-wide" : "text-[11px] tracking-[0.12em]"}`}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </div>
    </details>
  );
}

function SeasonalEventLink({ desktop = false }: { desktop?: boolean }) {
  const [burst, setBurst] = useState(0);
  return (
    <span data-seasonal-event="new-year" className="hidden">
      <ArchiveTooltip label="Новогоднее событие" side="bottom" portal
        className={desktop ? "hidden shrink-0 lg:inline-flex" : "shrink-0"}>
        <a href="https://reality.gikoteka.top/" target="_blank" rel="noopener noreferrer"
          aria-label="Новогоднее событие (откроется в новой вкладке)"
          className="relative block size-9 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200"
          onClick={() => setBurst(value => value + 1)}>
          <span aria-hidden="true" data-ornament="" />
          {burst > 0 && <span key={burst} aria-hidden="true" data-gold-sparks="" />}
        </a>
      </ArchiveTooltip>
    </span>
  );
}

function MediaSuggestionButton({ className }: { className: string }) {
  const router = useRouter();
  const pathname = usePathname();
  return <ArchiveTooltip label="Добавить в архив" side="bottom" portal className={`shrink-0 ${className}`}><button
    type="button"
    aria-label="Добавить в архив"
    onClick={() => {
      if (pathname === "/archive") window.dispatchEvent(new CustomEvent(ARCHIVE_AUTHOR_MEDIA_SUGGEST_EVENT));
      else router.push("/archive?add=1");
    }}
    className={`grid size-9 shrink-0 place-items-center rounded-full border-2 border-[#d9c7a5] bg-stone-950 text-stone-50 shadow-[0_8px_16px_rgba(28,25,23,0.3)] transition-colors hover:bg-stone-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d9c7a5]`}
  ><Plus className="size-4" aria-hidden="true" /></button></ArchiveTooltip>;
}

export function PublicSiteHeader({
  adminNotificationCount,
  author,
  controls,
  showMediaSuggestion = Boolean(author),
  currentAdminUser,
  quiz = null,
  hasTags = false,
}: PublicSiteHeaderProps) {
  const router = useRouter();
  const { quizParticipant } = useExternalInterface();
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isQuizOpen, setIsQuizOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLElement>(null);
  const demoProfile = useDemoProfile();
  const isDemo = Boolean(!author && demoProfile && demoProfile.import.importedAt == null);
  const showAchievements = Boolean(author || isDemo);
  const MENU_ITEMS = [
    BASE_MENU_ITEMS[0],
    BASE_MENU_ITEMS[1],
    { href: null, label: "Подборки", items: COLLECTIONS_MENU_ITEMS } as const,
    BASE_MENU_ITEMS[2],
    ...(author ? [QUIZZES_MENU_ITEM] : []),
    ...(showAchievements ? [{ href: "/achievements", label: "Ачивки" } as const] : []),
    { href: null, label: "Путеводитель", items: [...GUIDE_MENU_ITEMS, ...(hasTags ? [{ href: "/tags", label: "Теги" }] : [])] } as const,
  ];
  const currentQuizParticipant = quizParticipant?.quizId === quiz?.quiz.id
    ? quizParticipant
    : quiz?.participant ?? null;

  useEffect(() => {
    const openQuizModal = () => setIsQuizOpen(true);
    window.addEventListener(OPEN_QUIZ_MODAL_EVENT, openQuizModal);
    return () => window.removeEventListener(OPEN_QUIZ_MODAL_EVENT, openQuizModal);
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (!menuButtonRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setIsMenuOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isMenuOpen]);

  return (
    <>
      <div className="public-site-header z-[70] w-full text-stone-100">
        <header className="relative mx-auto flex w-full max-w-[1480px] flex-col gap-2 lg:h-14 lg:flex-row lg:items-center lg:gap-4">
          <div className="flex h-14 items-center gap-2 lg:contents">
          <Link data-seasonal-anchor="logo" href="/" aria-label="Главная" className="flex shrink-0 items-center gap-2">
            <Image
              src="/site-logo.png"
              alt=""
              width={60}
              height={60}
              className="size-[60px] object-contain"
              priority
            />
            <span data-seasonal-brand="" className="font-mono text-[13px] font-semibold uppercase tracking-[0.16em] text-stone-100">
              Гикотека
            </span>
          </Link>

          <div className="ml-auto flex items-center gap-1.5 lg:hidden">
          <SeasonalEventLink />
          {showMediaSuggestion ? <MediaSuggestionButton className="grid" /> : null}

          <button
            ref={menuButtonRef}
            type="button"
            aria-label={isMenuOpen ? "Закрыть меню" : "Открыть меню"}
            aria-expanded={isMenuOpen}
            aria-controls="public-header-mobile-menu"
            className="grid size-9 shrink-0 place-items-center rounded-lg text-stone-100 hover:bg-white/10"
            onClick={() => setIsMenuOpen((open) => !open)}
          >
            {isMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          </div>

          <nav aria-label="Основная навигация" className="hidden items-center gap-1.5 lg:flex">
            {MENU_ITEMS.map((item, index) => (
              <Fragment key={item.label}>
                {index > 0 ? <span aria-hidden="true" className="size-0.5 shrink-0 rounded-full bg-stone-500" /> : null}
                {item.href === null ? (
                  <NavMenu label={item.label} items={item.items} />
                ) : (
                  <Link
                    href={item.href}
                    className="font-mono text-[11px] uppercase tracking-[0.12em] text-stone-300 transition-colors hover:text-white"
                  >
                    {item.label}
                  </Link>
                )}
              </Fragment>
            ))}
          </nav>

          {isDemo ? (
            <button
              type="button"
              onClick={() => setIsLoginOpen(true)}
              className="hidden min-w-0 max-w-[18rem] shrink items-start rounded-md border border-amber-200/35 bg-amber-950/35 px-2.5 py-1 text-left transition-colors hover:border-amber-100/50 hover:bg-amber-900/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200/50 lg:flex xl:max-w-[24rem]"
              aria-label="Демо-режим. Данные хранятся только на устройстве, авторизуйтесь чтобы не потерять их"
            >
              <span className="min-w-0">
                <span className="block font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-amber-100">
                  Демо-режим
                </span>
                <span className="mt-0.5 block text-[10px] leading-snug text-amber-50/85">
                  Данные хранятся только на устройстве, авторизуйтесь чтобы не потерять их
                </span>
              </span>
            </button>
          ) : null}
          </div>

          {isMenuOpen ? (
            <nav
              ref={menuRef}
              id="public-header-mobile-menu"
              aria-label="Мобильная навигация"
              className="absolute right-0 top-14 z-50 grid min-w-44 gap-1 rounded-lg border border-stone-700 bg-stone-900 p-2 shadow-xl lg:hidden"
            >
              {MENU_ITEMS.map((item) => item.href === null ? (
                <NavMenu key={item.label} label={item.label} items={item.items} mobile onNavigate={() => setIsMenuOpen(false)} />
              ) : (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setIsMenuOpen(false)}
                  className="rounded-md px-3 py-2 font-mono text-[13px] uppercase tracking-wide text-stone-100 hover:bg-white/10"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          ) : null}

          <div className="flex min-w-0 w-full items-center gap-1.5 lg:ml-auto lg:w-auto lg:flex-1 lg:justify-end">
            <SeasonalEventLink desktop />
            {showMediaSuggestion ? <MediaSuggestionButton className="hidden lg:grid" /> : null}
            {controls ? (
              <div className="min-w-0 flex-1 text-stone-950 lg:flex-none">{controls}</div>
            ) : (
              <form
                action="/archive"
                method="get"
                role="search"
                aria-label="Поиск по архиву"
                className="min-w-0 flex-1 lg:flex-none"
              >
                <label className="sr-only" htmlFor="public-header-search">
                  Поиск по архиву
                </label>
                <div className="relative w-full sm:w-56 lg:w-60">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute z-10 left-2 top-1/2 size-3.5 lg:left-2.5 -translate-y-1/2 text-stone-500"
                  />
                  <SearchInput bare
                    id="public-header-search"
                    name="q"
                    type="search"
                    autoComplete="off"
                    className="archive-control-surface h-9 w-full appearance-none rounded-lg border-0 pl-7 pr-3 lg:pl-8 text-[17px] placeholder-shown:pr-1 lg:text-[13px] text-stone-950 shadow-none outline-none placeholder:text-stone-500 focus:ring-2 focus:ring-stone-400/40"
                    placeholder="Поиск по архиву"
                  />
                </div>
              </form>
            )}

            {isDemo ? (
              <button
                type="button"
                onClick={() => setIsLoginOpen(true)}
                className="shrink-0 rounded-md border border-amber-200/35 bg-amber-950/35 px-2 py-1 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-amber-100 transition-colors hover:border-amber-100/50 hover:bg-amber-900/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200/50 lg:hidden"
                aria-label="Демо-режим. Данные хранятся только на устройстве, авторизуйтесь чтобы не потерять их"
                title="Данные хранятся только на устройстве, авторизуйтесь чтобы не потерять их"
              >
                Демо
              </button>
            ) : null}

            {author ? (
              <>
                {currentAdminUser ? (
                  <Link
                    href="/admin"
                    aria-label="Админка"
                    className="relative grid size-9 shrink-0 place-items-center rounded-full border border-stone-200 bg-white text-stone-700 transition-colors hover:bg-stone-200 hover:text-stone-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-300"
                  >
                    <Shield className="size-4" aria-hidden="true" />
                    <NotificationBadge
                      count={adminNotificationCount}
                      className="absolute -right-2 -top-2 min-w-4 px-1 text-[9px] leading-4"
                    />
                  </Link>
                ) : null}
                {author ? (
                  <button
                    type="button"
                    aria-label="Открыть текущий квиз"
                    className={`grid size-9 shrink-0 cursor-pointer place-items-center rounded-full border transition-colors hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${AUTHOR_RATING_TONE_CLASS_NAMES.good}`}
                    onClick={() => setIsQuizOpen(true)}
                  >
                    <CircleHelp className="size-5" aria-hidden="true" />
                  </button>
                ) : null}
                <AuthorAvatarMenu author={author} />
              </>
            ) : (
              <button
                type="button"
                aria-label="Войти"
                className="grid size-9 shrink-0 place-items-center rounded-full border border-stone-200 bg-white text-stone-700 transition-colors hover:bg-stone-200 hover:text-stone-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-300"
                onClick={() => setIsLoginOpen(true)}
              >
                <UserRound className="size-5" aria-hidden="true" />
              </button>
            )}
          </div>
        </header>

      </div>

      {isLoginOpen
        ? createPortal(
            <AuthorLoginModal
              onClose={() => setIsLoginOpen(false)}
              onSuccess={() => {
                setIsLoginOpen(false);
                router.refresh();
              }}
            />,
            document.body,
          )
        : null}
      {isQuizOpen ? (
        <QuizModal
          onClose={() => setIsQuizOpen(false)}
          participant={currentQuizParticipant}
          quiz={quiz?.quiz ?? null}
          unavailableMediaTypeNames={quiz?.unavailableMediaTypeNames ?? []}
        />
      ) : null}
    </>
  );
}
