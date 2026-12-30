import { useLayoutEffect, useRef, useState } from "react";

// A long message has its own scroll area. Let Tab reach it even when it
// starts in a closed <details>, without adding stops for short messages.
export function MailText({ children, label }: { children: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    if (typeof ResizeObserver === "undefined") {
      setLong(true);
      return;
    }
    const check = () => setLong(box.scrollHeight > box.clientHeight || box.scrollWidth > box.clientWidth);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(box);
    return () => observer.disconnect();
  }, [children]);
  return <div className="mail-letter" ref={ref} tabIndex={long ? 0 : undefined}
    role="region" aria-label={label}>{children}</div>;
}
