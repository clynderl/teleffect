// Compile against the emitted declarations, including invalid consumer calls.
import { useTelegramQuery, useTelegramMutation, type TelegramResult } from "@teleffect/react"
import { contract } from "@teleffect/rpc"
import * as Schema from "effect/Schema"

const spec = contract("schedule", Schema.Struct({ when: Schema.DateFromString }), Schema.Int)
export function useSchedule() {
  const query = useTelegramQuery(spec, { when: new Date(0) })
  const mutation = useTelegramMutation(spec)
  // @ts-expect-error callers supply the decoded Date
  useTelegramQuery(spec, { when: "2026-12-31" })
  const data: number | undefined = query.data
  // @ts-expect-error query output is a number
  const name: string | undefined = query.data
  const message: string | undefined =
    query.error?._tag === "EndpointError" ? query.error.message : undefined
  const submit = (): Promise<TelegramResult<number>> => mutation.mutate({ when: new Date(0) })
  // @ts-expect-error mutation input must include when
  const invalid = () => mutation.mutate({})
  return { data, message, name, submit, invalid }
}
