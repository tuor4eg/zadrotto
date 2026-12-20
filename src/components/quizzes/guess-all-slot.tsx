import { CircleHelp } from "lucide-react";

export function GuessAllSlot() {
  return <div role="img" aria-label="Ответ пока не найден"
    className="grid aspect-[2/3] w-32 shrink-0 place-items-center rounded-md border border-dashed border-stone-400 bg-stone-900/5 text-stone-500 sm:w-36">
    <CircleHelp className="size-10" aria-hidden="true" />
  </div>;
}
