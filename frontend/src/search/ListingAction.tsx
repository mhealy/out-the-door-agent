import { ArrowRight, ExternalLink } from "lucide-react";
import type { Ad, Candidate, Report } from "./api";
import { adLabel } from "./facts";

export function canReview(row: Candidate, report: Report) {
  return row.reviewable && report.status === "ok" && (report.source === "sample" || report.can_save);
}

export function DealerLink({ ad, compact }: { ad: Ad; compact?: boolean }) {
  return ad.url && <a className="text-btn" href={ad.url} target="_blank" rel="noreferrer noopener"
    aria-label={compact ? "View ad for " + adLabel(ad) + " in a new tab" : undefined}>
    {compact ? "View ad" : "Open listing"}<ExternalLink aria-hidden/>
  </a>;
}

// A comparison can include cars from an earlier page or from another tab.
// Always open the selected ad through the same recheck as its listing card.
export function ListingAction({ row, report, review, compact }: {
  row: Candidate; report: Report; review: () => void; compact?: boolean;
}) {
  const { ad } = row;
  if (ad.availability === "sold" || ad.availability === "removed") return null;
  if (!canReview(row, report)) return <DealerLink ad={ad} compact={compact}/>;
  return <button type="button" className={"btn " + (!compact && row.group === "match" ? "primary" : "tinted")}
    aria-label={compact ? "Review " + adLabel(ad) : undefined} onClick={review}>
    {compact ? "Review" : "Review car"}<ArrowRight aria-hidden/>
  </button>;
}
