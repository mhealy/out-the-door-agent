import { useEffect, useState } from "react";
import { dayHere } from "./contact";

type Zone = "local" | "utc";

function currentDay(zone: Zone, now: Date) {
  return zone === "local" ? dayHere(now) : now.toISOString().slice(0, 10);
}

// Wake at the next calendar boundary, not 24 hours later. A sleeping tab
// may miss the timer or resume in a different time zone.
export function useCalendarDay(zone: Zone) {
  const [day, setDay] = useState(() => currentDay(zone, new Date()));
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      const now = new Date();
      setDay(currentDay(zone, now));
      const next = new Date(now);
      if (zone === "utc") next.setUTCHours(24, 0, 0, 10);
      else next.setHours(24, 0, 0, 10);
      timer = window.setTimeout(refresh, next.getTime() - now.getTime());
    }
    refresh();
    window.addEventListener("pageshow", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [zone]);
  return day;
}
