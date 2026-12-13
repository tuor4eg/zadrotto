import { buildPublicPageMetadata } from "@/lib/seo/metadata";
import Image from "next/image";
import Link from "next/link";

import { PublicSiteHeader } from "@/components/archive/public-site-header";
import { getPublicSiteHeaderState } from "@/lib/archive/public-site-header";

export const metadata = buildPublicPageMetadata("/help", "Помощь", "Ответы о поиске произведений, оценках, рецензиях и пополнении личного архива в Гикотеке.");

const linkClassName =
  "font-medium text-red-950 underline decoration-stone-400 underline-offset-4 hover:decoration-red-950";

export default async function HelpPage() {
  const headerState = await getPublicSiteHeaderState();

  return (
    <main className="archive-page min-h-screen px-3 pb-3 pt-3 text-stone-950 sm:px-5 sm:pb-5 lg:px-7 lg:pb-7">
      <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-3">
        <PublicSiteHeader {...headerState.headerProps} />
        <div className="flex w-full flex-col gap-3">

        <article className="archive-paper archive-panel p-5 sm:p-7" data-seasonal-surface="help">
          <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-7">
            <div>
              <h1 className="font-serif text-4xl leading-none sm:text-5xl">Помощь</h1>
              <p className="mt-6 text-base leading-7 text-stone-700">
                Архив устроен довольно просто, но некоторые кнопки умеют прятаться с достоинством
                опытного шпиона. Ниже — короткие ответы о том, где искать записи, как делиться
                впечатлениями и куда исчезает предложение после публикации.
              </p>
            </div>
            <Image
              alt=""
              className="h-auto w-40 justify-self-center sm:w-48 sm:justify-self-end"
              height={560}
              src="/mascot/deadz_faq.webp"
              style={{ transform: "scaleX(-1)" }}
              unoptimized
              width={420}
            />
          </div>
        </article>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="help">
          <h2 className="font-serif text-2xl">Что здесь можно делать без аккаунта?</h2>
          <div className="mt-3 space-y-3 text-sm leading-6 text-stone-600">
            <p>
              Смотреть архив, искать записи, изучать серии, читать рецензии и сравнивать оценки.
              Для спокойного культурного любопытства регистрация не требуется.
            </p>
            <p>
              В деморежиме можно также ставить оценки и добавлять записи в личные списки — эти
              данные сохраняются локально на устройстве. Аккаунт автора понадобится, чтобы писать
              рецензии, предлагать новые записи и пользоваться личными данными на разных устройствах.
            </p>
          </div>
        </section>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="help">
          <h2 className="font-serif text-2xl">Как войти в аккаунт автора?</h2>
          <div className="mt-3 space-y-3 text-sm leading-6 text-stone-600">
            <p>
              Нажмите кнопку входа в правой части шапки. После входа там появится аватар,
              ведущий в личный кабинет.
            </p>
            <p>
              В кабинете находятся статистика, предложения, профиль, друзья и настройки интересов.
              Свои тексты и их статусы можно найти в разделе «Рецензии» в режиме «Мои».
            </p>
          </div>
        </section>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="help">
          <h2 className="font-serif text-2xl">Как найти нужную запись?</h2>
          <div className="mt-3 space-y-3 text-sm leading-6 text-stone-600">
            <p>
              Откройте{" "}
              <Link className={linkClassName} href="/archive">
                архив
              </Link>{" "}
              и введите название в строку поиска. Результаты можно отфильтровать по типу медиа,
              году и личному статусу, а затем отсортировать по названию, дате добавления или
              оценкам.
            </p>
            <p>
              Если поиск ничего не нашёл, проверьте другое написание или оригинальное название.
              Возможно, запись действительно отсутствует — либо просто решила представиться
              по-японски.
            </p>
          </div>
        </section>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="help">
          <h2 className="font-serif text-2xl">Как поставить оценку или отложить запись на потом?</h2>
          <div className="mt-3 space-y-3 text-sm leading-6 text-stone-600">
            <p>
              Нажмите на область оценки на карточке или в правом превью архива. Окно оценки также
              можно открыть на странице записи. Там можно поставить целую оценку от 1 до 10 и
              указать дату или год знакомства с произведением.
            </p>
            <p>
              Если оценивать пока рано, запись можно отправить в «Желаемое».
              Этот список доступен через фильтры архива как в деморежиме, так и
              после входа.
            </p>
          </div>
        </section>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="help">
          <h2 className="font-serif text-2xl">Как добавить то, чего ещё нет в архиве?</h2>
          <div className="mt-3 space-y-3 text-sm leading-6 text-stone-600">
            <p>
              После входа откройте{" "}
              <Link className={linkClassName} href="/archive">
                архив
              </Link>{" "}
              и нажмите круглую кнопку «+» в левом нижнем углу. Откроется форма предложения, не
              заставляя вас покидать каталог и отправляться в путешествие по настройкам.
            </p>
            <p>
              Сначала выберите тип медиа и попробуйте найти произведение в подключённых публичных
              базах — большую часть полей архив заполнит сам. Если базы ничего не нашли, запись
              можно заполнить вручную.
            </p>
            <p>
              Черновик разрешается сохранить и продолжить позже, а готовую запись — отправить на
              проверку или сразу опубликовать, если это позволяет профиль доступа.
            </p>
            <p>
              Есть и второй путь: личный кабинет → «Предложения» → «Записи» → «Добавить». Он ведёт
              к той же задаче и пригодится, если вы уже разбираете свои черновики и не хотите
              возвращаться в архив ради одной кнопки.
            </p>
          </div>
        </section>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="help">
          <h2 className="font-serif text-2xl">Куда исчезло моё предложение?</h2>
          <div className="mt-3 space-y-3 text-sm leading-6 text-stone-600">
            <p>
              Пока запись остаётся черновиком или ждёт проверки, она видна в разделе
              «Предложения» → «Записи». После публикации она переезжает в общий архив и исчезает
              из списка предложений.
            </p>
            <p>
              Это не баг и не архивный полтергейст: опубликованная запись становится общей частью
              картотеки. Фактические данные после этого поддерживает редакция, а ваша оценка и
              рецензия остаются вашим вкладом.
            </p>
          </div>
        </section>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="help">
          <h2 className="font-serif text-2xl">Как написать рецензию?</h2>
          <div className="mt-3 space-y-3 text-sm leading-6 text-stone-600">
            <p>
              Откройте нужную запись и выберите действие для создания рецензии. Текст можно
              сохранить как черновик, а затем отправить на проверку. Если профиль разрешает
              публикацию без проверки, рецензия появится в архиве сразу.
            </p>
            <p>
              Все свои тексты и их статусы можно найти в разделе «Рецензии», переключившись в
              режим «Мои». Если редакция вернула материал с комментарием, он будет показан там же —
              сову с письмом ждать не придётся.
            </p>
          </div>
        </section>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="help">
          <h2 className="font-serif text-2xl">Как добавить теги или исправить франшизу?</h2>
          <div className="mt-3 space-y-3 text-sm leading-6 text-stone-600">
            <p>
              На странице записи можно выбрать существующий тег через поиск или создать новый.
              Собственные назначения видны вам сразу. Тег становится публичным, когда его назначит
              достаточно разных пользователей; редакционные назначения публичны сразу.
            </p>
            <p>
              Серии объединяют связанные произведения и сохраняют настоящую вложенность.
              Ими управляют администраторы и доверенные авторы. Об ошибке можно сообщить через
              существующую форму обращения. Теги плоские и автоматически от франшиз не наследуются.
            </p>
          </div>
        </section>

        <section className="archive-paper archive-panel p-5 sm:p-6" data-seasonal-surface="help">
          <h2 className="font-serif text-2xl">Где прочитать правила?</h2>
          <p className="mt-3 text-sm leading-6 text-stone-600">
            На странице{" "}
            <Link className={linkClassName} href="/rules">
              «Правила»
            </Link>
            . Там коротко рассказано о достоверности данных, оценках, рецензиях, общении и
            модерации — человеческим языком и без торжественного шелеста папок.
          </p>
        </section>
        </div>
      </div>
    </main>
  );
}
