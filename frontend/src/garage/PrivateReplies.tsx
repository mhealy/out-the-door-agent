import { ChevronDown, Trash2 } from "lucide-react";
import type { RecordedReply } from "./model";
import { dateTimeText } from "./ui";

const labels = {
  note: "Private note", confirmed: "Terms confirmed", withdrawn: "Price withdrawn", sold: "Vehicle sold",
};

export function PrivateReplies({ replies, remove, pending }: {
  replies?: RecordedReply[]; remove?: (id: string) => void; pending?: boolean;
}) {
  if (!replies?.length) return null;
  return <details className="disclosure screen-only">
    <summary>Private replies ({replies.length}) <ChevronDown size={16}/></summary>
    <div className="stack">
      {replies.map((reply) => <article className="stack" key={reply.id}>
        <h4>{labels[reply.kind]} · Recorded {dateTimeText(reply.at)}</h4>
        <p className="hint">{[reply.dealer, reply.vehicle, reply.reference].filter(Boolean).join(" · ")}</p>
        {reply.note && <p className="quote-text">{reply.note}</p>}
        {remove && <button className="text-btn" disabled={pending} onClick={() => remove(reply.id)}>
          <Trash2/>Delete private reply
        </button>}
      </article>)}
    </div>
  </details>;
}
