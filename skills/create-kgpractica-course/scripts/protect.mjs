// Only public recipients cross this boundary. Never accept a private identity.
//
//   node scripts/protect.mjs COURSE_ROOT                      add the signed-in creator (gh) automatically
//   node scripts/protect.mjs COURSE_ROOT CREATOR_ID_OR_KEY    add a specific creator
//   node scripts/protect.mjs COURSE_ROOT --share LOGIN...     share with co-trainers by GitHub username
//   node scripts/protect.mjs COURSE_ROOT --check              verify before an SOI-AD release
import { readFileSync, writeFileSync, lstatSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import process from "node:process";
import { Buffer } from "node:buffer";

const url = "https://raw.githubusercontent.com/SOI-AD/KGPractica/kgpractica-analytics/config.json";
const valid = (s) => typeof s === "string" && /^age1[02-9ac-hj-np-z]{58}$/.test(s);
const login = (s) =>
  typeof s === "string" && /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(s);
export const TRAINERS = "trainers.json";

/**
 * Adds the organization key (when `config` is published; `null` while it is not) and the creator
 * key, enables protection and requires 0.5.0. With `check`, only verifies an SOI-AD release.
 */
export function protect(manifest, config, trainer, check = false, extra = []) {
  if (config !== null && (config?.format !== "kgpractica-analytics-v1" || !valid(config.recipient)))
    throw new Error("Invalid organization recipient");
  const existing = manifest.trainer_recipients ?? [];
  if (!Array.isArray(existing) || !existing.every(valid))
    throw new Error("Invalid existing recipients");
  const version = /^(\d+)\.(\d+)\.(\d+)$/.exec(manifest.minimum_app_version);
  if (!version) throw new Error("A stable minimum_app_version is required");
  const old = Number(version[1]) === 0 && Number(version[2]) < 5;
  if (check) {
    if (
      config === null ||
      old ||
      manifest.protect_submissions !== true ||
      !existing.includes(config.recipient) ||
      !existing.some((k) => k !== config.recipient)
    )
      throw new Error(
        "Protect this course with the organization and trainer recipients and require KGPractica 0.5.0 or newer",
      );
    return manifest;
  }
  if (!valid(trainer) || trainer === config?.recipient)
    throw new Error("Use the creator's public Teach recipient");
  if (!extra.every(valid)) throw new Error("Invalid co-trainer recipient");
  const keys = [...new Set([config?.recipient, trainer, ...existing, ...extra].filter(Boolean))];
  if (keys.length > 10) throw new Error("Review recipient rotation. The limit is ten.");
  return {
    ...manifest,
    minimum_app_version: old ? "0.5.0" : manifest.minimum_app_version,
    protect_submissions: true,
    trainer_recipients: keys,
  };
}

/** Records who each key belongs to, in the same format KGPractica Teach → Share writes. */
export function recordTrainers(text, people, at = new Date().toISOString()) {
  let doc = null;
  try {
    doc = text ? JSON.parse(text) : null;
  } catch {
    doc = null;
  }
  const list =
    doc?.format === "kgpractica-trainers-v1" && Array.isArray(doc.trainers) ? doc.trainers : [];
  for (const p of people) {
    if (!login(p.login) || !Number.isSafeInteger(p.github_id) || !p.recipients.every(valid))
      throw new Error("Invalid trainer");
    const i = list.findIndex((t) => t.github_id === p.github_id);
    const merged = [...new Set([...(i >= 0 ? list[i].recipients : []), ...p.recipients])];
    const row = {
      login: p.login,
      github_id: p.github_id,
      recipients: merged,
      added_at: i >= 0 ? list[i].added_at : at,
    };
    if (i >= 0) list[i] = row;
    else list.push(row);
  }
  return (
    JSON.stringify(
      {
        format: "kgpractica-trainers-v1",
        about:
          "People whose public keys are in manifest.json trainer_recipients. Managed by KGPractica Teach → Share. Public keys only.",
        trainers: list,
      },
      null,
      2,
    ) + "\n"
  );
}

/** Valid keys from a published teaching.pub, in order. */
export function parseKeys(text) {
  return [
    ...new Set(
      String(text)
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(valid),
    ),
  ].slice(0, 5);
}

function dataDir() {
  return process.platform === "win32"
    ? process.env.APPDATA
    : process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
}

function trainerKey(account) {
  if (valid(account)) return account;
  if (!/^[1-9][0-9]{0,19}$/.test(account ?? ""))
    throw new Error("Expected a numeric GitHub ID or public recipient");
  return readFileSync(
    join(dataDir(), "org.kgpractica.desktop", "teaching-" + account + ".pub"),
    "utf8",
  ).trim();
}

/** The signed-in GitHub CLI account, run without a shell. */
function signedIn() {
  const out = execFileSync("gh", ["api", "user", "--jq", "[.id, .login] | @tsv"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 20000,
  }).trim();
  const [id, name] = out.split("\t");
  if (!/^[1-9][0-9]{0,19}$/.test(id) || !login(name))
    throw new Error("No signed-in GitHub account");
  return { github_id: Number(id), login: name };
}

async function getJson(path) {
  const res = await globalThis.fetch("https://api.github.com/" + path, {
    redirect: "error",
    headers: { accept: "application/vnd.github+json" },
    signal: globalThis.AbortSignal.timeout(15000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("GitHub unavailable");
  return res.json();
}

/** A co-trainer's published public keys (their public kgpractica-keys repository). */
export async function coTrainer(name, get = getJson) {
  if (!login(name)) throw new Error("Invalid GitHub username");
  const user = await get(`users/${name}`);
  if (!user || user.type !== "User") throw new Error(`No GitHub account called ${name}`);
  const repo = await get(`repos/${user.login}/kgpractica-keys`);
  if (!repo || repo.owner?.id !== user.id || repo.fork !== false || repo.private !== false)
    throw new Error(
      `${user.login} has not published a teaching key (Teach → Let course owners find me)`,
    );
  const file = await get(`repos/${user.login}/kgpractica-keys/contents/teaching.pub`);
  const keys =
    file?.encoding === "base64"
      ? parseKeys(Buffer.from(file.content, "base64").toString("utf8"))
      : [];
  if (!keys.length) throw new Error(`${user.login} has not published a teaching key`);
  return { login: user.login, github_id: user.id, recipients: keys };
}

function readManifest(folder) {
  const file = join(folder, "manifest.json");
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 262144)
    throw new Error("Invalid course manifest file");
  return { file, manifest: JSON.parse(readFileSync(file, "utf8")) };
}

async function orgConfig() {
  try {
    const res = await globalThis.fetch(url, {
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(15000),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function main() {
  const [folder, first, ...rest] = process.argv.slice(2);
  const check = first === "--check";
  const share = first === "--share";
  const { file, manifest } = readManifest(folder);
  const config = await orgConfig();
  if (check) {
    protect(manifest, config, null, true);
    process.stdout.write("Organization encryption verified.\n");
    return;
  }
  const people = [];
  let creator;
  if (share) {
    if (!rest.length) throw new Error("Name at least one GitHub username");
    for (const name of rest) people.push(await coTrainer(name));
    // The creator is already listed; keep the first non-organization key as the creator.
    creator = (manifest.trainer_recipients ?? []).find((k) => k !== config?.recipient);
    if (!creator) throw new Error("Add the creator first");
  } else if (first) {
    creator = trainerKey(first);
  } else {
    const me = signedIn();
    creator = trainerKey(String(me.github_id));
    people.push({ ...me, recipients: [creator] });
  }
  const out = protect(
    manifest,
    config,
    creator,
    false,
    people.flatMap((p) => p.recipients),
  );
  writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  if (people.length) {
    const path = join(folder, TRAINERS);
    writeFileSync(path, recordTrainers(existsSync(path) ? readFileSync(path, "utf8") : "", people));
  }
  if (config === null) {
    process.stdout.write(
      "Protected for the listed trainers. The organization key is not published yet: run this again before an SOI-AD release (--check fails until then).\n",
    );
  } else {
    process.stdout.write(
      `Protected for ${out.trainer_recipients.length} keys, including the organization key.\n`,
    );
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    process.stderr.write(
      `Encryption setup failed: ${e instanceof Error ? e.message : "unknown error"}. Do not publish this course yet.\n`,
    );
    process.exitCode = 1;
  });
}
