// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
/** Select the transport used by a request/response client. Event streams always use WebSocket. */
export type CommandTransport = "http" | "websocket";
export { sendAction } from "./udp.js";
