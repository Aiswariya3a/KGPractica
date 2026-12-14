import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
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
} from "../../ipc/commands";
import { CoderServicesContext } from "../../activities/coder/services";
import type { CoderServices } from "../../activities/coder/services";
import { runtime, runtimeLabel } from "../../runtime/runtimes";
import { LessonContext } from "../../markdown/context";
import type { LessonContextValue } from "../../markdown/context";
import { Button } from "../../ui/components/Button";
import { StateView } from "../../ui/components/StateView";
import { useOutline } from "../lesson/useOutline";

function statusText(p: ActivityProgress): { icon: string; text: string } {
  if (p.mastered) return { icon: "★", text: "Mastered" };
  if (p.passed) return { icon: "✓", text: "Passed" };
  if (p.awaiting_review !== null) return { icon: "✎", text: "Needs your self-review" };
  if (p.attempts > 0) return { icon: "↻", text: "Tried" };
  return { icon: "○", text: "Not started" };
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
      // Home and the learning path recompute from Rust next time they are shown.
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
}: {
  data: ModuleActivities;
  contentId: string;
  moduleId: string;
  context: LessonContextValue;
  coder: CoderServices;
  onProgress: (progress: ActivityProgress) => void;
}) {
  const list = data.activities;
  // Start at the first activity not yet passed, chosen once: passing it must not move on.
  const [chosen, setChosen] = useState(() =>
    Math.max(
      0,
      list.findIndex((a) => !a.progress.passed),
    ),
  );
  const index = Math.min(chosen, list.length - 1);
  const current = list[index];
  if (!current) return null;
  const done = list.filter((a) => a.progress.passed).length;

  return (
    <div className="practice-layout">
      <nav className="practice-nav" aria-label="Activities">
        <p className="toc-title">
          {done} of {list.length} passed
        </p>
        <ol>
          {list.map((a, i) => {
            const status = statusText(a.progress);
            return (
              <li key={a.id}>
                <button
                  type="button"
                  className="practice-step"
                  aria-current={i === index ? "step" : undefined}
                  onClick={() => setChosen(i)}
                >
                  <span aria-hidden="true">{status.icon} </span>
                  {titleOf(a, i)}
                  <span className="visually-hidden">, {status.text}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="practice-main">
        <p className="muted">
          <Link to={routes.lesson(moduleId)}>{data.module_title}</Link> / Activity {index + 1} of{" "}
          {list.length}
        </p>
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
            />
          </CoderServicesContext.Provider>
        </LessonContext.Provider>
      </div>
    </div>
  );
}
