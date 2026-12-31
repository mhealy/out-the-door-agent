"""Run the app against the repository's fictional mail servers. Save as backend/mail_bench.py, then: python mail_bench.py one.db
Type a word and press Enter. west: West's quote arrives. news: a newsletter and East's quote arrive. stop: West asks for no more mail.
iphone: West's quote arrives as a reply from an iPhone. emoji: a newsletter with a joined emoji arrives. log: show what the app sent.
Switches, on and off: nologin, reject, badsize, badbody, down, auto."""
import datetime, os, re, sys, tempfile, threading
from pathlib import Path
import uvicorn
from tests import loopback_mail as lm

OWNER, on = "driver@shopping.example", set()
END = datetime.date.today() + datetime.timedelta(days=8)
QUOTE = f"""Stock {{}}. Registration ZIP 85004.
Selling price ${{:,}}
Doc fee $225
Sales tax $1,770
Title and registration $185
Out the door ${{:,}}
No required add-ons. No dealer financing or trade-in required. Valid through {END:%B} {END.day}, {END.year}."""
# An iPhone begins the quoted letter with an invisible U+FEFF.
PHONE = f"\n\nSent from my iPhone\n\n> On Dec 29, 2026, at 10:12 AM, {OWNER} wrote:\n> \n> \ufeff\n> Is stock QT-17 still available?"

class Inbound(lm.Inbound):
    def command(self):
        self.last = super().command()
        if "badbody" in on and re.search(r"FETCH 2 .*BODY\.PEEK\[\]", self.last):
            super().answer(self.last.split()[0] + " NO Message cannot be retrieved")
            return self.command()
        return self.last
    def answer(self, line):
        if "nologin" in on and " LOGIN " in getattr(self, "last", ""):
            line = self.last.split()[0] + " NO [AUTHENTICATIONFAILED] Invalid credentials"
        if "badsize" in on and "UID 2 RFC822.SIZE" in line:
            line = re.sub(r"SIZE (\d+)", lambda m: f"SIZE {int(m[1]) + 37}", line)
        super().answer(line)

def put(sender, subject, text):
    uid = max(imap.messages, default=0) + 1
    head = f"From: {sender}\nTo: {OWNER}\nSubject: {subject}\nMessage-ID: <{uid}@mail.example>\nMIME-Version: 1.0\nContent-Type: text/plain; charset=utf-8\n\n"
    imap.messages[uid] = (head + text + "\n").replace("\n", "\r\n").encode()

def automatic(_):
    if "auto" in on:
        threading.Timer(4, put, ("crm@letters.example", "We got your request", "Thank you. Please allow one day.")).start()

def console():
    for word in map(str.strip, sys.stdin):
        if word == "west": put("west@dealer.example", "Re: QT-17", QUOTE.format("QT-17", 28320, 30500))
        elif word == "news": put("news@letters.example", "Weekend ideas", "Ten ideas."); put("east@dealer.example", "Re: QT-22", QUOTE.format("QT-22", 27900, 30080))
        elif word == "iphone": put("west@dealer.example", "Re: QT-17", QUOTE.format("QT-17", 28320, 30500) + PHONE)
        elif word == "emoji": put("news@tires.example", "Winter tires \U0001f468\u200d\U0001f527", "Four for the price of three.")
        elif word == "stop": put("west@dealer.example", "Re: QT-17", "Please do not email me again.")
        elif word == "log": print("\n".join(imap.commands + smtp.commands))
        else: on.symmetric_difference_update([word]); smtp.mode = "reject" if "reject" in on else "normal"
        print("on:", sorted(on), "| messages:", len(imap.messages), flush=True)

lm.Inbound = Inbound
with tempfile.TemporaryDirectory() as folder, lm.mail_peers(Path(folder)) as (imap, smtp, cert):
    imap.verify_request, smtp.after_data = lambda *_: "down" not in on, automatic
    os.environ.update(OTD_DATABASE_URL=f"sqlite:///{Path(sys.argv[1]).resolve()}", OTD_SHOPPING_ENABLED="true", OTD_SHOPPING_SEND_ENABLED="true",
        OTD_SHOPPING_ACCESS_KEY="fictional-private-inbox-key-for-this-check-only", OTD_SHOPPING_ADDRESS=OWNER, OTD_SHOPPING_PASSWORD="fictional",
        OTD_SHOPPING_IMAP_HOST="127.0.0.1", OTD_SHOPPING_IMAP_PORT=str(imap.server_address[1]),
        OTD_SHOPPING_SMTP_HOST="127.0.0.1", OTD_SHOPPING_SMTP_PORT=str(smtp.server_address[1]), SSL_CERT_FILE=str(cert))
    threading.Thread(target=console, daemon=True).start()
    uvicorn.run("app.main:app", port=int(os.environ.get("PORT", 8000)))
