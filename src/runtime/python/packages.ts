import type { PyodideAPI } from "pyodide";

/**
 * Loads a course's packages (ADR-0023) into Python by unpacking each wheel into
 * site-packages, so nothing is fetched from the network and no installer runs. Rust has already
 * checked every wheel against its pinned hash; `fetchBytes` reads them from the app's own asset
 * protocol.
 */
export async function loadCoursePackages(
  pyodide: PyodideAPI,
  urls: string[],
  fetchBytes: (url: string) => Promise<Uint8Array>,
): Promise<void> {
  if (urls.length === 0) return;
  const sitePackages = String(
    pyodide.runPython("import sysconfig; sysconfig.get_paths()['purelib']"),
  );
  for (const url of urls) {
    const name = decodeURIComponent(url.slice(url.lastIndexOf("/") + 1));
    if (!/^[A-Za-z0-9_.+-]+\.whl$/.test(name)) {
      throw new Error("A course package has an unexpected name.");
    }
    // Into site-packages: the default is the working folder, which each run changes.
    pyodide.unpackArchive(await fetchBytes(url), "wheel", { extractDir: sitePackages });
  }
  // Python may have scanned site-packages already; make it look again.
  pyodide.runPython("import importlib; importlib.invalidate_caches()");
}
