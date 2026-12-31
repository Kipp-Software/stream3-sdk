# Plugin integrations

## Guide setup for an integration

Start with `--template integration`. Adapt the [GET](../examples/integration/src/plugin.ts) and [mock](../examples/integration/stream3.samples.json). Setup sends a real parameter-free request. Keep credentials in Apps.

- Match wire names. Public paths accept 1–200 ASCII letters, digits, underscores or hyphens per parameter. Use `query` for dots.
- For owner discovery use GET `setup:{kind:"choices",items:"devices",label:"title",fields:{device:"id"}}`. Select title and ID, save to text setting `device`. Limit 1–100 choices, 512 nodes, 64 KiB.
- For approved public HTTPS origins use `originSetting` (required text without default), fixed path and dedicated credential. Changing origin retires it. Put raw path secrets in whole `/{token}` segments.
- Public writes use JSON or UTF-8 `bodyEncoding:"text"`. HEAD needs empty `select` and allowed headers. `returnHttpErrors:true` exposes 400–599 only for public text/HEAD without setup, secrets or JSON selectors. Check status. Redirects and transport failures abort.
- Telegram requires dedicated `telegram-bot` path credentials. Only setup GET `https://api.telegram.org/bot{token}/getMe` and reviewed POST `sendMessage` under that prefix qualify. Omit queries and origin overrides.

### Control local Hue lights and switches

Declare `resources.hue:{requestId:"lamp",credential:"bridge_key"}` with a dedicated required secret. Reserve `lamp` in action `requests` or pin `core.community-request` to app and request. Require string argument `light`.

```js
async (ctx) => {
  const { fields } = await ctx.requests.lamp({}, { type: "resources" });
  const light = fields.resources.find((r) => r.id === ctx.arguments.light && r.kind === "light");
  if (light?.kind !== "light") return;
  await ctx.requests.lamp(
    {},
    {
      type: "set",
      light: light.id,
      on: true,
      ...(light.color ? { hue: 38000, sat: 200 } : {}),
      ...(light.dimming ? { bri: 120 } : {}),
    },
  );
};
```

Send discrete updates. Pair hue 0–65535 with saturation 0–254, optionally brightness 1–254 (integers). Omit when off. Inspect uncertain results physically.

Match `event("hue:switch")` by `switchId` and `action` (e.g. `short_release`). Missed presses never replay.

In **Settings** supply private IPv4 or **Find bridges**. Verify the Hue v2 certificate (HTTPS 443) on a trusted network. Press the link button, then **Pair bridge**. Save ≤64 devices within ten minutes. Reapprove address or certificate changes. Save **Disconnect bridge** and remove unused bridge authorizations.

## Trigger an action from your own webhook

Declare `sources:{support:{kind:"webhook",provider:"kofi"}}` and `triggers:[{type:"event",source:"webhook:support",event:"tip"}]`. Aliases resolve within the app ID. Configure delivery URL and credentials in Apps after installation.

## Share a local WebSocket feed

Configure `core-desktop.websocket-configure` with `sharedReadOnly:true`, `reconnect:true`, empty token and distinct app registrations. Filter `connectionId` by canonical root `feed:ws://127.0.0.1:21213/`. Only public loopback roots qualify. Ordered frames reach authorized local readers. Overflow stops intake. Last unsubscribe closes it.

## Build a connector

Use `@stream3/plugin/integrations` in a trusted process for custom protocols.

1. Validate settings before `defineIntegration`. Supply registration, sign-in and refresh to `authorizeConnection` with a private vault. Reconnect after scope or account changes.
2. Share `createIntake` by adapter version, policy, provider, account, channel and opaque grant ID. Abort per grant. Verify original webhook bytes and freshness. Authorize readers individually. Project plain JSON without secrets. Relayed identities cannot authorize moderation.
3. Deduplicate replay IDs. Commit before acknowledging ≤64 entries. Resume from durable checkpoints across restarts. On ordered overflow pause upstream. Chat exposes gaps, snapshots replace values. Defaults are 1,024 entries, 4 MiB total, 64 KiB each. Reserve Live queues for durable commands.

Each reader runs one `notify` callback at a time. Read and acknowledge pages until `more` is false. Events arriving during an async callback schedule one follow-up notification. Other readers can still progress.

### Choose a source and review delivery

With `createAdapterIntake` choose resumable stream, serial polling or verified webhook. Drain and reconnect after saturation or terminal failure.

`snapshot:true` shares interchangeable GETs within credential boundaries. Use `path:"$"` for arrays. In `@stream3/plugin/sync` finish all `syncPages` before declaring completeness. Serialize per destination. Persist `planPublication` before sending. Pass acknowledged IDs to `confirmPublication`. Review pending effects manually.

Grant `core.collection-mutate` for `@stream3/plugin/moderation`. Index subject and strike. Bind private approval to target IDs, channel, action, duration and timestamps. Recheck roles and reserve fresh targets via `applyModerationReview` and `moderationCases`. Review uncertainty.

## Provider events

Import triggers from `@stream3/plugin`.

- For `twitch.rewards.redemption`, scope `platform.reward-counter-get` to Twitch and `$channel`. Verify broadcaster before reading counters. `twitch.powerUp` counters cover custom redemptions only. Raids and shoutouts require one ID or login.
- For `youtube.broadcasts.removed` require `ctx.trigger.fields.reason === "observed-removed"` to exclude inventory evictions.
- For `joystickTV.tipItem` match ID or exact title. Count received `amount`. Require `has_viewer_id` for viewer variables, `has_previous` for deltas. Reconnects and stream changes reset baselines. Check state after unconfirmed `joystickUnmute`.

