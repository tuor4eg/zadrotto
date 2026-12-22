import { buildPublicPageMetadata } from "@/lib/seo/metadata";
import { ArchivePageHeading } from "@/components/archive/archive-page-heading";
import Image from "next/image"
import Link from "next/link"
import { Edit3 } from "lucide-react"

import { PublicSiteHeader } from "@/components/archive/public-site-header"
import { getCollectionCatalog } from "@/db/queries/collection-catalog"
import { PaginationNav } from "@/components/pagination-nav"
import { Button, buttonVariants } from "@/components/ui/button"
import { ConfirmAction } from "@/components/ui/confirm-action"
import { ArchiveTooltip } from "@/components/ui/archive-tooltip"
import { SearchInput } from "@/components/ui/search-input"
import { parsePage } from "@/lib/common/pagination"
import { collectionWorkflow } from "./workflow"
import { getPublicSiteHeaderState } from "@/lib/archive/public-site-header"

export const metadata = buildPublicPageMetadata("/collections", "Подборки", "Подборки редакции и пользователей из фильмов, игр, книг, комиксов и других произведений в Гикотеке.");

export const dynamic = "force-dynamic"

const tabs = { all: "Все", editorial: "От редакции", users: "Пользовательские", mine: "Мои" }
const statuses = { draft: "Черновик", pending: "На модерации", rejected: "Отклонена", approved: "Опубликована" }

function OwnerActions({ item, canPublishWithoutReview }: { item: Awaited<ReturnType<typeof getCollectionCatalog>>["items"][number]; canPublishWithoutReview: boolean }) {
  const fields = [{ name: "id", value: item.id }, { name: "version", value: item.version }]
  return <div className="grid gap-2 text-sm">
    <strong>{statuses[item.reviewStatus]}</strong>
    {item.reviewStatus === "rejected" && item.reviewReason ? <p className="break-words text-red-900">{item.reviewReason}</p> : null}
    <div className="flex flex-wrap gap-2">
      {item.reviewStatus === "draft" || item.reviewStatus === "rejected" ? <form action={collectionWorkflow}>
          {fields.map(field => <input key={field.name} type="hidden" {...field} />)}
          <Button size="sm" type="submit" name="action" value="submit">{canPublishWithoutReview ? "Опубликовать" : "На модерацию"}</Button>
        </form> : null}
      {item.reviewStatus !== "approved" ? <ConfirmAction action={collectionWorkflow} fields={[...fields, { name: "action", value: "delete" }]}
          title="Удалить подборку?" triggerLabel="Удалить" confirmLabel="Удалить"
          description={`Подборку «${item.title}» нельзя будет восстановить.`} /> : null}
    </div>
  </div>
}

