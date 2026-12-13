// Types for scripts/runtime-pack.mjs, used by tests.
import type { KeyObject } from "node:crypto";

export interface PackFileEntry {
  path: string;
  size: number;
  sha256: string;
}

export interface PackIndexEntry {
  name: string;
  version: string;
  minimum_app_version: string;
  url: string;
  size: number;
  sha256: string;
  files: PackFileEntry[];
}

export const PACKS: Record<string, { package: string; dir: string; files: string[] }>;
export function tar(files: { name: string; data: Uint8Array }[]): Buffer;
export function buildPack(options: {
  name: string;
  version: string;
  files: { name: string; data: Uint8Array }[];
  urlBase: string;
}): { archive: Buffer; fileName: string; entry: PackIndexEntry };
export function signingKey(text: string): KeyObject;
export function publicKeyBase64(privateKey: KeyObject): string;
export function signIndex(
  entries: PackIndexEntry[],
  privateKey: KeyObject,
): { index: Buffer; signature: string };
export function mergeEntries(previous: PackIndexEntry[], added: PackIndexEntry[]): PackIndexEntry[];
export function checkEntry(entry: unknown): PackIndexEntry;
