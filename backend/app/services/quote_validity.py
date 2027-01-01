"""Calendar dates in dealer price conditions, independent of the review day."""

import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from app.domain.buyer import Issue
from app.services.quote_excerpts import DealerText

_ORDINAL = r"\d{1,2}(?:st|nd|rd|th)?"
# Never take the 17 in “4 Jan 17:00” or the 36 in “Jan 4 36 months”
# as a year. Bare short years need a date boundary or continuation.
_UNIT = r"(?:[.,]\d| ?%|[ -](?:mi|miles?|days?|months?|mos?|years?|units?|off|rebate|fee)\b)"
_YEAR = (
    rf"(?:\d{{4}}(?!\d|{_UNIT})|"
    r"'?\d{2}(?=$|[.,;!?](?!\d)| (?:@|\(?\d{1,2}(?::\d\d| ?[ap]m)|"
    r"(?:at|by|and|only|to|thru|through|until|noon|midnight|eod)\b)))"
)
_UNCLEAR_YEAR = re.compile(rf"\.?,? '?(?:\d{{2}}(?!{_UNIT})|\d{{4}})\b", re.IGNORECASE)
_DAY = (
    r"\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[-/]\d{1,2}[-/](?:\d{4}|\d{2})|"
    rf"[a-z]{{3,9}}\.? {_ORDINAL},? {_YEAR}|"
    rf"(?:the )?{_ORDINAL} (?:of )?[a-z]{{3,9}}\.?,? {_YEAR}"
)
_UNTIL = r"(?:until|'?till?)"
_WINDOW = re.compile(
    rf"\b(?:valid|effective|good|(?:offer|quote|price|sale) runs) (?:from )?"
    rf"(?P<first>{_DAY}|\d{{1,2}}/\d{{1,2}}) *(?:-|to\b|through\b|thru\b|{_UNTIL}\b)",
    re.IGNORECASE,
)
_ONE_DAY = re.compile(rf"\b({_DAY}) only\b", re.IGNORECASE)
_OFFER = r"(?:offers?|prices?|pricing|quote|sale|deal|(?:these|those|the|this|our) (?:figures?|numbers?))"
_WEEKDAY = (
    r"mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|"
    r"fri(?:day)?|sat(?:urday)?|sun(?:day)?"
)
# A price already described as expired cannot be extended by entering
# another day. Require the price itself as subject, not a service plan.
_LAPSED = rf"{_OFFER} (?:has |have )?(?:already )?(?:expired|ended|lapsed)"
# Keep the price as the subject. A waiver or service agreement may have
# its own signature date on the same sheet.
_SIGNATURE = (
    rf"{_OFFER} (?:(?:is|becomes|will be) )?(?:void|invalid) "
    r"(?:unless|if not|if (?:the )?(?:contract|offer|agreement) (?:is not|isn't)) signed"
)
_START = re.compile(
    rf"\b(?:{_OFFER} (?:starts?|begins?)|(?:valid|good|effective) (?:starting|from)|"
    r"effective(?= (?:on )?(?:\d|[a-z]{3,9}\.? \d)))\b",
    re.IGNORECASE,
)
_DEADLINE = re.compile(
    r"\b(?:(?<!not )(?<!n't )expires?|(?<!no )expiration(?: date)?|"
    rf"(?P<lapsed>{_LAPSED})|{_OFFER} ends?|do not sign after|"
    r"(?:(?:must )?(?:take delivery|purchase|buy|sign)|must be (?:purchased|signed|delivered|picked up)|"
    rf"delivery required|{_SIGNATURE}|contract signing required|"
    rf"(?:{_OFFER}|contract) had to be signed|"
    r"(?:delivery|purchase|contract) must (?:occur|be taken|be completed|be signed)) "
    r"(?:by|before|no later than|on or before)|"
    rf"valid to|(?:valid|good|guaranteed|available) (?:only )?(?:{_UNTIL}|through|thru)|"
    r"(?:valid|good|guaranteed) (?:only )?(?:today|tonight|by (?:eod|tonight|today|close of business)|"
    r"for (?:the next )?(?:\d+|one|two|three|today|tonight))|(?:today|tonight) only)\b",
    re.IGNORECASE,
)
# Dealers often put a cutoff by itself after the total. Require both a
# time expression and a price context so "finance through ...", dealer
# hours and product expiration dates do not create a price condition.
_SHORT_END = re.compile(rf"(?<!\w)(?:only )?(?:{_UNTIL}|through|thru)\b", re.IGNORECASE)
_END_CONTEXT = re.compile(
    rf"\b(?:{_OFFER}|(?:this|that|the|these|those) (?:figures?|numbers?))(?: (?:is )?(?:held|honou?red|locked(?: in)?|firm))? *$|"
    r"\$\s*\d[\d,]*(?:\.\d\d)? *(?:otd|out the door)? *$|"
    r"\botd *$",
    re.IGNORECASE,
)
_RELATIVE = re.compile(
    r"\s+(?:(?:the|this|next) )?(?:"
    rf"{_WEEKDAY}|weekend|today|tonight|tomorrow|"
    r"noon|midnight|eod|close(?: of business)?|end of (?:the )?(?:business|day|week|month|year)|"
    r"\d{1,2}(?::\d\d)? *(?:[ap]\.?m\.?)?|\d{1,2}/\d{1,2}|"
    r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2})\b",
    re.IGNORECASE,
)
# Keep the clock attached to the date in the same price clause. Never
# borrow hours from a different sentence or infer a dealer time zone.
_CLOCK = (
    r"(?:noon|midnight|close(?: of business)?|end of (?:the )?(?:business|day)|eod|"
    r"\d{1,2}(?::\d\d)? ?[ap]\.?m\.?|\d{1,2}:\d\d)"
)
_MONTHS = (
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
)
# Keep short month names and weekdays for the date immediately after a
# clock. Treating "Jan" as a zone would let a later buyer date override it.
_ZONE = (
    rf"(?:(?!(?:{_WEEKDAY}|{'|'.join(_MONTHS)}|sept|on|by)\b)[a-z]{{2,4}}|"
    r"(?:eastern|central|mountain|pacific)(?: (?:standard|daylight))? time)"
)
_WHEN = (
    rf" *(?:[:?=-] *)?(?P<time>(?:at )?{_CLOCK}(?: {_ZONE})?,? )?"
    r"(?:(?:on or before\b|on\b|by\b|is\b|as of\b|[:=-]) *)?"
)
_CALENDAR = re.compile(
    rf"{_WHEN}(?:(?P<weekday>(?a:{_WEEKDAY}))\.?,? )?(?P<day>{_DAY})\b",
    re.IGNORECASE,
)
_WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
_SHORT_DAY = (
    r"(?:(?P<month>\d{1,2})/(?P<number>\d{1,2})|"
    rf"(?P<name>(?a:{'|'.join(_MONTHS)}))[a-z]{{0,6}}\.? (?P<ordinal>\d{{1,2}})(?:st|nd|rd|th)?|"
    rf"(?:the )?(?P<day_first>\d{{1,2}})(?:st|nd|rd|th)? (?:of )?(?P<month_name>(?a:{'|'.join(_MONTHS)}))[a-z]{{0,6}})"
)
_PARTIAL = re.compile(
    rf"{_WHEN}(?:(?:this|next) )?(?:(?P<weekday>(?a:{_WEEKDAY}))\b\.?,? ?)?(?:{_SHORT_DAY})?\b",
    re.IGNORECASE,
)
_CLOCK_AFTER = re.compile(
    rf",? \(?(?:(?:at |by |@ ?)?{_CLOCK}|(?:at |@ ?)\d{{1,2}}(?!%|\.\d))\b",
    re.IGNORECASE,
)
# A clock without a calendar day can belong to a relative cue ("today
# until 5pm") or stand alone ("until noon"). Keep the cutoff at review.
_UNDATED_TIME = re.compile(
    rf"\s+(?:(?:today|tonight|tomorrow) )?(?:(?:{_UNTIL}|by|at) )?{_CLOCK}\b",
    re.IGNORECASE,
)
_PRODUCT_DATE = re.compile(
    r"\b(?:warranty|coverage|roadside assistance|registration|insurance|inspection|"
    r"driver's license|plates?|tags?|hours|service(?: plan| agreement| contract)?|appointments?|test drives?|"
    r"maintenance|parts) (?:(?:is|are|was|were) )?$",
    re.IGNORECASE,
)


