import { useEffect, useState } from "react";

export function useNarrowScreen(maxWidth: number) {
  const query = `(max-width: ${maxWidth}px)`;
  const [narrow, setNarrow] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const width = window.matchMedia?.(query);
    const print = window.matchMedia?.("print");
    const refresh = () => {
      // Paper width can differ from the screen. Keep the buyer's selected
      // phone pair or desktop columns for the entire print operation.
      if (width && !print?.matches) setNarrow(width.matches);
    };
    refresh();
    width?.addEventListener("change", refresh);
    print?.addEventListener("change", refresh);
    return () => {
      width?.removeEventListener("change", refresh);
      print?.removeEventListener("change", refresh);
    };
  }, [query]);
  return narrow;
}
