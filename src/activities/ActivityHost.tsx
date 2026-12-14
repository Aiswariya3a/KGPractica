import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { describeError } from "../app/errors";
import type { ActivityProgress } from "../ipc/bindings/ActivityProgress";
import type { ActivityView } from "../ipc/bindings/ActivityView";
import type { AppError } from "../ipc/bindings/AppError";
import type { AttemptResult } from "../ipc/bindings/AttemptResult";
import type { Response } from "../ipc/bindings/Response";
import { recordSelfReview, submitAttempt } from "../ipc/commands";
import { InlineMarkdown } from "../markdown/InlineMarkdown";
import { LessonMarkdown } from "../markdown/LessonMarkdown";
import { Button } from "../ui/components/Button";
import { StatusBadge } from "../ui/components/StatusBadge";
import { MilestoneList } from "../ui/components/MilestoneList";
import { common } from "./guards";
import { featureId } from "./registry";
import type { ActivityRegistry } from "./registry";
import { rubricOf } from "./renderers/FreeText";
import { CheckCircleIcon, CheckIcon, LightbulbIcon, XCircleIcon } from "../ui/icons";

type Phase =
  | { kind: "answering" }
  | { kind: "submitting" }
  | { kind: "result"; result: AttemptResult }
  | { kind: "review"; attemptId: number }
  | { kind: "reviewing"; attemptId: number }
  | { kind: "reviewed"; result: AttemptResult };

const HINT_COST = "Each hint you open lowers the XP for your first pass by 10% (never below half).";

/** Plain names for the activity types, shown as a chip above each question. */
export const TYPE_LABEL: Record<string, string> = {
  "multiple-choice": "Multiple choice",
  "multi-select": "Select all that apply",
  "fill-blanks": "Fill in the blanks",
  matching: "Matching",
  ordering: "Put in order",
  "predict-output": "Predict the output",
  "short-answer": "Written answer",
  "practical-task": "Project",
  "code-editor": "Code",
  debugging: "Find the bug",
  "project-step": "Project step",
  "sql-query": "SQL query",
  regex: "Regular expression",
  tdd: "Write the tests",
};

function isAppError(e: unknown): e is AppError {
  return typeof e === "object" && e !== null && "code" in e && "message" in e;
}

function errorText(e: unknown): string {
  return isAppError(e) ? describeError(e) : "Something went wrong. Your earlier progress is safe.";
}

/** Visible, never silent: the app has no renderer for this activity (AGENTS.md). */
export function CompatibilityError({
  type,
  version,
  reason,
}: {
  type: string;
  version: number;
  reason?: string;
}) {
  return (
    <div className="unsupported" role="note" aria-label="Activity not available">
      <strong>
        <span aria-hidden="true">⚠ </span>This activity can&apos;t be shown in this version of
        KGPractica.
      </strong>
      <p className="muted">
        It needs <code>{featureId(type, version)}</code>.{" "}
        {reason ?? "A later version of the app adds it. Your other activities still work."}
      </p>
    </div>
  );
}

