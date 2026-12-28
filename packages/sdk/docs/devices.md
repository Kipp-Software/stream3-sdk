# Devices and speech

## Device targets and buttons

Supply an approved adapter for `@stream3/sdk/devices`. Authenticate devices, reject stale connections, publish complete inventories (empty on disconnect) and stop discovery on abort. Share one adapter across ≤2,048 devices and 64 subscriptions including buttons. Select by kind and stable hardware ID.

```js
import { deviceInventory } from "@stream3/sdk/devices";

const inventory = deviceInventory((publish, signal) => adapter.observe(publish, signal));
const list = inventory.subscribe({
  filter: (device) => device.kind === "midi",
  initial: (devices) => picker.replace(devices),
  event: (change) => picker.update(change),
  error: report,
});

// After the owner chooses a connected row, use that row's stable ID.
const button = inventory.bindButton({
  kind: "midi",
  id: selected.id,
  control: "note:2:40",
  signal: approval.signal,
  holdMs: 500,
  allowed: (device) => approval.allows(device.kind, device.id),
  event: ({ phase }) => indicator.set(phase),
  error: report,
});
```

Pass `"down"` and `"up"` edges to `button.input({ kind, id, control, state })`. Recheck `button.current()` and permission before dispatch. Abort on revocation. Removal or closure while held emits `cancel` for cleanup only. Never fire release actions on cancellation. Rebind on reconnect. Close the list at shutdown.

## Keyboard and mouse diagnostics

Pass adapter observations to `desktopInputStatus`. Use `"unknown"` for unverified permission. This grants no access.

- macOS 13.5+ requires Apple silicon and Accessibility access.
- Windows 10 22H2 and Windows 11 require x64.
- Linux x64 global input requires X11 on Ubuntu 24.04 LTS, CachyOS, Arch or NixOS 26.11. Use registered shortcuts on Wayland.

The built-in keyboard operation taps once. Button phases only observe input.

## Companion speech providers

For desktop speech use `audio.voices`, `audio.speech` and `audio.speech-stop`. For audio bytes use a trusted `SpeechProvider` and `createSpeechSession` from `@stream3/sdk/companion`. Stop on abort. Confirm completion before resolving.

```ts
const speech = createSpeechSession(provider, context.signal);
const { handle } = await speech.synthesize("Welcome!", { voice: "local" });
try {
  await speech.play(handle, selectedDeviceId, 0.75);
} finally {
  speech.close();
}
```

Keep audio and handles in the paired companion. Sessions hold ≤16 temporary WAV or MP3 clips (10 MiB each, 32 MiB total) for ten minutes. Stop preserves the clip. Require explicit approval for destination and retention. `retain` submits once per clip. Reconcile before retry.
