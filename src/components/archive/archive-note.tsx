"use client";

import { useState } from "react";

export const ARCHIVE_NOTE_PREVIEW_LENGTH = 500;
const ARCHIVE_NOTE_MIN_HIDDEN_LENGTH = 250;

type ArchiveNoteProps = {
  text?: string | null;
  heading?: string;
  maxWidthClassName?: string;
  collapsible?: boolean;
};

export function getArchiveNotePreview(
  text: string,
  maxLength = ARCHIVE_NOTE_PREVIEW_LENGTH,
) {
  if (text.length <= maxLength) {
    return null;
  }

  const preview = text.slice(0, maxLength);
  const lastWhitespaceIndex = preview.search(/\s+\S*$/);
  const previewText = preview.slice(0, lastWhitespaceIndex > 0 ? lastWhitespaceIndex : maxLength).trimEnd();

  if (text.length - previewText.length < ARCHIVE_NOTE_MIN_HIDDEN_LENGTH) {
    return null;
  }

  return `${previewText}…`;
}

export function ArchiveNote({ heading = "Про что", text, maxWidthClassName = "max-w-[620px]", collapsible = true }: ArchiveNoteProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const visibleText = text?.trim() || "Здесь пока пусто...";
  const preview = collapsible ? getArchiveNotePreview(visibleText) : null;
  const displayedText = preview && !isExpanded ? preview : visibleText;
  const paragraphs = displayedText.split(/\r?\n/).filter((paragraph) => paragraph.trim().length > 0);

  return (
    <div className={`archive-notebook-note mx-auto w-full ${maxWidthClassName}`}>
      <div className="archive-notebook-tape" aria-hidden="true" />
      <div className="media-carrier-font-streaming mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-stone-500">
        {heading}
      </div>
      <div className="media-carrier-font-streaming space-y-4 [overflow-wrap:anywhere] text-[15px] leading-6 text-stone-800 sm:text-base sm:leading-7">
        {paragraphs.map((paragraph, index) => (
        <p key={index} className="whitespace-pre-wrap">
        {paragraph}
        {preview && index === paragraphs.length - 1 ? (
          <>
            {" "}
            <button
              type="button"
              className="font-semibold text-red-800 underline decoration-red-800/40 underline-offset-4 transition-colors hover:text-red-950 hover:decoration-red-950 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-800"
              aria-expanded={isExpanded}
              onClick={() => setIsExpanded((currentValue) => !currentValue)}
            >
              {isExpanded ? "Свернуть" : "Развернуть"}
            </button>
          </>
        ) : null}
        </p>
        ))}
      </div>
    </div>
  );
}
