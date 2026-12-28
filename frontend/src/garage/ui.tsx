import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { BadgeCheck, Building2, Check, CircleAlert, Copy, LoaderCircle, X } from "lucide-react";

import type { Check as OfferCheck } from "./api";
import type { Listing } from "./model";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2,
});
const exact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function money(value: string | number | null | undefined, cents = false) {
  if (value == null || value === "" || !Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  return (cents || !Number.isInteger(number) ? exact : usd).format(number);
}
export function dateText(value: string) {
  const date = new Date(value.length === 10 ? value + "T12:00:00" : value);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function dateTimeText(value: string) {
  return dateText(value) + " · " + new Date(value).toLocaleTimeString("en-US", {
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });
}

export function Status({ check }: { check: OfferCheck }) {
  const labels = {
    listing: "Listing only", conditional: "Conditional", incomplete: "Needs review",
    mismatch: "Check figures", expired: "Expired", ready: "Reviewed",
  };
  const Icon = check.status === "ready" ? BadgeCheck : check.status === "listing" ? Building2 : CircleAlert;
  return <span className={`status status-${check.status}`}>
    <Icon size={14} aria-hidden />{check.issues[0]?.code === "duplicate" ? "Check versions" : labels[check.status]}
  </span>;
}

export function DealerMark({ listing }: { listing: Listing }) {
  const initials = listing.dealer.split(/\s+/).slice(0, 2).map((word) => word[0]).join("");
  const theme = Array.from(listing.dealer).reduce((hash, letter) => (hash * 37 + letter.charCodeAt(0)) >>> 0, 1) % 6;
  return <div className={`dealer-mark mark-${theme}`} aria-hidden>
    {initials.toUpperCase()}
  </div>;
}

// React Router supports one blocker. Keep it above Activity and Suspense
// so restoring a hidden worksheet can't leave a stale blocker behind.
// Native dialogs close on layout cleanup. Only the open dialog gets Back,
// with the same busy and unsaved-work handling as Escape.
export function useModalNavigation() {
  const target = useRef<HTMLDialogElement | null>(null);
  const blocker = useBlocker(({ historyAction }) => {
    if (historyAction !== "POP") return false;
    target.current = document.querySelector<HTMLDialogElement>("dialog.modal[open]");
    return !!target.current;
  });
  useEffect(() => {
    if (blocker.state !== "blocked" || !target.current) return;
    const dialog = target.current;
    target.current = null;
    blocker.reset();
    if (dialog.open) dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
  }, [blocker]);
}

export function Modal({ title, eyebrow, onClose, onBack = onClose, children, wide = false, busy = false, dirty = false }: {
  title: string; eyebrow?: string; onClose: () => void; onBack?: () => void;
  children: ReactNode; wide?: boolean; busy?: boolean; dirty?: boolean;
}) {
  useEffect(() => {
    if (!dirty && !busy) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty, busy]);

  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Close while the node is still attached. Native dialog focus restoration
  // no longer runs if cleanup waits for a passive effect after removal.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className={`modal${wide ? " wide" : ""}`} aria-labelledby={id}
    onCancel={(event) => { event.preventDefault(); if (!busy) onBack(); }}
    onClick={(event) => {
      if (event.target !== ref.current || busy) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}>
    <header className="modal-head">
      <div>{eyebrow && <p className="kicker">{eyebrow}</p>}<h2 id={id}>{title}</h2></div>
      <button type="button" disabled={busy} className="icon-btn" aria-label="Close" onClick={onClose}><X /></button>
    </header>
    {children}
  </dialog>;
}

export function MoneyField({ label, value, onChange, placeholder = "Not stated", required = false,
  positive = false, disabled = false, autoFocus = false }: {
  label: string; value: string | null; onChange: (value: string) => void;
  placeholder?: string; required?: boolean; positive?: boolean; disabled?: boolean; autoFocus?: boolean;
}) {
  return <label className="field"><span>{label}</span>
    <span className="money-field"><span aria-hidden>$</span>
      <input aria-label={label} autoFocus={autoFocus} disabled={disabled} value={value ?? ""} inputMode="decimal"
        placeholder={placeholder} pattern={positive ? "(?=.*[1-9])[0-9]{1,8}(\\.[0-9]{1,2})?" : "[0-9]{1,8}(\\.[0-9]{1,2})?"}
        required={required}
        title={positive ? "Enter a positive dollar amount with up to two decimal places" : "Enter a dollar amount with up to two decimal places"}
        onChange={(event) => {
          const text = event.target.value.replace(/^\s*\$\s*/, "").trim();
          onChange(/^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(text) ? text.replaceAll(",", "") : text);
        }} />
    </span>
  </label>;
}

export function Alert({ children }: { children: ReactNode }) {
  return <p role="alert" className="alert"><CircleAlert size={18} aria-hidden/>{children}</p>;
}

export function Pending({ children = "Loading purchase…" }: { children?: ReactNode }) {
  return <div role="status" className="pending"><LoaderCircle className="spin" aria-hidden/>{children}</div>;
}

export function CopyButton({ value, label, className = "btn primary" }: {
  value: string; label: string; className?: string;
}) {
  const [feedback, setFeedback] = useState<"copied" | "manual" | null>(null);
  useEffect(() => { setFeedback(null); }, [value]);
  useEffect(() => {
    if (feedback !== "copied") return;
    const timer = setTimeout(() => setFeedback(null), 2400);
    return () => clearTimeout(timer);
  }, [feedback]);
  return <>
    <button type="button" className={className} onClick={async () => {
      try { await navigator.clipboard.writeText(value); setFeedback("copied"); }
      catch { setFeedback("manual"); }
    }} aria-live="polite">
      {feedback === "copied" ? <><Check />Copied</> : <><Copy />{label}</>}
    </button>
    {feedback === "manual" && <div className="copy-fallback">
      <label className="field">Select and copy the text<textarea value={value} readOnly
        onFocus={(e) => e.target.select()} autoFocus /></label>
    </div>}
  </>;
}
