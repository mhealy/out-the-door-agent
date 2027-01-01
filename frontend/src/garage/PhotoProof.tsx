import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from "lucide-react";
import type { ScanNumber, ScanPreview } from "./scanNumbers";
import "./photoProof.css";

type Props = ScanPreview & {
  order?: boolean;
  dismiss: () => void; disabled: boolean; correct: (target: ScanNumber, value: string) => void;
};

function centerOnNumber(content: HTMLElement | null, box?: ScanNumber["box"]) {
  const frame = content?.parentElement;
  if (!content || !frame) return;
  frame.scrollTop = box ? (box.top + box.height / 2) * content.clientHeight - frame.clientHeight / 2 : 0;
  frame.scrollLeft = box ? (box.left + box.width / 2) * content.clientWidth - frame.clientWidth / 2 : 0;
}

export function PhotoProof({ file, page, numbers: all, amounts, layers, dismiss, disabled, correct, order }: Props) {
  const [filtered, filter] = useState(false);
  const prices = all.filter((item) => item.amount);
  const numbers = filtered ? prices : all;
  const [source, setSource] = useState("");
  const [zoom, setZoom] = useState(false);
  const [selected, select] = useState<number | null>(null);
  const picture = useRef<HTMLDivElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const priority = numbers.findIndex((item) => item.uncertain);
  const damaged = numbers.findIndex((item) => item.amount === "fragment");
  const firstPrice = numbers.findIndex((item) => item.amount);
  const uncertainPrice = numbers.findIndex((item) => item.amount && item.uncertain);
  const index = selected ?? [damaged, uncertainPrice, firstPrice, priority].find((i) => i >= 0) ?? 0;
  const current = numbers[index];
  const box = current?.box;

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSource(url);
    select(null);
    filter(false);
    setZoom(false);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const content = picture.current;
    if (!content) return;
    const center = () => centerOnNumber(content, box);
    const observer = new ResizeObserver(center);
    observer.observe(content);
    center();
    return () => observer.disconnect();
  }, [box, source, zoom]);

  useEffect(() => {
    const list = choices.current;
    const item = list?.children[index] as HTMLButtonElement | undefined;
    if (item && list) list.scrollLeft = item.offsetLeft + (item.offsetWidth - list.clientWidth) / 2;
  }, [index, source, filtered]);

  function inspect(next: number) {
    if (next === index && zoom) centerOnNumber(picture.current, box);
    select(next);
    setZoom(true);
  }

  const title = page ? `Check PDF page ${page}` : "Check the scan";
  return <div className="inset stack photo-proof" role="group" aria-label={title}>
    <div className="split">
      <h4>{title}</h4>
      <button type="button" className="text-btn" onClick={dismiss}><X/> Remove photo preview</button>
    </div>
    {amounts && <div className="scan-summary">
      <p><strong>{amounts.count} dollar {amounts.count === 1 ? "amount" : "amounts"} found</strong> in the original scan.</p>
      {(amounts.fragments > 0 || amounts.check.length > 0) && <p className="scan-gaps">
        {amounts.fragments > 0 && <strong>{amounts.fragments} possible {amounts.fragments === 1 ? "fragment" : "fragments"} left out of this count. </strong>}
        {amounts.check.length > 0 && <>Check for missing amounts near {new Intl.ListFormat("en").format(amounts.check)}.</>}
      </p>}
      <p className="hint">Count the amounts on the original, including credits and totals. Check every digit and condition.
        {(!amounts.count || amounts.fragments > 0 || amounts.check.length > 0) && " Enter missing lines in the text below."}</p>
    </div>}
    {page && <p className="hint">This preview shows the image layer.</p>}
    {layers && <>
      {layers.decision === "same" && <p role="status"><strong>Included once.</strong> The selectable text and image scan match.</p>}
      {layers.decision === "uncertain" && <p><strong>Check for overlap.</strong> Neither reading was added.</p>}
      <details className="disclosure">
        <summary>Compare both readings</summary>
        <p className="hint">Original readings on this device, before your edits.</p>
        <strong>Selectable text</strong>
        <blockquote className="quote-text">{layers.native}</blockquote>
        <strong>Image scan</strong>
        <blockquote className="quote-text">{layers.scan}</blockquote>
      </details>
    </>}
    <div tabIndex={0} role="region" aria-label={page ? `PDF page ${page} preview` : "Photo preview"}
      className="photo-frame">
      <div className="scan-canvas" ref={picture} style={zoom ? {
        width: `max(165%, ${box ? Math.min(2200, Math.max(900, 113 / box.width)) : 900}px)`,
      } : undefined}>
        {source && <img src={source} alt={page ? `Scanned PDF page ${page}` : order ? "Original order photo" : "Original quote photo"} />}
        {box && <span className="scan-highlight" aria-hidden style={{
          left: box.left * 100 + "%", top: box.top * 100 + "%",
          width: box.width * 100 + "%", height: box.height * 100 + "%",
        }}/>}
      </div>
    </div>
    <div className="split">
      {current && <span className="hint" aria-live="polite">Number {index + 1} of {numbers.length}</span>}
      {prices.length > 0 && prices.length < all.length && <button className="text-btn scan-filter" type="button"
        aria-pressed={filtered} onClick={() => {
          const next = (filtered ? all : prices).indexOf(current);
          select(next >= 0 ? next : null);
          filter(!filtered);
        }}>Amounts only</button>}
      <button type="button" className="text-btn" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
        {zoom ? <><ZoomOut/> Fit to width</> : <><ZoomIn/> Enlarge photo</>}
      </button>
    </div>
    {current && <>
      <div className="scan-options" role="group" aria-label="Detected numbers" ref={choices}>
        {numbers.map(({ value, uncertain }, i) => <button type="button" key={i}
          aria-pressed={i === index} aria-label={"Inspect " + (value || "blank") + (uncertain ? ", uncertain" : "")}
          className={uncertain ? "uncertain" : ""} onClick={() => inspect(i)}>
          {value || "Blank"}{uncertain && <span aria-hidden> · ?</span>}
        </button>)}
      </div>
      <div className="scan-correction">
        <button className="icon-btn" type="button" disabled={!index} aria-label="Previous number"
          onClick={() => inspect(index - 1)}><ChevronLeft/></button>
        <label className="field">Selected scan text
          <input autoComplete="off" spellCheck={false}
            disabled={disabled} value={current.value}
            onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
            onChange={(event) => {
              select(index);
              correct(current, event.target.value);
            }} />
        </label>
        <button className="icon-btn" type="button" disabled={index === numbers.length - 1} aria-label="Next number"
          onClick={() => inspect(index + 1)}><ChevronRight/></button>
      </div>
    </>}
    {(!page || current) && <p className="hint">{!page && "Photo stays on this device. "}
      {current && <>
        {current.uncertain && <strong>Double-check this reading. </strong>}
        Choose a number to zoom in and edit it below the photo.
        {priority >= 0 && " A question mark flags an uncertain reading."} Editing the full text clears these links.
      </>}
    </p>}
  </div>;
}
