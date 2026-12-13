import { buildPublicPageMetadata } from "@/lib/seo/metadata";
import Image from "next/image";

import { PublicSiteHeader } from "@/components/archive/public-site-header";
import { getPublicSiteHeaderState } from "@/lib/archive/public-site-header";

export const metadata = buildPublicPageMetadata("/about", "О проекте", "О культурном архиве Гикотеки, его источниках данных, лицензии и использовании ИИ.");

const DATA_PROVIDERS = [
  ["BoardGameGeek", "https://boardgamegeek.com/"],
  ["TMDB", "https://www.themoviedb.org/"],
  ["Comic Vine", "https://comicvine.gamespot.com/"],
  ["Open Library", "https://openlibrary.org/"],
  ["Google Books", "https://books.google.com/"],
  ["FantLab", "https://fantlab.ru/"],
  ["IGDB", "https://www.igdb.com/"],
  ["RAWG", "https://rawg.io/"],
  ["Jikan", "https://jikan.moe/"],
  ["AniList", "https://anilist.co/"],
  ["Roblox", "https://www.roblox.com/"],
  ["MangaUpdates", "https://www.mangaupdates.com/"],
  ["MusicBrainz", "https://musicbrainz.org/"],
  ["Fanart.tv", "https://fanart.tv/"],
] as const;

const externalLinkClassName =
  "font-medium text-red-950 underline decoration-stone-400 underline-offset-4 hover:decoration-red-950";

export default async function AboutPage() {
  const headerState = await getPublicSiteHeaderState();

  return (
    <main className="archive-page min-h-screen px-3 pb-3 pt-3 text-stone-950 sm:px-5 sm:pb-5 lg:px-7 lg:pb-7">
      <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-3">
        <PublicSiteHeader {...headerState.headerProps} />
        <div className="flex w-full flex-col gap-3">

        <article className="archive-paper archive-panel p-5 sm:p-7" data-seasonal-surface="about">
          <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-7">
            <div>
              <h1 className="font-serif text-4xl leading-none sm:text-5xl">О проекте</h1>
              <div className="mt-6 space-y-4 text-base leading-7 text-stone-700">
                <p>
                  «Гикотека» — это личный архив игр, фильмов, книг, комиксов,
                  сериалов и других культурных находок. Здесь записи собираются не ради полноты
                  каталога, а чтобы не потерять впечатления, связи и случайные маршруты между ними.
                  Сейчас проект больше похож на живую картотеку: в ней есть факты, оценки, заметки,
                  темы, подборки и серии. Со временем из этой базы могут вырасти эссе и тематические выпуски. Важны не только громкие произведения, но и вещи,
                  которые однажды попались в нужный момент и остались в памяти. Поэтому архив хранит
                  факты, а редакционные материалы смогут доставать из них истории. Проект развивается как
                  ранний эксперимент, так что его форма ещё может меняться.
                </p>
              </div>
            </div>
            <Image
              alt=""
              className="h-auto w-40 justify-self-center sm:w-48 sm:justify-self-end"
              height={462}
              src="/mascot/deadz.webp"
              unoptimized
              width={294}
            />
          </div>
        </article>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="about">
          <h2 className="font-serif text-2xl">Источники данных и обложек</h2>
          <p className="mt-3 text-sm leading-6 text-stone-600">
            Для поиска метаданных и изображений проект обращается к следующим сервисам:
          </p>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            {DATA_PROVIDERS.map(([name, href]) => (
              <li key={name}>
                <a className={externalLinkClassName} href={href} rel="noreferrer" target="_blank">
                  {name}
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-5 border-t border-stone-300/80 pt-5">
            <a
              aria-label="Официальный сайт TMDB"
              className="inline-block"
              href="https://www.themoviedb.org/"
              rel="noreferrer"
              target="_blank"
            >
              <Image
                alt="TMDB"
                className="h-9 w-auto max-w-full"
                height={36}
                src="/tmdb-logo.svg"
                width={273}
              />
            </a>
            <p className="mt-3 font-mono text-xs leading-5 text-stone-600">
              This product uses the TMDB API but is not endorsed or certified by TMDB.
            </p>
          </div>
          <p className="mt-5 text-sm leading-6 text-stone-600">
            Права на обложки, изображения и связанные материалы принадлежат их правообладателям.
          </p>
        </section>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="about">
          <h2 className="font-serif text-2xl">ИИ-инструменты</h2>
          <p className="mt-3 text-sm leading-6 text-stone-600">
            Проект может использовать{" "}
            <a
              className={externalLinkClassName}
              href="https://openrouter.ai/"
              rel="noreferrer"
              target="_blank"
            >
              OpenRouter
            </a>{" "}
            и{" "}
            <a
              className={externalLinkClassName}
              href="https://www.deepseek.com/"
              rel="noreferrer"
              target="_blank"
            >
              DeepSeek
            </a>{" "}
            как вспомогательные инструменты для отдельных операций с картотекой. Результат ИИ
            не считается источником истины и проверяется человеком перед использованием.
          </p>
          <p className="mt-3 text-sm leading-6 text-stone-600">
            Все изображения созданы с помощью нейросетей. Если когда-нибудь в нашей команде появится настоящий мясной художник, то он, конечно, сделает с душой. Но пока бездушная железяка тоже справляется.
          </p>
        </section>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="about">
          <h2 className="font-serif text-2xl">Данные пользователей</h2>
          <div className="mt-3 space-y-3 text-sm leading-6 text-stone-600">
            <p>Гикотека — некоммерческий проект. Мы не продаём пользовательские данные и не используем их для рекламных рассылок.</p>
            <p>Для работы аккаунтов сохраняются сведения, необходимые для авторизации, восстановления доступа и использования возможностей сайта. Это могут быть адрес электронной почты, имя пользователя, настройки профиля и идентификаторы подключённых сервисов авторизации.</p>
            <p>Оценки, рецензии, коллекции и другие действия сохраняются в рамках пользовательского профиля. Часть этой информации доступна другим посетителям.</p>
            <p>Сайт использует технические cookies для авторизации и работы отдельных функций. Технические журналы сервера могут содержать IP-адреса посетителей.</p>
            <p>По вопросам хранения, исправления или удаления своих данных можно обратиться через раздел «Помощь».</p>
          </div>
        </section>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="about">
          <h2 className="font-serif text-2xl">Лицензия</h2>
          <p className="mt-3 text-sm leading-6 text-stone-600">
            Исходный код проекта опубликован на{" "}
            <a
              className={externalLinkClassName}
              href="https://github.com/tuor4eg/zadrotto"
              rel="noreferrer"
              target="_blank"
            >
              GitHub
            </a>{" "}
            по лицензии{" "}
            <a
              className={externalLinkClassName}
              href="https://github.com/tuor4eg/zadrotto/blob/main/LICENSE"
              rel="noreferrer"
              target="_blank"
            >
              GNU GPLv3
            </a>. Эта лицензия относится к исходному коду проекта и не распространяется на сторонние
            обложки, изображения, метаданные и другие материалы их правообладателей.
          </p>
        </section>
        </div>
      </div>
    </main>
  );
}
