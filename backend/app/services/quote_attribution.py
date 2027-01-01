"""Identify a price that belongs to a different offer in the same message.

Only a clear heading can put a whole worksheet in doubt. Otherwise require
a local connection to an actual price or charge. A reference to yesterday's
call, or a sentence saying that a new quote replaces an earlier one, is fine.
"""

import re
from decimal import Decimal

from app.domain.buyer import Issue
from app.services.quote_arithmetic import named_chat_turn
from app.services.quote_context import DOT_LEADER, OTD_LABEL, PRINTED_TOTAL, ROW_PREFIX
from app.services.quote_excerpts import DealerText, excerpt_at
from app.services.quote_labels import COST_LABEL
from app.services.quote_products import CANCELLED, LABEL

_DATE = r"(?:yesterday|last (?:week|month|year))"
_EARLIER = rf"(?:old|previous|earlier|first|last|original|former|prior|{_DATE}'s)"
_DECLINED = r"(?:denied|rejected|withdrawn|declined|expired|revoked|rescinded)"
_SHEET = (
    r"(?:offer|quote|bid|proposal|worksheet|breakdown|figures|prices?|numbers|pricing)"
)
_CAR = r"(?:car|vehicle|truck|suv|unit|one)"
_OTHER = (
    rf"(?:(?:(?:the|a) )?(?:other|different|similar|old|previous|first)|another) {_CAR}"
)
_SELLER = r"(?:(?:another|other|different) (?:dealer(?:ship)?|store)|competitor)"
_BUYER = r"(?:buyer|customer|you|me)"
_BUYER_BID = (
    r"(?:(?:buyer|customer) (?:asked for|requested|offered|proposed)|"
    r"(?:you|buyer|customer) said (?:you|they)(?: could| would|'d) (?:do|pay|offer))"
)
_OFFER = rf"(?:{_EARLIER}|{_DECLINED}) (?:cash |written |dealer )?{_SHEET}"
_PROPOSAL = r"(?:(?:buyer|customer)(?:'s)?|your) (?:request|offer|bid|proposal|counter[ -]?offer)"
# A fully itemized table can be an opening bid. Keep this pattern
# separate from named prices in prose ("we can match this price").
_BID_HEADING = (
    r"(?:(?:here are |these are )?(?:my|your) "
    r"(?:targets|(?:target|proposed|requested) (?:numbers|amounts|prices|figures))|"
    r"(?:you|the (?:buyer|customer)) proposed|"
    r"i(?: would|'d) like to pay(?: the following)?|"
    r"(?:can|could|would|will) you (?:match|accept) "
    r"(?:(?:this|the following)(?: (?:offer|quote|price))?|"
    r"these (?:numbers|figures|prices|amounts))\?)"
)
# Match only complete headings. The raw line break matters when a buyer
# label has no other text on its line. A chat question is not a heading.
_HEADING = re.compile(
    rf"(?:here(?:'s| is| was) )?(?:(?P<past>(?:our |the |my |your )?"
    rf"(?:{_OFFER}|{_SHEET} (?:from )?{_DATE})(?: (?:for|on) (?:stock )?[\w-]{{1,25}})?)|"
    rf"(?P<buyer>{_PROPOSAL}(?: was)?|{_BID_HEADING}|requested(?=:)|"
    r"as you wrote|these are the numbers you sent (?:me|us))|"
    rf"(?P<other>(?:the )?{_SELLER}(?:'s)? {_SHEET}|(?:for|on) {_OTHER}))"
    r"(?: \(for reference only\)| (?:below|for reference))?(?: *[:.-])?",
    re.IGNORECASE,
)
_SPEAKER = re.compile(
    rf"^[ \t]*(?:{_BUYER}(?: (?:said|wrote))?:|from:[ \t]*{_BUYER})[ \t]*\r?$",
    re.IGNORECASE | re.MULTILINE,
)
_REFERENCE = re.compile(
    rf"\b(?:this|these|that|those|above|below) (?:was|were|is|are) (?:the |our |my )?{_OFFER}\b|"
    rf"\b(?:that|this|the|our) (?:quote|offer|price) (?:is |was )?(?:no longer (?:valid|good)|withdrawn|revoked|declined|rejected)\b",
    re.IGNORECASE,
)

