import { Resource } from "alchemy/Resource"
import * as Provider from "alchemy/Provider"
import { Stage } from "alchemy/Stage"
import { isResolved } from "alchemy/Diff"
import * as Effect from "effect/Effect"
import type { Artifact } from "@teleffect/compiler"
import { plan, apply, removes, type Manager, type Ownership } from "@teleffect/deploy"

// Neither the CLI token nor module bodies belong in Alchemy state.
export interface DeploymentProps {
  appId: string
  artifact: string
  review: string
  allowRemovals?: boolean
}
export type Deployment = Resource<"Telegram.Deployment", DeploymentProps, Ownership>
export const Deployment = Resource<Deployment>("Telegram.Deployment", {
  defaultRemovalPolicy: "retain",
})

const checked = <A>(fn: () => Promise<A>) =>
  Effect.tryPromise({
    try: fn,
    catch: (cause) => ({
      _tag: "DeploymentError" as const,
      message: cause instanceof Error ? cause.message : "Telegram deployment failed",
    }),
  })

export function lifecycle(
  manager: Manager,
  stage: string,
  artifact: Artifact,
): Provider.ProviderServiceInput<Deployment> {
  return {
    nuke: { skip: true },
    read: ({ output }) =>
      checked(async () => {
        await plan(manager, stage, artifact, output)
        return output
      }),
    diff: ({ news, output }) =>
      checked(async () => {
        if (!isResolved<DeploymentProps>(news)) return
        if (news.appId !== manager.appId || news.artifact !== artifact.hash)
          throw Error("Deployment target or artifact changed")
        const p = await plan(manager, stage, artifact, output)
        if (output?.artifact === artifact.hash) return { action: "noop" as const }
        if (p.review !== news.review) throw Error("Review the current deployment plan")
        if (removes(p) && news.allowRemovals !== true)
          throw Error("Plan removes resources. Set allowRemovals after reviewing them")
        return { action: "update" as const }
      }),
    reconcile: ({ news, output }) =>
      checked(async () => {
        if (news.appId !== manager.appId || news.artifact !== artifact.hash)
          throw Error("Deployment target or artifact changed")
        if (output?.artifact === artifact.hash) {
          await plan(manager, stage, artifact, output)
          return output
        }
        return apply(manager, stage, artifact, output, news.review, news.allowRemovals === true)
      }),
    delete: () =>
      Effect.fail({
        _tag: "RetainedDeployment",
        message: "Telegram deployments are retained. Bot and data were left intact.",
      }),
  }
}
export const providers = (manager: Manager, artifact: Artifact) =>
  Provider.effect(
    Deployment,
    Effect.map(Stage, (stage) => lifecycle(manager, stage, artifact)),
  )
