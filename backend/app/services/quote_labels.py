"""Attach written dollar amounts to explicit labels without crossing price rows."""

import re
from dataclasses import dataclass

from app.domain.buyer import ChargeKind
from app.services.quote_adjustments import (
    BEFORE_CONTRIBUTIONS,
    BENEFIT_AFTER,
    CASH_AFTER,
    FULL_PRICE,
)
from app.services.quote_balance import (
    BALANCE_AFTER,
    UNMATCHED_BALANCE,
    ZERO_CONTRIBUTION,
)
from app.services.quote_context import (
    DOLLAR_DIGITS,
    DOLLAR_NUMBER,
    DOT_LEADER,
    NON_PRICE_ESTIMATE,
    OTD_ROW,
    PRICE_JOIN,
    REFERENCE_LABEL,
    ROW_PREFIX,
    STATE_CODE,
    TOTAL_AREA,
    record_line,
)
from app.services.quote_coverage import GOVERNMENT_RATE, TAX_CHARGE
from app.services.quote_excerpts import DealerText
from app.services.quote_fee_fields import field_question
from app.services.quote_headlines import asking_price
from app.services.quote_products import (
    BEFORE_COST,
    CANCELLED,
    CANCELLED_BEFORE,
    LABEL,
    OPTION_SCOPE,
    UNCLEAR_SCOPE,
    lead_term,
    product_status,
)
from app.services.quote_tax import TAX_PREFIX

# A fixed-width printout may pad both the total and a blank row after it.
# No marker or qualifier starts with whitespace, so consume each run once.
_EXCLUSIONS = re.compile(
    r"\s*+[*†‡¹²³]*\s*+[,;]?\s*+\(?\s*+(?:plus\b|\+|excl(?:udes?|uding)?\b|before\b|"
    r"not includ(?:ed|ing)\b|does(?: not|n't) include\b|without\s+(?:tax|fees?|ttl)\b|"
    r"after (?:your |a |the )?(?:\$?[\d,.]+ )?(?:down|deposit|trade|cash down)\b|"
    r"subject to (?:additional |extra )?(?:fees?|taxes|dealer fees?)\b|"
    r"(?:less|net of|including|with) (?:your |a |the )?(?:\$?[\d,.]+ )?(?:down|deposit|cash down)\b|"
    r"(?:approx|est(?:imate|imated)?)\b|"
    r"(?:tax(?:es)?|title|registration|fees?|ttl|dmv)\b[^.\n]{0,35}?"
    r"\b(?:extra|excluded|additional|not included)\b)",
    re.IGNORECASE,
)
_OTHER_PRICE = re.compile(
    r"\b(?:msrp|m\.s\.r\.p\.?|sticker price|list price|advertised price|monthly payment|amount financed|"
    r"payment|cash down|total due (?:today|at signing)|deposit|loan balance|"
    r"trade(?:[ -]?in)? (?:value|allowance|payoff|appraisal|(?:is )?worth)|"
    r"value of (?:your |the )?trade|interest charge|budget|customer offered|"
    r"(?:you (?:are|were)|you['’]re) asking(?: for)?|"
    r"(?:blue book|insurance|market|resale|appraised) value|starting bid|target(?: price)?|"
    r"payoff|loan amount|balance due|(?:would|could|will) finance|sticker)\s*(?:will be|is|was|of)?\s*[#:=-]?\s*$",
    re.IGNORECASE,
)
_IDENTIFIER = re.compile(
    rf"(?:{REFERENCE_LABEL}|\b(?:model year|reference(?: number)?|mileage|"
    r"(?:zip|postal)(?: code)?|stock(?: number)?|phone))"
    r"\s*(?:will be|is|of)?\s*[#:=-]?\s*$",
    re.IGNORECASE,
)
_CREDIT = re.compile(
    r"(?:[-−]\s*\$?|\b(?:discount|rebate|credit)\s*(?:of|:|=)?)\s*$", re.IGNORECASE
)
_ESTIMATE = re.compile(
    r"\b(?:approx(?:\.|imate|imately)?|est(?:\.|imate|imated)?|not (?:a|an)|"
    r"projected|possible|target|monthly|hypothetical|starting at|proposed|around|waived|waiving|up to|save)"
    rf"(?: (?:cash|the|your|final))?[: ]*{ROW_PREFIX}$",
    re.IGNORECASE,
)
_SELLING_PRICE = (
    r"(?:selling|sales?|vehicle|agreed|cash|purchase|discounted|base|net) price"
)
_MARKERS = (
    ("claimed_otd", OTD_ROW),
    ("selling_price", _SELLING_PRICE),
    ("advertised_price", r"(?:advertised|internet|online) price"),
    # Prefer the whole label over its "tax" suffix. A pass-through of
    # the dealer's own inventory tax cannot establish buyer sales tax.
    ("dealer", r"dealer(?:'s|s')? (?:vehicle )?inventory tax"),
    (
        "government",
        (
            rf"{STATE_CODE} sales tax|(?:{TAX_PREFIX}|vehicle |government ){TAX_CHARGE}"
            r"(?:[, ]+title[, ]+(?:and |& )?(?:license|registration)|"
            r"(?: and | & | */ *)(?:registration|title|license))?|"
            r"title, transfer,? (?:and|&) filing fees?|"
            r"(?:title|dmv)(?: and | & | */ *)(?:(?:new )?(?:license )?plates?|license|registration|tags?)|"
            r"registration (?:and|&) (?:new )?(?:license )?plates?|"
            r"(?:registration|tags?)(?: and | & | */ *)title|tags?(?: fees?)?|"
            r"tt&?l|t&l|title|registration|license|dmv|government fees?|"
            r"(?:license )?plates?(?: filing| fees?)?"
        ),
    ),
    (
        "dealer",
        (
            r"(?:(?:dealer )?(?:doc(?:umentation|ument|umentary)?|processing|admin(?:istrative)?|"
            r"filing|electronic filing|(?:home )?delivery|transport to your home|conveyance|handling)|destination(?: (?:and|&) handling)?|"
            r"freight|reconditioning|(?:dealer )?market adjustment|dealer markup|additional charge|"
            r"(?:mandatory|required) adjustment|dealer prep|dealer)\.?(?: fees?| charges?| costs?)?"
        ),
    ),
    ("addon", LABEL),
)
# Scope checks must recognize every labeled charge this reader can use,
# including a dealer product or tax without an explicit currency sign.
COST_LABEL = "(?:" + "|".join(pattern for _, pattern in _MARKERS) + ")"

