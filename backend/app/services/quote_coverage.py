"""Look for costs excluded from a total, payable later or still estimated."""

import re
from collections.abc import Iterator

from app.domain.buyer import CostTopic
from app.services.quote_arithmetic import named_chat_turn
from app.services.quote_balance import BALANCE_DUE, PAYMENT_TIME
from app.services.quote_context import (
    DOLLAR_DIGITS,
    DOLLAR_NUMBER,
    NON_PRICE_ESTIMATE,
    OTD_LABEL,
    PRINTED_TOTAL,
)
from app.services.quote_excerpts import DealerText
from app.services.quote_products import PRODUCT
from app.services.quote_tax import (
    TAX_LABEL,
    TAX_RATE,
    TAX_STATE,
    explicit_tax_base,
    taxable_amount,
)

_AMOUNT = r"(?:\$ *)?\d[\d,]{0,10}(?:\.\d{1,2})?"
_PERCENT = r"\d{1,3}(?:\.\d{1,4})? *%"
_PRICE = r"(?:otd|out[ -]the[ -]door|drive[ -]away|total|amount|quote|prices?|pricing)"
_INSPECTION = r"(?:(?:(?:state|mandatory|smog|safety|vehicle|emissions?) )?inspection|(?:smog|emissions?) (?:test|check))"
# Use the same tax labels for a quoted amount and for an exclusion.
# A jurisdiction is part of a label only when it has an explicit suffix.
# Never infer the applicable tax, rate, or buyer's jurisdiction.
_PLACE = (
    r"(?:(?!(?:only|excl\w*|extra|more|in|at|due|on|to|est\w*|outside|and|or|no|not|plus|except)\b)"
    r"[a-z][a-z'.-]{0,21} ){1,3}(?:county|cty|parish)"
)
TAX_CHARGE = (
    r"(?:tavt|(?:(?:highway use|title ad valorem|excise) )?tax(?:es)?"
    rf"(?: for {_PLACE})?)"
)
GOVERNMENT_RATE = (
    r"(?: \((?:hut|tavt)\))?"
    rf"(?: \( *\d{{1,2}}(?:\.\d{{1,5}})? *%,? {_PLACE} *\)"
    r"|,? *(?:@ *|at +|\( *)?\d{1,2}(?:\.\d{1,5})? *%\)?)?"
)
# Keep an amount and any local exclusion together, even when a percentage,
# punctuation or explicit jurisdiction separates the tax label and amount.
_TAX_LINE = rf"{TAX_CHARGE}\b{GOVERNMENT_RATE}"
# Preserve exclusions both after a rate note and *inside* it. Do not
# skip arbitrary text or another charge to find the qualification.
_LOCATION = rf"(?:(?: *[(\[] *| ){TAX_RATE}(?: *[)\]])?| (?:in|for|at) (?:the )?{TAX_STATE}(?: rate)?)"
_TAX_AMOUNT = (
    rf"(?:(?: (?:of|is))? *(?:[:=]|[.·]{{2,}})? *(?:only )?{_AMOUNT},?{_LOCATION}?)"
)
_TAX_CAVEAT = re.compile(
    rf"\b{_TAX_LINE}{_TAX_AMOUNT}?"
    r" *[-,:;(]? *(?:is |are |will be )?(?:extra|on top|excluded|in addition|"
    rf"or(?= {_PERCENT})|(?:only )?if approved|not in (?:this|the) (?:quote|total)|"
    rf"plus (?:(?:sales|city|state|county|local|use) )?{TAX_CHARGE}|"
    r"(?:pay|paid|payable|collected|due) (?:at|to) (?:the )?(?:dmv|registration|county|state)|"
    r"(?:due|payable|collected|paid) (?:later|when you (?:register|title))|still owed|not due until|"
    r"(?:vary|varies) by (?:registration )?(?:address|zip)|"
    r"not included(?! in (?:the )?(?:selling|sale|vehicle|base|advertised) price)|"
    r"you(?:'ll| will| must)? pay it (?:at|to) (?:the )?(?:dmv|state|county|registration)|"
    r"due (?:on|at|to) (?:the )?(?:registration|signing|state|dmv|county)|"
    r"(?:(?:paid|charged|collected|payable) )?separately)\b",
    re.IGNORECASE,
)
_QUALIFIED_TAX = re.compile(
    rf"\b(?:(?:{_PRICE} (?:already )?includes? (?:all )?{_TAX_LINE})|"
    rf"{_TAX_LINE} (?:(?:is|are) )?(?:already )?"
    r"(?:included|exempt|waived|not applicable|zero|does not apply|not owed|not due))"
    r" *,? *(?:if|unless|provided|only|subject to|for (?:eligible|qualified|in[ -]state|out[ -]of[ -]state))\b",
    re.IGNORECASE,
)
_CHARGE = (
    r"(?:(?:(?:all |your own |their own |our |the |your |new )?(?:applicable |actual |final |required )?)"
    r"(?:(?:(?:state and local|state|local|county|city)(?: sales)?|sales|use|government|dmv|dealer) )?"
    rf"(?:(?:registration )?{TAX_CHARGE}|{_INSPECTION}|fees?|charges?|freight|destination|delivery|title|plates?|tags?|"
    r"registration|license(?: plates?)?|ttl|tt&l|admin|processing|doc(?:umentation)?\.?|"
    r"d&h|shipping|handling|service charge|markup|market adjustment|(?:dealer |retail )?prep)"
    r"(?: (?:fees?|charges?))?|(?:dealer[ -])?installed (?:options|accessories|extras|gps)|"
    r"(?:required|mandatory) (?:add[ -]?ons?|products?|options?|extras?)|protection (?:package|plan))"
)
_CHARGES = rf"{_CHARGE}(?:(?:,? (?:and |& )?){_CHARGE}){{0,5}}"
# The selling price normally excludes tax. Without explicit all-in context,
# only treat a standalone disclaimer as a qualification on the total.
_TOTAL_LABEL = (
    rf"(?:(?:{OTD_LABEL}|{PRINTED_TOTAL})(?: (?:price|total|amount))?|"
    rf"(?<!loan )(?<!trade ){BALANCE_DUE})"
)
PRICED_TOTAL = (
    rf"(?:{_TOTAL_LABEL} *(?:(?:is|of|will be|[:=-]) *)?{_AMOUNT}(?: {PAYMENT_TIME})?|"
    rf"{_AMOUNT} *(?:[:=-] *)?(?P<after_amount>{_TOTAL_LABEL}))"
    r" *[,(;-]? *(?:(?:and|but|with|though) )?"
)
_EXCLUSION = (
    rf"(?:(?:excl(?:ude[sd]?|uding)|do(?:es)?(?: not|n't) include|before|plus) (?:{_AMOUNT} )?{_CHARGE}|"
    rf"{_CHARGES}(?: *: *| )(?:(?:isn't|aren't) (?:included|covered)|"
    r"(?:(?:is|are|will be) )?(?:extra|excluded|additional|not (?:included|covered)|separate|pending|tbd|to be determined)))"
)
# Keep the subject and its linking verb with the exclusion. Without
# them "this total is before tax" looked like a fragment of a line
# about the selling price, which may legitimately exclude the tax.
_EXCLUDED = re.compile(
    rf"\b(?:(?P<subject>(?:(?:the|this|that|your|our|all|these) )?"
    rf"(?:(?:above|quoted|final|written|cash) )?(?:{_PRICE}|amounts|totals|figures?|numbers?)"
    r"(?: price| figure| amount| total)?"
    r"(?: (?:listed|shown|advertised|quoted)(?: here| above)?| (?:we|i) (?:sent|quoted|gave|showed)(?: you)?)?"
    r"(?: is| are| will be)?|(?:it|this|that)(?: is|'s)) )?"
    rf"(?P<cost>{_EXCLUSION})\b",
    re.IGNORECASE,
)
_EXPLICIT_TOTAL = re.compile(
    r"\b(?:this|that|these|your|our|otd|out[ -]the[ -]door|drive[ -]away|total|final|quoted price)\b",
    re.IGNORECASE,
)
_TOTAL_EXCLUSION = re.compile(
    rf"\b{PRICED_TOTAL}(?:{_EXCLUSION}|(?:without |subject to |[+] *){_CHARGE})\b",
    re.IGNORECASE,
)
# "Freight isn't in the selling price" is different from "freight isn't
# in the numbers above". The former may still be a line in the total.
_FIGURES = (
    r"(?:(?:this|these|the|that|those|your|our) )?(?:(?:above|quoted|final|written) )?"
    r"(?:figures?|numbers?|totals?|quote|otd|out[ -]the[ -]door|price|amount|invoice)"
)
_COMPONENT = re.compile(
    r"\b(?:(?:selling|sale|sticker|car|vehicle|advertised|list) price|msrp|subtotal) $",
    re.IGNORECASE,
)
_MISSING = re.compile(
    rf"\b(?:{_CHARGES} (?:(?:is|are|was|were)(?: not|n't)|not) "
    rf"(?:(?:(?:included|factored) )?in|part of) {_FIGURES}|"
    rf"(?:(?:have|has|had)(?: not|n't) (?:yet )?(?:added|included|put|factored in)|"
    rf"(?:do|does|did)(?: not|n't) (?:add|include|put|factor in)) {_CHARGE}"
    rf"(?= *[.!?;,]|$| yet\b| (?:in|into|to|on) (?:there\b|{_FIGURES}\b)))\b",
    re.IGNORECASE,
)
_PAYMENT_POINT = r"(?:on|at|upon|to) (?:the )?(?:dmv|state|county|delivery|signing|registration|pick[ -]?up)"
# Keep the payer attached to a new obligation. A dealer paying the tax
# or a buyer owing nothing extra does not establish a second charge.
_BUYER_PAYMENT = (
    r"(?:buyers?|customers?|you)(?:'ll| will| must)? (?:still )?"
    r"(?:(?:have|need) to )?(?:also )?"
    r"(?:(?:pays?|owes?|cover) (?:for )?|(?:is |are )?responsible for )"
    r"(?:your state's |any |an? |the )?(?:(?:additional|extra|separate|more) (?:on[ -]site )?)?"
    rf"(?:(?:{_PERCENT}|{_AMOUNT}) )?(?:(?:for|in) )?{_CHARGE}"
)
_NO_BUYER_CHARGE = re.compile(
    r"\b(?:(?:you|buyers?|customers?) (?:won't|don't|will not|do not) "
    r"(?:(?:need|have) to )?(?:pay|owe|be charged)|"
    r"(?:we|(?:the )?dealer(?:ship)?)(?:(?:'ll| will)? (?:pays?|covers?)|"
    r" (?:won't|don't|will not|do not) (?:add|charge))) (?:any )?$",
    re.IGNORECASE,
)
# "We'll add delivery" changes the total. Sending delivery instructions
# or offering an optional service does not establish another charge.
_LATER = re.compile(
    r"\b(?:(?:(?:we|i|you|(?:the )?dealer(?:ship)?)(?: also| still)?"
    r"(?:(?:'ll| will)(?: (?:need|have) to)?| (?:need|have) to)|must)"
    rf" (?:also )?add (?:the cost of )?{_CHARGES}|{_CHARGES} (?:(?:will|to) be added|will cost extra))\b",
    re.IGNORECASE,
)
_LATER_TIME = re.compile(
    r"^ (?:later|when|at|upon|on|to|separately)\b(?! no (?:cost|charge))", re.IGNORECASE
)
_DEFERRED = re.compile(
    rf"\b(?:{_CHARGE}(?: (?:of )?{_AMOUNT})? "
    r"(?:(?:(?:will be|to be|is|are) )?(?:"
    r"added (?:at|on|to)|(?:billed |charged |collected |assessed |paid |payable )?separately|"
    r"(?:collected|paid|payable) (?:by|at|to)|"
    rf"(?:still )?(?:due|payable) {_PAYMENT_POINT}|"
    r"(?:must be )?purchased separately|in addition to|not included in (?:the )?(?:total|otd)|"
    r"handled (?:directly )?(?:by|in)|at (?:your |the )?(?:local )?dmv|"
    r"(?:your|(?:the )?(?:customer|buyer)(?:'s)?) responsibility))|"
    rf"{_BUYER_PAYMENT}|(?:additional|extra|separate) {_CHARGE} {_PAYMENT_POINT}|"
    rf"you (?:take (?:the )?paperwork|go) to (?:the )?(?:license office|dmv) and pay {_CHARGE}|"
    rf"(?:you|buyers?|customers?) take(?:s)? care of {_CHARGE}|"
    rf"(?:buyers?|customers?|you) (?:still )?owe(?:s)? (?:{_PERCENT}|{_AMOUNT}) (?:[\w-]+ ){{0,7}}{_CHARGE}|"
    rf"(?:dmv|state|county) (?:will |to )?collects? {_CHARGE}|"
    rf"(?:additional |extra )?{_CHARGE} may apply|"
    rf"(?:amount|price|total|quote) (?:is )?subject to {_CHARGE}|"
    rf"{_CHARGE} (?:do(?:es)? not include|excludes?) {_CHARGE}|"
    rf"(?:fees?|charges?) outside (?:this|the) (?:total|price|quote)|"
    rf"not included in (?:this|the) (?:total|price|quote)[: ]+ (?:mandatory |required )?{_CHARGE}|"
    r"will be added for (?:[\w-]+ ){0,2}(?:wheel locks?|tint|gps|accessories|protection|coverage)|"
    rf"(?:required|mandatory) (?:{_AMOUNT} )?(?:[\w-]+ ){{1,5}}(?:is |are )?not included)\b",
    re.IGNORECASE,
)
# "It's already installed so it gets added to the total above" can be
# a second sentence or a later reply with no item name or dollar amount.
# Require a reference to the quoted total, not the pre-tax selling price.
_ADDED = re.compile(
    r"(?:\b(?:(?:gets?|(?:will|must|has to|have to) be) added to|on top of)|"
    r"'ll be added to|(?:\b(?:we|i|will|must|have to)|'ll) add "
    rf"(?:(?:{_AMOUNT}|[\w-]{{1,24}}) ){{1,7}}to)"
    r" (?:(?:the|this|that|your|our) )?(?:(?:quoted|printed|stated|above|written) )?"
    rf"(?:cash )?(?:{OTD_LABEL}|total|price|quote|figure)\b"
    r"(?! (?:tracker|match|request|savings|discount|credit|rebate)\b)",
    re.IGNORECASE,
)
# A separate product sentence can omit both the amount and the word
# "total". Require an explicit exclusion or cost statement about it.
_ADDED_ITEM = rf"(?:{PRODUCT}|package|protection|dealer[ -]installed products?)"
_PRODUCT_EXTRA = re.compile(
    rf"\b(?:(?:{_ADDED_ITEM}|it|they)"
    r"(?:(?: is| are)(?: not|n't) optional and)?"
    rf"(?:(?: (?:will )?costs?(?: {_AMOUNT})?| is| are|'s|'ll cost) extra"
    r"(?=[.,;!?]|$| (?:at|upon|for|if|on|when|and|or|per|to|due|cost|charge)\b)|"
    r" (?:will be|gets?) added (?:on top|(?:at|on|upon) (?:signing|delivery|pickup)))|"
    rf"(?P<basis>{_FIGURES}|{OTD_LABEL}) (?:above )?(?:is before|excludes?|does(?: not|n't) include) "
    rf"(?:(?:the|our) )?(?:required |mandatory )?{_ADDED_ITEM})\b",
    re.IGNORECASE,
)
_NO_ADDITION = re.compile(
    r"\b(?:nothing(?: else)?|no one|no (?:extra |other |additional |dealer )?"
    r"(?:charges?|fees?|products?|(?:protection )?packages?|costs?|add[ -]?ons?)) $",
    re.IGNORECASE,
)
_BY_REQUEST = re.compile(
    r"^,? (?:(?:only )?if (?:requested|selected|you (?:choose|request|select) (?:it|them))|"
    r"for free|at no (?:extra )?(?:cost|charge))"
    r"(?=[.!?;]|$)",
    re.IGNORECASE,
)
_EXTRA = re.compile(
    rf"\b(?:(?:non[ -](?:negotiable|optional)|mandatory|required) (?:{_AMOUNT} )?(?:[\w-]+ ){{0,4}}"
    r"(?:surcharge|in addition to|will be added)|"
    r"(?:fee|charge|surcharge) (?:is )?(?:mandatory|required) (?:to|for) (?:purchase|buy)|"
    rf"(?:package|system|rack|kit|charge|fee|product|equipment|accessories|extras?|protection)(?: {_AMOUNT})? "
    r"(?:(?:will be |is |are )?(?:added (?:at|on|upon) (?:delivery|signing)|extra|in addition to))|"
    rf"additional {_AMOUNT} (?:will be |is )?(?:charged|billed|added|payable)|"
    r"(?:dealer |mandatory |required )?(?:pack(?:age)?|prep|freight|destination|fees?|surcharge|charge|accessories) "
    r"(?:is |of )?\$?[\d,]{1,12}(?:\.\d{1,2})? (?:extra|additional|on top|in addition))\b",
    re.IGNORECASE,
)
_PERIODIC = rf"{_AMOUNT} *(?:/ *|per |a )(?:mo|month|week|year)"
_SERVICE = (
    r"(?:gps|tracking(?: service| device)?|subscription|membership|roadside assistance|"
    r"service (?:contract|plan)|(?:vehicle )?protection (?:plan|package))"
)
_RECURRING = re.compile(
    rf"\b(?:(?:extra|additional|plus|another) {_PERIODIC} for (?:(?:a|the|our) )?{_SERVICE}|"
    rf"{_SERVICE} (?:will cost|costs|adds) (?:an )?(?:extra|additional) {_PERIODIC})\b|"
    rf"\b(?:(?:required|mandatory|must purchase) (?:[\w-]+ ){{0,8}}{_PERIODIC}|"
    rf"{_PERIODIC} (?:[\w-]+ ){{0,5}}(?:must be purchased|is required|is mandatory))\b|"
    r"\b(?:(?:requires?|must (?:purchase|buy)|mandatory|required) "
    r"(?:(?!no |neither )[\w-]+ ){0,5}(?:subscription|membership plan|monthly [\w-]+ plan)|"
    r"(?:subscription|monthly plan|membership plan) (?:is )?(?:mandatory|required|a condition)|"
    r"(?:must join|must enroll in|requires? (?:enrollment in|joining)) (?:[\w-]+ ){0,5}(?:club|plan|program))\b",
    re.IGNORECASE,
)
_NOTICE = re.compile(
    r"\b(?:(?:please note|note|disclaimer|important|fine print|notice|warning)\s*[:,-]\s*|(?:please )?be aware that )$",
    re.IGNORECASE,
)
_UNSETTLED = (
    r"(?:estimate[ds]?|approximat(?:e|ion)|not final|not guaranteed|provisional|"
    r"subject to change|may (?:vary|change|increase))"
)
_ESTIMATE = re.compile(
    rf"\b{PRICED_TOTAL}(?:is )?(?:only )?(?:an )?(?!{NON_PRICE_ESTIMATE})"
    rf"{_UNSETTLED}\b|"
    rf"\b{_TAX_LINE} (?:(?:is|are|will be) )?(?:not final|provisional|"
    r"calculated (?:when you register|at registration))\b|"
    rf"\b{_TAX_LINE}{_TAX_AMOUNT} *[-,:;(]? *(?:is )?(?:only )?(?:an )?"
    rf"(?!{NON_PRICE_ESTIMATE}){_UNSETTLED}\b|"
    rf"\b(?:(?:{_PRICE}(?: (?:total|price))?|{_CHARGE}) (?:(?:is|are|will be) )?"
    r"(?:subject to change|may (?:vary|change)|recalculated|"
    rf"(?:only )?(?:an )?(?!{NON_PRICE_ESTIMATE})(?:estimat(?:es?|ed)|approximat(?:e|ion))|"
    r"based on (?:zip|postal code) [\d-]+ and subject to change)|"
    r"registration address and may (?:vary|change)|"
    rf"(?!{NON_PRICE_ESTIMATE})estimat(?:e|ed) (?:only|{_PRICE}|{_CHARGE})|"
    rf"(?:this|that|these numbers|these figures|{_PRICE}|{_CHARGE}) (?:is|are) "
    r"(?:(?:only|just|still) )?(?:a |an )?(?:ballpark|rough estimate|estimate)|"
    rf"ballpark (?:figure for )?(?:{_PRICE}|{_CHARGE}))\b",
    re.IGNORECASE,
)
_PERCENT_CHARGE = re.compile(
    rf"\b(?:(?:before |plus |add |we charge |subject to (?:an? )?(?:additional )?){_PERCENT}"
    r" (?:[\w-]+ ){0,5}(?:fees?|charges?|surcharges?|costs?|cash deals?)|"
    rf"{_PERCENT} (?:[\w-]+ ){{0,4}}(?:fees?|charges?|surcharges?) (?:applies|on|for)|"
    rf"(?:extra |additional )?{_PERCENT} (?:goes on top|is added|will be added)|"
    rf"(?:cash|check) (?:is |are )?subject to (?:an? )?(?:additional )?{_PERCENT}|"
    rf"{_CHARGE} (?:is |at ){_PERCENT} of (?:the )?(?:price|total))(?!\w)",
    re.IGNORECASE,
)
_DENIAL = re.compile(
    r"\b(?:no|not|without|no additional|no other|no extra|optional|no sales|no need to pay) $",
    re.IGNORECASE,
)


