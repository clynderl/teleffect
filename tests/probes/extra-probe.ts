import * as Effect from 'effect/Effect'
import * as Schedule from 'effect/Schedule'
import * as Stream from 'effect/Stream'
import * as Tracer from 'effect/Tracer'
const retryTest=(schedule: any)=>Effect.suspend(()=>{let n=0;return Effect.suspend(()=>++n===3?Effect.succeed(n):Effect.fail('retry')).pipe(Effect.retry(schedule))})
const programs={immediate:retryTest(Schedule.recurs(2)),delayed:retryTest(Schedule.spaced('1 millis')),stream:Stream.runCollect(Stream.make(1,2,3)),span:Effect.succeed(42).pipe(Effect.withSpan('test'))}
export const run=(k:keyof typeof programs)=>Effect.runPromise(programs[k] as Effect.Effect<unknown,unknown>)
