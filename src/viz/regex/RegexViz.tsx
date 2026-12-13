import { Fragment, useEffect, useMemo, useState } from "react";
import type { RegexFlag, RegexFlavor } from "../../runtime/regex/cases";
import { findMatches } from "../../runtime/regex/matches";
import type { MatchesRun, SampleMatches } from "../../runtime/regex/matches";
import { useVizServices } from "../services";
import { buildModel, groupNames } from "./model";
import { RailroadDiagram } from "./RailroadDiagram";

/** The pattern drawn as a railroad diagram, or why it can't be. */
export function RegexDiagram({
  pattern,
  flavor,
  flags,
}: {
  pattern: string;
  flavor: RegexFlavor;
  flags: RegexFlag[];
}) {
  const model = useMemo(() => buildModel(pattern, flavor, flags), [pattern, flavor, flags]);
  if (pattern === "") return <p className="muted">Type a pattern to see its diagram.</p>;
  if (!model.ok) return <p className="muted">{model.reason}</p>;
  return <RailroadDiagram node={model.node} />;
}

function quote(text: string): string {
  return text === "" ? "(empty)" : `“${text}”`;
}

function Sample({
  text,
  found,
  names,
}: {
  text: string;
  found: SampleMatches;
  names: (string | null)[];
}) {
  const pieces: { text: string; match: number | null }[] = [];
  let at = 0;
  found.matches.forEach((m, i) => {
    if (m.start > at) pieces.push({ text: text.slice(at, m.start), match: null });
    pieces.push({ text: text.slice(m.start, m.end), match: i });
    at = Math.max(at, m.end);
  });
  if (at < text.length) pieces.push({ text: text.slice(at), match: null });
  return (
    <li className="regex-sample">
      <p className="regex-text">
        {pieces.map((p, i) =>
          p.match === null ? (
            <Fragment key={i}>{p.text}</Fragment>
          ) : (
            <mark key={i}>
              <span className="visually-hidden">[match {p.match + 1}: </span>
              {p.text === "" ? "∅" : p.text}
              <span className="visually-hidden">]</span>
            </mark>
          ),
        )}
      </p>
      {found.matches.length === 0 ? (
        <p className="muted">No match.</p>
      ) : (
        <ol className="regex-matches">
          {found.matches.map((m, i) => (
            <li key={i}>
              Match {i + 1}: {quote(text.slice(m.start, m.end))}
              {m.groups.map((g, n) => (
                <span key={n}>
                  ; group {n + 1}
                  {names[n] ? ` (${names[n] ?? ""})` : ""}:{" "}
                  {g ? quote(text.slice(g[0], g[1])) : "did not take part"}
                </span>
              ))}
            </li>
          ))}
        </ol>
      )}
      {found.more && <p className="muted">Only the first 100 matches are listed.</p>}
    </li>
  );
}

/** viz:regex@1 (ADR-0016): the diagram plus every match in the sample text. */
export function RegexViz({
  pattern,
  flavor,
  flags,
  samples,
}: {
  pattern: string;
  flavor: RegexFlavor;
  flags: RegexFlag[];
  samples: string[];
}) {
  const services = useVizServices();
  const [run, setRun] = useState<MatchesRun | null>(null);
  const names = useMemo(() => groupNames(pattern, flavor, flags), [pattern, flavor, flags]);

  useEffect(() => {
    let active = true;
    const client = flavor === "python" ? services.python() : services.regex();
    findMatches(client, { mode: "matches", pattern, flags, samples }, flavor === "python").then(
      (r) => active && setRun(r),
      (e: unknown) =>
        active &&
        setRun({
          error: e instanceof Error ? e.message : "The matches could not be found.",
          samples: [],
        }),
    );
    return () => {
      active = false;
    };
  }, [services, pattern, flavor, flags, samples]);

  return (
    <div className="regex-viz">
      <p className="muted">
        {flavor === "python" ? "Python re" : "JavaScript"} pattern <code>{pattern}</code>
        {flags.length > 0 && ` with ${flags.join(", ").replace(/_/g, " ")}`}
      </p>
      <RegexDiagram pattern={pattern} flavor={flavor} flags={flags} />
      <section aria-label="Matches in the samples">
        <h4>Matches</h4>
        {!run && <p role="status">Finding matches…</p>}
        {run?.error !== undefined && (
          <p role="alert" className="form-error">
            {run.error}
          </p>
        )}
        {run && run.error === undefined && (
          <ul className="regex-samples">
            {samples.map((text, i) => (
              <Sample
                key={i}
                text={text}
                found={run.samples[i] ?? { matches: [], more: false }}
                names={names}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