# Match a short label immediately before a number. Deliberately skip amounts
# embedded in names, installment terms and qualifiers such as "starting at".
_QUALIFIERS = {
    "government": GOVERNMENT_RATE,
    "dealer": r"(?: \(vit\))?",
    # Match the complete price clause before considering "freight"
    # as a label for a separate dealer charge.
    "selling_price": (
        r"(?: for (?:vin )?[A-HJ-NPR-Z0-9]{17}|,? (?:freight|destination) included|"
        r" \((?:freight|destination) included\)| including (?:freight|destination))?"
    ),
    "claimed_otd": (
        rf"(?:(?P<cash_row> \(cash\))|{TOTAL_AREA}{PRICE_JOIN}| shown| {BEFORE_CONTRIBUTIONS}| (?:with|after) (?:that |the )?"
        r"(?:military |college |financing )?(?:incentive|rebate))?"
    ),
}

_CREDIT_AFTER = re.compile(
    r"^(?:(?:dealer|factory|military|cash|tax|sales tax|loyalty|trade[- ]?in|doc(?:umentation)?) )?"
    r"(?:discount|rebate|credit|incentive|coupon|savings|off)\b|^dealer cash\b",
    re.IGNORECASE,
)
_OTHER_AFTER = re.compile(
    r"^(?:msrp|m\.s\.r\.p\.?|sticker price|list price|(?:monthly |down |initial )?payments?|"
    r"(?:refundable |non-?refundable |holding )?deposit|cash down|loan balance|"
    r"trade(?:[ -]?in)?(?: value| allowance| equity)?|offered for (?:a |your )?trade|"
    r"interest|finance charge|amount financed)\b",
    re.IGNORECASE,
)
# PDF copy and paste can put all the labels before a separate column of
# numbers. A single wrapped value can still follow its label, but the first
# of several detached amounts has no reliable association in plain text.
_DETACHED_NEXT = re.compile(
    r"^[^\S\r\n]*[\r\n]\s*[$(+-]?\s*\$?\s*[\d,]{1,12}(?:\.\d{1,2})?"
    r"[\s)*†‡]*?(?=$|[\r\n])"
)
_WRAPPED = re.compile(r"[\r\n]\s*$")
_CALENDAR = re.compile(
    r"(?:\d[-/]|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z.]* \d{1,2},? )$",
    re.IGNORECASE,
)
_ILLUSTRATION = re.compile(
    r"\b(?:estimated payment|(?:remaining )?balance(?: due)?) (?:after|with) (?:your |a )?"
    r"\$?[\d,.]+ (?:trade[ -]?in|down(?: payment)?|deposit)(?: (?:is|will be))?$",
    re.IGNORECASE,
)
_SIMPLY_OPTIONAL = re.compile(r"\boptional (?:[\w-]+ ){0,4}[\w-]+:?$", re.IGNORECASE)
# "Delivery" can describe when the balance is payable. It is only a fee
# label by itself when the preceding words do not describe a payment.
_PAYMENT_TIMING = re.compile(
    r"\b(?:due|payable|payment|pay|owe[ds]?|balance|cash|total|amount)"
    r" (?:on|upon|at|by|before|after|prior to)(?: the| vehicle)? $",
    re.IGNORECASE,
)
_WRITTEN_TOTAL = r"(?:total|otd|out[ -]the[ -]door(?: total)?)"
_CORRECTION = re.compile(
    rf"\b(?:{_WRITTEN_TOTAL} should (?:read|be)|corrected {_WRITTEN_TOTAL})"
    r"(?: is| of| will be)? *[:=-]?$",
    re.IGNORECASE,
)
# A conversational update can refer to the attached worksheet without
# providing a second complete worksheet. Treat it only as counterevidence.
_UPDATE = re.compile(
    r"\b(?:(?:new|updated|revised|current) (?:total(?: price)?|price|figure)"
    r"(?: is| of| for [\w#-]{2,24})?|"
    r"(?:price|total(?: price)?|otd) (?:is|(?:has )?changed to)|"
    r"(?:revised|updated|corrected|dropped|reduced|increased) to|now asking|"
    r"we(?:'re| are) at|we can do|(?:it(?:'s| is)|is|are) now|now) *[:=-]?$",
    re.IGNORECASE,
)
_PLAIN_PRICE = re.compile(r"\b(?:our )?price is *[:=-]?$", re.IGNORECASE)
_VEHICLE_OFFER = re.compile(
    r"\b(?:we(?:'re| are) at|we can do|(?:our )?price is)$", re.IGNORECASE
)
_FOR_VEHICLE = re.compile(
    r"^[ \t]+for the (?:car|vehicle)(?=[ \t]+plus[ \t]+\$[\d,]{1,10}(?:\.\d{1,2})?[ \t]+"
    r"(?:doc(?:umentation)? fee|sales tax|title|registration|dealer fee)\b)",
    re.IGNORECASE,
)
# Only allow a repetition next to its labeled row. A cover note or a
# wrapped "out the door" on the next line still challenges the old total.
_NEXT_SALE_ROW = re.compile(
    rf"^\.?[ \t]*\r?\n[ \t]*{_SELLING_PRICE}\b[ \t]*[:=]?[ \t]*\$?\d",
    re.IGNORECASE,
)
_SALE_UPDATE = re.compile(
    r"\b(?:selling|sales?|vehicle|purchase|base) price (?:is now|now|(?:has )?changed to) *[:=-]?$",
    re.IGNORECASE,
)
_UPDATE_AFTER = re.compile(
    r"^[ \t]+(?:(?:cash )?(?:out[ -]the[ -]door|o\.?t\.?d|drive[ -]away|all[ -]in)\b"
    r"(?![ \t]+(?:target|budget|limit|goal)\b)|(?:for|on) [\w#-]{2,24} now\b)",
    re.IGNORECASE,
)
_OTHER_UPDATE = re.compile(
    r"\b(?:mileage|miles|odometer|stock|zip|msrp|budget|target|limit|goal|deposit|"
    r"payment|loan|balance|discount|credit|trade|rebate|fee|tax|savings|down)"
    r"(?: (?:is|are|of|at|value|price|was|will be|has been)){0,3} *[:=-]? *$",
    re.IGNORECASE,
)
_NON_PRICE_UPDATE = re.compile(
    r"^[ \t]*(?:mi|miles?|km|lbs?|pounds?|units?|points?|rpm|hours?|days?|"
    r"payments?|deposits?|down|off|discount|rebate|credit|msrp|trade|in savings|cash back)\b",
    re.IGNORECASE,
)
_TOTAL_QUALIFIER = re.compile(r"\b(?:total|combined|full) $", re.IGNORECASE)
_FEES = ("government", "dealer", "addon")
_MODIFIER = r"(?:(?:required|mandatory|optional|removable) )?"


