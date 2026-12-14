import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { describeError } from "../../app/errors";
import type { AppError } from "../../ipc/bindings/AppError";
import type { SavedFile } from "../../ipc/bindings/SavedFile";
import type { StorageInfo } from "../../ipc/bindings/StorageInfo";
import { Button } from "../../ui/components/Button";

export interface SupportServices {
  storage: () => Promise<StorageInfo>;
  openFolder: () => Promise<void>;
  backup: () => Promise<SavedFile>;
  diagnostics: () => Promise<string>;
  saveDiagnostics: () => Promise<SavedFile>;
  copy: (text: string) => Promise<void>;
}

function errorText(e: unknown): string {
  return typeof e === "object" && e !== null && "code" in e && "message" in e
    ? describeError(e as AppError)
    : "Something went wrong. Try again.";
}

function size(bytes: number): string {
  if (bytes < 1024 * 1024) return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Settings → Your data: where it lives, and a backup copy of progress. */
export function DataCard({ services }: { services: SupportServices }) {
  const id = useId();
  const info = useQuery({ queryKey: ["storage-info"], queryFn: services.storage });
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function run(f: () => Promise<string>) {
    setError(null);
    setStatus("Working…");
    try {
      setStatus(await f());
    } catch (e: unknown) {
      setStatus("");
      setError(errorText(e));
    }
  }

  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Your data</h2>
      <p>
        Courses and progress are kept on this computer
        {info.data ? (
          <>
            {" "}
            in <code className="path">{info.data.data_folder}</code> (progress:{" "}
            {size(info.data.database_bytes)}).
          </>
        ) : (
          "."
        )}
      </p>
      <p className="muted">
        A backup is a copy of your progress. It doesn&apos;t include your GitHub sign-in, which
        stays in your system&apos;s password store.
      </p>
      <div className="btn-row">
        <Button
          onClick={() =>
            void run(async () => {
              const f = await services.backup();
              return `Backup saved as ${f.file_name} in ${f.folder}.`;
            })
          }
        >
          Save a backup
        </Button>
        <Button
          onClick={() =>
            void run(async () => {
              await services.openFolder();
              return "";
            })
          }
        >
          Open the data folder
        </Button>
      </div>
      <p className="muted" role="status">
        {status}
      </p>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

/** Settings → Help: the diagnostics report, shown in full before it is copied or saved. */
export function DiagnosticsCard({ services }: { services: SupportServices }) {
  const id = useId();
  const [report, setReport] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function show() {
    setError(null);
    setLoading(true);
    try {
      setReport(await services.diagnostics());
    } catch (e: unknown) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }

  async function act(f: () => Promise<string>) {
    setError(null);
    try {
      setStatus(await f());
    } catch (e: unknown) {
      setError(errorText(e));
    }
  }

  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Help and diagnostics</h2>
      <p>
        If something isn&apos;t working, a diagnostics report helps your trainer or the KGPractica
        team find out why. You see the whole report before you share it.
      </p>
      <p className="muted">
        It lists the app and course versions, checks, and recent problems. It never includes your
        answers, code, GitHub account or sign-in, or folder names from your computer.
      </p>
      {report === null ? (
        <div className="btn-row">
          <Button onClick={() => void show()} disabled={loading}>
            {loading ? "Preparing the report…" : "Show the diagnostics report"}
          </Button>
        </div>
      ) : (
        <>
          <textarea
            className="diagnostics"
            readOnly
            rows={14}
            aria-label="Diagnostics report"
            value={report}
          />
          <div className="btn-row">
            <Button
              variant="primary"
              onClick={() =>
                void act(async () => {
                  const f = await services.saveDiagnostics();
                  return `Report saved as ${f.file_name} in ${f.folder}.`;
                })
              }
            >
              Save to Downloads
            </Button>
            <Button
              onClick={() =>
                void act(async () => {
                  await services.copy(report);
                  return "Report copied.";
                })
              }
            >
              Copy the report
            </Button>
            <Button
              onClick={() => {
                setReport(null);
                setStatus("");
              }}
            >
              Close
            </Button>
          </div>
        </>
      )}
      <p className="muted" role="status">
        {status}
      </p>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
