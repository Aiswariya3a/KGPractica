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
  const shown = localError ?? (url.trim() === initialUrl ? error : null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = url.trim();
    if (!GITHUB_URL.test(trimmed)) {
      setLocalError(
        "Enter the course address your trainer gave you, like https://github.com/trainer/course.",
      );
      return;
    }
    setLocalError(null);
    onSubmit(trimmed);
  }

  return (
    <form className="card course-entry" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor={inputId}>Course address</label>
        <input
          id={inputId}
          type="url"
          value={url}
          disabled={busy}
          onChange={(e) => {
            setLocalError(null);
            setUrl(e.target.value);
          }}
          placeholder="https://github.com/trainer/course"
          aria-describedby={shown ? `${hintId} ${errorId}` : hintId}
          aria-invalid={shown ? true : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        <span id={hintId} className="muted">
          Paste the GitHub link from your trainer. You’ll review the course before downloading.
        </span>
        {shown && (
          <span id={errorId} className="field-error" role="alert">
            ✕ {shown}
          </span>
        )}
      </div>
      <Button type="submit" variant="primary" disabled={busy}>
        {busy ? "Finding the course…" : "Continue"}
      </Button>
      {shown && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setLocalError(null);
            setUrl("");
            document.getElementById(inputId)?.focus();
          }}
        >
          Back · Clear address
        </Button>
      )}
    </form>
  );
}
