"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import Link from "next/link";

import { AchievementImagePicker } from "@/components/achievements/achievement-image-picker";
import type { AdminAnswerGroup } from "@/db/queries/quiz-answer-groups";
import type { SearchableFranchiseOption } from "@/components/ui/searchable-franchise-select";
import { AnswerGroupsEditor } from "./answer-groups-editor";
import { QUIZ_MECHANICS, type QuizType } from "@/lib/quizzes/mechanics";
import { MosaicPreview } from "@/components/quizzes/mosaic-preview";
import { QuizAnswerPicker } from "@/components/quizzes/quiz-answer-picker";
import { runServerActionWithImageUploadGuard } from "@/components/forms/image-upload-form";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import type { MediaTypeOption } from "@/lib/media/types";
import { formatMoscowDateTimeLocal } from "@/lib/quizzes/admin-time";
import { AdminToasts, type AdminToast } from "../admin-toasts";
import type { QuizFormState } from "./actions";

type Quiz = {
  id: number;
  type: QuizType;
  config: { seed: number } | { showTotal: boolean } | null;
  publishedAt: Date | null;
  question: string | null;
  comment: string | null;
  hintFormat: "audio" | "image";
  audioUrl: string | null;
  imageUrl: string | null;
  answerMediaItemId: number;
  answerTitle: string;
  answerMediaType: string;
  mediaTypes: string[];
  startsAt: Date;
  endsAt: Date;
  attemptLimit: number;
  hasAnswers: boolean;
  hasParticipants: boolean;
  enabled: boolean;
};

type QuizFormProps = {
  action: (state: QuizFormState, formData: FormData) => Promise<QuizFormState>;
  defaultEndsAt?: Date;
  defaultStartsAt?: Date;
  initialGroups?: AdminAnswerGroup[];
  series: SearchableFranchiseOption[];
  item?: Quiz | null;
  mediaTypes: MediaTypeOption[];
  questionTemplates?: Array<{ id: number; name: string; question: string }>;
};

const inputClass = "h-10 rounded-md border border-stone-300 px-3";

