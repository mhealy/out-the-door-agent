import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import { wording, type Passage } from "./wording";

type Texts = { earlier: string; later: string; incoming?: boolean };

function TextPane({ title, parts, current }: { title: string; parts: Passage[]; current: number }) {
  const pane = useRef<HTMLQuoteElement>(null);
  useEffect(() => {
    const box = pane.current;
    const word = box?.querySelector("mark.active, .wording-gap");
    if (!box || !word) return;
    const bounds = word.getBoundingClientRect();
    box.scrollTop += bounds.top - box.getBoundingClientRect().top - (box.clientHeight - bounds.height) / 2;
  }, [parts, current]);

  return <div>
    <h4>{title}</h4>
    <blockquote ref={pane} tabIndex={0} aria-label={title}>
      {parts.some((part) => part.text) ? parts.map(({ text, change, gap }, i) => change
        ? <mark key={i} className={change === current ? "active" : undefined}>{text}</mark>
        : gap === current ? <span key={i} aria-hidden className="wording-gap"/> : text) : "No dealer text attached."}
    </blockquote>
  </div>;
}

function WordingChanges({ earlier, later, incoming }: Texts) {
  const [current, setCurrent] = useState(1);
  const { before, after, count } = useMemo(() => wording(earlier, later), [earlier, later]);
  const active = (parts: Passage[]) => parts.some((item) => item.change === current);
  return <div className="stack">
    {count ? <div className="wording-steps">
      <button type="button" className="icon-btn" aria-label="Previous wording change"
        disabled={current === 1} onClick={() => setCurrent(current - 1)}><ChevronLeft/></button>
      <span role="status">Change {current} of {count}
        {!active(before) ? " · Added" : !active(after) ? " · Removed" : ""}
      </span>
      <button type="button" className="icon-btn" aria-label="Next wording change"
        disabled={current === count} onClick={() => setCurrent(current + 1)}><ChevronRight/></button>
    </div> : <p className="hint">Too many edits to align. Read both originals below.</p>}
    <div className="wording-pair">
      <TextPane title={incoming ? "Saved text" : "Earlier text"} current={current} parts={before}/>
      <TextPane title={incoming ? "Incoming text" : "Later text"} current={current} parts={after}/>
    </div>
  </div>;
}

export function RevisionWording(props: Texts) {
  const [open, setOpen] = useState(false);
  return <details className="disclosure revision-wording" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Compare dealer wording <ChevronDown size={16}/></summary>
    {open && <WordingChanges {...props}/>}
  </details>;
}
