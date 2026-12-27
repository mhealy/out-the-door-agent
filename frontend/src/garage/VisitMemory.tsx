import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { exampleId, type Plan } from "./model";
import type { Visit } from "./visitSession";

// Deliberately outside the router's per-page suspense boundary. No part of
// these temporary inputs enters URL state, a saved plan or a query key.
const Context = createContext<[Visit[], Dispatch<SetStateAction<Visit[]>>] | null>(null);

export function VisitMemory({ plans, children }: { plans?: Plan[]; children: ReactNode }) {
  const state = useState<Visit[]>([]);
  const [visits, update] = state;
  const dirty = visits.length > 0;
  useEffect(() => {
    if (!plans || !dirty) return;
    update((current) => {
      const kept = current.filter((visit) => visit.plan === exampleId ||
        plans.some((plan) => plan.id === visit.plan && plan.listings.some((item) => item.offer.id === visit.offer)));
      return kept.length === current.length ? current : kept;
    });
  }, [plans, dirty]);
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  return <Context.Provider value={state}>{children}</Context.Provider>;
}

export function useVisits() {
  const value = useContext(Context);
  if (!value) throw new Error("Visit memory is missing.");
  return value;
}
