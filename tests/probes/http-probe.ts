import * as Effect from 'effect/Effect'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as HttpClient from 'effect/http/HttpClient'
export const run=()=>Effect.runPromise(Effect.gen(function*(){const r=yield* HttpClient.get('https://example.com');return yield* r.text}).pipe(Effect.provide(FetchHttpClient.layer)))
