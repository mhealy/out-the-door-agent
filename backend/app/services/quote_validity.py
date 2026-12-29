"""Calendar dates in dealer price conditions, independent of the review day."""

import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from app.services.quote_excerpts import DealerText

_DAY = (
    r"\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[-/]\d{1,2}[-/](?:\d{4}|\d{2})|"
    r"[a-z]{3,9}\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4}"
)
_WINDOW = re.compile(
    rf"\b(?:valid|effective|good|(?:offer|quote|price|sale) runs) (?:from )?"
    rf"(?P<first>{_DAY}|\d{{1,2}}/\d{{1,2}}) *(?:- *|to |through |thru |until *)"
    rf"(?P<last>{_DAY}|\d{{1,2}}/\d{{1,2}})\b",
    re.IGNORECASE,
)
_ONE_DAY = re.compile(rf"\b({_DAY}) only\b", re.IGNORECASE)
_OFFER = r"(?:offers?|prices?|pricing|quote|sale|deal)"
_START = re.compile(
    rf"\b(?:{_OFFER} (?:starts?|begins?)|(?:valid|good|effective) (?:starting|from)|"
    r"effective(?= (?:on )?(?:\d|[a-z]{3,9}\.? \d)))\b",
    re.IGNORECASE,
)
_DEADLINE = re.compile(
    r"\b(?:(?<!not )(?<!n't )expires?|(?<!no )expiration(?: date)?|"
    rf"{_OFFER} ends?|"
    r"(?:(?:must )?(?:take delivery|purchase|buy|sign)|must be (?:purchased|signed|delivered|picked up)|"
    r"delivery required|"
    r"(?:delivery|purchase|contract) must (?:occur|be taken|be completed|be signed)) "
    r"(?:by|before|no later than|on or before)|"
    r"valid to|(?:valid|good|guaranteed|available) (?:only )?(?:until|till|through|thru)|"
    r"(?:valid|good|guaranteed) (?:only )?(?:today|tonight|by (?:eod|tonight|today|close of business)|"
    r"for (?:the next )?(?:\d+|one|two|three|today|tonight))|(?:today|tonight) only)\b",
    re.IGNORECASE,
)
# Dealers often put a cutoff by itself after the total. Require both a
# time expression and a price context so "finance through ...", dealer
# hours and product expiration dates do not create a price condition.
_SHORT_END = re.compile(r"\b(?:only )?(?:until|till|through|thru)\b", re.IGNORECASE)
_END_CONTEXT = re.compile(
    rf"\b(?:{_OFFER}|(?:this|that|the|these|those) (?:figures?|numbers?))(?: (?:is )?(?:held|honou?red|locked(?: in)?|firm))? *$|"
    r"\$\s*\d[\d,]*(?:\.\d\d)? *(?:otd|out the door)? *$|"
    r"\botd *$",
    re.IGNORECASE,
)
_RELATIVE = re.compile(
    r"\s+(?:(?:the|this|next) )?(?:"
    r"mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|"
    r"fri(?:day)?|sat(?:urday)?|sun(?:day)?|weekend|today|tonight|tomorrow|"
    r"noon|midnight|eod|close(?: of business)?|end of (?:the )?(?:day|week|month|year)|"
    r"\d{1,2}(?::\d\d)? *(?:[ap]\.?m\.?)?|\d{1,2}/\d{1,2}|"
    r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2})\b",
    re.IGNORECASE,
)
_CALENDAR = re.compile(
    r"\s*(?:at (?:noon|midnight|\d{1,2}(?::\d\d)? ?[ap]\.?m\.?)(?: [a-z]{2,4})? )?"
    r"(?:(?:on\b|is\b|[:=-])\s*)?"
    rf"({_DAY})\b",
    re.IGNORECASE,
)
_PRODUCT_DATE = re.compile(
    r"\b(?:warranty|coverage|roadside assistance|registration|insurance|inspection|"
    r"driver's license|plates?|tags?|hours|service(?: plan)?|appointments?|test drives?|"
    r"maintenance|parts) (?:(?:is|are|was|were) )?$",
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


@dataclass
class PriceWindow:
    start: date | None = None
    end: date | None = None
    first_excerpt: str = ""
    last_excerpt: str = ""
    unclear_start: bool = False
    unclear: list[str] = field(default_factory=list)

    def begins(self, day: date | None, excerpt: str) -> None:
        if not day:
            self.unclear_start = True
            self.unclear.append(excerpt)
        elif self.start is None or day > self.start:
            self.start, self.first_excerpt = day, excerpt

    def ends(self, day: date | None, excerpt: str) -> None:
        if not day:
            self.unclear.append(excerpt)
        elif self.end is None or day < self.end:
            self.end, self.last_excerpt = day, excerpt


def price_window(source: DealerText) -> PriceWindow:
    """Intersect written price windows. Never date 'today' or '48 hours' on a later read."""

    def product(match: re.Match[str]) -> bool:
        prefix = source.normal[max(0, match.start() - 55) : match.start()]
        return bool(_PRODUCT_DATE.search(prefix))

    window = PriceWindow()
    for dates in _WINDOW.finditer(source.normal):
        if not product(dates):
            excerpt = source.excerpt(dates)
            window.begins(_day(dates["first"]), excerpt)
            window.ends(_day(dates["last"]), excerpt)
    for dates in _ONE_DAY.finditer(source.normal):
        prefix = source.normal[max(0, dates.start() - 60) : dates.start()]
        if product(dates) or re.search(
            r"\b(?:warranty|registration|coverage)\b[^.;]{0,35}$", prefix, re.IGNORECASE
        ):
            continue
        day, excerpt = _day(dates[1]), source.excerpt(dates)
        if not re.search(
            r"\b(?:through|thru|until|by|before|to|expires?) *$", prefix, re.IGNORECASE
        ):
            window.begins(day, excerpt)
        window.ends(day, excerpt)
    for cue in _START.finditer(source.normal):
        if product(cue):
            continue
        match = _CALENDAR.match(source.normal, cue.end())
        window.begins(
            _day(match[1]) if match else None,
            source.excerpt(cue, match.end() if match else None),
        )
    for cue in _SHORT_END.finditer(source.normal):
        prefix = source.normal[max(0, cue.start() - 70) : cue.start()]
        if not source.at_clause_start(cue.start()) and not _END_CONTEXT.search(prefix):
            continue
        match = _CALENDAR.match(source.normal, cue.end())
        if match or _RELATIVE.match(source.normal, cue.end()):
            window.ends(
                _day(match[1]) if match else None,
                source.excerpt(cue, match.end() if match else None),
            )
    for cue in _DEADLINE.finditer(source.normal):
        if product(cue):
            continue
        match = _CALENDAR.match(source.normal, cue.end())
        day = _day(match[1]) if match else None
        wording = cue[0].lower()
        if day and wording.endswith("before") and not wording.endswith("or before"):
            day = day - timedelta(days=1) if day > date.min else None
        window.ends(day, source.excerpt(cue, match.end() if match else None))
    return window