_NEXT_ROW = re.compile(r"[ \t]*\r?\n[ \t]*\S")
_CLOSING = re.compile(r":?(?P<stars>\*+)")
_SUBJECT = re.compile(
    r"(?:cash )?(?:price|offer|quotation|quote|pricing|deal|sale)", re.IGNORECASE
)


def _date_start(source: DealerText, cue: re.Match[str]) -> int | None:
    """Skip paired emphasis only on a whole heading with a value below it."""
    close = _CLOSING.match(source.normal, cue.end())
    if not close:
        return cue.end()
    stars = close["stars"]
    left = source.original_at(cue.start())
    right = source.original_at(close.end() - 1) + 1
    line = source.original[max(0, left - 60) : left].rsplit("\n", 1)[-1].strip()
    subject = line.removeprefix(stars).strip()
    if (
        len(stars) <= 2
        and line.startswith(stars)
        and (not subject or _SUBJECT.fullmatch(subject))
        and _NEXT_ROW.match(source.original, right)
    ):
        return close.end()
    # A trailing footnote or an interrupted field cannot be treated
    # as a blank that accepts any buyer-entered day.
    return None


def _detached_year(source: DealerText, match: re.Match[str]) -> bool:
    """A vehicle or payment on another row may start with four digits."""
    day = match["day"]
    space = day.rfind(" ")
    if space < 0:
        return False
    gap = match.start("day") + space
    before = source.original_at(gap - 1) + 1
    after = source.original_at(gap + 1)
    separator = source.original[before:after]
    if "\n" not in separator and "\r" not in separator:
        return False
    return not (
        re.fullmatch(r"[ \t]*\r?\n[ \t]*", separator)
        and (
            source.at_clause_end(match.end("day"))
            or _CLOCK_AFTER.match(source.normal, match.end("day"))
        )
    )


