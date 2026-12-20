import { CircleHelp, Heart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AUTHOR_RATING_TONE_CLASS_NAMES } from "@/lib/ratings/tone";

import type { QuizType } from "@/lib/quizzes/model";
import { GuessAllSlot } from "./guess-all-slot";
import { GuessAllCounter } from "./quiz-lives-counter";

function SnowflakeRule({ type }: { type: QuizType }) {
  return (
    <li className="hidden [body:has(canvas[data-new-year])_&]:list-item">
      Поймайте снежинку во время игры. Один раз за квиз она может подарить
      {type === "guess-all" ? " +1 к итоговому счёту. Число найденных ответов не изменится." :
        ` ${type === "mosaic" ? "очко действия" : "жизнь"} даже сверх лимита. Если попытки закончились, до конца квиза можно вернуться в игру.`}
    </li>
  );
}

export function QuizRules({ type = "classic", budget = 10 }: { type?: QuizType; budget?: number }) {
  if (type === "guess-all") return <div className="mx-auto max-w-xl text-sm leading-6 text-stone-700">
    <ol className="list-decimal space-y-3 pl-5">
      <li>
        Прочитайте вопрос или рассмотрите картинку. Задача — найти все ответы до конца квиза.
        <div className="mt-2 text-center">
          <Button disabled variant="outline" className="archive-control-surface border-stone-300/80 font-mono text-xs uppercase tracking-wider text-stone-700 disabled:opacity-100">
            Начать игру
          </Button>
        </div>
      </li>
      <li>
        Выберите запись в поиске под вопросом или найдите её в архиве.
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <Button disabled variant="outline" className="archive-control-surface border-stone-300/80 font-mono text-xs uppercase tracking-wider text-stone-700 disabled:opacity-100">
            Продолжить поиск в архиве
          </Button>
          <Button disabled size="sm" variant="positive" className={`h-9 border px-4 font-mono uppercase tracking-[0.08em] disabled:opacity-100 ${AUTHOR_RATING_TONE_CLASS_NAMES.good}`}>
            Проверить догадку <CircleHelp />
          </Button>
        </div>
      </li>
      <li>
        Каждый новый ответ приносит одно очко. Если подходит несколько записей или целая серия, достаточно угадать одну из них. Повтор уже найденного ответа ничего не меняет.
        <div className="mt-3 flex flex-wrap justify-center gap-3">
          <GuessAllCounter points={0} total={null} />
          <GuessAllCounter points={1} total={5} />
        </div>
      </li>
      <li>
        Если число ответов известно, на месте каждого вопросительного знака появится угаданная запись. Если число скрыто, вы увидите только найденные записи.
        <div className="mt-2 flex justify-center"><GuessAllSlot /></div>
      </li>
      <li>После трёх ошибок подряд придётся подождать 30 секунд. Повтор неверной догадки тоже считается ошибкой.</li>
      <li>Найдёте все ответы — сразу победите. Когда время истечёт, откроются пропущенные ответы. Все набранные очки сохранятся.</li>
      <SnowflakeRule type={type} />
    </ol>
  </div>;
  if (type === "mosaic") return <div className="mx-auto max-w-xl text-sm leading-6 text-stone-700">
    <ol className="list-decimal space-y-3 pl-5">
      <li>
        Чтобы принять участие, нужно нажать следующую кнопку:
        <div className="mt-2 text-center">
          <Button
            className="archive-control-surface border-stone-300/80 font-mono text-xs uppercase tracking-wider text-stone-700 disabled:opacity-100"
            disabled
            variant="outline"
          >
            Начать игру
          </Button>
        </div>
      </li>
      <li>
        Дальше демонстрируется постер загаданного произведения, разделенный на закрытые квадраты, которые в случайном порядке переместили и повернули. Чтобы открыть квадрат нужно на него нажать, на это тратится очко действий.
      </li>
      <li>
        Как только вы узнали произведение, приходит черёд проверить свою догадку. Отыщите его в архиве и нажмите:
        <div className="mt-2 text-center">
          <Button
            className={`h-9 border px-4 font-mono uppercase tracking-[0.08em] disabled:opacity-100 ${AUTHOR_RATING_TONE_CLASS_NAMES.good}`}
            disabled
            size="sm"
            variant="positive"
          >
            Проверить догадку
            <CircleHelp />
          </Button>
        </div>
      </li>
      <li>
        На каждое задание даётся определённое число очков действий, зависящее от сложности вопроса. Кроме расхода их на открытие и перемещение квадратов они также снимаются по одному за каждую неправильную попытку отгадывания. За правильный ответ вы получаете именно столько очков, сколько их по итогу останется. Оставшиеся очки отображаются на экране в виде счетчика сердечек:
        <div className="mt-3 flex justify-center">
          <span aria-label={`Осталось очков: ${budget}`} className="archive-paper-surface flex items-center gap-1 rounded-full border border-red-900/25 bg-stone-50/90 px-3 py-2 shadow-sm">
            <Heart aria-hidden="true" className="size-5 shrink-0 fill-red-700 text-red-800 drop-shadow-sm" />
            <span aria-hidden="true" className="whitespace-nowrap font-medium tabular-nums text-red-900">× {budget}</span>
          </span>
        </div>
      </li>
      <SnowflakeRule type={type} />
    </ol>
  </div>;
  return (
          <div className="mx-auto max-w-xl text-sm leading-6 text-stone-700">
            <ol className="list-decimal space-y-3 pl-5">
              <li>
                Чтобы принять участие, нужно нажать следующую кнопку:
                <div className="mt-2 text-center">
                  <Button
                    className="archive-control-surface border-stone-300/80 font-mono text-xs uppercase tracking-wider text-stone-700 disabled:opacity-100"
                    disabled
                    variant="outline"
                  >
                    Искать ответ в архиве
                  </Button>
                </div>
              </li>
              <li>
                После этого в архиве нужно отыскать произведение, которое, на ваш взгляд, является ответом на вопрос, и нажать кнопку:
                <div className="mt-2 text-center">
                  <Button
                    className={`h-9 border px-4 font-mono uppercase tracking-[0.08em] disabled:opacity-100 ${AUTHOR_RATING_TONE_CLASS_NAMES.good}`}
                    disabled
                    size="sm"
                    variant="positive"
                  >
                    Проверить догадку
                    <CircleHelp />
                  </Button>
                </div>
              </li>
              <li>
                На угадывание даётся определённое число попыток, зависящее от сложности вопроса. За правильный ответ вы получаете столько очков, сколько осталось попыток. Оставшиеся попытки отображаются на экране в виде счетчика сердечек:
                <div className="mt-3 flex justify-center">
                  <span aria-label="Осталось попыток: 3" className="archive-paper-surface flex items-center gap-1 rounded-full border border-red-900/25 bg-stone-50/90 px-3 py-2 shadow-sm">
                    <Heart aria-hidden="true" className="size-5 shrink-0 fill-red-700 text-red-800 drop-shadow-sm" />
                    <span aria-hidden="true" className="whitespace-nowrap font-medium tabular-nums text-red-900">× 3</span>
                  </span>
                </div>
              </li>
              <SnowflakeRule type={type} />
            </ol>
          </div>
  );
}
