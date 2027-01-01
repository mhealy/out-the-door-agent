import { Link } from "react-router";
import { portable } from "./edition";
import { Modal } from "./ui";

export default function HelpDialog({ close }: { close: () => void }) {
  return <Modal title="How OutTheDoor works" onClose={close}>
    <div className="modal-body prose">
      <h3>Start with any car</h3>
      <p>Create a purchase, then save listings and written offers from dealers. You can add a quote later or replace one when the dealer replies.</p>
      <h3>Compare the full cost</h3>
      <p>The out-the-door price includes the vehicle, required products, dealer fees, taxes and registration. We rank only current, reviewed cash quotes whose itemized costs match the written total. Your review confirms the car and terms. It can’t guarantee a dealer will honor the price.</p>
      <h3>You control contact</h3>
      <p>Drafts are yours to copy and send. {portable ? "This file cannot contact a dealer or call OpenAI." :
        <>The <Link to="/agent" onClick={close}>agent demo</Link> uses sample dealers and simulated delivery.</>}</p>
      {!portable && <p>The <Link to="/inbox" onClick={close}>shopping inbox</Link> saves messages for one purchase.
        Import saved emails or connect a separate mailbox on a private installation. Checking a connected inbox
        passes all Inbox mail, including attachments, through the private server in batches.
        Sending requires a separate setting and your approval each time.
        The tray icon opens temporary imports for saved emails and assistant updates.</p>}
      <h3>Where your information goes</h3>
      {!portable && <p>The app server checks new dealer reply text, including subjects and attachment transcripts you confirm, against pricing rules.
        If a tax statement names the state matching your registration ZIP, the browser can include that state
        abbreviation in the check. The ZIP lookup runs on this device.
        Locking a connection leaves the messages
        already saved in this browser available to anyone with access to it.</p>}
      {!portable && <p>Find cars sends your filters to OutTheDoor. Only a search you run with Auto.dev shares a ZIP, radius, condition and supported make and model with that service. Saved searches stay in this browser, separate from purchase backups. Opening a listing visits an outside site.</p>}
      <p>Photos and PDFs are read in your browser. A scan can miss digits or fine print. Check the original and remove personal details from the text before using it.</p>
      <p>This device flags some email addresses, U.S. phone numbers and labeled Social Security numbers. Check for other details yourself. Editing a saved quote keeps a previous copy unless you choose to clear earlier text. Old downloads stay unchanged.</p>
      {portable ? <p>Price checks, text recognition and loan calculations run here, even without a connection. The date on this device determines whether an offer is current. A saved listing link opens the dealer’s website if you choose it.</p>
        : <p>Use a trusted, private server. It checks quote text, vehicle IDs and amounts without saving them.
          To request a paid reading, choose “Send text to OpenAI” in a quote or “Share this text with OpenAI”
          in the shopping inbox. Each action sends the displayed text to OpenAI using the server’s account.</p>}
      <h3>Keep a private copy</h3>
      <p>{portable ? "This tab starts empty each time you open or reload the file. Use Save copy before leaving, then My garage → Import backup next time." :
        "Purchases stay in this browser at this site address. Before moving devices or clearing site data, download a backup from My garage."} The file includes saved listing details, quote history, messages and private notes in plain text.</p>
      <p>The loan contract check is temporary. Its private printout includes financial details. Contract fields and visit notes clear when you leave and stay out of backups.</p>
      <p>Sharing with a dealer? Use the dealer visit sheet to leave out your budget, notes and other offers.</p>
    </div>
  </Modal>;
}
