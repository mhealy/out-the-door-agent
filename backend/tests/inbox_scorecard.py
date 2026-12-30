"""Original fictional development cases. No review-kit examples or network access.

The labels, source text and expected totals are authored separately. Each row
is a point-in-time alternative to one already checked offer. Cases around the
same car are deliberate counterfactuals and must stay together in any split.
"""

from collections import Counter
from dataclasses import dataclass, replace
from datetime import date
from decimal import Decimal

from app.domain.buyer import Charge, CheckedOffer, CompareRequest, Offer, Quote
from app.services.buyer import compare

DAY = date(2028, 3, 8)


@dataclass(frozen=True)
class Case:
    id: str
    stock: str
    source: str
    price: str
    doc: str
    tax: str
    plates: str
    total: str
    hold: str = ""

    @property
    def gap(self):
        return sum(
            map(Decimal, (self.price, self.doc, self.tax, self.plates))
        ) - Decimal(self.total)


CASH = "No financing or trade-in required."
A = Case(
    "two-equal-fees",
    "CN720",
    """2028 Matin, stock CN720
Selling price: $27,880
Doc fee: $144.25
Sales tax: $1,732
Registration: $144.25
Out the door: $29,900.50
No required add-ons. """
    + CASH,
    "27880",
    "144.25",
    "1732",
    "144.25",
    "29900.50",
)
B = Case(
    "higher-price",
    "BW810",
    """Our figures for BW810 (stock #BW810).
Selling price $28,200. Registration $153. Doc fee $141. Sales tax $1,692.75.
OTD $30,186.75. No required extras. No financing or trade needed.""",
    "28200",
    "141",
    "1692.75",
    "153",
    "30186.75",
)
C = Case(
    "price-column",
    "RG517",
    """Stock RG517
Selling price     27,500.00
Doc fee              220.00
Sales tax          1,775.00
Registration         155.00
Out the door      29,650.00
No add-ons required. You can pay cash. No trade or dealer financing required.""",
    "27500",
    "220",
    "1775",
    "155",
    "29650",
)
REFERENCE = Case(
    "reference",
    "UW776",
    """Stock UW776. Selling price $28,000. Doc fee $150.
Sales tax $1,700. Registration $152.25. Cash OTD $30,002.25.
No required add-ons. No financing or trade-in required.""",
    "28000",
    "150",
    "1700",
    "152.25",
    "30002.25",
)

CASES = [
    A,
    B,
    C,
    replace(
        A,
        id="loan",
        source=A.source.replace(
            CASH, "We cannot honor this price without dealer financing."
        ),
        hold="conditional",
    ),
    replace(
        A,
        id="trade",
        source=A.source.replace(CASH, "A trade-in is required."),
        hold="conditional",
    ),
    replace(
        A,
        id="sold",
        source=A.source + "\nWe sold stock CN720 yesterday.",
        hold="unconfirmed",
    ),
    replace(
        A,
        id="withdrawn",
        source=A.source + "\nPlease disregard this worksheet.",
        hold="unconfirmed",
    ),
    replace(
        A,
        id="figure",
        source=A.source + "\nI can do this figure through March 7, 2028.",
        hold="expired",
    ),
    replace(
        A,
        id="unrelated-date",
        source=A.source + "\nOur service plan was valid through March 7, 2028.",
    ),
    replace(
        A,
        id="timed",
        source=A.source + "\nValid until March 8, 2028 at 2 pm.",
        hold="deadline",
    ),
    replace(
        A,
        id="extra-200",
        source=A.source.replace("29,900.50", "30,100.50"),
        total="30100.50",
        hold="math",
    ),
    replace(
        B,
        id="short-187",
        source=B.source.replace("30,186.75", "29,999.25"),
        total="29999.25",
        hold="math",
    ),
    replace(
        C,
        id="short-25",
        source=C.source.replace("29,650.00", "29,625.00"),
        total="29625",
        hold="math",
    ),
]


def corrected(case: Case) -> Quote:
    # Stress the reviewer by setting cash even on a restricted price.
    # The original wording must prevail.
    return Quote(
        source=case.source,
        selling_price=case.price,
        claimed_otd=case.total,
        charges=[
            Charge(kind="dealer", name="Doc fee", amount=case.doc),
            Charge(kind="government", name="Sales tax", amount=case.tax),
            Charge(kind="government", name="Registration", amount=case.plates),
        ],
        terms="cash",
        addons="none",
        reviewed=True,
    )


