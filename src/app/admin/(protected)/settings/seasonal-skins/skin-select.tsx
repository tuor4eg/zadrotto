"use client";

import { ExternalLink, Plus, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { SearchInput } from "@/components/ui/search-input";
import { useTagSearch, type TagSearchOption } from "@/lib/tags/use-tag-search";
import { Button, buttonVariants } from "@/components/ui/button";
import { DEFAULT_EFFECTS, type SnowflakeSettings } from "@/lib/seasonal-skins/snowflake";
import { Input, Select } from "@/components/ui/form";
import { isSkinId, SKIN_NAMES } from "@/lib/seasonal-skins/model";

const effects = [
  ["fireworks", "Салют"],
  ["postcard", "Открытка"],
  ["bonus", "Бонус"],
] as const;

function fields(settings: SnowflakeSettings) {
  return {
    fireworks: String(settings.fireworks), postcard: String(settings.postcard),
    bonus: String(settings.bonus), interval: String(settings.interval),
  };
}

export function SkinSelect({ initialId, initialTags, initialEffects = DEFAULT_EFFECTS }: { initialEffects?: SnowflakeSettings; initialId: string | null; initialTags: TagSearchOption[] }) {
  const [skinId, setSkinId] = useState<string>(isSkinId(initialId) ? initialId : "");

  const [values, setValues] = useState(() => fields(initialEffects));
  const sum = effects.reduce((total, [key]) => total + Number(values[key]), 0);
  const group = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    group.current?.querySelector("input")?.setCustomValidity(sum === 100 ? "" : "Сумма вероятностей должна быть 100%.");
  }, [sum, skinId]);
  const [selected, setSelected] = useState(initialTags);
  const [query, setQuery] = useState("");
  const result = useTagSearch(query);
  const options = result?.items.filter(item => !selected.some(tag => tag.id === item.id));

  return (
    <>
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid grow gap-2 text-sm font-medium">
        Оформление
        <Select name="skinId" value={skinId} onChange={(event) => setSkinId(event.target.value)}>
          <option value="">Не выбрано</option>
          {Object.entries(SKIN_NAMES).map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </Select>
      </label>
      {isSkinId(skinId) && (
        <a
          className={buttonVariants({ variant: "outline" })}
          href={`/#seasonal-preview=${skinId}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Предпросмотр <ExternalLink aria-hidden />
        </a>
      )}
    </div>
    {skinId === "new-year" && (
      <fieldset ref={group} className="grid min-w-0 gap-3 border-t border-stone-200 pt-3">
        <legend className="pr-2 text-sm font-medium">Эффекты снежинок</legend>
        <div className="grid grid-cols-3 gap-2">
          {effects.map(([key, label]) => (
            <label key={key} className="grid min-w-0 gap-1 text-sm font-medium">
              {label}, %
              <Input type="number" min={0} max={100} step={1} required name={key}
                value={values[key]} aria-describedby="snowflake-sum"
                onChange={event => setValues({ ...values, [key]: event.target.value })} />
            </label>
          ))}
        </div>
        <p id="snowflake-sum" role="status" className={sum === 100 ? "text-sm text-stone-600" : "text-sm text-red-700"}>
          Сумма {Number(sum.toFixed(2))}%{sum !== 100 && " · должно быть 100%"}
        </p>
        <div className="flex flex-wrap gap-2">
          {effects.map(([key, label]) => (
            <Button key={key} type="button" size="sm" variant="outline"
              onClick={() => setValues({ ...values, fireworks: "0", postcard: "0", bonus: "0", [key]: "100" })}>
              Только {label.toLowerCase()}
            </Button>
          ))}
        </div>
        <label className="grid gap-1 text-sm font-medium">
          Множитель интервала
          <Input className="max-w-32" type="number" name="interval" min={1} max={10} step={0.1} required
            value={values.interval} onChange={event => setValues({ ...values, interval: event.target.value })} />
        </label>
        <p className="text-sm text-stone-600">При 1 снежинки появляются без паузы. При 1,5 пауза равна половине времени пролёта экрана.</p>
        <p className="text-sm text-stone-600">В предпросмотре участник активного квиза может увидеть бонус сколько угодно раз без начисления. На сайте недоступный бонус или цитату заменяет салют. Изменения вступят в силу после сохранения.</p>
        <Button type="button" size="sm" variant="secondary" className="h-auto min-h-8 justify-self-start whitespace-normal" onClick={() => setValues(fields(DEFAULT_EFFECTS))}>
          Восстановить значения по умолчанию
        </Button>
      </fieldset>
    )}
    {skinId === "new-year" && (
      <fieldset className="grid min-w-0 gap-2">
        <legend className="mb-1 text-sm font-medium">Теги для открыток со снежинками</legend>
        <p className="text-sm text-stone-500">Подойдут записи хотя бы с одним из выбранных публичных тегов. Без тегов вместо открытки сработает салют. В предпросмотре используются сохранённые теги.</p>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-stone-400" />
          <SearchInput aria-label="Поиск тегов для открыток" className="pl-9" placeholder="Найти тег"
            maxLength={80} value={query} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} />
        </div>
        {result && !options?.length && <p role="status" className="text-sm text-stone-500">{result.error ?? "Нет новых совпадений"}</p>}
        {!!options?.length && <div className="flex flex-wrap gap-2">
          {options.map(tag => (
            <Button key={tag.id} size="sm" variant="outline" type="button" className="h-auto min-h-8 rounded-full [overflow-wrap:anywhere]"
              onClick={() => { setSelected([...selected, tag]); setQuery(""); }}>
              <Plus aria-hidden />{tag.title}
            </Button>
          ))}
        </div>}
        <div className="flex flex-wrap gap-2">
          {selected.map(tag => (
            <span key={tag.id} className="min-w-0">
              <input type="hidden" name="quoteTagId" value={tag.id} />
              <Button type="button" size="sm" variant="secondary" className="h-auto min-h-8 rounded-full [overflow-wrap:anywhere]"
                aria-label={`Убрать тег «${tag.title}»`} onClick={() => setSelected(selected.filter(item => item.id !== tag.id))}>
                {tag.title}<X aria-hidden />
              </Button>
            </span>
          ))}
        </div>
      </fieldset>
    )}
    </>
  );
}
