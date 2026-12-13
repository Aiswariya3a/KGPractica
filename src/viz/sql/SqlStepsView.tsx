import type { SqlStep, SqlStepsTrace, SqlTable } from "../../runtime/sql/steps";
import { Stepper } from "../Stepper";

export function isSqlSteps(value: unknown): value is SqlStepsTrace {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return v.version === 1 && v.kind === "sql-steps" && Array.isArray(v.steps);
}

type RowInfo = { label: string; className?: string };

function TableView({
  table,
  info,
  statusHeader,
}: {
  table: SqlTable;
  info?: (i: number) => RowInfo;
  statusHeader?: string;
}) {
  return (
    <>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- wide tables scroll; focusable for keyboard users (WCAG 2.1.1) */}
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Rows at this step">
        <table className="sql-steps-table">
          <thead>
            <tr>
              {info && <th scope="col">{statusHeader}</th>}
              {table.columns.map((c, i) => (
                <th key={i} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, r) => {
              const meta = info?.(r);
              return (
                <tr key={r} className={meta?.className}>
                  {meta && <td className="row-status">{meta.label}</td>}
                  {row.map((v, c) => (
                    <td key={c}>{v === null ? <span className="muted">NULL</span> : String(v)}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {table.total > table.rows.length && (
        <p className="muted">
          Showing the first {table.rows.length} of {table.total} rows.
        </p>
      )}
      {table.total === 0 && <p className="muted">No rows.</p>}
    </>
  );
}

const STATUS: Record<string, string> = {
  added: "added",
  removed: "removed",
  changed: "changed",
  same: "",
};

function StepBody({ step }: { step: SqlStep }) {
  switch (step.kind) {
    case "where":
    case "having":
      return (
        <TableView
          table={step.table}
          statusHeader={step.kind === "where" ? "Row" : "Group"}
          info={(i) =>
            step.kept[i] ? { label: "kept" } : { label: "removed", className: "row-removed" }
          }
        />
      );
    case "group":
      return (
        <TableView
          table={step.table}
          statusHeader="Group"
          info={(i) => {
            const g = step.groups[i] ?? 0;
            return { label: `group ${String(g)}`, className: `row-group-${String(g % 6)}` };
          }}
        />
      );
    case "before":
    case "after":
      return (
        <TableView
          table={step.table}
          statusHeader="Change"
          info={(i) => {
            const s = step.status[i] ?? "same";
            return { label: STATUS[s] ?? "", ...(s === "same" ? {} : { className: `row-${s}` }) };
          }}
        />
      );
    case "plan": {
      const children = (parent: number): typeof step.plan =>
        step.plan.filter((p) => p.parent === parent);
      const render = (parent: number) => (
        <ul>
          {children(parent).map((p) => (
            <li key={p.id}>
              <code>{p.detail}</code>
              {children(p.id).length > 0 && render(p.id)}
            </li>
          ))}
        </ul>
      );
      return <div className="query-plan">{render(0)}</div>;
    }
    default:
      return <TableView table={step.table} />;
  }
}

/** viz:sql-steps@1 (ADR-0016): one step per clause, or before and after a change. */
export function SqlStepsView({ trace }: { trace: SqlStepsTrace }) {
  if (trace.error !== undefined || trace.steps.length === 0) {
    return (
      <div className="unsupported" role="note" aria-label="Visualization error">
        <strong>
          <span aria-hidden="true">⚠ </span>
          {trace.error ?? "There is nothing to show."}
        </strong>
      </div>
    );
  }
  return (
    <div className="trace-view">
      {trace.note && (
        <p role="note" className="trace-note">
          {trace.note}
        </p>
      )}
      <Stepper
        label="SQL steps"
        count={trace.steps.length}
        caption={(i) => trace.steps[i]?.caption ?? ""}
      >
        {(i) => {
          const step = trace.steps[i];
          return step ? <StepBody step={step} /> : null;
        }}
      </Stepper>
    </div>
  );
}
