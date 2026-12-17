import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DISPLAY_KEY, applyDisplay } from "./app/display";
import { MemoryRouter } from "react-router";
import { describeError } from "./app/errors";
import type { AppError } from "./ipc/bindings/AppError";
import type { CourseList } from "./ipc/bindings/CourseList";
import { getDisplaySettings, listCourses, selectCourse } from "./ipc/commands";
import { Shell } from "./screens/shell/Shell";
import { CourseGate } from "./screens/welcome/FinishSetup";
import { WelcomeScreen } from "./screens/welcome/WelcomeScreen";
import { Button } from "./ui/components/Button";
import { StateView } from "./ui/components/StateView";

const COURSES_KEY = ["courses"] as const;

function Root() {
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const courses = useQuery<CourseList, AppError>({ queryKey: COURSES_KEY, queryFn: listCourses });
  const display = useQuery({ queryKey: DISPLAY_KEY, queryFn: getDisplaySettings });
  useEffect(() => {
    if (display.data) applyDisplay(display.data);
  }, [display.data]);
  const select = useMutation<CourseList, AppError, string>({
    mutationFn: selectCourse,
    onSuccess: (list) => {
      client.setQueryData(COURSES_KEY, list);
      setAdding(false);
    },
  });

  if (courses.isPending) {
    return <StateView kind="loading" title="Opening KGPractica…" />;
  }
  if (courses.isError) {
    return (
      <StateView
        kind="error"
        title="Your progress could not be opened"
        actions={<Button onClick={() => void courses.refetch()}>Try again</Button>}
      >
        <p>{describeError(courses.error)}</p>
      </StateView>
    );
  }

  const list = courses.data;
  const active = list.courses.find((c) => c.content_id === list.active);
  if (!active || adding) {
    return (
      <WelcomeScreen
        installed={list.courses}
        archived={list.archived}
        selectionFailed={select.isError}
        onOpenCourse={(id) => select.mutate(id)}
        onInstalled={(installedCourse) => {
          setAdding(false);
          void client.invalidateQueries({ queryKey: COURSES_KEY });
          void client.invalidateQueries({ queryKey: ["fork", installedCourse.content_id] });
        }}
        {...(active ? { onCancel: () => setAdding(false) } : {})}
      />
    );
  }
  return (
    <CourseGate course={active} onOtherCourse={() => setAdding(true)}>
      <MemoryRouter initialEntries={["/home"]}>
        <Shell
          course={active}
          courses={list}
          onSelectCourse={(id) => select.mutate(id)}
          onAddCourse={() => setAdding(true)}
        />
      </MemoryRouter>
    </CourseGate>
  );
}

export function App({ client }: { client?: QueryClient }) {
  const [queryClient] = useState(
    () =>
      client ??
      new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <Root />
    </QueryClientProvider>
  );
}
