"""Reconcile a printed column without inferring a cash price or tax treatment.

Read only single, explicit rows. Every money-like line has to be accounted
for. No guessing a role from order, proximity, size or a convenient sum.
The normal eligibility check runs independently on the buyer's worksheet.
"""

import re
from dataclasses import dataclass
from decimal import Decimal

from app.domain.buyer import Quote, WrittenLine, WrittenLines
from app.services.quote_context import (
    DOLLAR_NUMBER,
    DOT_LEADER,
    OTD_LABEL,
    PRINTED_TOTAL,
    address_line,
    context_positions,
    record_line,
    without_address,
)
from app.services.quote_discounts import WrittenDiscount
from app.services.quote_headlines import headline_role
from app.services.quote_tax import verified_tax_row

_VALUE = rf"(?:\$[ \t]*)?{DOLLAR_NUMBER}"
_SEPARATOR = rf"(?:\s+[-–—]\s+|\s*(?:{DOT_LEADER}|[:=·…]|[.·…]{{2,70}})\s*|\s+)"
_AMOUNT = rf"(?P<sign>[-−(])?(?P<token>{_VALUE})(?P<close>\))?"
_LEFT = re.compile(rf"{_AMOUNT}{_SEPARATOR}(?P<label>.+)")
_RIGHT = re.compile(rf"(?P<label>.+?){_SEPARATOR}{_AMOUNT}")
_ISOLATED = re.compile(_AMOUNT)
# Parentheses can also denote a reduction. Only take "(6)" as a
# row number when there is another amount on the same physical line.
_NUMBERED = re.compile(
    rf"^(?P<paren>\()?(?P<number>[1-9]\d?)(?(paren)\)|[.)])[ \t]+(?=[A-Za-z])"
    rf"(?(paren)(?=[^\n]{{1,180}}[ \t]{_VALUE}[ \t.]*\r?$))"
)
_CLOCK = r"[0-2]?\d:[0-5]\d(?::[0-5]\d)?(?:[ \t]?[AP]M)?"
_CONTACT = re.compile(
    r"(?<!\d)(?:\(?[2-9]\d{2}\)?[. -]?\d{3}[.-]\d{4}|"
    r"(?:[01]?\d)/[0-3]?\d/(?:\d{4}|\d{2})|"
    rf"{_CLOCK})(?!\d)",
    re.IGNORECASE,
)
_TAX_RATE = re.compile(
    r"^[0-9]{1,2}(?:\.[0-9]{1,4})?%\s+(?=(?:sales |state |use |local )?tax\b)"
)
_RATE = re.compile(r"(?:@\s*)?\(?[0-9]{1,2}(?:\.[0-9]{1,4})?\s*%\)?$")
_YEARS = re.compile(r"\b[1-9]\s*(?:yrs?|years?)\b")
_PRICE = re.compile(
    r"(?:(?:net |agreed |cash )?(?:sale|sales|selling|vehicle|purchase|unit|car) price|"
    r"(?:cash )?price of (?:the )?(?:unit|(?:motor )?vehicle|car)|price|your price|agreed value|cash price|"
    r"our price(?: on the (?:car|vehicle))?|price on it(?: is)?|"
    r"selling price \(destination (?:included|is in there)\))"
)
_TOTAL = re.compile(
    r"(?:(?:total |cash )?(?:out the door|otd|drive away|drive out|all in)(?: price| total| amount)?|"
    rf"quoted total|{PRINTED_TOTAL})"
)
_PARTIAL = re.compile(
    r"(?:(?:vehicle |taxable |cash |sales? )?sub ?total|"
    r"(?:net |remaining |cash |total |unpaid )?(?:difference|balance(?: due)?|amount due)|"
    r"(?:total|cash) due|amount financed)"
)
_CHARGE = re.compile(
    r"\b(?:fee|fees|tax|taxes|tavt|title|registration|reg|license|plates?|tags?|filing|dmv|"
    r"doc|documentation|document|ttl|tt&l|permit|inspections?|motor vehicle excise|"
    r"(?:service|transportation|electronic submission|processing|admin) charge|"
    r"dealer admin|extra service|surcharge|safety check|protection|wheel locks?|"
    r"tire|battery|protective coating|tint|accessories|vin etch(?:ing)?|assessment|"
    r"required (?:package|protection|add ons?|products?)|dealer prep|delivery charge|freight)\b"
)
# These labels describe an amount in a pricing column, not its tax
# treatment. Use whole labels so the abbreviation in a stock reference
# or a conditional alternative can't turn into a cost.
_ITEM = re.compile(
    r"(?:(?:az|arizona) vlt|(?:ca|california) (?:vlf|tif)|"
    r"dealer (?:processing|conveyance|documentation)|electronic filing|dmv processing)"
)
_LIST = {
    "msrp",
    "m.s.r.p",
    "m.s.r.p.",
    "m. s. r. p.",
    "m. s. r. p",
    "list price",
    "sticker price",
    "retail list price",
}
_DISCOUNT = re.compile(
    r"(?:less:? )?(?:(?:dealer |store |internet |online |manufacturer |factory )?(?:discount|savings|rebate)|"
    r"(?:retail |manufacturer )?(?:customer |bonus )cash)"
)
_CREDIT = re.compile(r"additional (?:dealer )?(?:credit|discount)")
_DISALLOW = re.compile(
    r"\b(?:sub ?total|total|less|additional|plus|optional|already|incl\w*|excl\w*|"
    r"extra|(?<!dealer )add(?:ed)?|amount due|monthly|per|deposit|down|credit|rebate|bonus|coupon|"
    r"discount|waiv\w*|trade|negative|refundable|pending|tbd|paid|separately|"
    r"if|or|before|after|with|without|balance|difference|financ\w*|payment|loan|"
    r"savings?|remov\w*|reduc\w*|cap|up to|due|rate|example|approx\w*|free|no|not)\b"
)
_UNCLEAR = re.compile(
    r"\b(?:extra|exclude[ds]?|not included|due separately|pending|tbd|to be determined|"
    r"paid separately|not final|plus (?:tax|fees?)|before (?:tax|fees?)|subject to change)\b",
    re.IGNORECASE,
)
_MONEY = re.compile(r"[$€£¥]|\d[.,]\d|\b[0-9]+\s*$|[+−]\s*\d")
_STOCK_HEADER = re.compile(
    r"(?:[a-z ,./'-]{0,100}\s+)?(?:stk|stock)(?: no\.?)?[\s:#]+"
    r"(?=[\w-]*[a-z])(?=[\w-]*\d)[a-z0-9]+(?:-[a-z0-9]+)*",
    re.IGNORECASE,
)
_ODOMETER_HEADER = re.compile(
    r"(?:(?:new|used|cpo) )?(?:19|20)[0-9]{2} [a-z][a-z /.,'-]{1,100}"
    r" (?:mi|miles|odometer)[: ]+\d{1,6}",
    re.IGNORECASE,
)
_TRAILING_ID = re.compile(
    r"\b(?:zip(?: code)?|stock|stk|unit|mileage|miles|mi|odometer|vin|"
    r"(?:stock|unit) (?:number|no\.?))[\s.:#-]+\d+$",
    re.IGNORECASE,
)
_TIMED_TAG = re.compile(
    r"[1-9]\d{0,2}[ -]day[ -](?:temp(?:orary)? )?(?:plates?|tags?)", re.IGNORECASE
)
_METADATA = re.compile(
    r"(?:(?:stock|unit|vin|zip(?: code)?|registration zip|date|expires?|(?:valid |good )?through|"
    r"mileage|phone|miles)[:\s#.-]|(?:19|20)[0-9]{2}\s+[a-z]|"
    r"(?:\(?\d{3}\)?[ .-])?\d{3}[.-]\d{4}$|(?:your )?(?:quote|worksheet) for )",
    re.IGNORECASE,
)
_HAS_AMOUNT = re.compile(
    r"[$€£¥%+]|\d[.,]\d{2}(?!\d)|\b(?:charge|deposit|price|surcharge|amount|payment|"
    r"credit|discount|balance|allowance|option|total|rebate|shipping|delivery|freight|plus)\b",
    re.IGNORECASE,
)


