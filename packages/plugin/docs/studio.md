# Studio settings and controls

## Build private Studio controls

Bind `controls` to an enabled bundled manual action. Studio rechecks access at selection and execution. Read `ctx.event` in actions and `ctx.input` in workflows. Companion requests use `ctx.arguments` separately. Confirmation covers only this control. Review other triggers too.

```json
{
  "id": "highlight",
  "name": "Highlight",
  "actionId": "show",
  "inputs": [{ "key": "chosen", "type": "chat-message", "label": "Message" }],
  "confirm": "Show this message on stream?",
  "result": { "key": "summary", "label": "Highlight" }
}
```

Return `{ summary: "Highlighted." }` from the action. Studio shows the successful run’s last matching output. Inputs and results may enter history. Keep credentials in secret settings.

Use distinct input and fixed field keys. Allow ≤16 inputs including ≤4 lists and one chat picker.

- `chat-message` offers ≤50 authenticated Twitch, YouTube or Kick messages, optionally filtered by provider. Review stale selections again.
- `{ type: "dynamic", key: "target", label: "Target", source: "targets" }` reads a local `automation-state` global with ≤100 unique string `{ value, label }` pairs. Revalidate the returned value. Keep private sources separate from overlays.
- `twitch-reward` offers manageable active rewards for two minutes. Grant writes separately. Call `platform.reward-get-info` immediately before writing and abort if account, ownership, reward, eligibility or price changed.

### Review YouTube chapters

Confirm preparation. Require an 11-character `video` ID and set `result: { key: "lines", label: "Chapters", youtubeChapters: "vod_chapters" }`. Grant the global variable, store `{ active: false, video: ctx.input.video, lines }` and return `{ type: "continue", output: { lines } }`.

Only the owner can publish in Studio after comparing both descriptions and typing the exact ID. Require a connected account and finished archive with explicit audio language.

### Private tables

Generate inputs in a Node build script with `@stream3/plugin/panels`.

```js
import { ownerTable } from "@stream3/plugin/panels";

const picker = ownerTable({
  key: "viewer",
  label: "Standings",
  source: "standings",
  value: "target",
  columns: [
    { key: "user", label: "Viewer" },
    { key: "score", label: "Check-ins" },
  ],
});
```

Use ≤500 unique string IDs (e.g. `"viewer-42:7"` with revision) and 1–5 short scalar columns within the global value limit. Only the ID reaches `ctx.input.viewer`. The host checks it on every call. Update the source last.

### Stream Deck controls

Pair and authorize each action. A `stream-deck-key` selection grants nothing. Match `event("elgato:stream-deck.dial-rotated")` by assignment and use signed ticks. Use `ctx.providers.elgato.streamDeckResources({ controlId })` before `streamDeckProfile` with device, [bundled profile](https://docs.elgato.com/streamdeck/sdk/v1/guides/profiles/) and optional zero-based page.

Test with `streamDeckControls: [{ id: "desk", actions: ["select"] }]`, matching `control_id` and `providerDouble` for inventory and switch. Updates replace grants, `[]` clears them.

## Settings and palettes

`visibleWhen: { key: "timed", equals: true }` can depend on one always-visible scalar. Hidden settings persist without blocking setup. Submissions omit hidden inputs. Saving updates published components without running actions.

Expose only public `display: true` fields. A `repeat` palette supports ≤20 rows of ≤8 scalar, color or asset fields within 8,000 serialized characters. Use `#` plus 6 or 8 hex digits or `transparent`. Match asset aliases to component assets.

Map `{ kind: "settings", keys: ["palette"] }` through input `theme` to `state.data.theme.palette`. With `settings: true` read `ctx.settings.palette`. Missing fields inherit defaults. Raw `core.community-settings` returns rows as a JSON string.

## Operator pages and private drafts

Generate literal settings with `operatorPages([{ page: "Messages", sections: [{ group: "Welcome", fields }] }])` from `@stream3/plugin/panels`. Use 1–3 columns or omit for full width. Keep connections and credentials outside pages. Studio validates all pages together. Imported profiles grant nothing.

Use `profileDraft(defaultValues)` per approved editor. Refresh, edit, check `state().canSave`, then `save(write)`. Enforce expected revisions in the writer and return the confirmed snapshot. Preserve drafts across disconnects. Reread after reconnect or lost acknowledgement. Show conflicts and offer export before discarding.

## Let the owner choose a workflow or a timer

Bind an `action` setting to a reviewed deployed personal manual action. Pin `core.community-action` to app and slot.

```ts
const queued = await ctx.operations.invoke("core.community-action", {
  appId: "example.app",
  slot: "hello",
  parameters: { viewer: "Fern" },
});
```

`queued.accepted` indicates admission only. Forward ≤12 declared scalars (`{{arg.viewer}}`) without owner or chat authority. Rebind changed targets. For timers use `core.community-timer` with the chosen slot and explicit state.

- Share a slot limit via `cooldown: { group: "greet", globalSeconds: 2, viewerSeconds: 60, credits: 2, consume: "success" }`. Cancellation releases reserved credits. `checkOnly` previews. Supply `viewer` when input lacks one.
- For packaged `enqueue`, set `completion: { type: "wait", timeoutMs: 15000, cancelChildren: true, parallel: { argument: "item", values: ["A", "B"] } }`. Admit 2–4 branches together. Queue concurrency limits overlap. Read `{{result.jobs.branches}}` in input order. Nested cancellation needs opt-in. Guards require all children.
- Test initial install with `startLiveTest(zip, { targets: ["hello", "schedule"], onAir: true })` for synthetic targets and fresh first-message session. Check `await live.assertTarget("schedule", { enabled: false })`.
