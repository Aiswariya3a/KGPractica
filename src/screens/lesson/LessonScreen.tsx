import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, useLayoutEffect, useMemo, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router";
import remarkDirective from "remark-directive";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { describeError } from "../../app/errors";
import { routes } from "../../app/routes";
import type { AppError } from "../../ipc/bindings/AppError";
import type { Lesson } from "../../ipc/bindings/Lesson";
import { getLesson } from "../../ipc/commands";
import { LessonContext } from "../../markdown/context";
import type { LessonContextValue } from "../../markdown/context";
import { tableOfContents } from "../../markdown/directives";
import { LessonMarkdown } from "../../markdown/LessonMarkdown";
import { Button } from "../../ui/components/Button";
import { StateView } from "../../ui/components/StateView";
import { ArrowLeftIcon, ArrowRightIcon, ClockIcon, PencilIcon } from "../../ui/icons";
import { useCourseProgress } from "../progress/useCourseProgress";
import { duration } from "../progress/coursePercent";
import { useOutline } from "./useOutline";

/**
 * The page already shows the lesson title, so a first heading that repeats it is left out
 * (lessons are often written with one).
 */
export function withoutRepeatedTitle(markdown: string, title: string): string {
  const match = /^\s*#[ \t]+(.+?)[ \t]*#*[ \t]*(\r?\n|$)/.exec(markdown);
  if (!match) return markdown;
  const same = (match[1] ?? "").trim().toLowerCase() === title.trim().toLowerCase();
  return same ? markdown.slice(match[0].length) : markdown;
}

function scrollKey(contentId: string, moduleId: string) {
  return `lesson-scroll:${contentId}:${moduleId}`;
}

/** The scrolling container of the shell, where the lesson's scroll position lives. */
function scroller(el: HTMLElement | null): HTMLElement | null {
  return el?.closest<HTMLElement>(".app-main") ?? null;
}

