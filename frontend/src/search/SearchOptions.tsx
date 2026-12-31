import { useState } from "react";
import { Bookmark, ChevronRight, ClipboardList, FolderOpen, Globe, Route, Trash2 } from "lucide-react";
import { Alert, Modal } from "../garage/ui";
import type { Search, Source, Sources } from "./api";
import { choicesLabel, searchSummary, sourceName } from "./filters";
import { readSaved, removeSearch, saveSearch, type SavedSearch } from "./saved";

export function SourcePicker({ sources, choose, manual, close }: {
  sources: Sources; choose: (source: Source) => void; manual: () => void; close: () => void;
}) {
  return <Modal title="Where to search" onClose={close}>
    <div className="modal-body stack">
      <p>No dealership is contacted and no location permission is needed.</p>
      <div className="find-sources">
        {(["dealer", "autodev", "sample"] as const).map((key) => {
          const connected = key === "sample" || sources[key];
          const Icon = { sample: Route, dealer: FolderOpen, autodev: Globe }[key];
          const summary = key === "sample" ? "Try 15 fictional listings near Houston and compare example replies." :
            key === "dealer" ? sources.dealer ? "Check a participating dealer’s file. " +
              (sources.dealer_save ? "Reviewed listings can be saved." : "Viewing only.") :
              "A private server can read an authorized CSV. Saving requires separate permission." :
              sources.autodev ? "Search US retail ads by ZIP. Viewing only. Each search uses the server’s plan." :
                "A private server can connect to Auto.dev with a provider key and a usage cap.";
          const contents = <><Icon aria-hidden/><span><strong>{sourceName[key]}</strong>
            {!connected && <span className="find-off">Off</span>}<span className="hint">{summary}</span></span>
            {connected && <ChevronRight size={18} aria-hidden/>}</>;
          return connected ? <button key={key} className="find-option" onClick={() => choose(key)}>{contents}</button>
            : <div key={key} className="find-option">{contents}</div>;
        })}
      </div>
      <button className="btn tinted" onClick={manual}><ClipboardList/>Check your own listing</button>
    </div>
  </Modal>;
}

type StoreProps = { close: () => void; open: (value: Search) => void; current?: Search; onSave: (name: string) => void };

export function SearchLibrary({ current, close, open, onSave }: StoreProps) {
  const [saved, change] = useState<SavedSearch[] | null>(() => {
    try { return readSaved(); } catch { return null; }
  });
  const [message, warn] = useState("");
  const [name, type] = useState(() => current ? choicesLabel(current.filters).slice(0, 80) : "");
  function remove(id: string) {
    try { change(removeSearch(id)); }
    catch { warn("Couldn’t update saved searches. Check browser storage."); }
  }
  return <Modal title={current ? "Save this search" : "Saved searches"} onClose={close}>
    {!saved ? <div className="modal-body"><Alert>Saved searches aren’t readable in this browser. Existing data was left untouched.</Alert></div> :
      current ?
      <form onSubmit={(e) => {
        e.preventDefault();
        try { saveSearch(name, current); onSave(name); }
        catch { warn("Couldn’t save these filters. Check the name and browser storage."); }
      }}>
        <div className="modal-body stack">
          <label className="field">Search name<input autoFocus value={name} maxLength={80} required onChange={(e) => type(e.target.value)}/></label>
          <div className="find-note"><strong>{sourceName[current.source]}</strong><p>{searchSummary(current.filters)}</p></div>
          <p className="hint">These filters, including ZIP and budget, stay in this browser outside purchase backups. Listings aren’t saved here. Opening the search lets you review it first.</p>
          {saved.length >= 10 && <Alert>Remove a saved search to make room. You can keep up to ten here.</Alert>}
          {message && <Alert>{message}</Alert>}
        </div>
        <footer className="modal-actions">
          <button type="button" className="btn ghost push-left" onClick={close}>Cancel</button>
          <button className="btn primary" disabled={saved.length >= 10 || !name.trim()}><Bookmark/>Save filters</button>
        </footer>
      </form> : <div className="modal-body stack">
        <p className="hint">Only on this browser. Opening filters won’t start a search.</p>
        {saved.length ? saved.map((s) => <div className="library-row" key={s.id}>
          <button className="library-link" onClick={() => open(s.search)}>
            <span><strong>{s.name}</strong><span>{sourceName[s.search.source]} · {searchSummary(s.search.filters)}</span></span>
            <ChevronRight aria-hidden/>
          </button>
          <button className="icon-btn destructive" aria-label={"Remove " + s.name} onClick={() => remove(s.id)}><Trash2/></button>
        </div>) : <p>No saved searches yet. Use Save search to keep filters for later.</p>}
        {message && <Alert>{message}</Alert>}
      </div>}
  </Modal>;
}
