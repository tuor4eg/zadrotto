"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./new-year.module.css";
import { PaperPostcard, QuotePostcard } from "@/components/archive/quote-postcard";
import { USER_HUD_REFRESH_EVENT } from "@/lib/onboarding/model";
import { DEFAULT_EFFECTS, type SnowflakeSettings } from "@/lib/seasonal-skins/snowflake";
import { startSnowfall, type SnowMessage } from "./snowfall";
import { SnowCaps } from "./snow-caps";
import { Garland } from "./garland";

const bonusText = {
  classic: "+1 жизнь в текущем квизе!",
  mosaic: "+1 очко действия в текущем квизе!",
  "guess-all": "+1 бонусное очко к результату квиза!",
};

export default function NewYearSkin({ preview, effects = DEFAULT_EFFECTS }: { preview: boolean; effects?: SnowflakeSettings }) {
  const { fireworks, postcard, bonus, interval } = effects;
  const router = useRouter();
  const [message, setMessage] = useState<SnowMessage | null>(null);
  const close = useCallback(() => setMessage(null), []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const snowflake = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!canvas.current || !snowflake.current) return;
    return startSnowfall(canvas.current, snowflake.current, preview, { fireworks, postcard, bonus, interval }, (next) => {
      setMessage(next);
      if (!preview && "quizId" in next) {
        window.dispatchEvent(new CustomEvent(USER_HUD_REFRESH_EVENT, { detail: { quizId: next.quizId } }));
        router.refresh();
      }
    });
  }, [preview, router, fireworks, postcard, bonus, interval]);

  return (
    <>
      <canvas data-new-year={bonus > 0 && !preview ? true : undefined} ref={canvas} aria-hidden="true" className={styles.snowfall} />
      <button
        ref={snowflake}
        hidden
        type="button"
        aria-label="Поймать снежинку"
        className={styles.snowflake}
      >
        <svg width="34" height="34" viewBox="-18 -18 36 36" aria-hidden="true">
          {[0, 60, 120, 180, 240, 300].map((angle) => (
            <path
              key={angle}
              transform={`rotate(${angle})`}
              d="M0 0V-16 M-4 -14L0 -10L4 -14 M-3 -6L0 -4L3 -6"
              fill="none"
              stroke="white"
              strokeWidth="2"
              strokeLinecap="round"
            />
          ))}
        </svg>
      </button>
      {message && ("quote" in message ? <QuotePostcard {...message} onClose={close} /> : (
        <PaperPostcard
          x={message.x}
          y={message.y}
          title={message.revived ? "Второй шанс!" : "Счастливая снежинка!"}
          onClose={close}
        >
          <p aria-live="polite" className="my-4 flex items-center gap-3 font-serif text-lg leading-snug">
            <Sparkles aria-hidden className="size-7 shrink-0 fill-amber-300 text-amber-700" />
            {message.revived ? "Снежинка вернула вам одну попытку!" : bonusText[message.type]}
          </p>
          {preview && (
            <p className="mb-2 text-sm text-stone-600">
              Предпросмотр · Бонус не начислен
            </p>
          )}
          <Link href={`/quizzes/${message.quizId}`} onClick={close}
            className="block border-t border-dashed border-amber-900/35 pt-3 text-sm font-semibold hover:underline focus-visible:outline-2">
            Вернуться к квизу →
          </Link>
        </PaperPostcard>
      ))}
      <Garland />
      <SnowCaps />
    </>
  );
}
