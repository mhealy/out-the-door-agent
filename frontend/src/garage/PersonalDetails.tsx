import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ShieldCheck } from "lucide-react";
import { findDetails, removeDetails, type Detail } from "./privacy";
import { Alert } from "./ui";

type Props = { text: string; disabled: boolean; onApply: (text: string) => void };

function label({ type, value }: Detail) {
  if (type === "Email") return value;
  if (type === "Phone") return "Phone · " + value;
  return "Social Security number ending in " + value.slice(-4);
}

function Choices({ hits, text, disabled, onApply }: Props & { hits: Detail[] }) {
  const [keep, setKeep] = useState<number[]>([]);
  const [error, setError] = useState("");
  const selected = hits.filter((hit) => !keep.includes(hit.start));
  function apply() {
    try {
      onApply(removeDetails(text, selected));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Edit the dealer text manually.");
    }
  }
  return <div className="stack">
    <p className="hint">Choose what to remove from the text. Check names, addresses and any missed details yourself.</p>
    {hits.length <= 60 ? <div className="privacy-options">
      {hits.map((detail) => <label key={detail.start}>
        <input type="checkbox" checked={!keep.includes(detail.start)} disabled={disabled}
          onChange={(event) => setKeep(event.target.checked
            ? keep.filter((position) => position !== detail.start) : [...keep, detail.start])}/>
        <span>{label(detail)}</span>
      </label>)}
    </div> : <p>Too many matches to list. Review the text manually or use a shorter excerpt.</p>}
    {error && <Alert>{error}</Alert>}
    {hits.length <= 60 && <div className="button-line">
      <button className="btn tinted" type="button" disabled={disabled || !selected.length} onClick={apply}>
        Remove {selected.length} selected
      </button>
      <button type="button" className="text-btn" disabled={disabled}
        onClick={() => setKeep(selected.length === hits.length ? hits.map((v) => v.start) : [])}>
        {selected.length === hits.length ? "Select none" : "Select all"}
      </button>
    </div>}
  </div>;
}

export function PersonalDetails({ text, disabled, onApply }: Props) {
  const hits = useMemo(() => findDetails(text), [text]);
  const control = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (control.current) control.current.open = false;
    setOpen(false);
  }, [text]);
  if (!hits.length) return null;
  return <section aria-label="Personal details" className="privacy-review">
    <details className="disclosure" ref={control} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary><span><ShieldCheck size={18}/>Review {hits.length} possible personal {hits.length === 1 ? "detail" : "details"}</span>
        <ChevronDown size={16}/></summary>
      {open && <Choices hits={hits} text={text} disabled={disabled} onApply={onApply}/>}
    </details>
  </section>;
}