def _kind(label: str, negative: bool):
    if (
        _DISCOUNT.fullmatch(label)
        or negative
        and label in {"dealer disc", "dealer disc."}
    ):
        return "discount"
    if negative:
        return "credit" if _CREDIT.fullmatch(label) else None
    if label in _LIST:
        return "list"
    if label in {"subtotal", "sub total", "taxable subtotal"}:
        return "subtotal"
    if _PRICE.fullmatch(label):
        return "price"
    if _TOTAL.fullmatch(label):
        return "total"
    if _ITEM.fullmatch(label) or (
        _CHARGE.search(label) and not _DISALLOW.search(label)
    ):
        return "charge"
    return None


_COLUMN = re.compile(
    rf"^[ \t]*(?P<label>[a-z][a-z &/.]{{0,60}}?)[ \t]+(?P<dash>[-–—])[ \t]+"
    rf"(?P<amount>{_VALUE})[ \t]*\r?$",
    re.IGNORECASE | re.MULTILINE,
)


def column_dashes(source: str) -> set[int]:
    """The same spaced dash must separate a price, charges and a total.

    Never strip a true minus sign, a sign attached to the amount, or a
    dash on a lone row. The ordinary label and eligibility checks still run.
    """
    positions: set[int] = set()
    column: list[int] = []
    kinds: set[str] = set()
    previous = -1
    dash = ""
    for row in _COLUMN.finditer(source):
        kind = _kind(" ".join(row["label"].casefold().split()), False)
        if kind not in {"price", "charge", "total"}:
            continue
        if row.start() != previous or row["dash"] != dash:
            column.clear()
            kinds.clear()
        previous = row.end() + 1
        dash = row["dash"]
        kinds.add(kind)
        column.append(row.start("amount"))
        if len(kinds) == 3:
            positions.update(column)
            column.clear()
    return positions


