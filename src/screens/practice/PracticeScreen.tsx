import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { activityRegistry } from "../../activities";
import { ActivityHost } from "../../activities/ActivityHost";
import { describeError } from "../../app/errors";
import { routes } from "../../app/routes";
import type { ActivityProgress } from "../../ipc/bindings/ActivityProgress";
import type { ActivityView } from "../../ipc/bindings/ActivityView";
import type { AppError } from "../../ipc/bindings/AppError";
import type { ModuleActivities } from "../../ipc/bindings/ModuleActivities";
import {
  checkRuntimePack,
  getDataset,
  getModuleActivities,
  getRuntimePacks,
  getTddHarness,
  installRuntimePack,
  saveDraft,
  saveProjectFile,
} from "../../ipc/commands";
import { CoderServicesContext } from "../../activities/coder/services";
import type { CoderServices } from "../../activities/coder/services";
import { runtime, runtimeLabel } from "../../runtime/runtimes";
import { LessonContext } from "../../markdown/context";
import type { LessonContextValue } from "../../markdown/context";
import { Button } from "../../ui/components/Button";
import { StateView } from "../../ui/components/StateView";
import { useOutline } from "../lesson/useOutline";
import { QuickSubmit } from "../submissions/QuickSubmit";

function statusText(p: ActivityProgress): { icon: string; text: string; tone: string } {
  if (p.mastered) return { icon: "★", text: "Mastered", tone: "mastered" };
  if (p.passed) return { icon: "✓", text: "Passed", tone: "passed" };
  if (p.awaiting_review !== null)
    return { icon: "✎", text: "Needs your self-review", tone: "review" };
  if (p.attempts > 0) return { icon: "↻", text: "Tried", tone: "tried" };
  return { icon: "", text: "Not started", tone: "new" };
}

function titleOf(activity: ActivityView, index: number): string {
  const data = activity.data;
  if (
    typeof data === "object" &&
    data !== null &&
    "title" in data &&
    typeof data.title === "string"
  )
    return data.title;
  return `Activity ${String(index + 1)}`;
}

/**
 * One activity at a time (DESIGN §11). The list is fetched once per visit: refetching would
 * reshuffle items mid-answer, so progress updates are applied locally from each result.
 */
export function PracticeScreen({ contentId }: { contentId: string }) {
  const { moduleId = "" } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const outline = useOutline(contentId);
  const queryKey = useMemo(() => ["module-activities", contentId, moduleId], [contentId, moduleId]);
  const activities = useQuery<ModuleActivities, AppError>({
    queryKey,
    queryFn: () => getModuleActivities(contentId, moduleId),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });

  const onProgress = useCallback(
    (progress: ActivityProgress) => {
      queryClient.setQueryData<ModuleActivities>(
        queryKey,
        (old) =>
          old && {
            ...old,
            activities: old.activities.map((a) =>
              a.id === progress.activity_id ? { ...a, progress } : a,
            ),
          },
      );
      // Home and the course page recompute from Rust next time they are shown.
      void queryClient.invalidateQueries({ queryKey: ["course-progress"] });
    },
    [queryClient, queryKey],
  );

  const context = useMemo<LessonContextValue>(
    () => ({
      contentId,
      moduleId,
      lessonFiles: Object.fromEntries(
        (outline.data?.modules ?? []).map((m) => [m.id, m.lesson_file]),
      ),
      onOpenModule: (id: string) => void navigate(routes.lesson(id)),
    }),
    [contentId, moduleId, outline.data, navigate],
  );

  const coder = useMemo<CoderServices>(
    () => ({
      runtime,
      runtimeLabel,
      loadDataset: (name) => getDataset(contentId, moduleId, name),
      saveDraft: (activityId, code) => saveDraft(contentId, moduleId, activityId, code),
      saveProjectFile: (path, code) => saveProjectFile(contentId, path, code),
      loadTddHarness: (activityId) => getTddHarness(contentId, moduleId, activityId),
      packs: { list: getRuntimePacks, check: checkRuntimePack, install: installRuntimePack },
    }),
    [contentId, moduleId],
  );

  if (activities.isPending) return <StateView kind="loading" title="Loading practice…" />;
  if (activities.isError) {
    return (
      <StateView
        kind="error"
        title="Practice could not be loaded"
        actions={
          <>
            <Button onClick={() => void activities.refetch()}>Try again</Button>
            <Link className="btn btn-ghost" to={routes.course}>
              Back to the course
            </Link>
          </>
        }
      >
        <p>{describeError(activities.error)}</p>
      </StateView>
    );
  }

  if (activities.data.activities.length === 0) {
    return <StateView kind="empty" title="This module has no practice activities" />;
  }
  return (
    <PracticeView
      key={search.get("activity") ?? ""}
      startAt={search.get("activity")}
      data={activities.data}
      moduleId={moduleId}
      contentId={contentId}
      context={context}
      coder={coder}
      onProgress={onProgress}
    />
  );
}