def _day(raw: str) -> date | None:
    if re.match(r"^\d+[-/]", raw):
        formats = (
            ("%Y-%m-%d",) if re.match(r"^\d{4}-", raw) else ("%m-%d-%Y", "%m-%d-%y")
        )
        raw = raw.replace("/", "-")
    else:
        raw = re.sub(
            r"^the |(?<=\d)(?:st|nd|rd|th)|\bof |[.,']",
            "",
            raw,
            flags=re.IGNORECASE,
        )
        raw = re.sub(r"\bsept\b", "Sep", raw, flags=re.IGNORECASE)
        year = " %y" if len(raw.split()[-1]) == 2 else " %Y"
        order = ("%d %B", "%d %b") if raw[0].isdigit() else ("%B %d", "%b %d")
        formats = tuple(prefix + year for prefix in order)
    for fmt in formats:
        try:
            return datetime.strptime(raw, fmt).date()
        except ValueError:
            continue
    return None


def _weekday(raw: str | None) -> int | None:
    return _WEEKDAYS.index(raw[:3].lower()) if raw else None


@dataclass(frozen=True)
class PartialDeadline:
    """Validate only what was written. Never supply a year or guess 'next'."""

    excerpt: str
    weekday: int | None
    month_day: tuple[int, int] | None
    exclusive: bool
    timed: bool

    def matches(self, entered: date) -> bool:
        if self.exclusive and entered == date.max:
            return False
        cutoff = entered + timedelta(days=1) if self.exclusive else entered
        return (self.weekday is None or cutoff.weekday() == self.weekday) and (
            self.month_day is None or (cutoff.month, cutoff.day) == self.month_day
        )


@dataclass
class PriceWindow:
    start: date | None = None
    end: date | None = None
    first_excerpt: str = ""
    last_excerpt: str = ""
    timed_start: bool = False
    timed_end: bool = False
    unclear_start: bool = False
    unclear: list[str] = field(default_factory=list)
    lapsed: str = ""
    inconsistent: str = ""
    partial: list[PartialDeadline] = field(default_factory=list)

    def begins(self, day: date | None, excerpt: str, *, timed: bool = False) -> None:
        if not day:
            self.unclear_start = True
            self.unclear.append(excerpt)
        elif self.start is None or day > self.start or (day == self.start and timed):
            self.start, self.first_excerpt, self.timed_start = day, excerpt, timed

    def ends(self, day: date | None, excerpt: str, *, timed: bool = False) -> None:
        if not day:
            self.unclear.append(excerpt)
        elif self.end is None or day < self.end or (day == self.end and timed):
            self.end, self.last_excerpt, self.timed_end = day, excerpt, timed


