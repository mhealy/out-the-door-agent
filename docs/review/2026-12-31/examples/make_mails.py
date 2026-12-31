"""Writes the made-up mail files that the examples use. Every name, car and address is invented.

    python3 make_mails.py        (writes into mails/)
"""
import base64
from pathlib import Path

OUT = Path(__file__).parent / "mails"
QUOTE = """Stock QT-17. Registration ZIP 85004.
Selling price $28,320
Doc fee $225
Sales tax $1,770
Title and registration $185
Out the door $30,500
No required add-ons. No dealer financing or trade-in required. Valid through January 8, 2027."""
LETTER = """Hello,

Is stock QT-17 still available? Please send a written cash out-the-door quote for registration in 85004.

Please itemize the selling price, dealer fees, required add-ons, sales tax, title and registration. Confirm the VIN, when the price expires and whether it requires dealer financing, a trade-in or special eligibility.

Email is best for me. Thank you!"""
NARROW = "\u202f"  # Gmail puts this narrow space before AM and PM


def wrap(text, width=72, start=""):
    lines = []
    for paragraph in text.split("\n"):
        line = ""
        for word in paragraph.split(" "):
            if line and len(line) + 1 + len(word) > width:
                lines.append(line)
                line = word
            else:
                line = f"{line} {word}" if line else word
        lines.append(line)
    return "\n".join((start + line).rstrip() for line in lines)


def html(text):
    text = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return "<div>" + text.replace("\n", "<br>") + "</div>"


def write(name, plain, rich=None, *, sender="Sam West <west@dealer.example>", subject="Re: Written cash price \u00b7 QT-17",
          number=1, extra="", date=None):
    if not subject.isascii():
        subject = "=?utf-8?B?" + base64.b64encode(subject.encode()).decode() + "?="
    head = [f"From: {sender}", "To: driver@shopping.example", f"Subject: {subject}",
            "Date: " + (date or f"Tue, 29 Dec 2026 1{number}:20:00 -0700"), f"Message-ID: <{name}@dealer.example>", "MIME-Version: 1.0"]
    if extra:
        head.append(extra)
    if plain is None:
        body = ['Content-Type: text/html; charset="UTF-8"', "Content-Transfer-Encoding: 8bit", "", rich, ""]
    elif rich is None:
        body = ['Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: 8bit", "", plain, ""]
    else:
        body = ['Content-Type: multipart/alternative; boundary="part"', "", "--part",
                'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: 8bit", "", plain, "",
                "--part", 'Content-Type: text/html; charset="UTF-8"', "Content-Transfer-Encoding: 8bit", "", rich, "",
                "--part--", ""]
    (OUT / f"{name}.eml").write_bytes("\r\n".join("\n".join(head + body).split("\n")).encode())


def main():
    OUT.mkdir(exist_ok=True)
    when = f"On Tue, Dec 29, 2026 at 10:12{NARROW}AM <driver@shopping.example> wrote:"
    rich_letter = f"<br><div>{when.replace('<', '&lt;').replace('>', '&gt;')}</div><blockquote>{html(LETTER)}</blockquote>"
    quoted = wrap(LETTER, 72, "> ")
    block = ("From: driver@shopping.example\nSent: Tuesday, December 29, 2026 10:12 AM\n"
             "To: Sam West <west@dealer.example>\nSubject: Written cash price \u00b7 QT-17")

    # A complete quote, answered with the Reply button of three mail programs.
    write("gmail", wrap(QUOTE) + f"\n\n{when}\n\n{quoted}", html(QUOTE) + rich_letter)
    write("outlook", f"{QUOTE}\n\n{'_' * 32}\n{block}\n\n{LETTER}", html(QUOTE) + "<hr>" + html(block) + "<br>" + html(LETTER))
    # An iPhone begins the quoted letter with an invisible U+FEFF.
    phone = "On Dec 29, 2026, at 10:12\u202fAM, driver@shopping.example wrote:"
    write("iphone", f"{QUOTE}\n\nSent from my iPhone\n\n> {phone}\n>\n> \ufeff\n{wrap(LETTER, 900, '> ')}",
          html(QUOTE + "\n\nSent from my iPhone") + f"<blockquote>{html(phone)}<br></blockquote><blockquote>\ufeff{html(LETTER)}</blockquote>")
    # The same, with a condition that the dealer typed at the end of the quoted letter.
    note = quoted.replace("> Email is best", "> This price requires dealer financing.\n>\n> Email is best")
    write("gmail_note_inside", QUOTE + "\n\nOn Tue, Dec 29, 2026 at 10:12 AM <driver@shopping.example> wrote:\n\n" + note)
    # Sam answers in the thread and does not repeat the stock number.
    write("subject_only", QUOTE.replace("Stock QT-17. ", "2027 Mazda CX-5 Select AWD. "))
    # A quote from October that names no end date.
    write("october", QUOTE.replace(" Valid through January 8, 2027.", ""), date="Thu, 01 Oct 2026 10:20:00 -0700")
    # One joined emoji in the signature.
    write("emoji", QUOTE + "\n\nSam West \U0001f468\u200d\U0001f527")
    # News about the saved car from other addresses.
    write("colleague_sold", "QT-17 sold this morning, sorry about that.", sender="Kim Lee <colleague@westmazda.example>", subject="Update")
    write("salesperson_1", QUOTE, sender="Sam West <sam@westmazda.example>")
    write("salesperson_2", "Hi, sorry, the rebate ended last night. The CX-5 is now $31,900 out the door.", number=2,
          sender="Sam West <sam@westmazda.example>", subject="Re: your CX-5", extra="In-Reply-To: <salesperson_1@dealer.example>")
    # An automatic receipt that says so in its header.
    write("auto_reply", "Thank you for your interest. A product specialist will contact you.\n\nWest Mazda\n602-555-0143",
          extra="Auto-Submitted: auto-replied")
    # The dealer takes the numbers back and crosses out the whole old sheet. HTML only.
    old = QUOTE.replace("$28,320", "$27,380").replace("$1,770", "$1,710").replace("$30,500", "$29,500")
    write("crossed_out", None, html("Hi, these numbers were wrong, sorry. I will send you the corrected sheet this afternoon.")
          + "<br>" + "".join(f"<div><s>{line}</s></div>" for line in old.split("\n")) + "<br><div>Sam</div>")
    # A banner whose own description states a condition. The picture does not exist.
    write("banner", None, html(QUOTE) + '<br><img src="https://dealer.example/banner.png" width="600" height="180" '
          'alt="This price is for buyers who finance with Mazda Financial. Cash buyers pay $1,000 more.">')


if __name__ == "__main__":
    main()
