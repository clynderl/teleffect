import * as Effect from "effect/Effect"
import type { Services } from "./index.js"

export type Route<I, E> = {
  when: (input: I) => boolean
  run: (input: I) => Effect.Effect<unknown, E, Services>
}
export type Middleware<I, E> = (
  input: I,
  next: Effect.Effect<void, E, Services>,
) => Effect.Effect<void, E, Services>
export function router<I, E = unknown>(
  routes: readonly Route<I, E>[],
  ...middleware: Middleware<I, E>[]
) {
  return (input: I) => {
    const dispatch = Effect.suspend(() => {
      const route = routes.find((r) => r.when(input))
      return route ? Effect.asVoid(route.run(input)) : Effect.void
    })
    return middleware.reduceRight((next, wrap) => Effect.suspend(() => wrap(input, next)), dispatch)
  }
}
export const command =
  (name: string, username?: string) =>
  ({ text }: { text?: string }) => {
    const word = text?.split(/\s+/, 1)[0]
    return (
      word === "/" + name ||
      (!!username &&
        word?.toLowerCase() === "/" + name.toLowerCase() + "@" + username.toLowerCase())
    )
  }
export const callback = (data: string) => (query: { data?: string }) => query.data === data
export const inline = (prefix: string) => (query: { query: string }) =>
  query.query.startsWith(prefix)
