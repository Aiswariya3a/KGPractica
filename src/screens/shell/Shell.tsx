import { NavLink, Navigate, Route, Routes } from "react-router";
import type { CourseList } from "../../ipc/bindings/CourseList";
import type { InstalledCourse } from "../../ipc/bindings/InstalledCourse";
import { LearningPathScreen } from "../lesson/LearningPathScreen";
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
  { path: "/home", label: "Home" },
  { path: "/path", label: "Learning path" },
  { path: "/achievements", label: "Achievements" },
  { path: "/submissions", label: "Submissions" },
  { path: "/settings", label: "Settings" },
] as const;

/** Primary navigation (DESIGN §3). */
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
  return (
    <div className="shell">
      <nav className="shell-nav" aria-label="Main">
        <div className="brand">KGPractica</div>
        <ul>
          {SECTIONS.map((s) => (
            <li key={s.path}>
              <NavLink to={s.path}>{s.label}</NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <main className="shell-main">
        <IntegrityCheck contentId={course.content_id} check={checkIntegrity} />
        <Routes>
          <Route path="/home" element={<HomeScreen course={course} />} />
          <Route path="/path" element={<LearningPathScreen contentId={course.content_id} />} />
          <Route
            path="/practice/:moduleId"
            element={<PracticeScreen key={course.content_id} contentId={course.content_id} />}
          />
          <Route
            path="/lesson/:moduleId"
            element={<LessonScreen key={course.content_id} contentId={course.content_id} />}
          />
          <Route
            path="/achievements"
            element={<AchievementsScreen contentId={course.content_id} />}
          />
          <Route
            path="/assessment/:moduleId"
            element={<AssessmentScreen key={course.content_id} contentId={course.content_id} />}
          />
          <Route
            path="/submissions"
            element={<SubmissionsScreen contentId={course.content_id} services={GITHUB_SERVICES} />}
          />
          <Route
            path="/settings"
            element={
              <SettingsScreen
                courses={courses}
                onSelectCourse={onSelectCourse}
                onAddCourse={onAddCourse}
              />
            }
          />
          <Route path="*" element={<Navigate to="/home" replace />} />
        </Routes>
      </main>
    </div>
  );
}