def price_window(source: DealerText) -> PriceWindow:
    """Intersect written price windows. Never date 'today' or '48 hours' on a later read."""

    def product(match: re.Match[str]) -> bool:
        prefix = source.normal[max(0, match.start() - 55) : match.start()]
        return bool(_PRODUCT_DATE.search(prefix))

    def has_time(match: re.Match[str] | None) -> bool:
        return bool(
            match and (match["time"] or _CLOCK_AFTER.match(source.normal, match.end()))
        )

    def calendar(match: re.Match[str], excerpt: str) -> date | None:
        day = None if _detached_year(source, match) else _day(match["day"])
        weekday = _weekday(match["weekday"])
        if not day or (weekday is not None and day.weekday() != weekday):
            window.inconsistent = excerpt
            return None
        return day

    def end(cue: re.Match[str], *, short: bool = False) -> str:
        start = _date_start(source, cue)
        if start is None:
            window.inconsistent = source.excerpt(cue)
            window.ends(None, window.inconsistent)
            return window.inconsistent
        full = _CALENDAR.match(source.normal, start)
        if short and not full and not _RELATIVE.match(source.normal, start):
            return ""
        partial = None if full else _PARTIAL.match(source.normal, start)
        match = full or partial
        excerpt = source.excerpt(cue, match.end() if match else None)
        wording = cue[0].lower()
        exclusive = wording.endswith("before") and not wording.endswith("or before")
        if cue.groupdict().get("lapsed"):
            window.lapsed = excerpt
            if not full:
                return excerpt
        if full:
            day = calendar(full, excerpt)
            if day and exclusive:
                day = day - timedelta(days=1) if day > date.min else None
            window.ends(day, excerpt, timed=has_time(full))
            return excerpt

        # A partial date can be confirmed by a buyer. It must still
        # agree with every printed component on each subsequent check.
        window.ends(None, excerpt)
        if start != cue.end() and not (partial and partial.lastgroup):
            window.inconsistent = excerpt
        if not partial:
            return excerpt
        weekday = _weekday(partial["weekday"])
        month_day = None
        if month := partial["name"] or partial["month_name"]:
            # A trailing number might be a year we could not safely parse.
            # Do not silently turn that into permission to type a later one.
            if _UNCLEAR_YEAR.match(
                source.normal, partial.end()
            ) and not _CLOCK_AFTER.match(source.normal, partial.end()):
                window.inconsistent = excerpt
                return excerpt
            month_day = (
                _MONTHS.index(month.lower()) + 1,
                int(partial["ordinal"] or partial["day_first"]),
            )
        elif partial["month"]:
            month_day = (int(partial["month"]), int(partial["number"]))
        if month_day:
            try:
                date(2000, *month_day)  # Feb 29 is possible, Feb 30 never is.
            except ValueError:
                window.inconsistent = excerpt
                return excerpt
        stop = (
            partial.end("weekday")
            if weekday is not None and not month_day
            else partial.end()
        )
        timed = bool(
            partial["time"]
            or _CLOCK_AFTER.match(source.normal, stop)
            or _UNDATED_TIME.match(source.normal, start)
            or wording.endswith(("by eod", "by close of business"))
        )
        if month_day or weekday is not None or timed:
            window.partial.append(
                PartialDeadline(excerpt, weekday, month_day, exclusive, timed)
            )
        return excerpt

    window = PriceWindow()
    for dates in _WINDOW.finditer(source.normal):
        if not product(dates):
            # Validate a range end exactly as a standalone deadline and
            # keep the complete interval in citations for both boundaries.
            excerpt = end(dates)
            window.begins(_day(dates["first"]), excerpt)
    for dates in _ONE_DAY.finditer(source.normal):
        prefix = source.normal[max(0, dates.start() - 60) : dates.start()]
        if product(dates) or re.search(
            r"\b(?:warranty|registration|coverage)\b[^.;]{0,35}$", prefix, re.IGNORECASE
        ):
            continue
        day, excerpt = _day(dates[1]), source.excerpt(dates)
        if not re.search(
            rf"(?<!\w)(?:through|thru|{_UNTIL}|by|before|to|expires?) *$",
            prefix,
            re.IGNORECASE,
        ):
            window.begins(day, excerpt)
        window.ends(day, excerpt)
    for cue in _START.finditer(source.normal):
        if product(cue):
            continue
        start = _date_start(source, cue)
        match = _CALENDAR.match(source.normal, start) if start is not None else None
        excerpt = source.excerpt(cue, match.end() if match else None)
        window.begins(
            calendar(match, excerpt) if match else None, excerpt, timed=has_time(match)
        )
    for cue in _SHORT_END.finditer(source.normal):
        prefix = source.normal[max(0, cue.start() - 70) : cue.start()]
        if not source.at_clause_start(cue.start()) and not _END_CONTEXT.search(prefix):
            continue
        end(cue, short=True)
    for cue in _DEADLINE.finditer(source.normal):
        # The answered form can repeat this exact question. Skip only the
        # empty label. Any intervening deadline still applies independently.
        if cue[0].casefold() == "good until" and re.match(
            r" *: *price good until *[?:]",
            source.normal[cue.end() : cue.end() + 28],
            re.IGNORECASE,
        ):
            continue
        if not product(cue):
            end(cue)
    return window


