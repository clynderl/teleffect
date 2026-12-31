import { client, type ClientOptions, type Contract, type Transport } from "@teleffect/rpc"
import * as Effect from "effect/Effect"
import {
  computed,
  getCurrentInstance,
  getCurrentScope,
  hasInjectionContext,
  inject,
  onMounted,
  onScopeDispose,
  provide,
  shallowRef,
  toValue,
  watch,
  type ComputedRef,
  type InjectionKey,
  type MaybeRefOrGetter,
} from "vue"

/** Read lazily, on every request. Return nothing when Telegram is unavailable. */
export type TransportSource = () => Transport | null | undefined

export type TelegramError = Effect.Error<ReturnType<ReturnType<typeof client>>>

export type TelegramResult<O> =
  | { readonly ok: true; readonly data: O }
  | { readonly ok: false; readonly error: TelegramError }

export const telegramTransportKey: InjectionKey<TransportSource> = Symbol.for(
  "@teleffect/vue/transport",
)

/** Optional application-wide default, overridden by each composable's timeoutMs. */
export const telegramTimeoutKey: InjectionKey<number> = Symbol.for("@teleffect/vue/timeout")

/** Provides the transport to descendants of the current component. */
export function provideTelegramTransport(source: TransportSource): void {
  provide(telegramTransportKey, source)
}

export interface TelegramOptions extends ClientOptions {
  /** Takes precedence over the provided transport. */
  readonly transport?: TransportSource
}

export interface TelegramQueryOptions extends TelegramOptions {
  /** Controls automatic requests only. `refetch` always sends one. */
  readonly enabled?: MaybeRefOrGetter<boolean>
}

export interface TelegramState<O> {
  readonly data: ComputedRef<O | undefined>
  readonly error: ComputedRef<TelegramError | undefined>
  readonly isPending: ComputedRef<boolean>
}

export interface TelegramQuery<O> extends TelegramState<O> {
  readonly refetch: () => Promise<TelegramResult<O>>
}

export interface TelegramMutation<I, O> extends TelegramState<O> {
  readonly mutate: (input: I) => Promise<TelegramResult<O>>
  /** Clears state and ignores pending responses. Does not cancel server work. */
  readonly reset: () => void
}

const failure = <O>(cause: unknown): TelegramResult<O> => ({
  ok: false,
  error: { _tag: "TransportError", cause },
})

/** Shared request state. Only the latest request may write to it. */
function useRequest<I, O>(spec: Contract<I, O>, options: TelegramOptions) {
  const source =
    options.transport ??
    (hasInjectionContext() ? inject(telegramTransportKey, undefined) : undefined)
  const timeoutMs =
    options.timeoutMs ?? (hasInjectionContext() ? inject(telegramTimeoutKey, undefined) : undefined)
  const data = shallowRef<O>()
  const error = shallowRef<TelegramError>()
  const isPending = shallowRef(false)
  let latest = 0
  let disposed = false

  const reset = () => {
    latest++
    data.value = undefined
    error.value = undefined
    isPending.value = false
  }

  const send = async (input: () => I): Promise<TelegramResult<O>> => {
    try {
      const transport = source?.()
      if (!transport) return failure(new Error("Telegram transport is unavailable"))
      return await Effect.runPromise(
        client(transport, { timeoutMs })(spec, input()).pipe(
          Effect.match({
            onSuccess: (value): TelegramResult<O> => ({ ok: true, data: value }),
            onFailure: (cause): TelegramResult<O> => ({ ok: false, error: cause }),
          }),
        ),
      )
    } catch (cause) {
      return failure(cause)
    }
  }

  const run = async (input: () => I): Promise<TelegramResult<O>> => {
    if (disposed) return failure(new Error("Telegram scope disposed"))
    const id = ++latest
    error.value = undefined
    isPending.value = true
    const result = await send(input)
    if (id === latest) {
      if (result.ok) data.value = result.data
      else error.value = result.error
      isPending.value = false
    }
    return result
  }

  if (getCurrentScope())
    onScopeDispose(() => {
      disposed = true
      latest++
      isPending.value = false
    })

  const state: TelegramState<O> = {
    data: computed(() => data.value),
    error: computed(() => error.value),
    isPending: computed(() => isPending.value),
  }

  return { state, run, reset }
}

/**
 * Sends a request after the component mounts, then whenever its input changes.
 * Nothing is sent automatically during SSR or outside a component.
 */
export function useTelegramQuery<I, O>(
  spec: Contract<I, O>,
  input: MaybeRefOrGetter<NoInfer<I>>,
  options: TelegramQueryOptions = {},
): TelegramQuery<O> {
  const { state, run, reset } = useRequest(spec, options)
  const refetch = () => run(() => toValue(input))

  if (getCurrentInstance()) {
    const scope = getCurrentScope()
    const enabled = computed(() => toValue(options.enabled) ?? true)
    onMounted(() => {
      scope?.run(() => {
        watch(
          () => {
            if (!enabled.value) return { enabled: false as const }
            try {
              return { enabled: true as const, input: toValue(input) }
            } catch (cause) {
              return { enabled: true as const, cause }
            }
          },
          (next) => {
            // Data for an earlier input must not be shown for the new one.
            reset()
            if (!next.enabled) return
            void run(() => {
              if ("cause" in next) throw next.cause
              return next.input
            })
          },
          { deep: true, immediate: true },
        )
      })
    })
  }

  return { ...state, refetch }
}

/** Sends only when `mutate` is called. State follows the latest call. */
export function useTelegramMutation<I, O>(
  spec: Contract<I, O>,
  options: TelegramOptions = {},
): TelegramMutation<I, O> {
  const { state, run, reset } = useRequest(spec, options)
  return { ...state, mutate: (input: I) => run(() => input), reset }
}
