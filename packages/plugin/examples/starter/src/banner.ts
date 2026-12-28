// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { bindOverlay } from "@stream3/plugin/overlays";
import type plugin from "./plugin.js";
bindOverlay<typeof plugin, "banner">("banner", (state) => {
  document.getElementById("title")!.textContent = state.properties.title;
  const message = document.getElementById("message")!;
  if (state.status !== "ready") {
    message.textContent = state.message;
    return;
  }
  const chat = state.data.message;
  message.textContent = chat?.text
    ? (chat.author ?? "Viewer") + ": " + chat.text
    : "Waiting for chat";
});
