import Link from "next/link";
import { Pin, Trash2 } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { PaginationNav } from "@/components/pagination-nav";
import { Table, TableWrap, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getAdminUserTagJournalPage } from "@/db/queries/tags";
import { EmptyState } from "../admin-ui";
import { deleteJournalTagAction, pinJournalTagAction } from "./actions";

const journalTime = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export async function TagJournal({ page }: { page: number }) {
  const result = await getAdminUserTagJournalPage(page);
  const createdAt = (value: Date | string) => new Date(value);
  const actions = (row: typeof result.items[number]) => (
    <div className="flex justify-end gap-2">
      <form action={pinJournalTagAction}>
        <input type="hidden" name="mediaItemId" value={row.mediaItemId} />
        <input type="hidden" name="tagId" value={row.tagId} />
        <input type="hidden" name="page" value={result.page} />
        <button
          type="submit"
          title="Закрепить"
          aria-label={`Закрепить тег «${row.tagTitle}»`}
          className={buttonVariants({ variant: "outline", size: "icon" })}
        >
          <Pin aria-hidden className="size-4" />
        </button>
      </form>
      <ConfirmAction
        action={deleteJournalTagAction}
        fields={[
          { name: "mediaItemId", value: row.mediaItemId },
          { name: "tagId", value: row.tagId },
          { name: "authorId", value: row.authorId },
          { name: "page", value: result.page },
        ]}
        title={`Удалить тег «${row.tagTitle}»?`}
        description={`Назначение пользователя ${row.authorName} на записи «${row.mediaItemTitle}» будет удалено.`}
        confirmLabel="Удалить"
        triggerLabel="Удалить"
        triggerAriaLabel={`Удалить тег «${row.tagTitle}» пользователя ${row.authorName}`}
        triggerIcon={<Trash2 aria-hidden />}
        triggerSize="icon"
        triggerVariant="outline"
      />
    </div>
  );
  return <>
    <p className="text-sm text-stone-500">Назначений: {result.total}</p>
    {result.items.length === 0 ? <EmptyState>Пользовательских тегов пока нет.</EmptyState> : <>
      <div className="grid gap-3 md:hidden">
        {result.items.map(row => <article key={`${row.mediaItemId}-${row.tagId}-${row.authorId}`} className="grid gap-2 rounded-lg border border-stone-200 bg-white p-4">
          <div className="break-words font-medium text-stone-950">{row.tagTitle}</div>
          <div className="min-w-0">
            <Link href={`/admin/media/${row.mediaItemId}/edit?tab=tags`} className="break-words font-medium text-stone-950 underline underline-offset-4">{row.mediaItemTitle}</Link>
            <div className="mt-1 text-xs text-stone-500">{row.mediaTypeName}{row.releaseYear != null ? ` · ${row.releaseYear}` : ""}</div>
          </div>
          <Link href={`/users/${row.authorId}`} className="break-words text-sm text-stone-700 underline underline-offset-4">{row.authorName}</Link>
          <time dateTime={createdAt(row.createdAt).toISOString()} className="text-xs text-stone-500">{journalTime.format(createdAt(row.createdAt))}</time>
          {actions(row)}
        </article>)}
      </div>
      <TableWrap className="hidden md:block">
        <Table className="table-fixed">
          <THead><tr>
            <TH>Тег</TH>
            <TH>Запись</TH>
            <TH className="w-48">Пользователь</TH>
            <TH className="w-40">Создан</TH>
            <TH className="w-28 text-right">Действия</TH>
          </tr></THead>
          <TBody>{result.items.map(row => <TR key={`${row.mediaItemId}-${row.tagId}-${row.authorId}`}>
            <TD><div className="break-words font-medium text-stone-950">{row.tagTitle}</div></TD>
            <TD>
              <Link href={`/admin/media/${row.mediaItemId}/edit?tab=tags`} className="break-words font-medium text-stone-950 underline underline-offset-4">{row.mediaItemTitle}</Link>
              <div className="mt-1 text-xs text-stone-500">{row.mediaTypeName}{row.releaseYear != null ? ` · ${row.releaseYear}` : ""}</div>
            </TD>
            <TD><Link href={`/users/${row.authorId}`} className="break-words underline underline-offset-4">{row.authorName}</Link></TD>
            <TD><time dateTime={createdAt(row.createdAt).toISOString()}>{journalTime.format(createdAt(row.createdAt))}</time></TD>
            <TD>{actions(row)}</TD>
          </TR>)}</TBody>
        </Table>
      </TableWrap>
      <PaginationNav basePath="/admin/tags" itemLabel="назначений" page={result.page} pageSize={result.pageSize}
        searchParams={{ tab: "journal" }} totalCount={result.total} totalPages={result.totalPages} />
    </>}
  </>;
}
