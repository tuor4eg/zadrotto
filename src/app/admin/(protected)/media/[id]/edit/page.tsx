import { detachCollectionEntryAction } from "../../../collections/actions";
import { getMediaItemQuotes } from "@/db/queries/media-item-quotes";
import { MediaQuotesTab } from "./media-quotes-tab";
import { getAdminMediaItemTagGroups } from "@/db/queries/tags";
import { requireAdminUser } from "@/lib/auth/admin-auth";
import { MediaTagsTab } from "./media-tags-tab";
import { getEntrySources, getWorksBasedOn } from "@/db/queries/entry-sources";
import { getAdminMediaBrowserFilterOptions } from "@/db/queries/admin-media-browser";
import { EntrySourcesForm } from "./entry-sources-form";
import { MediaEditorHeader } from "../../media-editor-header";
import Link from "next/link";
import { Check, Eye, EyeOff, FileText, RotateCcw, Trash2, X } from "lucide-react";
import { notFound } from "next/navigation";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { Tooltip } from "@/components/ui/tooltip";
import { EmptyState } from "@/app/admin/(protected)/admin-ui";
import {
  deleteAdminMediaItemAction,
  setAdminMediaMetadataSearchAction,
  updateAdminMediaItemAction,
  updateAdminMediaItemPublicationStatusAction,
} from "@/app/admin/(protected)/media/actions";
import { AdminMediaForm } from "@/app/admin/(protected)/media/media-form";
import { getAdminMediaErrorMessage } from "@/app/admin/(protected)/media/messages";
import { reviewAuthorMediaItemAction } from "@/app/admin/(protected)/media-review/actions";
import { getAuthorOptions } from "@/db/queries/authors";
import { isAiScenarioEnabled } from "@/db/queries/ai-scenarios";
import { getArchiveSettings } from "@/db/queries/archive-settings";
import { getAdminFranchiseOptions } from "@/db/queries/franchises";
import { getMediaCarrierOptions } from "@/db/queries/media-carriers";
import { getMediaItemMetadata } from "@/db/queries/media-item-metadata";
import { getMediaTypeOptions } from "@/db/queries/media-types";
import { getAdminMediaItemForEdit, getAdminMediaItemIdentityById } from "@/db/queries/media-items";
import { getEditorialSummary, getEditorialSummaryJob, getEditorialSummarySource } from "@/db/queries/editorial-summaries";
import { getEditorialSummarySourceHash, hasRussianEditorialDescription, parseEditorialSummaryOptions } from "@/lib/media/editorial-summary";
import { generateEditorialSummaryAction, saveEditorialSummaryAction, setEditorialSummaryLockAction } from "./editorial-summary-actions";
import { Label, Textarea } from "@/components/ui/form";
import { getMediaItemCollectionReferences } from "@/db/queries/editorial-collections";
import { AI_SCENARIO_KEYS } from "@/lib/ai/scenarios/catalog";
import { getMediaTypeLabel } from "@/lib/media/types";
import { PUBLICATION_STATUS_VALUE_LABELS } from "@/lib/media/publication-status";
import { getCreatorOptions, getCreatorRoles, getEntryCreators, getEntryPseudonymState } from "@/db/queries/creators";
import { saveEntryPseudonymAction } from "../../../creators/actions";
import { EntryPseudonymPicker } from "../../../creators/entry-pseudonym-picker";
import { AdminToasts } from "../../../admin-toasts";
import { EntryCreatorsForm } from "../../../creators/entry-creators-form";

type EditAdminMediaPageProps = {
  params: Promise<{
    id: string;
  }>;
  searchParams: Promise<{
    tab?: string;
    quoteResult?: string;
    tagSaved?: string;
    tagError?: string;
    created?: string;
    error?: string;
    updated?: string;
    summaryError?: string;
    summaryQueued?: string;
    summarySaved?: string;
    summarySkipped?: string;
    creatorError?: string;
    creatorsSaved?: string;
    pseudonymError?: string;
    pseudonymSaved?: string;
  }>;
};

function getStatusBadgeVariant(status: keyof typeof PUBLICATION_STATUS_VALUE_LABELS) {
  if (status === "published") {
    return "positive" as const;
  }

  if (status === "submitted") {
    return "warning" as const;
  }

  if (status === "rejected") {
    return "destructive" as const;
  }

  return "outline" as const;
}

