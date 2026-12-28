// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
import { definePlugin } from "@stream3/plugin";

export default definePlugin({
  id: "example.overlay",
  name: "Stream banner",
  author: "Example",
  version: "1.0.0",
  readme: "README.md",
  components: {
    banner: {
      name: "Stream banner",
      entry: "index.html",
      script: "src/banner.ts",
      style: "banner.css",
      size: {
        width: 640,
        height: 100,
      },
      properties: [
        {
          key: "title",
          type: "text",
          label: "Title",
          default: "Welcome",
        },
      ],
    },
  },
});
