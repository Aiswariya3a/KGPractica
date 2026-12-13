import { useQuery } from "@tanstack/react-query";
import type { AppError } from "../../ipc/bindings/AppError";
import type { CourseOutline } from "../../ipc/bindings/CourseOutline";
import { getCourseOutline } from "../../ipc/commands";

export function useOutline(contentId: string) {
  return useQuery<CourseOutline, AppError>({
    queryKey: ["outline", contentId],
    queryFn: () => getCourseOutline(contentId),
  });
}
