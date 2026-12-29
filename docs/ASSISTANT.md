# Connecting an assistant or email

People already negotiate in mail and chat. Let those tools bring evidence into OutTheDoor, while keeping changes visible to the buyer.

## What runs today

OutTheDoor stores purchases in the browser. A URL identifies a record in that browser. There is no hosted buyer account or service-side purchase that an assistant can update by ID. The assistant tools here have no mailbox access or sending permission.

This guide covers the **tray icon** for temporary imports. For saved conversations and optional IMAP and SMTP on a private server, use **Inbox** in the navigation bar and see the [dedicated shopping inbox guide](SHOPPING_INBOX.md). Every submission through that connector requires your approval.

The review inbox accepts saved .eml messages and a small versioned file from an assistant. It reads the message locally. Sender and recipient headers, embedded resources, and attachments stay out of the worksheet. The subject and body can still contain private data. Check the original, remove personal details, and review important attachments independently. Only check one current message at a time. Checking a quote in the web app sends its selected text to your app server. A private note saved directly from the inbox stays in the browser and in any private purchase backups you make. Reading with OpenAI is an additional, explicit action on a configured server. The offline edition keeps these calculations on the device. Pending messages live in this tab and disappear on reload.

## The first useful handoff

1. Choose a dealer email or select one or more messages in an assistant that already has access to them. Confirm what the assistant is allowed to read or share.
2. Save the message as .eml, or ask the assistant to use the OutTheDoor tool to prepare an inbox update. Use the dealer's complete words, including eligibility limits, deadlines and footnotes.
3. In OutTheDoor open **Inbox**. Choose **Paste reply** for a single text or email, **Choose files** for .eml or .json, or **Paste update** for assistant JSON. If the email presents two versions, compare them before choosing. Treat any differences as a reason to check the original.
4. For a payment pitch, appointment or other update, choose **Keep with offer**. If you have open follow-ups, choose **Log reply** instead. Select the dealer and vehicle yourself, even when there’s only one match. **Keep as private note** leaves the price, review and any follow-up unchanged. Review or edit the text, then choose **Save private note**. For a long reply, write a summary of up to 2,000 characters. Keep full evidence separately. Reopen the offer and expand **Private replies** to read or delete a note. Its timestamp records when you saved it.
5. If you need to end a reminder, **Message only** closes it. The optional note stays in message history and private backups. You can also record a confirmation, a withdrawn price or a sold vehicle. A confirmation preserves the original expiry. The inbox keeps a message available until you save, remove it or reload. A repeat of saved text displays a reminder to check the date and dealer.
6. For a price change, use **New or revised quote** from a linked reply or **Review quote** from the inbox. Keep the latest reply separate. Check the math and read the dealer’s conditions. Use **Save to garage** and check the dealer and vehicle. For updates, read the changes and choose whether the quote answers a follow-up. Leave the review box clear when unsure.
7. Prepare a response. Copy it or download an unsent email draft with no recipient. Mail app support for unsent .eml varies. Address it yourself in your trusted mail app. Record the exact message sent, if any.

## Try this in an ordinary chat

Open **Inbox → Use ChatGPT or another assistant → Copy prompt**. Paste it and one to eight selected dealer replies into your chosen assistant. The prompt contains no garage data. Only share redacted messages you are comfortable giving that provider. For a single reply it is usually quicker to paste it straight into Check a quote.

The handoff is plain JSON. One element is one complete current reply. Each can be up to 20,000 UTF-16 code units. Supply text only. Unknown keys, unreadable controls and missing message lists fail the whole import. An assistant can still omit or alter evidence. Compare every price, condition and date against the original.

```json
{
  "format": "out-the-door-inbox",
  "version": 1,
  "messages": ["Stock #A415. Is Saturday at 10 still good?", "Cash price includes a $500 loyalty discount."]
}
```

[Practice update](../demo/inbox/assistant-update.json) contains three synthetic messages. In an empty personal garage review the first as Cumberland, 2026 Civic Sport. Verify and save. Review the second as **Update Cumberland**, check the $1,000 change and save a revision. Add the third as Evergreen for the same purchase. Reviewed totals are $30,500 and $30,100. The earlier $29,500 stays in the first offer's history.

## Optional local MCP client