export default async function CollectionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, headerState] = await Promise.all([searchParams, getPublicSiteHeaderState()])
  const viewerId = headerState.author?.id
  const tab = params.tab === "mine" && viewerId ? "mine"
    : params.tab === "editorial" || params.tab === "users" ? params.tab : "all"
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 200) : ""
  const author = Number(params.author)
  const authorId = tab === "users" && Number.isInteger(author) && author > 0 && author <= 2147483647 ? author : undefined
  const { items, ...pagination } = await getCollectionCatalog({
    viewerId, authorId, tab, q, page: parsePage(typeof params.page === "string" ? params.page : undefined),
  })
  const error = params.workflowError === "empty" ? "Добавьте хотя бы одну запись."
    : params.workflowError === "items-unpublished" ? "В подборке есть неопубликованные записи."
    : params.workflowError === "conflict" ? "Подборка изменилась. Проверьте её состояние и повторите действие." : null

  return (
    <main className="archive-page flex min-h-0 flex-1 flex-col px-3 pb-3 pt-3 text-stone-950 sm:px-5 sm:pb-5 lg:px-7 lg:pb-7">
      <div className="mx-auto flex w-full max-w-[1480px] flex-1 flex-col gap-3">
        <PublicSiteHeader {...headerState.headerProps} />
        <div className="flex min-h-0 w-full flex-1 flex-col">
          <div className="archive-paper archive-panel flex min-h-0 flex-1 flex-col overflow-hidden" data-seasonal-surface="collections">
            <header className="shrink-0 p-4 pb-3 sm:p-6 sm:pb-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <ArchivePageHeading title="Подборки" />
                {viewerId ? <Link className={buttonVariants()} href="/collections/create/new">Создать подборку</Link> : null}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <nav aria-label="Подборки" className="flex flex-wrap gap-1">
                  {Object.entries(tabs).map(([key, label]) => key === "mine" && !viewerId ? null : (
                    <Link key={key} href={{ pathname: "/collections", query: { tab: key, q: q || undefined } }}
                      aria-current={tab === key ? "page" : undefined}
                      className={buttonVariants({ variant: tab === key ? "default" : "ghost", size: "sm" })}>{label}</Link>
                  ))}
                </nav>
                <form role="search" className="flex min-w-0 gap-2">
                  <input type="hidden" name="tab" value={tab} />
                  {authorId ? <input type="hidden" name="author" value={authorId} /> : null}
                  <SearchInput key={q} name="q" defaultValue={q} maxLength={200} aria-label="Поиск по названию" placeholder="Поиск по названию" />
                  <Button type="submit" variant="outline">Найти</Button>
                </form>
              </div>
              {authorId ? <Link className="mt-3 block text-sm underline" href="/collections?tab=users">Все авторы</Link> : null}
              {tab === "mine" && error ? <p className="mt-3 text-red-900" role="alert">{error}</p> : null}
            </header>

            <div className="min-h-0 flex-1 px-4 pb-5 sm:px-6 sm:pb-6">
              {items.length === 0 ? (
                <p className="text-sm text-stone-500">{q ? "Подборки не найдены." : "Здесь пока нет подборок."}</p>
              ) : (
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((item) => (
                    <article key={item.id} className="flex min-w-0 flex-col gap-2">
                      <div className="relative">
                      <Link
                        href={`/collections/${item.slug}${item.publicationStatus === "published" ? "" : "/preview"}`}
                        className="group relative block aspect-video overflow-hidden rounded-lg border border-white/10 bg-stone-900 shadow-md"
                      >
                        {item.coverUrl ? (
                          <Image
                            fill
                            unoptimized
                            src={item.coverUrl}
                            alt=""
                            className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="absolute inset-0 bg-[linear-gradient(135deg,#44403c,#1c1917)]"
                          />
                        )}
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent"
                        />
                        <span className="absolute inset-x-0 bottom-0 p-3 text-white">
                          <span className="block truncate text-lg font-semibold leading-tight drop-shadow">
                            {item.title}
                          </span>
                          <span className="mt-1 block truncate font-mono text-[10px] uppercase tracking-[0.1em] text-stone-300">
                            {item.itemsCount} записей · {item.authorName ?? "Редакция"}
                          </span>
                        </span>
                      </Link>
                      {tab === "mine" && item.reviewStatus !== "pending" ? (
                        <div className="absolute right-2 top-2 z-10">
                          <ArchiveTooltip label="Редактировать">
                            <Link
                              href={`/collections/${item.slug}/edit`}
                              className={buttonVariants({ variant: "outline", size: "icon" })}
                              aria-label={`Редактировать подборку «${item.title}»`}
                            >
                              <Edit3 />
                            </Link>
                          </ArchiveTooltip>
                        </div>
                      ) : null}
                      </div>
                      {tab === "mine" ? <OwnerActions item={item} canPublishWithoutReview={Boolean(headerState.author?.canPublishCollectionsWithoutReview)} /> : null}
                    </article>
                  ))}
                </div>
              )}
              <PaginationNav {...pagination} basePath="/collections" itemLabel="подборок" variant="archive"
                searchParams={{ tab, q: q || undefined, author: authorId?.toString() }} />
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