_ADDEND = re.compile(
    rf"(?P<amount>(?=\$){_VALUE})[ \t]+(?P<name>[a-z][a-z &/]{{0,50}})", re.IGNORECASE
)
_RESULT = re.compile(rf"(?=\$){_VALUE}[ \t]+{OTD_LABEL}\.?", re.IGNORECASE)


@dataclass(frozen=True, slots=True)
class Addend:
    name: str
    first: bool


def added_cells(source: str) -> dict[int, Addend]:
    """Recognize a complete price + charges = OTD line by its operators.

    Keep the result for the normal total checks, including a wrapped
    exclusion. No label or missing operand may be inferred from the sum.
    """
    cells: dict[int, Addend] = {}
    if "+" not in source or "=" not in source:
        return cells
    for row in re.finditer(r"[^\n]+", source):
        left, _, right = row[0].partition("=")
        if not 1 <= left.count("+") <= 20 or not _RESULT.fullmatch(right.strip()):
            continue
        parts = left.split("+")
        offset = row.start()
        additions: dict[int, Addend] = {}
        for i, part in enumerate(parts):
            cell = _ADDEND.fullmatch(part.strip())
            if not cell or (not i and not _PRICE.fullmatch(cell["name"].casefold())):
                break
            additions[offset + part.index("$")] = Addend(cell["name"], first=i == 0)
            offset += len(part) + 1
        else:
            cells.update(additions)
    return cells


def unassigned_cell(text: str, start: int, token: str) -> bool:
    """An explicit currency or cents cell can be money without a known label."""
    if token.startswith("$"):
        return True
    end = start + len(token)
    if re.search(
        r"\bUSD[ \t]*:?[ \t]*$", text[max(0, start - 20) : start], re.IGNORECASE
    ):
        return True
    if re.match(r"[ \t]+(?:USD|dollars?)\b", text[end : end + 20], re.IGNORECASE):
        return True
    if not re.fullmatch(r"[\d,]+\.\d\d", token):
        return False
    left = text[max(start - 160, 0) : start].rsplit("\n", 1)[-1]
    right = text[end : end + 160].split("\n", 1)[0]
    # Treat only a cell at the start or end of a row as a possible amount.
    # Keep rates, dates, mileages and vehicle identifiers out of the sum.
    if re.search(
        r"\b(?:stock|stk|vin|zip|miles?|mi|odometer|rate)\s*[:#]?\s*$",
        left,
        re.IGNORECASE,
    ):
        return False
    if re.match(r"\s*(?:%|(?:mi|miles|apr)\b)", right, re.IGNORECASE):
        return False
    return not left.strip() or not right.strip(" \t\r.;)*")


_SPEAKER = re.compile(r"[^\W\d_][\w .’'()&/-]{0,55}:[ \t]+")
_DURATION = re.compile(r"\([1-9]\d?[ -]?(?:yrs?|years?)\)", re.IGNORECASE)
_COST_SUFFIX = re.compile(
    r"(?:[ \t]*\(|[ \t]+)(?P<term>required|mandatory|optional|not included|estimated)\)?[.;]?$",
    re.IGNORECASE,
)
_REQUIRED_LABEL = re.compile(r"^(?:mandatory|required) [a-z][a-z /&-]{1,62}$")
# These labels suggest a cost. They don't prove it is required or that
# the dealer added it to the price, so never use them in _kind.
_BARE_COST = re.compile(
    r"\b(?:cargo (?:tray|net|liner|mat)|theft recovery(?: system)?|emissions(?: test)?|e[ -]?file|"
    r"(?:window|paint) film|ppf|"
    r"(?:(?:dealer[ -])?port|dealer|factory)(?:[ -]installed)?[ -](?:options?|equipment|packages?)|"
    r"(?:added|additional|installed)[ -]equipment|(?:dealer|port)[ -]installed)\b"
)


def _cost_hint(text: str) -> bool:
    label = text.casefold()
    return bool(_CHARGE.search(label) or _BARE_COST.search(label))


_DASH_RIGHT = re.compile(rf"(?P<label>.+?)[ \t]*[-−–—][ \t]*(?P<token>{_VALUE})")


def _speaker(line: str) -> re.Match[str] | None:
    speaker = _SPEAKER.match(line)
    if speaker and not _HAS_AMOUNT.search(speaker[0]) and not _cost_hint(speaker[0]):
        return speaker
    return None


# Keep dotted leaders ("Price .... 26,700.00") in the same cell.
_CLAUSE = re.compile(rf"(?P<leader>{DOT_LEADER})|(?:[,!?;]|(?<!\.)\.)[ \t]+")
_COST_DETAIL = re.compile(r"[ \t]+(?:in|for)\b", re.IGNORECASE)


