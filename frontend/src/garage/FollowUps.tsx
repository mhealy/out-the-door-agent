import { CalendarClock, ChevronRight, FilePenLine, MessageSquareReply } from "lucide-react";
import { collectFollowUps, currentDraft, currentRequest } from "./contact";
import { offerName } from "./discovery";
import { useCalendarDay } from "./useCalendarDay";
import { dateText, money } from "./ui";
import { eligibleTotal, useGarage } from "./workspace";

const labels = { overdue: "Overdue", today: "Due today", waiting: "Waiting", draft: "Draft saved" };

export function FollowUps() {
  const { plan, entries, show } = useGarage();
  const today = useCalendarDay("local");
  const rows = collectFollowUps(entries, today);
  if (!rows.length) return null;
  return <section aria-labelledby="followups-title" className="card followups">
    <div className="card-heading">
      <h2 id="followups-title" tabIndex={-1}>Follow-ups</h2>
      <span className="hint">Only in your garage</span>
    </div>
    <ul>{rows.map(({ item, kind }) => {
      const open = currentRequest(item);
      const draft = currentDraft(item, eligibleTotal(item.check));
      const stale = item.draft && !draft;
      const Icon = kind === "draft" ? FilePenLine : kind === "waiting" ? MessageSquareReply : CalendarClock;
      const meta = open ? [open.target ? `Asked for ${money(open.target, true)}` : null,
        "Follow up " + dateText(open.due)] : [item.vehicle];
      return <li key={item.offer.id}>
        <button className="followup-main" onClick={() => show({ kind: "details", entry: item, original: plan })}>
          <span className={`step-icon follow-${kind}`}><Icon/></span>
          <span><strong>{offerName(item, entries)}</strong>
            <span className="hint">{meta.filter(Boolean).join(" · ")}</span>
          </span>
          <span className={`follow-status follow-${kind}`}>{stale && kind === "draft" ? "Old draft" : labels[kind]}</span>
          <ChevronRight size={16}/>
        </button>
        <div className="followup-actions">
          {draft && <button className="text-btn" onClick={() => show({ kind: "draft", entry: item, original: plan })}>
            Resume draft<span className="sr-only"> for {offerName(item, entries)}</span>
          </button>}
          {open && <button className="text-btn" onClick={() => show({
            kind: "offer", listing: item, original: plan, revision: !!item.offer.quote, quote: true, reply: true,
          })}>Enter reply<span className="sr-only"> from {offerName(item, entries)}</span></button>}
        </div>
      </li>;
    })}</ul>
  </section>;
}
