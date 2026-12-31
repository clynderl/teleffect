// Keep webhook URLs, free-form errors and schedule inputs out of diagnostics.
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}
function count(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw Error("Invalid Telegram status counter")
  return value
}
function flag(value: unknown) {
  if (typeof value !== "boolean") throw Error("Invalid Telegram status flag")
  return value
}
function updates(value: unknown) {
  if (!Array.isArray(value) || value.some((k) => typeof k !== "string" || !/^[a-z_]+$/.test(k)))
    throw Error("Invalid Telegram update names")
  return (value as string[]).slice().sort()
}
export function decodeStatus(appId: string, webhook: unknown, tasks: unknown) {
  if (!record(webhook) || !record(webhook.expected) || !record(tasks) || !record(tasks.queue))
    throw Error("Incomplete Telegram status")
  const schedules = tasks.schedules
  if (!record(schedules) && !(Array.isArray(schedules) && schedules.length === 0))
    throw Error("Incomplete Telegram schedules")
  return {
    appId,
    webhook: {
      inSync: flag(webhook.in_sync),
      pending: count(webhook.pending_update_count),
      updates: updates(webhook.allowed_updates),
      expected: updates(webhook.expected.allowed_updates),
      lastErrorAt: webhook.last_error_date == null ? null : count(webhook.last_error_date),
    },
    queue: {
      inSync: flag(tasks.in_sync),
      pending: count(tasks.queue.pending),
      running: count(tasks.queue.running),
    },
    schedules: Object.keys(schedules)
      .sort()
      .map((name) => {
        const item: unknown = (schedules as Record<string, unknown>)[name]
        if (
          !record(item) ||
          !/^[\w-]+$/.test(name) ||
          typeof item.task !== "string" ||
          !/^[A-Za-z_]\w*$/.test(item.task) ||
          typeof item.cron !== "string" ||
          !/^[\w*,/ \t-]+$/.test(item.cron)
        )
          throw Error("Invalid Telegram schedule")
        return {
          name,
          task: item.task,
          cron: item.cron,
          enabled: item.enabled === undefined ? true : flag(item.enabled),
          running: flag(item.running ?? false),
          paused: flag(item.paused ?? false),
          nextRun: item.next_run == null ? null : count(item.next_run),
        }
      }),
  }
}
export type Status = ReturnType<typeof decodeStatus>