function PracticeView({
  data,
  contentId,
  moduleId,
  context,
  coder,
  onProgress,
  startAt,
}: {
  startAt: string | null;
  data: ModuleActivities;
  contentId: string;
  moduleId: string;
  context: LessonContextValue;
  coder: CoderServices;
  onProgress: (progress: ActivityProgress) => void;
}) {
  const list = data.activities;
  // Start at the first activity not yet passed, chosen once: passing it must not move on.
  // Or at the activity the link asked for.
  const [chosen, setChosen] = useState(() => {
    const asked = startAt ? list.findIndex((a) => a.id === startAt) : -1;
    return asked >= 0
      ? asked
      : Math.max(
          0,
          list.findIndex((a) => !a.progress.passed),
        );
  });
  const index = Math.min(chosen, list.length - 1);
  const current = list[index];
  if (!current) return null;
  const done = list.filter((a) => a.progress.passed).length;

  const percent = Math.round((done / list.length) * 100);
  return (
    <div className="practice">
      <header className="practice-head">
        <div className="practice-head-row">
          <div>
            <p className="eyebrow">
              Practice · <Link to={routes.lesson(moduleId)}>{data.module_title}</Link>
            </p>
            <p className="practice-count">
              Activity {index + 1} of {list.length}
            </p>
          </div>
          <p className="practice-done">
            <strong>{done}</strong> of {list.length} passed
          </p>
        </div>
        <nav className="practice-steps" aria-label="Activities">
          <ol style={{ ["--steps" as string]: String(list.length) }}>
            {list.map((a, i) => {
              const status = statusText(a.progress);
              const title = titleOf(a, i);
              return (
                <li key={a.id}>
                  <button
                    type="button"
                    className={`practice-seg seg-${status.tone}`}
                    aria-current={i === index ? "step" : undefined}
                    title={`${String(i + 1)}. ${title}: ${status.text}`}
                    onClick={() => setChosen(i)}
                  >
                    <span aria-hidden="true">{status.icon || i + 1}</span>
                    <span className="visually-hidden">
                      {title}, {status.text}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
        <div
          className="practice-meter"
          role="progressbar"
          aria-label="Practice passed"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span style={{ width: `${String(percent)}%` }} />
        </div>
      </header>
      <LessonContext.Provider value={context}>
        <CoderServicesContext.Provider value={coder}>
          <ActivityHost
            key={current.id}
            contentId={contentId}
            moduleId={moduleId}
            activity={current}
            registry={activityRegistry}
            onProgress={onProgress}
            onNext={index + 1 < list.length ? () => setChosen(index + 1) : undefined}
            afterResult={
              <QuickSubmit
                contentId={contentId}
                prompt={
                  current.type === "short-answer" || current.type === "practical-task"
                    ? "Project reviewed? Submit it so your trainer can see it."
                    : "Done practising for now? Submit your progress."
                }
              />
            }
          />
        </CoderServicesContext.Provider>
      </LessonContext.Provider>
    </div>
  );
}
