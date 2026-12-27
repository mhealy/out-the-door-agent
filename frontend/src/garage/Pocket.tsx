import { useEffect, useState } from "react";
import { ChevronDown, Download, FileText, Smartphone } from "lucide-react";
import { pocketText, quoteCard, type PocketCard } from "./pocket";
import { pocketImage } from "./pocketImage";
import { Modal } from "./ui";
import type { Sheet } from "./visit";
import "./pocket.css";

// The parent keys the preview on what is visible in the snapshot.
// Avoid redrawing or revoking the URL while editing unrelated order lines.
function Card({ card: initial }: { card: PocketCard }) {
  const [card] = useState(initial);
  const text = pocketText(card);
  const [links, publish] = useState<{ text: string; png?: string | null }>();
  useEffect(() => {
    const txt = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    let png: string | undefined;
    let closed = false;
    publish({ text: txt });
    void pocketImage(card).then((image) => {
      if (closed) return;
      png = URL.createObjectURL(image);
      publish({ text: txt, png });
    }).catch(() => { if (!closed) publish({ text: txt, png: null }); });
    return () => {
      closed = true;
      URL.revokeObjectURL(txt);
      if (png) URL.revokeObjectURL(png);
    };
  }, [card, text]);

  const file = `outthedoor-${card.kind}-${card.asOf}`;
  return <div className="pocket stack">
    <p>{card.kind === "quote"
      ? "Save the original quote with the vehicle and item details shown below. Your budget, notes and order entries stay out."
      : "Save a checklist for the dealer. It leaves out prices, vehicle IDs and the original message."}</p>
    <div className="button-line">
      {links?.png && <a className="btn primary" href={links.png} download={file + ".png"}><Download/>Save image</a>}
      {links && <a className="btn ghost" href={links.text} download={file + ".txt"}><FileText/>Save text</a>}
    </div>
    <p className="hint" role="status">{links?.png === null
      ? "This browser couldn’t create an image. You can still save the text."
      : links?.png ? "You can also press and hold the image to save it. This dated copy won’t update." : "Preparing the image on this device…"}</p>
    {links?.png && <img src={links.png} alt="" className="pocket-image"/>}
    <details className="disclosure">
      <summary>Read card as text<ChevronDown size={15}/></summary>
      <p className="quote-text">{text}</p>
    </details>
  </div>;
}

export function PocketDisclosure({ card }: { card: PocketCard }) {
  const [open, change] = useState(false);
  return <details className="disclosure screen-only" onToggle={(event) => change(event.currentTarget.open)}>
    <summary><span><Smartphone size={17}/>{card.kind === "quote" ? "Save this quote for later" : "Save questions for later"}</span><ChevronDown size={16}/></summary>
    {open && <Card key={pocketText(card)} card={card}/>}
  </details>;
}

export function PocketButton({ sheet }: { sheet: Sheet }) {
  const [open, show] = useState(false);
  const card = quoteCard(sheet);
  return <>
    <button type="button" className="btn tinted" onClick={() => show(true)}><Smartphone/>Save to phone</button>
    {open && <Modal title="Save to phone" eyebrow="Dealer visit · Offline copy" onClose={() => show(false)}>
      <div className="modal-body">
        <Card key={pocketText(card)} card={card}/>
      </div>
    </Modal>}
  </>;
}