# A short, explicit row name allows prices printed without a dollar sign.
# Its owner can be stated before the label or after the amount.
_ROW = (
    rf"(?:{COST_LABEL}|{PRINTED_TOTAL}|all[ -]in|drive[ -]out|"
    r"(?:car |unit )?price|(?:[\w-]{1,20} ){1,4}(?:fees?|charges?))"
)
# Printed separators do not reset ownership of a price.
_JOIN = rf"(?: (?:was|is|of|at|for|would be|comes to))? *(?:(?:[?:=-]|{DOT_LEADER}) *)?"
_NUMBER = r"\$? *\d[\d,]{0,11}(?:\.\d\d?)?"
_NAMED_PRICE = (
    rf"{ROW_PREFIX}(?:{_ROW}(?: \(cash\))?{_JOIN}{_NUMBER}|no dealer fees\b|"
    rf"{_NUMBER} (?:cash |total )?{OTD_LABEL}\b)"
)
_PRICE = rf"(?:{_NAMED_PRICE}|(?=\$){_NUMBER})"
# Allow intervening words *within* a single buyer turn, never another
# speaker, a quoted question followed by its answer, or another line.
_TURN = re.compile(
    rf"\b{_BUYER}(?: (?:wrote|said))?:(?:[^\n\r:;.!?]|(?<=\d)\.(?=\d)){{0,120}}?(?<!\w)"
    rf"(?:{_PRICE}|is[ \t]+(?:(?:the|that)[ \t]+)?\d[\d,]{{3,}}|(?:financ(?:ing|e)|(?<!nothing to )trade(?:[ -]in)?|fees?|charges?|tax(?:es)?|"
    r"add[ -]?ons?|extras?|required|eligibility|rebates?|discounts?)\b)",
    re.IGNORECASE,
)
_FROM = re.compile(
    rf"\b(?P<buyer>(?:{_BUYER}(?: (?:wrote|said))?: *(?:(?:can we do|please match) )?|"
    rf"{_PROPOSAL}(?: was| is)? *[:=-]? *|your (?:requested|proposed|target) |"
    rf"you (?:asked for|requested|offered|proposed) (?:an? )?){_PRICE}|"
    # A reported bid needs a price label. "Customer offered $225" on
    # its own cannot discredit a separate, independently printed doc fee.
    rf"{_BUYER_BID} (?:an? )?{_NAMED_PRICE})|"
    rf"\b(?P<other>{_OTHER}(?:'s)?(?: has (?:a|an)|[, :-]+| )|"
    rf"{_SELLER}(?:'s| (?:quoted|offered|can do)(?: an?)?)?[ :,-]+) *{_PRICE}|"
    rf"\b(?P<past>{_EARLIER} |(?<!\()previously (?:quoted )?|"
    rf"{_DECLINED} (?:(?:an?|the) )?(?:request for an? )?|"
    rf"{_OFFER}(?: included an? | *[:=-] *)|"
    rf"(?:as of )?(?:{_DATE}|last time),? (?:(?:we|i) (?:quoted|offered|could do) (?:you )?(?:an? )?)?|"
    r"(?:we|i) (?:used to (?:offer|do)|never agreed to|(?:could not|couldn't|can't|cannot) do) (?:the |an? )?)"
    rf"{_PRICE}",
    re.IGNORECASE,
)
# Look for an ownership cue before doing any work to match the many
# possible worksheet labels. Most messages have no such cue.
_PRICE_BEFORE = re.compile(
    rf"(?<!\w)(?P<amount>{_PRICE})(?: {_ROW})? *(?:[-,:(] *)?\Z", re.IGNORECASE
)
_AFTER = re.compile(
    rf"\b(?:(?P<other>(?:for|on) {_OTHER})|"
    rf"(?P<past>{_DATE}|{_OFFER}|{_EARLIER}(?= *\))|(?:was|is) {_EARLIER} (?:price|total)|"
    rf"(?:(?:was|is|has been) )?{_DECLINED}|no longer applies))\b",
    re.IGNORECASE,
)

_BARE_DATE = re.compile(rf"(?:{_DATE}|last time),? ", re.IGNORECASE)
_CONVERSATION = re.compile(
    r"\b(?:call|phone call|conversation|chat|meeting|visit|spoke|talked|discussed) $",
    re.IGNORECASE,
)