def _name(kind: str, pattern: str) -> str:
    prefix = _MODIFIER if kind in ("government", "dealer") else ""
    # A word boundary before the last period of O.T.D. can detach
    # “for 85004 plus tax” and silently drop the exclusion.
    boundary = r"(?!\w)" if kind == "claimed_otd" else r"\b"
    return rf"(?P<name>{prefix}(?:{pattern})){boundary}"


_PREFIX = [
    (
        kind,
        re.compile(
            r"\b"
            + _name(kind, pattern)
            + _QUALIFIERS.get(kind, "")
            + r"(?: fee| fees| cost| total)?"
            + (BEFORE_COST if kind in _FEES else "")
            + (r"(?P<pause>,)?" if kind == "addon" else "")
            + (
                r"(?: is| are| of| at| for| comes to)?"
                if kind == "government"
                else r"(?: is| of| at| for| comes to)?"
            )
            + (
                rf" *(?:[:=•|]| -|{DOT_LEADER})? *\(?$"
                if kind in _FEES
                else rf"\s*(?:[:=]|{DOT_LEADER})?\s*$"
            ),
            re.IGNORECASE,
        ),
    )
    for kind, pattern in _MARKERS
]
_SUFFIX = [
    (
        kind,
        re.compile(
            (
                r"(?:cash )?"
                if kind == "claimed_otd"
                else r"(?:(?:for|in) )?"
                if kind in _FEES
                else ""
            )
            + _name(kind, pattern)
            + (rf"(?P<area>{TOTAL_AREA})?" if kind == "claimed_otd" else "")
            + (r"(?: fees?)?" if kind == "government" else "")
            + (_QUALIFIERS[kind] if kind in ("government", "dealer") else "")
            + (r"(?!\s*(?::|=|is\b|\$|\d))" if kind not in _FEES else ""),
            re.IGNORECASE,
        ),
    )
    for kind, pattern in _MARKERS
]
# A printed amount can keep its own label inside a sentence or sum,
# without treating a number in free text as a price. Use the same names
# as the worksheet reader. The buyer still has to enter these figures.
_LIST_START = re.compile(
    r"(?:^[ \t]*|(?:[,;.!?+]| and)[ \t]+)"
    r"(?:(?:(?P<intro>that['’]?s|that is|how i get there:)|(?:then )?we have(?: a)?|a|"
    r"(?P<car>car|vehicle))[ \t]+)?\Z",
    re.IGNORECASE | re.MULTILINE,
)
_LIST_END = re.compile(
    r"(?=[ \t]*(?:$|[\r\n]|[;!?+]|[.,](?!\d)|and[ \t]+(?:a[ \t]+)?[$0-9]))",
    re.IGNORECASE,
)
_FIRST_COST = r"(?:(?:dealer )?doc(?:umentation)?(?: fee)?|(?:sales )?tax)"
_CAR_COST = re.compile(
    rf",[ \t]+(?:{_FIRST_COST}[ \t]+[$0-9]|"
    rf"\$?\d[\d,]{{0,8}}(?:\.\d{{1,2}})?[ \t]+{_FIRST_COST}\b)",
    re.IGNORECASE,
)
_FOR_CAR = re.compile(r"for the (?:car|vehicle)\b", re.IGNORECASE)
_JOINT_TAX = re.compile(
    r"(?:for )?(?:tax,? )?(?:title,? )?(?:registration|title) and (?:reg|tags?|plates?|registration)\b",
    re.IGNORECASE,
)


