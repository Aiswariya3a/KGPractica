/** Every in-app route in one place, so screens never hand-build paths. */
export const routes = {
  home: "/home",
  course: "/course",
  lesson: (moduleId: string) => `/learn/${moduleId}`,
  practice: (moduleId: string) => `/learn/${moduleId}/practice`,
  quiz: (moduleId: string) => `/learn/${moduleId}/quiz`,
  achievements: "/achievements",
  submissions: "/submissions",
  settings: "/settings",
} as const;