def _cell_label(text: str, start: int) -> tuple[str, bool]:
    """Keep the label and explicit obligation local to one printed amount."""
    left = text.rfind("\n", max(0, start - 202), start) + 1
    right = text.find("\n", start, start + 202)
    if right == -1:
        right = len(text)
    # Bound the scan even inside long email paragraphs. Keep the true
    # edges if no sentence break was found, so a truncated description
    # cannot accidentally become a whole cell.
    for boundary in _CLAUSE.finditer(
        text, max(left, start - 202), min(right, start + 202)
    ):
        if boundary["leader"]:
            continue
        if boundary.end() <= start:
            left = boundary.end()
        elif boundary.start() > start:
            right = boundary.start()
            break
    if right - left > 200:
        return "", False
    line = text[left:right]
    if left and text[left - 1] == "\n" and _ISOLATED.fullmatch(line.strip()):
        # Include just the preceding label with at most one blank line.
        # Keep the same bound as the arithmetic pass, even on long mail.
        prior = left - 1
        left = text.rfind("\n", max(0, right - 201), prior) + 1
        if not text[left:prior].strip() and left:
            left = text.rfind("\n", max(0, right - 201), left - 1) + 1
        if right - left > 200:
            return "", False
        line = text[left:right]
    # A copied chat clock can look like the amount on the left or put
    # digits into a fee label. Match only the row after the prefix. Keep
    # the actual offset and the full message for citations and conditions.
    body = _CHAT_START.sub("", line.lstrip())
    speaker = _speaker(body)
    if speaker and _cost_hint(body[speaker.end() :]):
        body = body[speaker.end() :]
    body = _NUMBERED.sub("", body).rstrip()
    body = body.rstrip(".!?;")
    suffix = _COST_SUFFIX.search(body)
    cell = body[: suffix.start()] if suffix else body
    match = _LEFT.fullmatch(cell) or _RIGHT.fullmatch(cell)
    # "Service fee 350 for ...". Recognize the possible cost,
    # without inferring a price or the nature of the fee.
    if (
        (part := _RIGHT.match(cell))
        and _COST_DETAIL.match(cell, part.end())
        and _possible_fee(part["label"].casefold())
    ):
        match = part
    if not match and (suffix or _cost_hint(cell)):
        # A qualification or dash can signal a cost which still needs
        # review. Never use this fallback to classify a price or add it.
        match = _DASH_RIGHT.fullmatch(cell)
    if not match or left + line.rindex(body) + match.start("token") != start:
        return "", False
    required = suffix is not None and suffix["term"].casefold() in {
        "required",
        "mandatory",
    }
    return without_address(match["label"]).casefold(), required


def named_chat_turn(line: str) -> tuple[str, str] | None:
    """Separate an optional transcript clock, a speaker and their message."""
    body = _CHAT_START.sub("", line.lstrip())
    if speaker := _speaker(body):
        return speaker[0].rstrip(" :\t"), body[speaker.end() :]
    return None


def statement_role(token: re.Match[str]) -> str | None:
    """Limit a worded price to one untruncated line from the seller."""
    text = token.string
    start = token.start()
    left = text.rfind("\n", max(0, start - 240), start) + 1
    if start - left > 240:
        return None
    before = text[left:start].lstrip()
    # Restore a line break inside "out the door" only. Keep the
    # attribution and never bridge a blank line or a different label.
    if left and re.match(r"(?:the[ \t]+)?door\b", before, re.IGNORECASE):
        prior = text.rfind("\n", max(0, left - 240), left - 1) + 1
        if left - prior <= 240:
            previous = text[prior : left - 1].strip()
            if re.search(r"\bout(?: the)?$", previous, re.IGNORECASE):
                before = previous + " " + before
    if stamp := _CHAT_START.match(before):
        if turn := named_chat_turn(before):
            name, before = turn
            if re.match(r"(?:you|buyer|me|customer)\b", name, re.IGNORECASE):
                return None
        else:
            before = before[stamp.end() :]
    return headline_role(token, before)


def printed_role(text: str, start: int) -> str | None:
    """Restrict misassignment without inferring that a total is all-inclusive."""
    raw, required = _cell_label(text, start)
    label = " ".join(raw.replace("-", " ").split())
    if _PRICE.fullmatch(label):
        return "selling_price"
    if _TOTAL.fullmatch(label):
        return "claimed_otd"
    if _PARTIAL.fullmatch(label):
        return "partial"
    # An explicit obligation constrains use of the amount even when the
    # product is unfamiliar. Keep its category for the buyer to review.
    if required or _REQUIRED_LABEL.fullmatch(label):
        return "required"
    if _possible_fee(raw) or _BARE_COST.fullmatch(label):
        return "charge"
    return None


def _possible_fee(label: str) -> bool:
    """A stand-alone fee row without a currency sign still merits review.

    Don't label it a dealer or government fee from this clue. The charge
    may be optional, estimated or already reflected elsewhere.
    """
    label = _RATE.sub("", _DURATION.sub("", label))
    return bool(_ITEM.fullmatch(label) or _CHARGE.search(label)) and not re.search(
        r"[$0-9]|\b(?:phone|zip|vin|stock|year|rebate|discount|credit|waived)\b", label
    )


def _net_price(listed: Decimal, discounts: list[Decimal], price: Decimal) -> bool:
    return bool(
        listed and price and all(discounts) and listed - sum(discounts) == price
    )


