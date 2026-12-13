/**
 * The `@yowasp/clang` bundle the app ships (public/runtimes/clang/bundle.js, pinned in
 * runtimes.lock.json) and the runtime pack it needs: the pack holds that exact version's data.
 */
export const C_PACK_NAME = "c";
export const C_PACK_VERSION = "22.0.0-git20695-13";

/** Data files the bundle fetches; the worker serves exactly these from the installed pack. */
export const C_PACK_FILES = [
  "llvm.core.wasm",
  "llvm.core2.wasm",
  "llvm.core3.wasm",
  "llvm.core4.wasm",
  "llvm-resources.tar",
];
