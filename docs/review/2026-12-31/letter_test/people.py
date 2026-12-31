"""Prints the papers for the test with ten people (proposed issue 3). They play a busy salesperson and answer the letter.

    python3 ../docs/review/2026-12-31/letter_test/people.py ../people 2027-04-30

The date is the day on which the made-up prices end. Take one about three months ahead, because the answers are worth
counting again after later repairs. The script contacts nobody. It writes into the folder:

sheets.html   one page for each person, with four made-up deals: three with a valid cash price and one without
letters.txt   the 40 mails for you to send, half with the app's own letter and half with the one that has nine lines to
              fill in. Both have the changed sentence of finding G3. Each deal is answered twice, once for each letter.
answers/      the place for the answers. It holds letters.json, which tells the test what was sent.

Invite the people yourself, ask for their consent first, and let them stop at any time, as docs/BUYER_STUDY.md says.
Send each letter without changing a word, and enter nothing else in the mail. Save each answer in answers/ as the file
that your mail program makes, under the name in letters.txt, for example A04.eml. Keep the folder out of the repository.
Then start the backend as usual and run this from the root of each version that you want to look at:

    MAILS=../people/answers bash ../docs/review/2026-12-31/letter_test/run.sh ../people-today.json
"""
import datetime, html, json, pathlib, re, sys

HERE = pathlib.Path(__file__).resolve().parent
if len(sys.argv) != 3:
    sys.exit(__doc__)
out, day = pathlib.Path(sys.argv[1]), datetime.date.fromisoformat(sys.argv[2])
deals = {d["n"]: d for d in json.loads((HERE / "deals.json").read_text())["deals"]}
letters = {a["id"]: a["letter"] for a in json.loads((HERE / "answers_with_figures.json").read_text())}
until = f"{day:%B} {day.day}, {day.year}"
CHANGED = {
    "dealer fees, required add-ons, sales tax": "dealer fees, add-ons, sales tax",
    "whether it requires dealer financing, a trade-in or special eligibility.": "whether dealer financing or a trade-in is required.",
    "\nRequired add-ons:\n": "\nAdd-ons:\n",
    "\nDealer financing, trade-in or special eligibility required (yes or no):": "\nDealer financing or trade-in required (yes or no):",
}

good = [n for n in deals if deals[n]["kind"] == "clean"][:13] + [n for n in deals if deals[n]["kind"] == "addon"][:2]
bad = [next(n for n in deals if deals[n]["kind"] == kind) for kind in ("finance", "rebate", "sold", "taxlater", "raised")]
people = []
for p in range(5):  # The first five answer a deal under the one letter, the last five the same deal under the other.
    people.append([f"A{good[2 * p]:02}", f"B{good[10 + p]:02}", f"A{good[2 * p + 1]:02}", f"B{bad[p]:02}"])
for p in range(5):
    people.append([f"B{good[2 * p]:02}", f"A{good[10 + p]:02}", f"B{good[2 * p + 1]:02}", f"A{bad[p]:02}"])
assert len({name for four in people for name in four}) == 40 and all(len({name[1:] for name in four}) == 4 for four in people)

def real_vin(fact, car):
    """The made-up VINs are random. A real one names the model year in position 10 and has a check digit in position 9."""
    value = {**{str(n): n for n in range(10)}, **dict(zip("ABCDEFGHJKLMNPRSTUVWXYZ", [*range(1, 9), 1, 2, 3, 4, 5, 7, 9, *range(2, 10)]))}

    def right(match):
        vin = match[0][:8] + "0" + "ABCDEFGHJKLMNPRSTVWXY123456789"[(int(car[:4]) - 1980) % 30] + match[0][10:]
        total = sum(value[c] * w for c, w in zip(vin, (8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2))) % 11
        return vin[:8] + "0123456789X"[total] + vin[9:]
    return re.sub(r"\b[A-HJ-NPR-Z0-9]{17}\b", right, fact)


INTRO = """You are a busy car salesperson. Today four customers write to you by email. The cars, stores, prices and people
are made up, nothing is sold, and no real customer is waiting. Answer each email the way you would at work, on the phone or
computer that you use every day: press Reply, and write what you like. Do not look anything up. You may stop at any time."""
pages, mails, sent = [], [], {}
for number, four in enumerate(people, 1):
    blocks = []
    for name in four:
        deal, letter = deals[int(name[1:])], letters[name]
        for old, new in CHANGED.items():
            letter = letter.replace(old, new)
        assert ("add-ons" in letter or "Add-ons" in letter) and "required add-ons" not in letter.lower() and "eligibility" not in letter
        sent[name] = letter
        facts = [f"Price good until: {until}" if fact.startswith("Price good until") else real_vin(fact, deal["car"]) for fact in deal["facts"]]
        blocks.append(f"<h2>The email about stock {deal['stock']}</h2><ul>" + "".join(f"<li>{html.escape(fact)}</li>" for fact in facts) + "</ul>")
        mails.append(f"===== Person {number}. Save the answer as {name}.eml\nSubject: Written cash price · {deal['stock']}\n\n{letter}\n")
    pages.append(f"<section><h1>Sheet {number}</h1><p>{INTRO}</p>{''.join(blocks)}</section>")
(out / "answers").mkdir(parents=True, exist_ok=True)
(out / "sheets.html").write_text("<!doctype html><meta charset=utf-8><title>Ten sheets</title><style>body{font:12pt/1.4 sans-serif;max-width:42rem;margin:auto}"
                                 "section{break-after:page}h2{font-size:12pt;margin-bottom:0}ul{margin-top:.3rem}</style>" + "".join(pages) + "\n")
(out / "letters.txt").write_text("\n".join(mails))
(out / "answers/letters.json").write_text(json.dumps({"until": day.isoformat(), "sent": sent}, indent=1) + "\n")
print(f"{out / 'sheets.html'} and {out / 'letters.txt'}: 10 people, {len(mails)} letters, all prices end on {until}. Save the answers in {out / 'answers'}.")