def _sum_items(rows: list[WrittenLine]) -> Decimal | None:
    """Check each reference equation before adding the final priced items.

    A discount in the MSRP section must be reflected in a separate selling
    price. Neither it nor a running subtotal is another item on the bill.
    Never try combinations until one agrees with the printed total.
    """
    kinds = [row.kind for row in rows]
    if "discount" in kinds:
        price = kinds.index("price")
        if (
            price < 2
            or kinds[:price] != ["list"] + ["discount"] * (price - 1)
            or kinds.count("list") != 1
            or kinds.count("discount") != price - 1
            or not _net_price(
                rows[0].amount, [r.amount for r in rows[1:price]], rows[price].amount
            )
        ):
            return None

    if "subtotal" in kinds:
        subtotal = kinds.index("subtotal")
        if (
            kinds.count("subtotal") != 1
            or kinds[-1] != "total"
            or kinds.index("price") > subtotal
            or "charge" not in kinds[:subtotal]
            or "charge" not in kinds[subtotal:]
        ):
            return None

    running = Decimal(0)
    for row in rows:
        if row.kind in {"price", "charge"}:
            running += row.amount
        elif row.kind == "credit":
            running -= row.amount
        elif row.kind == "subtotal" and (running <= 0 or row.amount != running):
            return None
    return running


def _right_cell(text: str, start: int = 0) -> re.Match[str] | None:
    """A trailing accounting minus is meaningful on a discount row only."""
    if not text.endswith(("-", "−")):
        return _RIGHT.fullmatch(text, start)
    match = _RIGHT.fullmatch(text[:-1].rstrip(" \t"), start)
    if match and not match["sign"] and not match["close"]:
        label = " ".join(match["label"].casefold().split())
        if _DISCOUNT.fullmatch(label):
            return match
    return None


def _physical_rows(source: str):
    """Preserve the exact span when a PDF puts an amount beneath its label."""
    physical = source.split("\n")
    index = 0
    while index < len(physical):
        first = index
        text = physical[first].strip()
        index += 1
        if not text:
            continue
        after = index
        if after < len(physical) and not physical[after].strip():
            after += 1
        if (
            after < len(physical)
            and len(text) <= 120
            and re.match(r"^(?:[1-9]\d?[.)]\s+)?[A-Za-z]", text)
            and not _right_cell(text)
            and _ISOLATED.fullmatch(physical[after].strip())
        ):
            index = after + 1
            text = "\n".join(physical[first:index]).strip()
        yield first + 1, text


@dataclass(frozen=True, slots=True)
class WorksheetRow:
    text: str
    kind: str
    amount: Decimal
    start: int
    label_start: int
    # A local breakdown must be verified from these exact cells.
    parts: tuple[int, ...] = ()


_SUMMARY = {
    "subtotal": "running",
    "sub total": "running",
    "total taxable": "taxable",
    "taxable total": "taxable",
    "taxable subtotal": "taxable",
    "total before tax": "pretax",
    "total fees": "fees",
    "total of fees": "fees",
    "total of the fees": "fees",
    "total taxes and fees": "taxes_and_fees",
    "total taxes & fees": "taxes_and_fees",
    "taxes and fees": "taxes_and_fees",
    "taxes & fees": "taxes_and_fees",
}


def _reference_row(source: str, line_start: int, text: str) -> WorksheetRow | None:
    """Only accept a complete row with a known, unqualified label."""
    if len(text) > 180:
        return None
    numbered = _NUMBERED.match(text)
    offset = numbered.end() if numbered else 0
    body = text.removesuffix(".")
    match = _right_cell(body, offset) or _LEFT.fullmatch(body, offset)
    if not match or bool(match["close"]) != (match["sign"] == "("):
        return None
    label = " ".join(match["label"].casefold().split())
    signed = bool(match["sign"])
    kind = _kind(label, signed)
    if kind not in {"list", "price", "discount"}:
        if signed or not (summary := _SUMMARY.get(label)):
            return None
        kind = summary
    base = source.index(text, line_start)
    return WorksheetRow(
        text,
        kind,
        Decimal(match["token"].lstrip("$").strip().replace(",", "")),
        base + match.start("token"),
        base + match.start("label"),
    )


def reference_rows(source: str) -> tuple[list[WorksheetRow], list[WrittenDiscount]]:
    """Reconcile the path from list price to selling price once, in order.

    A separate fee or a condition between the two ends prevents using
    any part of this breakdown as a second deduction. A later credit
    still needs separate evidence, even if the amount matches.
    """
    if not re.search(
        r"(?i)\b(?:sub ?total|total|fees|msrp|m\.[ \t]*s\.[ \t]*r\.[ \t]*p|list|sticker)\b",
        source,
    ):
        return [], []
    starts = [0, *(m.end() for m in re.finditer("\n", source))]
    references = []
    discounts = []
    listed: Decimal | None = None
    reductions: list[WorksheetRow] = []
    interrupted = False
    for line, text in _physical_rows(source):
        row = _reference_row(source, starts[line - 1], text)
        if row and (row.kind == "list" or row.kind in _SUMMARY.values()):
            references.append(row)
        if row and row.kind == "list":
            listed, reductions, interrupted = row.amount, [], False
        elif listed is None:
            continue
        elif row and row.kind == "discount":
            reductions.append(row)
        elif row and row.kind == "price":
            verified = not interrupted and _net_price(
                listed, [r.amount for r in reductions], row.amount
            )
            for cut in reductions:
                discounts.append(
                    WrittenDiscount(
                        cut.amount,
                        cut.start,
                        cut.text,
                        "included" if verified else "unverified",
                    )
                )
            listed = None
        else:
            interrupted = True
    return references, discounts


