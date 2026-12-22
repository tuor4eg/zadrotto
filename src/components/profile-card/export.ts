import { encodeTierCanvas } from "@/lib/tier-lists/export-encode";
import type { ProfileCardData } from "./data";

export type CardSkinProps = {
  data: ProfileCardData;
  onRender: (canvas: Promise<HTMLCanvasElement>, signal: AbortSignal) => void;
};

export async function exportPng(render: Promise<HTMLCanvasElement>, signal: AbortSignal) {
  const canvas = await render;
  try {
    signal.throwIfAborted();
    return await encodeTierCanvas(canvas, signal);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export async function loadImage(src: string | null, signal: AbortSignal) {
  if (!src || signal.aborted) return null;
  const image = new Image();
  image.crossOrigin = "anonymous";
  const cancel = () => image.removeAttribute("src");
  const timeout = setTimeout(cancel, 10000);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    image.src = src;
    await image.decode();
    return image;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
  }
}
