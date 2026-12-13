// Builds and signs runtime packs (ADR-0015). Run in the protected release environment.
//
//   node scripts/runtime-pack.mjs keygen
//       Prints a new Ed25519 key pair. Store the private key as the release secret
//       KGPRACTICA_RUNTIME_PACK_SIGNING_KEY; build the app with the public key in
//       KGPRACTICA_RUNTIME_PACK_PUBLIC_KEY. Never commit the private key.
//
//   node scripts/runtime-pack.mjs build c --url-base <https://github.com/<owner>/<repo>/releases/download/<tag>> --out <dir>
//       Packs the C compiler's data files (WebAssembly modules and the sysroot archive, never
//       JavaScript) into <out>/c-<version>.tar.zst and writes <out>/c-<version>.entry.json.
//
//   node scripts/runtime-pack.mjs index --out <dir> [--merge <old runtime-packs.json>] <entry.json>...
//       Writes <dir>/runtime-packs.json and signs it with KGPRACTICA_RUNTIME_PACK_SIGNING_KEY
//       into runtime-packs.json.sig (base64 of the detached signature).
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { constants, zstdCompressSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Pack name → npm package and the data files it ships (the app bundles the JavaScript). */
export const PACKS = {
  c: {
    package: "@yowasp/clang",
    dir: "gen",
    files: [
      "llvm.core.wasm",
      "llvm.core2.wasm",
      "llvm.core3.wasm",
      "llvm.core4.wasm",
      "llvm-resources.tar",
    ],
  },
};

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** A minimal ustar archive of flat, regular files. */
export function tar(files) {
  const blocks = [];
  for (const { name, data } of files) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(name)) throw new Error(`bad file name ${name}`);
    const header = Buffer.alloc(512);
    header.write(name, 0, "utf8");
    header.write("0000644\0", 100);
    header.write("0000000\0", 108);
    header.write("0000000\0", 116);
    header.write(data.length.toString(8).padStart(11, "0") + "\0", 124);
    header.write("00000000000\0", 136);
    header.write("        ", 148);
    header.write("0", 156);
    header.write("ustar\0", 257);
    header.write("00", 263);
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

export function buildPack({ name, version, files, urlBase }) {
  const archive = zstdCompressSync(tar(files), {
    params: { [constants.ZSTD_c_compressionLevel]: 19 },
  });
  const fileName = `${name}-${version}.tar.zst`;
  const entry = {
    name,
    version,
    minimum_app_version: "0.1.0",
    url: `${urlBase.replace(/\/$/, "")}/${fileName}`,
    size: archive.length,
    sha256: sha256(archive),
    files: files.map(({ name: path, data }) => ({ path, size: data.length, sha256: sha256(data) })),
  };
  return { archive, fileName, entry };
}

/** Accepts a base64 PKCS#8 key, or a base64 32-byte Ed25519 seed. */
export function signingKey(text) {
  const der = Buffer.from(text.trim(), "base64");
  const pkcs8 =
    der.length === 32
      ? Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), der])
      : der;
  return createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" });
}

export function publicKeyBase64(privateKey) {
  const spki = createPublicKey(privateKey).export({ format: "der", type: "spki" });
  return spki.subarray(spki.length - 32).toString("base64");
}

/** Refuses to sign anything that isn't a pack entry (the app re-checks every field). */
export function checkEntry(e) {
  const ok =
    e &&
    typeof e.name === "string" &&
    typeof e.version === "string" &&
    typeof e.url === "string" &&
    e.url.startsWith("https://github.com/") &&
    Number.isInteger(e.size) &&
    /^[0-9a-f]{64}$/.test(e.sha256) &&
    Array.isArray(e.files) &&
    e.files.length > 0;
  if (!ok) throw new Error("not a runtime pack entry");
  return e;
}

/** New entries replace earlier ones with the same name and version; others are kept. */
export function mergeEntries(previous, added) {
  const key = (e) => `${e.name}@${e.version}`;
  const replaced = new Set(added.map(key));
  return [...previous.filter((e) => !replaced.has(key(e))), ...added];
}

export function signIndex(entries, privateKey) {
  const index = Buffer.from(JSON.stringify({ schema_version: 1, packs: entries }, null, 2) + "\n");
  const signature = sign(null, index, privateKey).toString("base64") + "\n";
  return { index, signature };
}

function option(args, name) {
  const i = args.indexOf(name);
  if (i === -1 || !args[i + 1]) throw new Error(`missing ${name}`);
  return args[i + 1];
}

function main(argv) {
  const [command, ...args] = argv;
  if (command === "keygen") {
    const { privateKey } = generateKeyPairSync("ed25519");
    const pkcs8 = privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
    console.log(
      `Public key (KGPRACTICA_RUNTIME_PACK_PUBLIC_KEY, build setting):\n${publicKeyBase64(privateKey)}\n`,
    );
    console.log(
      `Private key (KGPRACTICA_RUNTIME_PACK_SIGNING_KEY, release secret only; never commit):\n${pkcs8}`,
    );
    return;
  }
  if (command === "build") {
    const name = args[0];
    const pack = PACKS[name];
    if (!pack) throw new Error(`unknown pack ${name}`);
    const out = option(args, "--out");
    const pkgDir = join(root, "node_modules", pack.package);
    const { version } = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
    const files = pack.files.map((file) => ({
      name: file,
      data: readFileSync(join(pkgDir, pack.dir, file)),
    }));
    const built = buildPack({ name, version, files, urlBase: option(args, "--url-base") });
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, built.fileName), built.archive);
    writeFileSync(
      join(out, `${name}-${version}.entry.json`),
      JSON.stringify(built.entry, null, 2) + "\n",
    );
    console.log(`${built.fileName}: ${(built.archive.length / 1048576).toFixed(1)} MiB`);
    return;
  }
  if (command === "index") {
    const out = option(args, "--out");
    const merge = args.indexOf("--merge");
    const optionValues = new Set([args.indexOf("--out") + 1, merge === -1 ? -1 : merge + 1]);
    const added = args
      .filter((a, i) => a.endsWith(".entry.json") && !optionValues.has(i))
      .map((f) => checkEntry(JSON.parse(readFileSync(f, "utf8"))));
    if (added.length === 0) throw new Error("no <name>-<version>.entry.json files given");
    // Older app releases still need the pack versions they were built for: keep them.
    const previous =
      merge === -1
        ? []
        : JSON.parse(readFileSync(option(args, "--merge"), "utf8")).packs.map(checkEntry);
    const entries = mergeEntries(previous, added);
    const key = process.env.KGPRACTICA_RUNTIME_PACK_SIGNING_KEY;
    if (!key) throw new Error("KGPRACTICA_RUNTIME_PACK_SIGNING_KEY is not set");
    const { index, signature } = signIndex(entries, signingKey(key));
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "runtime-packs.json"), index);
    writeFileSync(join(out, "runtime-packs.json.sig"), signature);
    console.log(
      `Signed ${String(entries.length)} pack(s) into ${basename(out)}/runtime-packs.json`,
    );
    return;
  }
  throw new Error(
    "usage: runtime-pack.mjs keygen | build <name> --url-base <url> --out <dir> | index --out <dir> [--merge <index>] <entry.json>...",
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
