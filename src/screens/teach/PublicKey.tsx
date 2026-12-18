import { useState } from "react";

/** The trainer's public key, shown as soon as they are signed in, with a copy button. */
export function PublicKey({
  id,
  recipient,
  pending,
  retry,
  copy = (text: string) => navigator.clipboard.writeText(text),
}: {
  id: number;
  recipient: string | null;
  pending: boolean;
  retry: () => void;
  copy?: (text: string) => Promise<void>;
}) {
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <section className="public-key" aria-labelledby="public-key-title">
      <h2 id="public-key-title">Your public key</h2>
      {recipient ? (
        <>
          <div className="public-key-row">
            <code className="recipient">{recipient}</code>
            <button
              className="btn btn-secondary"
              onClick={() =>
                void copy(recipient).then(
                  () => setCopied("copied"),
                  () => setCopied("failed"),
                )
              }
            >
              Copy
            </button>
          </div>
          <p className="muted">
            Send it to your organization administrator, or add it to trainer_recipients in your
            course, to read your students’ protected work. It is safe to share. GitHub ID {id}.
          </p>
          <p role="status">
            {copied === "copied"
              ? "Copied."
              : copied === "failed"
                ? "Could not copy. Select the key and copy it yourself."
                : ""}
          </p>
        </>
      ) : pending ? (
        <p role="status">Preparing your key…</p>
      ) : (
        <>
          <p role="alert">
            Your key is not available. Unlock this device’s password store, then try again.
          </p>
          <button className="btn btn-secondary" onClick={retry}>
            Try again
          </button>
        </>
      )}
    </section>
  );
}
