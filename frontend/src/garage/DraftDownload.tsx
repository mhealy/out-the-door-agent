import { Download } from "lucide-react";
import { draftEmail } from "./incoming";
import { download } from "./library";

export function DraftDownload({ body, disabled }: { body: string; disabled?: boolean }) {
  return <div>
    <button className="text-btn" disabled={disabled} type="button"
      onClick={() => download(draftEmail(body), "outthedoor-draft.eml", "message/rfc822")}>
      <Download/>Download email draft
    </button>
    <p className="hint">An .eml file with no recipient. Some mail apps open it as a message you can forward.</p>
  </div>;
}