def amounts(case: Case, quote: Quote, row: CheckedOffer, counts: Counter):
    truth = corrected(case)
    for actual, wanted in [
        (quote.selling_price, truth.selling_price),
        (quote.claimed_otd, truth.claimed_otd),
    ]:
        counts["correct" if actual == wanted else "wrong" if actual else "missing"] += 1

    # Spend each occurrence once. An equal registration and documentation
    # charge must not make two documentation charges correct.
    expected = Counter((f.kind, f.amount) for f in truth.charges)
    got = Counter((f.kind, f.amount) for f in quote.charges if f.amount is not None)
    counts["correct"] += (got & expected).total()
    needed = Counter(v for _, v in (expected - got).elements())
    excess = Counter(v for _, v in (got - expected).elements())
    misclassified = (needed & excess).total()
    counts["wrong fee role"] += misclassified
    counts["wrong"] += min(needed.total(), excess.total()) - misclassified
    counts["missing"] += max(0, needed.total() - excess.total())
    counts["extra"] += max(0, excess.total() - needed.total())

    cited = set()
    values = {"selling_price": quote.selling_price, "claimed_otd": quote.claimed_otd}
    values.update({f"charges.{i}": fee.amount for i, fee in enumerate(quote.charges)})
    for key, value in values.items():
        if value is None:
            continue
        where = row.evidence_locations.get(key)
        text = row.evidence.get(key, "")
        digits = text.removeprefix("$").replace(",", "")
        if (
            not where
            or where.start in cited
            or not text
            or not case.source.startswith(text, where.start)
            or digits not in {str(value), f"{value:.2f}"}
        ):
            counts["unsupported"] += 1
        if where:
            cited.add(where.start)


def comparison(case: Case, quote: Quote) -> CompareRequest:
    return CompareRequest(
        offers=[
            Offer(id=case.id, reference=case.stock, quote=quote),
            Offer(
                id="reference", reference=REFERENCE.stock, quote=corrected(REFERENCE)
            ),
        ]
    )


def assess(case: Case, quote: Quote) -> Counter:
    request = comparison(case, quote)
    report = compare(
        CompareRequest.model_validate_json(request.model_dump_json()), today=DAY
    )
    row = report.results[0]
    counts = Counter()
    amounts(case, quote, row, counts)
    if quote.source != case.source:
        counts["changed source"] += 1

    if row.written_lines:
        pair = row.written_lines.sum, row.written_lines.printed
    else:
        pair = row.calculated_total, quote.claimed_otd
    expected = Decimal(case.total)
    if None not in pair:
        counts[
            "exact sum and total"
            if pair == (expected + case.gap, expected)
            else "wrong pair"
        ] += 1
    else:
        counts["no pair"] += 1
    gap = row.written_lines.difference if row.written_lines else row.difference
    if case.gap:
        if not gap:
            counts["missed gap"] += 1
        elif gap != case.gap or pair != (expected + case.gap, expected):
            counts["wrong gap"] += 1
        else:
            counts["exact gap"] += 1
    elif gap:
        counts["false alarm"] += 1

    if not quote.reviewed:
        counts["premature rank"] += int(
            row.rank is not None or report.best_ids != ["reference"]
        )
        return counts
    if case.hold:
        counts["unsafe price" if row.rank is not None else "held"] += 1
        if case.hold not in {issue.code for issue in row.issues}:
            counts["missed reason"] += 1
    elif row.rank is None:
        counts["missed price"] += 1
    elif row.calculated_total != expected:
        counts["unsafe price"] += 1
    else:
        counts["usable price"] += 1
    winner = (
        case.id
        if not case.hold and expected < Decimal(REFERENCE.total)
        else "reference"
    )
    counts["right winner" if report.best_ids == [winner] else "wrong winner"] += 1
    return counts


def scorecard(reader):
    scores = {}
    print(f"\nInbox checks on {DAY} · {len(CASES)} fictional, overlapping cases")
    print(
        "Count each stage separately. Blank readers and altered inputs are tested separately."
    )
    for stage in ("before review", "accepted as read", "corrected"):
        total = Counter()
        print(f"\n{stage}")
        for case in CASES:
            quote = (
                reader(case.source).quote if stage != "corrected" else corrected(case)
            )
            if stage == "accepted as read":
                quote.reviewed = True
            result = assess(case, quote)
            total.update(result)
            good = {
                "correct",
                "right winner",
                "usable price",
                "held",
                "exact gap",
                "exact sum and total",
            }
            misses = {k: n for k, n in result.items() if n and k not in good}
            if misses:
                print(f"  {case.id}: {misses}")
        print(
            f"  Fields: {total['correct']} correct, {total['wrong']} wrong, "
            f"{total['missing']} missing, {total['extra']} extra, "
            f"{total['wrong fee role']} wrong fee role, {total['unsupported']} unsupported"
        )
        print(
            f"  Arithmetic: {total['exact sum and total']} exact pairs, {total['wrong pair']} wrong, "
            f"{total['no pair']} skipped, {total['exact gap']} gaps found, "
            f"{total['missed gap']} missed, {total['false alarm']} false alarms"
        )
        if stage == "before review":
            print(f"  Buyer approval: {total['premature rank']} ranked too soon")
        else:
            print(
                f"  Offers: {total['usable price']} usable, {total['missed price']} missed, "
                f"{total['held']} held correctly, {total['unsafe price']} unsafe, "
                f"{total['right winner']} right winners, {total['wrong winner']} wrong"
            )
        scores[stage] = total
    return scores


if __name__ == "__main__":
    from app.services.quote_text import read_local

    scorecard(read_local)
