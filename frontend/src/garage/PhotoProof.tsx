import { useEffect, useState } from "react";
import { X } from "lucide-react";

export function PhotoProof({ file, dismiss }: { file: File; dismiss: () => void }) {
  const [source, setSource] = useState("");
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSource(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <div className="inset stack photo-proof">
    <div className="split">
      <h4>Check the scan</h4>
      <button type="button" className="text-btn" onClick={dismiss}><X/> Remove photo preview</button>
    </div>
    <p className="hint">Photo stays on this device. Check every digit and condition against the original. Correct or redact the text below before using it.</p>
    <div tabIndex={0} role="region" aria-label="Photo preview" className={zoom ? "photo-frame zoom" : "photo-frame"}>
      {source && <img src={source} alt="Original quote photo" />}
    </div>
    <button type="button" className="text-btn" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
      {zoom ? "Fit to width" : "Enlarge photo"}
    </button>
  </div>;
}
