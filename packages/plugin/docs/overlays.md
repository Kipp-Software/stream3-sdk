# Author a typed overlay

## Declare a chat banner

Follow the starter’s [declaration](../examples/starter/src/plugin.ts), [HTML](../examples/starter/index.html) and [renderer](../examples/starter/src/banner.ts). Import the plugin as a type. Stream3 loads the declared script.

## Render each update

`bindOverlay<typeof plugin, "banner">` from `@stream3/plugin/overlays` returns an unsubscribe function. Dispose on `pagehide`. Read `state.data.message` by input alias only when ready. Use `textContent` for viewer text. Render fallback states and empty chat. Keep credentials, controls and provider writes outside frames.

## Render 7TV names

Add `window: 20, namePaint: "7tv"` to Twitch or Kick chat. [7TV](https://7tv.app/api/docs) receives public viewer IDs only. Paints can arrive late. Create a fresh span per visible line on each update.

```ts
import { chatNameStyle } from "@stream3/plugin/overlays";

// Inside the render loop
const name = document.createElement("span");
name.textContent = line.author;
Object.assign(name.style, chatNameStyle(line));
```

The helper falls back to chat color and respects reduced motion. Force it with `{ reducedMotion: true }`.

## Preview with a sample

Set `sample: "chat.json"` and key [fictional data](../examples/starter/chat.json) by input alias. **Samples ship publicly.** Run `pnpm run dev` or use [local overrides](testing.md#preview-a-component).

## Choose a source

Treat `OverlayState` as read-only. Alerts start empty. Handle unavailable metrics and hidden settings. Validate automated state, polling and webhook payloads before rendering.

## Follow an owner's media choice

See the [media declaration](../examples/media/src/plugin.ts) and [renderer](../examples/media/src/indicator.ts). Re-read `state.library?.badge` each update. Resolve packaged and replacement aliases with `bridge.asset`. Clear missing assets and show the title.

Declare ≤32 slots in `library`. Apply fit, zoom, loop and volume. Owner edits preview privately and reach viewers only after publication.

## Remember a local display choice

Follow the [accent toggle](../examples/overlay/src/banner.ts). Use `bridge.rememberChoice` after the first update with a 1–32 character lowercase alphanumeric or hyphen slug, or null to clear. True means local acceptance only. Default unknown choices. Preferences may survive per browser, layer and code digest. Preview resets on reload. Never store secrets or effect receipts.

## Render chat and control a live playlist

Use `window: 20, emotes: ["7tv", "bttv", "ffz"]` for optional emotes. Replace `ChatWindow` on each update (1–50 messages, oldest first, possibly trimmed). Omit `window` for scalar chat. Render badge and fragment text safely with image fallbacks.

### Skip expired chat entries

Match picker `id` or trigger `chat_id` against current messages. Check ≤32 IDs via `ctx.operations.invoke("core.chat-retained", { ids })`. For queued highlights beyond the page, recheck `retainedIds` every update. Hide removed or unavailable lines immediately.

### Confirm playback

Bind `inputs: { tracks: "queue" }, playback: "tracks"` to an `automation-state` source. Publish the overlay and add it to the built-in scene or an OBS Studio browser source via **Use in OBS**. Keep the stream3 background service running. Before going on air, choose **Apps → Live players → Show player codes** and approve the code displayed on the intended player. Preview never qualifies. Reapprove after reload, lease loss or republication.

Only the approved player receives `state.playback`. Create a fresh media element per item. Capture the current ID to reject delayed callbacks.

```js
const { playbackId } = state.playback;
const report = (status) => window.stream3.playback({ playbackId, status });
media.oncanplay = () => report("ready");
media.onplaying = () => report("started");
media.onended = () => report("ended");
media.onerror = () =>
  window.stream3.playback({ playbackId, status: "error", reason: "unavailable" });
```

Dispose on completion, changed ID or lost directive. True means queued locally. Wait for the next directive. Errors require review or **Skip**. Receipts cannot trigger actions or settle rewards.

For capture with the built-in engine, pass a fresh queue ID as `presentation` to `core.app-image-open`. After fonts and images render, answer the visible directive within eight seconds via `stream3.playback({ status: "presented", playbackId, capture: playback.capture.id })`. Live checks data, session and publication. Verify the dedicated source’s capture locally before enabling uploads.

## Timed presentations and watched images

From `@stream3/plugin/media` use `presentation("show-1", "fifo", [{ id: "intro", title: "Introduction" }])`. Keep ≤64 items, unique IDs, strings 1–200 characters and priorities 0–255. Append under the same ID. Replay with a new ID. Coalescing keeps the latest waiting item per group. Use separate approved keys per channel. Removal clears transient completion.

Pass inspected `core.app-file-list` pages to `readyImages(page)`. Save the cursor. Open the selected name and version with `core.app-image-open` to reject changed files. Require separate upload approval, save dispatch evidence and review uncertain attempts manually.
