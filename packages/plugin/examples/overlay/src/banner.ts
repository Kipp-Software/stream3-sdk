// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { bindOverlay } from "@stream3/plugin/overlays";
import type plugin from "./plugin.js";
const title = document.querySelector<HTMLButtonElement>("#title")!;
bindOverlay<typeof plugin, "banner">("banner", (state, bridge) => {
  title.textContent = state.properties.title;
  title.disabled = false;
  const paint = () => title.setAttribute("aria-pressed", String(bridge.choice === "warm"));
  paint();
  title.onclick = () => {
    if (bridge.rememberChoice(bridge.choice === "warm" ? null : "warm")) paint();
  };
});