_CHARGE_LABEL = re.compile(
    r"(?:(?:(?:dealer|processing|doc|document|documentation|county|permit|"
    r"registration|filing|admin|government|dmv|state|local|transportation|handling|"
    r"preparation|title|license|vehicle|electronic|service) ){0,4}(?:fees?|charge)|"
    r"(?:state |county |vehicle |sales |local |highway use |title ad valorem ){0,3}tax|tavt|"
    r"(?:(?:title|registration|plates?|tags?|license)(?: and | */ *|, *)){0,3}"
    r"(?:title|registration|plates?|tags?|license)|"
    r"doc|(?:window )?tint|wheel locks|safety inspection|dealer prep|"
    r"required (?:package|protection|accessories)|vin etching)"
)


_DEALER_ITEM = re.compile(
    r"(?:dealer )?(?:doc(?:ument|umentation|umentary)?|processing|admin(?:istrative)?) fee",
    re.IGNORECASE,
)


def _priced_dealer_item(line: str) -> bool:
    """A plural section heading needs an actual item immediately below."""
    if len(line) > 100:
        return False
    line = line.strip()
    cell = _LEFT.fullmatch(line) or _RIGHT.fullmatch(line)
    return bool(
        cell
        and not cell["sign"]
        and not cell["close"]
        and _DEALER_ITEM.fullmatch(cell["label"])
    )


# A written addition in a fee field needs *both* amounts supported.
# The form reader supplies the exact locations of a fully parsed pair.
FEE_SUM = re.compile(
    r"[ \t]*(?:[-•] +)?(?:(?P<dealer>dealer fees)|title (?:and|&) registration)"
    r"[ \t]*:[ \t]*(?:\r?\n[ \t]*)?(?P<body>[^+\n]*\+.*)",
    re.IGNORECASE,
)


def unpriced_rows(source: str, *, filled: set[int] | None = None) -> list[str]:
    """An isolated fee label can be the only trace of a lost invoice cell."""
    missing = []
    lines = source.split("\n")
    for number, text in _physical_rows(source):
        if filled and number in filled:
            continue
        if (
            text.casefold() == "dealer fees:"
            and number < len(lines)
            and _priced_dealer_item(lines[number])
        ):
            continue
        if "+" in text and FEE_SUM.fullmatch(text):
            missing.append(text)
            if len(missing) == 3:
                break
            continue
        if len(text) > 90 or "\n" in text:
            continue
        label = _NUMBERED.sub("", text).rstrip(" .·…:=-–—").casefold()
        words = " ".join(label.split())
        if (
            _CHARGE_LABEL.fullmatch(words)
            or _BARE_COST.fullmatch(re.sub(r"^(?:required|mandatory) ", "", words))
            or _ITEM.fullmatch(words)
            or _TIMED_TAG.fullmatch(label)
        ):
            missing.append(text)
            if len(missing) == 3:
                break
    return missing


# Recognize the *whole* row. Merely finding a date or postal code is
# insufficient when a pasted header shares a row with a price.
_STREET_ADDRESS = re.compile(
    r"(?:address: )?\d{1,6} [a-z][a-z .'-]{0,65} "
    r"(?:st|street|rd|road|ln|lane|avenue|ave|dr|drive|hwy|highway|blvd|"
    r"boulevard|parkway|pkwy|pike|way|court|ct|plaza)\.?,? "
    r"[a-z][a-z .'-]{0,49},? [a-z]{2} \d{5}(?:-\d{4})?"
    r"(?: (?:(?:tel|phone):? )?(?:\(?[2-9]\d{2}\)?[. -]?\d{3}[.-]\d{4}))?",
    re.IGNORECASE,
)
_ODOMETER = re.compile(
    r"(?:odometer:? )?(?:\d{1,6}|\d{1,3},\d{3}) (?:miles|mi\.?)", re.IGNORECASE
)
_RECORD = r"(?:quote|proposal|deal|worksheet) *(?:#|no\.?|id|number) *:? *(?=[a-z\d-]*\d)[a-z\d-]{1,24}"
_DAY = (
    r"(?:20\d{2}-[01]?\d-[0-3]?\d|[01]?\d[/-][0-3]?\d[/-](?:20)?\d\d|"
    r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|"
    r"aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?) [0-3]?\d,? 20\d\d)"
)
_CHAT_START = re.compile(
    rf"^\[?(?:(?:{_DAY}),?[ \t]+)?{_CLOCK}\]?[ \t]+(?:[-–—•][ \t]+)?",
    re.IGNORECASE,
)
_DATED_RECORD = re.compile(
    rf"(?:{_RECORD}|(?:{_RECORD} |buyer['’]?s order )?(?:quote )?(?:date:? )?{_DAY})",
    re.IGNORECASE,
)