_TITLE_ONLY = re.compile(
    r"\b(?:title|registration|license|plates?|tags?|dmv|t&l)\b", re.IGNORECASE
)
_TAX = r"(?:(?:(?:state|local) )?(?:sales|use) )?tax(?:es)?"
_TAX_ACCOUNTED_FOR = re.compile(
    rf"\b(?:price|total|otd|registration (?:fee|charges)) (?:already )?includes? (?:all )?{_TAX}\b|"
    rf"(?:^|[.!?;:\r\n])\s*(?:all )?{_TAX} (?:(?:is|are) )?(?:already )?"
    r"(?:included|exempt|waived|not applicable|zero|does not apply|not owed|not due)\b",
    re.IGNORECASE,
)


def missing_tax(source: str, government: list[tuple[str, str]]) -> str | None:
    """An itemized title or plate fee alone cannot establish that sales tax is covered."""
    if not government or any(TAX_LABEL.search(label) for label, _ in government):
        return None
    if _TAX_ACCOUNTED_FOR.search(source):
        return None
    return next(
        (fragment for label, fragment in government if _TITLE_ONLY.search(label)), None
    ) or taxable_amount(source)


def _statement_start(source: DealerText, start: int) -> bool:
    if source.at_clause_start(start):
        return True
    # In a transcript the speaker and timestamp are part of the line
    # but not of the price component ("Selling price: plus tax").
    edge = source.original_at(start)
    prefix = source.original[max(0, edge - 120) : edge].rsplit("\n", 1)[-1].strip()
    if not prefix.endswith(":") or len(prefix) >= 120:
        return False
    turn = named_chat_turn(prefix.lstrip("*•- ") + " ")
    return turn is not None and not turn[1]