def check_validity(
    window: PriceWindow, entered: date | None, today: date
) -> tuple[date | None, Issue | None]:
    """Check the buyer's date against the original wording on each comparison."""

    def hold(
        code: str,
        detail: str,
        request: str,
        support: list[str],
        *,
        editable: bool = False,
    ) -> tuple[date | None, Issue]:
        return valid_through, Issue(
            code=code,
            detail=detail,
            request=request,
            excerpts=list(dict.fromkeys(support))[:3],
            input="expires_on" if editable else None,
        )

    valid_through = min(
        (value for value in (entered, window.end) if value is not None),
        default=None,
    )
    if valid_through is not None and valid_through < today:
        basis = "Written" if window.end == valid_through else "Buyer-entered"
        return hold(
            "expired",
            f"{basis} end date {valid_through} is before the comparison date "
            f"{today} (UTC). Check the dealer’s local cutoff before ruling this offer out.",
            "Is the same total still available? Please confirm the end date, cutoff time and time zone.",
            [window.last_excerpt] if window.end == valid_through else [],
        )
    if window.lapsed:
        valid_through = None
        return hold(
            "expired",
            "The dealer says this price has ended. Ask for a new written offer.",
            "Could you send the current itemized price and its new expiration date?",
            [window.lapsed],
        )
    if window.inconsistent:
        valid_through = None
        return hold(
            "deadline",
            "The written cutoff is not a consistent calendar date. Ask for a corrected deadline.",
            "Please confirm the date, cutoff time and time zone for this price in writing.",
            [window.inconsistent],
        )
    if window.start and today < window.start:
        return hold(
            "not_started",
            f"The written price starts on {window.start.isoformat()}.",
            "Does this price apply today, or only during the stated offer period?",
            [window.first_excerpt],
        )
    if window.unclear_start:
        return hold(
            "deadline",
            "The written start date is unclear. Ask for a dated offer before comparing.",
            "What are the exact start and end dates for this price?",
            window.unclear,
        )
    if window.timed_start and window.start == today:
        return hold(
            "deadline",
            f"The dealer gave a start time for {today}. "
            "We check by UTC date. Ask if the price is available yet.",
            "Is this offer already available? Please confirm the start time and time zone.",
            [window.first_excerpt],
        )
    if window.timed_end and window.end == today:
        return hold(
            "deadline",
            f"The dealer gave a cutoff time for {today}. "
            "We check by UTC date. Ask if the price still stands.",
            "Is this quote still available? Please confirm the end date, cutoff time and time zone.",
            [window.last_excerpt],
        )
    if entered and (
        conflict := next(
            (part for part in window.partial if not part.matches(entered)),
            None,
        )
    ):
        valid_through = None
        return hold(
            "deadline",
            f"The entered last day {entered} does not match the written cutoff. Check it with the dealer.",
            "What is the last calendar day, cutoff time and time zone for this price?",
            [conflict.excerpt],
            editable=True,
        )
    if entered == today and (
        timed := next(
            (part for part in window.partial if part.timed and not part.exclusive), None
        )
    ):
        return hold(
            "deadline",
            f"The dealer gave a cutoff time for the entered last day, {today}. We check by UTC date.",
            "Is this quote still available? Please confirm the end date, cutoff time and time zone.",
            [timed.excerpt],
        )
    if window.unclear and entered is None:
        return hold(
            "deadline",
            "The text mentions a deadline. Confirm the date and enter it under Valid through.",
            "Through which calendar date is this offer valid?",
            window.unclear,
            editable=True,
        )
    return valid_through, None
