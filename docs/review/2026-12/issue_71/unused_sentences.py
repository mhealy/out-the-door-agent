"""Repeat the sentences of #71, #44 and #52, and list what the app did not use.

usage: python unused_sentences.py <path to the repo> [practice.json]

Run it with the backend environment of a checkout of #65 or #70, for example:
  cd out-the-door-agent/backend && .venv/bin/python <this folder>/unused_sentences.py ..

A sentence counts as "not used" when the app's whole answer stays the same without it.
No word list, no key, no network. It changes nothing in the app.
"""
import json
import re
import sys
from datetime import date
from pathlib import Path
from statistics import median

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(Path(sys.argv[1]).resolve() / "backend"))
sys.dont_write_bytecode = True

from app.domain.buyer import CompareRequest, Offer  # noqa: E402
from app.services.buyer import compare  # noqa: E402
from app.services.quote_text import read_local  # noqa: E402

TODAY = date(2026, 12, 29)
QUOTE = (
    "Selling price ${car}. Doc fee $425. Tax, title and registration $2,075. "
    "No required add-ons. {terms}Your cash OTD is ${total}."
)
CASH = "No financing or trade-in required. "
BLUE = QUOTE.format(car="27,500", total="30,000", terms=CASH)
GREEN = QUOTE.format(car="28,000", total="30,500", terms=CASH)
ENDS = re.compile(r"\n+|(?<=[.!?;])\s+")


def results(texts, cash=False, today=TODAY):
    """The app's own comparison, after a buyer has ticked the review box."""
    offers = []
    for number, text in enumerate(texts):
        quote = read_local(text).quote
        update = {"reviewed": True}
        if cash:
            listed = any(charge.kind == "addon" for charge in quote.charges)
            update |= {"terms": "cash", "addons": "listed" if listed else "none"}
        offers.append(Offer(id=str(number), quote=quote.model_copy(update=update)))
    return compare(CompareRequest(offers=offers, budget="30200"), today=today).results


def answer(text, today):
    """Everything the app says about a message, before and after its two questions."""
    quote = read_local(text).quote.model_dump(mode="json", exclude={"source"})
    said = []
    for cash in (False, True):
        try:
            row = results([text], cash, today)[0].model_dump(
                mode="json", exclude={"evidence", "evidence_locations"}
            )
        except ValueError:
            said.append("no answer")
            continue
        for issue in row["issues"]:
            issue.pop("excerpts", None)
        said.append(row)
    return quote, said


def not_used(text, today=TODAY):
    """The sentences and lines that change nothing in the app's answer."""
    whole, left, start = answer(text, today), [], 0
    for end in [*ENDS.finditer(text), None]:
        stop = end.start() if end else len(text)
        if re.search(r"\w", text[start:stop]) and answer(text[:start] + text[stop:], today) == whole:
            left.append(text[start:stop].strip())
        start = end.end() if end else stop
    return left


rows = json.loads((HERE / "sentences.json").read_text(encoding="utf-8"))["sentences"]
wrong = shown = 0
for row in rows:
    text = f"{BLUE}\n\n{row['sentence']}"
    ranks = results([text, GREEN])[0].rank is not None
    if ranks != row["may_rank"]:
        listed = row["sentence"] in not_used(text)
        wrong, shown = wrong + 1, shown + listed
        print(f"  #{row['issue']} {'ranks' if ranks else 'held '} {'not used' if listed else 'used    '} {row['sentence']}")
print(f"{len(rows)} sentences of #71, #44 and #52: {len(rows) - wrong} right, {wrong} wrong")
print(f"Of these {wrong}, the app did not use {shown}")

beside = HERE.parent / "issue_2" / "without_financing.json"
others = json.loads(beside.read_text(encoding="utf-8")) if beside.is_file() else {}
real = [row["sentence"] for part in others.values() if isinstance(part, list) for row in part if row["real_condition"]]
ranked = listed = 0
for sentence in real:
    text = f"{QUOTE.format(car='27,500', total='30,000', terms='')}\n\n{sentence}"
    if results([text], cash=True)[0].status == "ready":
        ranked, listed = ranked + 1, listed + (sentence in not_used(text))
if real:
    print(f"{len(real)} real conditions of F4, after the answer “cash”: {ranked} rank, and the app did not use {listed} of these")

if len(sys.argv) > 2:
    quotes = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
    lists = [not_used(row["text"], date(2026, 12, 28)) for row in quotes]
    print(
        f"{len(quotes)} practice quotes: a median of {median(map(len, lists)):g} sentences or lines not used, "
        f"{median(sum(len(s.split()) for s in left) for left in lists):g} words"
    )