The [official Python SDK](https://github.com/modelcontextprotocol/python-sdk) is an optional backend dependency. From `backend` in a Python 3.12+ virtual environment install the extra with `python -m pip install -c constraints.txt -e ".[assistant]"`. No API key is required. For local stdio clients, point the command at the virtual environment's interpreter. The editable install makes the module available from another working directory.

```json
{
  "mcpServers": {
    "outthedoor": {
      "command": "/absolute/path/to/backend/.venv/bin/python",
      "args": ["-m", "app.assistant"]
    }
  }
}
```

Use `python -m app.assistant --http` for a local Streamable HTTP client at `http://127.0.0.1:8179/mcp`. This stateless test server binds to loopback, has no user authentication, and must stay off the public Internet. Keep the default stdio mode on shared computers. The FastAPI app, Docker stack and portable edition expose no MCP endpoint.

| Tool | Input | Result |
| --- | --- | --- |
| `check_dealer_reply` | One selected message | US-dollar figures, unresolved checks, questions and next step using the same text reader and comparison policy as the site. Date checks use UTC. |
| `prepare_inbox_update` | One to eight messages | The same words in the inbox JSON above. Have the client return that JSON to the buyer. |

These tools have no mailbox, database, file-writing, model or send operations. A client may retain conversations or tool output. Run `python -m pytest tests/integration/test_assistant_*.py` with the dev and assistant extras to exercise both transports.

### Send one batch to an open tab

A local assistant can also put the selected messages directly in front of
the buyer. This opt-in development path works on one trusted computer.
There is no need for a model, real mail or an API key to try it. Use the
[fictional practice messages](../demo/inbox/assistant-update.json) first.

1. Follow [Develop on the host](../README.md#develop-on-the-host). In the
   backend virtual environment install both extras with
   `python -m pip install -c constraints.txt -e ".[dev,assistant]"`.
   Keep the API on loopback. In the frontend directory run
   `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort`. If the API
   uses port 8004, set `OTD_API_TARGET=http://127.0.0.1:8004` in the Vite
   terminal before starting it.
2. Open `http://127.0.0.1:5173`. From a third terminal with the backend
   environment active, run
   `python -m app.assistant --inbox http://127.0.0.1:5173`. Use the exact
   address of the local web app, including port and without a path.
   `localhost` and `127.0.0.1` are different origins.
3. With an empty **Inbox**, select **Receive from a local assistant →
   Create invitation**. Try **Cancel invitation** once. A new invitation
   works independently. Keep the receiving dialog open.
4. For a local check, run `python ../demo/inbox/propose.py` from another
   activated backend terminal. At the prompt, paste just the 24 characters
   at the end of the invitation’s first line. The SDK client submits the
   three fictional replies. For a connected local MCP client, point it to
   `http://127.0.0.1:8189/mcp` and use **Copy invitation** with the selected
   messages instead. Treat the invitation as private. Avoid links, logs
   and public issues.
5. Check **3 replies received** in the practice run. Expand each message.
   **Discard update** leaves the inbox empty. **Add to inbox** lets you
   review the messages one by one. Neither action updates an offer. For the
   practice revisions, follow the Cumberland and Evergreen example above.
   Stop the helper with Ctrl+C when done.

Only this mode adds `stage_inbox_update`. An invitation permits one batch
of one to eight replies within five minutes. The client gets a status and
count. It cannot read the garage, retrieve staged messages, select a
purchase or send mail. The tab keeps a separate receipt. The helper holds
the batch in memory until collection and close, cancellation or expiry.
An already collected update remains in the tab until handled or discarded.
If the helper or client is unavailable, use **Paste update**.

To repeat the browser checks, stop the helper first. Run `npm run test:assistant`
from `frontend` with Playwright Chromium available. The tests start a fresh
helper, local app and API. They cover the SDK client, cancellation, two tabs
and a missing helper on desktop and phone layouts.

### Connecting beyond this computer

A locally running tool does not install a personal ChatGPT app. [OpenAI's Apps SDK examples](https://github.com/openai/openai-apps-sdk-examples#testing-in-chatgpt) describe a remote HTTPS endpoint and developer mode. Availability depends on the user's plan and workspace. A hosted product needs the access controls below before accepting anyone's private data.

See [#35](https://github.com/mhealy/out-the-door-agent/issues/35) for hosted
ChatGPT proposals and [#36](https://github.com/mhealy/out-the-door-agent/issues/36)
for selected access to Gmail or Outlook. Both are proposals.

## What connecting a real mailbox would change

An app-specific integration and an assistant connection are separate decisions. One can ship before the other. Keep the same review and revision logic for both.

| Capability | Best first route | Permission boundary |
| --- | --- | --- |
| Check one selected reply | Forward the selected text or file for review | Only the buyer-selected message |
| Stage incoming quotes from ChatGPT | Offer a remote authenticated MCP tool that proposes changes to a private inbox | The signed-in buyer and a selected purchase |
| Read new replies | A provider integration, ideally a user-initiated mail add-in or a scoped conversation picker | Explicit mailbox consent and a visible list of linked conversations |
| Save an email draft | A separate mail-provider action after checking the full body and addressee | Request compose access only when wanted |
| Send | Remain in the mail app for the first pilot | A person verifies the actual recipients and content |

## Before enabling any remote writes

- Create real purchase ownership and a reviewed plan for importing local purchases. Use established identity and OAuth libraries. Bind requests to the authenticated user at the server. A stock number, purchase ID, email address, tool argument or link never proves ownership.
- Keep mail-provider permission separate from permission to call OutTheDoor. Check current provider scopes and app-review requirements. Some compose or draft scopes can also authorize sending. Display actual capabilities. Enforce a draft-only operation in the app and never give a model the provider credential.
- Make a narrow proposal API. Keep imported text separate from instructions. Never let a dealer message select an account, invoke another tool, choose recipients, alter financial rules, mark a quote reviewed or send a response.
- Store the source identifier, exact evidence, dealer and vehicle match, and the offer revision used to prepare the change. Deduplicate retries. Show unmatched or ambiguous replies for manual matching. Recompute on a fresh revision and prevent overwrites on conflicts.
- Minimize retained information. Keep personal content out of URLs, analytics and logs. Support disconnect, revocation, deletion and a retention limit. Protect provider tokens separately from message bodies. Make retention and any model processing clear during setup.
- Roll out on synthetic mailboxes first. Verify cross-account isolation, approval and replay behavior, revoked access, lost permissions, duplicates, out-of-order messages, changed prices, unavailable cars, refunds and active loans. Pilot by invitation before any unattended sync.

## What would justify that work

Track how often users receive a second meaningful reply and come back to reconcile it. If manual transfer is the main reason people lose revisions, invest in a connected inbox. If the first and only dealer document drives most value, keep the lightweight flow and focus on final-order checks.
