import Link from "next/link"
import { Check, Eye, X } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Table, TableWrap, TBody, TD, TH, THead, TR } from "@/components/ui/table"
import { Tooltip } from "@/components/ui/tooltip"
import { getCollectionReviewQueue, getPendingCollectionCount } from "@/db/queries/collection-review"
import { requireAdminUser } from "@/lib/auth/admin-auth"
import { AdminToasts, type AdminToast } from "../../admin-toasts"
import { EmptyState, PageHeader } from "../../admin-ui"
import { reviewCollectionAction } from "../actions"

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Europe/Moscow",
  }).format(value)
}

function CollectionReviewActions({
  id,
  title,
  version,
  page,
}: {
  id: number
  title: string
  version: number
  page: number
}) {
  return (
    <div className="flex flex-nowrap justify-end gap-1.5">
      <Tooltip label="Смотреть">
        <Link
          href={`/admin/collections/${id}/preview`}
          aria-label={`Смотреть заявку ${title}`}
          className={buttonVariants({ variant: "outline", size: "icon" })}
        >
          <Eye />
        </Link>
      </Tooltip>
      <Tooltip label="Опубликовать">
        <form action={reviewCollectionAction}>
          <input type="hidden" name="collectionId" value={id} />
          <input type="hidden" name="version" value={version} />
          <input type="hidden" name="page" value={page} />
          <Button
            type="submit"
            name="decision"
            value="approve"
            variant="positive"
            size="icon"
            aria-label={`Опубликовать подборку ${title}`}
          >
            <Check />
          </Button>
        </form>
      </Tooltip>
      <Tooltip label="Отклонить">
        <form action={reviewCollectionAction}>
          <input type="hidden" name="collectionId" value={id} />
          <input type="hidden" name="version" value={version} />
          <input type="hidden" name="page" value={page} />
          <Button
            type="submit"
            name="decision"
            value="reject"
            variant="destructive"
            size="icon"
            aria-label={`Отклонить подборку ${title}`}
          >
            <X />
          </Button>
        </form>
      </Tooltip>
    </div>
  )
}

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ error?: string; page?: string; published?: string; rejected?: string }> }) {
  await requireAdminUser()
  const query = await searchParams
  const requested = Number(query.page)
  const page = Number.isSafeInteger(requested) && requested > 0 && requested <= 1_000_000 ? requested : 1
  const [{ items, hasNext }, total] = await Promise.all([getCollectionReviewQueue(page), getPendingCollectionCount()])
  const successMessage =
    query.published === "1"
      ? "Подборка опубликована."
      : query.rejected === "1"
        ? "Подборка отклонена."
        : null
  const errorMessage =
    query.error === "invalid"
      ? "Не удалось обработать подборку."
      : query.error
        ? "Не удалось сохранить решение. Проверьте, осталась ли заявка в очереди и опубликованы ли все записи."
        : null
  const toastMessages = [
    ...(successMessage ? [{ id: "success", tone: "success" as const, text: successMessage }] : []),
    ...(errorMessage ? [{ id: "error", tone: "error" as const, text: errorMessage }] : []),
  ] satisfies AdminToast[]

  return <div className="flex flex-col gap-5">
    <AdminToasts
      clearParams={["error", "published", "rejected"]}
      messages={toastMessages}
    />
    <PageHeader title="Заявки на подборки" description="Пользовательские подборки, которые ждут проверки перед публикацией."
      aside={<Badge variant="warning">{total} на проверке</Badge>} />
    {!items.length ? <EmptyState>{total ? "На этой странице нет заявок." : "Заявок на проверку сейчас нет."}</EmptyState> : <>
      <div className="grid gap-3 sm:hidden">{items.map(item => (
        <article key={item.id} className="rounded-lg border border-stone-200 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <Badge variant="warning">На проверке</Badge>
            <div className="shrink-0 text-right text-xs tabular-nums text-stone-500">
              {formatDate(item.updatedAt)}
            </div>
          </div>
          <h3 className="mt-3 break-words font-semibold leading-5 text-stone-950">{item.title}</h3>
          <div className="mt-3 border-t border-stone-100 pt-3">
            <div className="mb-1 text-xs font-medium uppercase tracking-[0.12em] text-stone-500">Автор</div>
            <Link
              href={`/admin/authors/${item.authorId}`}
              className="font-medium text-stone-700 underline underline-offset-2 transition-colors hover:text-stone-950"
            >
              {item.author}
            </Link>
          </div>
          <div className="mt-4">
            <CollectionReviewActions id={item.id} title={item.title} version={item.version} page={page} />
          </div>
        </article>
      ))}</div>
      <TableWrap className="hidden sm:block"><Table className="table-fixed">
        <THead>
          <tr>
            <TH className="w-36">Статус</TH>
            <TH>Подборка</TH>
            <TH className="w-40">Автор</TH>
            <TH className="w-44">Дата</TH>
            <TH className="w-36 text-right">Действия</TH>
          </tr>
        </THead>
        <TBody>{items.map(item => (
          <TR key={item.id}>
            <TD><Badge variant="warning">На проверке</Badge></TD>
            <TD className="min-w-0 overflow-hidden">
              <h3 className="truncate font-semibold leading-5 text-stone-950">{item.title}</h3>
            </TD>
            <TD className="min-w-0 overflow-hidden">
              <Link
                href={`/admin/authors/${item.authorId}`}
                className="block truncate font-medium text-stone-700 underline underline-offset-2 transition-colors hover:text-stone-950"
              >
                {item.author}
              </Link>
            </TD>
            <TD className="text-xs tabular-nums text-stone-500">{formatDate(item.updatedAt)}</TD>
            <TD className="text-right">
              <CollectionReviewActions id={item.id} title={item.title} version={item.version} page={page} />
            </TD>
          </TR>
        ))}</TBody>
      </Table></TableWrap>
    </>}
    <nav className="flex gap-2">
      {page > 1 && <Link className={buttonVariants({ variant: "outline" })} href={`?page=${page - 1}`}>Назад</Link>}
      {hasNext && <Link className={buttonVariants({ variant: "outline" })} href={`?page=${page + 1}`}>Далее</Link>}
    </nav>
  </div>
}
