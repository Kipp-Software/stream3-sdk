// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { randomUUID } from "node:crypto";

export type SpeechProfile = Readonly<{ voice: string; rate?: number; pitch?: number }>;
export type SpeechAudio = Readonly<{ format: "mp3" | "wav"; bytes: Uint8Array }>;
export type SpeechProvider = {
  voices(signal: AbortSignal): Promise<readonly { id: string; label: string; language: string }[]>;
  synthesize(text: string, profile: SpeechProfile, signal: AbortSignal): Promise<SpeechAudio>;
  /** Resolve only after playback ends. Stop the output on cancellation. */
  play(
    clip: SpeechAudio,
    output: { deviceId: string; volume: number },
    signal: AbortSignal,
  ): Promise<void>;
  /** Supply only with owner's explicit retention consent. The provider owns the destination. */
  retain?(clip: SpeechAudio, signal: AbortSignal): Promise<void>;
};

function snapshot(audio: SpeechAudio) {
  if (
    !(audio.bytes instanceof Uint8Array) ||
    audio.bytes.length < 12 ||
    audio.bytes.length > 10 * 1024 * 1024
  )
    throw Error("Choose a generated clip up to 10 MiB");
  const bytes = Buffer.from(audio.bytes);
  if (
    audio.format === "wav"
      ? bytes.toString("latin1", 0, 4) !== "RIFF" || bytes.toString("latin1", 8, 12) !== "WAVE"
      : audio.format !== "mp3" ||
        (bytes.toString("latin1", 0, 3) !== "ID3" &&
          !(bytes[0] === 255 && (bytes[1] & 224) === 224))
  )
    throw Error("Expected WAV or MP3 output");
  return { format: audio.format, bytes };
}

/** One trusted provider per companion instance. Keep opaque handles inside the owning session. */
export function createSpeechSession(provider: SpeechProvider, owner: AbortSignal) {
  owner.throwIfAborted();
  const scope = new AbortController();
  type Entry = {
    clip: SpeechAudio;
    expiresAt: number;
    expiry: NodeJS.Timeout;
    scope: AbortController;
    playing?: AbortController;
    retaining: boolean;
  };
  const entries = new Map<string, Entry>();
  let bytes = 0,
    pending = 0;
  function release(handle: string) {
    const entry = entries.get(handle);
    if (!entry) return;
    entries.delete(handle);
    bytes -= entry.clip.bytes.length;
    clearTimeout(entry.expiry);
    entry.scope.abort();
  }
  function close() {
    owner.removeEventListener("abort", close);
    scope.abort();
    for (const handle of entries.keys()) release(handle);
  }
  owner.addEventListener("abort", close, { once: true });
  function lookup(handle: string) {
    scope.signal.throwIfAborted();
    const entry = entries.get(handle);
    if (!entry || entry.expiresAt <= Date.now()) {
      release(handle);
      throw Error("Unknown or expired speech handle");
    }
    return entry;
  }
  async function run<T>(operation: (signal: AbortSignal) => Promise<T>, signal = scope.signal) {
    signal.throwIfAborted();
    if (pending >= 4) throw Error("Speech provider busy");
    pending++;
    try {
      const result = await operation(signal);
      signal.throwIfAborted();
      return result;
    } finally {
      pending--;
    }
  }
  return {
    voices: () =>
      run(async (signal) => {
        const catalog = await provider.voices(signal);
        if (
          catalog.length > 256 ||
          new Set(catalog.map((item) => item.id)).size !== catalog.length ||
          catalog.some(
            (item) =>
              [item.id, item.label, item.language].some(
                (s) => typeof s !== "string" || s.length > 200,
              ) ||
              !item.id ||
              !item.label,
          )
        )
          throw Error("Provide up to 256 voices with distinct identifiers");
        return catalog.map(({ id, label, language }) => ({ id, label, language }));
      }),
    async synthesize(text: string, { voice, rate = 1, pitch = 1 }: SpeechProfile) {
      if (
        !text.trim() ||
        text.length > 2000 ||
        voice.length > 200 ||
        !Number.isFinite(rate) ||
        rate < 0.1 ||
        rate > 3 ||
        !Number.isFinite(pitch) ||
        pitch < 0 ||
        pitch > 2
      )
        throw Error("Invalid speech request");
      if (entries.size >= 16) throw Error("Release a speech handle before generating more audio");
      const clip = snapshot(
        await run((signal) => provider.synthesize(text, { voice, rate, pitch }, signal)),
      );
      scope.signal.throwIfAborted();
      if (entries.size >= 16 || bytes + clip.bytes.length > 32 * 1024 * 1024)
        throw Error("Speech capacity reached");
      const handle = randomUUID(),
        ttl = 600_000,
        expiresAt = Date.now() + ttl;
      entries.set(handle, {
        clip,
        expiresAt,
        scope: new AbortController(),
        retaining: false,
        expiry: setTimeout(() => release(handle), ttl).unref(),
      });
      bytes += clip.bytes.length;
      return { handle, expiresAt, format: clip.format, bytes: clip.bytes.length };
    },
    async play(handle: string, deviceId = "", volume = 1) {
      if (deviceId.length > 200 || !Number.isFinite(volume) || volume < 0 || volume > 1)
        throw Error("Invalid playback output");
      const entry = lookup(handle);
      if (entry.playing) throw Error("Clip already playing");
      const playing = new AbortController();
      entry.playing = playing;
      try {
        await run(
          (signal) => provider.play(snapshot(entry.clip), { deviceId, volume }, signal),
          AbortSignal.any([playing.signal, entry.scope.signal]),
        );
      } finally {
        entry.playing = undefined;
      }
    },
    stop(handle: string) {
      lookup(handle).playing?.abort();
    },
    async retain(handle: string) {
      const entry = lookup(handle);
      if (!provider.retain) throw Error("Retention disabled");
      if (entry.retaining) throw Error("Clip already submitted for retention");
      await run((signal) => {
        entry.retaining = true;
        return provider.retain!(snapshot(entry.clip), signal);
      }, entry.scope.signal);
    },
    release,
    close,
  };
}
