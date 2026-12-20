"use client";

import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { Input, Label, Textarea } from "@/components/ui/form";
import { QUOTE_ATTRIBUTION_LIMIT, QUOTE_TEXT_LIMIT, type MediaItemQuote } from "@/lib/media/quotes";
import { changeQuoteAction } from "./quote-actions";

function SubmitQuote({ editing, empty }: { editing: boolean; empty: boolean }) {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" disabled={empty || pending}>{editing ? "Сохранить" : "Добавить цитату"}</Button>;
}

export function MediaQuotesTab({ mediaItemId, quotes }: { mediaItemId: number; quotes: MediaItemQuote[] }) {
  const [draft, setDraft] = useState({ text: "", attribution: "" });
  const [editing, setEditing] = useState<MediaItemQuote | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const text = editing?.text ?? draft.text;
  const attribution = editing ? editing.attribution ?? "" : draft.attribution;

  function setFields(fields: typeof draft) {
    if (editing) setEditing({ ...editing, ...fields });
    else setDraft(fields);
  }

  return (
    <div className="grid gap-5">
      <form className="grid gap-3" action={changeQuoteAction.bind(null, mediaItemId, editing?.id ?? null, "save")}>
        <Label className="grid gap-2">
          <span className="flex justify-between">Текст цитаты <span>{text.length} / {QUOTE_TEXT_LIMIT}</span></span>
          <Textarea ref={textarea} name="text" required rows={3} maxLength={QUOTE_TEXT_LIMIT} value={text} onChange={event => setFields({ text: event.target.value, attribution })} />
        </Label>
        <Label className="grid gap-2">
          <span className="flex justify-between">Персонаж или автор (необязательно) <span>{attribution.length} / {QUOTE_ATTRIBUTION_LIMIT}</span></span>
          <Input name="attribution" maxLength={QUOTE_ATTRIBUTION_LIMIT} value={attribution} onChange={event => setFields({ text, attribution: event.target.value })} />
        </Label>
        <div className="flex gap-2">
          <SubmitQuote editing={Boolean(editing)} empty={!text.trim()} />
          {editing && <Button type="button" size="sm" variant="outline" onClick={() => setEditing(null)}>Отмена</Button>}
        </div>
      </form>
      {quotes.map(quote => (
        <div className="grid gap-2 border-t border-stone-200 pt-4 [overflow-wrap:anywhere]" key={quote.id}>
          <blockquote className="whitespace-pre-wrap">{quote.text}</blockquote>
          {quote.attribution && <p className="text-sm text-stone-600">— {quote.attribution}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" disabled={editing?.id === quote.id}
              onClick={() => {
                setEditing(quote);
                textarea.current?.focus();
              }}>
              Редактировать
            </Button>
            <ConfirmAction action={changeQuoteAction.bind(null, mediaItemId, quote.id, "delete")}
              triggerLabel="Удалить" title="Удалить цитату?" description={quote.text} confirmLabel="Удалить" />
          </div>
        </div>
      ))}
    </div>
  );
}