def listed_role(token: re.Match[str]) -> str | None:
    """Constrain a correction to the role printed beside this exact number."""
    text = token.string
    start, end = token.span()
    lead = _LIST_START.search(text, max(start - 90, 0), start)
    if not lead:
        return None
    tail = text[end : end + 140]
    if lead["car"]:
        # “Car 1234” could be a stock number. Require money formatting
        # and a second, named cost in the same breakdown.
        money = token[0].startswith("$") or "." in token[0]
        return "selling_price" if money and _CAR_COST.match(tail) else None
    after = tail.lstrip(" \t")
    if not after or len(after) == len(tail):
        return None
    if (
        lead["intro"]
        and (car := _FOR_CAR.match(after))
        and _CAR_COST.match(after, car.end())
    ):
        return "selling_price"
    if (tax := _JOINT_TAX.match(after)) and _LIST_END.match(after, tax.end()):
        return "government"
    for kind, pattern in _SUFFIX:
        if kind not in {"selling_price", "government", "dealer"}:
            continue
        match = pattern.match(after)
        if (
            match
            and _LIST_END.match(after, match.end())
            and match["name"].casefold() != "dealer"
        ):
            return kind
    return None


_END_OF_FEE = re.compile(r"^\s*(?:$|[.,;!?|•+]|(?:and|plus|with)\b)", re.IGNORECASE)

