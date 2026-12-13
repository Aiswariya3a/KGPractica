import { useEffect, useId, useState } from "react";
import type { ItemFeedback } from "../../ipc/bindings/ItemFeedback";
import type { Response } from "../../ipc/bindings/Response";
import { groupsMatch } from "../../runtime/regex/cases";
import type { RegexCase, RegexFlag, RegexFlavor, RegexRun } from "../../runtime/regex/cases";
import { checkRegex } from "../../runtime/tdd";
import { Button } from "../../ui/components/Button";
import { StatusBadge } from "../../ui/components/StatusBadge";
import { useCoderServices } from "./services";
import { useDraft } from "./useDraft";
import { RegexDiagram } from "../../viz/regex/RegexViz";

export interface RegexData {
  id: string;
  flavor: RegexFlavor;
  flags: RegexFlag[];
  starterPattern: string;
  mustMatch: string[];
  mustNotMatch: string[];
  groups: { input: string; expected: (string | null)[] }[];
}

const FLAG_LABELS: Record<RegexFlag, string> = {
  ignore_case: "ignore case",
  multiline: "multiline",
  dot_all: "dot matches newline",
  verbose: "verbose",
};

/** Shows a test string with its edges visible; empty strings get a label. */
function Sample({ text }: { text: string }) {
  if (text === "") return <span className="muted">(empty string)</span>;
  return <code className="sample">{text}</code>;
}

function Verdict({ ok }: { ok: boolean | undefined }) {
  if (ok === undefined) return <StatusBadge tone="neutral">Not checked</StatusBadge>;
  return ok ? (
    <StatusBadge tone="success">Correct</StatusBadge>
  ) : (
    <StatusBadge tone="danger">Not correct</StatusBadge>
  );
}

/** regex (ADR-0018): write a pattern that fully matches some strings, rejects others, and captures groups. */
export function RegexWorkspace({
  data,
  disabled,
  feedback,
  draft,
  onSubmit,
}: {
  data: RegexData;
  disabled: boolean;
  feedback: ItemFeedback[] | null;
  draft: string | null;
  onSubmit: (response: Response, runtimeMeta?: Record<string, string>) => void;
}) {
  const services = useCoderServices();
  const client = services.runtime(data.flavor === "python" ? "python" : "regex");
  const [pattern, setPattern] = useState(() => draft ?? data.starterPattern);
  const saving = useDraft(data.id);
  const [run, setRun] = useState<RegexRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const locked = disabled || busy;

  useEffect(() => {
    client.start().catch(() => undefined);
  }, [client]);

  const regexCase: RegexCase = {
    pattern,
    flags: data.flags,
    must_match: data.mustMatch,
    must_not_match: data.mustNotMatch,
    groups: data.groups,
  };

  async function check(submit: boolean) {
    if (locked) return;
    setBusy(true);
    setError(null);
    try {
      const r = await checkRegex(client, regexCase, data.flavor === "python");
      setRun(r);
      if (submit) {
        saving.flush();
        const meta = client.runtimeMeta();
        onSubmit(
          {
            kind: "regex_checks",
            pattern,
            must_match: r.must_match,
            must_not_match: r.must_not_match,
            groups: data.groups.map((g, i) => groupsMatch(g.expected, r.groups[i] ?? null)),
          },
          meta ? { ...meta } : undefined,
        );
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "The pattern could not be checked.");
    } finally {
      setBusy(false);
    }
  }

  // Rust's verdict after submitting, else the local check.
  const verdict = (key: string, i: number, local: boolean | undefined) =>
    feedback?.find((f) => f.item === `${key}/${String(i)}`)?.correct ?? local;
  const total = data.mustMatch.length + data.mustNotMatch.length + data.groups.length;
  const correct = run
    ? run.must_match.filter(Boolean).length +
      run.must_not_match.filter(Boolean).length +
      data.groups.filter((g, i) => groupsMatch(g.expected, run.groups[i] ?? null)).length
    : null;

  return (
    <section className="coder" aria-label="Regex workspace">
      <form
        className="field"
        onSubmit={(e) => {
          e.preventDefault();
          void check(false);
        }}
      >
        <label htmlFor={id}>
          Pattern{" "}
          <span className="muted">({data.flavor === "python" ? "Python re" : "JavaScript"})</span>
        </label>
        <input
          id={id}
          className="mono pattern-input"
          value={pattern}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          aria-describedby={`${id}-help`}
          onChange={(e) => {
            setPattern(e.target.value);
            saving.change(e.target.value);
          }}
        />
        <p id={`${id}-help`} className="muted">
          The pattern must match each whole string. Press Enter to check.
          {data.flags.length > 0 && ` Flags: ${data.flags.map((f) => FLAG_LABELS[f]).join(", ")}.`}
        </p>
      </form>
      <div className="btn-row">
        <Button onClick={() => void check(false)} disabled={locked}>
          Check pattern
        </Button>
        <Button variant="primary" onClick={() => void check(true)} disabled={locked}>
          {busy ? "Checking…" : "Submit for checking"}
        </Button>
      </div>
      <p className="muted" role="status">
        {correct !== null && `${String(correct)} of ${String(total)} cases correct.`}
      </p>
      {(error ?? run?.error) && (
        <p role="alert" className="form-error">
          {error ?? run?.error}
        </p>
      )}
      <details className="viz-disclosure" open>
        <summary>Diagram of your pattern</summary>
        <RegexDiagram pattern={pattern} flavor={data.flavor} flags={data.flags} />
      </details>
      <div className="regex-cases">
        <section aria-labelledby={`${id}-match`}>
          <h3 id={`${id}-match`}>Must match</h3>
          <ul className="case-list">
            {data.mustMatch.map((s, i) => (
              <li key={i}>
                <Sample text={s} /> <Verdict ok={verdict("must_match", i, run?.must_match[i])} />
              </li>
            ))}
          </ul>
        </section>
        {data.mustNotMatch.length > 0 && (
          <section aria-labelledby={`${id}-nomatch`}>
            <h3 id={`${id}-nomatch`}>Must not match</h3>
            <ul className="case-list">
              {data.mustNotMatch.map((s, i) => (
                <li key={i}>
                  <Sample text={s} />{" "}
                  <Verdict ok={verdict("must_not_match", i, run?.must_not_match[i])} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {data.groups.length > 0 && (
          <section aria-labelledby={`${id}-groups`}>
            <h3 id={`${id}-groups`}>Captured groups</h3>
            <ul className="case-list">
              {data.groups.map((g, i) => {
                const actual = run?.groups[i];
                return (
                  <li key={i}>
                    <Sample text={g.input} /> should capture{" "}
                    {g.expected.map((v, j) => (
                      <span key={j}>
                        {j > 0 && ", "}
                        {v === null ? <span className="muted">(nothing)</span> : <code>{v}</code>}
                      </span>
                    ))}{" "}
                    <Verdict
                      ok={verdict(
                        "groups",
                        i,
                        run ? groupsMatch(g.expected, actual ?? null) : undefined,
                      )}
                    />
                    {run && actual === null && (
                      <span className="muted"> The pattern doesn&apos;t match this string.</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </section>
  );
}
