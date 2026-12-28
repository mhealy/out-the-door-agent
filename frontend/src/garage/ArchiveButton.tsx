import { Archive } from "lucide-react";
import { useGarage } from "./workspace";

export function ArchiveButton() {
  const { plan, show } = useGarage();
  const count = plan.archive?.length;
  if (!count) return null;
  return <button className="text-btn screen-only" onClick={() => show({ kind: "archived", original: plan })}>
    <Archive/>Archived offers ({count})
  </button>;
}
