import { useState } from "react";
import { ArrowRight, Download, FileCheck, MailCheck } from "lucide-react";
import { download } from "../garage/library";
import { dateText, dateTimeText, Modal } from "../garage/ui";
import { type Brief, rowTitles, savedBrief } from "./brief";

type Props = {
  brief: Brief; close: () => void; visit: (id: string) => void;
  held: () => void; checking: boolean; reviewPrice: (id: string) => void;
};

export function DealerBrief({ brief, close, visit, held, checking, reviewPrice }: Props) {
  const [downloaded, setDownloaded] = useState(false);
  const { rows, decisions } = brief;
  const takeCopy = () => {
    const now = new Date().toISOString();
    download(savedBrief(brief, now), "outthedoor-brief-" + now.slice(0, 10) + ".html", "text/html");
    setDownloaded(true);
  };
  return <Modal title="Shopping brief" eyebrow={(brief.practice ? "Practice · " : "") +
      rows.length + (rows.length === 1 ? " vehicle" : " vehicles") + " · " + decisions + " to review"}
    onClose={close} wide>
    <div className="modal-body stack mail-digest">
      <div className="digest-head">
        <span className="mail-eyebrow"><FileCheck size={16}/>Cash comparison</span>
        <h3>{checking ? "Checking current prices…" : brief.headline}</h3>
        <p>{brief.caption}</p>
      </div>
      {brief.checkedAt && <p className="hint">Mailbox checked {dateTimeText(brief.checkedAt)}.
        {brief.more && " Check the remaining mail before relying on prices."}</p>}
      {!!brief.held && <button className="btn tinted" onClick={held}>
        <MailCheck size={17}/>Review held mail ({brief.held})
      </button>}
      <div className="digest-list">
        {rows.map((row) => <button className={"digest-entry " + row.focus} key={(row.garage ? "garage-" : "mail-") + row.id}
          onClick={() => { close(); if (row.garage) reviewPrice(row.id); else visit(row.id); }}>
          <span className="digest-name"><b>{row.dealer}</b><small>{row.vehicle} · {row.reference}</small></span>
          <span className="digest-action">{rowTitles(row).map((title) => <b key={title}>{title}</b>)}
            <small>{row.detail}{row.through && " Valid through " + dateText(row.through) + "."}</small>
            {row.date && <small>{row.date} · Check expiry</small>}
            {row.garage && <small className="digest-source">View garage quote</small>}</span>
          <ArrowRight size={17} aria-hidden/>
        </button>)}
      </div>
      <p className="hint">The offline copy includes ranked garage quotes, dealer and vehicle names, stock numbers or VINs, prices, dates and these decisions.
        It omits conversations, email addresses and your budget. Keep it private. Later changes won’t appear in the file.</p>
      {downloaded && <p className="hint" role="status">Look in Downloads for the small HTML file. Open it in a browser.</p>}
    </div>
    <footer className="modal-actions">
      <button className="btn ghost" onClick={close}>Back to inbox</button>
      <button className="btn primary" disabled={checking} onClick={takeCopy}><Download/>Save offline brief</button>
    </footer>
  </Modal>;
}
