"""Keep a cost itemized *inside* a selling price or registration charge with its parent."""

import re
from dataclasses import dataclass
from decimal import Decimal

from app.domain.buyer import Issue
from app.services.quote_labels import Label

# A single attachment to the preceding cell. Never skip a second
# standalone amount merely because the two would reconcile a total.
_LEAD = re.compile(
    r"[ \t]*+(?:(?P<open>\()|,|\r?\n)?[ \t]*+(?:includes|including) +(?=\$)",
    re.IGNORECASE,
)
_ITEM = re.compile(
    r"[ \t]+(?:(?P<shipping>destination(?: (?:and|&) handling)?|freight)(?: fee| charge)?|"
    r"(?P<registration>tire|title|plate|registration) fee|(?P<credit>discount|credit))"
    r"(?P<close>\))?\.?[ \t]*(?=\r?$)",
    re.IGNORECASE | re.MULTILINE,
)
_REGISTRATION = re.compile(
    r"\b(?:title|registration|plates?|tags?|dmv)\b", re.IGNORECASE
)
_SAME_COST = {
    "shipping": re.compile(r"\b(?:destination|freight)\b", re.IGNORECASE),
    "plate": re.compile(r"\b(?:plates?|tags?|license|dmv)\b", re.IGNORECASE),
    "title": re.compile(r"\b(?:title|dmv)\b", re.IGNORECASE),
    "registration": re.compile(r"\b(?:registration|dmv)\b", re.IGNORECASE),
    "tire": re.compile(r"\btires?\b", re.IGNORECASE),
}


@dataclass(frozen=True, slots=True)
class Component:
    parent: int
    amount: Decimal
    name: str
    text: str
    end: int
    valid: bool

    def repeated(self, name: str) -> bool:
        return bool(_SAME_COST[self.name].search(name))


def included_cost(
    text: str, label: Label, token: re.Match[str], price: Decimal
) -> Component | None:
    if label.group not in {"selling_price", "government"}:
        return None
    lead = _LEAD.match(text, label.end)
    if not lead or text[text.rfind("\n", 0, label.start) + 1 : label.start].strip():
        return None
    value = token.re.match(text, lead.end())
    if not value or value["thousands"] or "\n" in value[0] or "\r" in value[0]:
        return None
    part = _ITEM.match(text, value.end())
    if (
        not part
        or part.end() - label.start > 220
        or bool(lead["open"]) != bool(part["close"])
    ):
        return None
    amount = Decimal(value["number"].replace(",", ""))
    if label.group == "selling_price":
        if not part["shipping"]:
            return None
        name = "shipping"
    elif _REGISTRATION.search(label.name):
        name = (part["registration"] or "").casefold()
    else:
        return None
    return Component(
        token.start(),
        amount,
        name,
        text[label.start : part.end()].strip(),
        part.end(),
        bool(name) and 0 < amount <= price,
    )


def component_issue(item: Component, other: str | None = None) -> Issue:
    return Issue(
        code="charge_overlap",
        detail="Check which costs are already included in the selling price or registration charge.",
        request="Please confirm which charges are already included and which are added separately.",
        excerpts=[item.text] + ([other] if other else []),
    )
