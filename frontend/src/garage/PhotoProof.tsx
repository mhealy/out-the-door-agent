import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { ScanPreview } from "./scan";

export function PhotoProof({ file, page, dismiss }: ScanPreview & { dismiss: () => void }) {
  const [source, setSource] = useState("");
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSource(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <div className="inset stack photo-proof">
    <div className="split">
      <h4>{page ? `Check PDF page ${page}` : "Check the scan"}</h4>
      <button type="button" className="text-btn" onClick={dismiss}><X/> Remove photo preview</button>
    </div>
    <p className="hint">{page ? "This preview shows the image layer. Selectable text is kept separately." :
      "Photo stays on this device."} Check every digit and condition against the original. Correct or redact the text below before using it.</p>
    <div tabIndex={0} role="region" aria-label={page ? `PDF page ${page} preview` : "Photo preview"}
      className={zoom ? "photo-frame zoom" : "photo-frame"}>
      {source && <img src={source} alt={page ? `Scanned PDF page ${page}` : "Original quote photo"} />}
    </div>
    <button type="button" className="text-btn" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
      {zoom ? "Fit to width" : "Enlarge photo"}
    </button>
  </div>;
}
