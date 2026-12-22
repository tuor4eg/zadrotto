"use client";

import { ContactRound, Download, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { ArchiveTooltip } from "@/components/ui/archive-tooltip";
import { Button, buttonVariants } from "@/components/ui/button";
import { loadProfileCard } from "./action";
import type { ProfileCardData } from "./data";
import { exportPng, type CardSkinProps } from "./export";
import { defaultSkin } from "./default";

const skins = { [defaultSkin.id]: defaultSkin };

export function ProfileCardButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ArchiveTooltip label="Карточка профиля" portal>
        <Button variant="outline" size="icon" aria-label="Карточка профиля" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <ContactRound />
        </Button>
      </ArchiveTooltip>
      {open && <CardDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function CardDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<Promise<ProfileCardData> | null>(null);
  const [data, setData] = useState<ProfileCardData>();
  const [image, setImage] = useState<{ url: string; file: File }>();
  const [showSaveHint, setShowSaveHint] = useState(false);
  const [failed, setFailed] = useState(false);
  const Skin = skins.default.Component;

  useEffect(() => {
    dialog.current?.showModal();
    heading.current?.focus({ preventScroll: true });
    let active = true;
    request.current ??= loadProfileCard();
    void request.current.then(
      result => { if (active) setData(result); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, []);

  const onRender = useCallback<CardSkinProps["onRender"]>((render, signal) => {
    void exportPng(render, signal).then(blob => {
      if (signal.aborted) return;
      const src = URL.createObjectURL(blob);
      signal.addEventListener("abort", () => URL.revokeObjectURL(src), { once: true });
      setImage({ url: src, file: new File([blob], "geekoteka.png", { type: "image/png" }) });
    }).catch(() => { if (!signal.aborted) setFailed(true); });
  }, []);

  async function handleDownload(event: MouseEvent<HTMLAnchorElement>) {
    if (!image || !window.matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault();
    const payload = { files: [image.file] };
    try {
      if (navigator.share && navigator.canShare?.(payload)) {
        setShowSaveHint(false);
        await navigator.share(payload);
        return;
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
    }
    setShowSaveHint(true);
  }

  return (
    <dialog ref={dialog} onClose={onClose} aria-label="Карточка профиля"
      className="archive-paper-surface archive-panel m-auto w-[min(94vw,26rem)] max-h-[95dvh] overflow-y-auto! p-4 backdrop:bg-stone-950/55">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 ref={heading} tabIndex={-1} className="font-serif text-2xl outline-none">Карточка профиля</h2>
        <Button size="icon" variant="ghost" aria-label="Закрыть" onClick={() => dialog.current?.close()}><X /></Button>
      </div>
      {data && <Skin data={data} onRender={onRender} />}
      {failed ? <p role="alert">Не удалось создать карточку. Закройте окно и попробуйте ещё раз.</p> : image ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image.url} alt="Предпросмотр карточки профиля" className="mx-auto max-h-[max(10rem,calc(95dvh-9rem))] max-w-full border border-stone-400/40" />
          <a className={buttonVariants({ className: "mt-3 w-full" })} href={image.url} download={image.file.name} onClick={handleDownload}><Download />Скачать</a>
          {showSaveHint && <p role="status" className="mt-2 text-sm">Нажмите и удерживайте карточку, затем выберите сохранение изображения.</p>}
        </>
      ) : <p role="status">Готовим карточку…</p>}
    </dialog>
  );
}
