/**
 * URL of a course file served by the `kgpractica-asset:` protocol (Rust re-checks every request).
 * Windows WebView2 serves custom schemes as `http://<scheme>.localhost`; other platforms use the
 * scheme directly. Paths are course-root-relative and ASCII-only (content validation).
 */
export function assetUrl(
  contentId: string,
  path: string,
  platform: string = navigator.userAgent,
): string {
  const clean = path.replace(/^\/+/, "");
  return /Windows/i.test(platform)
    ? `http://kgpractica-asset.localhost/${contentId}/${clean}`
    : `kgpractica-asset://localhost/${contentId}/${clean}`;
}

/** Resolves a lesson link against the course root; `null` if it would leave the course. */
export function resolveCoursePath(path: string): string | null {
  const parts: string[] = [];
  for (const part of path.split(/[?#]/)[0]?.split("/") ?? []) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  return parts.length > 0 ? parts.join("/") : null;
}
