# Actions and workflows

## Declare an action

Use the [entry point](../README.md#2-respond-to-an-event). Add `result` and `type ActionOptions` to the imports. Keep the same `definePlugin` instance and replace its default export.

```ts
const options = {
  name: "Report count",
  triggers: [twitch.follow, { type: "manual" }],
  cooldownSeconds: 60,
  permissions: ["quote.count"],
  arguments: { prefix: { type: "string", default: "Quotes" } },
  onContinue: { type: "chat", provider: "twitch", text: result.field("text") },
} as const satisfies ActionOptions<typeof plugin>;

export default plugin.withActions({
  report: plugin.action(options, async ({ providers, arguments: args }) => {
    const count = await providers.quote.count();
    return { text: args.prefix + " " + count.quote_count };
  }),
});
```

Keep options static in the entry. For separate handlers export both constants, then `import type` them for `ActionContext<typeof plugin, typeof options>`. Triggers share queue and cooldowns. Disabling a trigger also disables its continuation on that route.

## Read different kinds of input

- `ctx.arguments` holds caller values validated at admission. Declare required fields only for explicit manual callers. Default or omit automatic inputs. Narrow `arguments: "dynamic"` yourself.
- Narrow `ctx.trigger.kind` before reading `fields`. For a moderator chat command `!add` with numeric argument `amount` and a manual trigger with `inputFields: { amount: "number" }`, use `trigger.kind === "chat" ? trigger.fields["command.amount"] : trigger.fields.amount`. Trust `role` over badges.
- A tip from a [webhook](integrations.md#trigger-an-action-from-your-own-webhook) declared as `webhook:support` has `trigger.source === "webhook:support"` and `trigger.kind === "webhook:support:tip"`.
- Read `ctx.event` or `ctx.field(key)` for configured keys. `customEvent("score", { points: "number", viewer: "string" })` matches name and declared kinds. Validate nested contents. Sharing requires separate approval. Connectors deliver `externalEvent(source, name)`.
- `settings: true` loads public settings once. For fresh conditional reads use `settings: "lazy"` and `await ctx.settings()`. Live rechecks grants, connected identity and fixed inputs at dispatch.

## Connect a handler to a native step

`onContinue` runs only on success with a continue result. For `output: "reply"` use `result.field("text", "reply")`. Return specific keys for type checks. Template keys are flat, e.g. `{{["result.reply.display name"]}}`. `output: null` disables capture. `result: "step"` permits explicit `GuestResult` including stop with output.

For branches, loops or independent controls, use `workflow` with `argumentSchema` and per-script permissions. A script step returning `{ type: "continue", output: { count: result.quote_count } }` with `output: "stats"` feeds `{ type: "chat", provider: "twitch", text: "Quotes: {{result.stats.count}}" }`.

Both `call` and `enqueue` pass the original trigger through nested workflows. Live skips the child's trigger filters and entry conditions. Package builds and Studio reject calls to a `plugin.action` that cannot accept the caller's input, such as a manual workflow calling a chat-only handler. To reuse logic across different triggers, pass explicit arguments to a workflow.

## Choose a production target

Use one connection setting to let the installer choose **stream3 (built-in)** or a named OBS Studio connection in Apps. Bind the scene picker and operation permission to that same setting. For example, the following action switches to the selected scene when invoked.

```ts
import { definePlugin, setting } from "@stream3/plugin";

const plugin = definePlugin({
  id: "example.scenes",
  name: "Scene switcher",
  author: "Example",
  version: "1.0.0",
  settings: {
    studio: setting.connection({ provider: "obs", label: "Production target", required: true }),
    screen: setting.scene({ connection: "studio", label: "Scene", required: true }),
  },
});

export default plugin.withActions({
  show: plugin.action(
    {
      name: "Show scene",
      settings: true,
      permissions: [{ id: "obs.scene", connectionId: "$studio" }],
    },
    async (ctx) => {
      await ctx.providers.obs.scene({ name: ctx.settings.screen }, ctx.settings.studio);
    },
  ),
});
```

For inline permissions or options declared with `as const satisfies ActionOptions<typeof plugin>`, your editor suggests `native` and references to OBS connection settings such as `$studio`. You can also supply a named connection UUID. TypeScript checks literal setting references when you pass the options to `plugin.action`. Live validates the resolved target and the grant when the action runs.

This permission allows any scene on the chosen target. To restrict a script to a single fixed name, add `inputs: { name: "Intro" }` to the permission and pass that exact name in the call.

For workflow steps such as `obs`, `obs-read` and `obs-request`, set `connectionId` to an OBS connection setting so the installer can choose the target. For example, `{ type: "obs", connectionId: "$studio", operation: { type: "mute", name: "Mic", value: true } }` mutes Mic on the selected production. Omit the field to always target the built-in engine.

For a scene picker use `{ type: "obs", operation: { type: "scene", name: "$screen" } }`. Omit `connectionId` because the scene setting supplies it. Give image capture a separate connection setting if the action should also work with external targets. Image capture always uses the built-in engine.

To change an active target, deactivate its actions, update settings, then review and activate again. Selecting a target for a step leaves the [trigger source](integrations.md#choose-a-production-event-source) independent.

## Pin an acting account

Grant `platform.actor-get` for provider and role. Inspect `ctx.providers.platform.actorGet` before `actorControl`. Bind required account and text settings in the write grant.

```json
{
  "id": "platform.actor-control",
  "inputs": {
    "provider": "twitch",
    "role": "bot",
    "accountId": "$channel",
    "actorId": "$botid",
    "action": "timeout"
  }
}
```

Pass resolved IDs, viewer ID and seconds. YouTube also needs the selected live chat’s `channelId`. Stop on bot or permission changes. For a single authenticated message pin `botId` in both `core.delete-message` grant and call.

## Reply with a reviewed Twitch command

Declare `resources.twitchCommands` alongside `collections` and `jobNamespaces`, even when those are empty.

```json
{
  "account": "channel",
  "sender": "trustedid",
  "enabled": "enabled",
  "commands": ["!check", "!request one"]
}
```

Require a Twitch account, trusted bot numeric ID (text without preset) and visible switch defaulting off. Set `twitchCommandApp` to the manifest ID on the chat step. Use complete literal commands. Ordinary replies reject `!` prefixes.

Require a fresh authenticated notice from that bot in the broadcaster’s own channel. The bot must differ from the broadcaster. Incoming commands cannot qualify. Allow one attempt per message within 30 seconds, one per second and ten per minute per installation. Advance only after success. Verify uncertain deliveries before retry.

## Trigger scope

Packaged value triggers require exact keys. Keep owner aliases outside packages. Guests see authored commands. Preserve explicit chat, timer and cron `triggerId` values across edits, replacing IDs on substitution. Live assigns anonymous IDs at publication.

For writes pin action and trigger or step IDs. Pass fresh `expectedRevision` (steps use `core-control.step-get`) or group `expectedSelection`. Reread on conflict.

Use `firstMessage` on Twitch, Kick or YouTube for observed session-first IDs, `kick.authenticated`, `kick.chatConnected`, `kick.chatDisconnected` for connection state and `youtube.messageDeleted` for message, chat and broadcast IDs.
