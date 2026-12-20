import { Palette } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { getNewYearQuoteTags, getSeasonalSkinSettings } from "@/db/queries/seasonal-skins";
import { formatMoscowDateTimeLocal } from "@/lib/common/moscow-time";
import { getSkinStatus } from "@/lib/seasonal-skins/model";

import { AdminToasts, type AdminToast } from "../../admin-toasts";
import { SettingsSectionHeader } from "../settings-section-header";
import { updateSeasonalSkinSettingsAction } from "./actions";
import { SkinSelect } from "./skin-select";

const STATUS_LABELS = {
  disabled: "Выключено",
  scheduled: "Запланировано",
  active: "Активно",
  ended: "Период завершён",
  unavailable: "Выбранное оформление недоступно",
};

type Props = { searchParams: Promise<{ error?: string; updated?: string }> };

export default async function SeasonalSkinSettingsPage({ searchParams }: Props) {
  const [settings, params, tags] = await Promise.all([getSeasonalSkinSettings(), searchParams, getNewYearQuoteTags()]);
  const messages: AdminToast[] = [];
  if (params.error === "skin") {
    messages.push({ id: "skin", tone: "error", text: "Выберите доступное оформление." });
  } else if (params.error === "effects") {
    messages.push({ id: "effects", tone: "error", text: "Укажите целые проценты с суммой 100% и множитель от 1 до 10 с шагом 0,1." });
  } else if (params.error === "tags") {
    messages.push({ id: "tags", tone: "error", text: "Один из тегов недоступен. Проверьте выбор." });
  } else if (params.error === "period") {
    messages.push({ id: "period", tone: "error", text: "Проверьте даты. Окончание должно быть позже начала." });
  } else if (params.updated === "1") {
    messages.push({ id: "updated", tone: "success", text: "Настройки сезонного оформления сохранены." });
  }

  return (
    <section>
      <AdminToasts clearParams={["error", "updated"]} messages={messages} />
      <SettingsSectionHeader
        icon={<Palette />}
        title="Сезонное оформление"
        description="Выберите оформление публичных страниц. Предпросмотр откроется в новой вкладке без сохранения изменений."
      />
      <form
        action={updateSeasonalSkinSettingsAction}
        className="mt-5 grid max-w-2xl gap-5 rounded-lg border border-stone-200 bg-white p-5"
      >
        <p className="text-sm text-stone-600">
          Текущее состояние · <strong>{STATUS_LABELS[getSkinStatus(settings)]}</strong>
        </p>
        <SkinSelect initialEffects={settings.snowflakeEffects ?? undefined} initialId={settings.skinId} initialTags={tags} />
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="enabled" defaultChecked={settings.enabled} className="size-4 accent-stone-900" />
          Включить оформление
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid min-w-0 gap-2 text-sm font-medium">
            Начало (МСК)
            <Input type="datetime-local" name="startsAt" defaultValue={formatMoscowDateTimeLocal(settings.startsAt)} />
          </label>
          <label className="grid min-w-0 gap-2 text-sm font-medium">
            Окончание (МСК)
            <Input type="datetime-local" name="endsAt" defaultValue={formatMoscowDateTimeLocal(settings.endsAt)} />
          </label>
          <p className="text-sm text-stone-500 sm:col-span-2">
            Без даты начала оформление появится сразу после включения. В момент окончания оно исчезнет.
            Если оставить окончание пустым, оформление останется до ручного отключения.
          </p>
        </div>
        <div><Button type="submit">Сохранить</Button></div>
      </form>
    </section>
  );
}
