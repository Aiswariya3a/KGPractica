import { useLocation } from "react-router";

/** The organization chosen under "Courses from", kept in the Teach address so Back returns to it. */
export function useTeachOrg(): string | null {
  const { search } = useLocation();
  return new URLSearchParams(search).get("org") || null;
}
