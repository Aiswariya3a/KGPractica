// Copies the bundled WebAssembly runtimes (ADR-0015) from node_modules into public/runtimes/,
// verifying each file against runtimes.lock.json. A mismatch stops the build: a changed runtime
// must be reviewed and re-pinned deliberately with `npm run runtimes -- --update`.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOCK = join(root, "runtimes.lock.json");

/** Runtime → package and the files the worker loads. */
const RUNTIMES = {
  pyodide: {
    package: "pyodide",
    files: [
      "pyodide.mjs",
      "pyodide.asm.mjs",
      "pyodide.asm.wasm",
      "python_stdlib.zip",
      "pyodide-lock.json",
    ],
  },
  sqljs: { package: "sql.js", files: ["dist/sql-wasm-browser.wasm"] },
  // Only the compiler's JavaScript; its data comes from the signed C runtime pack.
  clang: { package: "@yowasp/clang", files: ["gen/bundle.js"] },
};

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

const update = process.argv.includes("--update");
const lock = update ? {} : JSON.parse(readFileSync(LOCK, "utf8"));
let failed = false;

for (const [name, runtime] of Object.entries(RUNTIMES)) {
  const pkgDir = join(root, "node_modules", runtime.package);
  const { version } = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  const outDir = join(root, "public", "runtimes", name);
  mkdirSync(outDir, { recursive: true });
  if (update) lock[name] = { package: runtime.package, version, files: {} };
  const pinned = lock[name];
  if (!pinned || pinned.version !== version) {
    console.error(
      `${name}: installed ${runtime.package}@${version}, lock pins ${pinned?.version ?? "nothing"}`,
    );
    failed = true;
    continue;
  }
  for (const file of runtime.files) {
    const src = join(pkgDir, file);
    const hash = sha256(src);
    if (update) pinned.files[file] = hash;
    else if (pinned.files[file] !== hash) {
      console.error(`${name}: ${file} does not match its pinned SHA-256`);
      failed = true;
      continue;
    }
    copyFileSync(src, join(outDir, file.split("/").pop()));
  }
}

if (update) writeFileSync(LOCK, JSON.stringify(lock, null, 2) + "\n");
if (failed) {
  console.error(
    "Runtime files were not copied. Review the change, then run: npm run runtimes -- --update",
  );
  process.exit(1);
}
console.log(update ? "runtimes.lock.json updated" : "runtimes verified and copied");
