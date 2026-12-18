/** Every in-app route in one place, so screens never hand-build paths. */
export const routes = {
  teach: "/teach",
  home: "/home",
  course: "/course",
  lesson: (moduleId: string) => `/learn/${moduleId}`,
  /** A module's levels (ADR-0025): at one activity, or at the module's current level. */
  level: (moduleId: string, activityId?: string) =>
    activityId
      ? `/learn/${moduleId}/level?activity=${encodeURIComponent(activityId)}`
      : `/learn/${moduleId}/level`,
  placement: "/placement",
  quiz: (moduleId: string) => `/learn/${moduleId}/quiz`,
  skills: "/skills",
  project: "/project",
  /** One course's project: its files and steps. */
  projectOf: (contentId: string) => `/project/${encodeURIComponent(contentId)}`,
  achievements: "/achievements",
  submissions: "/submissions",
  settings: "/settings",
  help: "/help",
} as const;
