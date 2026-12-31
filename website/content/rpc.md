# Mini App RPC

A contract describes a named endpoint’s input and output. Keep the contract in a shared module that does not import the server SDK.

## Define the contract

```ts
import * as Schema from "effect/Schema"
import { contract } from "teleffect/rpc"

export const Profile = contract(
  "getProfile",
  Schema.Struct({}),
  Schema.Struct({ name: Schema.String }),
)
```

## Implement the endpoint

Save this as `src/endpoints/getProfile.ts`. The server reads identity from the invocation. Never use an id supplied in the payload as proof of identity.

```ts
import * as Effect from "effect/Effect"
import { AuthUser } from "teleffect"
import { endpoint } from "teleffect/native"
import { Profile } from "../contracts.js"

export default endpoint(Profile, () => Effect.map(AuthUser, (user) => ({ name: user.first_name })))
```

## Call from the Mini App

Load the Telegram Web App SDK inside your Mini App and pass its native transport to the client.

```ts
import * as Effect from "effect/Effect"
import { client } from "teleffect/rpc"
import { Profile } from "./contracts.js"

const call = client(Telegram.WebApp.Serverless)
const profile = await Effect.runPromise(call(Profile, {}))
```

## Public failures

Use `refuse("FORBIDDEN", "Access denied")` for a deliberate public error. Keep internal details out of the description. Authentication identifies the user. Your code checks resource ownership and roles.

Use explicit JSON codecs for rich values. For instance, Schema.DateFromString encodes a Date as a string. The client distinguishes endpoint failures, transport errors, invalid wire data and schema failures.

## Share input errors

Use one contract for validation on both sides of a Mini App endpoint. The optional classifier runs only after validation fails. It selects a public message from a static list.

```ts
import * as Schema from "effect/Schema"
import { contract } from "teleffect/rpc"

const Names = Schema.Array(Schema.String).check(Schema.isMaxLength(10))
export const Invite = contract("invite", Schema.Struct({ names: Names }), Schema.Int, {
  inputErrors: {
    messages: { LIMIT: "Choose at most ten people." },
    classify(value) {
      return value &&
        typeof value === "object" &&
        "names" in value &&
        Array.isArray(value.names) &&
        value.names.length > 10
        ? "LIMIT"
        : "BAD_INPUT"
    },
  },
})
```

Classifiers receive untrusted input. Keep them pure and use the same shape for encoded and decoded inputs when inspecting fields. Unknown codes and classifier exceptions fall back to `BAD_INPUT`. Non-object wire payloads are rejected before classification. The client reports an `EndpointError` locally for an opted-in contract and skips the transport. Without this option local errors keep their original types.

## Bound the wait for a response

Pass `{ timeoutMs: 18_000 }` as the second argument to `client`, or use the same option on a Vue or React query or mutation. [Nuxt](/docs/nuxt) also accepts a module-wide default. An omitted timeout leaves the wait unbounded. Use the option only in the Mini App.

A `RpcTimeout` carries the endpoint name and deadline in milliseconds. A late callback is ignored. The server may have committed a write already. Reload state or use an idempotent operation before retrying. The client never retries a timed-out request automatically.
