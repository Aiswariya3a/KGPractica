/** Every in-app route in one place, so screens never hand-build paths. */
export const routes = {
  home: "/home",
  course: "/course",
  lesson: (moduleId: string) => `/learn/${moduleId}`,
  /** Practice, optionally opened at one activity (a project step, for example). */
  practice: (moduleId: string, activityId?: string) =>
    activityId
      ? `/learn/${moduleId}/practice?activity=${encodeURIComponent(activityId)}`
      : `/learn/${moduleId}/practice`,
  quiz: (moduleId: string) => `/learn/${moduleId}/quiz`,
  skills: "/skills",
  project: "/project",
  achievements: "/achievements",
  submissions: "/submissions",
  settings: "/settings",
} as const;
