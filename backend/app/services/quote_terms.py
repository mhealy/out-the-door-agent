"""Recognize dealer conditions independently of the worksheet and its math."""

import re
from datetime import date, datetime

from app.domain.buyer import Terms


def _denial(requirement: str) -> re.Pattern[str]:
    return re.compile(
        rf"\b(?:(?:no|without|does not require|do not require|don't require) {requirement}"
        rf"(?: (?:is |are )?(?:required|needed))?|"
        rf"{requirement} (?:is |are )?not (?:required|needed))\b",
        re.IGNORECASE,
    )


_FINANCE = r"(?:dealer(?:ship)? |in-house )?financing"
_TRADE = r"(?:a )?trade(?:[ -]?in)?"
_NEITHER = _denial(
    r"(?:(?:dealer[ -]installed )?(?:add[ -]?ons|extras|fees), )?"
    rf"(?:{_FINANCE},? (?:or|and) {_TRADE}|{_TRADE},? (?:or|and) {_FINANCE})"
)
_NO_TRADE = _denial(_TRADE)
_NO_FINANCING = _denial(_FINANCE)
_INCENTIVE = (
    r"(?:(?:conditional|loyalty|military|college graduate) )?(?:rebates?|incentives?)"
)
_NO_INCENTIVE = re.compile(
    rf"\bno {_INCENTIVE}(?: (?:or|and) {_INCENTIVE})?"
    r"(?: (?:are |is )?(?:included|required|applied|available))?(?=\s*(?:[.,;!]|$))",
    re.IGNORECASE,
)
_OPTIONAL = re.compile(
    r"\b(?:(?:can|may) finance (?:with|through) us(?: or (?:pay )?cash)?|"
    rf"no (?:{_TRADE}|finance|{_FINANCE}) (?:credit|discount|bonus))"
    r"(?=\s*(?:[.,;!]|$))",
    re.IGNORECASE,
)
_TRADE_REQUIRED = re.compile(
    r"\b(?:(?:assumes?|with|after|requires?) (?:a |the )?(?:qualifying )?trade|"
    r"trade(?:[ -]?in)? (?:assistance|credit|discount|bonus)|"
    r"(?:minimum )?trade(?:[ -]?in)? (?:allowance )?(?:is )?(?:required|mandatory)|"
    r"minimum trade(?:[ -]?in)? allowance|must trade|must have (?:a )?(?:qualifying )?trade)\b",
    re.IGNORECASE,
)
_FINANCE_REQUIRED = re.compile(
    rf"\b(?:(?:requires?|must use|with|contingent on) {_FINANCE}|must finance|"
    r"(?:requires? (?:you|(?:the )?(?:buyer|customer)) to|when|if) (?:you )?financ\w+|"
    r"with approved (?:credit|financing)|financ(?:e|ing) (?:discount|bonus|credit)|"
    r"cash buyers (?:pay (?:an )?extra|pay more)|"
    r"financing (?:is )?(?:required|mandatory)|finance through|financ(?:e|ing) with us)\b",
    re.IGNORECASE,
)
_SPECIAL = re.compile(
    r"\b(?:rebates?|incentives?|loyalty|military|college grad(?:uate)?|eligibility|"
    r"(?:only (?:valid |available )?(?:for|to)|limited to) (?:local buyers|residents)|"
    r"(?:residents|local buyers) only)\b",
    re.IGNORECASE,
)


def purchase_terms(text: str) -> Terms:
    # A denial applies to its own phrase. Another line can still make the
    # price conditional, even if the dealer called it a cash price.
    normalized = _OPTIONAL.sub(" ", " ".join(text.split()))
    neither = bool(_NEITHER.search(normalized))
    normalized = _NEITHER.sub(" ", normalized)
    no_trade = bool(_NO_TRADE.search(normalized))
    no_finance = bool(_NO_FINANCING.search(normalized))
    remainder = _NO_FINANCING.sub(" ", _NO_TRADE.sub(" ", normalized))
    if _TRADE_REQUIRED.search(remainder):
        return "trade"
    if _FINANCE_REQUIRED.search(remainder):
        return "finance"
    if _SPECIAL.search(_NO_INCENTIVE.sub(" ", remainder)):
        return "other"
    return "cash" if neither or (no_trade and no_finance) else "unknown"