export function LessonScreen({ contentId }: { contentId: string }) {
  const { moduleId = "" } = useParams();
  const navigate = useNavigate();
  const outline = useOutline(contentId);
  const progress = useCourseProgress(contentId);
  const status = progress.data?.modules.find((m) => m.module_id === moduleId);
  const lesson = useQuery<Lesson, AppError>({
    queryKey: ["lesson", contentId, moduleId],
    queryFn: () => getLesson(contentId, moduleId),
  });
  const articleRef = useRef<HTMLElement>(null);

  const markdown = useMemo(
    () => (lesson.data ? withoutRepeatedTitle(lesson.data.markdown, lesson.data.title) : ""),
    [lesson.data],
  );

  const toc = useMemo(() => {
    if (!lesson.data) return [];
    const tree = unified().use(remarkParse).use(remarkGfm).use(remarkDirective).parse(markdown);
    return tableOfContents(tree);
  }, [lesson.data, markdown]);

  const [slide, setSlide] = useState<{ key: string; index: number } | null>(null);
  const key = contentId + "/" + moduleId;
  const pages = useMemo(() => {
    const tree = unified().use(remarkParse).use(remarkGfm).use(remarkDirective).parse(markdown);
    const starts = tree.children.flatMap((n) =>
      n.type === "heading" && n.depth === 2 ? [n.position?.start.offset ?? 0] : [],
    );
    return starts.map((_, i) => markdown.slice(i === 0 ? 0 : starts[i], starts[i + 1]));
  }, [markdown]);
  const index = slide?.key === key ? slide.index : -1;
  const context = useMemo<LessonContextValue | null>(() => {
    if (!lesson.data) return null;
    const lessonFiles: Record<string, string> = Object.fromEntries(
      (outline.data?.modules ?? []).map((m) => [m.id, m.lesson_file]),
    );
    lessonFiles[lesson.data.module_id] = lesson.data.lesson_file;
    return {
      contentId,
      moduleId,
      lessonFiles,
      onOpenModule: (id: string) => void navigate(routes.lesson(id)),
    };
  }, [lesson.data, outline.data, contentId, moduleId, navigate]);

  useLayoutEffect(() => {
    const el = scroller(articleRef.current);
    if (index >= 0 && el) el.scrollTop = 0;
  }, [index]);

  // Restore the saved scroll position, and save it while reading (session only).
  useLayoutEffect(() => {
    const el = scroller(articleRef.current);
    if (!el || !lesson.data) return;
    el.scrollTop = Number(sessionStorage.getItem(scrollKey(contentId, moduleId)) ?? 0);
  }, [lesson.data, contentId, moduleId]);
  useEffect(() => {
    const el = scroller(articleRef.current);
    if (!el || !lesson.data) return;
    const save = () => sessionStorage.setItem(scrollKey(contentId, moduleId), String(el.scrollTop));
    el.addEventListener("scroll", save, { passive: true });
    return () => el.removeEventListener("scroll", save);
  }, [lesson.data, contentId, moduleId]);

  if (lesson.isPending) return <StateView kind="loading" title="Opening the lesson…" />;
  if (lesson.isError) {
    return (
      <StateView
        kind="error"
        title="This lesson could not be opened"
        actions={
          <>
            <Button onClick={() => void lesson.refetch()}>Try again</Button>
            <Link className="btn btn-ghost" to={routes.course}>
              Back to the course
            </Link>
          </>
        }
      >
        <p>{describeError(lesson.error)}</p>
      </StateView>
    );
  }

  const modules = outline.data?.modules ?? [];
  const moduleIndex = modules.findIndex((m) => m.id === moduleId);
  const previous = moduleIndex > 0 ? modules[moduleIndex - 1] : undefined;
  const next = moduleIndex >= 0 ? modules[moduleIndex + 1] : undefined;

  const current = modules[moduleIndex];
  return (
    <div className="lesson-layout">
      <article ref={articleRef} className="lesson" aria-labelledby="lesson-title">
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          <Link to={routes.course}>Course</Link>
          <span aria-hidden="true"> / </span>
          <span>{lesson.data.title}</span>
        </nav>
        <h1 id="lesson-title">{lesson.data.title}</h1>
        {current && (
          <p className="lesson-meta muted">
            <ClockIcon /> {duration(current.estimated_minutes)}
            {current.activity_count > 0 && (
              <>
                {" · "}
                <PencilIcon /> {current.activity_count} practice{" "}
                {current.activity_count === 1 ? "activity" : "activities"}
              </>
            )}
          </p>
        )}
        {context && (
          <LessonContext.Provider value={context}>
            {pages.length > 1 && (
              <div className="slide-controls">
                <Button
                  variant="ghost"
                  onClick={() => setSlide(index < 0 ? { key, index: 0 } : null)}
                >
                  {index < 0 ? "Study one section at a time" : "Full lesson"}
                </Button>
                {index >= 0 && (
                  <>
                    <Button disabled={!index} onClick={() => setSlide({ key, index: index - 1 })}>
                      Previous
                    </Button>
                    <span role="status">
                      {index + 1} / {pages.length}
                    </span>
                    <Button
                      disabled={index >= pages.length - 1}
                      onClick={() => setSlide({ key, index: index + 1 })}
                    >
                      Next
                    </Button>
                  </>
                )}
              </div>
            )}
            <LessonMarkdown key={index} markdown={pages[index] ?? markdown} />
          </LessonContext.Provider>
        )}
        {(current?.activity_count ?? 0) > 0 &&
          status?.unlocked !== false &&
          (index < 0 || index === pages.length - 1) && (
            <section className="practice-cta" aria-label="Levels">
              <span className="practice-cta-icon">
                <PencilIcon />
              </span>
              <div>
                <h2 className="practice-cta-title">Ready to practise?</h2>
                <p className="muted">
                  Each level is one short task. Your answers are saved on this computer.
                </p>
              </div>
              <Link className="btn btn-primary" to={routes.level(moduleId)}>
                {status?.complete
                  ? "Review levels"
                  : status?.started
                    ? "Continue practice"
                    : "Start practice"}{" "}
                <ArrowRightIcon />
              </Link>
            </section>
          )}
        <nav className="lesson-pager" aria-label="Lessons">
          {previous ? (
            <Link
              className="pager-card"
              to={routes.lesson(previous.id)}
              aria-label={`Previous: ${previous.title}`}
            >
              <span className="pager-dir">
                <ArrowLeftIcon /> Previous
              </span>
              <span className="pager-title">{previous.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link
              className="pager-card pager-next"
              to={routes.lesson(next.id)}
              aria-label={`Next: ${next.title}`}
            >
              <span className="pager-dir">
                Next <ArrowRightIcon />
              </span>
              <span className="pager-title">{next.title}</span>
            </Link>
          )}
        </nav>
      </article>
      {index < 0 && toc.length > 1 && (
        <nav className="toc" aria-label="On this page">
          <p className="toc-title">On this page</p>
          <ul>
            {toc.map((entry) => (
              <li key={entry.id} className={entry.depth === 3 ? "toc-sub" : undefined}>
                <a
                  href={`#${entry.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById(entry.id)?.scrollIntoView();
                  }}
                >
                  {entry.text}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}
