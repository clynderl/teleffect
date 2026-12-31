import * as Effect from 'effect/Effect'
import * as Context from 'effect/Context'
import * as Layer from 'effect/Layer'
import * as Schema from 'effect/Schema'
import * as Clock from 'effect/Clock'
import * as Fiber from 'effect/Fiber'
import * as Queue from 'effect/Queue'
import * as Deferred from 'effect/Deferred'
import * as Scheduler from 'effect/Scheduler'
const Greeting = Context.Service<{ greet: (s: string) => Effect.Effect<string> }>('Greeting')
const live = Layer.succeed(Greeting, { greet: (s) => Effect.succeed('Hello ' + s) })
const P = Schema.Struct({ name: Schema.String })
export const probes: Record<string, Effect.Effect<unknown, unknown>> = {
  sync: Effect.gen(function* () { return 1 + (yield* Effect.succeed(2)) }),
  layer: Effect.gen(function* () { const g = yield* Greeting; return yield* g.greet('Pavel') }).pipe(Effect.provide(live)),
  schema: Schema.decodeUnknownEffect(P)({ name: 'Pavel' }),
  schemaInvalid: Schema.decodeUnknownEffect(P)({ name: 123 }),
  promise: Effect.tryPromise({ try: () => Promise.resolve(7), catch: String }),
  rejectedPromise: Effect.tryPromise({ try: () => Promise.reject(new Error('oops')), catch: String }),
  promiseWithSignal: Effect.tryPromise({ try: (signal) => Promise.resolve(signal.aborted), catch: String }),
  yield: Effect.gen(function* () { yield* Effect.yieldNow; return 42 }),
  concurrency: Effect.all([Effect.tryPromise(() => Promise.resolve(1)), Effect.tryPromise(() => Promise.resolve(2))], {concurrency: 2}),
  child: Effect.gen(function* () { const f = yield* Effect.forkChild(Effect.succeed(42)); return yield* Fiber.join(f) }),
  deferredQueue: Effect.gen(function* () {const q = yield* Queue.unbounded<number>(); const d = yield* Deferred.make<number>(); yield* Effect.forkChild(Effect.gen(function* (){ yield* Queue.offer(q, 4); yield* Deferred.succeed(d, 5) })); return [yield* Queue.take(q), yield* Deferred.await(d)] }),
  scoped: Effect.scoped(Effect.gen(function* () { yield* Effect.addFinalizer(() => Effect.sync(() => { console.log('finalizer') })); return 3 })),
  clock: Clock.currentTimeNanos.pipe(Effect.map(String)),
  sleep: Effect.sleep('1 millis'),
  timeout: Effect.never.pipe(Effect.timeout('1 millis')),
  log: Effect.logInfo('test'),
  longLoop: Effect.forEach(Array.from({length: 10000}, (_,i)=>i), x=>Effect.succeed(x+1)).pipe(Effect.map(x=>x.length)),
  customScheduler: Effect.gen(function* () { yield* Effect.yieldNow; return 123 }).pipe(Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler('sync'))),
}
export const run = (k: string) => Effect.runPromise(probes[k]!)