_DEADLINE = re.compile(
    r"\b(?:(?<!not )(?<!n't )expires?|expiration date|(?:offer|price|quote) ends|"
    r"must (?:take delivery|purchase|buy) by|"
    r"(?:valid|good) (?:until|through|thru|today|tonight|for \d+))\b",
    re.IGNORECASE,
)
_CALENDAR = re.compile(
    r"\s*(?:at (?:noon|midnight|\d{1,2}(?::\d\d)? ?[ap]\.?m\.?)(?: [a-z]{2,4})? )?"
    r"(?:(?:on\b|[:=-])\s*)?"
    r"(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[-/]\d{1,2}[-/](?:\d{4}|\d{2})|"
    r"[a-z]{3,9}\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4})\b",
    re.IGNORECASE,
)


def _day(raw: str) -> date | None:
    if raw[0].isdigit():
        formats = (
            ("%Y-%m-%d",) if re.match(r"^\d{4}-", raw) else ("%m-%d-%Y", "%m-%d-%y")
        )
        raw = raw.replace("/", "-")
    else:
        formats = ("%B %d %Y", "%b %d %Y")
        raw = re.sub(r"(?<=\d)(?:st|nd|rd|th)|[.,]", "", raw, flags=re.IGNORECASE)
    for fmt in formats:
        try:
            return datetime.strptime(raw, fmt).date()
        except ValueError:
            continue
    return None


def deadlines(text: str) -> tuple[date | None, bool]:
    """Never resolve 'today' or '48 hours' against the date of a later review."""
    dates = []
    unresolved = False
    for cue in _DEADLINE.finditer(text):
        match = _CALENDAR.match(text, cue.end())
        if match and (day := _day(match[1])):
            dates.append(day)
        else:
            unresolved = True
    return min(dates, default=None), unresolved


# Standalone fine print and explicit total disclaimers can invalidate a
# perfectly balanced worksheet. A selling price alone normally excludes tax.
_CHARGE = r"(?:freight|(?:dealer |doc(?:umentation)? )?fees?|tax(?:es)?|title|registration|license|ttl|tt&l)"
_DISCLAIMER = re.compile(
    r"(?:^|[.!;\n])[ \t]*(?:[*•-]+[ \t]*)?"
    r"(?:(?:the |this |your )?(?:otd|out[ -]the[ -]door|total|quote) )?"
    rf"(?:(?:excl(?:udes?|uding)|does not include|plus) {_CHARGE}|"
    rf"{_CHARGE}(?:(?:,? (?:and |& )?){_CHARGE}){{0,5}} "
    r"(?:(?:is|are) )?(?:extra|excluded|additional|not included|pending))\b",
    re.IGNORECASE,
)
_DEPOSIT = re.compile(
    r"\b(?:(?:prices?|quote|otd|total)(?: shown| above)? "
    r"(?:assumes?|includes?|reflects?|after|with)|after deducting|after applying) "
    r"(?:(?:a |your )?(?:\$\s*[\d,.]+ )?(?:down(?: payment)?|deposit))\b|"
    r"(?:\$\s*[\d,.]+)\s+with\s+\$\s*[\d,.]+\s+down\b",
    re.IGNORECASE,
)
_ESTIMATE = re.compile(
    r"\b(?:otd|out[ -]the[ -]door|quote)(?: (?:total|price))? (?:is )?(?:an )?estimat(?:e|ed)\b",
    re.IGNORECASE,
)


def partial_total(text: str) -> str | None:
    if _DEPOSIT.search(text):
        return "The price may already subtract a down payment or deposit."
    if _DISCLAIMER.search(text):
        return "The fine print may exclude taxes, fees or other required costs."
    if _ESTIMATE.search(text):
        return "The written total is described as an estimate."
    return None
