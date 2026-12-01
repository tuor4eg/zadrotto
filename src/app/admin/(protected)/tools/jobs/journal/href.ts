import type { JobRunStatus } from "@/lib/jobs/model"

export function buildJobJournalHref(input: {
  queue?: string
  priority?: number
  type?: string
  job?: string
  status?: JobRunStatus
  page?: number
  pageSize?: number
}) {
  const params = new URLSearchParams()
  if (input.queue) params.set("queue", input.queue)
  if (input.priority !== undefined) params.set("priority", String(input.priority))
  if (input.type) params.set("type", input.type)
  if (input.job && input.job !== "all") params.set("job", input.job)
  if (input.status) params.set("status", input.status)
  if (input.page && input.page > 1) params.set("page", String(input.page))
  if (input.pageSize && input.pageSize !== 25) params.set("pageSize", String(input.pageSize))
  const query = params.toString()
  return query ? `/admin/tools/jobs/journal?${query}` : "/admin/tools/jobs/journal"
}
