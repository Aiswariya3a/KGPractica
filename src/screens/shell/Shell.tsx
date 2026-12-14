import { NavLink, Navigate, Route, Routes, useParams } from "react-router";
import { routes } from "../../app/routes";
import {
  BookIcon,
  BuildIcon,
  HomeIcon,
  CheckIcon,
  SettingsIcon,
  TargetIcon,
  TrophyIcon,
  UploadIcon,
} from "../../ui/icons";
import { CourseScreen } from "../course/CourseScreen";
import type { CourseList } from "../../ipc/bindings/CourseList";
import type { InstalledCourse } from "../../ipc/bindings/InstalledCourse";
import { CourseLayout } from "../lesson/CourseLayout";
import { LessonScreen } from "../lesson/LessonScreen";
import { LevelScreen } from "../level/LevelScreen";
import { PlacementScreen } from "../placement/PlacementScreen";
import { HomeScreen } from "./HomeScreen";
import { SubmissionsScreen } from "../submissions/SubmissionsScreen";
import { GITHUB_SERVICES } from "../github/services";
import { checkIntegrity } from "../../ipc/commands";

import { AchievementsScreen } from "../progress/AchievementsScreen";
import { SkillsScreen } from "../progress/SkillsScreen";
import { ProjectScreen, useProject } from "../project/ProjectScreen";
import { CoursePackagesNotice } from "../packages/CoursePackages";
import { AssessmentScreen } from "../assessment/AssessmentScreen";
import { SettingsScreen } from "./SettingsScreen";
import { HelpScreen } from "../help/HelpScreen";
import { IntegrityCheck } from "../progress/IntegrityNotices";
import { useStartupUpdateCheck } from "./AppUpdates";
import { APP_UPDATE_SERVICES } from "./appUpdateServices";

const SECTIONS = [
  { path: routes.home, label: "Home", Icon: HomeIcon },
  { path: routes.course, label: "Course", Icon: BookIcon },
  { path: routes.project, label: "My project", Icon: BuildIcon },
  { path: routes.skills, label: "My skills", Icon: TargetIcon },
  { path: routes.achievements, label: "Achievements", Icon: TrophyIcon },
  { path: routes.submissions, label: "Submissions", Icon: UploadIcon },
] as const;

/** Old addresses (0.1.0) still work: they forward to the new ones. */
/** The standard page frame: width, gutters and spacing (DESIGN §9). */
function Page({ children }: { children: React.ReactNode }) {
  return <div className="page">{children}</div>;
}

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
  // "My project" shows only for a course with a guided project (ADR-0022).
  const hasProject = useProject(id).data != null;
  const sections = SECTIONS.filter((s) => s.path !== routes.project || hasProject);
  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <NavLink to={routes.home} className="brand" aria-label="KGPractica home">
            <span className="brand-mark" aria-hidden="true">
              K
            </span>
            <span className="brand-name">KGPractica</span>
          </NavLink>
          <nav className="topnav" aria-label="Main">
            <ul>
              {sections.map(({ path, label, Icon }) => (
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
            <span className="saved-status" title="Your progress is saved on this computer">
              <CheckIcon />
              Saved<span className="visually-hidden"> on this computer</span>
            </span>
            <NavLink to={routes.settings} className="topbar-settings">
              <SettingsIcon />
              Settings
            </NavLink>
          </div>
        </div>
      </header>
      <main className="app-main">
        <IntegrityCheck contentId={id} check={checkIntegrity} />
        <CoursePackagesNotice contentId={id} />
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
            path="/learn/:moduleId/level"
            element={
              <CourseLayout course={course}>
                <LevelScreen key={id} contentId={id} />
              </CourseLayout>
            }
          />
          <Route path={routes.placement} element={<PlacementScreen key={id} contentId={id} />} />
          <Route
            path="/learn/:moduleId/quiz"
            element={
              <CourseLayout course={course}>
                <AssessmentScreen key={id} contentId={id} />
              </CourseLayout>
            }
          />
          <Route
            path={routes.skills}
            element={
              <Page>
                <SkillsScreen contentId={id} />
              </Page>
            }
          />
          <Route
            path={routes.project}
            element={
              <Page>
                <ProjectScreen contentId={id} />
              </Page>
            }
          />
          <Route
            path={routes.achievements}
            element={
              <Page>
                <AchievementsScreen contentId={id} />
              </Page>
            }
          />
          <Route
            path={routes.submissions}
            element={
              <Page>
                <SubmissionsScreen contentId={id} services={GITHUB_SERVICES} />
              </Page>
            }
          />
          <Route
            path={routes.settings}
            element={
              <Page>
                <SettingsScreen
                  courses={courses}
                  onSelectCourse={onSelectCourse}
                  onAddCourse={onAddCourse}
                />
              </Page>
            }
          />
          <Route
            path={routes.help}
            element={
              <Page>
                <HelpScreen />
              </Page>
            }
          />
          <Route path="/path" element={<Navigate to={routes.course} replace />} />
          <Route path="/lesson/:moduleId" element={<Forward to={routes.lesson} />} />
          <Route path="/practice/:moduleId" element={<Forward to={routes.level} />} />
          <Route path="/learn/:moduleId/practice" element={<Forward to={routes.level} />} />
          <Route path="/assessment/:moduleId" element={<Forward to={routes.quiz} />} />
          <Route path="*" element={<Navigate to={routes.home} replace />} />
        </Routes>
      </main>
    </div>
  );
}