export function ActivityHost({
  contentId,
  moduleId,
  activity,
  registry,
  onProgress,
  onNext,
  nextLabel = "Next activity",
  afterResult,
}: {
  contentId: string;
  moduleId: string;
  activity: ActivityView;
  registry: ActivityRegistry;
  onProgress: (progress: ActivityProgress) => void;
  onNext?: (() => void) | undefined;
  /** The label of the `onNext` button, e.g. "Next level". */
  nextLabel?: string;
  /** Shown under the result, e.g. the Submit to GitHub bar. */
  afterResult?: React.ReactNode;
}) {
  const idPrefix = useId().replace(/:/g, "");
  const renderer = registry.resolve(activity.type, activity.version);
  const fits = useMemo(() => renderer?.accepts(activity.data) ?? false, [renderer, activity.data]);
  const info = useMemo(() => common(activity.data), [activity.data]);
  const pendingReview = activity.progress.awaiting_review;

  const [phase, setPhase] = useState<Phase>(
    pendingReview !== null ? { kind: "review", attemptId: pendingReview } : { kind: "answering" },
  );
  const [response, setResponse] = useState<Response | null>(null);
  const [round, setRound] = useState(0);
  const [hintsShown, setHintsShown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [met, setMet] = useState<string[]>([]);
  const startedAt = useRef(new Date().toISOString());
  const resultRef = useRef<HTMLHeadingElement>(null);
  const onChange = useCallback((r: Response | null) => setResponse(r), []);
  const submitRef = useRef<(r: Response, meta?: Record<string, string>) => void>(() => undefined);
  const onRendererSubmit = useCallback(
    (r: Response, meta?: Record<string, string>) => submitRef.current(r, meta),
    [],
  );
  useEffect(() => {
    // Always the latest `submit`, so the callback handed to renderers can stay stable.
    submitRef.current = (r, meta) => void submit(r, meta);
  });

  useEffect(() => {
    if (phase.kind === "result" || phase.kind === "reviewed" || phase.kind === "review")
      resultRef.current?.focus();
  }, [phase.kind]);

  if (!renderer) return <CompatibilityError type={activity.type} version={activity.version} />;
  if (!fits || !info) {
    return (
      <CompatibilityError
        type={activity.type}
        version={activity.version}
        reason="The activity data doesn't match what this renderer expects. Tell your trainer."
      />
    );
  }

  async function submit(final: Response | null = response, runtimeMeta?: Record<string, string>) {
    if (!final) return;
    setError(null);
    setPhase({ kind: "submitting" });
    try {
      const result = await submitAttempt({
        contentId,
        moduleId,
        activityId: activity.id,
        response: final,
        hintsUsed: hintsShown,
        startedAt: startedAt.current,
        ...(runtimeMeta ? { runtimeMeta } : {}),
      });
      onProgress(result.progress);
      setPhase(
        result.outcome.status === "needs_review"
          ? { kind: "review", attemptId: result.outcome.attempt_id }
          : { kind: "result", result },
      );
    } catch (e: unknown) {
      setError(errorText(e));
      setPhase({ kind: "answering" });
    }
  }

  async function finishReview(attemptId: number) {
    setError(null);
    setPhase({ kind: "reviewing", attemptId });
    try {
      const result = await recordSelfReview(contentId, moduleId, activity.id, attemptId, met);
      onProgress(result.progress);
      setPhase({ kind: "reviewed", result });
    } catch (e: unknown) {
      setError(errorText(e));
      setPhase({ kind: "review", attemptId });
    }
  }

  function tryAgain() {
    setResponse(null);
    setMet([]);
    setError(null);
    // Coding renderers stay mounted so the learner keeps their code.
    if (!renderer?.ownsSubmit) setRound((r) => r + 1);
    startedAt.current = new Date().toISOString();
    setPhase({ kind: "answering" });
  }

  const answering = phase.kind === "answering" || phase.kind === "submitting";
  const result = phase.kind === "result" || phase.kind === "reviewed" ? phase.result : null;
  const feedback = phase.kind === "result" ? phase.result.outcome.feedback : null;
  const rubric = rubricOf(activity.data);

  return (
    <article className="activity" aria-labelledby={`${idPrefix}-title`}>
      <p className="activity-kicker">
        <span className="type-chip">{TYPE_LABEL[activity.type] ?? "Activity"}</span>
        {activity.progress.passed && (
          <span className="type-chip chip-success">
            <CheckIcon /> Passed before
          </span>
        )}
      </p>
      <h2 id={`${idPrefix}-title`}>{info.title ?? "Practice"}</h2>
      <div className="activity-prompt">
        <LessonMarkdown markdown={info.prompt} />
      </div>
      {activity.earlier_version && (
        <p className="muted" role="note">
          This activity changed in a course update. Your attempts on the earlier version are kept
          and still count.
        </p>
      )}

      {phase.kind !== "review" && phase.kind !== "reviewing" && phase.kind !== "reviewed" && (
        <renderer.Render
          data={activity.data}
          key={round}
          idPrefix={`${idPrefix}-${String(round)}`}
          disabled={!answering || phase.kind === "submitting"}
          feedback={feedback}
          onChange={onChange}
          onSubmit={onRendererSubmit}
          draft={activity.draft}
        />
      )}

      {info.hints.length > 0 && answering && (
        <section className="hints" aria-label="Hints">
          {info.hints.slice(0, hintsShown).map((hint, i) => (
            <div key={i} className="hint">
              <p className="hint-title">
                <LightbulbIcon /> Hint {i + 1}
              </p>
              <LessonMarkdown markdown={hint} />
            </div>
          ))}
          {hintsShown < info.hints.length && (
            <p className="hint-ask">
              <Button variant="ghost" onClick={() => setHintsShown((n) => n + 1)}>
                <LightbulbIcon /> Show hint {hintsShown + 1} of {info.hints.length}
              </Button>
              <span className="muted">{HINT_COST}</span>
            </p>
          )}
        </section>
      )}

      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}

      {answering && !renderer.ownsSubmit && (
        <div className="btn-row">
          <Button
            variant="primary"
            disabled={!response || phase.kind === "submitting"}
            onClick={() => void submit()}
          >
            {phase.kind === "submitting" ? "Checking…" : "Check answer"}
          </Button>
          {!response && <span className="muted">Answer the question to check it.</span>}
        </div>
      )}

      {(phase.kind === "review" || phase.kind === "reviewing") && (
        <section className="self-review" aria-labelledby={`${idPrefix}-review`}>
          <h3 id={`${idPrefix}-review`} ref={resultRef} tabIndex={-1}>
            Review your answer
          </h3>
          <p>
            Your answer is saved. Tick each criterion your answer meets. Your trainer can review it
            later.
          </p>
          <fieldset disabled={phase.kind === "reviewing"}>
            <legend className="visually-hidden">Rubric</legend>
            {rubric.map((r) => (
              <div key={r.id} className="choice">
                <input
                  type="checkbox"
                  id={`${idPrefix}-rubric-${r.id}`}
                  checked={met.includes(r.id)}
                  onChange={() =>
                    setMet((m) => (m.includes(r.id) ? m.filter((x) => x !== r.id) : [...m, r.id]))
                  }
                />
                <label htmlFor={`${idPrefix}-rubric-${r.id}`}>
                  <InlineMarkdown>{r.criterion}</InlineMarkdown>
                  {r.points > 1 && <span className="muted"> ({r.points} points)</span>}
                </label>
              </div>
            ))}
          </fieldset>
          <div className="btn-row">
            <Button
              variant="primary"
              disabled={phase.kind === "reviewing"}
              onClick={() => void finishReview(phase.attemptId)}
            >
              {phase.kind === "reviewing" ? "Saving…" : "Finish self-review"}
            </Button>
          </div>
        </section>
      )}

      {result && (
        <ResultSummary
          result={result}
          reviewed={phase.kind === "reviewed"}
          headingRef={resultRef}
        />
      )}

      {result && (
        <div className="btn-row">
          <Button onClick={tryAgain}>Try again</Button>
          {onNext && (
            <Button variant="primary" onClick={onNext}>
              {nextLabel}
            </Button>
          )}
        </div>
      )}
      {result && afterResult}
    </article>
  );
}

