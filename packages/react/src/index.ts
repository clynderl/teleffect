"use client"

import { client, type ClientOptions, type Contract, type Transport } from "@teleffect/rpc"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react"

export type TransportSource = Transport | (() => Transport | null | undefined)
export type TelegramError = Effect.Error<ReturnType<ReturnType<typeof client>>>
export type TelegramResult<O> =
  | { readonly ok: true; readonly data: O }
  | { readonly ok: false; readonly error: TelegramError }

export interface TelegramProviderProps {
  readonly transport: TransportSource
  readonly children?: ReactNode
}

const TransportContext = createContext<TransportSource | undefined>(undefined)

/** Supply the Mini App bridge or a lazy resolver. Neither is called during rendering. */
export function TelegramProvider({ transport, children }: TelegramProviderProps): ReactElement {
  return createElement(TransportContext.Provider, { value: transport }, children)
}

export interface TelegramOptions extends ClientOptions {
  /** Overrides the nearest provider. */
  readonly transport?: TransportSource
}
export interface TelegramQueryOptions extends TelegramOptions {
  /** Pause automatic requests. Manual refetch remains available. */
  readonly enabled?: boolean
}
export interface TelegramState<O> {
  readonly data: O | undefined
  readonly error: TelegramError | undefined
  readonly isPending: boolean
}
export interface TelegramQuery<O> extends TelegramState<O> {
  readonly refetch: () => Promise<TelegramResult<O>>
}
export interface TelegramMutation<I, O> extends TelegramState<O> {
  readonly mutate: (input: I) => Promise<TelegramResult<O>>
  readonly reset: () => void
}

const idle = { data: undefined, error: undefined, isPending: false }
const failure = (cause: unknown): TelegramResult<never> => ({
  ok: false,
  error: { _tag: "TransportError", cause },
})

async function send<I, O>(
  source: TransportSource | undefined,
  spec: Contract<I, O>,
  input: I,
  timeoutMs: number | undefined,
): Promise<TelegramResult<O>> {
  try {
    const transport = typeof source === "function" ? source() : source
    if (!transport) return failure(new Error("Telegram transport is unavailable"))
    return await Effect.runPromise(
      client(transport, { timeoutMs })(spec, input).pipe(
        Effect.match({
          onSuccess: (data): TelegramResult<O> => ({ ok: true, data }),
          onFailure: (error): TelegramResult<O> => ({ ok: false, error }),
        }),
      ),
    )
  } catch (cause) {
    return failure(cause)
  }
}

// Inline object literals such as {} should not re-run a query on every state change.
// As with React props, replace inputs instead of mutating an object in place.
function useInput<I>(input: I): I {
  const [previous, setPrevious] = useState(() => input)
  if (Equal.equals(previous, input)) return previous
  setPrevious(() => input)
  return input
}

function useRequest<I, O>(
  spec: Contract<I, O>,
  options: TelegramOptions,
  input?: I,
  enabled?: boolean,
) {
  const provided = useContext(TransportContext)
  const source = options.transport ?? provided
  // An inline resolver is an accessor, not a new subscription on each render.
  const binding = typeof options.transport === "function" ? null : source
  const { timeoutMs } = options
  const scope = useMemo(
    () => ({ spec, input, enabled, binding, timeoutMs }),
    [spec, input, enabled, binding, timeoutMs],
  )
  const active = useRef<typeof scope | null>(null)
  const resolver = useRef(source)
  const sequence = useRef(0)
  const [snapshot, setSnapshot] = useState<{ scope: typeof scope; state: TelegramState<O> } | null>(
    null,
  )

  useLayoutEffect(() => {
    resolver.current = source
  }, [source])

  useLayoutEffect(() => {
    active.current = scope
    return () => {
      active.current = null
      sequence.current++
    }
  }, [scope])

  const reset = useCallback(() => {
    if (active.current !== scope) return
    sequence.current++
    setSnapshot(null)
  }, [scope])

  const run = useCallback(
    async (value: I): Promise<TelegramResult<O>> => {
      if (active.current !== scope)
        return failure(new Error("Telegram request is no longer active"))
      const id = ++sequence.current
      setSnapshot((previous) => ({
        scope,
        state: {
          data: previous?.scope === scope ? previous.state.data : undefined,
          error: undefined,
          isPending: true,
        },
      }))
      const result = await send(resolver.current, scope.spec, value, scope.timeoutMs)
      if (active.current === scope && id === sequence.current) {
        setSnapshot((previous) => ({
          scope,
          state: {
            data: result.ok ? result.data : previous?.state.data,
            error: result.ok ? undefined : result.error,
            isPending: false,
          },
        }))
      }
      return result
    },
    [scope],
  )

  // Hide results for an obsolete key even on the first render before effects run.
  const state: TelegramState<O> = snapshot?.scope === scope ? snapshot.state : idle
  return { state, run, reset }
}

export function useTelegramQuery<I, O>(
  spec: Contract<I, O>,
  input: NoInfer<I>,
  options: TelegramQueryOptions = {},
): TelegramQuery<O> {
  const enabled = options.enabled ?? true
  const stable = useInput(input)
  const { state, run } = useRequest(spec, options, stable, enabled)
  const refetch = useCallback(() => run(stable), [run, stable])

  useEffect(() => {
    if (!enabled) return
    // React Strict Mode replays effect setup and cleanup before the first microtask.
    let current = true
    void Promise.resolve().then(() => {
      if (current) void refetch()
    })
    return () => {
      current = false
    }
  }, [enabled, refetch])

  return { ...state, refetch }
}

export function useTelegramMutation<I, O>(
  spec: Contract<I, O>,
  options: TelegramOptions = {},
): TelegramMutation<I, O> {
  const { state, run, reset } = useRequest(spec, options)
  return { ...state, mutate: run, reset }
}
