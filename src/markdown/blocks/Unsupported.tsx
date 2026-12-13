/** Visible stand-in for content this app cannot show (AGENTS.md: never silently skipped). */
export function Unsupported({ what, detail }: { what: string; detail?: string }) {
  return (
    <div className="unsupported" role="note" aria-label="Unsupported content">
      <strong>
        <span aria-hidden="true">⚠ </span>
        {what} can&apos;t be shown in this version of KGPractica.
      </strong>
      {detail && <p className="muted">{detail}</p>}
    </div>
  );
}