# “Tax applies to the first $5,000” describes a portion of a base.
# Leave the amount for the independent cost and tax checks.
_PORTION = re.compile(
    r"\b(?:of (?:the )?|on the |appl(?:y|ies|ied) to the )$",
    re.IGNORECASE,
)
_PORTION_COST = re.compile(
    r" (?:of (?:the )?(?:discount|price|total|rebate)|is (?:not )?subject to\b)",
    re.IGNORECASE,
)
_INQUIRY = re.compile(
    r"(?:any add[ -]?ons?(?: on it)?|(?:is that with any|are there(?: any)?) "
    r"rebates (?:i['’]d have|i (?:need|have)) to qualify for)\?",
    re.IGNORECASE,
)
_REPLY = re.compile(
    r"(?:nope|no)(?: that['’]?s it|, (?:everyone|everybody) gets that price| add[ -]?ons? to buy)?"
    r"(?:[.!]|$)",
    re.IGNORECASE,
)


def _answered_inquiry(text: str, start: int) -> bool:
    """A question contains no claim. Its own answer remains subject to review."""
    question, _, rest = text[start : start + 410].partition("\n")
    if not _INQUIRY.fullmatch(question.partition(":")[2].strip()):
        return False
    turn = named_chat_turn(rest.partition("\n")[0].strip())
    if not turn:
        return False
    speaker, words = turn
    return not re.match(rf"{_BUYER}\b", speaker, re.IGNORECASE) and bool(
        _REPLY.match(words)
    )


# A buyer can ask about a number without ever offering it. Require three
# separate turns. An isolated "No" does not establish a cash price. The
# same seller must write the selling price independently in the next turn.
_MONEY = r"(?:\$ ?)?(?:\d{1,3}(?:,\d{3}){1,2}|\d{4,8})(?:\.\d{1,2})?"
_CASH_CHAT = re.compile(
    rf"(?P<question>\b{_BUYER}: is (?:the |that )?(?P<asked>{_MONEY})"
    r"(?: (?:on|for) the (?P<model>[a-z][\w-]{0,19}(?: [a-z][\w-]{0,19}){0,3}))?"
    r" with (?:dealer )?financing\?) "
    r"(?P<reply>(?P<seller>dealer|seller|salesperson): no, that(?: is|'s) (?:the|our) (?:straight )?cash price[.!]?) "
    r"(?P<line>(?P=seller): (?:stock #?[\w-]{2,23}\. )?"
    rf"selling price[: ]+?(?P<stated>{_MONEY})[.]?)(?=$| )",
    re.IGNORECASE,
)
_OTHER_TERMS = re.compile(
    rf"\b(?:{_EARLIER}|{_DECLINED}|second|other|another|different|sold|unavailable|"
    r"offer|price|quote|deal|bid|trade|rebate|loan|dealer|financing|incentive|discount)\b",
    re.IGNORECASE,
)


def answered_financing_question(source: DealerText) -> re.Match[str] | None:
    text = source.original
    if "?" not in text or "\n" not in text:
        return None
    turn = _CASH_CHAT.search(source.normal)
    if not turn or _OTHER_TERMS.search(turn["model"] or ""):
        return None
    # The normalized spaces between speakers must each be one physical
    # line break. Never join separated messages or ignore extra words.
    for group in ("question", "reply"):
        edge = source.original_at(turn.end(group) - 1) + 1
        next_word = source.original_at(turn.end(group) + 1)
        if not re.fullmatch(r"[ \t]*\r?\n[ \t]*", text[edge:next_word]):
            return None
    start = source.original_at(turn.start())
    end = source.original_at(turn.end() - 1) + 1
    if len(text[start:end].splitlines()) != 3:
        return None
    if (
        text[text.rfind("\n", 0, start) + 1 : start].strip()
        or text[end:].partition("\n")[0].strip()
    ):
        return None

    def amount(label: str) -> Decimal:
        return Decimal(turn[label].lstrip("$ ").replace(",", ""))

    return turn if amount("asked") == amount("stated") else None


_PRODUCT_PRICE = re.compile(rf"{LABEL}{_JOIN}{_NUMBER}", re.IGNORECASE)


