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
  // Work-in-progress versions. Shown openly only when the course has no tested versions.
  const branches = preview.branches.map((branch) => (
    <label key={`branch-${branch}`} className="choice">
      <input
        type="radio"
        name={name}
        value={branch}
        checked={refName === branch}
        onChange={() => setRefName(branch)}
      />
      Working version {branch}
      {branch === preview.default_branch && " (main)"}
    </label>
  ));

  return (
    <section className="card" aria-labelledby={`${name}-title`}>
      <h2 id={`${name}-title`}>Course found</h2>
      <dl className="dl-grid">
        <dt>Shared by</dt>
        <dd>{preview.owner}</dd>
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
          <p className="muted">Choose the newest unless your trainer names another.</p>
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
            Version {tag}
            {tag === recommended && " (newest)"}
          </label>
        ))}
        {preview.tags.length > 0
          ? preview.branches.length > 0 && (
              <details className="tech-details">
                <summary>Other versions (only if your trainer asks)</summary>
                {branches}
              </details>
            )
          : branches}
      </fieldset>

      {forkOwner && (
        <div className="notice" role="note" aria-label="Your copy on GitHub">
          <p>
            <strong>Your copy on GitHub:</strong> KGPractica makes your own copy of this course on
            your account, @{forkOwner}. <StatusBadge tone="info">Public</StatusBadge>
          </p>
          <p className="muted">
            After passed levels and finished checkpoints, the app sends work automatically by
            default. Anyone can see the course and progress summary. Unless your trainer enables
            encryption, your details and answers are public too.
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
          Download and set up
        </Button>
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
      </div>
    </section>
  );
}