export function QuizForm({
  action,
  defaultEndsAt,
  defaultStartsAt,
  item,
  mediaTypes,
  initialGroups = [],
  series,
  questionTemplates = [],
}: QuizFormProps) {
  const [state, formAction, actionPending] = useActionState(async (current: QuizFormState, formData: FormData) => {
    return runServerActionWithImageUploadGuard(
      () => action(current, formData),
      (message) => ({ error: message, submissionId: Date.now() }),
    )
  }, {
    error: null,
    submissionId: 0,
  });
  const [transitionPending, startTransition] = useTransition();
  const [type, setType] = useState<QuizType>(item?.type ?? "classic");
  const [format, setFormat] = useState(item?.hintFormat ?? "image");
  const audio = type === "classic" && format === "audio";
  const [limit, setLimit] = useState(String(item?.attemptLimit ?? 3));
  const previewBudget = Number.isInteger(Number(limit)) && Number(limit) >= 1 && Number(limit) <= 10 ? Number(limit) : 10;
  const [seed, setSeed] = useState(item?.config && "seed" in item.config ? item.config.seed : 0);
  const [answerId, setAnswerId] = useState<number | null>(item?.answerMediaItemId ?? null);
  const [enabled, setEnabled] = useState(item?.enabled ?? true);
  const guessLocked = item?.type === "guess-all" && !!(item.hasParticipants || item.publishedAt);
  const configurationLocked = guessLocked || !!(item?.type === "mosaic" && item.publishedAt);
  const answerLocked = !!item?.hasAnswers || configurationLocked;
  function regenerateSeed() { setSeed(crypto.getRandomValues(new Uint32Array(1))[0]); }
  const [question, setQuestion] = useState(item?.question ?? "");
  const [pendingQuestionTemplate, setPendingQuestionTemplate] = useState<
    NonNullable<QuizFormProps["questionTemplates"]>[number] | null
  >(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [selectedMediaTypes, setSelectedMediaTypes] = useState(item?.mediaTypes ?? []);
  const allMediaTypesSelected = mediaTypes.length > 0 && selectedMediaTypes.length === mediaTypes.length;
  const isPending = actionPending || transitionPending;
  const toastMessages = state.error
    ? [{ id: `quiz-save-${state.submissionId}`, tone: "error" as const, text: state.error }]
    : [] satisfies AdminToast[];

  return (
    <form
      action={formAction}
      className="grid max-w-3xl gap-5 rounded-md border bg-white p-5"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        // Server Actions can give an empty file input a synthetic filename.
        const file = data.get("audioFile");
        if (file instanceof File && !file.name && !file.size) data.delete("audioFile");
        startTransition(() => formAction(data));
      }}
    >
      <AdminToasts messages={toastMessages} />
      {item ? <input type="hidden" name="quizId" value={item.id} /> : null}

      <div className="grid gap-2">
        <label htmlFor="quizType" className="text-sm font-medium">Тип квиза</label>
        <select id="quizType" name="type" className={inputClass} value={type} disabled={configurationLocked || item?.hasParticipants}
          onChange={(event) => { const next = event.target.value as QuizType; setType(next); setLimit(String(next === "mosaic" ? 10 : 3)); if (next === "mosaic") { regenerateSeed(); setEnabled(false); } }}>
          {Object.entries(QUIZ_MECHANICS).map(([code, mechanic]) => <option key={code} value={code}>{code === "classic" && audio ? "Угадай мелодию" : mechanic.label}</option>)}
        </select>
        {configurationLocked || item?.hasParticipants ? <input type="hidden" name="type" value={type} /> : null}
        {type === "mosaic" ? <input type="hidden" name="seed" value={seed} /> : null}
      </div>
      {!guessLocked && <div className="grid gap-2">
          <label htmlFor="questionTemplate" className="text-sm font-medium">Шаблон вопроса</label>
          <select
            className={inputClass}
            disabled={questionTemplates.length === 0}
            id="questionTemplate"
            onChange={(event) => {
              const nextTemplateId = event.currentTarget.value;
              const template = questionTemplates.find(({ id }) => String(id) === nextTemplateId);
              if (!template) {
                setSelectedTemplateId("");
                return;
              }

              if (question.trim() && question !== template.question) {
                setPendingQuestionTemplate(template);
                setSelectedTemplateId("");
                return;
              }

              setQuestion(template.question);
              setSelectedTemplateId(nextTemplateId);
            }}
            value={selectedTemplateId}
          >
            <option value="">Без шаблона</option>
            {questionTemplates.map((template) => (
              <option key={template.id} value={template.id}>{template.name}</option>
            ))}
          </select>
          {questionTemplates.length === 0 ? (
            <p className="text-xs text-stone-500">
              Шаблонов пока нет.{" "}
              <Link className="underline underline-offset-2" href="/admin/settings/quizzes">
                Настроить шаблоны
              </Link>
            </p>
          ) : (
            <p className="text-xs text-stone-500">Шаблон только подставляет текст — вопрос можно изменить перед сохранением.</p>
          )}
      </div>}

      <div className="grid gap-2">
        <label htmlFor="question" className="text-sm font-medium">Вопрос</label>
        <textarea
          className="min-h-24 rounded-md border border-stone-300 p-3"
          id="question"
          name="question"
          readOnly={guessLocked}
          onChange={(event) => {
            setQuestion(event.currentTarget.value);
            setSelectedTemplateId("");
          }}
          value={question}
        />
      </div>

      <div className="grid gap-2">
        <label htmlFor="comment" className="text-sm font-medium">{type !== "classic" ? "Комментарий после завершения" : "Комментарий после правильного ответа"}</label>
        <textarea
          className="min-h-24 rounded-md border border-stone-300 p-3"
          id="comment"
          name="comment"
          maxLength={2000}
          defaultValue={item?.comment ?? ""}
        />
        <p className="text-xs text-stone-500">{type !== "classic" ? "Необязательно. Будет показан после завершения раунда." : "Необязательно. Будет показан после правильного ответа."}</p>
      </div>

      {type === "classic" && <div className="grid gap-2">
        <label htmlFor="hintFormat" className="text-sm font-medium">Формат подсказки</label>
        <select id="hintFormat" name="hintFormat" className={inputClass} value={format}
          onChange={(event) => setFormat(event.target.value === "audio" ? "audio" : "image")}>
          <option value="image">Изображение</option>
          <option value="audio">Аудио · Угадай мелодию</option>
        </select>
      </div>}
      {audio ? <AudioPicker initialUrl={item?.audioUrl} /> : type !== "mosaic" ? <div className="grid gap-2">
        <span className="text-sm font-medium">Изображение</span>
        {guessLocked ? (item?.imageUrl ? <Link className="text-sm underline" href={item.imageUrl}>Посмотреть изображение</Link> : <span>Без изображения</span>) : <AchievementImagePicker
          inputId="quiz-image"
          initialImageUrl={item?.type === "mosaic" ? null : item?.imageUrl ?? null}
          variant="quiz"
        />}
      </div> : null}

      {type !== "guess-all" && <div className="grid gap-2">
        <span className="text-sm font-medium">Правильная запись</span>
        {answerLocked && item ? (
          <>
            <input type="hidden" name="answerMediaItemId" value={item.answerMediaItemId} />
            <p className="rounded-md border border-stone-200 bg-stone-100 px-3 py-2 text-sm text-stone-700">
              {item.answerTitle} · {mediaTypes.find((type) => type.code === item.answerMediaType)?.name ?? item.answerMediaType}
            </p>
          </>
        ) : (
          <QuizAnswerPicker
            onSelect={(selected) => setAnswerId(selected?.id ?? null)}
            allowedMediaTypes={selectedMediaTypes}
            mediaTypes={mediaTypes}
            initial={item?.answerMediaItemId ? {
              id: item.answerMediaItemId,
              title: item.answerTitle,
              originalTitle: null,
              releaseYear: null,
              mediaType: item.answerMediaType,
            } : null}
          />
        )}
      </div>}

      {type === "mosaic" && answerId ? <MosaicPreview key={`${answerId}:${seed}:${previewBudget}`} seed={seed} budget={previewBudget} locked={configurationLocked}
        imageUrl={item?.type === "mosaic" && answerId === item.answerMediaItemId && item.imageUrl ? item.imageUrl : `/api/admin/quizzes/poster?id=${answerId}`}
        onRegenerate={regenerateSeed} /> : null}

      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Допустимые типы</legend>
        <p className="text-xs text-stone-500">
          Выберите хотя бы один тип записей, среди которых можно искать ответ.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
            <input
              type="checkbox"
              checked={allMediaTypesSelected}
              disabled={answerLocked ?? false}
              onChange={(event) => {
                setSelectedMediaTypes(event.currentTarget.checked ? mediaTypes.map((type) => type.code) : []);
              }}
            />
            Все
          </label>
          {mediaTypes.map((type) => (
            <label key={type.code} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="mediaTypes"
                value={type.code}
                checked={selectedMediaTypes.includes(type.code)}
                disabled={answerLocked ?? false}
                onChange={(event) => {
                  const checked = event.currentTarget.checked
                  setSelectedMediaTypes((current) =>
                    checked
                      ? [...current, type.code]
                      : current.filter((code) => code !== type.code),
                  )
                }}
              />
              {type.name}
            </label>
          ))}
        </div>
        {answerLocked ? (
          <>
            {selectedMediaTypes.map((mediaType) => <input key={mediaType} type="hidden" name="mediaTypes" value={mediaType} />)}
            <p className="text-xs text-stone-500">{guessLocked ? "Условия заблокированы после присоединения первого участника." : configurationLocked ? "Игровая конфигурация зафиксирована при публикации." : "Правильная запись и допустимые типы заблокированы после первого ответа участника."}</p>
          </>
        ) : null}
      </fieldset>

      {type === "guess-all" && <AnswerGroupsEditor
        initial={initialGroups}
        series={series}
        locked={guessLocked}
        mediaTypes={mediaTypes}
        allowed={selectedMediaTypes}
        typesChanged={!!item && (selectedMediaTypes.length !== item.mediaTypes.length || selectedMediaTypes.some(code => !item.mediaTypes.includes(code)))}
        initialShowTotal={item?.config && "showTotal" in item.config ? item.config.showTotal : true}
      />}

      <div className="grid gap-4 sm:grid-cols-2">
        <DateTimePicker
          defaultValue={formatMoscowDateTimeLocal(item?.startsAt ?? defaultStartsAt)}
          label="Начало"
          name="startsAt"
          timeZoneLabel="МСК"
        />
        <DateTimePicker
          defaultValue={formatMoscowDateTimeLocal(item?.endsAt ?? defaultEndsAt)}
          label="Окончание"
          name="endsAt"
          timeZoneLabel="МСК"
        />
      </div>

      {type !== "guess-all" && <div className="grid max-w-xs gap-2">
        <label htmlFor="attemptLimit" className="text-sm font-medium">{type === "mosaic" ? "Количество очков" : "Количество попыток"}</label>
        <input
          className={inputClass}
          id="attemptLimit"
          name="attemptLimit"
          type="number"
          min={1}
          max={10}
          step={1}
          value={limit}
          onChange={(event) => setLimit(event.target.value)}
          disabled={item?.hasParticipants ?? false}
          required
        />
        {item?.hasParticipants ? (
          <><input type="hidden" name="attemptLimit" value={item.attemptLimit} /><p className="text-xs text-stone-500">Лимит нельзя изменить после присоединения участника.</p></>
        ) : null}
        {type === "mosaic" ? <p className="text-xs text-stone-500">Открытие клетки и неверный ответ стоят по 1 очку.</p> : null}
      </div>}

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="enabled"
          value="1"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        Включён
      </label>

      <p className="text-xs text-stone-500">
        {type === "mosaic" ? "Выберите запись с доступной обложкой. Первое включение навсегда фиксирует постер, ответ и раскладку." : audio ? "Загрузите MP3. Текст вопроса необязателен." : "Нужно заполнить вопрос или добавить изображение."}
      </p>
      {pendingQuestionTemplate ? (
        <ConfirmDialog
          description="Текущий текст вопроса будет заменён текстом выбранного шаблона."
          onClose={() => setPendingQuestionTemplate(null)}
          title="Заменить вопрос?"
        >
          <Button
            onClick={() => {
              setQuestion(pendingQuestionTemplate.question);
              setSelectedTemplateId(String(pendingQuestionTemplate.id));
              setPendingQuestionTemplate(null);
            }}
            type="button"
          >
            Заменить
          </Button>
        </ConfirmDialog>
      ) : null}
      <Button type="submit" disabled={isPending || selectedMediaTypes.length === 0}>
        {isPending ? "Сохраняем…" : "Сохранить"}
      </Button>
    </form>
  );
}

function AudioPicker({ initialUrl }: { initialUrl?: string | null }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const src = preview ?? initialUrl;
  return (
    <div className="grid min-w-0 gap-2">
      <label htmlFor="audioFile" className="text-sm font-medium">MP3 до 2 МБ</label>
      <input id="audioFile" name="audioFile" type="file" accept=".mp3,audio/mpeg" required={!initialUrl}
        className={inputClass} onChange={(event) => {
          const file = event.target.files?.[0];
          const tooLarge = !!file && file.size > 2 * 1024 * 1024;
          event.target.setCustomValidity(tooLarge ? "Выберите файл до 2 МБ." : "");
          setError(tooLarge);
          setPreview(file && !tooLarge ? URL.createObjectURL(file) : null);
        }} />
      {error ? <p role="alert" className="text-sm text-red-700">Файл больше 2 МБ.</p> : null}
      {src && !error ? <audio controls preload="metadata" src={src} className="max-w-full" /> : null}
    </div>
  );
}