_MILES = r"(?:\d{1,3},\d{3}|\d{1,6})(?:\.\d{1,2})?"
_DISTANCE = re.compile(
    rf"\b(?:odometer(?: reading)?|mileage|miles?|mi)\b[ \t]*:?[ \t]*{_MILES}\b|"
    rf"\b{_MILES}[ \t-]*(?:miles?|mi)\b",
    re.IGNORECASE,
)
_CALENDAR_DATE = re.compile(rf"\b{_DAY}\b", re.IGNORECASE)


# Only exclude a historical figure beside a separate, explicit selling
# price. A direction to use the old price is checked by scope_issues.
_QUOTED = rf"(?=\$){_VALUE}"
_SELLING_ROW = (
    rf"[ \t]*+(?:sale|selling|vehicle) price[ \t]*+[:=]?[ \t]*+(?P<sale>{_QUOTED})"
)
_END_ROW = r"\.?[ \t]*\r?$"
_FORMER = re.compile(
    rf"^{_SELLING_ROW}[ \t]+\((?:was|previously) (?P<old>{_QUOTED})\){_END_ROW}",
    re.IGNORECASE | re.MULTILINE,
)
_PRIOR = re.compile(
    rf"^[ \t]*+(?:yesterday|last (?:week|month)) this (?:one|vehicle|car) was (?P<old>{_QUOTED})"
    rf"\.?[ \t]*\r?\n{_SELLING_ROW}{_END_ROW}",
    re.IGNORECASE | re.MULTILINE,
)
_REDUCTION = re.compile(
    r"(?:^|[.!?][ \t]+)(?:my manager|we|i) (?:took|reduced|lowered) (?:it|the price) "
    rf"from (?P<old>{_QUOTED}) (?:down )?to (?P<new>{_QUOTED})\.?[ \t]*\r?\n"
    rf"(?:[ \t]*\r?\n)?{_SELLING_ROW}{_END_ROW}",
    re.IGNORECASE | re.MULTILINE,
)
_GIFT = re.compile(
    rf"\((?P<value>{_QUOTED}) value\) (?:is|are) (?:free|on us|included at no (?:cost|charge))"
    r"(?=[.!](?:\s|$)|[ \t]*(?:\r?\n|$))(?![.!\s]*(?:if|only|when|provided|with|subject to)\b)",
    re.IGNORECASE,
)


# A quoted difference in interest or savings cannot supply a missing
# vehicle fee. Exclude just that comparison, never another nearby amount.
_COMPARISON = (
    r"(?:it(?: is|['’]s| (?:would|will) (?:be|cost))|"
    r"you(?:['’](?:ll|d)| will| would)? (?:have|pay))"
)
_DENIED_CHANGE = (
    r"(?:we (?:do not|don['’]t|never) charge|"
    r"(?:the|your) (?:total|price) (?:will not be|won['’]t be|is not))"
)
_PAYMENT_DIFFERENCES = tuple(
    re.compile(rf"\b{before} (?P<value>{_VALUE}) {after}", re.IGNORECASE)
    for before, after in (
        (_COMPARISON, r"more in (?:interest|savings)\b"),
        (
            _COMPARISON,
            r"more per month (?:to finance|(?:if|when) you take out a loan)\b",
        ),
        (r"pay(?:ing)? cash,? (?:will )?save(?: you)?", r"in interest\b"),
        (r"pay(?:ing)? cash,? it(?:['’]s| is) not", r"more(?=[.!?;](?:\s|$)|$)"),
        (_DENIED_CHANGE, r"(?:more|higher) for cash\b"),
    )
)


def _supporting_values(text: str) -> set[int]:
    positions: set[int] = set()
    words = text.casefold()
    if "more" in words or "interest" in words or "higher" in words:
        for pattern in _PAYMENT_DIFFERENCES:
            positions.update(m.start("value") for m in pattern.finditer(text))
    if "$" not in text:
        return positions
    positions.update(m.start("value") for m in _GIFT.finditer(text))
    for pattern in (_FORMER, _PRIOR):
        positions.update(m.start("old") for m in pattern.finditer(text))
    for match in _REDUCTION.finditer(text):
        old, new, sale = (
            Decimal(match[name][1:].strip().replace(",", ""))
            for name in ("old", "new", "sale")
        )
        if old > new == sale > 0:
            positions.update((match.start("old"), match.start("new")))
    return positions


def non_price_positions(text: str) -> set[int]:
    """Exclude specific numeric spans from citations, even in mid-sentence.

    An otherwise unlabeled number can be used in a buyer correction. Its
    value alone doesn't make mileage, a date or a contact line a price.
    Preserve nearby charges, including ones on the very same line.
    """
    positions = context_positions(text)
    positions.update(_supporting_values(text))

    def note(match: re.Match[str]) -> None:
        positions.update(
            match.start() + m.start() for m in re.finditer(r"\d+", match[0])
        )

    for pattern in (_DISTANCE, _CONTACT, _CALENDAR_DATE, _DURATION):
        for match in pattern.finditer(text):
            note(match)
    for line in re.finditer(r"[^\n]+", text):
        body = line[0].lstrip()
        if index := _NUMBERED.match(body):
            positions.add(line.end() - len(body) + index.start("number"))
        stamp = _CHAT_START.match(body)
        if stamp and (speaker := _speaker(body[stamp.end() :])):
            offset = line.start() + len(line[0]) - len(body) + stamp.end()
            positions.update(
                offset + m.start() for m in re.finditer(r"\d+", speaker[0])
            )
        if len(line[0]) <= 220 and _STREET_ADDRESS.fullmatch(" ".join(line[0].split())):
            note(line)
    return positions