# Dealers sometimes annotate the selling-price answer to distinguish
# it from the full total. Require an entire explicitly labeled field,
# balanced brackets and a dollar value. Never ignore the same words next
# to the OTD amount, in a footer, or as part of a longer qualification.
_SELLING_FIELD = re.compile(
    r"^[ \t]*selling[ \t]+price[ \t]*:?[ \t]*(?:\r?\n[ \t]*)?"
    rf"(?:\$[ \t]*{DOLLAR_NUMBER}|{DOLLAR_DIGITS}\.\d{{2}})[ \t]+"
    r"(?P<open>[(\[])[ \t]*(?P<note>our[ \t]+price[ \t]+before[ \t]+"
    r"tax(?:es)?[ \t]+and[ \t]+fees)[ \t]*(?P<close>[)\]])\.?[ \t]*\r?$",
    re.IGNORECASE | re.MULTILINE,
)


def _selling_field(source: DealerText, match: re.Match[str]) -> bool:
    if (match["subject"] or "").casefold() != "our price":
        return False
    position = source.original_at(match.start())
    row = source.original.rfind("\n", 0, position) + 1
    previous = source.original.rfind("\n", 0, max(0, row - 1)) + 1
    for start in {row, previous}:
        field = _SELLING_FIELD.match(source.original, start)
        if field and field.start("note") == position:
            return field["open"] + field["close"] in {"[]", "()"}
    return False


