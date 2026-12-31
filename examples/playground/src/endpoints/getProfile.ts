import * as Effect from "effect/Effect"
import { AuthUser } from "@teleffect/runtime"
import { endpoint } from "@teleffect/runtime/native"
import { Profile } from "../contracts.js"
export default endpoint(Profile, () =>
  Effect.gen(function* () {
    const user = yield* AuthUser
    return { id: user.id, firstName: user.first_name }
  }),
)
