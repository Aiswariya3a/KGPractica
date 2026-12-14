import { NavLink, Navigate, Route, Routes, useParams } from "react-router";
import { routes } from "../../app/routes";
import { BookIcon, HomeIcon, SaveIcon, SettingsIcon, TrophyIcon, UploadIcon } from "../../ui/icons";
import { CourseScreen } from "../course/CourseScreen";
import type { CourseList } from "../../ipc/bindings/CourseList";
import type { InstalledCourse } from "../../ipc/bindings/InstalledCourse";
import { CourseLayout } from "../lesson/CourseLayout";
import { LessonScreen } from "../lesson/LessonScreen";
import { PracticeScreen } from "../practice/PracticeScreen";
import { HomeScreen } from "./HomeScreen";
import { SubmissionsScreen } from "../submissions/SubmissionsScreen";
import type { GitHubServices } from "../submissions/SubmissionsScreen";
import {
  getFork,
  githubDisconnect,
  githubSignInPoll,
  githubSignInStart,
  githubStatus,
  linkFork,
  openExternalUrl,
  checkIntegrity,
  submissionPreview,
  submissionStatus,
  submitWork,
} from "../../ipc/commands";

const GITHUB_SERVICES: GitHubServices = {
  status: githubStatus,
  start: githubSignInStart,
  poll: githubSignInPoll,
  disconnect: githubDisconnect,
  getFork,
  linkFork,
  // Rust checks every address before opening the system browser.
  openUrl: openExternalUrl,
  copy: (text) => navigator.clipboard.writeText(text),
  submissionStatus,
  submissionPreview,
  submitWork,
};
import { AchievementsScreen } from "../progress/AchievementsScreen";
import { AssessmentScreen } from "../assessment/AssessmentScreen";
import { SettingsScreen } from "./SettingsScreen";
import { IntegrityCheck } from "../progress/IntegrityNotices";
import { useStartupUpdateCheck } from "./AppUpdates";
import { APP_UPDATE_SERVICES } from "./appUpdateServices";

const SECTIONS = [
  { path: routes.home, label: "Home", Icon: HomeIcon },
  { path: routes.course, label: "Course", Icon: BookIcon },
  { path: routes.achievements, label: "Achievements", Icon: TrophyIcon },
  { path: routes.submissions, label: "Submissions", Icon: UploadIcon },
] as const;

/** Old addresses (0.1.0) still work: they forward to the new ones. */
function Forward({ to }: { to: (moduleId: string) => string }) {
  const { moduleId = "" } = useParams();
  return <Navigate to={to(moduleId)} replace />;
}

/** Primary navigation (DESIGN §3): a top bar, with the page below it. */
export function Shell({
  course,
  courses,
  onSelectCourse,
  onAddCourse,
}: {
  course: InstalledCourse;
  courses: CourseList;
  onSelectCourse: (contentId: string) => void;
  onAddCourse: () => void;
}) {
  useStartupUpdateCheck(APP_UPDATE_SERVICES);
  const id = course.content_id;
  return (
    <div className="app">
      <header className="topbar">
        <NavLink to={routes.home} className="brand" aria-label="KGPractica home">
          <span className="brand-mark" aria-hidden="true">
            K
          </span>
          <span className="brand-name">KGPractica</span>
        </NavLink>
        <nav className="topnav" aria-label="Main">
          <ul>
            {SECTIONS.map(({ path, label, Icon }) => (
              <li key={path}>
                <NavLink to={path}>
                  <Icon />
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="topbar-end">
          <span className="saved-pill" title="Your progress is saved on this computer">
            <SaveIcon />
            Saved on this computer
          </span>
          <NavLink to={routes.settings} className="topbar-settings">
            <SettingsIcon />
            Settings
          </NavLink>
        </div>
      </header>
      <main className="app-main">
        <IntegrityCheck contentId={id} check={checkIntegrity} />
        <Routes>
          <Route
            path={routes.home}
            element={
              <HomeScreen
                course={course}
                courses={courses}
                onSelectCourse={onSelectCourse}
                onAddCourse={onAddCourse}
              />
            }
          />
          <Route path={routes.course} element={<CourseScreen course={course} />} />
          <Route
            path="/learn/:moduleId"
            element={
              <CourseLayout course={course}>
                <LessonScreen key={id} contentId={id} />
              </CourseLayout>
            }
          />
          <Route
            path="/learn/:moduleId/practice"
            element={
              <CourseLayout course={course}>
                <PracticeScreen key={id} contentId={id} />
              </CourseLayout>
            }
          />
          <Route
            path="/learn/:moduleId/quiz"
            element={
              <CourseLayout course={course}>
                <AssessmentScreen key={id} contentId={id} />
              </CourseLayout>
            }
          />
          <Route path={routes.achievements} element={<AchievementsScreen contentId={id} />} />
          <Route
            path={routes.submissions}
            element={<SubmissionsScreen contentId={id} services={GITHUB_SERVICES} />}
          />
          <Route
            path={routes.settings}
            element={
              <SettingsScreen
                courses={courses}
                onSelectCourse={onSelectCourse}
                onAddCourse={onAddCourse}
              />
            }
          />
          <Route path="/path" element={<Navigate to={routes.course} replace />} />
          <Route path="/lesson/:moduleId" element={<Forward to={routes.lesson} />} />
          <Route path="/practice/:moduleId" element={<Forward to={routes.practice} />} />
          <Route path="/assessment/:moduleId" element={<Forward to={routes.quiz} />} />
          <Route path="*" element={<Navigate to={routes.home} replace />} />
        </Routes>
      </main>
    </div>
  );
}
