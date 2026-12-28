// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  communitySettingDefaults,
  validateCommunitySettings,
  pluginFrameAssetPolicy,
  pluginFrameAssetUrls,
  libraryValues,
  pluginFrameDocument,
  renderPluginTemplate,
} from "../generated/compiler.mjs";
import { once } from "node:events";
import { watch } from "node:fs";
import { createServer } from "node:http";
import { project } from "./project.js";
import { checked } from "./check.js";
import { fixtures } from "./samples.js";

const escape = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const json = (value: unknown) => JSON.stringify(value).replaceAll("<", "\\u003c");
const htmlType = "text/html; charset=utf-8";

async function render(
  directory: string,
  origin: string,
  compile: ReturnType<typeof project>,
  dev: boolean,
) {
  const snapshot = await checked(directory, compile);
  const { app } = snapshot;
  const local = await fixtures(directory, app.manifest);
  const components = app.plugins.flatMap((p) => p.components);
  const checks =
    dev || !components.length
      ? await (await import("./runner.js")).testCheckedPlugin(directory, snapshot)
      : undefined;
  const status = checks
    ? String(checks.passed) + " guest tests passed. " + checks.components + " overlays checked."
    : "Local preview with sample data. Remote media is disabled.";
  const frames = new Map<string, { content: string; policy: string }>();
  const samples: Record<string, unknown> = {};
  const assets = new Map<string, { mime: string; bytes: Buffer }>();
  const sections = components.map((component) => {
    const { id, name } = component;
    const definition = app.manifest.components![id];
    const sample = local.components?.[id];
    const fields = definition.properties ?? [];
    const properties = validateCommunitySettings(fields, {
      ...communitySettingDefaults(fields),
      ...sample?.properties,
    });
    const inputs = Object.keys(definition.inputs ?? {});
    const data = sample?.data ?? app.samples?.[id];
    const state =
      data || !inputs.length
        ? { status: "ready", data: data ?? {} }
        : {
            status: "waiting",
            message: "Add a component sample or local data to stream3.test.json",
          };
    const descriptors = component.html !== undefined ? (component.assets ?? []) : [];
    for (const asset of descriptors) {
      const payload = app.assets?.find(
        (entry) => entry.hash === asset.hash && entry.mime === asset.mime,
      );
      if (!payload) throw new Error(`Missing asset for ${id}`);
      const path = "/plugin-assets/" + asset.hash;
      if (!assets.has(path))
        assets.set(path, { mime: asset.mime, bytes: Buffer.from(payload.data, "base64") });
    }
    const path = "/component/" + id;
    const mount = crypto.randomUUID();
    const policy = pluginFrameAssetPolicy(descriptors, origin);
    const html =
      component.html ??
      escape(
        state.status === "ready"
          ? renderPluginTemplate(component.template!, { ...state.data, properties })
          : state.message!,
      );
    const content = pluginFrameDocument(
      html,
      mount,
      policy,
      pluginFrameAssetUrls(descriptors, origin),
    );
    frames.set(path, { content, policy });
    samples[mount] = {
      ...state,
      properties,
      ...(component.html !== undefined && component.library
        ? { library: libraryValues(component) }
        : {}),
    };
    const size = definition.size ?? { width: 640, height: 360 };
    return `<section><h2>${escape(name)}</h2><iframe sandbox="allow-scripts" data-mount="${mount}" title="${escape(name)}" src="${path}" width="${size.width}" height="${size.height}"></iframe></section>`;
  });
  return {
    frames,
    assets,
    body: `<script>
    const samples=${json(samples)};
    window.addEventListener("message",event=>{
      if(event.data?.type!=="stream3:ready")return;
      const frame=Array.from(document.querySelectorAll("iframe")).find(frame=>frame.contentWindow===event.source);
      if(!frame||frame.dataset.mount!==event.data.mountId)return;
      const mountId=frame.dataset.mount;
      const {port1,port2}=new MessageChannel();
      port1.onmessage=({data})=>{
        if(data?.type!=="stream3:ack"||data.mountId!==mountId||data.sequence!==1)return;
        port1.close();
        requestAnimationFrame(()=>requestAnimationFrame(()=>{frame.dataset.sampleReady="true";}));
      };
      event.source.postMessage({type:"stream3:connect",mountId},"*",[port2]);
      port1.postMessage({type:"stream3:data",mountId,sequence:1,value:samples[mountId]});
    });
    window.addEventListener("load",()=>document.querySelectorAll("iframe").forEach(frame=>frame.contentWindow.postMessage({type:"stream3:probe"},"*")));
    </script><h1>${escape(app.manifest.metadata.name)}</h1><p>${escape(status)}</p>${sections.join("")}`,
  };
}

