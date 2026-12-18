#!/usr/bin/env node
// Packaging smoke test (Phase 10): launches the built KGPractica binary through tauri-driver
// (W3C WebDriver) and checks that it starts, that the bundled UI loads under the production
// CSP, and that IPC works (the Git check passes and the next setup step appears).
//
// Usage: node scripts/smoke.mjs <path-to-kgpractica-binary>
// Needs `tauri-driver` on PATH, plus the platform's WebDriver: msedgedriver on Windows,
// WebKitWebDriver on Linux. macOS is not supported (ADR-0028).
//
// No npm dependencies: plain fetch against the WebDriver HTTP API.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const DRIVER = "http://127.0.0.1:4444";
const TIMEOUT_MS = 60_000;

const app = process.argv[2] && resolve(process.argv[2]);
if (!app || !existsSync(app)) {
  console.error("usage: node scripts/smoke.mjs <path-to-kgpractica-binary>");
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function wd(method, path, body) {
  const res = await fetch(`${DRIVER}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(json.value ?? json)}`);
  return json.value;
}

async function until(what, f) {
  const end = Date.now() + TIMEOUT_MS;
  let last;
  while (Date.now() < end) {
    try {
      const v = await f();
      if (v) return v;
    } catch (e) {
      last = e;
    }
    await sleep(500);
  }
  throw new Error(`timed out waiting for ${what}${last ? `: ${last.message}` : ""}`);
}

const ELEMENT = "element-6066-11e4-a52e-4a4e5fa4ac25";

async function textOf(session, xpath) {
  const el = await wd("POST", `/session/${session}/element`, { using: "xpath", value: xpath });
  return wd("GET", `/session/${session}/element/${el[ELEMENT]}/text`);
}

const driver = spawn("tauri-driver", [], { stdio: "inherit" });
let session;
let failed = false;
try {
  await until("tauri-driver", async () => (await fetch(`${DRIVER}/status`)).ok);
  const tauriOptions = { application: app };
  if (process.platform === "win32") {
    // msedgedriver waits for WebView2 to write DevToolsActivePort into the user-data folder it
    // expects. The app picks its own WebView2 data folder, so on hosted runners the file lands
    // elsewhere and session creation fails with "DevToolsActivePort file doesn't exist". An
    // explicit, empty folder (passed on as WEBVIEW2_USER_DATA_FOLDER) puts both in one place.
    tauriOptions.webviewOptions = {
      userDataFolder: mkdtempSync(join(tmpdir(), "kgpractica-smoke-webview2-")),
    };
  }
  const created = await wd("POST", "/session", {
    capabilities: { alwaysMatch: { "tauri:options": tauriOptions } },
  });
  session = created.sessionId;

  const heading = await until("the Welcome heading", () => textOf(session, "//h1"));
  if (!/KGPractica/.test(heading)) throw new Error(`unexpected heading: ${heading}`);
  console.log(`ok: window opened ("${heading}")`);

  // The next setup step appears only after the Git check over IPC reports Git ready. On a fresh
  // install that is the GitHub step (ADR-0019); if already signed in, the course address step.
  await until("the step after the Git check", () =>
    textOf(
      session,
      "//h2[contains(., 'Connect your GitHub account')] | //label[contains(., 'Course address')]",
    ),
  );
  console.log("ok: IPC works (Git check passed, next setup step shown)");

  const title = await wd("GET", `/session/${session}/title`);
  if (title !== "KGPractica") throw new Error(`unexpected window title: ${title}`);
  console.log("ok: smoke test passed");
} catch (e) {
  failed = true;
  console.error(`smoke test failed: ${e.message}`);
} finally {
  if (session) await wd("DELETE", `/session/${session}`).catch(() => undefined);
  driver.kill();
}
process.exit(failed ? 1 : 0);
