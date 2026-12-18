// Trusted workflow entry point. Never check out course or student repositories.
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const hub = "SOI-AD/KGPractica";
const branch = "kgpractica-analytics";
const validName = (s) =>
  typeof s === "string" && /^[a-zA-Z0-9_.-]{1,100}$/.test(s) && s !== "." && s !== "..";
const recipient = (s) => typeof s === "string" && /^age1[02-9ac-hj-np-z]{58}$/.test(s);
const failure = () => new Error("Unexpected GitHub response. No report was published.");
async function request(path, method = "GET", body) {
  const response = await fetch("https://api.github.com/" + path, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: "Bearer " + process.env.GITHUB_TOKEN,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 404 && method === "GET") return null;
  if (!response.ok)
    throw new Error(
      "GitHub request failed (HTTP " + response.status + "). Check permissions and rate limits.",
    );
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 4_000_000) throw failure();
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw failure();
  }
}
async function* pages(api, path) {
  for (let i = 1; i <= 100; i++) {
    const list = await api(path + "per_page=100&page=" + i);
    if (!Array.isArray(list)) throw failure();
    yield* list;
    if (list.length < 100) return;
  }
  throw failure();
}
export function worker(input, executable = "./target/debug/kgpractica-analytics") {
  const { KGPRACTICA_AGE_PRIVATE_KEY, KGPRACTICA_AGE_PUBLIC_KEY, KGPRACTICA_REPORT_RECIPIENTS } =
    process.env;
  const child = spawnSync(executable, [], {
    input,
    encoding: "utf8",
    maxBuffer: 65536,
    env: { KGPRACTICA_AGE_PRIVATE_KEY, KGPRACTICA_AGE_PUBLIC_KEY, KGPRACTICA_REPORT_RECIPIENTS },
  });
  if (child.status !== 0)
    throw new Error("Check the organization key pair, report recipients and course public keys.");
  return child.stdout.trim();
}
function content(file) {
  if (
    file?.type !== "file" ||
    file.encoding !== "base64" ||
    typeof file.content !== "string" ||
    file.content.length > 980000
  )
    return null;
  return file.content.replaceAll("\n", "");
}
export async function publish(api, run, publicKey, now) {
  if (!recipient(publicKey) || run("check\n") !== "ready")
    throw new Error("Invalid analytics configuration.");
  const git = "repos/" + hub + "/git/";
  const ref = await api(git + "ref/heads/" + branch);
  if (ref) {
    const existing = await api("repos/" + hub + "/contents/config.json?ref=" + ref.object.sha);
    if (
      !content(existing) ||
      JSON.parse(Buffer.from(content(existing), "base64").toString()).format !==
        "kgpractica-analytics-v1"
    )
      throw new Error("This branch is not managed by KGPractica.");
  }
  const tree = [];
  function add(path, value) {
    tree.push({ path, type: "blob", mode: "100644", content: JSON.stringify(value) + "\n" });
  }
  add("config.json", { format: "kgpractica-analytics-v1", recipient: publicKey });
  let unprotected = 0;
  for await (const repo of pages(api, "orgs/SOI-AD/repos?type=public&")) {
    if (
      repo.private !== false ||
      repo.fork !== false ||
      repo.owner?.login !== "SOI-AD" ||
      !validName(repo.name)
    )
      continue;
    const source = "SOI-AD/" + repo.name;
    const path = "repos/" + source;
    const raw = content(await api(path + "/contents/manifest.json"));
    if (!raw) continue;
    let m;
    try {
      m = JSON.parse(Buffer.from(raw, "base64").toString());
    } catch {
      continue;
    }
    if (
      !m?.course_file ||
      typeof m.content_id !== "string" ||
      typeof m.content_version !== "string" ||
      !Array.isArray(m.required_features)
    )
      continue;
    const keys = m.trainer_recipients;
    if (
      m.protect_submissions !== true ||
      !Array.isArray(keys) ||
      !keys.includes(publicKey) ||
      keys.length > 10 ||
      !keys.every(recipient)
    ) {
      unprotected++;
      continue;
    }
    const lines = [
      JSON.stringify({
        repository: source,
        content_id: m.content_id,
        version: m.content_version,
        recipients: keys,
        generated_at: now,
      }),
    ];
    const accounts = new Set();
    let bytes = 0;
    if (repo.forks_count > 0) {
      for await (const fork of pages(api, path + "/forks?")) {
        if (
          fork.private !== false ||
          fork.fork !== true ||
          !validName(fork.name) ||
          !validName(fork.owner?.login) ||
          !Number.isSafeInteger(fork.owner.id) ||
          accounts.has(fork.owner.id)
        )
          continue;
        const file = await api(
          "repos/" +
            fork.owner.login +
            "/" +
            fork.name +
            "/contents/submissions/outcome.json.age?ref=main",
        );
        if (!file) continue;
        accounts.add(fork.owner.id);
        const blob = content(file);
        if (!blob || !/^[A-Za-z0-9+/]+=*$/.test(blob)) {
          lines.push("invalid");
          continue;
        }
        bytes += blob.length;
        if (bytes > 64000000) throw failure();
        lines.push(blob);
      }
    }
    const ciphertext = run(lines.join("\n") + "\n");
    if (!/^[A-Za-z0-9+/]+=*$/.test(ciphertext)) throw failure();
    add("reports/" + repo.name.toLowerCase() + ".json", { ciphertext });
  }
  const newTree = await api(git + "trees", "POST", { tree });
  const commit = await api(git + "commits", "POST", {
    message: "Refresh encrypted teaching reports",
    tree: newTree.sha,
    parents: ref ? [ref.object.sha] : [],
  });
  if (ref) await api(git + "refs/heads/" + branch, "PATCH", { sha: commit.sha, force: false });
  else await api(git + "refs", "POST", { ref: "refs/heads/" + branch, sha: commit.sha });
  return { courses: tree.length - 1, unprotected };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (
      process.env.GITHUB_REPOSITORY !== hub ||
      process.env.GITHUB_REF !== "refs/heads/main" ||
      !process.env.GITHUB_TOKEN
    )
      throw failure();
    const { courses, unprotected } = await publish(
      request,
      worker,
      process.env.KGPRACTICA_AGE_PUBLIC_KEY,
      new Date().toISOString(),
    );
    console.log(
      "Encrypted course reports:",
      courses,
      "Courses needing protection or key migration:",
      unprotected,
    );
  } catch (err) {
    console.error(
      "Analytics failed. Check the environment, API limits, recipient configuration and branch permissions.",
      err instanceof Error && err.message.startsWith("GitHub request failed (HTTP ")
        ? err.message
        : "",
    );
    process.exitCode = 1;
  }
}