function ResultSummary({
  result,
  reviewed,
  headingRef,
}: {
  result: AttemptResult;
  reviewed: boolean;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const { outcome } = result;
  const xp = outcome.xp_awarded.reduce((sum, a) => sum + a.amount, 0);
  const score = outcome.score;
  let heading: string;
  if (reviewed) heading = "Self-reviewed — awaiting trainer review";
  else if (outcome.passed && score && score.score === score.max) heading = "Correct";
  else if (outcome.passed) heading = "Passed";
  else heading = "Not yet";
  const detail =
    score && !reviewed && score.max > 1
      ? `${String(score.score)} of ${String(score.max)} correct.`
      : score && reviewed
        ? `You marked ${String(score.score)} of ${String(score.max)} rubric points as met.`
        : "";

  return (
    <section
      className={`result ${outcome.passed ? "result-pass" : "result-retry"}`}
      role="status"
      aria-live="polite"
    >
      <div className="result-head">
        <span className="result-icon">
          {outcome.passed ? <CheckCircleIcon /> : <XCircleIcon />}
        </span>
        <div>
          <h3 ref={headingRef} tabIndex={-1}>
            {heading}
          </h3>
          <p>
            {detail}
            {!outcome.passed && " Look at the marked items, then try again. Every try is saved."}
          </p>
        </div>
      </div>
      <p className="btn-row">
        {xp > 0 && <StatusBadge tone="success">{`+${String(xp)} XP`}</StatusBadge>}
        {outcome.activity_mastered && <StatusBadge tone="info">Mastered</StatusBadge>}
        <StatusBadge tone="neutral">Saved on this computer</StatusBadge>
      </p>
      <MilestoneList milestones={result.milestones} />
      {result.explanations.length > 0 && (
        <div className="explanations">
          <h4>
            <LightbulbIcon /> Explanation
          </h4>
          {result.explanations.map((text, i) => (
            <LessonMarkdown key={i} markdown={text} />
          ))}
        </div>
      )}
    </section>
  );
}
