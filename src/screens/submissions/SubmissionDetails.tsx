import type { ForkRecord } from "../../ipc/bindings/ForkRecord";
import type { SubmissionPreview } from "../../ipc/bindings/SubmissionPreview";
import type { SubmissionRecord } from "../../ipc/bindings/SubmissionRecord";
import type { SyncOperation } from "../../ipc/bindings/SyncOperation";
import { sentAt, shortSha } from "./submitText";

/**
 * The technical side of submitting, closed by default (DESIGN §11.12). Student screens say what
 * happens in plain words; the GitHub address, branch, commit and file list are only here, for
 * a learner who wants them or a trainer helping one. This is the one student-facing place where
 * Git words are allowed (see plainLanguage.test.ts).
 */
export function SubmissionDetails({
  fork,
  preview,
  last,
  pending,
  openUrl,
}: {
  fork: ForkRecord | null;
  preview?: SubmissionPreview | undefined;
  last?: SubmissionRecord | null | undefined;
  pending?: SyncOperation | null | undefined;
  openUrl: (url: string) => Promise<void> | void;
}) {
  if (!fork) return null;
  const link = (url: string, text: string) => (
    <a
      href={url}
      onClick={(e) => {
        e.preventDefault();
        void openUrl(url);
      }}
    >
      {text}
    </a>
  );
  return (
    <details className="tech-details">
      <summary>Details</summary>
      <dl className="dl-grid">
        <dt>GitHub address</dt>
        <dd>{link(fork.html_url, `${fork.owner}/${fork.repo}`)}</dd>
        <dt>Branch</dt>
        <dd className="mono">{preview?.branch ?? fork.default_branch}</dd>
        <dt>Visibility</dt>
        <dd>Public fork of the course</dd>
        {last && (
          <>
            <dt>Last successful submission</dt>
            <dd>{sentAt(last.confirmed_at)}</dd>
            <dt>Last commit</dt>
            <dd>
              {link(`${last.remote_url}/commit/${last.commit_sha}`, shortSha(last.commit_sha))}
            </dd>
          </>
        )}
        {pending?.last_error && (
          <>
            <dt>Last error</dt>
            <dd>{pending.last_error}</dd>
          </>
        )}
      </dl>
      {preview && (
        <>
          <ul className="file-list" aria-label="Files to submit">
            {preview.files.map((f) => (
              <li key={f.path}>
                <code>{f.path}</code> <span className="muted">({formatBytes(f.bytes)})</span>
                {f.path.endsWith(".age") && (
                  <span className="muted"> Encrypted, readable only by your trainer.</span>
                )}
              </li>
            ))}
          </ul>
          <p className="muted">
            {preview.log_events} {preview.log_events === 1 ? "record" : "records"} in the attempt
            log. The record is tamper-evident, not tamper-proof: changes to it can be noticed, but
            not prevented. Only the <code>submissions/</code> folder is ever written, and nothing is
            deleted.
          </p>
        </>
      )}
    </details>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