function PublicationStatusButton({
  mediaItemId,
  published,
  disabled = false,
}: {
  mediaItemId: number;
  published: boolean;
  disabled?: boolean;
}) {
  return (
    <form action={updateAdminMediaItemPublicationStatusAction}>
      <input type="hidden" name="mediaItemId" value={mediaItemId} />
      <input type="hidden" name="nextStatus" value={published ? "private" : "published"} />
      <Button
        type="submit"
        variant={published ? "destructive" : "positive"}
        className="w-full"
        disabled={disabled}
      >
        {published ? <EyeOff /> : <RotateCcw />}
        {published ? "Снять с публикации" : "Вернуть на публикацию"}
      </Button>
    </form>
  );
}

function ReviewButton({
  mediaItemId,
  decision,
}: {
  mediaItemId: number;
  decision: "published" | "rejected";
}) {
  const approved = decision === "published";

  return (
    <form action={reviewAuthorMediaItemAction}>
      <input type="hidden" name="mediaItemId" value={mediaItemId} />
      <input type="hidden" name="decision" value={decision} />
      <Button
        type="submit"
        variant={approved ? "positive" : "destructive"}
        className="w-full"
      >
        {approved ? <Check /> : <X />}
        {approved ? "Одобрить" : "Отклонить"}
      </Button>
    </form>
  );
}

async function CreatorsEditor({ entryId }: { entryId: number }) {
  const [creators, roles, links, pseudonym] = await Promise.all([getCreatorOptions(), getCreatorRoles(), getEntryCreators(entryId), getEntryPseudonymState(entryId)]);
  return <div className="grid gap-5">
    {!pseudonym.selected ? pseudonym.candidates.map(candidate => <form key={candidate.id} action={saveEntryPseudonymAction} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4">
      <input type="hidden" name="entryId" value={entryId}/><input type="hidden" name="creatorId" value={candidate.id}/>
      <p className="text-sm">Для авторов записи доступен псевдоним: <Link href={`/admin/creators/${candidate.id}/edit`} className="font-medium underline">{candidate.name}</Link></p>
      <Button type="submit" variant="outline">Использовать</Button>
    </form>) : null}
    <details>
      <summary className="cursor-pointer text-lg font-semibold">Создатели записи</summary>
      <div className="grid gap-5 pt-4">
        <EntryCreatorsForm entryId={entryId} creators={creators} roles={roles} links={links}/>
        <EntryPseudonymPicker key={entryId} entryId={entryId} selected={pseudonym.selected}/>
        <div><Button type="submit" form={`entry-creators-${entryId}`}>Сохранить</Button></div>
      </div>
    </details>
  </div>;
}

