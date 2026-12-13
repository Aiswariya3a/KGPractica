import { useId, useState } from "react";
import type { FormEvent } from "react";
import { Button } from "../../ui/components/Button";

// Mirrors the Rust check (kgpractica-git Remote::parse), which remains authoritative.
const GITHUB_URL =
  /^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}?(?:\.git)?\/?$/;

export function SourceStep({
  initialUrl,
  busy,
  error,
  onSubmit,
}: {
  initialUrl: string;
  busy: boolean;
  error: string | null;
  onSubmit: (url: string) => void;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [localError, setLocalError] = useState<string | null>(null);
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const shown = localError ?? error;

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = url.trim();
    if (!GITHUB_URL.test(trimmed)) {
      setLocalError("Enter a GitHub repository address like https://github.com/owner/repository.");
      return;
    }
    setLocalError(null);
    onSubmit(trimmed);
  }

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h2>Open a course</h2>
      <div className="field">
        <label htmlFor={inputId}>Course repository address</label>
        <input
          id={inputId}
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://github.com/owner/repository"
          aria-describedby={shown ? `${hintId} ${errorId}` : hintId}
          aria-invalid={shown ? true : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        <span id={hintId} className="muted">
          Your trainer gives you this address. Only public repositories can be used.
        </span>
        {shown && (
          <span id={errorId} className="field-error" role="alert">
            ✕ {shown}
          </span>
        )}
      </div>
      <Button type="submit" variant="primary" disabled={busy}>
        {busy ? "Checking the repository…" : "Continue"}
      </Button>
    </form>
  );
}
