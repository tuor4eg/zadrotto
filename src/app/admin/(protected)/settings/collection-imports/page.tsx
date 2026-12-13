import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { COLLECTION_IMPORT_LIMIT_FIELDS, MIN_KINOPOISK_REQUEST_TIMEOUT_SECONDS, MAX_KINOPOISK_REQUEST_TIMEOUT_SECONDS } from "@/lib/collection-import/settings";
import { getCollectionImportSettings } from "@/db/queries/collection-imports";
import { AdminToasts } from "../../admin-toasts";
import { SettingsSectionHeader } from "../settings-section-header";
import { updateCollectionImportSettings } from "./actions";

export default async function CollectionImportSettingsPage({ searchParams }: { searchParams: Promise<{ updated?: string; error?: string }> }) {
  const [settings, params] = await Promise.all([getCollectionImportSettings(), searchParams]);
  return <section>
    <AdminToasts clearParams={["updated", "error"]} messages={params.updated === "1"
      ? [{ id: "updated", tone: "success", text: "Настройки импорта сохранены." }] : params.error ? [{ id: "error", tone: "error", text: "Укажите целые числа в пределах, указанных рядом с настройками." }] : []} />
    <SettingsSectionHeader icon={<Download />} title="Импорт коллекций" description="Доступ авторов к импорту из Кинопоиска." />
    <form action={updateCollectionImportSettings} className="mt-5 grid max-w-2xl gap-5 rounded-lg border border-stone-200 bg-white p-5">
      <label className="flex items-start gap-3 text-sm font-medium">
        <input type="checkbox" name="enabled" defaultChecked={settings.enabled} className="mt-0.5 size-4 accent-stone-900" />
        Разрешить запуск и повтор импорта
      </label>
      <p className="text-sm text-stone-600">При отключении активные задачи продолжат работу. Готовые результаты останутся доступны до истечения срока хранения.</p>
      <fieldset className="grid gap-3 border-t border-stone-200 pt-4">
        <legend className="px-1 text-base font-semibold">Кинопоиск</legend>
        <label className="grid gap-2 text-sm font-medium" htmlFor="kinopoisk-timeout">
          Таймаут запроса, секунд
          <Input id="kinopoisk-timeout" name="kinopoiskRequestTimeoutSeconds" type="number"
            min={MIN_KINOPOISK_REQUEST_TIMEOUT_SECONDS} max={MAX_KINOPOISK_REQUEST_TIMEOUT_SECONDS} step={1}
            defaultValue={settings.kinopoiskRequestTimeoutSeconds} required aria-describedby="kinopoisk-timeout-help" />
        </label>
        <p id="kinopoisk-timeout-help" className="text-sm text-stone-600">Время ожидания ответа на один запрос страницы. Новое значение применяется со следующей пачки загрузки; перезапуск не нужен.</p>
      </fieldset>
      <fieldset className="grid gap-3 border-t border-stone-200 pt-4">
        <legend className="px-1 text-base font-semibold">Лимиты запуска</legend>
        {COLLECTION_IMPORT_LIMIT_FIELDS.map((field) => <label key={field.key} className="grid gap-2 text-sm font-medium" htmlFor={field.key}>
          {field.label} ({field.min}–{field.max})
          <Input id={field.key} name={field.key} type="number" min={field.min} max={field.max} step={1}
            defaultValue={settings[field.key]} required />
        </label>)}
        <p className="text-sm text-stone-600">Интервал и суточный лимит действуют для каждого автора. Лимиты выполнения и очереди общие для всех авторов. Отменённые запуски и ручные повторы учитываются; автоматические повторы после ошибок не расходуют лимит запуска.</p>
      </fieldset>
      <div><Button type="submit">Сохранить</Button></div>
    </form>
  </section>;
}
