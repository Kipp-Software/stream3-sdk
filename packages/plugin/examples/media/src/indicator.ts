// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { bindOverlay } from "@stream3/plugin/overlays";
import type plugin from "./plugin.js";
bindOverlay<typeof plugin, "indicator">("indicator", (state, bridge) => {
  const image = document.querySelector<HTMLImageElement>("#signal")!;
  const badge = state.library?.badge;
  image.hidden = !badge?.asset;
  if (badge?.asset) {
    image.src = bridge.asset(badge.asset);
    image.alt = badge.title;
    image.style.objectFit = badge.fit;
    image.style.transform = "scale(" + badge.zoom / 100 + ")";
  } else image.removeAttribute("src");
  document.getElementById("label")!.textContent = state.properties.label;
});