# Require a price context. "My trade-in car $4,000" and a bare amount
# beside a model name cannot supply the agreed selling price.
_CAR_PRICE = re.compile(
    r"\b(?:final )?(?:cash |price )?breakdown\s*:\s*(?P<car>car)\s*[:=]?\s*$",
    re.IGNORECASE,
)
_VEHICLE_AD = re.compile(
    r"^(?:new|used|certified(?: pre[- ]owned)?) (?:19|20)\d\d "
    r"(?:[\w-]{1,24} ){1,6}(?:sedan|hatchback|suv|coupe|truck|wagon|minivan|convertible)$",
    re.IGNORECASE,
)
_AD_TAX = re.compile(r"^\s*(?:plus\b|\+)\s*(?:sales )?tax(?:es)?\b", re.IGNORECASE)
_AD_CONTRIBUTION = re.compile(
    r"\b(?:months?|mo|payments?|down|trade|rebate|discount|off|msrp|balance)\b",
    re.IGNORECASE,
)
_NON_PRICE = re.compile(
    r"^[^\S\r\n]*(?:rebate|discount|off|incentive|credit|savings|cash back|"
    r"for \d{1,3} (?:mo|months?)|payment|deposit|cash down)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True, slots=True)
class Label:
    group: str
    name: str
    start: int
    end: int
    charge: ChargeKind | None = None
    conflicting: bool = False
    included: bool = False


def _fee(
    text: str,
    kind: str,
    name: str,
    start: int,
    end: int,
    *cues: str | None,
) -> Label:
    end, required, optional = product_status(text, end, name.split()[0], *cues)
    if required and optional:
        return Label("addon", name, start, end, "unknown", conflicting=True)
    if kind == "addon" or optional:
        charge: ChargeKind = (
            "optional" if optional else "addon" if required else "unknown"
        )
        if optional:
            after = text[end : end + 120]
            if scope := OPTION_SCOPE.match(after):
                return Label(
                    "addon",
                    name,
                    start,
                    end + scope.end(),
                    charge,
                    included=bool(scope["included"]),
                )
            if UNCLEAR_SCOPE.match(after):
                return Label("addon", name, start, end, charge, included=True)
        return Label("addon", name, start, end, charge)
    return Label(kind, name, start, end, "dealer" if kind == "dealer" else "government")


# An email can wrap "plus taxes" onto a line of its own. Preserve the
# exclusion, but don't read a new sentence about hours, delivery dates
# or an optional trade as part of the price label.
_SEPARATE_LINE = re.compile(
    r"^[ \t]*[\r\n]\s*(?:before (?:you|we) |plus you |excluding holidays\b|"
    rf"{NON_PRICE_ESTIMATE}|not including any trade[ -]?in "
    r"you may have\b|\+ free |down payment (?:is )?not (?:needed|required))",
    re.IGNORECASE,
)
_ROW_SEPARATOR = re.compile(rf"[ \t]*(?:(?:[:–—-]|{DOT_LEADER})[ \t]*)?")


_START_ROW = re.compile(r"^[ \t*•]*\Z", re.MULTILINE)
_END_ROW = re.compile(r"[ \t]*[.!]?[ \t]*\r?$", re.MULTILINE)


def _total_row(text: str, start: int, end: int) -> bool:
    # "TOTAL OTD (cash)" and "$30,500 total OTD" are worksheet labels.
    # Don't take them out of a longer statement, a bid or a payment.
    return bool(
        _START_ROW.search(text, max(start - 48, 0), start)
        and "\n" not in text[start:end]
        and _END_ROW.match(text, end)
    )


def _excluded_total(after: str) -> bool:
    if _SEPARATE_LINE.match(after) or ZERO_CONTRIBUTION.match(after):
        return False
    return bool(_EXCLUSIONS.match(after) and not FULL_PRICE.match(after))


def _possible_update(
    before: DealerText, token: re.Match[str], after: str
) -> Label | None:
    prefix = before.normal
    if _NON_PRICE_UPDATE.match(after):
        return None
    if _SALE_UPDATE.search(prefix):
        return Label("sale_update", "", token.start(), token.end())
    # A vehicle price before separately itemized charges is a component,
    # even if introduced with "we're at" like an update to the final total.
    if (
        token[0].startswith("$")
        and (offer := _VEHICLE_OFFER.search(prefix))
        and before.at_clause_start(offer.start())
        and (vehicle := _FOR_VEHICLE.match(after))
    ):
        return Label(
            "selling_price",
            vehicle[0].strip(),
            token.start(),
            token.end() + vehicle.end(),
        )
    if (
        (plain := _PLAIN_PRICE.search(prefix))
        and before.at_clause_start(plain.start())
        and _NEXT_SALE_ROW.match(after)
    ):
        return Label("plain_price", "", token.start(), token.end())
    update = _UPDATE.search(prefix)
    if update:
        prefix = prefix[: update.start()]
    if not _UPDATE_AFTER.match(after):
        # Bare, small counts need a clear price label.
        digits = token["number"].split(".")[0].replace(",", "")
        if not update or (
            len(digits) < 4 and not token["thousands"] and not token[0].startswith("$")
        ):
            return None
    if _OTHER_UPDATE.search(prefix):
        return None
    return Label("correction", "", token.start(), token.end())


def _removal(prefix: str, suffix: str, start: int, end: int) -> Label | None:
    if CANCELLED.match(suffix):
        return Label("cancelled", "", start, end)
    removed = CANCELLED_BEFORE.search(prefix)
    if not removed:
        return None
    # “Haven't waived” leaves an open cost, even if the label is
    # surrounded by other product denials. Don't guess its treatment.
    negated = re.search(
        r"(?:\b(?:not|never)|n't)(?: yet)?\s*$",
        prefix[: removed.start()],
        re.IGNORECASE,
    )
    return Label("unresolved" if negated else "cancelled", "", start, end)


_PRICED_ROW = re.compile(
    rf"[ \t]*(?:\$[ \t]*{DOLLAR_NUMBER}|{DOLLAR_DIGITS}\.[0-9]{{2}})(?=[ \t])"
)


def _already_priced(text: str, edge: int, start: int) -> bool:
    # An unfamiliar modifier can prevent the previous amount from getting
    # a name. Never carry the tail of a priced row onto the next amount.
    if not _WRAPPED.search(text[edge:start]):
        return False
    first = text.rfind("\n", 0, edge) + 1
    return bool(_PRICED_ROW.match(text, first, edge))


def label_amount(
    text: str,
    token: re.Match[str],
    consumed: int,
    *,
    column_dash: bool = False,
    answer_end: int | None = None,
    addend: str | None = None,
) -> Label:
    start, end = token.span()
    left = max(consumed, start - 192)
    prefix = text[left:start]
    if column_dash:
        prefix = prefix.rstrip()[:-1]
    if answer_end is not None and left < answer_end < start:
        # Only in this token’s prefix. End the label before the question
        # mark or registration ZIP. Preserve every earlier character and
        # keep the original text for citations and all term checks.
        prefix = text[left:answer_end] + ":"
    elif field_question(prefix):
        return Label("unresolved", "", start, end)
    before = DealerText(prefix)
    after = text[end : end + 160]
    excluded = Label("excluded", "", start, end)
    if UNMATCHED_BALANCE.search(before.normal):
        return Label("unresolved", "", start, end)
    if other := _CORRECTION.search(before.normal):
        edge = left + before.original_at(other.start())
        return Label("correction", "", edge, end)
    for kind, pattern in _PREFIX:
        match = pattern.search(before.normal)
        if not match:
            continue
        prefix = before.normal[: match.start()]
        if kind == "government" and re.search(
            r"\b(?:before|excluding) $", prefix, re.IGNORECASE
        ):
            # A total before tax is not itself a tax payment. Standalone
            # summary rows are reconciled separately from prose here.
            return Label("unlabeled", "", start, end)
        if kind == "addon" and match["pause"] and not OPTION_SCOPE.match(after):
            continue
        if kind == "addon" and (removal := _removal(prefix, after, start, end)):
            return removal
        if (
            _ESTIMATE.search(prefix)
            or (
                kind in {"advertised_price", "selling_price"}
                and _NON_PRICE.match(after)
            )
            or CANCELLED.match(after)
            or (kind == "claimed_otd" and _excluded_total(after))
        ):
            return excluded
        if match["name"].casefold() == "delivery" and _PAYMENT_TIMING.search(prefix):
            return excluded
        if match["name"].casefold() in {
            "cash price",
            "purchase price",
        } and _TOTAL_QUALIFIER.search(prefix):
            # This is a possible total. It must not replace the selling
            # price, and only the buyer can confirm it covers all costs.
            return Label("unlabeled", "", start, end)
        edge = left + before.original_at(match.start())
        if (
            kind == "claimed_otd"
            and match["cash_row"]
            and not _total_row(text, edge, end)
        ):
            # A total in running text can still supersede another price.
            return Label("correction", "", edge, end)
        # A price subject can sit immediately above a vehicle description,
        # and "price for 2027 CX-5" names the car, not its price.
        if (
            kind in {"claimed_otd", "selling_price", "advertised_price"}
            and re.fullmatch(r"(?:19|20)\d\d", token[0])
            and (
                before.normal.lower().endswith(" for")
                or _WRAPPED.search(text[edge:start])
            )
            and re.match(r"[ \t]+[A-Za-z]{2,}", after)
        ):
            return excluded
        if (
            kind in {"claimed_otd", "selling_price"}
            and before.normal.lower().endswith(" for")
            and re.fullmatch(r"[0-9]{5}", token[0])
        ):
            # No other amount bound this location to a price. Keep it
            # out of the worksheet, but don't ignore a possible revision.
            return Label("possible_zip", "", edge, end)
        if kind in _FEES and _already_priced(text, edge, start):
            continue
        if _WRAPPED.search(text[edge:start]) and _DETACHED_NEXT.match(after):
            return Label("unlabeled", "", start, end)
        if kind in _FEES:
            lead = (
                lead_term(before.normal[: match.start()]) if kind == "addon" else None
            )
            if lead:
                edge = left + before.original_at(lead.start())
            if before.normal.endswith("-") and not text[start - 1].isspace():
                return Label("credit", "", start, end)
            if before.normal.endswith("("):
                if not after.startswith(")") or (kind != "addon" and not match["term"]):
                    # A buyer cannot turn a parenthesized deduction into
                    # a charge by entering the unsigned digits again.
                    return Label("unresolved", "", start, end)
                end += 1
            return _fee(
                text,
                kind,
                match["name"],
                edge,
                end,
                match["term"],
                lead[0].strip() if lead else None,
            )
        return Label(kind, match["name"], edge, end)

    if token[0].startswith("$") and not _NON_PRICE.match(after):
        if car := _CAR_PRICE.search(before.normal):
            edge = left + before.original_at(car.start("car"))
            return Label("selling_price", car["car"], edge, end)
        # Only a vehicle headline followed by an explicit plus-tax clause.
        # This value is a lead and cannot serve as quote evidence.
        if (
            start <= 192
            and _AD_TAX.match(after)
            and _VEHICLE_AD.fullmatch(DealerText(text[:start]).normal)
            and not _AD_CONTRIBUTION.search(text[:start] + after.split(".")[0])
        ):
            return Label("advertised_price", "", 0, end)

    if _OTHER_PRICE.search(before.normal) or _ESTIMATE.search(before.normal):
        return excluded
    if _IDENTIFIER.search(before.normal):
        return (
            Label("unresolved", "", start, end)
            if token[0].startswith("$")
            else excluded
        )
    if _CREDIT.search(before.normal):
        return Label("credit", "", start, end)

    # An amount-first label needs a currency sign and sits on the same row.
    # A newline can introduce a different field, e.g. "$25,000\nTax $900".
    # A named term in a sum cannot silently serve as another field
    # when its printed label is unknown.
    unlabeled = Label("unresolved" if addend else "unlabeled", "", start, end)
    # Do not let an ID, date or separate payment supply a missing field merely
    # because it happens to have the same digits as a worksheet amount.
    if not token[0].startswith("$") and (
        _CALENDAR.search(text[max(0, start - 24) : start])
        or (
            re.fullmatch(r"(?:19|20)\d{2}", token[0])
            and re.match(r" [A-Za-z]{2,}", after)
            and not asking_price(before.original, after)
        )
    ):
        return excluded
    if (
        _ILLUSTRATION.search(DealerText(text[max(0, start - 100) : start]).normal)
        or CANCELLED.match(after)
        or _SIMPLY_OPTIONAL.search(before.normal)
        and re.match(r"[, ]*sold separately\b", after, re.IGNORECASE)
    ):
        return excluded
    # Preserve a whole labeled row if present. Otherwise a weak price cue
    # may still invalidate an older total, even without a dollar sign.
    unlabeled = _possible_update(before, token, after) or unlabeled
    separator = _ROW_SEPARATOR.match(after)
    if not separator or not separator.end():
        return unlabeled
    same_line = after[separator.end() :]
    if not same_line or same_line[0] in "\r\n":
        return unlabeled
    if addend and addend.casefold() == "price":
        return Label(
            "selling_price", addend, start, end + separator.end() + len(addend)
        )
    line = DealerText(addend or same_line.splitlines()[0])
    if BALANCE_AFTER.match(line.normal):
        return Label("unresolved", "", start, end)
    if _OTHER_AFTER.match(line.normal) or CASH_AFTER.match(line.normal):
        return excluded
    if _CREDIT_AFTER.match(line.normal) or BENEFIT_AFTER.match(line.normal):
        return Label("credit", "", start, end)
    # A bare number needs a complete label on its own row. A total
    # explicitly linked to a ZIP may also start a separate sentence.
    bare = not token[0].startswith("$")
    lead_in = text[text.rfind("\n", 0, start) + 1 : start].strip() if bare else ""
    if lead_in:
        if lead_in[-1] not in ".!?;":
            return unlabeled
        if record_line(lead_in):
            lead_in = ""
    for kind, pattern in _SUFFIX:
        match = pattern.match(line.normal)
        if not match:
            continue
        if bare:
            if kind == "claimed_otd" and match["area"]:
                if line.normal[match.end() :] not in ("", ".", "!"):
                    continue
            elif lead_in or match.end() != len(line.normal):
                continue
        edge = end + separator.end() + line.original_at(match.end() - 1) + 1
        remaining = text[edge : edge + 120]
        if (
            kind == "claimed_otd"
            and match["name"].casefold().startswith("total ")
            and not _total_row(text, start, edge)
        ):
            return Label("correction", "", start, edge)
        if kind == "addon" and (
            removal := _removal(before.normal, remaining, start, end)
        ):
            return removal
        if CANCELLED.match(remaining) or (
            kind == "claimed_otd" and _excluded_total(remaining)
        ):
            return excluded
        if kind in _FEES:
            lead = lead_term(before.normal) if kind == "addon" else None
            first = left + before.original_at(lead.start()) if lead else start
            label = _fee(
                text,
                kind,
                match["name"],
                first,
                edge,
                lead[0].strip() if lead else None,
            )
            # "dealer" alone could be a rebate. A fee label must be complete.
            if match["name"].casefold() == "dealer":
                continue
            if addend:
                return label if match.end() == len(line.normal) else unlabeled
            if not _END_OF_FEE.match(text[label.end : label.end + 40].split("\n")[0]):
                return unlabeled
            return label
        return Label(kind, match["name"], start, edge)
    return unlabeled
