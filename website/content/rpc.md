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
