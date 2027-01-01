import { queryOptions, useQueries } from "@tanstack/react-query";
import type { Plan } from "../garage/model";
import { useCalendarDay } from "../garage/useCalendarDay";
import { filesPending } from "./fileSections";
import { versionsPending } from "./versions";
import { decide, inspectCurrent } from "./review";
import type { Thread } from "./schema";
import { mailbox, matchingCar, pending } from "./workflow";

// One ephemeral rule-based reading per current reply. The list and detail
// share the same request. Held mail and AI never enter this batch.
export function readingQuery(plan: Plan, thread: Thread, day: string, isolated = false) {
  const mail = pending(thread);
  return queryOptions({
    queryKey: ["shopping-reading", plan.id, thread.listingId, mail?.id, mail?.versionsCheckedAt, mail?.fileReview?.at,
      thread.outgoing[0]?.id, thread.outgoing[0]?.status, isolated, day],
    queryFn: ({ signal }) => inspectCurrent(plan, thread, mail!, signal, isolated),
    enabled: !!mail && !versionsPending(mail) && !filesPending(mail) && !thread.withdrawn && !!matchingCar(plan, thread),
    gcTime: 0, staleTime: Infinity, retry: false,
  });
}

export function useReadings(plan: Plan) {
  const day = useCalendarDay("utc");
  const { threads } = mailbox(plan);
  const results = useQueries({ queries: threads.map((thread) => readingQuery(plan, thread, day)) });
  return results.map(({ data, error, isFetching }, index) => {
    const thread = threads[index];
    const decision = data && decide(plan, thread, data);
    return { decision, reading: data, error, loading: isFetching };
  });
}
