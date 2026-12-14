import { useId, useState } from "react";
import type { CoursePreview } from "../../ipc/bindings/CoursePreview";
import { Button } from "../../ui/components/Button";
import { StatusBadge } from "../../ui/components/StatusBadge";

function defaultRef(preview: CoursePreview): string {
  return preview.tags[0] ?? preview.default_branch ?? preview.branches[0] ?? "";
}

export function PreviewStep({
  preview,
  error,
  onBack,
  onInstall,
  forkOwner,
}: {
  preview: CoursePreview;
  /** The signed-in GitHub login; the fork is created under it (ADR-0019). */
  forkOwner?: string;
  error: string | null;
  onBack: () => void;
  onInstall: (refName: string) => void;
}) {
  const [refName, setRefName] = useState(() => defaultRef(preview));
  const name = useId();
  const recommended = preview.tags[0];

  return (
    <section className="card" aria-labelledby={`${name}-title`}>
      <h2 id={`${name}-title`}>Check the course source</h2>
      <dl className="dl-grid">
        <dt>Owner</dt>
        <dd>{preview.owner}</dd>
        <dt>Repository</dt>
        <dd>{preview.repo}</dd>
        <dt>Address</dt>
        <dd className="mono">{preview.url}</dd>
        <dt>Visibility</dt>
        <dd>
          <StatusBadge tone="info">Public</StatusBadge>
        </dd>
      </dl>

      <fieldset className="field" style={{ marginTop: "var(--space-6)" }}>
        <legend>Version to download</legend>
        {preview.tags.length > 0 && (
          <p className="muted">Releases are tested versions. Your trainer may name one.</p>
        )}
        {preview.tags.map((tag) => (
          <label key={`tag-${tag}`} className="choice">
            <input
              type="radio"
              name={name}
              value={tag}
              checked={refName === tag}
              onChange={() => setRefName(tag)}
            />
            Release {tag}
            {tag === recommended && " (newest)"}
          </label>
        ))}
        {preview.branches.map((branch) => (
          <label key={`branch-${branch}`} className="choice">
            <input
              type="radio"
              name={name}
              value={branch}
              checked={refName === branch}
              onChange={() => setRefName(branch)}
            />
            Branch {branch}
            {branch === preview.default_branch && " (default)"}
          </label>
        ))}
      </fieldset>

      {forkOwner && (
        <div className="notice" role="note" aria-label="Your fork">
          <p>
            <strong>Your fork:</strong>{" "}
            <span className="mono">
              github.com/{forkOwner}/{preview.repo}
            </span>
            , branch <span className="mono">main</span>,{" "}
            <StatusBadge tone="info">Public</StatusBadge>
          </p>
          <p className="muted">
            Anyone can see a public fork, including your trainer. KGPractica only ever writes the{" "}
            <span className="mono">submissions/</span> folder there, and only when you press Submit.
          </p>
        </div>
      )}

      {error && (
        <p className="field-error" role="alert">
          ✕ {error}
        </p>
      )}
      <div className="btn-row">
        <Button variant="primary" onClick={() => onInstall(refName)} disabled={refName === ""}>
          Download and create my fork
        </Button>
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
    </section>
  );
}