def _metadata(text: str) -> bool:
    if len(text) <= 220:
        header = " ".join(text.split())
        stock, _, area = header.partition(". ")
        if (
            _STOCK_HEADER.fullmatch(stock)
            and not _CHARGE.search(stock.casefold())
            and address_line(area)
        ):
            return True
        if (
            address_line(header)
            or record_line(header)
            or _DATED_RECORD.fullmatch(header)
            or _ODOMETER.fullmatch(header)
        ):
            return True
        if _STREET_ADDRESS.fullmatch(header):
            return not (_HAS_AMOUNT.search(header) or _CHARGE.search(header.casefold()))
    # Only treat formatted dates or phone numbers as metadata when no other
    # amount or charge could be hidden by removing the line.
    without_contact = _CONTACT.sub("", text)
    if without_contact != text and not re.search(r"\d", without_contact):
        return not (
            _HAS_AMOUNT.search(without_contact)
            or _CHARGE.search(without_contact.casefold())
        )
    if _HAS_AMOUNT.search(text) or _CHARGE.search(text.casefold()):
        return False
    if _STOCK_HEADER.fullmatch(text) or _ODOMETER_HEADER.fullmatch(text):
        return True
    if re.search(r"(?:^|\s)\d+$", text) and not _TRAILING_ID.search(text):
        return False
    return bool(_METADATA.match(text))


def written_lines(quote: Quote) -> WrittenLines | None:
    rows: list[WrittenLine] = []
    seen: set[str] = set()
    numbered = False
    for number, text in _physical_rows(quote.source):
        if _UNCLEAR.search(text):
            return None
        if "\n" not in text and _metadata(text):
            continue
        if _TIMED_TAG.fullmatch(text):
            return None
        match = None
        index = _NUMBERED.match(text)
        if len(text) <= 200:
            if index:
                match = _right_cell(text[index.end() :])
            else:
                right = _right_cell(text)
                if right and _TIMED_TAG.fullmatch(right["label"]):
                    match = right
                else:
                    match = _LEFT.fullmatch(text) or right
        if not match:
            if _MONEY.search(text) or (_cost_hint(text) and re.search(r"\d", text)):
                return None
            continue

        # A location or date can appear at the end of a longer
        # explanation. If it isn't a known standalone address row,
        # stop the column check instead of charging for those digits.
        offset = index.end() if index else 0
        if offset + match.start("token") in context_positions(text):
            return None
        raw = match["label"].casefold()
        if tax := verified_tax_row(text):
            # The calculation can contain the price twice. Only a tax
            # charge exactly at the printed cell can enter this column.
            if tax[0] != match.start("token"):
                return None
            raw = tax[1].casefold()
        label = " ".join(
            _YEARS.sub("", _RATE.sub("", _TAX_RATE.sub("", raw)))
            .replace("-", " ")
            .split()
        )
        if _TIMED_TAG.fullmatch(raw):
            # The number of days is part of the product, never its charge.
            label = re.sub(r"^\d+[ -]day[ -]", "", raw)
        if bool(match["close"]) != (match["sign"] == "("):
            return None
        negative = bool(match["sign"])
        if (
            not re.fullmatch(r"[a-z][a-z &/,.()']{0,99}", label)
            or label in seen
            or len(rows) >= 34
            or len(match["token"]) > 30
        ):
            return None
        kind = _kind(label, negative)
        if not kind:
            return None
        if index:
            if int(index["number"]) != len(rows) + 1 or (rows and not numbered):
                return None
            numbered = True
        elif numbered and kind != "total":
            return None
        seen.add(label)
        rows.append(
            WrittenLine(
                number=number,
                text=text,
                token=match["token"],
                kind=kind,
                amount=Decimal(match["token"].lstrip("$").strip().replace(",", "")),
            )
        )

    if not any(line.kind == "discount" for line in rows):
        # A standalone MSRP is a reference, never a substitute for the price.
        rows = [line for line in rows if line.kind != "list"]
    prices = [line.amount for line in rows if line.kind == "price"]
    totals = [line.amount for line in rows if line.kind == "total"]
    if (
        len(prices) != 1
        or len(totals) != 1
        or not prices[0]
        or not totals[0]
        or not any(line.kind == "charge" for line in rows)
        or quote.claimed_otd is not None
        and quote.claimed_otd != totals[0]
        or quote.selling_price is not None
        and quote.selling_price != prices[0]
    ):
        return None
    result = _sum_items(rows)
    if result is None or not 0 < result < 100_000_000:
        return None
    return WrittenLines(
        lines=rows, printed=totals[0], sum=result, difference=result - totals[0]
    )