export default async function EditAdminMediaPage({
  params,
  searchParams,
}: EditAdminMediaPageProps) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const mediaItemId = Number(id);

  if (!Number.isInteger(mediaItemId) || mediaItemId <= 0) {
    notFound();
  }

  if (query.tab === "quotes") {
    await requireAdminUser();
    const [item, quotes] = await Promise.all([
      getAdminMediaItemIdentityById(mediaItemId),
      getMediaItemQuotes(mediaItemId),
    ]);
    if (!item) notFound();
    return (
      <div className="grid gap-5">
        <MediaEditorHeader id={item.id} title={item.title} active="quotes" />
        <AdminToasts clearParams={["quoteResult"]} messages={query.quoteResult === "ok"
          ? [{ id: "quote-saved", tone: "success", text: "Изменения сохранены." }]
          : query.quoteResult ? [{ id: "quote-error", tone: "error", text: "Не удалось изменить цитату. Проверьте поля и обновите список." }] : []} />
        <Card>
          <CardContent className="pt-5">
            <MediaQuotesTab key={JSON.stringify(quotes)} mediaItemId={item.id} quotes={quotes} />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (query.tab === "tags") {
    await requireAdminUser();
    const [item, tags] = await Promise.all([
      getAdminMediaItemIdentityById(mediaItemId),
      getAdminMediaItemTagGroups(mediaItemId),
    ]);
    if (!item) notFound();

    return (
      <div className="grid gap-5">
        <MediaEditorHeader id={item.id} title={item.title} active="tags" />
        <AdminToasts clearParams={["tagSaved", "tagError"]} messages={query.tagError
          ? [{ id: "tag-error", tone: "error", text: "Не удалось изменить тег. Обновите список и повторите попытку." }]
          : query.tagSaved ? [{ id: "tag-saved", tone: "success", text: "Теги записи обновлены." }] : []} />
        <Card>
          <CardContent className="pt-5">
            <MediaTagsTab mediaItemId={item.id} tags={tags} />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (query.tab === "sources") {
    const [item, entrySources, worksBasedOn, browserOptions, mediaTypes, entryCreators] = await Promise.all([
      getAdminMediaItemIdentityById(mediaItemId),
      getEntrySources(mediaItemId),
      getWorksBasedOn("entry", mediaItemId, "admin"),
      getAdminMediaBrowserFilterOptions(),
      getMediaTypeOptions(),
      getEntryCreators(mediaItemId),
    ]);
    if (!item) notFound();
    const creatorRoles: Record<number, string[]> = {};
    for (const { id, roleName } of entryCreators) {
      (creatorRoles[id] ??= []).push(roleName);
    }

    return (
      <div className="grid gap-5">
        <MediaEditorHeader id={item.id} title={item.title} active="sources" />
        <Card>
          <CardContent className="pt-5">
            <EntrySourcesForm
              key={item.id}
              entryId={item.id}
              initialSources={entrySources}
              creatorRoles={creatorRoles}
              initialWorks={worksBasedOn.map((work) => ({ ...work, type: "entry" }))}
              mediaTypes={mediaTypes}
              series={browserOptions.series}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const [
    item, metadata, collectionReferences, editorialSummary, editorialSource, editorialJob,
    canGenerateSummary, authors, franchises, mediaCarriers, mediaTypes, archiveSettings, canSuggestFranchises,
  ] = await Promise.all([
    getAdminMediaItemForEdit(mediaItemId),
    getMediaItemMetadata(mediaItemId),
    getMediaItemCollectionReferences(mediaItemId),
    getEditorialSummary(mediaItemId),
    getEditorialSummarySource(mediaItemId),
    getEditorialSummaryJob(),
    isAiScenarioEnabled(AI_SCENARIO_KEYS.EDITORIAL_SUMMARY),
    getAuthorOptions(),
    getAdminFranchiseOptions(),
    getMediaCarrierOptions(),
    getMediaTypeOptions(),
    getArchiveSettings(),
    isAiScenarioEnabled(AI_SCENARIO_KEYS.SUGGEST_SERIES),
  ]);

  if (!item) {
    notFound();
  }

  const summaryPrompt = editorialJob ? parseEditorialSummaryOptions(editorialJob.options).prompt : null;
  const summaryStale = Boolean(editorialSummary && !editorialSummary.locked && summaryPrompt && editorialSource &&
    editorialSummary.sourceHash !== getEditorialSummarySourceHash(editorialSource, summaryPrompt));
  const hasRussianDescription = hasRussianEditorialDescription(editorialSource?.description);

  const isPublished = item.publicationStatus === "published";
  const successMessage =
    query.created === "1"
      ? "Запись создана."
      : query.updated === "1"
        ? "Запись сохранена."
        : query.updated === "published"
          ? "Запись опубликована."
          : query.updated === "unpublished"
            ? "Запись снята с публикации."
            : null;

  return (
    <div className="grid gap-7 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="xl:col-span-2">
        <MediaEditorHeader id={item.id} title={item.title} active="info" />
      </div>
      <section className="min-w-0 space-y-5">
        {item.adminNote ? (
          <Alert variant="warning">
            {item.adminNote}
          </Alert>
        ) : null}

        <Card>
          <CardContent className="pt-5">
            <AdminMediaForm
              action={updateAdminMediaItemAction}
              submitLabel="Сохранить"
              authors={authors}
              franchises={franchises}
              mediaCarriers={mediaCarriers}
              mediaTypes={mediaTypes}
              maxTitleAliases={archiveSettings.maxTitleAliases}
              canSuggestFranchises={canSuggestFranchises}
              requireAuthor
              values={item}
              metadata={metadata}
              errorMessage={getAdminMediaErrorMessage(query.error)}
              successMessage={successMessage}
            />
          </CardContent>
        </Card>

        <Card><CardContent className="grid gap-3 pt-5">
          <AdminToasts clearParams={["pseudonymError", "pseudonymSaved", "creatorError", "creatorsSaved", "summaryError", "summaryQueued", "summarySaved", "summarySkipped"]} messages={[
            ...(query.pseudonymError ? [{ id: "pseudonymError", tone: "error" as const, text: "Не удалось изменить псевдоним. Проверьте состав авторов и повторите попытку." }] : []),
            ...(query.pseudonymSaved ? [{ id: "pseudonymSaved", tone: "success" as const, text: "Выбор псевдонима сохранён." }] : []),
            ...(query.creatorError ? [{ id: "creatorError", tone: "error" as const, text: "Не удалось сохранить создателей записи." }] : []),
            ...(query.creatorsSaved ? [{ id: "creatorsSaved", tone: "success" as const, text: "Создатели сохранены." }] : []),
            ...(query.summaryError ? [{ id: "summaryError", tone: "error" as const, text: "Не удалось выполнить действие со справкой." }] : []),
            ...(query.summaryQueued ? [{ id: "summaryQueued", tone: "success" as const, text: "Генерация поставлена в очередь." }] : []),
            ...(query.summarySaved ? [{ id: "summarySaved", tone: "success" as const, text: "Справка сохранена и защищена от автозамены." }] : []),
            ...(query.summarySkipped ? [{ id: "summarySkipped", tone: "success" as const, text: "Русскоязычное исходное описание сохранено без изменений." }] : []),
          ]}/>
          <CreatorsEditor entryId={item.id}/>
        </CardContent></Card>

        <Card>
          <CardContent className="grid gap-4 pt-5">
            <div>
              <h2 className="text-lg font-semibold">Редакционная справка</h2>
              <p className="text-sm text-stone-600">Короткое описание для публичной страницы. Исходное описание хранится отдельно.</p>
            </div>
            <div className="text-sm text-stone-600">
              {editorialSummary?.locked ? "Защищена от автозамены" : summaryStale ? "Устарела — ожидает обновления" : editorialSummary?.status === "unusable" ? "AI не подготовил справку" : editorialSummary?.summary ? "Актуальна" : "Ещё не создана"}
              {editorialSummary?.generatedAt ? ` · Последняя генерация: ${editorialSummary.generatedAt.toLocaleString("ru-RU")}` : ""}
              {editorialSummary?.modelId ? ` · Модель: ${editorialSummary.modelId}` : ""}
            </div>
            <form action={saveEditorialSummaryAction} className="grid gap-3">
              <input type="hidden" name="mediaItemId" value={mediaItemId} />
              <Label htmlFor="editorial-summary">Текст справки</Label>
              <Textarea id="editorial-summary" name="summary" defaultValue={editorialSummary?.summary ?? ""} maxLength={400} required />
              <Button type="submit" className="w-fit">Сохранить вручную и защитить</Button>
            </form>
            <div className="flex flex-wrap gap-2">
              <form action={generateEditorialSummaryAction}>
                <input type="hidden" name="mediaItemId" value={mediaItemId} />
                <Button type="submit" variant="outline" disabled={!editorialJob || !canGenerateSummary || Boolean(editorialSummary?.locked) || hasRussianDescription}>
                  {editorialSummary?.summary ? "Перегенерировать" : "Сгенерировать"}
                </Button>
              </form>
              {editorialSummary ? <form action={setEditorialSummaryLockAction}>
                <input type="hidden" name="mediaItemId" value={mediaItemId} />
                <input type="hidden" name="locked" value={String(!editorialSummary.locked)} />
                <Button type="submit" variant="outline">{editorialSummary.locked ? "Разблокировать" : "Защитить"}</Button>
              </form> : null}
            </div>
              {!editorialJob || !canGenerateSummary ? <p className="text-xs text-stone-500">Для генерации настройте и включите AI-сценарий и задачу в админке.</p> : null}
              {hasRussianDescription ? <p className="text-xs text-stone-500">Русскоязычное исходное описание не заменяется AI-справкой.</p> : null}
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardContent className="grid gap-4 pt-5">
          <div className="flex items-start gap-3">
            <div className="flex size-10 items-center justify-center rounded-md bg-stone-100 text-stone-600">
              <FileText className="size-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-stone-950">{item.title}</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">{getMediaTypeLabel(item.mediaType, mediaTypes)}</Badge>
            <Badge variant={getStatusBadgeVariant(item.publicationStatus)}>
              {PUBLICATION_STATUS_VALUE_LABELS[item.publicationStatus]}
            </Badge>
            {item.releaseYear ? <Badge variant="outline">{item.releaseYear}</Badge> : null}
          </div>

          <div className="grid gap-2 border-t border-stone-100 pt-4">
            {item.publicationStatus === "submitted" ? (
              <>
                <ReviewButton mediaItemId={item.id} decision="published" />
                <ReviewButton mediaItemId={item.id} decision="rejected" />
              </>
            ) : (
              <>
                {isPublished ? (
                  <Link
                    href={`/media/${item.code}`}
                    className={`${buttonVariants({ variant: "outline" })} w-full`}
                  >
                    <Eye />
                    Смотреть на сайте
                  </Link>
                ) : (
                  <Button type="button" variant="outline" disabled className="w-full">
                    <Eye />
                    Карточка не опубликована
                  </Button>
                )}

                {collectionReferences.length > 0 ? (
                  <Alert variant="warning">
                    Запись используется в подборках
                    {collectionReferences.map(collection => <div key={collection.id} className="my-1 grid gap-1">
                      {collection.authorId === null
                        ? <Link className="underline" href={`/admin/collections/${collection.id}/edit`}>{collection.title}</Link>
                        : <>
                          <span className="break-words">{collection.title}</span>
                          <ConfirmAction action={detachCollectionEntryAction} triggerLabel="Убрать запись из подборки"
                            fields={[{ name: "collectionId", value: collection.id }, { name: "version", value: collection.version }, { name: "mediaItemId", value: item.id }]}
                            title="Убрать запись из подборки?" confirmLabel="Убрать"
                            description={`Подборка «${collection.title}» вернётся автору на доработку. Запись с комментарием или опустевший набор будут удалены из подборки.`} />
                        </>}
                    </div>)}
                  </Alert>
                ) : null}
                <PublicationStatusButton mediaItemId={item.id} published={isPublished} disabled={isPublished && collectionReferences.length > 0} />
                <Tooltip
                  className="w-full"
                  label={
                    collectionReferences.length > 0
                      ? "Сначала удалите запись из всех подборок"
                      : isPublished
                      ? "Сначала снимите запись с публикации"
                      : "Удалить вместе со связанными материалами"
                  }
                >
                  <ConfirmAction
                    action={deleteAdminMediaItemAction}
                    disabled={isPublished || collectionReferences.length > 0}
                    confirmLabel="Удалить"
                    description={`Запись «${item.title}» будет удалена вместе со связанными оценками, рецензиями и пользовательскими отметками. Это действие нельзя отменить.`}
                    fields={[{ name: "mediaItemId", value: item.id }]}
                    title="Удалить запись?"
                    triggerAriaLabel={`Удалить запись ${item.title}`}
                    triggerIcon={<Trash2 />}
                    triggerLabel="Удалить"
                    triggerVariant="destructive"
                    className="w-full"
                  />
                </Tooltip>
              </>
            )}
          </div>

          <form action={setAdminMediaMetadataSearchAction} className="grid gap-3 border-t border-stone-100 pt-4">
            <input type="hidden" name="mediaItemId" value={item.id} />
            <label className="flex items-start gap-2 text-sm font-medium">
              <input type="checkbox" name="metadataSearchDisabled" defaultChecked={item.metadataSearchDisabled} className="mt-1" />
              Не искать метаданные
            </label>
            <p className="text-xs text-stone-500">Отключает фоновое заполнение и обновление метаданных. Сохранённые данные остаются, ручной поиск доступен.</p>
            <Button type="submit" variant="outline">Сохранить настройку</Button>
          </form>

          <div className="space-y-2 text-sm text-stone-600">
            {item.authorName ? (
              <p>Автор: {item.authorName}</p>
            ) : (
              <EmptyState className="p-4 text-left">Запись добавлена не через авторский профиль.</EmptyState>
            )}
            <p>Создана: <time dateTime={item.createdAt.toISOString()}>{item.createdAt.toLocaleString("ru-RU")}</time></p>
            <p>Изменена: <time dateTime={item.updatedAt.toISOString()}>{item.updatedAt.toLocaleString("ru-RU")}</time></p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
