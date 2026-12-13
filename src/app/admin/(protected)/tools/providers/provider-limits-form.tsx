"use client";

import { cn } from "@/lib/common/utils";
import type { ProviderDailyQuotaState } from "@/lib/covers/provider-quota-state";
import { ProviderQuotaBadges } from "./provider-quota-badges";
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
  dailyQuotas,
  manualUsage,
  backgroundUsage,
  settings,
}: {
  providerRateLimits: CoverProviderRateLimitValue[];
  dailyQuotas: readonly ProviderDailyQuotaState[];
  manualUsage: ProviderCoverSearchRateLimitUsage[];
  backgroundUsage: ProviderCoverSearchRateLimitUsage[];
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
  const quotaByProvider = new Map(dailyQuotas.map((quota) => [quota.providerCode, quota]));
  const manualUsageByProvider = new Map(manualUsage.map(({ providerCode, used }) => [providerCode, used]));
  const backgroundUsageByProvider = new Map(backgroundUsage.map(({ providerCode, used }) => [providerCode, used]));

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
          <div className="grid gap-4 sm:grid-cols-2">
            <NumberField
              id="provider-request-timeout-seconds"
              label="Таймаут запроса, сек"
              name="providerRequestTimeoutSeconds"
              min={COVER_SETTINGS_FORM_LIMITS.providerRequestTimeoutSeconds.min}
              max={COVER_SETTINGS_FORM_LIMITS.providerRequestTimeoutSeconds.max}
              defaultValue={formatProviderRequestTimeoutSeconds(
                settings.providerRequestTimeoutMs,
              )}
              disabled={isPending}
            />
            <NumberField
              id="provider-response-max-mib"
              label="Максимальный размер JSON-ответа, МиБ"
              name="providerResponseMaxMib"
              min={COVER_SETTINGS_FORM_LIMITS.providerResponseMaxMib.min}
              max={COVER_SETTINGS_FORM_LIMITS.providerResponseMaxMib.max}
              defaultValue={settings.providerResponseMaxMib.toString()}
              disabled={isPending}
            />
          </div>
        </fieldset>

        <div className="grid gap-4 lg:grid-cols-2">
          {providerRateLimits.map((providerLimit) => {
            const { providerCode, searchesPerDay, backgroundRequestsPerDay, backgroundRequestsPerSecond } = providerLimit;
            const quota = quotaByProvider.get(providerCode);
            return (
              <fieldset key={providerCode} className={cn("grid content-start gap-4 rounded-md border border-stone-200 bg-white p-3", (quota?.manual.exhausted || quota?.background.exhausted) && "border-red-200 bg-red-50/50")}>
                <legend className="px-1 text-sm font-semibold text-stone-700">
                  {COVER_PROVIDER_LABELS[providerCode]}
                </legend>
                <ProviderQuotaBadges quota={quota} />
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  <NumberField
                    id={`cover-provider-daily-limit-${providerCode}`}
                    exhausted={quota?.manual.exhausted}
                    label="Ручные запросы в сутки"
                    name={`providerSearchesPerDay:${providerCode}`}
                    min={COVER_SETTINGS_FORM_LIMITS.providerSearchesPerDay.min}
                    max={COVER_SETTINGS_FORM_LIMITS.providerSearchesPerDay.max}
                    defaultValue={String(searchesPerDay)}
                    disabled={isPending}
                    description={formatProviderRateLimitUsage(
                      searchesPerDay, manualUsageByProvider.get(providerCode) ?? null,
                    )}
                  />
                  <NumberField
                    id={`cover-provider-background-daily-limit-${providerCode}`}
                    exhausted={quota?.background.exhausted}
                    label="Фоновые запросы в сутки"
                    name={`providerBackgroundRequestsPerDay:${providerCode}`}
                    min={COVER_SETTINGS_FORM_LIMITS.providerBackgroundRequestsPerDay.min}
                    max={COVER_SETTINGS_FORM_LIMITS.providerBackgroundRequestsPerDay.max}
                    defaultValue={String(backgroundRequestsPerDay)}
                    disabled={isPending}
                    description={formatProviderRateLimitUsage(
                      backgroundRequestsPerDay, backgroundUsageByProvider.get(providerCode) ?? null,
                    )}
                  />
                  <NumberField
                    id={`cover-provider-background-second-limit-${providerCode}`}
                    label="Фоновые запросы в секунду"
                    name={`providerBackgroundRequestsPerSecond:${providerCode}`}
                    min={COVER_SETTINGS_FORM_LIMITS.providerBackgroundRequestsPerSecond.min}
                    max={COVER_SETTINGS_FORM_LIMITS.providerBackgroundRequestsPerSecond.max}
                    defaultValue={String(backgroundRequestsPerSecond)}
                    disabled={isPending}
                  />
                  {providerCode === "musicbrainz" ? (
                    <NumberField
                      id="musicbrainz-http-interval-seconds"
                      label="Интервал запросов HTTP API, сек"
                      name="musicbrainzHttpIntervalSeconds"
                      min={MUSICBRAINZ_HTTP_INTERVAL_SECONDS.min}
                      max={MUSICBRAINZ_HTTP_INTERVAL_SECONDS.max}
                      defaultValue={String(providerLimit.httpIntervalSeconds ?? MUSICBRAINZ_HTTP_INTERVAL_SECONDS.defaultValue)}
                      disabled={isPending}
                      description="Общая пауза между HTTP-запросами всех воркеров"
                    />
                  ) : null}
                  {providerCode === "tmdb" ? (
                    <NumberField
                      id="cover-tmdb-scan-limit"
                      label="Результатов для поиска обложек"
                      name="tmdbResultScanLimit"
                      min={COVER_SETTINGS_FORM_LIMITS.tmdbResultScanLimit.min}
                      max={COVER_SETTINGS_FORM_LIMITS.tmdbResultScanLimit.max}
                      defaultValue={String(settings.tmdbResultScanLimit)}
                      disabled={isPending}
                    />
                  ) : null}
                </div>
              </fieldset>
            );
          })}
        </div>

        <fieldset className="grid gap-3 rounded-md border border-stone-200 bg-white p-3">
          <legend className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">
            Обложки
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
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
  exhausted,
  description,
  disabled,
  id,
  label,
  max,
  min,
  name,
}: {
  defaultValue: string;
  exhausted?: boolean;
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
      <Label htmlFor={id} className={cn(exhausted && "text-red-700")}>{label}</Label>
      <Input
        id={id}
        className={cn(exhausted && "border-red-300 text-red-700 focus:border-red-500")}
        name={name}
        type="number"
        min={min}
        max={max}
        step="1"
        inputMode="numeric"
        defaultValue={defaultValue}
        disabled={disabled}
        aria-describedby={description ? `${id}-description` : undefined}
      />
      {description ? <p id={`${id}-description`} className={cn("text-xs text-stone-500", exhausted && "text-red-700")}>{description}</p> : null}
    </div>
  );
}

function formatProviderRateLimitUsage(limit: number, used: number | null) {
  return used === null ? "Расход недоступен" : `Расход за сутки — ${used} из ${limit}`;
}
