import { useQuery } from "@tanstack/react-query";
import type { CourseList } from "../../ipc/bindings/CourseList";
import {
  getAccommodation,
  getAppInfo,
  getRuntimePacks,
  setAccommodation,
} from "../../ipc/commands";
import { AccommodationSetting } from "./AccommodationSetting";
import { Button } from "../../ui/components/Button";
import { StatusBadge } from "../../ui/components/StatusBadge";
import { runtime, runtimeLabel } from "../../runtime/runtimes";
import { RuntimeCheck } from "./RuntimeCheck";

export function SettingsScreen({
  courses,
  onSelectCourse,
  onAddCourse,
}: {
  courses: CourseList;
  onSelectCourse: (contentId: string) => void;
  onAddCourse: () => void;
}) {
  const info = useQuery({ queryKey: ["app-info"], queryFn: getAppInfo });
  return (
    <>
      <h1>Settings</h1>
      <section className="card" aria-labelledby="courses-title">
        <h2 id="courses-title">Courses</h2>
        <ul className="steps">
          {courses.courses.map((c) => (
            <li key={c.content_id}>
              <span>
                <strong>{c.title}</strong>{" "}
                <span className="muted">
                  {c.ref_name} · {c.source_url}
                </span>
              </span>
              {c.content_id === courses.active ? (
                <StatusBadge tone="info">Current</StatusBadge>
              ) : (
                <Button onClick={() => onSelectCourse(c.content_id)}>Switch to {c.title}</Button>
              )}
            </li>
          ))}
        </ul>
        <div className="btn-row">
          <Button onClick={onAddCourse}>Add a course</Button>
        </div>
      </section>
      <AccommodationSetting load={getAccommodation} save={setAccommodation} />
      <RuntimeCheck runtime={runtime} label={runtimeLabel} listPacks={getRuntimePacks} />
      <section className="card" aria-labelledby="about-title">
        <h2 id="about-title">About</h2>
        {info.data ? (
          <p>
            KGPractica {info.data.version} ({info.data.os}, {info.data.arch})
          </p>
        ) : info.isError ? (
          <p role="alert">Version information is unavailable.</p>
        ) : (
          <p role="status">Loading…</p>
        )}
      </section>
    </>
  );
}
