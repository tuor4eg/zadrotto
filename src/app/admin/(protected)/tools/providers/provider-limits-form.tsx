"use client";

import { MUSICBRAINZ_HTTP_INTERVAL_SECONDS } from "@/lib/providers/musicbrainz-http-settings";
import { Save } from "lucide-react";
import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form";
import type {
  CoverProviderRateLimitValue,
  CoverSettingsValue,
} from "@/db/queries/cover-settings";
import { COVER_PROVIDER_LABELS } from "@/lib/covers/provider-settings";
import {
  COVER_SETTINGS_FORM_LIMITS,
  formatCoverMaxMegabytes,
  formatProviderRequestTimeoutSeconds,
} from "@/lib/forms/cover-settings";
import type { ProviderCoverSearchRateLimitUsage } from "@/lib/covers/rate-limits";
import { AdminToasts, type AdminToast } from "../../admin-toasts";
import {
  type UpdateCoverSettingsState,
  updateCoverSettingsAction,
} from "../../settings/actions";

const initialState: UpdateCoverSettingsState = {
  error: null,
  success: null,
};

export function ProviderLimitsForm({
  providerRateLimits,
  providerRateLimitUsage,
  settings,
}: {
  providerRateLimits: CoverProviderRateLimitValue[];
  providerRateLimitUsage: ProviderCoverSearchRateLimitUsage[];
  settings: CoverSettingsValue;
}) {
  const [state, formAction, isPending] = useActionState(
    updateCoverSettingsAction,
    initialState,
  );
  const toastMessages = [
    ...(state.success ? [{ id: "success", tone: "success" as const, text: state.success }] : []),
    ...(state.error ? [{ id: "error", tone: "error" as const, text: state.error }] : []),
  ] satisfies AdminToast[];
  const usageByProviderCode = new Map(
    providerRateLimitUsage.map((usage) => [usage.providerCode, usage.used]),
  );

  return (
    <div className="grid gap-5">
      <AdminToasts messages={toastMessages} />

      <form
        action={formAction}
        className="grid gap-4 rounded-md border border-stone-200 bg-stone-50/60 p-4"
        noValidate
      >
        <fieldset className="grid gap-3 rounded-md border border-stone-200 bg-white p-3">
          <legend className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">
            Внешние запросы
          </legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <NumberField
              id="musicbrainz-http-interval-seconds"
              label="Интервал запросов MusicBrainz HTTP API, сек"
              name="musicbrainzHttpIntervalSeconds"
              min={MUSICBRAINZ_HTTP_INTERVAL_SECONDS.min}
              max={MUSICBRAINZ_HTTP_INTERVAL_SECONDS.max}
              defaultValue={String(providerRateLimits.find(limit => limit.providerCode === "musicbrainz")?.httpIntervalSeconds ?? MUSICBRAINZ_HTTP_INTERVAL_SECONDS.defaultValue)}
              disabled={isPending}
              description="Общая пауза между HTTP-запросами всех воркеров. По умолчанию 10 секунд. Не влияет на SQL, CAA и Wikimedia."
            />
            <NumberField
              id="provider-request-timeout-seconds"
              label="Таймаут запросов к внешним каталогам, сек"
              name="providerRequestTimeoutSeconds"
              min={COVER_SETTINGS_FORM_LIMITS.providerRequestTimeoutSeconds.min}
              max={COVER_SETTINGS_FORM_LIMITS.providerRequestTimeoutSeconds.max}
              defaultValue={formatProviderRequestTimeoutSeconds(
                settings.providerRequestTimeoutMs,
              )}
              disabled={isPending}
              description="Максимальное время ожидания ответа от внешнего каталога. При превышении запрос прерывается и провайдер считается временно недоступным."
            />
            <NumberField
              id="provider-response-max-mib"
              label="Максимальный размер JSON-ответа, МиБ"
              name="providerResponseMaxMib"
              min={COVER_SETTINGS_FORM_LIMITS.providerResponseMaxMib.min}
              max={COVER_SETTINGS_FORM_LIMITS.providerResponseMaxMib.max}
              defaultValue={settings.providerResponseMaxMib.toString()}
              disabled={isPending}
              description="Лимит на один JSON-ответ при загрузке снимков метаданных внешних каталогов, в том числе TMDB."
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {providerRateLimits.map((providerLimit) => (
              <NumberField
                key={providerLimit.providerCode}
                id={`cover-provider-daily-limit-${providerLimit.providerCode}`}
                label={COVER_PROVIDER_LABELS[providerLimit.providerCode]}
                name={`providerSearchesPerDay:${providerLimit.providerCode}`}
                min={COVER_SETTINGS_FORM_LIMITS.providerSearchesPerDay.min}
                max={COVER_SETTINGS_FORM_LIMITS.providerSearchesPerDay.max}
                defaultValue={providerLimit.searchesPerDay.toString()}
                disabled={isPending}
                description={formatProviderRateLimitUsage({
                  limit: providerLimit.searchesPerDay,
                  used: usageByProviderCode.get(providerLimit.providerCode) ?? null,
                })}
              />
            ))}
          </div>
        </fieldset>

        <fieldset className="grid gap-3 rounded-md border border-stone-200 bg-white p-3">
          <legend className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">
            Обложки
          </legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <NumberField
              id="cover-candidate-limit"
              label="Вариантов"
              name="candidateLimit"
              min={COVER_SETTINGS_FORM_LIMITS.candidateLimit.min}
              max={COVER_SETTINGS_FORM_LIMITS.candidateLimit.max}
              defaultValue={settings.candidateLimit.toString()}
              disabled={isPending}
            />
            <NumberField
              id="cover-tmdb-scan-limit"
              label="TMDB-скан"
              name="tmdbResultScanLimit"
              min={COVER_SETTINGS_FORM_LIMITS.tmdbResultScanLimit.min}
              max={COVER_SETTINGS_FORM_LIMITS.tmdbResultScanLimit.max}
              defaultValue={settings.tmdbResultScanLimit.toString()}
              disabled={isPending}
            />
            <NumberField
              id="cover-max-megabytes"
              label="Размер, МБ"
              name="coverMaxMegabytes"
              min={COVER_SETTINGS_FORM_LIMITS.coverMaxMegabytes.min}
              max={COVER_SETTINGS_FORM_LIMITS.coverMaxMegabytes.max}
              defaultValue={formatCoverMaxMegabytes(settings.coverMaxBytes)}
              disabled={isPending}
            />
          </div>
        </fieldset>

        <div>
          <Button type="submit" disabled={isPending}>
            <Save />
            {isPending ? "Сохраняем" : "Сохранить"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function NumberField({
  defaultValue,
  description,
  disabled,
  id,
  label,
  max,
  min,
  name,
}: {
  defaultValue: string;
  description?: string;
  disabled?: boolean;
  id: string;
  label: string;
  max: number;
  min: number;
  name: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        type="number"
        min={min}
        max={max}
        step="1"
        inputMode="numeric"
        defaultValue={defaultValue}
        disabled={disabled}
      />
      {description ? <p className="text-xs text-stone-500">{description}</p> : null}
    </div>
  );
}

function formatProviderRateLimitUsage({
  limit,
  used,
}: {
  limit: number;
  used: number | null;
}) {
  if (used === null) {
    return "Использование недоступно";
  }

  return used >= limit
    ? `Лимит исчерпан: ${used} из ${limit}`
    : `Использовано сегодня: ${used} из ${limit}`;
}
