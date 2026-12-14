import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { activityRegistry } from "../../activities";
import { describeError } from "../../app/errors";
import { routes } from "../../app/routes";
import type { AppError } from "../../ipc/bindings/AppError";
import type { PlacementAnswer } from "../../ipc/bindings/PlacementAnswer";
import type { PlacementQuestionView } from "../../ipc/bindings/PlacementQuestionView";
import type { PlacementResult } from "../../ipc/bindings/PlacementResult";
import type { Response } from "../../ipc/bindings/Response";
import { getPlacement, submitPlacement } from "../../ipc/commands";
import { LessonMarkdown } from "../../markdown/LessonMarkdown";
import { Button } from "../../ui/components/Button";
import { StateView } from "../../ui/components/StateView";
import { ArrowRightIcon, CheckIcon } from "../../ui/icons";
import { coursePathKey, useCoursePath } from "../level/LevelScreen";

function prompt(data: unknown): string | null {
  if (typeof data === "object" && data !== null && "prompt" in data) {
    const p = (data as { prompt: unknown }).prompt;
    return typeof p === "string" ? p : null;
  }
  return null;
}

/** One question. The answer is kept, not checked: the test is scored at the end. */
function Question({
  question,
  index,
  onChange,
}: {
  question: PlacementQuestionView;
  index: number;
  onChange: (response: Response | null) => void;
}) {
  const renderer = activityRegistry.resolve(question.type, question.version);
  const text = prompt(question.data);
  return (
    <>
      {text && (
        <div className="activity-prompt">
          <LessonMarkdown markdown={text} />
        </div>
      )}
      {renderer ? (
        <renderer.Render
          data={question.data}
          idPrefix={`p${String(index)}`}
          disabled={false}
          feedback={null}
          onChange={onChange}
          onSubmit={(r) => onChange(r)}
          draft={null}
        />
      ) : (
        <p role="note">This question needs a part of KGPractica this version doesn&apos;t have.</p>
      )}
    </>
  );
}

/** The optional placement test (ADR-0026): a few questions, scored once, then a starting point. */
export function PlacementScreen({ contentId }: { contentId: string }) {
  const path = useCoursePath(contentId);
  const questions = useQuery<PlacementQuestionView[], AppError>({
    queryKey: ["placement", contentId],
    queryFn: () => getPlacement(contentId),
    staleTime: Infinity,
    gcTime: 0,
  });
  const queryClient = useQueryClient();
  const [started, setStarted] = useState(false);
  const [index, setIndex] = useState(0);
  const answers = useRef(new Map<number, Response>());
  const [current, setCurrent] = useState<Response | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const finish = useMutation<PlacementResult, AppError, PlacementAnswer[]>({
    mutationFn: (list) => submitPlacement(contentId, list),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: coursePathKey(contentId) });
      void queryClient.invalidateQueries({ queryKey: ["course-progress"] });
    },
  });
  const onChange = useCallback((r: Response | null) => setCurrent(r), []);
  useEffect(() => {
    if (started) headingRef.current?.focus();
  }, [started, index]);

  if (path.isPending || questions.isPending)
    return <StateView kind="loading" title="Loading the placement test…" />;
  const failed = path.isError ? path : questions.isError ? questions : null;
  if (failed?.error) {
    return (
      <StateView
        kind="error"
        title="The placement test could not be loaded"
        actions={<Button onClick={() => void failed.refetch()}>Try again</Button>}
      >
        <p>{describeError(failed.error)}</p>
      </StateView>
    );
  }
  const list = questions.data ?? [];

  if (finish.data) {
    const r = finish.data;
    return (
      <div className="page placement-page">
        <section className="card placement-result" aria-labelledby="placement-done">
          <h1 id="placement-done" tabIndex={-1}>
            {r.start_title ? `You start at ${r.start_title}` : "You know every module's basics"}
          </h1>
          <p>
            You answered {r.correct} of {r.total} questions correctly.
          </p>
          {r.placed_out.length > 0 && (
            <>
              <p>These are open for you now. Take their checkpoints to complete them:</p>
              <ul className="placed-list">
                {r.placed_out.map((t) => (
                  <li key={t}>
                    <CheckIcon /> {t}
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="btn-row">
            <Link className="btn btn-primary btn-lg" to={routes.course}>
              Go to the course <ArrowRightIcon />
            </Link>
          </p>
        </section>
      </div>
    );
  }

  if (path.data?.placement.taken) {
    return (
      <StateView
        kind="empty"
        title="You've taken the placement test"
        actions={
          <Link className="btn btn-primary" to={routes.course}>
            Go to the course
          </Link>
        }
      >
        <p>It can be taken once.</p>
      </StateView>
    );
  }
  if (list.length === 0)
    return <StateView kind="empty" title="This course has no placement test" />;

  if (!started) {
    return (
      <div className="page placement-page">
        <section className="card placement-intro" aria-labelledby="placement-title">
          <h1 id="placement-title">Already know some of this?</h1>
          <p>
            Answer {list.length} short questions. If you answer a module&apos;s questions correctly,
            that module opens now, and you can take its checkpoint test.
          </p>
          <ul>
            <li>It doesn&apos;t change your marks or XP.</li>
            <li>Not sure? Skip the question. It counts as not known yet.</li>
            <li>You can take it once.</li>
          </ul>
          <p className="btn-row">
            <Button variant="primary" onClick={() => setStarted(true)}>
              Start the test
            </Button>
            <Link className="btn btn-ghost" to={routes.course}>
              Start from the beginning instead
            </Link>
          </p>
        </section>
      </div>
    );
  }

  const question = list[index];
  if (!question) return null;
  const last = index === list.length - 1;
  const advance = (response: Response | null) => {
    if (response) answers.current.set(index, response);
    else answers.current.delete(index);
    if (last) {
      finish.mutate(
        list.map((q, i) => ({
          module_id: q.module_id,
          activity_id: q.activity_id,
          response: answers.current.get(i) ?? null,
        })),
      );
    } else {
      setCurrent(null);
      setIndex(index + 1);
    }
  };
  return (
    <div className="page placement-page">
      <article className="activity" aria-labelledby="placement-q">
        <p className="muted">Placement test · {question.module_title}</p>
        <h1 id="placement-q" ref={headingRef} tabIndex={-1}>
          Question {index + 1} of {list.length}
        </h1>
        <div
          className="practice-meter"
          role="progressbar"
          aria-label="Questions answered"
          aria-valuemin={0}
          aria-valuemax={list.length}
          aria-valuenow={index}
        >
          <span style={{ width: `${String((100 * index) / list.length)}%` }} />
        </div>
        <Question key={index} question={question} index={index} onChange={onChange} />
        {finish.isError && (
          <p role="alert" className="form-error">
            The test could not be saved: {describeError(finish.error)}
          </p>
        )}
        <div className="btn-row">
          <Button
            variant="primary"
            disabled={!current || finish.isPending}
            onClick={() => advance(current)}
          >
            {last ? (finish.isPending ? "Saving…" : "Finish the test") : "Next question"}
          </Button>
          <Button variant="ghost" disabled={finish.isPending} onClick={() => advance(null)}>
            {last ? "Skip and finish" : "Skip"}
          </Button>
        </div>
      </article>
    </div>
  );
}
