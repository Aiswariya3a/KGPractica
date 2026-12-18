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

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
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

// Diagnostics. "DevToolsActivePort file doesn't exist" only says that no WebView2 answered the
// driver; these tell a crash at startup apart from a driver or WebView2 problem.
const IDENTIFIER = "org.kgpractica.desktop";
const appDataDirs =
  process.platform === "win32"
    ? [
        join(process.env.LOCALAPPDATA ?? "", IDENTIFIER),
        join(process.env.APPDATA ?? "", IDENTIFIER),
      ]
    : [join(process.env.XDG_DATA_HOME ?? join(process.env.HOME ?? "", ".local/share"), IDENTIFIER)];

function listTree(dir, depth = 2, indent = "  ") {
  if (!existsSync(dir)) return console.log(`${indent}${dir}: (missing)`);
  console.log(`${indent}${dir}:`);
  for (const e of readdirSync(dir, { withFileTypes: true }).slice(0, 40)) {
    console.log(`${indent}  ${e.name}${e.isDirectory() ? "/" : ""}`);
    if (e.isDirectory() && depth > 1) listTree(join(dir, e.name), depth - 1, `${indent}    `);
  }
}

function dumpDiagnostics(webviewDir) {
  console.log("--- diagnostics ---");
  for (const dir of appDataDirs) {
    listTree(dir);
    const log = join(dir, "logs", "kgpractica.log");
    if (existsSync(log)) {
      console.log(`  ${log} (last 40 lines):`);
      for (const line of readFileSync(log, "utf8").trimEnd().split("\n").slice(-40))
        console.log(`    ${line}`);
    }
  }
  if (webviewDir) listTree(webviewDir, 3);
  console.log("--- end diagnostics ---");
}

// Start the app on its own first: if it exits within a few seconds, it crashed at startup and
// the WebDriver error that would follow is only a symptom.
async function preflight() {
  if (process.platform === "win32") {
    const v = spawnSync("msedgedriver", ["--version"], { encoding: "utf8" });
    console.log(`msedgedriver: ${(v.stdout || v.stderr || String(v.error)).trim()}`);
  }
  const child = spawn(app, [], { stdio: "inherit" });
  let exit;
  child.on("exit", (code, signal) => (exit = { code, signal }));
  child.on("error", (e) => (exit = { error: e.message }));
  await sleep(10_000);
  if (exit) {
    throw new Error(`the app exited on its own within 10 s: ${JSON.stringify(exit)}`);
  }
  if (process.platform === "win32")
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill();
  await sleep(2_000);
  console.log("ok: the app starts and stays running without a driver");
}

const driver = spawn("tauri-driver", [], { stdio: "inherit" });
let session;
let failed = false;
let webviewDir;
try {
  await preflight();
  await until("tauri-driver", async () => (await fetch(`${DRIVER}/status`)).ok);
  const tauriOptions = { application: app };
  if (process.platform === "win32") {
    // An explicit, empty WebView2 user-data folder (passed on as WEBVIEW2_USER_DATA_FOLDER), so
    // the driver and the app's WebView2 agree on where DevToolsActivePort is written.
    webviewDir = mkdtempSync(join(tmpdir(), "kgpractica-smoke-webview2-"));
    tauriOptions.webviewOptions = { userDataFolder: webviewDir };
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
  if (!session) dumpDiagnostics(webviewDir);
} finally {
  if (session) await wd("DELETE", `/session/${session}`).catch(() => undefined);
  driver.kill();
}
process.exit(failed ? 1 : 0);