export async function previewPlugin(
  directory: string,
  { port = 0, dev = false }: { port?: number; dev?: boolean } = {},
) {
  let revision = 0;
  let current: Awaited<ReturnType<typeof render>> | undefined;
  let message = "";
  const server = createServer((request, response) => {
    const path = request.url ?? "";
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    if (request.headers.host !== origin.slice(7) || request.method !== "GET")
      return response.writeHead(400).end();
    const frame = current?.frames.get(path);
    if (frame !== undefined)
      return response
        .writeHead(200, {
          "Content-Type": htmlType,
          "Content-Security-Policy": `sandbox allow-scripts; ${frame.policy}; frame-ancestors ${origin}`,
        })
        .end(frame.content);
    const asset = current?.assets.get(path);
    if (asset)
      return response
        .writeHead(200, { "Content-Type": asset.mime, "Access-Control-Allow-Origin": "*" })
        .end(asset.bytes);
    if (path === "/revision")
      return response.writeHead(200, { "Content-Type": "text/plain" }).end(String(revision));
    if (path !== "/") return response.writeHead(404).end();
    response.writeHead(200, {
      "Content-Type": htmlType,
      "Content-Security-Policy":
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src 'self'; connect-src 'self'; frame-ancestors 'none'",
    }).end(`<!doctype html><meta charset="utf-8"><title>stream3 preview</title>
      <style>body{font:14px system-ui;margin:24px;background:#17181a;color:#eee}h1{font-size:18px}h2{font-size:15px}section{overflow:auto}iframe{border:1px solid #464649}pre{white-space:pre-wrap;color:#ffa29c}</style>
      ${current?.body ?? `<pre>${escape(message)}</pre>`}
      ${dev ? `<script>setInterval(async()=>{if(await (await fetch('/revision')).text()!=='${revision}')location.reload()},200)</script>` : ""}`);
  });
  let origin = "";
  let pending: NodeJS.Timeout | undefined;
  let watcher: ReturnType<typeof watch> | undefined;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(pending);
    watcher?.close();
    server.close();
    server.closeAllConnections();
  };
  try {
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Cannot bind local preview");
    origin = `http://127.0.0.1:${address.port}`;
    const compile = project(directory);
    // One editor owns one incremental TypeScript program. Batch rapid saves,
    // then run at most one rebuild and keep only the newest pending revision.
    let requested = 0;
    let compiling = false;
    async function refresh() {
      if (compiling || closed) return;
      compiling = true;
      try {
        while (!closed) {
          const revisionToBuild = requested;
          try {
            const view = await render(directory, origin, compile, dev);
            if (revisionToBuild !== requested) continue;
            current = view;
          } catch (error) {
            if (!dev) throw error;
            if (revisionToBuild !== requested) continue;
            current = undefined;
            message = error instanceof Error ? error.message : String(error);
          }
          revision++;
          return;
        }
      } finally {
        compiling = false;
      }
    }
    if (dev)
      watcher = watch(directory, { recursive: true }, (_event, name) => {
        if (
          name
            ?.split(/[\\/]/)
            .some((part) => part === "node_modules" || part === ".git" || part === "dist")
        )
          return;
        clearTimeout(pending);
        pending = setTimeout(() => {
          requested++;
          void refresh();
        }, 150);
      });
    await refresh();
    return { url: origin, close };
  } catch (error) {
    close();
    throw error;
  }
}

/** Supply a disposable browser page. Callers own the page and screenshot bytes. */
export async function capturePluginFrame(
  directory: string,
  component: string,
  page: {
    goto(url: string): Promise<unknown>;
    locator(selector: string): { screenshot(): Promise<Uint8Array> };
  },
) {
  const { app } = await checked(directory);
  if (!app.manifest.components || !Object.hasOwn(app.manifest.components, component))
    throw Error("Choose a declared component.");
  const preview = await previewPlugin(directory);
  try {
    await page.goto(preview.url);
    return await page
      .locator('iframe[data-sample-ready="true"][src="/component/' + component + '"]')
      .screenshot();
  } finally {
    preview.close();
  }
}
