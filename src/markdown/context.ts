import { createContext, useContext } from "react";

export interface LessonContextValue {
  contentId: string;
  moduleId: string;
  /** Course-relative lesson file of each module, for in-app links between lessons. */
  lessonFiles: Record<string, string>;
  onOpenModule: (moduleId: string) => void;
}

export const LessonContext = createContext<LessonContextValue | null>(null);

export function useLessonContext(): LessonContextValue {
  const value = useContext(LessonContext);
  if (!value) throw new Error("LessonContext is missing");
  return value;
}
