"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import type { getCollectionImport, listCollectionImports } from "@/db/queries/collection-imports";
import { ImportPreview, type ImportDetail } from "./preview";

import { ERRORS, importRequest } from "./api-client";
type History = Awaited<ReturnType<typeof listCollectionImports>>;
type HistoryRow = History["imports"][number];

const STATUSES: Record<string, string> = {
  queued: "В очереди", running: "Обрабатывается", succeeded: "Готово", failed: "Ошибка", cancelled: "Отменено",
};
const STAGES = { download: "Загрузка коллекции", match: "Сопоставление записей", ready: "Предпросмотр готов", applying: "Импорт записей", applied: "Импорт завершён" };

const WAIT_REASONS = {
  "provider-rate-limit": "Достигнут лимит частоты запросов к TMDB.",
  "provider-daily-limit": "Исчерпана дневная квота TMDB.",
  "rate-limit-unavailable": "Проверка квоты TMDB временно недоступна.",
  "provider-interactive-priority": "Ожидание завершения пользовательских запросов к провайдеру.",
  "provider-background-paused": "Фоновые запросы к TMDB приостановлены.",
};

const isActive = ({ status }: HistoryRow) => status === "queued" || status === "running";
const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Moscow" });

export function CollectionImportScreen({ authorId, enabled, initialHistory, initialId }: {
  authorId: number; enabled: boolean; initialHistory: History; initialId?: string;
}) {
  const [history, setHistory] = useState(initialHistory);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(initialId ?? initialHistory.imports.find(isActive)?.id ?? initialHistory.imports[0]?.id);
  const [detail, setDetail] = useState<ImportDetail>();
  const [detailError, setDetailError] = useState<{ id: string; message: string }>();
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [active, setActive] = useState(initialHistory.imports.find(isActive));
  const activeId = active?.id;
  const shown = detail?.id === selected ? detail : history.imports.find(({ id }) => id === selected);

  function choose(id: string) {
    setSelected(id);
    const url = new URL(window.location.href);
    url.searchParams.set("import", id);
    window.history.replaceState(null, "", url);
  }

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    importRequest<NonNullable<Awaited<ReturnType<typeof getCollectionImport>>>>(`/${selected}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) { setDetail(result); setDetailError(undefined); } })
      .catch((error: Error) => { if (!controller.signal.aborted) setDetailError({ id: selected, message: error.message }); });
    return () => controller.abort();
  }, [selected, version]);

  useEffect(() => {
    if (!activeId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const updated = await importRequest<ImportDetail>(`/${activeId}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setActive(isActive(updated) ? updated : undefined);
        setHistory((previous) => ({
          ...previous, imports: previous.imports.map((row) => row.id === updated.id ? updated : row),
        }));
        if (selected === activeId) { setDetail(updated); setDetailError(undefined); }
        if (!isActive(updated)) return;
      } catch {
        if (controller.signal.aborted) return;
        if (selected === activeId) setDetailError({ id: activeId!, message: "Связь с сервером прервалась. Обновляем статус задачи…" });
      }
      timer = setTimeout(poll, 3000);
    }
    timer = setTimeout(poll, 3000);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [activeId, selected, version]);

  async function changeHistory(next: number) {
    setBusy(true);
    setNotice("");
    try {
      const updated = await importRequest<History>(`?page=${next}`);
      setHistory(updated);
      setPage(next);
    } catch (error) { setNotice((error as Error).message); }
    finally { setBusy(false); }
  }

  async function refreshAfterConfirm() {
    const updated = await importRequest<History>();
    setHistory(updated);
    setPage(1);
    setActive(updated.imports.find(isActive));
    setVersion((previous) => previous + 1);
  }

  async function mutate(path: string, url?: string) {
    setBusy(true);
    setNotice("");
    try {
      const result = await importRequest<{ id?: string }>(path, {
        method: "POST",
        ...(url === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) }),
      });
      const updated = await importRequest<History>();
      setHistory(updated);
      setActive(updated.imports.find(isActive));
      setPage(1);
      if (result.id) choose(result.id);
      setVersion((previous) => previous + 1);
    } catch (error) { setNotice((error as Error).message); }
    finally { setBusy(false); }
  }

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = String(new FormData(event.currentTarget).get("url") ?? "");
    await mutate("", url);
  }

  return <div className="mx-auto grid w-full max-w-5xl min-w-0 content-start gap-6">
    <header className="flex flex-wrap items-center gap-3">
      <h1 className="text-2xl font-semibold sm:text-3xl">Импорт коллекций</h1>
      <span className="rounded border border-stone-300 bg-stone-100 px-2 py-0.5 text-xs">Бета</span>
    </header>

    {enabled ? (
      <form onSubmit={start} className="grid gap-3 rounded-lg border border-stone-200 bg-white p-4 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-end">
        <label className="grid gap-1.5 text-sm font-medium">Источник<Select name="source"><option value="kinopoisk">Кинопоиск</option></Select></label>
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">Ссылка на публичный профиль
          <Input name="url" type="url" required maxLength={1024} placeholder="https://www.kinopoisk.ru/user/…" />
        </label>
        <Button type="submit" disabled={busy || Boolean(activeId)}>Сопоставить</Button>
      </form>
    ) : <p className="rounded-lg border border-stone-200 bg-white p-4 text-sm">Запуск импорта сейчас отключён. Готовые результаты доступны до истечения срока хранения.</p>}

    {notice ? <p role="alert" className="text-sm text-red-700">{notice}</p> : null}
    {active && active.id !== selected ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white p-4 text-sm">
      <span>{STAGES[active.stage]} · {active.stage === "download" ? active.downloaded : active.stage === "applying" ? active.applied + active.skipped + active.applyErrors : active.processed}{active.total === null ? "" : ` из ${active.stage === "applying" ? active.applyTotal : active.total}`}</span>
      <Button variant="outline" size="sm" onClick={() => choose(active.id)}>Текущая задача</Button>
    </div> : null}

    {shown && shown.stage !== "ready" ? <section className="grid gap-3 rounded-lg border border-stone-200 bg-white p-4 sm:p-5" aria-label="Состояние импорта">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="text-lg font-semibold">Кинопоиск · {shown.profileId}</h2><p className="text-sm text-stone-600">{STATUSES[shown.status]}</p></div>
        {isActive(shown) ? <Button variant="destructive" disabled={busy} onClick={() => void mutate(`/${shown.id}/cancel`)}>Отменить</Button> : null}
        {enabled && shown.status === "failed" ? <Button variant="outline" disabled={busy || Boolean(activeId)} onClick={() => void mutate(`/${shown.id}/retry`)}>Повторить</Button> : null}
      </div>
      {isActive(shown) ? <div className="grid gap-1.5 text-sm" role="status">
        <p>{STAGES[shown.stage]} · {shown.stage === "download" ? shown.downloaded : shown.stage === "applying" ? shown.applied + shown.skipped + shown.applyErrors : shown.processed}{shown.total === null ? "" : ` из ${shown.stage === "applying" ? shown.applyTotal : shown.total}`}</p>
        {shown.waitReason && shown.nextAttemptAt ? <p className="text-stone-600">
          {WAIT_REASONS[shown.waitReason]} Следующая попытка после {date.format(new Date(shown.nextAttemptAt))} МСК.
        </p> : null}
        <progress aria-label={STAGES[shown.stage]} className="h-2 w-full accent-stone-800" max={(shown.stage === "applying" ? shown.applyTotal : shown.total) || 1}
          value={shown.total === null ? undefined : shown.stage === "download" ? shown.downloaded : shown.stage === "applying" ? shown.applied + shown.skipped + shown.applyErrors : shown.processed} />
      </div> : null}
      {shown.stage === "applied" ? <p className="text-sm text-stone-600">
        Обработано · {shown.applied}. Пропущено · {shown.skipped}. Ошибок · {shown.applyErrors}.
      </p> : null}
      {shown.errors > 0 ? <p className="text-sm text-stone-600">Ошибки обработки · {shown.errors}</p> : null}
      {shown.status === "failed" ? <p role="alert" className="text-sm text-red-700">{ERRORS[shown.errorCode ?? ""] ?? "Не удалось обработать коллекцию."}</p> : null}
      {shown.expiresAt ? <p className="text-sm text-stone-600">Доступно до {date.format(new Date(shown.expiresAt))} МСК</p> : null}
    </section> : null}

    {detailError && detailError.id === selected ? <div className="flex flex-wrap items-center gap-3">
      <p role="alert" className="text-sm text-red-700">{detailError.message}</p>
      <Button variant="outline" size="sm" onClick={() => setVersion((v) => v + 1)}>Обновить статус</Button>
    </div> : null}
    {selected && detail?.id === selected && ["ready", "applying", "applied"].includes(detail.stage)
      ? <ImportPreview key={detail.id} authorId={authorId} task={detail} enabled={enabled} onConfirmed={refreshAfterConfirm} /> : null}

    <section className="grid gap-3" aria-label="История импорта">
      <h2 className="text-lg font-semibold">История импорта</h2>
      {!history.imports.length ? <p className="text-sm text-stone-600">Задач пока нет.</p> : <ul className="grid gap-2">
        {history.imports.map((row) => <li key={row.id}>
          <Button variant={row.id === selected ? "secondary" : "outline"} aria-pressed={row.id === selected}
            className="h-auto min-h-10 w-full flex-wrap justify-between gap-x-4 gap-y-1 px-3 py-2 text-left" onClick={() => choose(row.id)}>
            <span>Кинопоиск · {row.profileId}</span><span className="text-xs">{date.format(new Date(row.createdAt))} · {STATUSES[row.status]}</span>
          </Button>
        </li>)}
      </ul>}
      {page > 1 || history.hasMore ? <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy || page === 1} onClick={() => void changeHistory(page - 1)}>Назад</Button>
        <Button size="sm" variant="outline" disabled={busy || !history.hasMore} onClick={() => void changeHistory(page + 1)}>Дальше</Button>
      </div> : null}
    </section>
  </div>;
}