# When a dealer keeps the buyer's original bank terms alongside a new
# dealer-financing offer, the bank amount is still a separate reference.
# Never borrow it to verify a field in the new offer.
OUTSIDE_REFERENCE = re.compile(
    r"(?:^|(?<=[.!;])\s+)[ \t]*(?P<lead>original|previous) +"
    r"(?P<amount>\$[ \t]*(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8})(?:\.\d\d?)?)"
    r" still (?:stands|applies) with\s+(?:your (?:own )?(?:bank|lender)|outside financing)"
    r"(?=$|[.!](?=\s|$))(?![.!\s]*(?:if|only|when|unless|provided|subject to)\b)",
    re.MULTILINE | re.IGNORECASE,
)


def _removed_product(source: DealerText, start: int, end: int) -> bool:
    """‘Previously required tint $250 removed’ concerns the product only."""
    if not _PRODUCT_PRICE.fullmatch(source.normal, start, end):
        return False
    edge = source.original_at(end - 1) + 1
    removal = CANCELLED.match(source.original[edge : edge + 100])
    if not removal:
        return False
    rest = source.original[edge + removal.end() :]
    return bool(re.match(r"[ \t]*[.!;]?[ \t]*(?:\r?\n|$)", rest)) and not re.match(
        r"[\s.!;]*(?:if|only|unless|when|provided|subject to|with|except)\b",
        rest,
        re.IGNORECASE,
    )


_DETAIL = {
    "past": "This may be an earlier or withdrawn offer.",
    "buyer": "These may be the buyer’s terms.",
    "other": "These terms may belong to a different car or seller.",
}


def _hold(reason: str, excerpt: str) -> Issue:
    return Issue(
        code="history",
        topic="quote_source",
        detail=f"{_DETAIL[reason]} Get a fresh quote from this dealer for this car.",
        request="Please send your current selling price, all charges and the out-the-door total for this car in one new message.",
        excerpts=[excerpt],
    )


def attributed_elsewhere(
    source: DealerText, answered: int | None = None
) -> Issue | None:
    """Keep mixed evidence intact. Never select the last or cheapest number."""
    references = {m.start("lead") for m in OUTSIDE_REFERENCE.finditer(source.original)}
    for cue in _FROM.finditer(source.normal):
        if references and source.original_at(cue.start()) in references:
            continue
        # A date attached to a conversation is not the date of the price.
        if (
            cue["past"]
            and _BARE_DATE.fullmatch(cue["past"])
            and _CONVERSATION.search(
                source.normal, max(0, cue.start() - 30), cue.start()
            )
        ):
            continue
        if (
            cue["past"]
            and cue["past"].casefold() in {"first ", "last "}
            and (
                _PORTION.search(source.normal, max(0, cue.start() - 24), cue.start())
                or _PORTION_COST.match(source.normal, cue.end())
            )
        ):
            continue
        if cue["past"] and _removed_product(source, cue.end("past"), cue.end()):
            continue
        return _hold(cue.lastgroup or "past", source.excerpt(cue))
    for cue in _AFTER.finditer(source.normal):
        # A new line can be a new sentence, e.g. “Yesterday we spoke”.
        if source.at_clause_start(cue.start()) and not source.at_clause_end(cue.end()):
            continue
        if price := _PRICE_BEFORE.search(
            source.normal, max(0, cue.start() - 160), cue.start()
        ):
            if cue["past"] and _removed_product(
                source, price.start(), price.end("amount")
            ):
                continue
            return _hold(cue.lastgroup or "past", source.excerpt(price, cue.end()))
    for remark in _TURN.finditer(source.original):
        if remark.start() != answered and not _answered_inquiry(
            source.original, remark.start()
        ):
            return _hold(
                "buyer", excerpt_at(source.original, remark.start(), remark.end())
            )
    if reference := _REFERENCE.search(source.normal):
        return _hold("past", source.excerpt(reference))
    if speaker := _SPEAKER.search(source.original):
        return _hold("buyer", speaker[0].strip())
    for title in _HEADING.finditer(source.normal):
        if source.at_clause_start(title.start()) and (
            source.at_clause_end(title.end()) or title[0].endswith((".", ":", "-", "?"))
        ):
            return _hold(title.lastgroup or "past", source.excerpt(title))
    return None
