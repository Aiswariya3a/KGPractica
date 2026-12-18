// Only public recipients cross this boundary. Never accept a private identity.
import { readFileSync, writeFileSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import process from "node:process";

const url = "https://raw.githubusercontent.com/SOI-AD/KGPractica/kgpractica-analytics/config.json";
const valid = (s) => typeof s === "string" && /^age1[02-9ac-hj-np-z]{58}$/.test(s);

export function protect(manifest, config, trainer, check = false) {
  if (config.format !== "kgpractica-analytics-v1" || !valid(config.recipient))
    throw new Error("Invalid organization recipient");
  const existing = manifest.trainer_recipients ?? [];
  if (!Array.isArray(existing) || !existing.every(valid))
    throw new Error("Invalid existing recipients");
  const version = /^(\d+)\.(\d+)\.(\d+)$/.exec(manifest.minimum_app_version);
  if (!version) throw new Error("A stable minimum_app_version is required");
  const old = Number(version[1]) === 0 && Number(version[2]) < 5;
  if (check) {
    if (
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
  if (!valid(trainer) || trainer === config.recipient)
    throw new Error("Use the creator's public Teach recipient");
  const keys = [...new Set([config.recipient, trainer, ...existing])];
  if (keys.length > 10) throw new Error("Review recipient rotation. The limit is ten.");
  return {
    ...manifest,
    minimum_app_version: old ? "0.5.0" : manifest.minimum_app_version,
    protect_submissions: true,
    trainer_recipients: keys,
  };
}

function trainerKey(account) {
  if (valid(account)) return account;
  if (!/^[1-9][0-9]{0,19}$/.test(account ?? ""))
    throw new Error("Expected a numeric GitHub ID or public recipient");
  const data =
    process.platform === "win32"
      ? process.env.APPDATA
      : process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
  return readFileSync(
    join(data, "org.kgpractica.desktop", "teaching-" + account + ".pub"),
    "utf8",
  ).trim();
}

async function main() {
  const [folder, account] = process.argv.slice(2);
  const check = account === "--check";
  const file = join(folder, "manifest.json");
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 262144)
    throw new Error("Invalid course manifest file");
  const m = JSON.parse(readFileSync(file, "utf8"));
  const res = await globalThis.fetch(url, {
    redirect: "error",
    signal: globalThis.AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error("Organization key unavailable");
  const out = protect(m, await res.json(), check ? null : trainerKey(account), check);
  if (!check) writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  process.stdout.write("Organization encryption verified.\n");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    process.stderr.write(
      "Encryption check failed. Verify the organization key publication, course manifest, and creator’s public Teach recipient. Do not publish this course yet.\n",
    );
    process.exitCode = 1;
  });
}
