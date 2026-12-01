import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { JOB_QUEUES, type JobQueue, type JobPriority } from "@/lib/jobs/scheduling";
import { changeJobPriorityAction } from "./actions";

export const QUEUE_LABELS: Record<JobQueue, string> = { critical: "Доставка и события", interactive: "Точечные операции", background: "Фоновые операции" };
export const PRIORITY_LABELS = { 0: "Низкий", 1: "Обычный", 2: "Высокий" } as const;

export function JobSchedulingControls({ run, returnTo }: { run: { id: number; status: string; queue: string | null; priority: number | null }; returnTo: string }) {
  if (!run.queue || run.priority === null) return <p className="text-xs text-stone-500">До разделения очередей</p>;
  return <div className="space-y-2">
    <p className="text-xs text-stone-600">{QUEUE_LABELS[run.queue as JobQueue]} · {PRIORITY_LABELS[run.priority as JobPriority]}</p>
    {run.status === "queued" ? <form action={changeJobPriorityAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={run.id} /><input type="hidden" name="returnTo" value={returnTo} />
      <Select key={run.priority} aria-label={`Приоритет запуска ${run.id}`} name="priority" defaultValue={String(run.priority)} className="h-8 w-28 text-xs">
        {[2, 1, 0].map(priority => <option key={priority} value={priority}>{PRIORITY_LABELS[priority as JobPriority]}</option>)}
      </Select>
      <Button type="submit" size="sm" variant="outline">Сохранить</Button>
    </form> : null}
  </div>;
}

export function JobQueueFilters({ query }: { query: Record<string, string | undefined> }) {
  return <form method="get" className="flex flex-wrap items-end gap-3">
    {Object.entries(query).filter(([key, value]) => value && !["page", "queue", "priority", "priorityUpdated", "priorityError"].includes(key)).map(([key,value]) => <input key={key} type="hidden" name={key} value={value} />)}
    <label className="grid gap-1 text-sm">Очередь<Select name="queue" defaultValue={query.queue ?? ""}><option value="">Все очереди</option>{JOB_QUEUES.map(queue => <option key={queue} value={queue}>{QUEUE_LABELS[queue]}</option>)}</Select></label>
    <label className="grid gap-1 text-sm">Приоритет<Select name="priority" defaultValue={query.priority ?? ""}><option value="">Все приоритеты</option>{[2,1,0].map(priority => <option key={priority} value={priority}>{PRIORITY_LABELS[priority as JobPriority]}</option>)}</Select></label>
    <Button type="submit" variant="outline">Применить</Button>
  </form>;
}
