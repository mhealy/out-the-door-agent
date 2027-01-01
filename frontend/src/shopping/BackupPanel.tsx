import { useRef, useState } from "react";
import { Download, FileCheck2, ShieldCheck } from "lucide-react";
import { backup, download } from "../garage/library";
import type { Plan } from "../garage/model";
import { Alert, dateTimeText, Modal } from "../garage/ui";
import { checkBackup, lastCheck } from "./backupCheck";

const problems = {
  other: "This file belongs to a different purchase. Choose the backup for this inbox.",
  older: "This is an older version. Download a fresh copy to keep the latest messages and changes.",
  different: "This file differs from the current purchase. Try a fresh, unedited download.",
  invalid: "Choose a purchase JSON file up to 50 MB. An offline brief is a separate HTML file.",
  stale: "The saved purchase changed. Reload the inbox before checking a file.",
  failed: "Unable to check this file against browser storage. Keep the file and try again.",
};

export function BackupPanel({ plan, disabled }: { plan: Plan; disabled: boolean }) {
  const [open, show] = useState(false);
  const [busy, checking] = useState(false);
  const [message, report] = useState("");
  const [error, warn] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const known = lastCheck(plan);
  const last = known && (known.current ? "File matched this purchase" : "Changed since the file check") +
    " · " + dateTimeText(known.at);

  function saveCopy() {
    report("");
    warn("");
    try {
      download(backup(plan), "outthedoor-" + plan.updated.slice(0, 10) + "-" + plan.id.slice(0, 8) + ".json", "application/json");
      report("Check your downloads. Select the saved file below to make sure it matches.");
    } catch {
      warn("Couldn’t start a backup. Keep this tab open and check browser storage.");
    }
  }

  async function verify(file: File) {
    checking(true);
    warn("");
    report("");
    try {
      const result = await checkBackup(plan, file);
      if (result === "match") report("File matched this purchase. Keep it in a private place.");
      else if (result === "temporary") report("File matched this purchase. This browser can’t remember the check.");
      else warn(problems[result]);
    } catch {
      warn(problems.failed);
    } finally {
      checking(false);
    }
  }

  return <div className="mail-backup">
    <div className="mail-privacy"><ShieldCheck size={17}/><span>
      {last ? <><strong>{last}</strong><br/></> : "Mail is saved in this browser. "}
      Purchase backups include messages and addresses. Keep them private.
    </span></div>
    <button className="text-btn" disabled={disabled} onClick={() => { report(""); warn(""); show(true); }}>
      <Download/>Back up purchase
    </button>
    {open && <Modal title="Private purchase backup" eyebrow={plan.name} onClose={() => show(false)} busy={busy}>
      <div className="modal-body stack">
        <p>Save a JSON copy before clearing site data or switching devices. It includes messages, addresses, drafts,
          prices and private notes. It leaves out attachment files and mailbox keys.</p>
        {plan.shopping?.cleared && <p className="hint">Private codes for cleared mail can match guessed addresses. Keep this file private.</p>}
        {(plan.shopping?.mode === "connected" || plan.shopping?.mode === "copy") && <p className="mail-warning">
          A copy restores mail history only. Keep the original browser to use the connected mailbox.
        </p>}
        <div><button className="btn primary" disabled={busy || disabled} onClick={saveCopy}>
          <Download/>Download private backup
        </button></div>
        <section className="inset stack">
          <h3>Check a saved file</h3>
          <p>Compare it with this purchase on this device. This won’t upload, import or replace anything.</p>
          <input ref={picker} type="file" hidden accept=".json,application/json" onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void verify(file);
          }}/>
          <div><button className="btn ghost" disabled={busy || disabled} onClick={() => picker.current?.click()}>
            <FileCheck2/>{busy ? "Checking…" : "Check downloaded file"}
          </button></div>
          {message && <p role="status">{message}</p>}
          {error && <Alert>{error}</Alert>}
          {last && !message && !error && <p className="hint">{last}</p>}
        </section>
        <p className="hint">To open a separate copy, go to My garage and choose Import backup.</p>
      </div>
      <footer className="modal-actions"><button className="btn ghost" disabled={busy} onClick={() => show(false)}>Done</button></footer>
    </Modal>}
  </div>;
}
