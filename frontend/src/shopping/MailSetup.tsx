import { CopyButton } from "../garage/ui";

const starter = [
  "OTD_SHOPPING_ENABLED=true",
  "OTD_SHOPPING_ADDRESS=",
  "OTD_SHOPPING_PASSWORD=",
  "OTD_SHOPPING_ACCESS_KEY=",
  "OTD_SHOPPING_IMAP_HOST=",
  "OTD_SHOPPING_IMAP_PORT=993",
  "OTD_SHOPPING_SEND_ENABLED=false",
].join("\n");

const compose = "docker compose -f docker-compose.yml -f docker-compose.mail.yml";
const doctor = "python -m app.shopping_admin doctor";

function Snippet({ text, label }: { text: string; label: string }) {
  return <div className="mail-snippet">
    <pre>{text}</pre>
    <CopyButton value={text} label={label} className="text-btn"/>
  </div>;
}

export function MailSetup({ unavailable, allowed, retry }: {
  unavailable: boolean; allowed: boolean; retry: () => void;
}) {
  return <>
    <div className="mail-warning stack">
      {!allowed ? <>
        <strong>Open a private, secure installation.</strong>
        <p>Use HTTPS or localhost with the app and API at the same site address. Keep both ports private.</p>
      </> : unavailable ? <>
        <strong>Couldn’t check mail access.</strong>
        <p>Check the app server and connection. No mailbox credentials are needed for this check.</p>
      </> : <>
        <strong>Mail access is off on this installation.</strong>
        <p>You can still paste replies, import saved emails and download unsent drafts.</p>
      </>}
      {allowed && <button type="button" className="btn ghost" onClick={retry}>Check setup again</button>}
    </div>
    <details className="mail-setup mail-proof" aria-label="Set up a private mailbox">
      <summary>Set up a private mailbox</summary>
      <div className="stack">
        <section>
          <h3>1. Use a separate account</h3>
          <p>Choose a new mailbox for one purchase. Avoid aliases or forwarding from personal mail.
            Look for IMAP with implicit TLS, usually port 993, and a revocable app password using printable ASCII characters.
            OAuth-only accounts aren’t supported yet.</p>
        </section>
        <section>
          <h3>2. Start with reading only</h3>
          <p>On a private computer you control, add these settings to the project’s <code>.env</code> file.
            Keep existing settings and restrict the file to your user. Never share it.</p>
          <Snippet text={starter} label="Copy blank settings"/>
          <p>Use the full email address, app password and your provider’s IMAP hostname.
            Generate a separate inbox key with <code>openssl rand -hex 32</code>. Save that key in a password manager.
            Only the inbox key belongs in this app.</p>
        </section>
        <section>
          <h3>3. Start and check the server</h3>
          <p>With Docker, run these commands in the project folder.</p>
          <Snippet text={compose + " up --build --wait\n" + compose + " exec backend " + doctor} label="Copy Docker commands"/>
          <p>Using Python directly? Restart the backend and run <code>{doctor}</code> in its environment.</p>
          <p>Look for <b>read-only</b>. This checks settings without contacting your provider.</p>
        </section>
        <section>
          <h3>4. Pair this purchase</h3>
          <p>Choose <b>Check setup again</b> above, then pair with the separate inbox key. Pairing checks IMAP.
            Choose <b>Check mail</b> to read up to 60 messages at a time. Sending can stay off.</p>
          <p className="hint">See <code>docs/SHOPPING_INBOX.md</code> for optional SMTP, approval limits, recovery and removal.</p>
        </section>
      </div>
    </details>
  </>;
}
