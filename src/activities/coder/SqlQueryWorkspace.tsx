import { useEffect, useRef, useState } from "react";
import type { ItemFeedback } from "../../ipc/bindings/ItemFeedback";
import type { Response } from "../../ipc/bindings/Response";
import { QUERY_ROW_LIMIT } from "../../runtime/protocol";
import type { QueryResult } from "../../runtime/protocol";
import { Button } from "../../ui/components/Button";
import { Dialog } from "../../ui/components/Dialog";
import { CodeEditor } from "./CodeEditor";
import type { CodeEditorHandle } from "./CodeEditor";
import { useCoderServices } from "./services";
import { useDraft } from "./useDraft";
import { SqlStepsLauncher } from "../../viz/sql/SqlStepsLauncher";

export interface SqlQueryData {
  id: string;
  dataset: string;
  starterCode: string;
  orderMatters: boolean;
}

/** Rows shown on screen; all rows (up to the limit) are submitted. */
const SHOWN_ROWS = 100;

function ResultTable({ result }: { result: QueryResult }) {
  if (result.columns.length === 0)
    return <p className="muted">The query returned no result set.</p>;
  return (
    <>
      {/* Wide tables scroll; the region is keyboard-focusable (WCAG 2.1.1). */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Query result">
        <table>
          <thead>
            <tr>
              {result.columns.map((c, i) => (
                <th key={i} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.rows.slice(0, SHOWN_ROWS).map((row, r) => (
              <tr key={r}>
                {row.map((v, c) => (
                  <td key={c}>{v === null ? <span className="muted">NULL</span> : String(v)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        {result.rows.length} {result.rows.length === 1 ? "row" : "rows"}
        {result.rows.length > SHOWN_ROWS && `, first ${String(SHOWN_ROWS)} shown`}.
      </p>
    </>
  );
}

/** sql-query (ADR-0018): write a query; its result set is compared with the expected one in Rust. */
export function SqlQueryWorkspace({
  data,
  idPrefix,
  disabled,
  feedback,
  draft,
  onSubmit,
}: {
  data: SqlQueryData;
  idPrefix: string;
  disabled: boolean;
  feedback: ItemFeedback[] | null;
  draft: string | null;
  onSubmit: (response: Response, runtimeMeta?: Record<string, string>) => void;
}) {
  const services = useCoderServices();
  const client = services.runtime("sql");
  const editor = useRef<CodeEditorHandle>(null);
  const [initialCode] = useState(() => draft ?? data.starterCode);
  const code = useRef(initialCode);
  const saving = useDraft(data.id);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const datasetCache = useRef<Promise<string> | null>(null);
  const hintId = `${idPrefix}-sql-hint`;
  const locked = disabled || busy;

  useEffect(() => {
    client.start().catch(() => undefined);
  }, [client]);

  async function query(submit: boolean) {
    if (locked) return;
    setBusy(true);
    setError(null);
    try {
      datasetCache.current ??= services.loadDataset(data.dataset);
      const dataset = await datasetCache.current;
      const r = await client.query({ source: code.current, dataset });
      setResult(r);
      if (!submit) return;
      if (r.error) {
        setError("Fix the error before submitting.");
      } else if (r.truncated) {
        setError(
          `The query returned more than ${String(QUERY_ROW_LIMIT)} rows. Filter or limit it, then submit.`,
        );
      } else if (r.columns.length === 0) {
        setError("The query returned no result set. Submit a SELECT query.");
      } else {
        saving.flush();
        const meta = client.runtimeMeta();
        onSubmit(
          { kind: "query_result", columns: r.columns, rows: r.rows },
          meta ? { ...meta } : undefined,
        );
      }
    } catch (e: unknown) {
      setError(
        e instanceof Error ? e.message : "Your query stopped unexpectedly. Press Run to try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const verdict = feedback?.find((f) => f.item === "result")?.correct;

  return (
    <section className="coder" aria-label="SQL workspace">
      <p id={hintId} className="muted coder-hint">
        Runs against a fresh copy of the <code>{data.dataset}</code> dataset.{" "}
        {data.orderMatters ? "Row order matters." : "Row order doesn't matter."} Ctrl+Enter runs the
        query.
      </p>
      <CodeEditor
        ref={editor}
        initialCode={initialCode}
        language="sql"
        label="SQL query"
        describedBy={hintId}
        readOnly={disabled}
        onChange={(c) => {
          code.current = c;
          saving.change(c);
        }}
        onRun={() => void query(false)}
        onRunTests={() => void query(false)}
      />
      <div className="btn-row">
        <Button
          onClick={() => void query(false)}
          disabled={locked}
          aria-keyshortcuts="Control+Enter"
        >
          Run query
        </Button>
        <Button variant="primary" onClick={() => void query(true)} disabled={locked}>
          {busy ? "Running…" : "Submit for checking"}
        </Button>
        <Button variant="ghost" onClick={() => setConfirmReset(true)} disabled={locked}>
          Reset code
        </Button>
      </div>
      <p className="muted" role="status">
        {busy ? "Running…" : verdict === false ? "The result doesn't match yet." : ""}
      </p>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {result?.error && (
        <div className="unsupported" role="note" aria-label="SQL error">
          <strong>
            <span aria-hidden="true">⚠ </span>Your query has an error.
          </strong>
          <pre className="console console-error">{result.error}</pre>
        </div>
      )}
      {result && !result.error && <ResultTable result={result} />}
      <details className="viz-disclosure">
        <summary>See the query step by step</summary>
        <SqlStepsLauncher
          label="Visualize my query"
          getSource={() => code.current}
          loadDataset={() => {
            datasetCache.current ??= services.loadDataset(data.dataset);
            return datasetCache.current;
          }}
        />
      </details>
      {confirmReset && (
        <Dialog
          title="Reset to the starter code?"
          onCancel={() => setConfirmReset(false)}
          actions={
            <>
              <Button
                variant="primary"
                onClick={() => {
                  setConfirmReset(false);
                  editor.current?.setCode(data.starterCode);
                }}
              >
                Reset code
              </Button>
              <Button onClick={() => setConfirmReset(false)}>Keep my code</Button>
            </>
          }
        >
          <p>Your current query is replaced with the starter code.</p>
        </Dialog>
      )}
    </section>
  );
}
