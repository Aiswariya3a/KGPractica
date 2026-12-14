import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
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
import { useOutline } from "./useOutline";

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
  const lesson = useQuery<Lesson, AppError>({
    queryKey: ["lesson", contentId, moduleId],
    queryFn: () => getLesson(contentId, moduleId),
  });
  const articleRef = useRef<HTMLElement>(null);

  const toc = useMemo(() => {
    if (!lesson.data) return [];
    const tree = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkDirective)
      .parse(lesson.data.markdown);
    return tableOfContents(tree);
  }, [lesson.data]);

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
  const index = modules.findIndex((m) => m.id === moduleId);
  const previous = index > 0 ? modules[index - 1] : undefined;
  const next = index >= 0 ? modules[index + 1] : undefined;

  return (
    <div className="lesson-layout">
      {toc.length > 1 && (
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
      <article ref={articleRef} className="lesson" aria-labelledby="lesson-title">
        <p className="muted">
          <Link to={routes.course}>Course</Link> / Module {index + 1}
        </p>
        <h1 id="lesson-title">{lesson.data.title}</h1>
        {context && (
          <LessonContext.Provider value={context}>
            <LessonMarkdown markdown={lesson.data.markdown} />
          </LessonContext.Provider>
        )}
        {(modules[index]?.activity_count ?? 0) > 0 && (
          <section className="card practice-cta" aria-label="Practice">
            <p>Ready to practise what this lesson covered?</p>
            <Link className="btn btn-primary" to={routes.practice(moduleId)}>
              Start practice
            </Link>
          </section>
        )}
        <nav className="lesson-pager" aria-label="Lessons">
          {previous ? (
            <Link className="btn btn-secondary" to={routes.lesson(previous.id)}>
              ← Previous: {previous.title}
            </Link>
          ) : (
            <span />
          )}
          {next && (
            <Link className="btn btn-primary" to={routes.lesson(next.id)}>
              Next: {next.title} →
            </Link>
          )}
        </nav>
      </article>
    </div>
  );
}
