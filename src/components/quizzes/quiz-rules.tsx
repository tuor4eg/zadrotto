import { CircleHelp, Heart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AUTHOR_RATING_TONE_CLASS_NAMES } from "@/lib/ratings/tone";

import type { QuizType } from "@/lib/quizzes/model";
import { GuessAllSlot } from "./guess-all-slot";
import { GuessAllCounter } from "./quiz-lives-counter";

import { MOSAIC_BUDGET, MOSAIC_CELLS } from "@/lib/quizzes/mosaic";

export function QuizRules({ type = "classic", budget }: { type?: QuizType; budget?: number }) {
  const mosaic = type === "mosaic";
  const limit = budget ?? (mosaic ? MOSAIC_BUDGET : 3);

  return <div className="mx-auto max-w-xl text-sm leading-6 text-stone-700">
    <ol className="list-decimal space-y-3 pl-5">
      <li>
        {type === "guess-all" ? "Найдите все ответы до конца квиза." :
          mosaic ? "Угадайте произведение по фрагментам постера." :
          "Угадайте произведение по подсказке в квизе."} Для начала нажмите
        <div className="mt-2 text-center">
          <Button disabled variant="outline" className="archive-control-surface border-stone-300/80 font-mono text-xs uppercase tracking-wider text-stone-700 disabled:opacity-100">
            Начать игру
          </Button>
        </div>
      </li>
      {mosaic && <li>
        Постер разделён на {MOSAIC_CELLS} фрагмента. Они перемешаны и повёрнуты случайным образом.
        Нажмите на закрытый фрагмент, чтобы открыть его. Собирать постер не нужно.
      </li>}
      <li>
        Введите название в поле поиска прямо в квизе и выберите запись из списка.
        Можно также найти запись в архиве.
        <div className="mt-2 text-center">
          <Button disabled variant="outline" className="archive-control-surface border-stone-300/80 font-mono text-xs uppercase tracking-wider text-stone-700 disabled:opacity-100">
            Продолжить поиск в архиве
          </Button>
        </div>
      </li>
      <li>
        Чтобы отправить ответ, нажмите
        <div className="mt-2 text-center">
          <Button disabled size="sm" variant="positive" className={`h-9 border px-4 font-mono uppercase tracking-[0.08em] disabled:opacity-100 ${AUTHOR_RATING_TONE_CLASS_NAMES.good}`}>
            Проверить догадку <CircleHelp />
          </Button>
        </div>
      </li>
      {type === "guess-all" ? <>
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
      </> : <li>
        {mosaic ? (
          <>Каждый открытый фрагмент и каждая ошибка стоят одной жизни. Оставьте хотя бы одну жизнь для ответа.
          Если угадаете, получите столько очков, сколько жизней осталось.</>
        ) : (
          <>Каждая ошибка отнимает одну попытку. Если угадаете, получите столько очков, сколько попыток осталось.</>
        )}
        <div className="mt-3 flex justify-center">
          <span aria-label={`В начале игры осталось ${mosaic ? "жизней" : "попыток"}: ${limit}`} className="archive-paper-surface flex items-center gap-1 rounded-full border border-red-900/25 bg-stone-50/90 px-3 py-2 shadow-sm">
            <Heart aria-hidden="true" className="size-5 shrink-0 fill-red-700 text-red-800 drop-shadow-sm" />
            <span aria-hidden="true" className="whitespace-nowrap font-medium tabular-nums text-red-900">× {limit}</span>
          </span>
        </div>
      </li>}
    </ol>
  </div>;
}