def _exclusion_at_clause(
    source: DealerText, match: re.Match[str]
) -> re.Match[str] | None:
    """Preserve a wrapped list without swallowing a new disclaimer.

    In "Includes $1495 destination\nFreight is extra", the first match
    starts at "destination". The next line is a new complete exclusion.
    """
    if _selling_field(source, match):
        return None
    if (
        _statement_start(source, match.start())
        or _statement_start(source, match.start("cost"))
        or _NOTICE.search(source.normal[max(0, match.start() - 32) : match.start()])
        or _EXPLICIT_TOTAL.search(match["subject"] or "")
    ):
        return match
    for space in re.finditer(" ", match[0]):
        start = match.start() + space.end()
        if _statement_start(source, start) and (
            new := _EXCLUDED.match(source.normal, start)
        ):
            return new
    return None


def coverage_questions(
    source: DealerText,
    *,
    pretax: frozenset[int] = frozenset(),
) -> Iterator[tuple[str, str, CostTopic | None, bool]]:
    """Keep evidence as written. Never add an estimated charge to the worksheet."""
    for pattern in (
        _EXCLUDED,
        _TOTAL_EXCLUSION,
        _MISSING,
        _LATER,
        _DEFERRED,
        _TAX_CAVEAT,
        _QUALIFIED_TAX,
        _ADDED,
        _PRODUCT_EXTRA,
        _EXTRA,
        _ESTIMATE,
        _RECURRING,
        _PERCENT_CHARGE,
    ):
        for match in pattern.finditer(source.normal):
            if pattern is _EXCLUDED:
                clause = _exclusion_at_clause(source, match)
                if not clause:
                    continue
                match = clause
            # The buyer check separately requires a proven subtotal,
            # explicit tax and another full price for this exact row.
            # Continue scanning for any actual exclusions elsewhere.
            if pretax and pattern in {_EXCLUDED, _TOTAL_EXCLUSION}:
                # In "30,500\nTotal before tax" the digits precede a
                # separate heading. Match the label, not the amount.
                label = (
                    match.start("after_amount")
                    if pattern is _TOTAL_EXCLUSION and match["after_amount"]
                    else match.start()
                )
                if source.original_at(label) in pretax:
                    continue
            if (
                pattern is _LATER
                and not source.at_clause_end(match.end())
                and not _LATER_TIME.match(source.normal[match.end() : match.end() + 40])
            ):
                continue
            if pattern is _DEFERRED and explicit_tax_base(
                source.original, source.original_at(match.start())
            ):
                continue
            prefix = source.normal[max(0, match.start() - 32) : match.start()]
            if pattern is _DEFERRED and _NO_BUYER_CHARGE.search(
                source.normal[max(0, match.start() - 52) : match.start()]
            ):
                continue
            if (
                pattern is _PRODUCT_EXTRA
                and match["basis"]
                and _COMPONENT.search(
                    source.normal[max(0, match.start() - 32) : match.end("basis") + 1]
                )
            ):
                continue
            if pattern in {_ADDED, _PRODUCT_EXTRA} and (
                _NO_ADDITION.search(
                    source.normal[max(0, match.start() - 52) : match.start()]
                )
                or _BY_REQUEST.match(source.normal[match.end() : match.end() + 64])
            ):
                continue
            if _DENIAL.search(prefix):
                continue
            if pattern is _MISSING and _COMPONENT.search(prefix):
                continue
            detail = "The fine print may exclude taxes, fees or other required costs."
            topic: CostTopic | None = None
            if pattern is _ESTIMATE:
                detail = "The written total is described as an estimate."
            if pattern is _PERCENT_CHARGE:
                topic = "percentage"
                detail = "A percentage fee may be extra. Confirm its dollar amount and whether the total includes it."
            elif pattern is _RECURRING:
                topic = "recurring"
                detail = "A required membership or subscription may add ongoing costs. Ask for the total commitment and cancellation terms."
            elif re.search(rf"\b{_INSPECTION}\b", match[0], re.IGNORECASE):
                topic = "inspection"
                detail = "A required inspection may cost extra."
            elif re.search(
                r"\b(?:tax(?:es)?|tavt|title|registration|plates?|ttl|tt&l|dmv|zip|postal code)\b",
                source.excerpt(match) if pattern is _ESTIMATE else match[0],
                re.IGNORECASE,
            ):
                topic = "tax"
            elif re.search(
                r"\b(?:shipping|freight|destination|(?<!at )(?<!upon )(?<!on )delivery|d&h)\b",
                match[0],
                re.IGNORECASE,
            ):
                topic = "delivery"
                if pattern is not _ESTIMATE:
                    detail = "Delivery or freight may cost extra. Confirm the full price before comparing."
            elif pattern in {_LATER, _ADDED, _PRODUCT_EXTRA} or (
                pattern is _DEFERRED and match[0].lower().endswith("added to")
            ):
                detail = "A charge may be added to the written total. Confirm the full price before comparing."
                topic = "added_charge"
            yield detail, source.excerpt(match), topic, pattern is _ESTIMATE
            break
