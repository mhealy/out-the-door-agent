import { CircleAlert } from "lucide-react";

import { beforeDelivery, deliveryFinding, type DeliveryConcern } from "./deliveryTerms";

export function DeliveryNotice({ kind, excerpt }: { kind: DeliveryConcern; excerpt?: string }) {
  return <div role="group" aria-label="Delivery terms" className="delivery-notice">
    <strong><CircleAlert size={18}/>Check delivery terms</strong>
    <p>{deliveryFinding(kind).detail}</p>
    {excerpt && <blockquote dir="auto">{excerpt}</blockquote>}
    <p>{beforeDelivery}</p>
  </div>;
}
