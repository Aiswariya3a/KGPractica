import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { routes } from "../../app/routes";
import type { CourseList } from "../../ipc/bindings/CourseList";
import {
  archiveCourse,
  backupProgress,
  checkGit,
  getDiagnostics,
  getDisplaySettings,
  getStorageInfo,
  openDataFolder,
  saveDiagnostics,
  setDisplaySettings,
  getAccommodation,
  getAppInfo,
  getRuntimePacks,
  setAccommodation,
} from "../../ipc/commands";
import { ContentUpdates, type UpdateServices } from "./ContentUpdates";
import { CONTENT_UPDATE_SERVICES } from "./contentUpdateServices";
import { SendingSetting } from "./SendingSetting";
import { AppUpdates, type AppUpdateServices } from "./AppUpdates";
import { APP_UPDATE_SERVICES } from "./appUpdateServices";
import { DisplaySetting } from "./DisplaySetting";
import { DataCard, DiagnosticsCard, type SupportServices } from "./SupportCards";

const SUPPORT_SERVICES: SupportServices = {
  storage: getStorageInfo,
  openFolder: openDataFolder,
  backup: backupProgress,
  diagnostics: getDiagnostics,
  saveDiagnostics,
  copy: (text) => navigator.clipboard.writeText(text),
};

import { AccommodationSetting } from "./AccommodationSetting";
import { Button } from "../../ui/components/Button";
import { StatusBadge } from "../../ui/components/StatusBadge";
import { runtime, runtimeLabel } from "../../runtime/runtimes";
import { RuntimeCheck } from "./RuntimeCheck";
import { YourDetails } from "./YourDetails";

export function SettingsScreen({
  courses,
  onSelectCourse,
  onAddCourse,
  updates = CONTENT_UPDATE_SERVICES,
  support = SUPPORT_SERVICES,
  appUpdates = APP_UPDATE_SERVICES,
}: {
  courses: CourseList;
  onSelectCourse: (contentId: string) => void;
  onAddCourse: () => void;
  updates?: UpdateServices;
  support?: SupportServices;
  appUpdates?: AppUpdateServices;
}) {
  const info = useQuery({ queryKey: ["app-info"], queryFn: getAppInfo });
  const git = useQuery({ queryKey: ["git-check"], queryFn: checkGit });
  const client = useQueryClient();
  const archive = useMutation({
    mutationFn: archiveCourse,
    onSuccess: (list) => client.setQueryData(["courses"], list),
  });
  const active = courses.courses.find((c) => c.content_id === courses.active);
  return (
    <>
      <h1>Settings</h1>
      <p className="muted">
        New here? Read <Link to={routes.help}>how KGPractica works</Link>.
      </p>
      <YourDetails />
      {courses.active && <SendingSetting contentId={courses.active} />}
      <section className="card" aria-labelledby="courses-title">
        <h2 id="courses-title">Courses</h2>
        <p className="muted">
          Removing a course keeps its files, progress and GitHub history. Restore it here or during
          setup.
        </p>
        {archive.isError && <p role="alert">Could not update your library. Try again.</p>}
        <ul className="steps">
          {courses.courses.map((c) => (
            <li key={c.content_id}>
              <span>
                <strong>{c.title}</strong>{" "}
                <span className="muted">version {c.content_version}</span>
              </span>
              {c.content_id === courses.active ? (
                <StatusBadge tone="info">Current</StatusBadge>
              ) : (
                <Button onClick={() => onSelectCourse(c.content_id)}>Switch to {c.title}</Button>
              )}
              <Button
                variant="ghost"
                disabled={archive.isPending}
                onClick={() => archive.mutate(c.content_id)}
              >
                Remove from library
              </Button>
            </li>
          ))}
          {courses.archived.map((c) => (
            <li key={c.content_id}>
              <span>{c.title} · Removed</span>
              <Button onClick={() => onSelectCourse(c.content_id)}>Restore</Button>
            </li>
          ))}
        </ul>
        <div className="btn-row">
          <Button onClick={onAddCourse}>Add a course</Button>
        </div>
      </section>
      {active && <ContentUpdates key={active.content_id} course={active} services={updates} />}
      <DisplaySetting load={getDisplaySettings} save={setDisplaySettings} />
      <AccommodationSetting load={getAccommodation} save={setAccommodation} />
      <RuntimeCheck runtime={runtime} label={runtimeLabel} listPacks={getRuntimePacks} />
      <AppUpdates services={appUpdates} version={info.data?.version ?? null} />
      <DataCard services={support} />
      <DiagnosticsCard services={support} />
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
        {git.data && (
          <p>
            Git {git.data.version ?? "not found"}
            {git.data.status === "ready"
              ? ""
              : ` (KGPractica needs Git ${git.data.minimum} or newer)`}
          </p>
        )}
        <p className="muted">GitHub sign-in is on the Submissions page.</p>
      </section>
    </>
  );
}
