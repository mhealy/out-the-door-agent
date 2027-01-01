import { differingPositions, referenceKey } from "./vehicleReference";
import "./referenceMismatch.css";

export function ReferenceMismatch({ quoted, supplied, inbox = false }: { quoted: string; supplied: string; inbox?: boolean }) {
  const changed = differingPositions(quoted, supplied);
  const position = changed.length === 1 ? "Position " + changed[0] + " differs."
    : changed.length > 1 ? "Positions " + changed.join(", ") + " differ."
    : "Check the length. Compare VIN to VIN or stock number to stock number.";
  function marked(value: string) {
    return Array.from(referenceKey(value), (character, i) =>
      changed.includes(i + 1) ? <mark key={i}>{character}</mark> : character);
  }
  return <div className="id-check" role="group" aria-label={inbox ? "VIN comparison" : "Vehicle ID comparison"}>
    <strong>{inbox ? "Check the highlighted characters" : "Vehicle ID differs. Confirm the exact car."}</strong>
    <dl>
      <div><dt>{inbox ? "Saved" : "Quote"}</dt><dd>{marked(quoted)}</dd></div>
      <div><dt>{inbox ? "Reply" : "Order"}</dt><dd>{marked(supplied)}</dd></div>
    </dl>
    <p>{position}</p>
  </div>;
}
