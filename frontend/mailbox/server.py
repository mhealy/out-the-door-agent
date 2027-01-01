"""Run the buyer app against fictional loopback TLS mail servers, never a real account."""

import os
import sys
from datetime import UTC, datetime, timedelta
from email import message_from_bytes, policy
from email.message import EmailMessage
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

OWNER = "driver@shopping.example"
KEY = "fictional-inbox-for-the-local-browser-test-only"


def reply_to(accepted, imap, smtp):
    sent = message_from_bytes(accepted, policy=policy.default)
    assert sent["From"] == OWNER
    assert str(sent["To"]).endswith("@dealer.example")
    assert not sent["Cc"] and not sent["Bcc"]
    assert sent.get_content_type() == "text/plain"
    number = len(smtp.received)
    smtp.mode = "lost" if sent["To"] == "storm@dealer.example" else "normal"
    response = EmailMessage(policy=policy.SMTP)
    response["From"] = sent["To"]
    response["To"] = OWNER
    response["Message-ID"] = f"<reply{number}@dealer.example>"
    response["In-Reply-To"] = sent["Message-ID"]
    response["Subject"] = "Re: " + sent["Subject"]
    expiry = (datetime.now(UTC) + timedelta(days=6)).strftime("%B %d, %Y")
    if number == 1:
        assert sent["To"] == "west@dealer.example"
        assert [s.lower() for s in smtp.commands if s.lower().startswith("rcpt ")] == [
            "rcpt to:<west@dealer.example>"
        ]
        assert "CC445" in sent.get_content()
        terms = (
            "No trade-in required. This price isn’t available without dealer financing."
        )
    elif number == 2:
        assert sent["In-Reply-To"] == "<reply1@dealer.example>"
        assert "without dealer financing" in sent.get_content()
        terms = "No dealer financing or trade-in required."
    elif number == 5:
        assert sent["To"] == "bay@dealer.example"
        response.set_content(
            "Accepted message 5. The written quote for stock BB210 is attached."
        )
        # Pad the fictional text file so the real wire message exceeds
        # the automatic limit while the readable worksheet stays short.
        worksheet = (
            "New 2027 Alder Cove, stock BB210. Registration ZIP 85004.\n"
            "Selling price $27,550\nDoc fee $185\nSales tax $1,600\n"
            "Title and registration $165\nOut the door $29,500\n"
            "No required add-ons. No dealer financing or trade-in required.\n"
            f"Valid through {expiry}."
        ).encode("ascii")
        response.add_attachment(
            worksheet + b"\r\n" + b" " * 1_600_000,
            maintype="text",
            subtype="plain",
            filename="private-buyer-worksheet.txt",
        )
        # Two pages of duplicate deliveries followed by a new price.
        # The browser should be able to stop and then resume at the first
        # unsaved UID, without asking the buyer to open each page.
        for uid in range(number, number + 24):
            imap.messages[uid] = imap.messages[4]
        imap.messages[number + 24] = response.as_bytes()
        return
    elif number in (6, 7):
        assert sent["To"] == "birch@dealer.example"
        assert "BR781" in sent.get_content()
        if number == 6:
            response.set_content(
                "Stock BR781. ZIP 85004.\nSelling price $27,100\n"
                "Doc fee $350\nSales tax $1,675\nTitle and registration $175\n"
                "Grand total $29,300.00\n"
                "No required add-ons. No dealer financing or trade-in required."
            )
        else:
            assert sent["In-Reply-To"] == "<reply6@dealer.example>"
            assert "Does the printed $29,300 include" in sent.get_content()
            response.set_content(
                "Yes, $29,300 is the cash out-the-door price for stock BR781."
            )
        imap.messages[number + 24] = response.as_bytes()
        return
    elif number in (8, 9):
        assert sent["To"] == "cedar@dealer.example"
        assert "CX718" in sent.get_content()
        if number == 8:
            response.set_content(
                "Stock CX718. Registration ZIP 85004.\nSelling price $26,900\n"
                "Doc fee $350\nSales tax $1,675\nTitle and registration $175\n"
                "Out the door $29,100\nNo required add-ons. "
                f"This is our cash price. Valid through {expiry}."
            )
        else:
            assert sent["In-Reply-To"] == "<reply8@dealer.example>"
            assert (
                "$29,100" in sent.get_content() and "itemized" not in sent.get_content()
            )
            response.set_content(
                "No financing, trade or rebate required on CX718. "
                f"We used ZIP 85004. Good through {expiry}.\nThanks!"
            )
        imap.messages[number + 24] = response.as_bytes()
        return
    elif number in (10, 11):
        assert sent["To"] == "pine@dealer.example"
        assert "PN662" in sent.get_content()
        if number == 10:
            response.set_content(
                "Happy to help with PN662. What is the best phone number to reach you?"
            )
        else:
            assert sent["In-Reply-To"] == "<reply10@dealer.example>"
            assert "email" in sent.get_content()
            assert "phone number" not in sent.get_content()
            assert "555" not in sent.get_content()
            response.set_content(
                "Stock PN662. Registration ZIP 85004.\nSelling price $26,800\n"
                "Doc fee $350\nSales tax $1,675\nTitle and registration $175\n"
                "Out the door $29,000\nNo required add-ons. "
                f"No dealer financing or trade-in required. Valid through {expiry}."
            )
        imap.messages[number + 24] = response.as_bytes()
        return
    else:
        text = f"Accepted message {number}. Please allow one day."
        if number == 3:
            # A joined emoji and the invisible prefix some phones put in
            # quoted mail must not hide the sender or pause other prices.
            text += "\nSent from my phone 👨\u200d🔧\n\n> \ufeff\n> Is it available?"
        response.set_content(text)
        imap.messages[number] = response.as_bytes()
        return
    response.set_content(
        "New 2027 Alder Cove, stock CC445. Registration ZIP 85004.\n"
        "Selling price $28,320\nDoc fee $225\nSales tax $1,770\n"
        "Title and registration $185\nOut the door $30,500\n"
        f"No required add-ons. {terms} Valid through {expiry}."
    )
    imap.messages[number] = response.as_bytes()


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
    from tests.loopback_mail import mail_peers

    with TemporaryDirectory(prefix="otd-mailbox-") as directory:
        root = Path(directory)
        with mail_peers(root) as (imap, smtp, cert):
            smtp.after_data = lambda message: reply_to(message, imap, smtp)
            os.environ.update(
                OTD_DATABASE_URL=f"sqlite:///{root / 'mail.db'}",
                OTD_LANGGRAPH_CHECKPOINT_PATH=str(root / "checkpoints.db"),
                OTD_OPENAI_API_KEY="",
                OPENAI_API_KEY="",
                OTD_DEMO_MODE="sample",
                OTD_AUTODEV_ENABLED="false",
                OTD_AUTODEV_API_KEY="",
                OTD_INVENTORY_CSV="",
                OTD_SHOPPING_ENABLED="true",
                OTD_SHOPPING_SEND_ENABLED="true",
                OTD_SHOPPING_ACCESS_KEY=KEY,
                OTD_SHOPPING_ADDRESS=OWNER,
                OTD_SHOPPING_PASSWORD="fictional",
                OTD_SHOPPING_IMAP_HOST="127.0.0.1",
                OTD_SHOPPING_IMAP_PORT=str(imap.server_address[1]),
                OTD_SHOPPING_SMTP_HOST="127.0.0.1",
                OTD_SHOPPING_SMTP_PORT=str(smtp.server_address[1]),
                SSL_CERT_FILE=str(cert),
            )
            uvicorn.run("app.main:app", host="127.0.0.1", port=8182, access_log=False)
