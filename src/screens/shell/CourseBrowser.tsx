import { useState } from "react";
import type { InstalledCourse } from "../../ipc/bindings/InstalledCourse";
import { Button } from "../../ui/components/Button";
import { StatusBadge } from "../../ui/components/StatusBadge";

const pageSize = 5;
export function CourseBrowser({
  items,
  archived = [],
  active,
  onOpen,
  onRemove,
  restoreOnly = false,
  busy = false,
}: {
  restoreOnly?: boolean;
  items: InstalledCourse[];
  archived?: InstalledCourse[];
  active?: string | null;
  onOpen: (id: string) => void;
  onRemove?: (id: string) => void;
  busy?: boolean;
}) {
  const [removed, setRemoved] = useState(false);
  const viewingRemoved = removed && archived.length > 0;
  const { visible, search, pagination, reset } = useCoursePages(viewingRemoved ? archived : items);
  function switchList(value: boolean) {
    setRemoved(value);
    reset();
  }
  return (
    <div className="library-browser">
      {archived.length > 0 && (
        <div className="library-filter">
          <button type="button" aria-pressed={!viewingRemoved} onClick={() => switchList(false)}>
            In library ({items.length})
          </button>
          <button type="button" aria-pressed={viewingRemoved} onClick={() => switchList(true)}>
            Removed ({archived.length})
          </button>
        </div>
      )}
      {search}
      <ul className="library-rows">
        {visible.map((c) => (
          <li key={c.content_id}>
            <div>
              <strong>{c.title}</strong>
              <small className="muted">
                {c.source_url.replace("https://github.com/", "")} · v{c.content_version}
              </small>
            </div>
            {c.content_id === active ? (
              <StatusBadge tone="info">Current</StatusBadge>
            ) : (
              <Button
                aria-label={
                  (viewingRemoved || restoreOnly ? "Restore " : onRemove ? "Switch to " : "Open ") +
                  c.title
                }
                onClick={() => {
                  if (viewingRemoved) switchList(false);
                  onOpen(c.content_id);
                }}
              >
                {viewingRemoved || restoreOnly ? "Restore" : onRemove ? "Switch" : "Open"}
              </Button>
            )}
            {onRemove && !viewingRemoved && (
              <Button
                variant="ghost"
                title={"Remove " + c.title + " from library"}
                disabled={busy}
                onClick={() => onRemove(c.content_id)}
              >
                Remove from library
              </Button>
            )}
          </li>
        ))}
      </ul>
      {pagination}
    </div>
  );
}

export function useCoursePages(items: InstalledCourse[]) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const term = query.trim().toLowerCase();
  const results = term
    ? items.filter((c) =>
        [c.title, c.content_id, c.source_url].some((s) => s.toLowerCase().includes(term)),
      )
    : items;
  const pages = Math.ceil(results.length / pageSize);
  const current = Math.min(page, Math.max(0, pages - 1));
  const visible = results.slice(current * pageSize, (current + 1) * pageSize);
  const search = (
    <>
      {(query || results.length > pageSize) && (
        <input
          type="search"
          aria-label="Search courses"
          placeholder="Search by title or GitHub address"
          value={query}
          onChange={(e) => {
            setPage(0);
            setQuery(e.target.value);
          }}
        />
      )}
      {!results.length && (
        <p role="status">{query ? "No matching courses." : "Your library is empty."}</p>
      )}
    </>
  );
  const pagination = pages > 1 && (
    <div className="library-pages">
      <Button disabled={current === 0} onClick={() => setPage(current - 1)}>
        Previous
      </Button>
      <span role="status">
        {current + 1} of {pages}
      </span>
      <Button disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>
        Next
      </Button>
    </div>
  );
  return {
    search,
    pagination,
    visible,
    reset: () => {
      setPage(0);
      setQuery("");
    },
  };
}
