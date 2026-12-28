import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { loadDealerPage, pageSize, type Candidate, type DealerView, type Filters, type Report } from "./api";
import { sortShown, type Sort } from "./sort";

// The first best-fit window already arrived with the counts. A different
// ordering needs the whole dealer file only when this tab was truncated.
export function useDealerPages(
  report: Report, filters: Filters, section: DealerView["section"], initial: Candidate[], total: number,
) {
  const [order, setOrder] = useState<Sort>("best");
  const [page, go] = useState(1);
  const anchor = useRef<HTMLDivElement>(null);
  const paged = report.source === "dealer" && !!report.revision && total > initial.length;
  const fetchPage = paged && (order !== "best" || page !== 1);
  const revision = report.revision ?? "";
  const lookup = useQuery({
    queryKey: ["dealer-page", revision, section, order, page],
    queryFn: ({ signal }) => loadDealerPage({ revision, section, order, page }, filters, total, signal),
    enabled: fetchPage, retry: false, gcTime: 0, refetchOnReconnect: false, refetchOnWindowFocus: false,
    networkMode: "always",
  });
  const rows = fetchPage ? lookup.data ?? [] : paged ? initial.slice(0, pageSize) :
    sortShown(initial, order, report.observed_at);
  const last = Math.ceil(total / pageSize);
  const start = (page - 1) * pageSize;
  function changeOrder(next: Sort) {
    go(1);
    setOrder(next);
  }
  function nextFromBottom() {
    go(page + 1);
    anchor.current?.focus({ preventScroll: true });
    anchor.current?.scrollIntoView({ block: "start" });
  }
  return {
    paged, rows, page, go, last, anchor, nextFromBottom, total, start, order, changeOrder,
    pending: fetchPage && lookup.isFetching,
    changed: fetchPage && lookup.data === null,
    failed: fetchPage && lookup.isError && !lookup.isFetching,
    retry: () => void lookup.refetch(),
  };
}

type Navigation = ReturnType<typeof useDealerPages>;
const number = (n: number) => n.toLocaleString("en-US");

export function PageControls({ view }: { view: Navigation }) {
  const { page, last, anchor, start, total, rows, pending, failed, go } = view;
  return <div className="find-pages" ref={anchor} tabIndex={-1} role="group" aria-label="Inventory pages">
    <span role="status">{pending ? "Loading…" : failed ? "Page unavailable" :
      number(start + 1) + "–" + number(start + rows.length) + " of " + number(total)}</span>
    <div>
      <button className="btn ghost" aria-label="Previous results page" disabled={page <= 1} onClick={() => go(page - 1)}>
        <ChevronLeft aria-hidden/>
      </button>
      <select aria-label="Results page" value={page} onChange={(e) => go(Number(e.target.value))}>
        {Array.from({ length: last }, (_, i) => <option key={i} value={i + 1}>Page {i + 1} of {last}</option>)}
      </select>
      <button className="btn ghost" aria-label="Next results page" disabled={page >= last} onClick={() => go(page + 1)}>
        <ChevronRight aria-hidden/>
      </button>
    </div>
  </div>;
}

export function NextPage({ view }: { view: Navigation }) {
  if (!view.paged || view.page >= view.last || !view.rows.length) return null;
  const count = Math.min(pageSize, view.total - view.page * pageSize);
  return <button className="btn ghost find-next" onClick={view.nextFromBottom}>
    {count === 1 ? "Show the last ad" : "Show the next " + count + " ads"}<ArrowRight aria-hidden/>
  </button>;
}