### Choose a production event source

`event("obs:obs.scene")` follows the built-in engine. To let each installer [choose a production target](actions.md#choose-a-production-target), declare an OBS connection setting named `studio` and use `event("obs:obs.scene", { obsConnectionId: "$studio" })`. In a workflow trigger with `type: "obs"`, use `connectionId: "$studio"`. To follow one fixed OBS Studio connection, pass its UUID as `obsConnectionId` instead. A UUID belongs to one installation. Removing and re-adding the same server creates a new ID.

```js
import { event } from "@stream3/plugin";

const obsConnectionId = "84e06d05-89aa-4fb1-b79b-015b21db2378";
const sceneChanged = event("obs:obs.scene", { obsConnectionId });
const scenesListed = event("obs:obs.protocol", {
  obsConnectionId,
  obsEventName: "SceneListChanged",
});
```

You can reuse a target object across triggers. The first argument to `event` selects the route. The helper reads only `obsConnectionId` for OBS events and also reads `obsEventName` for protocol events.

Read `ctx.event.obs_connection_id` to identify the source. The trigger and each operation choose their targets independently. Protocol triggers require a supported event name. Vendor and custom OBS WebSocket events are unavailable.

## Connect scene changes to chat

Require text setting `channel`. Keep credentials in Connections.

```js
plugin.action(
  {
    name: "Announce scene",
    trigger: streamlabsDesktop.scene,
    settings: true,
    permissions: [{ id: "core.joystick-chat", inputs: { channelId: "$channel" } }],
  },
  async (ctx) => {
    if (!ctx.event.scene_name) return;
    const reply = await ctx.providers.core.joystickChat({
      channelId: ctx.settings.channel,
      text: ctx.event.scene_name,
    });
    return { sent: reply.acknowledged };
  },
);
```

[Mock](testing.md#match-external-calls) settings before chat. Grant each `core.desktop-*` separately. Display `"any"` requires unique name or ID. `desktopFilter` affects shared sources. `desktopSceneFilter` targets scenes. Inspect failed readbacks before retrying.

## Read a channel catalog

Pin `core.emote-catalog` to Twitch, `7tv` and `$channel`. Require Twitch account setting `channel` and `settings:true`. Import `readResources` from `@stream3/plugin/resources`.

```js
const read = (page) =>
  ctx.providers.core.emoteCatalog({
    platform: "twitch",
    catalog: "7tv",
    accountId: ctx.settings.channel,
    ...page,
  });
const { resources, resume } = await readResources(read, { pages: 2 });
```

Save rows with `resume` as next `cursor` until null (1–16 pages per call, default 1). Restart after revision changes or emote event gaps. Preserve account, catalog and ID for `findResource` or `sampleResource`.

## Compose local studio actions

Configure apps on the Live host. Inventory pages start at 1 with 20 items. For `meldStudio.scene` grant `core.vtube-current` and pin `core.vtube-hotkey` to installed IDs.

```js
async (ctx) => {
  if (ctx.event.scene_id !== "intro") return;
  const core = ctx.providers.core;
  const model = await core.vtubeCurrent({});
  if (!model.loaded || model.modelId !== "avatar") return;
  const result = await core.vtubeHotkey({ modelId: "avatar", hotkeyId: "wave" });
  return { waved: result.acknowledged };
};
```

- `vtubeHotkeys` with `exactName` needs one match across pages. Restore `vtubePosition` via `vtubeMove({...pose,relative:false,timeInSeconds:0.2})`.
- On `vTubeStudio.click` verify model and tint `top_mesh_id` via `vtubeTintMeshes`. Require positive `matchedArtMeshes` before `voicemodPlay({boardId,soundId})`.
- Guard voice restoration with `expectedVoiceId`, switch changes with `expectedActive`. Speaker.bot, sound play/stop and censor report submission only. Stop beeps with `voicemodCensor({active:false})`.
- For `meldEffect` and `meldLayerMute` reuse observed scene and layer IDs. Verify property support before writes.

## Export files to an approved folder

Declare `resources.directories` with `{id:"reports",label:"Attendance",types:["csv"],read:false,write:"create"}`. Owners choose folders. Pin `core.app-file-write` to app and directory. Supply simple filename, UTF-8 text and `overwrite:false`. Replacement needs `write:"replace"` and `overwrite:true`. Listing, reading and resizing need read approval. Resize PNG/JPEG to a separate JPEG destination.

## Pair a Node companion

Deploy and enable the [starter action](../examples/companion/src/plugin.ts), enable Developer API and [grant access in Apps](https://github.com/Kipp-Software/stream3-sdk/blob/main/packages/sdk/README.md#temperature-companion).

Use `--template managed` for [bundled Node programs](https://github.com/Kipp-Software/stream3-sdk/blob/main/packages/sdk/docs/companions.md#managed-companions). Declare OS capabilities and final lowercase SHA-256. Native helpers require user-supplied executables, exact platform and plain filename. Managed startup requires separate approval.

Add `companion.feeds` entries like `{name:"playback",scope:"global",key:"music_console",actionIds:["next"],delivery:{ttlSeconds:60}}`. Deploy enabled writers with exact key grants before pairing. Use saved global [delivery](https://github.com/Kipp-Software/stream3-sdk/blob/main/packages/sdk/docs/companions.md#pairing-commands-and-feeds) for repeated commands, `read` for state, `observe` for changes. Temporary changes require version-checked reads. Feed-only companions may set `permissions:[]`.

Test with and without `ctx.companion`. `ctx.arguments.customEvent` is untrusted and confers no moderation rights.
