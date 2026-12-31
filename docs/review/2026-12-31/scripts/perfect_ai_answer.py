"""What is left of a flawless AI answer after the app's own checks? (G54)

No AI is called. The published answer key of the last review plays the AI: every value is right, and each one is cited
with the full line that prints it.

    python perfect_ai_answer.py BACKEND_DIR FOLDER_WITH_practice.json_AND_exam.json

BACKEND_DIR is the backend/ folder of the version to test, started with that backend's Python. The two files are in the
folder out-the-door-starter-kit/quote_test of docs/review/2026-12/out-the-door-starter-kit.zip on the branch
claude/fervent-lovelace-odhiy5. From the root of the repository:

    git fetch origin claude/fervent-lovelace-odhiy5
    git show FETCH_HEAD:docs/review/2026-12/out-the-door-starter-kit.zip > ../kit.zip && unzip -q ../kit.zip -d ..
    cd backend && python ../../docs/review/2026-12-31/scripts/perfect_ai_answer.py . ../../out-the-door-starter-kit/quote_test
"""
import json, re, sys
from collections import Counter
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

backend, kit = Path(sys.argv[1]), Path(sys.argv[2])
sys.path.insert(0, str(backend)); sys.dont_write_bytecode = True
from app.domain.message import DealerMessage  # noqa: E402
from app.domain.quote import MoneyItem, QuoteExtraction  # noqa: E402
from app.providers.quote_extraction import EvidenceDraft, QuoteExtractorOutput  # noqa: E402
from app.services.quote_reader import from_extraction  # noqa: E402

NUMBER = re.compile(r"\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?")
GROUPS = {"dealer": "dealer_fees", "government": "government_fees", "addon": "addons"}


def perfect(row):
    """The answer key as an AI answer. Each value cites the next line that prints this amount."""
    text, evidence, used = row["text"], [], set()

    def cite(field, amount):
        for match in NUMBER.finditer(text):
            if match.start() not in used and Decimal(match[0].replace(",", "")) == amount:
                used.add(match.start())
                start = text.rfind("\n", 0, match.start()) + 1; end = text.find("\n", match.end())
                evidence.append(EvidenceDraft(id=f"e{len(evidence)}", field_name=field, excerpt=text[start:end if end >= 0 else len(text)]))
                return evidence[-1].id
        return None

    values = dict(selling_price=None, claimed_otd=None, dealer_fees=[], government_fees=[], addons=[])
    for key, field in (("selling_price", "selling_price"), ("otd_total", "claimed_otd")):
        if row.get(key) and cite(field, Decimal(row[key])):
            values[field] = Decimal(row[key])
    for charge in row["charges"]:
        if charge.get("amount") and charge["kind"] in GROUPS and Decimal(charge["amount"]) >= 0:
            group = GROUPS[charge["kind"]]; source = cite(group, Decimal(charge["amount"]))
            if source:
                values[group].append(MoneyItem(name=charge["label"][:120], amount=Decimal(charge["amount"]), stated_mandatory=True if group == "addons" else None, evidence_id=source))
    return QuoteExtractorOutput(extraction=QuoteExtraction(evidence_ids=[item.id for item in evidence], extraction_confidence=0.9, **values), evidence=evidence)


for name in ("practice", "exam"):
    count = Counter()
    for row in json.loads((kit / f"{name}.json").read_text()):
        answer = perfect(row); given = answer.extraction
        count["totals"] += given.claimed_otd is not None; count["prices"] += given.selling_price is not None
        count["charges"] += len(given.dealer_fees) + len(given.government_fees) + len(given.addons)
        if not answer.evidence:
            continue
        message = DealerMessage(id="m", dealer_id="d", body=row["text"], received_at=datetime(2026, 12, 28, tzinfo=timezone.utc), source_provider="paste")
        try:
            kept = from_extraction(message, answer).quote
        except Exception:  # The app refused the whole answer.
            continue
        count["totals kept"] += given.claimed_otd is not None and kept.claimed_otd == given.claimed_otd
        count["prices kept"] += given.selling_price is not None and kept.selling_price == given.selling_price
        count["charges kept"] += len(kept.charges)
    print(f"{name:<9} totals kept {count['totals kept']} of {count['totals']}, prices {count['prices kept']} of {count['prices']}, charges {count['charges kept']} of {count['charges']}")
